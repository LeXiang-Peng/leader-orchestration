<#
.SYNOPSIS
  Validate the leader-orchestration skill: frontmatter, links, section refs,
  snapshot metadata, and snapshot/root consistency. Read-only.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate-skill.ps1
#>
param(
  [string]$Version
)

$ErrorActionPreference = 'Stop'
$skillRoot = Split-Path -Parent $PSScriptRoot
$script:Errors = New-Object System.Collections.Generic.List[string]

function Add-Failure([string]$message) {
  $script:Errors.Add($message)
  Write-Host ("ERROR: " + $message) -ForegroundColor Red
}

function Read-Utf8([string]$path) {
  return [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
}

function Test-ExactKey([object]$obj, [string]$key) {
  if ($null -eq $obj) { return $false }
  return (@($obj.PSObject.Properties.Name) -ccontains $key)
}

function Get-UnknownKeys([object]$obj, [string[]]$allowed) {
  $unknown = @()
  if ($null -eq $obj) { return $unknown }
  foreach ($name in @($obj.PSObject.Properties.Name)) {
    if ($allowed -cnotcontains $name) { $unknown += $name }
  }
  return $unknown
}

function Get-ProseLines([string]$text) {
  $inFence = $false
  foreach ($line in ($text -split "`r?`n")) {
    if ($line -match '^\s*```') {
      $inFence = -not $inFence
      continue
    }
    if (-not $inFence) { $line }
  }
}

function Get-Headings([string]$text) {
  $set = @{}
  foreach ($m in [regex]::Matches($text, '(?m)^##\s+(\d+)\.')) { $set[$m.Groups[1].Value] = $true }
  foreach ($m in [regex]::Matches($text, '(?m)^###\s+(\d+\.\d+)')) { $set[$m.Groups[1].Value] = $true }
  return $set
}

$budgetsPath = Join-Path $skillRoot 'scripts\budgets.json'
$budgets = $null
if (-not (Test-Path -LiteralPath $budgetsPath -PathType Leaf)) {
  Add-Failure "缺少 scripts/budgets.json"
}
else {
  try { $budgets = Read-Utf8 $budgetsPath | ConvertFrom-Json }
  catch { Add-Failure ("scripts/budgets.json 不是合法 JSON：" + $_.Exception.Message) }
}

$skillPath = Join-Path $skillRoot 'SKILL.md'
if (-not (Test-Path -LiteralPath $skillPath -PathType Leaf)) {
  Add-Failure "缺少 SKILL.md"
  Write-Host "FAIL: skill validation" -ForegroundColor Red
  exit 1
}

$skillText = Read-Utf8 $skillPath
if ($skillText -notmatch '(?s)\A---\r?\n(.*?)\r?\n---') {
  Add-Failure "SKILL.md 缺少 YAML frontmatter"
}
else {
  $front = $Matches[1]
  if ($front -notmatch '(?m)^name:[ \t]*leader-orchestration[ \t]*$') { Add-Failure "frontmatter name 必须为 leader-orchestration" }
  if ($front -notmatch '(?m)^description:\s*') { Add-Failure "frontmatter 缺少 description" }
  if ($front -notmatch '控制面优先') { Add-Failure "frontmatter description 需包含「控制面优先」（与 L0 直接执行一致）" }
}
if ($skillText -match '只做控制面|不是执行面') { Add-Failure "SKILL.md 仍含绝对化表述（只做控制面/不是执行面），与 L0 直接执行冲突" }

if ($budgets -and $budgets.skill -and $budgets.skill.main) {
  $mainLines = @(Get-Content -LiteralPath $skillPath -Encoding UTF8).Count
  $mainBytes = (Get-Item -LiteralPath $skillPath).Length
  $maxLines = [int]$budgets.skill.main.maxLines
  $maxBytes = [int]$budgets.skill.main.maxBytes
  if ($mainLines -gt $maxLines) { Add-Failure ("SKILL.md 超过主文件行数上限：{0} 行 > {1}（scripts/budgets.json）" -f $mainLines, $maxLines) }
  if ($mainBytes -gt $maxBytes) { Add-Failure ("SKILL.md 超过主文件字节上限：{0} 字节 > {1}（scripts/budgets.json）" -f $mainBytes, $maxBytes) }
}
else {
  Add-Failure "scripts/budgets.json 缺少 skill.main.maxLines/maxBytes"
}

$costPolicyPath = Join-Path $skillRoot 'references\cost-policy.json'
if (-not (Test-Path -LiteralPath $costPolicyPath -PathType Leaf)) {
  Add-Failure "缺少 references/cost-policy.json（Boss 指定的结构化成本口径）"
}
else {
  $policy = $null
  $policyParsed = $false
  try { $policy = Read-Utf8 $costPolicyPath | ConvertFrom-Json; $policyParsed = $true }
  catch { Add-Failure ("references/cost-policy.json 不是合法 JSON：" + $_.Exception.Message) }
  if ($policyParsed -and ($null -eq $policy -or -not ($policy -is [System.Management.Automation.PSCustomObject]))) {
    Add-Failure "cost-policy.json 根节点必须是 JSON 对象（不能为 null/空/数组/标量）"
  }
  elseif ($policyParsed) {
    foreach ($k in @('schema', 'owner', 'source', 'lookupOrder', 'defaults', 'tiers', 'members', 'resources')) {
      if (-not (@($policy.PSObject.Properties.Name) -ccontains $k)) { Add-Failure ("cost-policy.json 缺少顶层键 {0}（键名区分大小写）" -f $k) }
    }
    foreach ($n in (Get-UnknownKeys $policy @('schema', 'updatedAt', 'owner', 'source', 'lookupOrder', 'defaults', 'tiers', 'members', 'resources'))) {
      Add-Failure ("cost-policy.json 存在未知或大小写不正确的顶层键：{0}" -f $n)
    }
    if (-not ((($policy.schema -is [int]) -or ($policy.schema -is [long])) -and ($policy.schema -eq 1))) { Add-Failure "cost-policy.json schema 必须为整数 1" }
    if (-not ($policy.owner -is [string]) -or [string]::IsNullOrWhiteSpace($policy.owner)) { Add-Failure "cost-policy.json owner 必须为非空字符串" }
    if (-not ($policy.source -is [string]) -or [string]::IsNullOrWhiteSpace($policy.source)) { Add-Failure "cost-policy.json source 必须为非空字符串" }
    $lookupOk = $false
    if ($policy.lookupOrder -is [array]) { $lookupOk = (($policy.lookupOrder -join '|') -ceq 'members|resources|defaults.unlistedMembers') }
    if (-not $lookupOk) { Add-Failure "cost-policy.json lookupOrder 必须为 members → resources → defaults.unlistedMembers" }
    if (-not ($policy.defaults -is [System.Management.Automation.PSCustomObject])) { Add-Failure "cost-policy.json 缺少 defaults 对象" }
    else {
      foreach ($k in @('unlistedMembers', 'deepseekApi', 'paidMemberWithoutUsage')) {
        if (-not (@($policy.defaults.PSObject.Properties.Name) -ccontains $k)) { Add-Failure ("cost-policy.json defaults 缺少键 {0}（键名区分大小写）" -f $k) }
      }
      foreach ($n in (Get-UnknownKeys $policy.defaults @('unlistedMembers', 'deepseekApi', 'paidMemberWithoutUsage'))) {
        Add-Failure ("cost-policy.json defaults 存在未知或大小写不正确的键：{0}" -f $n)
      }
      if (-not ($policy.defaults.unlistedMembers -is [string]) -or ($policy.defaults.unlistedMembers -cne 'free')) { Add-Failure "cost-policy.json defaults.unlistedMembers 必须精确为 free" }
      if (-not ($policy.defaults.deepseekApi -is [string]) -or ($policy.defaults.deepseekApi -cne 'metered')) { Add-Failure "cost-policy.json defaults.deepseekApi 必须精确为 metered" }
      $paidNoUsage = $policy.defaults.paidMemberWithoutUsage
      if (-not ($paidNoUsage -is [System.Management.Automation.PSCustomObject])) { Add-Failure "cost-policy.json defaults.paidMemberWithoutUsage 必须为对象" }
      else {
        foreach ($k in @('billing', 'requiresBudgetConfirmationEachCall', 'budgetGateRef')) {
          if (-not (Test-ExactKey $paidNoUsage $k)) { Add-Failure ("cost-policy.json defaults.paidMemberWithoutUsage 缺少键 {0}（键名区分大小写）" -f $k) }
        }
        foreach ($n in (Get-UnknownKeys $paidNoUsage @('billing', 'requiresBudgetConfirmationEachCall', 'budgetGateRef', 'note'))) {
          Add-Failure ("cost-policy.json defaults.paidMemberWithoutUsage 存在未知或大小写不正确的键：{0}" -f $n)
        }
        if (-not ($paidNoUsage.billing -is [string]) -or ($paidNoUsage.billing -cne 'per_use_credits')) { Add-Failure "cost-policy.json defaults.paidMemberWithoutUsage.billing 必须为 per_use_credits" }
        if (-not ($paidNoUsage.requiresBudgetConfirmationEachCall -is [bool]) -or ($paidNoUsage.requiresBudgetConfirmationEachCall -ne $true)) { Add-Failure "cost-policy.json defaults.paidMemberWithoutUsage.requiresBudgetConfirmationEachCall 必须为 true" }
        if (-not ($paidNoUsage.budgetGateRef -is [string]) -or [string]::IsNullOrWhiteSpace($paidNoUsage.budgetGateRef)) { Add-Failure "cost-policy.json defaults.paidMemberWithoutUsage.budgetGateRef 必须为非空字符串" }
      }
    }
    $tierNames = @()
    if (-not ($policy.tiers -is [System.Management.Automation.PSCustomObject])) { Add-Failure "cost-policy.json 缺少 tiers 对象" }
    else {
      $tierNames = @($policy.tiers.PSObject.Properties.Name)
      foreach ($n in (Get-UnknownKeys $policy.tiers @('paid', 'metered', 'free'))) {
        Add-Failure ("cost-policy.json tiers 存在未知档位：{0}" -f $n)
      }
      foreach ($t in @('paid', 'metered', 'free')) {
        if ($tierNames -cnotcontains $t) { Add-Failure ("cost-policy.json tiers 缺少 {0}" -f $t) }
        else {
          $tierObj = $policy.tiers.$t
          if (-not ($tierObj -is [System.Management.Automation.PSCustomObject])) { Add-Failure ("cost-policy.json tiers.{0} 必须为对象" -f $t) }
          else {
            foreach ($k in @('requiresTierDeclarationEachCall')) {
              if (-not (Test-ExactKey $tierObj $k)) { Add-Failure ("cost-policy.json tiers.{0} 缺少键 {1}（键名区分大小写）" -f $t, $k) }
            }
            foreach ($n in (Get-UnknownKeys $tierObj @('label', 'requiresTierDeclarationEachCall'))) {
              Add-Failure ("cost-policy.json tiers.{0} 存在未知或大小写不正确的键：{1}" -f $t, $n)
            }
            $flag = $tierObj.requiresTierDeclarationEachCall
            if (-not ($flag -is [bool])) { Add-Failure ("cost-policy.json tiers.{0}.requiresTierDeclarationEachCall 必须为布尔" -f $t) }
            elseif ($flag -ne $false) { Add-Failure ("cost-policy.json tiers.{0}.requiresTierDeclarationEachCall 必须为 false" -f $t) }
          }
        }
      }
    }
    $allowedBilling = @('account_quota', 'per_use_credits', 'token_metered', 'free', 'subscription')
    $idCounts = @{}
    $aliasOwners = @{}
    foreach ($section in @('members', 'resources')) {
      $arr = $policy.$section
      if (-not ($arr -is [array]) -or $arr.Count -eq 0) { Add-Failure ("cost-policy.json {0} 必须为非空数组" -f $section); continue }
      foreach ($m in $arr) {
        if (-not ($m -is [System.Management.Automation.PSCustomObject])) { Add-Failure ("cost-policy.json {0} 条目必须为对象" -f $section); continue }
        foreach ($n in (Get-UnknownKeys $m @('id', 'name', 'aliases', 'tier', 'billing', 'requiresBudgetConfirmationEachCall', 'budgetGateRef', 'notes'))) {
          Add-Failure ("cost-policy.json {0} 条目存在未知或大小写不正确的键：{1}" -f $section, $n)
        }
        foreach ($field in @('id', 'name', 'tier', 'billing')) {
          $val = $m.$field
          if (-not ($val -is [string]) -or [string]::IsNullOrWhiteSpace($val)) { Add-Failure ("cost-policy.json {0} 条目字段 {1} 必须为非空字符串" -f $section, $field) }
        }
        $idVal = $m.id
        if ($idVal -is [string] -and -not [string]::IsNullOrWhiteSpace($idVal)) {
          if ($idVal -cnotmatch '^[a-z0-9][a-z0-9-]*$') { Add-Failure ("cost-policy.json 条目 id 必须为规范小写：{0}" -f $idVal) }
          $key = $idVal.ToLowerInvariant()
          if ($idCounts.ContainsKey($key)) { $idCounts[$key]++ } else { $idCounts[$key] = 1 }
          if ($aliasOwners.ContainsKey($key) -and $aliasOwners[$key] -ne $key) {
            Add-Failure ("cost-policy.json 别名/ID 冲突：{0} 同时属于 {1} 与 {2}" -f $idVal, $aliasOwners[$key], $key)
          }
          elseif (-not $aliasOwners.ContainsKey($key)) { $aliasOwners[$key] = $key }
        }
        if ($m.tier -is [string] -and $tierNames.Count -gt 0 -and ($tierNames -cnotcontains $m.tier)) { Add-Failure ("cost-policy.json 条目 {0} 的 tier 未知：{1}" -f $idVal, $m.tier) }
        if ($m.billing -is [string] -and ($allowedBilling -cnotcontains $m.billing)) { Add-Failure ("cost-policy.json 条目 {0} 的 billing 不在允许枚举：{1}" -f $idVal, $m.billing) }
        if (-not ($m.requiresBudgetConfirmationEachCall -is [bool])) { Add-Failure ("cost-policy.json 条目 {0} 的 requiresBudgetConfirmationEachCall 必须为布尔" -f $idVal) }
        elseif ($m.requiresBudgetConfirmationEachCall -eq $true) {
          if (-not ($m.budgetGateRef -is [string]) -or [string]::IsNullOrWhiteSpace($m.budgetGateRef)) { Add-Failure ("cost-policy.json 条目 {0} 需要预算确认时必须提供 budgetGateRef" -f $idVal) }
        }
        if (Test-ExactKey $m 'aliases') {
          $al = $m.aliases
          if (-not ($al -is [array])) { Add-Failure ("cost-policy.json 条目 {0} 的 aliases 必须为字符串数组" -f $idVal) }
          else {
            foreach ($a in $al) {
              if (-not ($a -is [string]) -or [string]::IsNullOrWhiteSpace($a)) { Add-Failure ("cost-policy.json 条目 {0} 的 aliases 含非字符串或空值" -f $idVal); continue }
              $aKey = $a.ToLowerInvariant()
              if ($aliasOwners.ContainsKey($aKey) -and $aliasOwners[$aKey] -ne $idVal.ToLowerInvariant()) {
                Add-Failure ("cost-policy.json 别名冲突：{0} 同时属于 {1} 与 {2}" -f $a, $aliasOwners[$aKey], $idVal.ToLowerInvariant())
              }
              elseif (-not $aliasOwners.ContainsKey($aKey)) { $aliasOwners[$aKey] = $idVal.ToLowerInvariant() }
            }
          }
        }
      }
    }
    foreach ($k in $idCounts.Keys) {
      if ($idCounts[$k] -gt 1) { Add-Failure ("cost-policy.json 存在重复 id：{0}（{1} 次）" -f $k, $idCounts[$k]) }
    }
    $memberMap = @{}
    foreach ($m in @($policy.members)) { if ($m -is [System.Management.Automation.PSCustomObject] -and $m.id -is [string]) { $memberMap[$m.id.ToLowerInvariant()] = $m } }
    foreach ($id in @('cursor', 'jimeng')) {
      if (-not $memberMap.ContainsKey($id)) { Add-Failure ("cost-policy.json 缺少成员 {0}" -f $id) }
      elseif ($memberMap[$id].tier -cne 'paid') { Add-Failure ("cost-policy.json 成员 {0} 的 tier 必须为 paid" -f $id) }
    }
    if ($memberMap.ContainsKey('cursor') -and $memberMap['cursor'].requiresBudgetConfirmationEachCall -ne $false) { Add-Failure "cost-policy.json 成员 cursor 的 requiresBudgetConfirmationEachCall 必须为 false" }
    if ($memberMap.ContainsKey('jimeng') -and $memberMap['jimeng'].requiresBudgetConfirmationEachCall -ne $true) { Add-Failure "cost-policy.json 成员 jimeng 的 requiresBudgetConfirmationEachCall 必须为 true" }
    if ($memberMap.ContainsKey('cursor') -and $memberMap['cursor'].billing -cne 'account_quota') { Add-Failure "cost-policy.json 成员 cursor 的 billing 必须为 account_quota" }
    if ($memberMap.ContainsKey('jimeng') -and $memberMap['jimeng'].billing -cne 'per_use_credits') { Add-Failure "cost-policy.json 成员 jimeng 的 billing 必须为 per_use_credits" }
    $resMap = @{}
    foreach ($r in @($policy.resources)) { if ($r -is [System.Management.Automation.PSCustomObject] -and $r.id -is [string]) { $resMap[$r.id.ToLowerInvariant()] = $r } }
    if (-not $resMap.ContainsKey('deepseek-api')) { Add-Failure "cost-policy.json resources 缺少 deepseek-api" }
    elseif ($resMap['deepseek-api'].tier -cne 'metered') { Add-Failure "cost-policy.json resources.deepseek-api 的 tier 必须为 metered" }
    if ($resMap.ContainsKey('deepseek-api')) {
      if ($resMap['deepseek-api'].billing -cne 'token_metered') { Add-Failure "cost-policy.json resources.deepseek-api 的 billing 必须为 token_metered" }
      if ($resMap['deepseek-api'].requiresBudgetConfirmationEachCall -ne $false) { Add-Failure "cost-policy.json resources.deepseek-api 的 requiresBudgetConfirmationEachCall 必须为 false" }
    }
  }
}
if ($skillText -notmatch 'cost-policy\.json') { Add-Failure "SKILL.md 未指向 references/cost-policy.json" }

$contextPath = Join-Path $skillRoot 'references\context-and-budget.md'
if ($budgets -and $budgets.project -and (Test-Path -LiteralPath $contextPath -PathType Leaf)) {
  $contextText = Read-Utf8 $contextPath
  foreach ($key in @('boundaryCard', 'functionIndex', 'taskPage', 'memory', 'archiveIndex', 'runLedger', 'worklistReadme')) {
    $b = $budgets.project.$key
    if ($null -eq $b -or $null -eq $b.maxLines -or $null -eq $b.maxBytes) {
      Add-Failure ("scripts/budgets.json 缺少 project.{0}.maxLines/maxBytes" -f $key)
      continue
    }
    $kbText = ([double]$b.maxBytes / 1024).ToString('0.###', [Globalization.CultureInfo]::InvariantCulture)
    $needle = ("≤{0} 行 / {1}KB" -f $b.maxLines, $kbText)
    if ($contextText -notmatch [regex]::Escape($needle)) {
      Add-Failure ("预算文档与 scripts/budgets.json 不一致：context-and-budget.md 缺少「{0}」（{1}）" -f $needle, $key)
    }
  }
}

$headings = Get-Headings $skillText
$mdFiles = @(Get-ChildItem -LiteralPath (Join-Path $skillRoot 'references') -File -Filter '*.md') + @(Get-Item -LiteralPath $skillPath)
$allMd = @($mdFiles) + @(Get-Item -LiteralPath (Join-Path $skillRoot 'CHANGELOG.md'))

foreach ($file in $allMd) {
  if (-not (Test-Path -LiteralPath $file.FullName)) { continue }
  $text = Read-Utf8 $file.FullName
  $rel = $file.FullName.Substring($skillRoot.Length).TrimStart('\', '/')
  $prose = @(Get-ProseLines $text)
  foreach ($line in $prose) {
    foreach ($m in [regex]::Matches($line, '\[[^\]]*\]\(([^)]+)\)')) {
      $target = $m.Groups[1].Value.Trim()
      if ($target.StartsWith('<') -and $target.EndsWith('>')) { $target = $target.Substring(1, $target.Length - 2) }
      if ($target -match '^(https?://|mailto:|#)') { continue }
      $targetPath = ($target -split '#')[0].Trim()
      if ([string]::IsNullOrWhiteSpace($targetPath)) { continue }
      $resolved = [IO.Path]::GetFullPath((Join-Path $file.DirectoryName $targetPath))
      if (-not (Test-Path -LiteralPath $resolved)) {
        Add-Failure ("{0} 的相对链接不存在：{1}" -f $rel, $target)
      }
    }
  }
  if ($file.Name -ne 'CHANGELOG.md') {
    foreach ($m in [regex]::Matches($text, '§\s*(\d+(?:\.\d+)?)')) {
      $num = $m.Groups[1].Value
      if (-not $headings.ContainsKey($num)) {
        Add-Failure ("{0} 引用了不存在的章节 §{1}" -f $rel, $num)
      }
    }
  }
}

# Snapshot checks.
$snapRoot = Join-Path $skillRoot 'snapshots'
$snapDirs = @(Get-ChildItem -LiteralPath $snapRoot -Directory | Where-Object { $_.Name -match '^v\d+\.\d+$' })
if ($snapDirs.Count -eq 0) { Add-Failure "未找到 snapshots/vX.Y" }
$sortedSnaps = @($snapDirs | Sort-Object @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$1')) } }, @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$2')) } })
$latest = $sortedSnaps | Select-Object -Last 1
if ($Version) {
  $latest = $sortedSnaps | Where-Object { $_.Name -eq $Version } | Select-Object -First 1
  if (-not $latest) { Add-Failure ("未找到指定快照：{0}" -f $Version) }
}

if ($latest) {
  $metaPath = Join-Path $latest.FullName 'meta.json'
  if (-not (Test-Path -LiteralPath $metaPath)) { Add-Failure ("{0} 缺少 meta.json" -f $latest.Name) }
  else {
    try { $meta = Read-Utf8 $metaPath | ConvertFrom-Json }
    catch { Add-Failure ("{0}/meta.json 不是合法 JSON" -f $latest.Name); $meta = $null }
    if ($meta) {
      foreach ($key in @('version', 'parent_version', 'mode', 'source', 'trigger', 'changes', 'timestamp')) {
        if (-not ($meta.PSObject.Properties.Name -contains $key)) { Add-Failure ("{0}/meta.json 缺少字段 {1}" -f $latest.Name, $key) }
      }
      if ($meta.version -ne $latest.Name) { Add-Failure ("meta.version={0} 与快照目录 {1} 不一致" -f $meta.version, $latest.Name) }
      if ($meta.parent_version) {
        $latestIndex = -1
        for ($i = 0; $i -lt $sortedSnaps.Count; $i++) {
          if ($sortedSnaps[$i].Name -eq $latest.Name) { $latestIndex = $i; break }
        }
        if ($latestIndex -gt 0) {
          $expectedParent = $sortedSnaps[$latestIndex - 1].Name
          if ($meta.parent_version -ne $expectedParent) { Add-Failure ("{0}/meta.json parent_version={1} 与前一快照 {2} 不一致" -f $latest.Name, $meta.parent_version, $expectedParent) }
        }
      }
      if (-not $meta.changes -or @($meta.changes).Count -eq 0) { Add-Failure ("{0}/meta.json 的 changes 为空" -f $latest.Name) }
    }
  }

  $rootFiles = @{}
  foreach ($f in @(Get-Item -LiteralPath $skillPath) + @(Get-ChildItem -LiteralPath (Join-Path $skillRoot 'references') -Recurse -File) + @(Get-ChildItem -LiteralPath (Join-Path $skillRoot 'scripts') -Recurse -File)) {
    $rel = $f.FullName.Substring($skillRoot.Length).TrimStart('\', '/')
    $rootFiles[$rel] = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
  }
  $snapFiles = @{}
  foreach ($f in @(Get-ChildItem -LiteralPath $latest.FullName -Recurse -File)) {
    $rel = $f.FullName.Substring($latest.FullName.Length).TrimStart('\', '/')
    if ($rel -eq 'meta.json') { continue }
    $snapFiles[$rel] = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
  }
  foreach ($rel in $rootFiles.Keys) {
    if (-not $snapFiles.ContainsKey($rel)) { Add-Failure ("快照 {0} 缺少文件：{1}" -f $latest.Name, $rel) }
    elseif ($rootFiles[$rel] -ne $snapFiles[$rel]) { Add-Failure ("快照 {0} 与根目录不一致：{1}" -f $latest.Name, $rel) }
  }
  foreach ($rel in $snapFiles.Keys) {
    if (-not $rootFiles.ContainsKey($rel)) { Add-Failure ("快照 {0} 含根目录没有的旧文件：{1}" -f $latest.Name, $rel) }
  }
}

Write-Host ""
Write-Host "Skill metrics:"
foreach ($f in @(Get-Item -LiteralPath $skillPath) + @(Get-ChildItem -LiteralPath (Join-Path $skillRoot 'references') -File -Filter '*.md' | Sort-Object Name)) {
  $lines = @(Get-Content -LiteralPath $f.FullName -Encoding UTF8).Count
  $bytes = $f.Length
  Write-Host ("  {0,-34} {1,4} lines  {2,6} bytes" -f $f.Name, $lines, $bytes)
}
if ($latest) { Write-Host ("  snapshot checked: " + $latest.Name) }

if ($script:Errors.Count -gt 0) {
  Write-Host ("FAIL: {0} error(s)" -f $script:Errors.Count) -ForegroundColor Red
  exit 1
}
Write-Host "PASS: frontmatter, links, section refs, snapshot consistency" -ForegroundColor Green
exit 0
