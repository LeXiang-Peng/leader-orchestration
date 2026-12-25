<#
.SYNOPSIS
  Create a new leader-orchestration skill snapshot and update version pointers.

.DESCRIPTION
  Copies SKILL.md, references/ and scripts/ into snapshots/<Version>/, writes
  meta.json, and (when run from this repository) updates the README skill badge
  and the required-files list in scripts/validate-repo.mjs.

  It does not write CHANGELOG.md: add the release section yourself, then run
  scripts/validate-skill.ps1 and node scripts/validate-repo.mjs.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\new-version.ps1 -Version v3.5 -Mode feedback -Source "Boss: ..." -Trigger "..." -Change "SKILL.md ..."
#>
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [ValidateSet('feedback', 'research', 'hybrid')][string]$Mode = 'feedback',
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$Trigger,
  [Parameter(Mandatory = $true)][string[]]$Change,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

if ($Version -notmatch '^v\d+\.\d+$') {
  Write-Host "ERROR: Version must look like v3.5"
  exit 1
}

$skillRoot = Split-Path -Parent $PSScriptRoot
$snapRoot = Join-Path $skillRoot 'snapshots'

function Get-SortedSnapshots {
  return @(Get-ChildItem -LiteralPath $snapRoot -Directory |
    Where-Object { $_.Name -match '^v\d+\.\d+$' } |
    Sort-Object @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$1')) } },
                @{ Expression = { [int](($_.Name -replace '^v(\d+)\.(\d+)$', '$2')) } })
}

$newSnap = Join-Path $snapRoot $Version
if ((Test-Path -LiteralPath $newSnap) -and -not $Force) {
  Write-Host ("ERROR: snapshot already exists: {0} (use -Force to replace)" -f $Version)
  exit 1
}

$snapDirs = @(Get-SortedSnapshots | Where-Object { $_.Name -ne $Version })
if ($snapDirs.Count -eq 0) {
  Write-Host ("ERROR: no parent snapshot found under snapshots/ (excluding {0})" -f $Version)
  exit 1
}
$parent = $snapDirs | Select-Object -Last 1
if ([version]($Version.Substring(1)) -le [version]($parent.Name.Substring(1))) {
  Write-Host ("ERROR: Version {0} must be greater than parent {1}" -f $Version, $parent.Name)
  exit 1
}

if (Test-Path -LiteralPath $newSnap) {
  Remove-Item -LiteralPath $newSnap -Recurse -Force
}

New-Item -ItemType Directory -Force -Path $newSnap | Out-Null
Copy-Item -LiteralPath (Join-Path $skillRoot 'SKILL.md') -Destination (Join-Path $newSnap 'SKILL.md') -Force
Copy-Item -LiteralPath (Join-Path $skillRoot 'references') -Destination $newSnap -Recurse -Force
Copy-Item -LiteralPath (Join-Path $skillRoot 'scripts') -Destination $newSnap -Recurse -Force

$meta = [ordered]@{
  version = $Version
  parent_version = $parent.Name
  mode = $Mode
  source = $Source
  trigger = $Trigger
  changes = @($Change)
  timestamp = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
$metaJson = ($meta | ConvertTo-Json -Depth 5) + "`n"
[IO.File]::WriteAllText((Join-Path $newSnap 'meta.json'), $metaJson, $utf8)

# Repo root is three levels above scripts/: scripts -> leader-orchestration -> skills -> repo.
$repoRoot = Split-Path -Parent (Split-Path -Parent $skillRoot)

$readme = Join-Path $repoRoot 'README.md'
if (Test-Path -LiteralPath $readme -PathType Leaf) {
  $text = [IO.File]::ReadAllText($readme, [Text.Encoding]::UTF8)
  $badgePattern = '\[!\[Skill v\d+\.\d+\]\(https://img\.shields\.io/badge/skill-v\d+\.\d+-8b5cf6\)\]'
  $badge = ('[![Skill {0}](https://img.shields.io/badge/skill-{0}-8b5cf6)]' -f $Version)
  if ($text -notmatch $badgePattern) {
    Write-Host "WARN: README skill badge not found; update it manually"
  }
  else {
    $newText = [regex]::Replace($text, $badgePattern, $badge, 1)
    [IO.File]::WriteAllText($readme, $newText, $utf8)
  }
}

$repoValidator = Join-Path $repoRoot 'scripts\validate-repo.mjs'
if (Test-Path -LiteralPath $repoValidator -PathType Leaf) {
  $vtext = [IO.File]::ReadAllText($repoValidator, [Text.Encoding]::UTF8)
  $newRel = 'skills/leader-orchestration/snapshots/{0}/SKILL.md' -f $Version
  if ($vtext -notmatch [regex]::Escape($newRel)) {
    $parentLine = "  'skills/leader-orchestration/snapshots/$($parent.Name)/SKILL.md',"
    $newLine = "  '$newRel',"
    if ($vtext.Contains($parentLine)) {
      $vtext = $vtext.Replace($parentLine, $parentLine + "`n" + $newLine)
      [IO.File]::WriteAllText($repoValidator, $vtext, $utf8)
    }
    else {
      Write-Host "WARN: parent entry not found in scripts/validate-repo.mjs; add the new snapshot manually"
    }
  }
}

Write-Host ("Created snapshot {0} (parent {1})." -f $Version, $parent.Name)
Write-Host "Next: add the CHANGELOG.md release section, then run validate-skill.ps1 and validate-repo.mjs."
