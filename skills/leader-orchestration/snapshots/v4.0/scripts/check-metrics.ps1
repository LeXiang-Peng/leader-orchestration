<#
.SYNOPSIS
  Validate a leader-orchestration metrics JSONL file (runs/metrics.jsonl).

.DESCRIPTION
  Each non-empty line must be one JSON object with the v4.0 metrics schema.
  Read-only. Exits 0 on PASS, 1 on any violation.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-metrics.ps1 -Path examples\runs\metrics.jsonl
#>
param(
  [Parameter(Mandatory = $true)][string]$Path,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$errors = New-Object System.Collections.Generic.List[string]

if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
  Write-Host ("ERROR: metrics file not found: {0}" -f $Path) -ForegroundColor Red
  exit 1
}

$required = @('task', 'level', 'mode', 'reworkRounds', 'firstPassAccept', 'independentVerify', 'blocked', 'stallStop', 'durationMin', 'tokens', 'calls', 'failureCause', 'lesson')
$modes = @('orchestrated', 'single-agent', 'mixed')
$verifyStates = @('pass', 'fail', 'pending', 'not_required')
$causes = @('none', 'rule', 'model', 'env', 'requirement')

$lines = @(Get-Content -LiteralPath $Path -Encoding UTF8)
$count = 0
$lineNo = 0
foreach ($line in $lines) {
  $lineNo++
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $count++
  $obj = $null
  try {
    $obj = $line | ConvertFrom-Json
  }
  catch {
    $errors.Add(("line {0}: invalid JSON" -f $lineNo))
    continue
  }
  if ($null -eq $obj -or -not ($obj -is [System.Management.Automation.PSCustomObject])) {
    $errors.Add(("line {0}: must be a JSON object" -f $lineNo))
    continue
  }
  $names = @($obj.PSObject.Properties.Name)
  foreach ($field in $required) {
    if ($names -notcontains $field) { $errors.Add(("line {0}: missing field '{1}'" -f $lineNo, $field)) }
  }
  if ($names -contains 'task') {
    $v = $obj.task
    if (-not ($v -is [string]) -or [string]::IsNullOrWhiteSpace($v)) { $errors.Add(("line {0}: task must be a non-empty string" -f $lineNo)) }
  }
  if ($names -contains 'level') {
    $v = $obj.level
    if (-not ($v -is [string]) -or $v -ne 'L2') { $errors.Add(("line {0}: level must be 'L2'" -f $lineNo)) }
  }
  if ($names -contains 'mode') {
    $v = $obj.mode
    if (-not ($v -is [string]) -or ($modes -notcontains $v)) { $errors.Add(("line {0}: mode must be one of {1}" -f $lineNo, ($modes -join '/'))); }
  }
  if ($names -contains 'reworkRounds') {
    $v = $obj.reworkRounds
    if (-not (($v -is [int]) -or ($v -is [long])) -or $v -lt 0) { $errors.Add(("line {0}: reworkRounds must be an integer >= 0" -f $lineNo)) }
  }
  if ($names -contains 'firstPassAccept' -and -not ($obj.firstPassAccept -is [bool])) { $errors.Add(("line {0}: firstPassAccept must be boolean" -f $lineNo)) }
  if ($names -contains 'blocked' -and -not ($obj.blocked -is [bool])) { $errors.Add(("line {0}: blocked must be boolean" -f $lineNo)) }
  if ($names -contains 'stallStop' -and -not ($obj.stallStop -is [bool])) { $errors.Add(("line {0}: stallStop must be boolean" -f $lineNo)) }
  if ($names -contains 'independentVerify') {
    $v = $obj.independentVerify
    if (-not ($v -is [string]) -or ($verifyStates -notcontains $v)) { $errors.Add(("line {0}: independentVerify must be one of {1}" -f $lineNo, ($verifyStates -join '/'))); }
  }
  if ($names -contains 'failureCause') {
    $v = $obj.failureCause
    if (-not ($v -is [string]) -or ($causes -notcontains $v)) { $errors.Add(("line {0}: failureCause must be one of {1}" -f $lineNo, ($causes -join '/'))); }
  }
  if ($names -contains 'lesson' -and -not ($obj.lesson -is [string])) { $errors.Add(("line {0}: lesson must be string" -f $lineNo)) }
  foreach ($nf in @('durationMin', 'tokens', 'calls')) {
    if ($names -notcontains $nf) { continue }
    $v = $obj.$nf
    if ($null -eq $v) { continue }
    if ($nf -eq 'durationMin') {
      if (-not (($v -is [int]) -or ($v -is [long]) -or ($v -is [double]) -or ($v -is [decimal])) -or $v -lt 0) { $errors.Add(("line {0}: durationMin must be number >= 0 or null" -f $lineNo)) }
    }
    else {
      if (-not (($v -is [int]) -or ($v -is [long])) -or $v -lt 0) { $errors.Add(("line {0}: {1} must be integer >= 0 or null" -f $lineNo, $nf)) }
    }
  }
  if (($names -contains 'firstPassAccept') -and ($names -contains 'reworkRounds') -and ($obj.firstPassAccept -is [bool]) -and (($obj.reworkRounds -is [int]) -or ($obj.reworkRounds -is [long]))) {
    if ($obj.firstPassAccept -and $obj.reworkRounds -ne 0) { $errors.Add(("line {0}: firstPassAccept=true requires reworkRounds=0" -f $lineNo)) }
  }
  if (($names -contains 'firstPassAccept') -and ($names -contains 'independentVerify') -and ($obj.firstPassAccept -is [bool]) -and ($obj.independentVerify -is [string])) {
    if ($obj.firstPassAccept -and (@('fail', 'pending') -contains $obj.independentVerify)) { $errors.Add(("line {0}: firstPassAccept=true conflicts with independentVerify={1}" -f $lineNo, $obj.independentVerify)) }
  }
}

if ($count -eq 0) { $errors.Add('metrics file has no rows') }

if ($errors.Count -gt 0) {
  foreach ($e in $errors) { Write-Host ("ERROR: " + $e) -ForegroundColor Red }
  Write-Host ("FAIL: {0} metrics error(s) in {1}" -f $errors.Count, $Path) -ForegroundColor Red
  exit 1
}
if (-not $Quiet) { Write-Host ("PASS: {0} metrics row(s) valid ({1})" -f $count, $Path) -ForegroundColor Green }
exit 0
