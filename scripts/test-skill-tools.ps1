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
