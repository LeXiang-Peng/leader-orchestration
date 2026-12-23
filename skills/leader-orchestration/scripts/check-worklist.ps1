<#
.SYNOPSIS
  Validate a project's paged worklist against the leader-orchestration budgets.

.DESCRIPTION
  Checks worklists/BOUNDARIES.md, function indexes, active task pages, and
  quarterly archive indexes. Exits 0 on PASS, 1 on any violation. Read-only.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-worklist.ps1 -Root <project-dir>
#>
param(
  [string]$Root = (Get-Location).Path,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$rootPath = [IO.Path]::GetFullPath($Root)
$worklistsDir = Join-Path $rootPath 'worklists'
$script:Errors = New-Object System.Collections.Generic.List[string]
$script:Warnings = New-Object System.Collections.Generic.List[string]

$budgetsPath = Join-Path $PSScriptRoot 'budgets.json'
if (-not (Test-Path -LiteralPath $budgetsPath -PathType Leaf)) {
  Write-Host "ERROR: missing scripts/budgets.json" -ForegroundColor Red
  exit 1
}
try {
  $budgets = (Get-Content -LiteralPath $budgetsPath -Raw -Encoding UTF8) | ConvertFrom-Json
}
catch {
  Write-Host ("ERROR: scripts/budgets.json is not valid JSON: " + $_.Exception.Message) -ForegroundColor Red
  exit 1
}
$budgetBoundary = $budgets.project.boundaryCard
$budgetIndex = $budgets.project.functionIndex
$budgetTaskPage = $budgets.project.taskPage
$budgetMemory = $budgets.project.memory
$budgetArchive = $budgets.project.archiveIndex
foreach ($entry in @(
    @('boundaryCard', $budgetBoundary),
    @('functionIndex', $budgetIndex),
    @('taskPage', $budgetTaskPage),
    @('memory', $budgetMemory),
    @('archiveIndex', $budgetArchive)
  )) {
  $budgetName = $entry[0]
  $budgetValue = $entry[1]
  if ($null -eq $budgetValue -or $null -eq $budgetValue.maxLines -or $null -eq $budgetValue.maxBytes) {
    Write-Host ("ERROR: budgets.json missing project.{0}.maxLines/maxBytes" -f $budgetName) -ForegroundColor Red
    exit 1
  }
}

function Add-Failure([string]$message) {
  $script:Errors.Add($message)
  Write-Host ("ERROR: " + $message) -ForegroundColor Red
}

function Add-Warning([string]$message) {
  $script:Warnings.Add($message)
  if (-not $Quiet) { Write-Host ("WARN:  " + $message) -ForegroundColor Yellow }
}

function Get-RelativePath([string]$path) {
  $full = [IO.Path]::GetFullPath($path)
  if ($full.StartsWith($rootPath, [StringComparison]::OrdinalIgnoreCase)) {
    return $full.Substring($rootPath.Length).TrimStart('\', '/')
  }
  return $full
}

function Get-Utf8Lines([string]$path) {
  return @(Get-Content -LiteralPath $path -Encoding UTF8)
}

function Test-Budget([string]$path, [string]$label, [int]$maxLines, [int]$maxBytes) {
  $lines = Get-Utf8Lines $path
  $bytes = (Get-Item -LiteralPath $path).Length
  $rel = Get-RelativePath $path
  if ($lines.Count -gt $maxLines) {
    Add-Failure ("{0} 超过 {1} 行上限：{2} 行（{3}）" -f $label, $maxLines, $lines.Count, $rel)
  }
  if ($bytes -gt $maxBytes) {
    Add-Failure ("{0} 超过 {1} 字节上限：{2} 字节（{3}）" -f $label, $maxBytes, $bytes, $rel)
  }
  return $lines
}

if (-not (Test-Path -LiteralPath $worklistsDir -PathType Container)) {
  Add-Failure ("缺少 worklists/ 目录：{0}" -f $worklistsDir)
  Write-Host "FAIL: worklist check" -ForegroundColor Red
  exit 1
}

$boundaryPath = Join-Path $worklistsDir 'BOUNDARIES.md'
if (-not (Test-Path -LiteralPath $boundaryPath -PathType Leaf)) {
  Add-Failure "缺少项目边界卡 worklists/BOUNDARIES.md"
}
else {
  $boundaryLines = Test-Budget $boundaryPath '边界卡' ([int]$budgetBoundary.maxLines) ([int]$budgetBoundary.maxBytes)
  $boundaryText = ($boundaryLines -join "`n")
  foreach ($marker in @('B-1', 'B-2', 'B-3', 'B-4', 'B-5')) {
    if ($boundaryText -notmatch [regex]::Escape($marker)) {
      Add-Failure ("边界卡缺少必填块 {0}（{1}）" -f $marker, (Get-RelativePath $boundaryPath))
    }
  }
  if ($boundaryText -notmatch '一定不能做|红线') {
    Add-Warning '边界卡未出现「红线/一定不能做」表述，请确认 B-2 已写明禁止事项'
  }
}

$memoryPath = Join-Path $worklistsDir 'MEMORY.md'
if (Test-Path -LiteralPath $memoryPath -PathType Leaf) {
  $memoryLines = Test-Budget $memoryPath '语义记忆 MEMORY.md' ([int]$budgetMemory.maxLines) ([int]$budgetMemory.maxBytes)
  $memoryText = ($memoryLines -join "`n")
  if ($memoryText -notmatch 'M-\d+') { Add-Warning 'MEMORY.md 未包含 M-xxx 条目' }
}

$indexFiles = @()
if (Test-Path -LiteralPath $worklistsDir -PathType Container) {
  $indexFiles = @(Get-ChildItem -LiteralPath $worklistsDir -File -Filter '*.md' |
    Where-Object { $_.Name -notin @('BOUNDARIES.md', 'README.md', 'MEMORY.md') })
}
if ($indexFiles.Count -eq 0) {
  Add-Failure "未找到职能索引 worklists/<function>.md"
}

$indexedTaskNames = @{}
$indexCount = 0
foreach ($index in $indexFiles) {
  $indexCount++
  $indexLines = Test-Budget $index.FullName ("职能索引 " + $index.Name) ([int]$budgetIndex.maxLines) ([int]$budgetIndex.maxBytes)
  $indexText = ($indexLines -join "`n")
  $indexBase = $index.BaseName
  $functionDir = Join-Path $worklistsDir $indexBase

  # Validate local .md links in the index.
  $linkMatches = [regex]::Matches($indexText, '\[[^\]]*\]\(([^)]+)\)')
  foreach ($match in $linkMatches) {
    $target = $match.Groups[1].Value.Trim()
    if ($target.StartsWith('<') -and $target.EndsWith('>')) {
      $target = $target.Substring(1, $target.Length - 2)
    }
    if ($target -match '^(https?://|mailto:|#)') { continue }
    $targetPath = ($target -split '#')[0].Trim()
    if ([string]::IsNullOrWhiteSpace($targetPath)) { continue }
    if ($targetPath -notmatch '\.md$') { continue }
    if ($targetPath -match '[<>*?]') {
      Add-Warning ("索引 {0} 含未替换的链接占位符：{1}" -f (Get-RelativePath $index.FullName), $target)
      continue
    }
    try {
      $resolved = [IO.Path]::GetFullPath((Join-Path $worklistsDir $targetPath))
    }
    catch {
      Add-Failure ("索引 {0} 的链接目标无效：{1}" -f (Get-RelativePath $index.FullName), $target)
      continue
    }
    if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
      Add-Failure ("索引 {0} 的链接目标不存在：{1}" -f (Get-RelativePath $index.FullName), $target)
    }
  }

  $pages = @()
  if (Test-Path -LiteralPath $functionDir -PathType Container) {
    $pages = @(Get-ChildItem -LiteralPath $functionDir -File -Filter 'T-*.md')
  }
  foreach ($page in $pages) {
    $indexedTaskNames[$page.Name] = $true
    if ($indexText -notmatch [regex]::Escape($page.Name)) {
      Add-Failure ("职能索引未链接活跃任务页：{0}（应在 {1} 中）" -f (Get-RelativePath $page.FullName), (Get-RelativePath $index.FullName))
    }
  }
}

$taskPages = @()
if (Test-Path -LiteralPath $worklistsDir -PathType Container) {
  $functionDirs = @(Get-ChildItem -LiteralPath $worklistsDir -Directory | Where-Object { $_.Name -ne 'archive' })
  foreach ($dir in $functionDirs) {
    $pages = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter 'T-*.md')
    $taskPages += $pages
    if ($pages.Count -gt 0) {
      $expectedIndex = Join-Path $worklistsDir ($dir.Name + '.md')
      if (-not (Test-Path -LiteralPath $expectedIndex -PathType Leaf)) {
        Add-Failure ("任务页目录缺少对应职能索引：{0}" -f (Get-RelativePath $expectedIndex))
      }
    }
  }
}

foreach ($page in $taskPages) {
  $lines = Test-Budget $page.FullName ("任务页 " + $page.Name) ([int]$budgetTaskPage.maxLines) ([int]$budgetTaskPage.maxBytes)
  $text = ($lines -join "`n")
  $rel = Get-RelativePath $page.FullName
  if ($text -notmatch '(?m)^##\s+契约') { Add-Failure ("任务页缺少 ## 契约：{0}" -f $rel) }
  if ($text -notmatch '(?m)^##\s+当前状态') { Add-Failure ("任务页缺少 ## 当前状态：{0}" -f $rel) }
  foreach ($field in @('状态', 'Owner', '验收', '边界', '预算', '已做改动', '下一步', '最后更新', '维护')) {
    if ($text -notmatch [regex]::Escape($field)) {
      Add-Failure ('任务页缺少字段/关键词「{0}」：{1}' -f $field, $rel)
    }
  }
  if ($text -notmatch 'BOUNDARIES\.md') { Add-Failure ("任务页未引用 BOUNDARIES.md：{0}" -f $rel) }
  if ($text -notmatch 'B-[1-5]') { Add-Failure ("任务页未引用边界条目 B-1..B-5：{0}" -f $rel) }
  if ($text -match '(?m)^\s*-\s*状态[^\n]*[：:]\s*(已完成|已通过|已取消|已终止|已归档)') {
    Add-Failure ("活跃任务页状态已结束，应先收尾归档并移出活跃索引：{0}" -f $rel)
  }
  $functionName = Split-Path -Leaf (Split-Path -Parent $page.FullName)
  if ($indexedTaskNames.ContainsKey($page.Name) -and -not (Test-Path -LiteralPath (Join-Path $worklistsDir ($functionName + '.md')) -PathType Leaf)) {
    Add-Failure ("任务页缺少所属职能索引：{0}" -f $rel)
  }
}

$archiveIndexes = @()
if (Test-Path -LiteralPath $worklistsDir -PathType Container) {
  $archiveIndexes = @(Get-ChildItem -LiteralPath $worklistsDir -Recurse -File -Filter '*.md' |
    Where-Object { $_.Directory.Name -eq 'archive' })
}
foreach ($archive in $archiveIndexes) {
  [void](Test-Budget $archive.FullName ("归档索引 " + $archive.Name) ([int]$budgetArchive.maxLines) ([int]$budgetArchive.maxBytes))
}

if (-not $Quiet) {
  Write-Host ""
  Write-Host ("Worklist check: " + $rootPath)
  Write-Host ("  boundary card : {0}" -f $(if (Test-Path -LiteralPath $boundaryPath) { '1' } else { '0' }))
  Write-Host ("  function index: {0}" -f $indexCount)
  Write-Host ("  active pages  : {0}" -f $taskPages.Count)
  Write-Host ("  archive index : {0}" -f $archiveIndexes.Count)
}

if ($script:Errors.Count -gt 0) {
  Write-Host ("FAIL: {0} error(s), {1} warning(s)" -f $script:Errors.Count, $script:Warnings.Count) -ForegroundColor Red
  exit 1
}
Write-Host ("PASS: {0} warning(s)" -f $script:Warnings.Count) -ForegroundColor Green
exit 0
