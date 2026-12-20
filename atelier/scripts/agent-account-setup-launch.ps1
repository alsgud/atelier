# Runs the one-time agent account setup (agent-account-setup.ps1) from one Inbox approval.
# Why: the setup needs an administrator, and an approved command runs unelevated with no window, for at most 15
# minutes. This asks Windows for an administrator window (the usual consent prompt), runs the setup there with its
# output saved to <your .atelier>\runs\agent-account-setup\setup.log, waits for it to finish, and prints the
# self-check and the result, so they reach the Inbox. The window stays open until you press Enter; this does not wait
# for that. Safe to run twice: the setup only repairs what is there, and a second run while one is going is refused.
#   -DryRun   runs the setup's own -DryRun through the same steps, here, with no prompt and no window. No changes.
#   -Report   prints the result of the last run again, from its log (if the wait ran out before the setup finished).
# -InWindow, -Log, -OwnerSid and -AtelierHome are how this script starts itself in the administrator window.
param([switch]$DryRun, [switch]$Report, [switch]$InWindow, [string]$Log, [string]$OwnerSid, [string]$AtelierHome)
$ErrorActionPreference = 'Stop'

$Marker = 'Setup window finished, exit code'   # the last line of a log whose setup ran to the end
$Powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$WaitSeconds = 840   # the Inbox stops an approved command at 15 minutes; answer it before that

function Get-Sid { [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
function Get-AtelierHome { if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' } }
function Get-LogPath { Join-Path (Get-AtelierHome) 'runs\agent-account-setup\setup.log' }

# The log is read while the administrator window is still writing it, so share both ways.
function Read-Log([string]$LogFile) {
  if (-not (Test-Path -LiteralPath $LogFile)) { return @() }
  $f = [IO.File]::Open($LogFile, 'Open', 'Read', 'ReadWrite')
  try { return @((New-Object IO.StreamReader($f)).ReadToEnd() -split "`r?`n" | Where-Object { $_.Trim() }) }
  finally { $f.Dispose() }
}

function Get-ExitCode([string[]]$Lines) {
  if ($Lines.Count -and $Lines[-1] -match "^$Marker (-?\d+)") { return [int]$Matches[1] }
  return $null
}

# The setup's arguments: the same ones "atelier setup agent-account" passes, including a custom agentRoot.
function Get-SetupArgs([switch]$Dry) {
  $atelierDir = Get-AtelierHome
  $list = @('-AtelierHome', $atelierDir)
  try {
    $root = (Get-Content -LiteralPath (Join-Path $atelierDir 'config.json') -Raw -ErrorAction Stop | ConvertFrom-Json).agentRoot
    if ($root) { $list += '-Root', $root }
  } catch {}
  if ($Dry) { $list += '-DryRun' }
  return $list
}

# Run the setup as its own process, showing each line and saving it as it comes, so the log is there even if the
# window is closed half way. Holding the log open is what refuses a second run.
function Invoke-Logged([string]$Setup, [string]$LogFile, [string]$ExpectedSid, [switch]$Dry) {
  try { $w = New-Object IO.StreamWriter($LogFile, $false, (New-Object Text.UTF8Encoding($false))) }
  catch { Write-Host "Could not write $LogFile. If the setup is already running in another window, let that one finish. $($_.Exception.Message)"; return }
  $w.AutoFlush = $true
  try {
    # Elevated with a different administrator's password, the setup would save the account's password for them
    # and check that their files are private, not yours.
    if ($ExpectedSid -and (Get-Sid) -ne $ExpectedSid) {
      $why = "The administrator window opened as $env:USERNAME, not as you, so nothing was changed. Your own Windows account needs to be an administrator for this setup."
      Write-Host $why; $w.WriteLine($why); $w.WriteLine("$Marker 2"); return
    }
    $setupArgs = Get-SetupArgs -Dry:$Dry
    $ErrorActionPreference = 'Continue'   # in PowerShell 5.1 a native stderr line would otherwise stop the run
    & $Powershell -NoProfile -ExecutionPolicy Bypass -File $Setup @setupArgs 2>&1 |
      ForEach-Object { $line = "$_"; Write-Host $line; $w.WriteLine($line) }
    $w.WriteLine("$Marker $LASTEXITCODE")
  } finally { $w.Dispose() }
}

# What the owner and the lead see: the self-check (with the reason for anything that did not pass), then the result.
# The result comes last because the Inbox keeps the end of the output. Returns the setup's exit code (3: no result).
function Write-Result([string]$LogFile) {
  $lines = @(Read-Log $LogFile)
  $code = Get-ExitCode $lines
  if ($null -eq $code) { Write-Host "RESULT: no finished setup run to report. Any output is in $LogFile"; return 3 }
  $shown = @(); $checks = 0; $dry = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -cmatch '^(PASS|FAIL|SKIP)  \d+\.') {
      $checks++; $shown += $lines[$i]
      if ($Matches[1] -ne 'PASS') { $shown += $lines[$i + 1] }
    } elseif ($lines[$i] -match '^\s+would check \d+\.') { $checks++; $shown += $lines[$i] }
    elseif ($lines[$i] -match '^Setup stopped early:|could not fully remove|^\d+ passed, \d+ failed') { $shown += $lines[$i] }
    elseif ($lines[$i] -match '^Dry run finished') { $dry = $true; $shown += $lines[$i] }
  }
  # Refused before the self-check (not an administrator, no git, someone else's account): show what it said.
  if (-not $checks) { $shown = @($lines | Select-Object -SkipLast 1 | Select-Object -Last 8) }
  Write-Host ''
  Write-Host 'Self-check:'
  $shown | ForEach-Object { Write-Host $_ }
  Write-Host ''
  if (-not $dry) { Write-Host "Full output: $LogFile" }   # a dry run's log is a temp file, deleted right after
  if ($code -eq 0 -and $dry) { Write-Host 'RESULT: dry run only. Nothing was changed.' }
  elseif ($code -eq 0) { Write-Host "RESULT: the agents' account is ready. Nothing runs as it yet. Agents keep working as before." }
  elseif ($code -eq 1) { Write-Host 'RESULT: not ready, a self-check failed (see FAIL above). Agents keep working as before.' }
  else { Write-Host 'RESULT: the setup did not finish (see above). Agents keep working as before. It is safe to run again.' }
  return $code
}

function Test-Declined($err) {
  for ($e = $err.Exception; $e; $e = $e.InnerException) {
    if (($e -is [ComponentModel.Win32Exception] -and $e.NativeErrorCode -eq 1223) -or $e.Message -match 'cancell?ed by the user') { return $true }
  }
  return $false
}

function Start-Setup([string]$Self) {
  $started = Get-Date
  $logFile = Get-LogPath
  [void](New-Item -ItemType Directory -Force -Path (Split-Path -Parent $logFile))
  # An old log must not pass for this run's result. A running setup holds it open, so it can't be removed.
  if (Test-Path -LiteralPath $logFile) {
    try { Remove-Item -LiteralPath $logFile -Force }
    catch { Write-Host 'RESULT: the setup is already running in another window. Let it finish; nothing new was started.'; return 1 }
  }
  $argLine = "-NoProfile -ExecutionPolicy Bypass -File `"$Self`" -InWindow -Log `"$logFile`" -OwnerSid $(Get-Sid) -AtelierHome `"$((Get-AtelierHome).TrimEnd('\'))`""
  Write-Host 'Asking Windows for an administrator window. Choose Yes on the prompt (look on the taskbar if you do not see it).'
  try { $window = Start-Process -FilePath $Powershell -ArgumentList $argLine -Verb RunAs -WindowStyle Normal -PassThru }
  catch {
    if (Test-Declined $_) { Write-Host 'RESULT: you declined the administrator prompt (or it timed out), so nothing was changed.' }
    else { Write-Host "RESULT: Windows could not open the administrator window, so nothing was changed: $($_.Exception.Message)" }
    return 1
  }
  Write-Host 'The setup is running in the administrator window. Waiting for it to finish (about 10 minutes at most).'
  while ($true) {
    $gone = $window.HasExited   # read before the log, so a window that finishes in between is not called closed
    if ($null -ne (Get-ExitCode @(Read-Log $logFile))) { return (Write-Result $logFile) }
    if ($gone) { Write-Host "RESULT: the setup window closed before the setup finished. It is safe to run again. Output so far: $logFile"; return 1 }
    if (((Get-Date) - $started).TotalSeconds -ge $WaitSeconds) {
      Write-Host "The full output is being saved to $logFile; the lead can print the result later with -Report."
      Write-Host 'RESULT: still running in the administrator window. Leave that window open.'
      return 3
    }
    Start-Sleep -Milliseconds 1000
  }
}

$setupScript = Join-Path $PSScriptRoot 'agent-account-setup.ps1'

if ($DryRun) {
  Write-Host 'DRY RUN of the launcher: no prompt, no window, no changes to accounts or folders. A real run would:'
  Write-Host '  1. ask Windows for an administrator window (the standard consent prompt)'
  Write-Host '  2. run agent-account-setup.ps1 there and save its output to'
  Write-Host "     $(Get-LogPath)"
  Write-Host '  3. wait for it, then print the self-check and the result here'
  Write-Host ''
  Write-Host "The setup's own dry run, through the same steps:"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) "atelier-agent-setup-dryrun-$PID.log"
  try {
    Invoke-Logged $setupScript $tmp '' -Dry
    $code = Write-Result $tmp
  } finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
  exit $code
}

if ($Report) { exit (Write-Result (Get-LogPath)) }

if ($InWindow) {
  try {
    if ($AtelierHome) { $env:ATELIER_HOME = $AtelierHome }   # an elevated window does not inherit it
    Invoke-Logged $setupScript $Log $OwnerSid
  } catch { Write-Host "The launcher hit a problem: $($_.Exception.Message)" }
  finally {
    try { $Host.UI.RawUI.FlushInputBuffer() } catch {}   # an Enter typed earlier must not close the window unread
    [void](Read-Host 'Press Enter to close this window')
  }
  exit 0
}

exit (Start-Setup $PSCommandPath)
