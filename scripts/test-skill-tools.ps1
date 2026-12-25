<#
.SYNOPSIS
  Negative tests for the leader-orchestration validators and version tooling.

.DESCRIPTION
  Copies the skill (and for one case the repository) into a temp directory,
  breaks one invariant per case, and asserts the corresponding script fails.
  Read-only with respect to the working tree; all mutations happen in temp.
#>
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$skillName = 'leader-orchestration'
$skillSrc = Join-Path $repoRoot "skills\$skillName"
$script:Failures = 0

function Assert-True([bool]$condition, [string]$message) {
  if ($condition) {
    Write-Host ("PASS: " + $message) -ForegroundColor Green
  }
  else {
    Write-Host ("FAIL: " + $message) -ForegroundColor Red
    $script:Failures++
  }
}

function Invoke-ChildPowerShell([string]$scriptPath, [string[]]$scriptArgs) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $scriptPath @scriptArgs 2>&1 | Out-String
    $code = $LASTEXITCODE
  }
  finally { $ErrorActionPreference = $old }
  return @{ Code = $code; Output = $output }
}

function Invoke-NodeScript([string]$scriptPath, [string[]]$scriptArgs) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & node $scriptPath @scriptArgs 2>&1 | Out-String
    $code = $LASTEXITCODE
  }
  finally { $ErrorActionPreference = $old }
  return @{ Code = $code; Output = $output }
}

function Copy-SkillTo([string]$destRoot) {
  $destSkill = Join-Path $destRoot "skills\$skillName"
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destSkill) | Out-Null
  Copy-Item -LiteralPath $skillSrc -Destination $destSkill -Recurse -Force
  return $destSkill
}

function Write-Utf8NoBom([string]$path, [string]$text) {
  [IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
}

$latestVersion = (Get-ChildItem -LiteralPath (Join-Path $skillSrc 'snapshots') -Directory |
  Where-Object { $_.Name -match '^v\d+\.\d+$' } |
  Sort-Object @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$1')) } },
              @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$2')) } } |
  Select-Object -Last 1).Name

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('leader-skill-tools-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

try {
  # 1. Main-file byte cap is enforced.
  $case1 = Join-Path $tmp 'main-cap'
  $s1 = Copy-SkillTo $case1
  $skillFile = Join-Path $s1 'SKILL.md'
  [IO.File]::AppendAllText($skillFile, ("`n" + ('x' * 3000)), (New-Object System.Text.UTF8Encoding($false)))
  $r1 = Invoke-ChildPowerShell (Join-Path $s1 'scripts\validate-skill.ps1') @()
  Assert-True ($r1.Code -ne 0 -and $r1.Output -match '主文件(行数|字节)上限') 'main file cap is enforced'

  # 2. Budget table drift is caught.
  $case2 = Join-Path $tmp 'budget-drift'
  $s2 = Copy-SkillTo $case2
  $contextFile = Join-Path $s2 'references\context-and-budget.md'
  $contextText = [IO.File]::ReadAllText($contextFile, [Text.Encoding]::UTF8)
  Write-Utf8NoBom $contextFile ($contextText.Replace('≤30 行 / 2KB', '≤31 行 / 2KB'))
  $r2 = Invoke-ChildPowerShell (Join-Path $s2 'scripts\validate-skill.ps1') @()
  Assert-True ($r2.Code -ne 0 -and $r2.Output -match '预算文档与 scripts/budgets.json 不一致') 'budget doc drift is caught'

  # 3. check-worklist reads the single-source budgets.json.
  $case3 = Join-Path $tmp 'worklist-budget'
  $s3 = Copy-SkillTo $case3
  $budgetsFile = Join-Path $s3 'scripts\budgets.json'
  $budgets = [IO.File]::ReadAllText($budgetsFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $budgets.project.boundaryCard.maxLines = 1
  Write-Utf8NoBom $budgetsFile ($budgets | ConvertTo-Json -Depth 8)
  $r3 = Invoke-ChildPowerShell (Join-Path $s3 'scripts\check-worklist.ps1') @('-Root', (Join-Path $repoRoot 'examples'))
  Assert-True ($r3.Code -ne 0 -and $r3.Output -match '超过 1 行上限') 'check-worklist reads budgets.json'

  # 4. Version consistency lint catches a stale README badge.
  $case4 = Join-Path $tmp 'repo-version'
  New-Item -ItemType Directory -Force -Path $case4 | Out-Null
  foreach ($item in Get-ChildItem -LiteralPath $repoRoot -Force) {
    if ($item.Name -in @('.git', '_control')) { continue }
    Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $case4 $item.Name) -Recurse -Force
  }
  $readmePath = Join-Path $case4 'README.md'
  $readme = [IO.File]::ReadAllText($readmePath, [Text.Encoding]::UTF8)
  $readme = [regex]::Replace($readme, '\[!\[Skill v\d+\.\d+\]\(https://img\.shields\.io/badge/skill-v\d+\.\d+-8b5cf6\)\]', '[![Skill v9.9](https://img.shields.io/badge/skill-v9.9-8b5cf6)]', 1)
  Write-Utf8NoBom $readmePath $readme
  $r4 = Invoke-NodeScript (Join-Path $case4 'scripts\validate-repo.mjs') @('--root', $case4)
  Assert-True ($r4.Code -ne 0 -and $r4.Output -match 'README\.md Skill badge v9\.9 != latest snapshot') 'version consistency lint catches README badge drift'

  # 5. new-version.ps1 writes the snapshot/meta and updates the repo pointers.
  $case5 = Join-Path $tmp 'bump'
  $s5 = Copy-SkillTo $case5
  Copy-Item -LiteralPath (Join-Path $repoRoot 'README.md') -Destination (Join-Path $case5 'README.md') -Force
  New-Item -ItemType Directory -Force -Path (Join-Path $case5 'scripts') | Out-Null
  Copy-Item -LiteralPath (Join-Path $repoRoot 'scripts\validate-repo.mjs') -Destination (Join-Path $case5 'scripts\validate-repo.mjs') -Force
  $r5 = Invoke-ChildPowerShell (Join-Path $s5 'scripts\new-version.ps1') @('-Version', 'v9.9', '-Mode', 'feedback', '-Source', 'test', '-Trigger', 'test', '-Change', 'test change')
  Assert-True ($r5.Code -eq 0) 'new-version.ps1 exits 0'
  $metaPath = Join-Path $s5 'snapshots\v9.9\meta.json'
  Assert-True (Test-Path -LiteralPath $metaPath) 'new-version.ps1 writes snapshot meta.json'
  if (Test-Path -LiteralPath $metaPath) {
    $meta = [IO.File]::ReadAllText($metaPath, [Text.Encoding]::UTF8) | ConvertFrom-Json
    Assert-True ($meta.version -eq 'v9.9' -and $meta.parent_version -eq $latestVersion) 'new-version.ps1 sets version and parent_version'
  }
  $readme5 = [IO.File]::ReadAllText((Join-Path $case5 'README.md'), [Text.Encoding]::UTF8)
  Assert-True ($readme5 -match 'Skill v9\.9') 'new-version.ps1 updates README badge'
  $validatorText = [IO.File]::ReadAllText((Join-Path $case5 'scripts\validate-repo.mjs'), [Text.Encoding]::UTF8)
  Assert-True ($validatorText -match 'snapshots/v9\.9/SKILL\.md') 'new-version.ps1 updates validate-repo requiredFiles'

  # 5b. Existing snapshot without -Force must be refused.
  $r5b = Invoke-ChildPowerShell (Join-Path $s5 'scripts\new-version.ps1') @('-Version', 'v9.9', '-Mode', 'feedback', '-Source', 'test', '-Trigger', 'test', '-Change', 'again')
  Assert-True ($r5b.Code -ne 0 -and $r5b.Output -match 'already exists') 'new-version.ps1 refuses existing snapshot without -Force'

  # 5c. -Force refreshes the current highest snapshot and keeps the previous snapshot as parent.
  [IO.File]::AppendAllText((Join-Path $s5 'SKILL.md'), "`n<!-- force-refresh -->`n", (New-Object System.Text.UTF8Encoding($false)))
  $r5c = Invoke-ChildPowerShell (Join-Path $s5 'scripts\new-version.ps1') @('-Version', 'v9.9', '-Mode', 'feedback', '-Source', 'force-test', '-Trigger', 'force-test', '-Change', 'force change', '-Force')
  Assert-True ($r5c.Code -eq 0) 'new-version.ps1 -Force refreshes existing latest snapshot'
  if (Test-Path -LiteralPath $metaPath) {
    $meta2 = [IO.File]::ReadAllText($metaPath, [Text.Encoding]::UTF8) | ConvertFrom-Json
    Assert-True ($meta2.parent_version -eq $latestVersion -and $meta2.source -eq 'force-test') 'new-version.ps1 -Force keeps previous snapshot as parent'
  }
  $copied = [IO.File]::ReadAllText((Join-Path $s5 'snapshots\v9.9\SKILL.md'), [Text.Encoding]::UTF8)
  Assert-True ($copied -match 'force-refresh') 'new-version.ps1 -Force copies current root into snapshot'

  # 6. check-metrics rejects contradictory firstPassAccept / reworkRounds.
  $case6 = Join-Path $tmp 'metrics-bad'
  New-Item -ItemType Directory -Force -Path $case6 | Out-Null
  $badMetrics = '{"task":"T-X","level":"L2","mode":"orchestrated","reworkRounds":1,"firstPassAccept":true,"independentVerify":"pass","blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'
  $badPath = Join-Path $case6 'metrics.jsonl'
  Write-Utf8NoBom $badPath $badMetrics
  $r6 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-metrics.ps1') @('-Path', $badPath)
  Assert-True ($r6.Code -ne 0 -and $r6.Output -match 'firstPassAccept=true requires reworkRounds=0') 'check-metrics rejects contradictory firstPass/rework'

  # 7. check-metrics rejects invalid JSONL.
  $case7 = Join-Path $tmp 'metrics-invalid'
  New-Item -ItemType Directory -Force -Path $case7 | Out-Null
  $invalidPath = Join-Path $case7 'metrics.jsonl'
  Write-Utf8NoBom $invalidPath '{ this is not valid json'
  $r7 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-metrics.ps1') @('-Path', $invalidPath)
  Assert-True ($r7.Code -ne 0 -and $r7.Output -match 'invalid JSON') 'check-metrics rejects invalid JSONL'

  # 7b. check-metrics rejects wrong JSON types (numbers/arrays instead of strings).
  $typeCases = @(
    @{ Name = 'task-number'; Json = '{"task":123,"level":"L2","mode":"orchestrated","reworkRounds":0,"firstPassAccept":true,"independentVerify":"pass","blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'; Pattern = 'task must be a non-empty string' },
    @{ Name = 'task-array'; Json = '{"task":["T-X"],"level":"L2","mode":"orchestrated","reworkRounds":0,"firstPassAccept":true,"independentVerify":"pass","blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'; Pattern = 'task must be a non-empty string' },
    @{ Name = 'mode-array'; Json = '{"task":"T-X","level":"L2","mode":["orchestrated"],"reworkRounds":0,"firstPassAccept":true,"independentVerify":"pass","blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'; Pattern = 'mode must be one of' },
    @{ Name = 'level-array'; Json = '{"task":"T-X","level":["L2"],"mode":"orchestrated","reworkRounds":0,"firstPassAccept":true,"independentVerify":"pass","blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'; Pattern = "level must be 'L2'" },
    @{ Name = 'verify-array'; Json = '{"task":"T-X","level":"L2","mode":"orchestrated","reworkRounds":0,"firstPassAccept":true,"independentVerify":["pass"],"blocked":false,"stallStop":false,"durationMin":1,"tokens":null,"calls":null,"failureCause":"none","lesson":"x"}'; Pattern = 'independentVerify must be one of' }
  )
  $typeDir = Join-Path $tmp 'metrics-types'
  New-Item -ItemType Directory -Force -Path $typeDir | Out-Null
  foreach ($tc in $typeCases) {
    $p = Join-Path $typeDir ($tc.Name + '.jsonl')
    Write-Utf8NoBom $p $tc.Json
    $rt = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-metrics.ps1') @('-Path', $p)
    Assert-True ($rt.Code -ne 0 -and $rt.Output -match [regex]::Escape($tc.Pattern)) ("check-metrics rejects wrong type: " + $tc.Name)
  }

  # 7c. summarize-metrics refuses bad schema and does not print a misleading summary.
  $badSummary = Join-Path $tmp 'metrics-bad-summary'
  New-Item -ItemType Directory -Force -Path $badSummary | Out-Null
  $badSummaryPath = Join-Path $badSummary 'metrics.jsonl'
  Write-Utf8NoBom $badSummaryPath '{"task":"T-X"}'
  $r7c = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\summarize-metrics.ps1') @('-Path', $badSummaryPath)
  Assert-True ($r7c.Code -ne 0 -and $r7c.Output -notmatch 'Metrics summary:' -and $r7c.Output -match 'missing field') 'summarize-metrics refuses invalid schema without printing summary'

  # 8. Lazy model: no worklists/ at all is valid (L0/L1 need none).
  $case8 = Join-Path $tmp 'lazy-empty'
  New-Item -ItemType Directory -Force -Path $case8 | Out-Null
  $r8 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-worklist.ps1') @('-Root', $case8)
  Assert-True ($r8.Code -eq 0 -and $r8.Output -match 'PASS') 'check-worklist passes without worklists/ (L0/L1)'

  # 9. Lazy model: a single active page without index/boundary card is a warning, not a failure.
  $case9 = Join-Path $tmp 'lazy-single'
  $singleDir = Join-Path $case9 'worklists\docs'
  New-Item -ItemType Directory -Force -Path $singleDir | Out-Null
  $singlePage = @'
# T-001 single owner
## 契约
- 状态 / Owner：执行中｜dev
- 验收：AC1 ok
- 边界 / 写域：只写 src；B-2 禁止外发
- 预算：30m
- 已做改动：暂无
- 下一步：补测试
- 最后更新：2026-01-01
## 当前状态
- 已做改动：暂无
'@
  Write-Utf8NoBom (Join-Path $singleDir 'T-001.md') $singlePage
  $r9 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-worklist.ps1') @('-Root', $case9)
  Assert-True ($r9.Code -eq 0 -and $r9.Output -match 'PASS') 'check-worklist allows single active page without index/boundary'

  # 10. Missing '已做改动' on an active page is a hard failure again.
  $case10 = Join-Path $tmp 'missing-change-evidence'
  $noChangeDir = Join-Path $case10 'worklists\docs'
  New-Item -ItemType Directory -Force -Path $noChangeDir | Out-Null
  $noChangePage = @'
# T-001 single owner
## 契约
- 状态 / Owner：执行中｜dev
- 验收：AC1 ok
- 边界 / 写域：只写 src；B-2 禁止外发
- 预算：30m
- 下一步：补测试
- 最后更新：2026-01-01
## 当前状态
- 现在做：等待
'@
  Write-Utf8NoBom (Join-Path $noChangeDir 'T-001.md') $noChangePage
  $r10 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-worklist.ps1') @('-Root', $case10)
  Assert-True ($r10.Code -ne 0 -and $r10.Output -match '已做改动') 'check-worklist requires 已做改动 on active pages'

  # 11. Index link must resolve to the actual page path, not just match its filename.
  $case11 = Join-Path $tmp 'index-wrong-dir'
  $wl11 = Join-Path $case11 'worklists'
  New-Item -ItemType Directory -Force -Path (Join-Path $wl11 'docs'), (Join-Path $wl11 'other') | Out-Null
  $page11 = @'
# T-001 single owner
## 契约
- 状态 / Owner：执行中｜dev
- 验收：AC1 ok
- 边界 / 写域：只写 src；B-2 禁止外发
- 预算：30m
- 已做改动：暂无
- 下一步：补测试
- 最后更新：2026-01-01
## 当前状态
- 已做改动：暂无
'@
  Write-Utf8NoBom (Join-Path $wl11 'docs\T-001.md') $page11
  Write-Utf8NoBom (Join-Path $wl11 'other\T-001.md') $page11
  $index11 = @'
# docs 索引
| 任务 | 状态 |
|---|---|
| [T-001](other/T-001.md) | 执行中 |
'@
  Write-Utf8NoBom (Join-Path $wl11 'docs.md') $index11
  $r11 = Invoke-ChildPowerShell (Join-Path $skillSrc 'scripts\check-worklist.ps1') @('-Root', $case11)
  Assert-True ($r11.Code -ne 0 -and $r11.Output -match '未以 Markdown 链接指向活跃任务页') 'check-worklist rejects index link resolving to a different directory'

  # 12. cost-policy validator rejects a null root.
  $case12 = Join-Path $tmp 'cost-null'
  $s12 = Copy-SkillTo $case12
  Write-Utf8NoBom (Join-Path $s12 'references\cost-policy.json') 'null'
  Write-Utf8NoBom (Join-Path $s12 'snapshots\v4.0\references\cost-policy.json') 'null'
  $r12 = Invoke-ChildPowerShell (Join-Path $s12 'scripts\validate-skill.ps1') @()
  Assert-True ($r12.Code -ne 0 -and $r12.Output -match '根节点必须是 JSON 对象') 'validate-skill rejects null cost-policy root'

  # 13. cost-policy validator rejects a later id that collides with an earlier alias.
  $case13 = Join-Path $tmp 'cost-alias-id'
  $s13 = Copy-SkillTo $case13
  $p13 = Join-Path $s13 'references\cost-policy.json'
  $json13 = [IO.File]::ReadAllText($p13, [Text.Encoding]::UTF8)
  $json13 = $json13.Replace('"resources": [', '"resources": [{"id":"cursor-agent","name":"Dup","tier":"free","billing":"free","requiresBudgetConfirmationEachCall":false},')
  Write-Utf8NoBom $p13 $json13
  Write-Utf8NoBom (Join-Path $s13 'snapshots\v4.0\references\cost-policy.json') $json13
  $r13 = Invoke-ChildPowerShell (Join-Path $s13 'scripts\validate-skill.ps1') @()
  Assert-True ($r13.Code -ne 0 -and $r13.Output -match '别名/ID 冲突') 'validate-skill rejects later id colliding with earlier alias'

  # 14. cost-policy validator rejects unknown tier names.
  $case14 = Join-Path $tmp 'cost-unknown-tier'
  $s14 = Copy-SkillTo $case14
  $p14 = Join-Path $s14 'references\cost-policy.json'
  $json14 = [IO.File]::ReadAllText($p14, [Text.Encoding]::UTF8)
  $json14 = $json14.Replace('"tiers": {', '"tiers": {"gold": {"label": "Gold", "requiresTierDeclarationEachCall": false},')
  Write-Utf8NoBom $p14 $json14
  Write-Utf8NoBom (Join-Path $s14 'snapshots\v4.0\references\cost-policy.json') $json14
  $r14 = Invoke-ChildPowerShell (Join-Path $s14 'scripts\validate-skill.ps1') @()
  Assert-True ($r14.Code -ne 0 -and $r14.Output -match '未知档位') 'validate-skill rejects unknown tier names'
}
finally {
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

if ($script:Failures -gt 0) {
  Write-Host ("FAIL: {0} test(s)" -f $script:Failures) -ForegroundColor Red
  exit 1
}
Write-Host 'PASS: skill tooling tests' -ForegroundColor Green
exit 0
