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
}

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

$contextPath = Join-Path $skillRoot 'references\context-and-budget.md'
if ($budgets -and $budgets.project -and (Test-Path -LiteralPath $contextPath -PathType Leaf)) {
  $contextText = Read-Utf8 $contextPath
  foreach ($key in @('boundaryCard', 'functionIndex', 'taskPage', 'memory', 'archiveIndex')) {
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
