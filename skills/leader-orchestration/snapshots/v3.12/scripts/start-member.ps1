<#
.SYNOPSIS
  Start a dshbridge member agent (qoder / opencode) from DSH without asking the Boss.

.DESCRIPTION
  DSH runs inside Electron with ELECTRON_RUN_AS_NODE=1 in its environment. Child
  processes inherit it, which makes Electron-based members start as plain Node and
  exit immediately. This script clears that variable for the launched member.

  Executable paths are configurable (no machine-specific path is baked in):
    -QoderExe        Qoder CN executable            (or env LEADER_QODER_EXE)
    -OpenCodeExe     OpenCode desktop executable    (or env LEADER_OPENCODE_EXE)
    -OpenCodeCliDir  OpenCode CLI folder            (or env LEADER_OPENCODE_CLI_DIR)
    -MailboxPath     dshbridge mailbox file         (default: ~/.dsh-bridge/mailbox.json)

  For OpenCode, when -OpenCodeExe is omitted the script falls back to the
  conventional per-user install location under %LOCALAPPDATA%. For Qoder CN a
  path is required: pass -QoderExe or set LEADER_QODER_EXE.

  After launching, it waits until the mailbox lists the member with a live pid
  (the same check mcp__dshbridge__list_agents uses).

.EXAMPLE
  $env:LEADER_QODER_EXE = '<Qoder CN install dir>\Qoder CN.exe'
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-member.ps1 -Member qoder

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start-member.ps1 -Member opencode `
    -OpenCodeExe '<OpenCode install dir>\OpenCode.exe'
#>
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('qoder', 'opencode')]
  [string]$Member,
  [int]$WaitSeconds = 60,
  [string]$MailboxPath = (Join-Path $env:USERPROFILE '.dsh-bridge\mailbox.json'),
  [string]$QoderExe = $env:LEADER_QODER_EXE,
  [string]$OpenCodeExe = $env:LEADER_OPENCODE_EXE,
  [string]$OpenCodeCliDir = $env:LEADER_OPENCODE_CLI_DIR
)

$ErrorActionPreference = 'Stop'

function Test-MemberOnline([string]$name) {
  if (-not (Test-Path -LiteralPath $MailboxPath)) { return $false }
  try {
    $state = [IO.File]::ReadAllText($MailboxPath) | ConvertFrom-Json
    $agent = $state.agents.$name
    if ($null -eq $agent -or -not $agent.pid) { return $false }
    return [bool](Get-Process -Id ([int]$agent.pid) -ErrorAction SilentlyContinue)
  } catch { return $false }
}

if (Test-MemberOnline $Member) {
  Write-Output "$Member already online"
  exit 0
}

# Clear Electron's Node-mode switch for the child process only.
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

if ($Member -eq 'qoder') {
  if ([string]::IsNullOrWhiteSpace($QoderExe)) {
    throw "Qoder CN path is not configured. Pass -QoderExe '<Qoder CN install dir>\Qoder CN.exe' or set LEADER_QODER_EXE."
  }
  if (-not (Test-Path -LiteralPath $QoderExe)) { throw "Qoder CN not found: $QoderExe" }
  Start-Process -FilePath $QoderExe -WorkingDirectory (Split-Path -Parent $QoderExe)
}
else {
  if ([string]::IsNullOrWhiteSpace($OpenCodeExe)) {
    $OpenCodeExe = Join-Path $env:LOCALAPPDATA 'Programs\ai.opencode.desktop\OpenCode.exe'
  }
  if (-not (Test-Path -LiteralPath $OpenCodeExe)) {
    throw "OpenCode desktop not found: $OpenCodeExe. Pass -OpenCodeExe '<OpenCode install dir>\OpenCode.exe' or set LEADER_OPENCODE_EXE."
  }
  # Make sure the CLI background service is running; the desktop app connects to it.
  if ([string]::IsNullOrWhiteSpace($OpenCodeCliDir)) {
    $OpenCodeCliDir = Join-Path $env:APPDATA 'ai.opencode.desktop\cli'
  }
  $cli = $null
  if (Test-Path -LiteralPath $OpenCodeCliDir) {
    $cli = Get-ChildItem -LiteralPath $OpenCodeCliDir -Recurse -Filter 'opencode-cli.exe' -ErrorAction SilentlyContinue |
      Sort-Object FullName -Descending | Select-Object -First 1
  }
  if ($cli) { & $cli.FullName service start *> $null }
  Start-Process -FilePath $OpenCodeExe
}

$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 1000
  if (Test-MemberOnline $Member) { Write-Output "$Member online"; exit 0 }
}

throw "$Member did not become online in dshbridge within $WaitSeconds seconds"
