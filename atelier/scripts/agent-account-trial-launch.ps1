# Starts the agent account trial (agent-account-trial.ps1 -ClaudeLogin) from one Inbox approval.
# Why: the trial needs an administrator window, and an approved command runs unelevated with no window (A-44).
# This asks Windows for one (the usual consent prompt), runs the trial there with its output saved to
# <your .atelier>\runs\agent-account-trial\trial.log, and keeps that window open until you press Enter.
# It returns as soon as the window is open, saying where the log is: the Inbox stops waiting after 15 minutes,
# and the trial (with its Claude sign-in) can take longer, so the first real run's results never reached it.
# The lead reads the log afterwards; its last line says the trial ran to the end. Safe to run twice: a second
# run while a trial is still going is refused, because the trial would delete the first one's test account.
#   -DryRun   prints what it would do and runs the trial's own -DryRun. No prompt, nothing changed.
# -InWindow, -Log, -OwnerSid and -AtelierHome are how this script starts itself in the administrator window.
param([switch]$DryRun, [switch]$InWindow, [string]$Log, [string]$OwnerSid, [string]$AtelierHome)
$ErrorActionPreference = 'Stop'

$Marker = 'Trial window finished, exit code'   # the last line of a log whose trial ran to the end
$Powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function Get-Sid { [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
function Get-AtelierHome { if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' } }
function Get-LogPath { Join-Path (Get-AtelierHome) 'runs\agent-account-trial\trial.log' }

# In the administrator window: run the trial as its own process, showing each line and saving it as it comes,
# so the log is there even if the window is closed half way. Holding the log open is what refuses a second run.
function Invoke-Logged([string]$Trial, [string]$LogFile, [string]$ExpectedSid) {
  try { $w = New-Object IO.StreamWriter($LogFile, $false, (New-Object Text.UTF8Encoding($false))) }
  catch { Write-Host "Could not write $LogFile. If a trial is already open in another window, finish that one first. $($_.Exception.Message)"; return }
  $w.AutoFlush = $true
  try {
    # The trial checks that another account is kept out of *your* files. Elevated with a different
    # administrator's password, it would check theirs and report a PASS that means nothing for you.
    if ($ExpectedSid -and (Get-Sid) -ne $ExpectedSid) {
      $why = "The administrator window opened as $env:USERNAME, not as you, so the trial would test the wrong account's files. Nothing was changed. Your own Windows account needs to be an administrator for this trial."
      Write-Host $why; $w.WriteLine($why); return
    }
    $ErrorActionPreference = 'Continue'   # in PowerShell 5.1 a native stderr line would otherwise stop the run
    & $Powershell -NoProfile -ExecutionPolicy Bypass -File $Trial -ClaudeLogin 2>&1 |
      ForEach-Object { $line = "$_"; Write-Host $line; $w.WriteLine($line) }
    $w.WriteLine("$Marker $LASTEXITCODE")
  } finally { $w.Dispose() }
}

function Test-Declined($err) {
  for ($e = $err.Exception; $e; $e = $e.InnerException) {
    if (($e -is [ComponentModel.Win32Exception] -and $e.NativeErrorCode -eq 1223) -or $e.Message -match 'cancell?ed by the user') { return $true }
  }
  return $false
}

function Start-Trial([string]$Self) {
  $logFile = Get-LogPath
  [void](New-Item -ItemType Directory -Force -Path (Split-Path -Parent $logFile))
  # An old log must not pass for this run's result. A running trial holds it open, so it can't be removed.
  if (Test-Path -LiteralPath $logFile) {
    try { Remove-Item -LiteralPath $logFile -Force }
    catch { Write-Host 'A trial is already running in another window. Finish it (and press Enter there) first.'; return 1 }
  }
  $argLine = "-NoProfile -ExecutionPolicy Bypass -File `"$Self`" -InWindow -Log `"$logFile`" -OwnerSid $(Get-Sid) -AtelierHome `"$((Get-AtelierHome).TrimEnd('\'))`""
  Write-Host 'Asking Windows for an administrator window. Choose Yes on the prompt (look on the taskbar if you do not see it).'
  try { [void](Start-Process -FilePath $Powershell -ArgumentList $argLine -Verb RunAs -WindowStyle Normal) }
  catch {
    if (Test-Declined $_) { Write-Host 'You declined the administrator prompt, so the trial did not run and nothing was changed.' }
    else { Write-Host "Windows could not open the administrator window, so the trial did not run: $($_.Exception.Message)" }
    return 1
  }
  Write-Host 'The trial is running in the administrator window. Follow it there: sign in to Claude when its window opens, then press Enter at the end to close it.'
  Write-Host "Its full output is saved as it goes to $logFile. The lead reads the results there afterwards."
  return 0
}

$trialScript = Join-Path $PSScriptRoot 'agent-account-trial.ps1'

if ($DryRun) {
  Write-Host 'DRY RUN of the launcher: no prompt, no window, nothing changed. It would:'
  Write-Host '  1. ask Windows for an administrator window (the standard consent prompt)'
  Write-Host '  2. run agent-account-trial.ps1 -ClaudeLogin there, and keep the window open until you press Enter'
  Write-Host "  3. save the full output to $(Get-LogPath)"
  Write-Host '  4. return at once, saying the trial is running and where that log is (the lead reads it afterwards)'
  Write-Host ''
  Write-Host "The trial's own dry run, unelevated:"
  & $Powershell -NoProfile -ExecutionPolicy Bypass -File $trialScript -DryRun -ClaudeLogin
  exit $LASTEXITCODE
}

if ($InWindow) {
  try {
    if ($AtelierHome) { $env:ATELIER_HOME = $AtelierHome }   # an elevated window does not inherit it
    Invoke-Logged $trialScript $Log $OwnerSid
  } catch { Write-Host "The launcher hit a problem: $($_.Exception.Message)" }
  finally {
    try { $Host.UI.RawUI.FlushInputBuffer() } catch {}   # an Enter typed earlier must not close the window unread
    [void](Read-Host 'Press Enter to close this window')
  }
  exit 0
}

exit (Start-Trial $PSCommandPath)
