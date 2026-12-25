<#
.SYNOPSIS
  Validate a project's paged worklist against the leader-orchestration budgets.

.DESCRIPTION
  Lazy model (v4.0): L0/L1 need no worklists/ at all. When worklists/ exists,
  validates what is present: BOUNDARIES.md, function indexes, active task pages,
  archive indexes and archive snapshots; also runs/*.md and runs/metrics.jsonl
  when present. Optional files are not required, but once present they must
  satisfy their budget and structure. Exits 0 on PASS, 1 on any violation.
  Read-only.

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
$runsDir = Join-Path $rootPath 'runs'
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
$budgetRunLedger = $budgets.project.runLedger
$budgetWorklistReadme = $budgets.project.worklistReadme
foreach ($entry in @(
    @('boundaryCard', $budgetBoundary),
    @('functionIndex', $budgetIndex),
    @('taskPage', $budgetTaskPage),
    @('memory', $budgetMemory),
    @('archiveIndex', $budgetArchive),
    @('runLedger', $budgetRunLedger),
    @('worklistReadme', $budgetWorklistReadme)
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

$indexCount = 0
$taskPageCount = 0
$archiveIndexCount = 0
$runLedgerCount = 0
$hasWorklists = Test-Path -LiteralPath $worklistsDir -PathType Container
$boundaryPath = Join-Path $worklistsDir 'BOUNDARIES.md'
$boundaryExists = Test-Path -LiteralPath $boundaryPath -PathType Leaf

if ($hasWorklists) {
  if ($boundaryExists) {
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
  else {
    Add-Warning '未找到 worklists/BOUNDARIES.md：单 owner 低风险 L2 可免；多成员或高风险任务必须补边界卡'
  }

  $readmePath = Join-Path $worklistsDir 'README.md'
  if (Test-Path -LiteralPath $readmePath -PathType Leaf) {
    [void](Test-Budget $readmePath '工作清单导航 README.md' ([int]$budgetWorklistReadme.maxLines) ([int]$budgetWorklistReadme.maxBytes))
  }

  $memoryPath = Join-Path $worklistsDir 'MEMORY.md'
  if (Test-Path -LiteralPath $memoryPath -PathType Leaf) {
    $memoryLines = Test-Budget $memoryPath '语义记忆 MEMORY.md' ([int]$budgetMemory.maxLines) ([int]$budgetMemory.maxBytes)
    $memoryText = ($memoryLines -join "`n")
    if ($memoryText -notmatch 'M-\d+') { Add-Warning 'MEMORY.md 未包含 M-xxx 条目' }
  }

  $indexFiles = @(Get-ChildItem -LiteralPath $worklistsDir -File -Filter '*.md' |
    Where-Object { $_.Name -notin @('BOUNDARIES.md', 'README.md', 'MEMORY.md') })
  $indexCount = $indexFiles.Count

  $linkPattern = '\[[^\]]*\]\(\s*(?:<([^>\r\n]+)>|([^\s)\r\n]+))(?:\s+(?:"[^"\r\n]*"|''[^''\r\n]*''))?\s*\)'
  $pathComparison = if ([IO.Path]::DirectorySeparatorChar -eq [char]92) { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal }
  foreach ($index in $indexFiles) {
    $indexLines = Test-Budget $index.FullName ("职能索引 " + $index.Name) ([int]$budgetIndex.maxLines) ([int]$budgetIndex.maxBytes)
    $indexText = ($indexLines -join "`n")
    $indexBase = $index.BaseName
    $functionDir = Join-Path $worklistsDir $indexBase

    $linkedTaskPages = New-Object System.Collections.Generic.List[string]
    $linkMatches = [regex]::Matches($indexText, $linkPattern)
    foreach ($match in $linkMatches) {
      $target = if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
      $target = $target.Trim()
      # 跳过纯锚点和任意 URL scheme（https/mailto/file/ftp 等）
      if ($target.StartsWith('#') -or $target -match '^[a-zA-Z][a-zA-Z0-9+.-]+:') { continue }
      $targetPath = ($target -split '#', 2)[0]
      $targetPath = ($targetPath -split '\?', 2)[0]
      try { $targetPath = [Uri]::UnescapeDataString($targetPath) } catch { }
      if ([string]::IsNullOrWhiteSpace($targetPath)) { continue }
      if ($targetPath -notmatch '(?i)\.md$') { continue }
      if ($targetPath -match '[<>*?]') {
        Add-Warning ("索引 {0} 含未替换的链接占位符：{1}" -f (Get-RelativePath $index.FullName), $target)
        continue
      }
      if ([IO.Path]::IsPathRooted($targetPath)) {
        Add-Warning ("索引 {0} 含绝对路径链接，未计入任务页链接：{1}" -f (Get-RelativePath $index.FullName), $target)
        continue
      }
      try {
        $resolved = [IO.Path]::GetFullPath([IO.Path]::Combine($index.DirectoryName, $targetPath))
      }
      catch {
        Add-Failure ("索引 {0} 的链接目标无效：{1}" -f (Get-RelativePath $index.FullName), $target)
        continue
      }
      if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
        Add-Failure ("索引 {0} 的链接目标不存在：{1}" -f (Get-RelativePath $index.FullName), $target)
        continue
      }
      $linkedTaskPages.Add($resolved)
    }

    $pages = @()
    if (Test-Path -LiteralPath $functionDir -PathType Container) {
      $pages = @(Get-ChildItem -LiteralPath $functionDir -File -Filter 'T-*.md')
    }
    foreach ($page in $pages) {
      $isLinked = $false
      foreach ($linked in $linkedTaskPages) {
        if ([string]::Equals($linked, $page.FullName, $pathComparison)) { $isLinked = $true; break }
      }
      if (-not $isLinked) {
        Add-Failure ("职能索引未以 Markdown 链接指向活跃任务页：{0}（应在 {1} 中）" -f (Get-RelativePath $page.FullName), (Get-RelativePath $index.FullName))
      }
    }
  }

  $taskPages = @()
  $functionDirs = @(Get-ChildItem -LiteralPath $worklistsDir -Directory | Where-Object { $_.Name -ne 'archive' })
  foreach ($dir in $functionDirs) {
    $pages = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter 'T-*.md')
    $taskPages += $pages
    if ($pages.Count -gt 0) {
      $expectedIndex = Join-Path $worklistsDir ($dir.Name + '.md')
      if (-not (Test-Path -LiteralPath $expectedIndex -PathType Leaf)) {
        if ($pages.Count -ge 2) {
          Add-Failure ("同一职能有 {0} 个活跃任务页但缺少职能索引：{1}" -f $pages.Count, (Get-RelativePath $expectedIndex))
        }
        else {
          Add-Warning ("单个活跃任务页未建职能索引（按需可免）：{0}" -f (Get-RelativePath $expectedIndex))
        }
      }
    }
  }
  $taskPageCount = $taskPages.Count

  foreach ($page in $taskPages) {
    $lines = Test-Budget $page.FullName ("任务页 " + $page.Name) ([int]$budgetTaskPage.maxLines) ([int]$budgetTaskPage.maxBytes)
    $text = ($lines -join "`n")
    $rel = Get-RelativePath $page.FullName
    if ($text -notmatch '(?m)^##\s+契约') { Add-Failure ("任务页缺少 ## 契约：{0}" -f $rel) }
    if ($text -notmatch '(?m)^##\s+当前状态') { Add-Failure ("任务页缺少 ## 当前状态：{0}" -f $rel) }
    foreach ($field in @('状态', 'Owner', '验收', '边界', '预算', '已做改动', '下一步', '最后更新')) {
      if ($text -notmatch [regex]::Escape($field)) {
        Add-Failure ('任务页缺少字段/关键词「{0}」：{1}' -f $field, $rel)
      }
    }
    if ($text -notmatch [regex]::Escape('维护')) {
      Add-Warning ('任务页缺少建议字段「维护」：{0}' -f $rel)
    }
    if ($boundaryExists) {
      if ($text -notmatch 'BOUNDARIES\.md') { Add-Failure ("任务页未引用 BOUNDARIES.md：{0}" -f $rel) }
      if ($text -notmatch 'B-[1-5]') { Add-Failure ("任务页未引用边界条目 B-1..B-5：{0}" -f $rel) }
    }
    if ($text -match '(?m)^\s*-\s*状态[^\n]*[：:]\s*(已完成|已通过|已取消|已终止|已归档)') {
      Add-Failure ("活跃任务页状态已结束，应先收尾归档并移出活跃索引：{0}" -f $rel)
    }
  }

  $archiveIndexes = @(Get-ChildItem -LiteralPath $worklistsDir -Recurse -File -Filter '*.md' |
    Where-Object { $_.Directory.Name -eq 'archive' })
  $archiveIndexCount = $archiveIndexes.Count
  foreach ($archive in $archiveIndexes) {
    [void](Test-Budget $archive.FullName ("归档索引 " + $archive.Name) ([int]$budgetArchive.maxLines) ([int]$budgetArchive.maxBytes))
  }

  $archiveSnapshots = @(Get-ChildItem -LiteralPath $worklistsDir -Recurse -File -Filter 'T-*.md' |
    Where-Object { $_.Directory.Name -ne 'archive' -and $_.Directory.Parent -and $_.Directory.Parent.Name -eq 'archive' })
  foreach ($snap in $archiveSnapshots) {
    [void](Test-Budget $snap.FullName ("归档任务页快照 " + $snap.Name) ([int]$budgetTaskPage.maxLines) ([int]$budgetTaskPage.maxBytes))
  }
}

if (Test-Path -LiteralPath $runsDir -PathType Container) {
  $runFiles = @(Get-ChildItem -LiteralPath $runsDir -File -Filter '*.md')
  foreach ($run in $runFiles) {
    [void](Test-Budget $run.FullName ("运行台账 " + $run.Name) ([int]$budgetRunLedger.maxLines) ([int]$budgetRunLedger.maxBytes))
    $runLedgerCount++
  }
  $metricsFile = Join-Path $runsDir 'metrics.jsonl'
  if (Test-Path -LiteralPath $metricsFile -PathType Leaf) {
    $checker = Join-Path $PSScriptRoot 'check-metrics.ps1'
    if (Test-Path -LiteralPath $checker -PathType Leaf) {
      $previous = $LASTEXITCODE
      & $checker -Path $metricsFile -Quiet
      if ($LASTEXITCODE -ne 0) {
        Add-Failure ("runs/metrics.jsonl 校验失败（{0}）；运行 scripts/check-metrics.ps1 -Path runs/metrics.jsonl 查看详情" -f (Get-RelativePath $metricsFile))
      }
      $global:LASTEXITCODE = $previous
    }
    else {
      Add-Warning '缺少 scripts/check-metrics.ps1，未校验 runs/metrics.jsonl'
    }
  }
}

if (-not $Quiet) {
  Write-Host ""
  Write-Host ("Worklist check: " + $rootPath)
  Write-Host ("  mode          : {0}" -f $(if ($hasWorklists) { 'worklists present' } else { 'no worklists (L0/L1 need none)' }))
  Write-Host ("  boundary card : {0}" -f $(if ($boundaryExists) { '1' } else { '0' }))
  Write-Host ("  function index: {0}" -f $indexCount)
  Write-Host ("  active pages  : {0}" -f $taskPageCount)
  Write-Host ("  archive index : {0}" -f $archiveIndexCount)
  Write-Host ("  run ledgers   : {0}" -f $runLedgerCount)
}

if ($script:Errors.Count -gt 0) {
  Write-Host ("FAIL: {0} error(s), {1} warning(s)" -f $script:Errors.Count, $script:Warnings.Count) -ForegroundColor Red
  exit 1
}
Write-Host ("PASS: {0} warning(s)" -f $script:Warnings.Count) -ForegroundColor Green
exit 0
