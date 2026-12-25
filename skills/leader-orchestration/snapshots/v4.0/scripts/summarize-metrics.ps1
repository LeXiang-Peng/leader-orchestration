<#
.SYNOPSIS
  Summarize a leader-orchestration metrics JSONL file.

.DESCRIPTION
  Reads runs/metrics.jsonl and prints task count, first-pass rate, average
  rework rounds, blocked / stall-stop rates, independent verification and
  failure-cause distribution, plus duration / token / call totals when measured.
  Read-only. First runs check-metrics.ps1 for schema validation; exits 1 if
  the file is missing or fails validation (no misleading summary is printed).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\summarize-metrics.ps1 -Path examples\runs\metrics.jsonl
#>
param(
  [Parameter(Mandatory = $true)][string]$Path
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
  Write-Host ("ERROR: metrics file not found: {0}" -f $Path) -ForegroundColor Red
  exit 1
}

$checker = Join-Path $PSScriptRoot 'check-metrics.ps1'
if (-not (Test-Path -LiteralPath $checker -PathType Leaf)) {
  Write-Host 'ERROR: missing scripts/check-metrics.ps1' -ForegroundColor Red
  exit 1
}
& $checker -Path $Path -Quiet
if ($LASTEXITCODE -ne 0) { exit 1 }

$rows = @()
$lineNo = 0
foreach ($line in @(Get-Content -LiteralPath $Path -Encoding UTF8)) {
  $lineNo++
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  try { $obj = $line | ConvertFrom-Json }
  catch { Write-Host ("ERROR: line {0}: invalid JSON" -f $lineNo) -ForegroundColor Red; exit 1 }
  if ($null -eq $obj -or -not ($obj -is [System.Management.Automation.PSCustomObject])) {
    Write-Host ("ERROR: line {0}: must be a JSON object" -f $lineNo) -ForegroundColor Red
    exit 1
  }
  $rows += $obj
}
if ($rows.Count -eq 0) { Write-Host 'ERROR: metrics file has no rows' -ForegroundColor Red; exit 1 }

$total = $rows.Count
$firstPass = @($rows | Where-Object { $_.firstPassAccept -eq $true }).Count
$reworkValues = @($rows | ForEach-Object { [double]$_.reworkRounds })
$avgRework = ($reworkValues | Measure-Object -Average).Average
$blocked = @($rows | Where-Object { $_.blocked -eq $true }).Count
$stallStop = @($rows | Where-Object { $_.stallStop -eq $true }).Count
$durations = @($rows | Where-Object { $null -ne $_.durationMin } | ForEach-Object { [double]$_.durationMin })
$tokens = @($rows | Where-Object { $null -ne $_.tokens } | ForEach-Object { [double]$_.tokens })
$calls = @($rows | Where-Object { $null -ne $_.calls } | ForEach-Object { [double]$_.calls })

function Format-Rate([int]$n, [int]$d) {
  if ($d -le 0) { return 'n/a' }
  return ('{0:P1}' -f ($n / $d))
}

Write-Output ("Metrics summary: {0}" -f $Path)
Write-Output ("  tasks                : {0}" -f $total)
Write-Output ("  firstPassRate        : {0} ({1}/{2})" -f (Format-Rate $firstPass $total), $firstPass, $total)
Write-Output ("  avgReworkRounds      : {0:N2}" -f $avgRework)
Write-Output ("  blockedRate          : {0} ({1}/{2})" -f (Format-Rate $blocked $total), $blocked, $total)
Write-Output ("  stallStopRate        : {0} ({1}/{2})" -f (Format-Rate $stallStop $total), $stallStop, $total)

$verifyGroups = $rows | Group-Object { [string]$_.independentVerify } | Sort-Object Name
Write-Output ("  independentVerify    : {0}" -f (($verifyGroups | ForEach-Object { "{0}={1}" -f $_.Name, $_.Count }) -join ', '))
$causeGroups = $rows | Group-Object { [string]$_.failureCause } | Sort-Object Name
Write-Output ("  failureCause         : {0}" -f (($causeGroups | ForEach-Object { "{0}={1}" -f $_.Name, $_.Count }) -join ', '))

if ($durations.Count -gt 0) {
  $m = $durations | Measure-Object -Sum -Average
  Write-Output ("  durationMin          : measured={0}/{1}, avg={2:N1}, total={3:N1}" -f $durations.Count, $total, $m.Average, $m.Sum)
}
else { Write-Output '  durationMin          : unmeasured' }

if ($tokens.Count -gt 0) {
  $m = $tokens | Measure-Object -Sum -Average
  Write-Output ("  tokens               : measured={0}/{1}, total={2:N0}" -f $tokens.Count, $total, $m.Sum)
}
else { Write-Output '  tokens               : unmeasured' }

if ($calls.Count -gt 0) {
  $m = $calls | Measure-Object -Sum
  Write-Output ("  calls                : measured={0}/{1}, total={2:N0}" -f $calls.Count, $total, $m.Sum)
}
else { Write-Output '  calls                : unmeasured' }
exit 0
