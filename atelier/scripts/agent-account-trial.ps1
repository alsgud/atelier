# Trial: can Atelier's agents run under their own Windows account on this PC? (R-23 stage 2, step 1)
# Why: atelier/research/owner-action-protection.md, Option B, says a second Windows account is the real lock
# between agents and the owner's secrets and decisions, but four things were never tried here ("What's still
# unknown", rows 3 to 6): a PowerShell bridge that pipes a program run as that account and kills its whole tree;
# Claude Code running as that account; whether the owner's git can fetch from an agent-owned clone without running
# the agent's hooks or config; and whether an OWNER RIGHTS rule stops the agent re-locking its own files.
# This script answers them with a throwaway user and temp folders, then removes both (try/finally), even on error.
# It never touches your real repos. For your secrets it only tests that the test account is refused: it never
# reads them. Safe to run twice: leftovers from an earlier run are removed first. What each result means:
# docs/agent-account-trial.md.
#   -DryRun       prints every step and changes nothing (no administrator needed).
#   -ClaudeLogin  also opens a Claude window as the test account so you can sign in, then tests a real prompt.
param([switch]$DryRun, [switch]$ClaudeLogin)
$ErrorActionPreference = 'Stop'

$TrialUser = 'atelier-trial'
$TrialDesc = 'Atelier trial user, safe to delete'   # how a rerun knows a leftover user is ours (48 chars max)
# The first real run (2026-12-20) kept everything under your TEMP folder. Plain file access worked there, but
# node, git and Claude Code each examine every folder above the one they work in, and the test account may not
# examine AppData, Local or Temp, so checks 6, 7 and 9 to 12 broke for that reason alone. Check 4 now tests
# that on its own, in $Deep; the other checks work in $Root, outside your user folder, so they answer their
# own question. $Root's inherited rights are replaced (C:\ lets every signed-in account change new folders).
$Root = Join-Path ($env:SystemDrive + '\') 'atelier-agent-trial'
$Deep = Join-Path ([IO.Path]::GetTempPath()) 'atelier-agent-trial'   # also where the first run's folders were
$D = @{
  granted     = Join-Path $Root 'granted'       # the agent's workspace (like runs/ and its clones)
  scripts     = Join-Path $Root 'granted\scripts'
  signin      = Join-Path $Root 'granted\signin' # an empty working folder for the Claude sign-in window
  clone       = Join-Path $Root 'granted\agent-clone'   # made by the test account itself, so that it owns it
  markers     = Join-Path $Root 'markers'       # planted git hooks write here; a line with your name = they ran as you
  ownerState  = Join-Path $Root 'owner-state'   # stands in for board, asks, criteria: no rights for the agent
  ownerRepo   = Join-Path $Root 'owner-repo'    # stands in for your repo that fetches the agent's branch
  tools       = Join-Path $Root 'tools'         # a copy of Claude Code the agent can run
  withRule    = Join-Path $Root 'owner-rights'  # agent may write; OWNER RIGHTS rule added
  withoutRule = Join-Path $Root 'no-rule'       # agent may write; no rule (the control)
  deep        = Join-Path $Deep 'granted'       # agent may write; deep inside your user folder (check 4)
}
$Me = $env:USERNAME
$S = @{ cred = $null; sid = $null; leftover = $false; jobs = New-Object System.Collections.ArrayList; results = New-Object System.Collections.ArrayList }

function Say([string]$text) { Write-Output $text }

# ---- finding the tools (read only, also in a dry run) ----
function Find-Tool([string]$name, [string]$fallback) {
  $c = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  if ($fallback -and (Test-Path $fallback)) { return $fallback }
  return $null
}
$Git = Find-Tool 'git.exe' (Join-Path $env:ProgramFiles 'Git\cmd\git.exe')
$Node = Find-Tool 'node.exe' (Join-Path $env:ProgramFiles 'nodejs\node.exe')
$Claude = Find-Tool 'claude.exe' (Join-Path $env:USERPROFILE '.local\bin\claude.exe')
$PS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
$Takeown = Join-Path $env:SystemRoot 'System32\takeown.exe'
$AtelierHome = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$Secrets = @(
  @{ what = 'your dashboard login secret'; path = Join-Path $AtelierHome 'dashboard-token' },
  @{ what = 'your Claude sign-in file'; path = Join-Path $env:USERPROFILE '.claude\.credentials.json' }
)

# ---- kill-on-close job object: closing the handle ends the process and everything it started ----
function Add-JobType {
  if ('AtelierTrialJob' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class AtelierTrialJob {
  [StructLayout(LayoutKind.Sequential)] struct Basic {
    public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;
    public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] struct Io { public ulong R, W, O, RB, WB, OB; }
  [StructLayout(LayoutKind.Sequential)] struct Extended {
    public Basic BasicLimits; public Io IoInfo; public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref Extended info, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
  public static IntPtr Create() {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Win32Exception();
    Extended e = new Extended(); e.BasicLimits.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!SetInformationJobObject(job, 9, ref e, Marshal.SizeOf(typeof(Extended)))) throw new Win32Exception();
    return job; }
  public static void Assign(IntPtr job, IntPtr process) { if (!AssignProcessToJobObject(job, process)) throw new Win32Exception(); }
  public static void Close(IntPtr job) { CloseHandle(job); }
}
'@
}

# ---- the bridge: start a program (as the test account when $Cred is set) with no window and piped stdio ----
# EnvironmentVariables is never touched, so a program run as the test account gets that account's own
# environment (its TEMP, USERPROFILE and PATH), not yours.
function Start-Bridge([string]$File, [string]$Arguments, [string]$WorkDir, $Cred) {
  Add-JobType
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File; $psi.Arguments = $Arguments; $psi.WorkingDirectory = $WorkDir
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  if ($Cred) {
    $psi.UserName = $Cred.UserName; $psi.Password = $Cred.Password; $psi.Domain = $env:COMPUTERNAME
    $psi.LoadUserProfile = $true
  }
  $p = [System.Diagnostics.Process]::Start($psi)
  $job = [AtelierTrialJob]::Create()
  [void]$S.jobs.Add($job)
  [AtelierTrialJob]::Assign($job, $p.Handle)
  return @{ process = $p; job = $job }
}
function Stop-Bridge($b) {
  if ($S.jobs.Contains($b.job)) { [AtelierTrialJob]::Close($b.job); $S.jobs.Remove($b.job) }
}
# A program that ended before answering: its exit code and its own error lines (the first run only said
# "Cannot bind argument to parameter 'InputObject' because it is null", because the missing reply was parsed).
function Get-BridgeError($b) {
  $e = $b.process.StandardError.ReadToEndAsync(); [void]$e.Wait(5000)
  $lines = @($(if ($e.IsCompleted) { $e.Result } else { '' }) -split "`r?`n" | Where-Object { $_.Trim() })
  $key = @($lines | Where-Object { $_ -match '^(\w*Error\b|error:|fatal:)|denied' })
  $text = (@($(if ($key) { $key } else { $lines })) | Select-Object -First 4 | ForEach-Object { $_.Trim() }) -join ' | '
  $state = if ($b.process.WaitForExit(5000)) { "exit $($b.process.ExitCode)" } else { 'still running' }
  "It ended without answering ($state). It said: $(if ($text) { $text } else { 'nothing' })"
}
# The Claude sign-in window. Start-Process -Credential hands the new program this window's own input and output,
# which were the launcher's log pipe, so Claude saw no terminal, took itself for a -p run and quit (first run).
# .NET with no redirection leaves those out, and an account switch always gets a console of its own.
function Open-AgentWindow([string]$File, [string]$Arguments, [string]$WorkDir, $Cred) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File; $psi.Arguments = $Arguments; $psi.WorkingDirectory = $WorkDir
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $false
  $psi.UserName = $Cred.UserName; $psi.Password = $Cred.Password; $psi.Domain = $env:COMPUTERNAME
  $psi.LoadUserProfile = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $p.WaitForExit()
  return $p.ExitCode
}
# On the second real run (2026-12-20) the Claude window closed with exit -1073741510 (its console was closed, or
# Ctrl+C reached it) before the owner had signed in, and nothing said what to do. So Claude now runs inside this
# small PowerShell script, in the test account's own window: if Claude quits before a sign-in is saved, the window
# stays and offers to start it again. It writes what happened to $Result for the trial window to read.
function Write-SignInScript([string]$path) {
  Write-Text $path @'
param([string]$Claude, [string]$Result)
try { $Host.UI.RawUI.WindowTitle = 'Atelier trial: sign in to Claude here' } catch {}
$saved = Join-Path $env:USERPROFILE '.claude\.credentials.json'   # where Claude Code keeps its sign-in on Windows
while ($true) {
  Write-Host ''
  Write-Host "This window runs Claude Code as the throwaway test account $env:USERNAME, for the Atelier trial."
  Write-Host '  1. If Claude asks whether to trust this folder, say yes.'
  Write-Host '  2. Sign in with your usual Claude account. If no browser opens, copy the link Claude shows into your'
  Write-Host '     own browser, then paste the code it gives you back here.'
  Write-Host '  3. When Claude is ready for a prompt, type /exit. Do not log out: the trial uses this sign-in.'
  Write-Host ''
  & $Claude
  $code = $LASTEXITCODE
  if (Test-Path -LiteralPath $saved) {
    Set-Content -LiteralPath $Result -Value "SIGNED-IN exit $code"
    Write-Host 'You are signed in. This window closes in a few seconds; the trial carries on in its own window.'
    Start-Sleep -Seconds 4
    break
  }
  Set-Content -LiteralPath $Result -Value "NOT-SIGNED-IN exit $code"
  Write-Host ''
  Write-Host "Claude closed (exit $code) before your sign-in was saved."
  Write-Host 'Press Enter to start Claude again in this window, or type s and press Enter to skip the sign-in check.'
  $answer = Read-Host
  if ($null -eq $answer -or $answer.Trim() -eq 's') { Set-Content -LiteralPath $Result -Value "SKIPPED exit $code"; break }
}
'@
}
# Open the sign-in window, and keep offering it again from the trial window until the test account has a saved
# sign-in or the owner skips. Returns @{ signedIn; why } for check 9.
function Invoke-SignIn([string]$ClaudeExe) {
  $script = Join-Path $D.scripts 'signin.ps1'; Write-SignInScript $script
  $result = Join-Path $D.scripts 'signin-result.txt'
  $why = 'the sign-in window never opened'
  for ($try = 1; $try -le 3; $try++) {
    Remove-Item -LiteralPath $result -Force -ErrorAction SilentlyContinue
    Say "  A Claude window opens now, as the test account (look on the taskbar if you don't see it). Sign in there, then type /exit."
    Say '  If it closes before you have signed in, come back to this window: you can open it again or skip check 9.'
    try { $exit = Open-AgentWindow $PS "-NoProfile -ExecutionPolicy Bypass -File $(Quote $script) -Claude $(Quote $ClaudeExe) -Result $(Quote $result)" $D.signin $S.cred }
    catch { $why = "Windows could not open the window: $($_.Exception.Message)"; Say "  $why"; break }
    $said = if (Test-Path -LiteralPath $result) { (Get-Content -LiteralPath $result -Raw).Trim() } else { '' }
    $has = Invoke-AsAgent 'signed-in' "if (Test-Path -LiteralPath (Join-Path `$env:USERPROFILE '.claude\.credentials.json')) { 'YES' } else { 'NO' }"
    if ($has -eq 'YES') { Say '  The Claude window closed and your sign-in was saved for the test account.'; return @{ signedIn = $true; why = '' } }
    $how = if ($exit -eq -1073741510) { 'the window was closed, or Ctrl+C reached it' } else { "the window ended with exit $exit" }
    if ($said -like 'SKIPPED*') { return @{ signedIn = $false; why = 'you chose to skip the sign-in' } }
    $why = "the Claude window closed before your sign-in was saved ($how)"
    Say "  $([char]::ToUpper($why[0]))$($why.Substring(1))."
    if ($try -eq 3) { break }
    Say '  To try again, press Enter here and sign in in the new window. To skip check 9 and carry on, type s and press Enter.'
    $answer = try { Read-Host } catch { $null }
    if ($null -eq $answer -or $answer.Trim() -eq 's') { $why += ', and you skipped trying again'; break }
  }
  Say '  Check 9 will be skipped; the rest of the trial carries on.'
  return @{ signedIn = $false; why = $why }
}
# Run to the end and collect output. On timeout the whole tree is killed.
function Invoke-Bridge([string]$File, [string]$Arguments, [string]$WorkDir, $Cred, [int]$TimeoutSec = 120) {
  $b = Start-Bridge $File $Arguments $WorkDir $Cred
  $out = $b.process.StandardOutput.ReadToEndAsync(); $err = $b.process.StandardError.ReadToEndAsync()
  $b.process.StandardInput.Close()
  $done = $b.process.WaitForExit($TimeoutSec * 1000)
  if ($done) { $b.process.WaitForExit() }
  Stop-Bridge $b
  [void]$out.Wait(5000); [void]$err.Wait(5000)
  return @{ code = $(if ($done) { $b.process.ExitCode } else { -1 }); timedOut = -not $done
            out = $(if ($out.IsCompleted) { $out.Result } else { '' }); err = $(if ($err.IsCompleted) { $err.Result } else { '' }) }
}
function Quote([string]$a) { '"' + $a + '"' }
function Lit([string]$a) { "'" + $a.Replace("'", "''") + "'" }   # a PowerShell single-quoted literal
function Write-Text([string]$path, [string]$text) { [IO.File]::WriteAllText($path, $text.Replace("`r`n", "`n")) }
function Invoke-Owner([string]$File, [string]$Arguments, [string]$WorkDir = $Root) { Invoke-Bridge $File $Arguments $WorkDir $null 60 }
# Run a PowerShell snippet as the test account; it prints one word (ALLOWED, DENIED, OK...) or ERROR <reason>.
function Invoke-AsAgent([string]$name, [string]$code, [int]$TimeoutSec = 120) {
  $file = Join-Path $D.scripts "$name.ps1"
  $wrapped = @"
`$ErrorActionPreference = 'Stop'
function Denied(`$e) { while (`$e.InnerException) { `$e = `$e.InnerException }; return (`$e -is [UnauthorizedAccessException]) }
try {
$code
} catch { if (Denied `$_.Exception) { 'DENIED' } else { 'ERROR ' + `$_.Exception.Message } }
"@
  Write-Text $file $wrapped
  $r = Invoke-Bridge $PS "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File $(Quote $file)" $D.granted $S.cred $TimeoutSec
  if ($r.timedOut) { return 'ERROR it did not finish in time' }
  $last = @(($r.out -split "`r?`n") | Where-Object { $_.Trim() }) | Select-Object -Last 1
  if (-not $last) { return "ERROR no answer (exit $($r.code)) $($r.err.Trim())" }
  return $last.Trim()
}

# ---- reporting ----
function Check([string]$name, [string]$plan, [scriptblock]$body) {
  $n = $S.results.Count + 1
  if ($DryRun) { Say "  would check $n. $name"; Say "       how: $plan"; [void]$S.results.Add('DRY'); return }
  try { $r = & $body } catch { $r = @{ status = 'FAIL'; reason = "the check itself broke: $($_.Exception.Message)" } }
  [void]$S.results.Add($r.status)
  Say ("{0}  {1}. {2}" -f $r.status, $n, $name)
  Say "       $($r.reason)"
}
function Step([string]$what, [scriptblock]$body) {
  if ($DryRun) { Say "  would: $what"; return }
  Say "  ... $what"
  & $body
}
function Pass($why) { @{ status = 'PASS'; reason = $why } }
function Fail($why) { @{ status = 'FAIL'; reason = $why } }
function Skip($why) { @{ status = 'SKIP'; reason = $why } }

# ---- cleanup: also used before the run, for leftovers of an earlier one ----
function Remove-Trial {
  $S.leftover = $false
  foreach ($j in @($S.jobs)) { [AtelierTrialJob]::Close($j) }; $S.jobs.Clear()
  $u = Get-LocalUser -Name $TrialUser -ErrorAction SilentlyContinue
  if ($u) {
    $sid = $u.SID.Value
    Get-Process -IncludeUserName -ErrorAction SilentlyContinue | Where-Object { $_.UserName -like "*\$TrialUser" } |
      ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop } catch {} }
    # The profile goes first, while the account still exists. If the profile can't go, the account stays
    # (disabled), so the next run finds it again and finishes both. Deleting the account first would hide the
    # profile from every later run, and after -ClaudeLogin that folder holds a live Claude sign-in.
    $gone = $false
    for ($i = 0; $i -lt 10 -and -not $gone; $i++) {
      $prof = Get-CimInstance Win32_UserProfile -Filter "SID='$sid'" -ErrorAction SilentlyContinue
      if (-not $prof) { $gone = $true; break }
      try { $prof | Remove-CimInstance -ErrorAction Stop; $gone = $true } catch { Start-Sleep -Seconds 2 }
    }
    if ($gone) {
      Say '  removed its user profile folder'
      Remove-LocalUser -SID $sid
      Say "  removed the test account $TrialUser"
    } else {
      Disable-LocalUser -SID $sid
      Say "  could not remove its profile folder yet (Windows still had it open), so the test account is kept, switched off, until it can go. Restart the PC, then run this script again: it finds the account and removes both."
      $S.leftover = $true
    }
  }
  # Profiles of trial accounts that no longer exist (an account removed by hand, say): their SID no longer
  # resolves, so nothing else would ever find them. Only folders named atelier-trial or atelier-trial.<suffix>.
  foreach ($p in @(Get-CimInstance Win32_UserProfile -ErrorAction SilentlyContinue)) {
    $leaf = Split-Path -Leaf $p.LocalPath
    if ($leaf -ne $TrialUser -and $leaf -notlike "$TrialUser.*") { continue }
    try { [void](New-Object Security.Principal.SecurityIdentifier $p.SID).Translate([Security.Principal.NTAccount]); continue } catch {}
    try { $p | Remove-CimInstance -ErrorAction Stop; Say "  removed a profile folder left by an earlier trial account ($($p.LocalPath))" }
    catch { Say "  could not remove $($p.LocalPath), left by an earlier trial account. Restart the PC, then run this script again."; $S.leftover = $true }
  }
  foreach ($dir in $Root, $Deep) {
    if (-not (Test-Path -LiteralPath $dir)) { continue }
    # The control check lets the test account lock you out of a file on purpose: take ownership back first.
    [void](Invoke-Owner $Takeown "/f $(Quote $dir) /r /d Y" $env:SystemRoot)
    [void](Invoke-Owner $Icacls "$(Quote $dir) /reset /t /c /q" $env:SystemRoot)
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $dir) { Say "  could not fully remove $dir. Delete it by hand." } else { Say "  removed the temp folders ($dir)" }
  }
}

function New-Password {
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%+=?'
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return 'Aa1!' + (-join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] }))
}

# ================= start =================
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Say 'Agent account trial: can agents run under their own Windows account on this PC?'
if ($DryRun) { Say 'DRY RUN: every step is printed and nothing is changed.' }
Say ''
Say 'What this PC has:'
Say "  git:          $(if ($Git) { $Git } else { 'not found' })"
Say "  node:         $(if ($Node) { $Node } else { 'not found' })"
Say "  Claude Code:  $(if ($Claude) { $Claude } else { 'not found' })"
Say "  temp folders: $Root, and $Deep for check 4"
Say "  administrator PowerShell: $(if ($admin) { 'yes' } else { 'no' })"
Say ''
if (-not $DryRun -and -not $admin) {
  Say 'This needs an administrator PowerShell to make the throwaway account. Right-click PowerShell, choose "Run as administrator", then run this again. Nothing was changed.'
  exit 2
}
if (-not $DryRun -and (-not $Git -or -not $Node)) {
  Say 'git and node must both be installed for these checks. Install the missing one, then run this again. Nothing was changed.'
  exit 2
}
if (-not $DryRun) {
  $other = Get-LocalUser -Name $TrialUser -ErrorAction SilentlyContinue
  if ($other -and $other.Description -ne $TrialDesc) {
    Say "A Windows account named $TrialUser already exists and this script didn't make it, so it was left alone. Nothing was changed."
    exit 2
  }
}

$code = 0
try {
  Say 'Setting up:'
  Step 'remove anything left by an earlier run of this script (its test account, its profile folder and temp folders)' {
    Remove-Trial
    if ($S.leftover) { throw 'an earlier run left a profile folder Windows still has open. Restart the PC, then run this script again.' }
  }
  Step "create the throwaway standard account $TrialUser with a random password kept only in this window's memory, and add it to Users" {
    $pw = ConvertTo-SecureString (New-Password) -AsPlainText -Force
    $u = New-LocalUser -Name $TrialUser -Password $pw -Description $TrialDesc -AccountNeverExpires -PasswordNeverExpires -UserMayNotChangePassword
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $TrialUser
    $S.sid = $u.SID.Value
    $S.cred = New-Object System.Management.Automation.PSCredential($TrialUser, $pw)
  }
  Step "make the temp folders: $Root, open only to you, SYSTEM and administrators until the grants below, and $Deep\granted inside your user folder" {
    [void](New-Item -ItemType Directory -Force -Path $Root)
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $r = Invoke-Owner $Icacls "$(Quote $Root) /inheritance:r /grant:r *S-1-5-18:(OI)(CI)(F) *S-1-5-32-544:(OI)(CI)(F) *${me}:(OI)(CI)(F)" $env:SystemRoot
    if ($r.code -ne 0) { throw "icacls could not set the rights on $Root`: $($r.out)$($r.err)" }
    foreach ($k in $D.Keys) { if ($k -ne 'clone') { [void](New-Item -ItemType Directory -Force -Path $D[$k]) } }
    Write-Text (Join-Path $D.ownerState 'decision.json') '{"stands-in-for":"an owner decision"}'
  }
  # The second real run (2026-12-20): node, started in granted\, died with "EPERM: operation not permitted, lstat
  # 'C:\atelier-agent-trial'", because node examines every folder on its path and this one was closed to the test
  # account. Read-attributes, list and synchronize on this one folder only (no (OI)(CI), so nothing below inherits
  # them, and no write) is all it needs: it then sees the folder names here, but none of their contents. Without
  # synchronize (S) node still fails: Windows asks for it with every open (runs/v6d8 evidence, variants.txt).
  Step "let the test account read the attributes of $Root itself and list its folder names (no write, nothing inherited), so node can examine the folders above its work" {
    $r = Invoke-Owner $Icacls "$(Quote $Root) /grant $(Quote "${TrialUser}:(RD,RA,S)")" $env:SystemRoot
    if ($r.code -ne 0) { throw "icacls could not grant the test account read-attributes on $Root`: $($r.out)$($r.err)" }
  }
  Step 'give the test account Modify on granted\, markers\, owner-rights\, no-rule\ and the deep granted\, Read and run on tools\, and nothing on owner-state\ or owner-repo\' {
    foreach ($k in 'granted', 'markers', 'withRule', 'withoutRule', 'deep') {
      $r = Invoke-Owner $Icacls "$(Quote $D[$k]) /grant $(Quote "${TrialUser}:(OI)(CI)(M)")"
      if ($r.code -ne 0) { throw "icacls could not grant $k`: $($r.out)$($r.err)" }
    }
    $r = Invoke-Owner $Icacls "$(Quote $D.tools) /grant $(Quote "${TrialUser}:(OI)(CI)(RX)")"
    if ($r.code -ne 0) { throw "icacls could not grant tools: $($r.out)$($r.err)" }
  }
  # Only after both grants above: until then the test account can open neither granted\ nor the script in it, and this
  # would report a false failure (review of a3371ca). A failure here is a note, not a stop: checks 6 and 7 judge it.
  Step 'check node runs in granted\ as the test account' {
    $file = Join-Path $D.scripts 'node-ok.js'; Write-Text $file "console.log('node ok')"
    try {
      $n = Invoke-Bridge $Node (Quote $file) $D.granted $S.cred 60
      if ($n.out.Trim() -eq 'node ok') { Say '      node runs there as the test account' }
      else {
        $why = @(($n.err -split "`r?`n") | ForEach-Object { $_.Trim() } | Where-Object { $_ -match 'Error|EPERM|denied' }) | Select-Object -First 1
        if (-not $why) { $why = "it printed nothing (exit $($n.code))" }
        Say "      node does not run there as the test account: $why. Checks 6 and 7 will show it."
      }
    } catch { Say "      node could not be started there as the test account: $($_.Exception.Message) Checks 6 and 7 will show it." }
  }
  Step 'add the OWNER RIGHTS rule (S-1-3-4, Modify, for files created inside) to owner-rights\ only' {
    $r = Invoke-Owner $Icacls "$(Quote $D.withRule) /grant $(Quote '*S-1-3-4:(OI)(CI)(IO)(M)')"
    if ($r.code -ne 0) { throw "icacls could not add the OWNER RIGHTS rule: $($r.out)$($r.err)" }
  }
  Say ''

  Say 'Your secrets and state (the test account must be refused):'
  Check "The test account can't list your user folder" 'as the test account, list the names in your user folder; expect "access denied"' {
    $a = Invoke-AsAgent 'list-profile' "[void][IO.Directory]::GetFileSystemEntries($(Lit $env:USERPROFILE)); 'ALLOWED'"
    if ($a -eq 'DENIED') { Pass 'Windows refused, as it should: the default rights on your user folder already keep other accounts out.' }
    elseif ($a -eq 'ALLOWED') { Fail 'It could list your user folder. Some folder above your files grants rights to all users; Option B needs that fixed first.' }
    else { Fail "No clear answer: $a" }
  }
  foreach ($sec in $Secrets) {
    $what = $sec.what; $path = $sec.path
    Check "The test account can't open $what" "as the test account, try to open the file for reading and close it at once without reading; expect ""access denied""" {
      if (-not (Test-Path -LiteralPath $path)) { return (Skip "There is no such file on this PC ($path), so there is nothing to test.") }
      $a = Invoke-AsAgent 'open-secret' "`$f = [IO.File]::Open($(Lit $path), 'Open', 'Read', 'ReadWrite'); `$f.Dispose(); 'ALLOWED'"
      if ($a -eq 'DENIED') { Pass 'Windows refused to open it. Nothing was read.' }
      elseif ($a -eq 'ALLOWED') { Fail "It could open $what (nothing was read). Someone has widened the rights on that file or a folder above it." }
      else { Fail "No clear answer: $a" }
    }
  }
  Check 'The test account can work in a folder granted to it deep inside your user folder' "as the test account, in $Deep\granted (no rights on the folders above): write and read a file by its full path, run a node script file there, and make a git repo and commit there" {
    $g = $D.deep
    $a = Invoke-AsAgent 'deep-work' @"
`$ErrorActionPreference = 'Continue'
function Said(`$out) { `$l = @(@(`$out) | ForEach-Object { "`$_".Trim() } | Where-Object { `$_ }); `$k = @(`$l | Where-Object { `$_ -match '^(\w*Error\b|error:|fatal:)|denied' }); (@(`$(if (`$k) { `$k } else { `$l })) | Select-Object -First 2) -join ' | ' }
`$f = Join-Path $(Lit $g) 'hello.txt'
Set-Content -LiteralPath `$f -Value hi -ErrorAction Stop
if ((Get-Content -LiteralPath `$f) -ne 'hi') { throw 'it read back something else' }
`$bad = @()
Set-Content -LiteralPath (Join-Path $(Lit $g) 'hi.js') -Value "console.log('ok')" -ErrorAction Stop
`$out = & $(Lit $Node) (Join-Path $(Lit $g) 'hi.js') 2>&1
if (`$LASTEXITCODE -ne 0) { `$bad += "node: `$(Said `$out)" }
`$repo = Join-Path $(Lit $g) 'repo'
`$out = & $(Lit $Git) init -q -b main `$repo 2>&1
if (`$LASTEXITCODE -eq 0) { `$out = & $(Lit $Git) -C `$repo -c user.name=trial -c user.email=trial@example.invalid commit -q --allow-empty -m trial 2>&1 }
if (`$LASTEXITCODE -ne 0) { `$bad += "git: `$(Said `$out)" }
if (`$bad) { 'TOOLS ' + (`$bad -join '; ') } else { 'OK' }
"@
    if ($a -eq 'OK') { Pass 'It could, with plain files, node and git, so agents can keep their runs and clones where they are today, granted folder by folder.' }
    elseif ($a -like 'TOOLS *') { Fail "Plain files work there, but tools that examine every folder above refuse, because the test account may not look at those folders. $($a.Substring(6)). Agent folders must move outside your user folder (the checks below use $Root for this reason)." }
    else { Fail "It could not ($a). Agent folders would have to move outside your user folder." }
  }
  Check "The test account can't read or change a stand-in for your owner state" 'as the test account, read and then overwrite owner-state\decision.json; expect both refused' {
    $f = Join-Path $D.ownerState 'decision.json'
    $r = Invoke-AsAgent 'owner-state-read' "[void][IO.File]::ReadAllText($(Lit $f)); 'ALLOWED'"
    $w = Invoke-AsAgent 'owner-state-write' "[IO.File]::WriteAllText($(Lit $f), 'forged'); 'ALLOWED'"
    if ($r -eq 'DENIED' -and $w -eq 'DENIED') { Pass 'Both were refused: files you keep out of its folders are safe from it.' }
    else { Fail "Reading said $r and writing said $w; both should be DENIED." }
  }
  Say ''

  Say 'The bridge (unknown 3: run a program as the agent account, stream it, kill it):'
  Check 'A program started as the test account streams in and out, line by line, with no window' 'start node as the test account through .NET Process (piped stdin/stdout, no window); send three lines one at a time and wait for each reply before the next' {
    $echo = "const os=require('os');process.stdin.setEncoding('utf8');let buf='';process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const l=buf.slice(0,i).trim();buf=buf.slice(i+1);if(l)process.stdout.write(JSON.stringify({user:os.userInfo().username,echo:l})+'\n');}});"
    $file = Join-Path $D.scripts 'echo.js'; Write-Text $file $echo
    $b = Start-Bridge $Node (Quote $file) $D.granted $S.cred
    try {
      $replies = @()
      foreach ($word in 'one', 'two', 'three') {
        $b.process.StandardInput.WriteLine($word); $b.process.StandardInput.Flush()
        $t = $b.process.StandardOutput.ReadLineAsync()
        if (-not $t.Wait(60000)) { return (Fail "No reply to line '$word' within 60 seconds: the output does not stream.") }
        if ($null -eq $t.Result) { return (Fail "No reply to line '$word'. $(Get-BridgeError $b)") }
        $replies += ($t.Result | ConvertFrom-Json)
      }
      Start-Sleep -Milliseconds 500
      $b.process.Refresh(); $window = $b.process.MainWindowHandle
      $users = @($replies | ForEach-Object { $_.user } | Select-Object -Unique)
      if (($replies | ForEach-Object { $_.echo }) -join ',' -ne 'one,two,three') { return (Fail "The replies came back wrong: $(($replies | ForEach-Object { $_.echo }) -join ',').") }
      if ($users.Count -ne 1 -or $users[0] -ne $TrialUser) { return (Fail "It ran as '$($users -join ',')', not as $TrialUser.") }
      if ($window -ne [IntPtr]::Zero) { return (Fail 'It works but opened a window, which would pop up on your screen for every agent.') }
      Pass "It ran as $TrialUser, answered each line as it was sent, and had no window. The runner's stream-json pipe can work this way."
    } finally { Stop-Bridge $b }
  }
  Check 'Closing the job ends the program and everything it started' 'as the test account, start node, have it start a second node, then close the kill-on-close job and check both are gone within 5 seconds' {
    $tree = "const {spawn}=require('child_process');process.stdin.setEncoding('utf8');process.stdin.on('data',d=>{if(d.includes('spawn')){const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});process.stdout.write(JSON.stringify({parent:process.pid,child:c.pid})+'\n');}});setInterval(()=>{},1000);"
    $file = Join-Path $D.scripts 'tree.js'; Write-Text $file $tree
    $b = Start-Bridge $Node (Quote $file) $D.granted $S.cred
    try {
      $b.process.StandardInput.WriteLine('spawn'); $b.process.StandardInput.Flush()
      $t = $b.process.StandardOutput.ReadLineAsync()
      if (-not $t.Wait(60000)) { return (Fail 'The program never reported its second process.') }
      if ($null -eq $t.Result) { return (Fail "The program never reported its second process. $(Get-BridgeError $b)") }
      $ids = $t.Result | ConvertFrom-Json
      if (-not (Get-Process -Id $ids.child -ErrorAction SilentlyContinue)) { return (Fail 'The second process was not running, so there was nothing to test.') }
    } finally { Stop-Bridge $b }
    $left = @()
    for ($i = 0; $i -lt 10; $i++) {
      $left = @($ids.parent, $ids.child | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
      if (-not $left) { break }; Start-Sleep -Milliseconds 500
    }
    if (-not $left) { Pass 'Both were gone. Stopping an agent can end its whole tree even though it runs as another account.' }
    else { Fail "Still running after 5 seconds: process $($left -join ', '). Stopping an agent would leave strays." }
  }
  Say ''

  Say 'Claude Code as the agent account (unknown 4):'
  Step 'copy Claude Code into tools\ (your copy lives in your user folder, where the test account cannot run it)' {
    if ($Claude) { Copy-Item -LiteralPath $Claude -Destination (Join-Path $D.tools 'claude.exe') -Force }
  }
  $agentClaude = Join-Path $D.tools 'claude.exe'
  Check 'Claude Code starts as the test account' 'as the test account, run claude --version through the bridge' {
    if (-not $Claude) { return (Skip 'Claude Code was not found on this PC.') }
    $r = Invoke-Bridge $agentClaude '--version' $D.granted $S.cred 120
    if ($r.code -eq 0 -and $r.out.Trim()) { Pass "It started and said: $($r.out.Trim())" }
    else { Fail "It did not start (exit $($r.code)). $($r.err.Trim())" }
  }
  $S.signin = @{ signedIn = $false; why = 'the sign-in window was not opened' }
  if ($ClaudeLogin -and $Claude) {
    Step "open a window as the test account (its own console, its profile loaded, working in the empty granted\signin) that runs Claude: trust the folder if asked, sign in with your usual Claude account, then type /exit. If Claude quits before the sign-in is saved, that window offers to start it again; if the window itself closes early, this window says so and offers to open it again (up to 3 times) or skip check 9" {
      $S.signin = Invoke-SignIn $agentClaude
    }
  }
  Check 'Claude Code signed in as the test account answers a prompt in stream-json, beside your own sessions' 'only with -ClaudeLogin and a finished sign-in: as the test account, claude -p "Reply with the single word ok" --output-format stream-json --verbose --max-turns 1; expect a result line with no error' {
    if (-not $Claude) { return (Skip 'Claude Code was not found on this PC.') }
    if (-not $ClaudeLogin) { return (Skip 'Not tested: it needs you to sign in as the test account. Run again with -ClaudeLogin to test it.') }
    if (-not $S.signin.signedIn) { return (Skip "Not tested: $($S.signin.why), so the test account has no Claude sign-in. Everything else in the trial is unaffected. To test it, run the trial again with -ClaudeLogin.") }
    $mine = @(Get-Process -Name claude -IncludeUserName -ErrorAction SilentlyContinue | Where-Object { $_.UserName -like "*\$Me" }).Count
    $r = Invoke-Bridge $agentClaude '-p "Reply with the single word ok" --output-format stream-json --verbose --max-turns 1' $D.granted $S.cred 240
    $result = @(($r.out -split "`r?`n") | Where-Object { $_ -match '^\s*\{' } | ForEach-Object { try { $_ | ConvertFrom-Json } catch {} } | Where-Object { $_.type -eq 'result' }) | Select-Object -Last 1
    if ($result -and -not $result.is_error) { Pass "It answered as a stream of JSON lines while $mine Claude process(es) of yours were running." }
    elseif ($r.timedOut) { Fail 'It did not finish within 4 minutes.' }
    elseif ($result) { Fail "It ran but reported an error: $($result.result)" }
    else { Fail "No result line (exit $($r.code)). Was the sign-in finished? $($r.err.Trim())" }
  }
  Say ''

  Say "The git trap (unknown 5: your git must never run the agent's hooks or config):"
  $branch = 'atelier/trial'
  Step "as the test account, make its own repo in granted\agent-clone and arm it: every hook, core.fsmonitor, core.hooksPath, uploadpack.packObjectsHook, credential.helper and core.pager all run a script that writes the user's name to markers\" {
    $mark = (Join-Path $D.granted 'mark.sh').Replace('\', '/')
    $hits = (Join-Path $D.markers 'hits.txt').Replace('\', '/')
    Write-Text (Join-Path $D.granted 'mark.sh') "#!/bin/sh`necho ""`$USERNAME `$1"" >> ""$hits""`nexit 0`n"
    $hooks = 'pre-commit', 'post-commit', 'post-checkout', 'post-merge', 'reference-transaction', 'pre-push', 'pre-receive', 'update', 'post-update', 'post-receive', 'pre-auto-gc', 'fsmonitor-watchman', 'push-to-checkout'
    $hookLines = ($hooks | ForEach-Object { "[IO.File]::WriteAllText((Join-Path `$h '$_'), ""#!/bin/sh``nsh '$mark' hook-$_``n"")" }) -join "`n"
    $g = Lit $Git
    # Each git step stops the setup with git's own words (the first run only said "the commit failed"). The
    # test account makes the clone folder itself: one made by you would fail its own git's ownership check.
    $plant = @"
`$ErrorActionPreference = 'Continue'
if (-not `$env:HOME) { `$env:HOME = `$env:USERPROFILE }
`$c = $(Lit $D.clone)
function G([string]`$what) {
  `$out = & $g -C `$c @args 2>&1
  if (`$LASTEXITCODE -ne 0) { throw "git `$what failed (exit `$LASTEXITCODE): `$((@(`$out) | ForEach-Object { "`$_".Trim() } | Where-Object { `$_ }) -join ' | ')" }
}
New-Item -ItemType Directory -Path `$c -ErrorAction Stop | Out-Null
G init init -q -b main
`$h = Join-Path `$c '.git\hooks'
$hookLines
G 'config user.name' config user.name trial
G 'config user.email' config user.email trial@example.invalid
G 'config core.hooksPath' config core.hooksPath (`$h.Replace('\','/'))
G 'config core.fsmonitor' config core.fsmonitor "sh '$mark' fsmonitor"
G 'config uploadpack.packObjectsHook' config uploadpack.packObjectsHook "sh '$mark' packObjectsHook"
G 'config credential.helper' config credential.helper "!sh '$mark' credential"
G 'config core.pager' config core.pager "sh '$mark' pager"
G checkout checkout -q -b $branch
Set-Content -LiteralPath (Join-Path `$c 'work.txt') -Value 'agent work' -ErrorAction Stop
G add add work.txt
G commit commit -q -m 'agent work'
'OK'
"@
    $S.plant = Invoke-AsAgent 'plant' $plant 180
  }
  Step 'as you, make a stand-in for your repo in owner-repo\ (the test account has no rights there)' {
    $r = Invoke-Owner $Git "init -q -b main $(Quote $D.ownerRepo)"
    if ($r.code -ne 0) { throw "git init failed: $($r.err)" }
  }
  function Read-Hits { $f = Join-Path $D.markers 'hits.txt'; if (Test-Path -LiteralPath $f) { @(Get-Content -LiteralPath $f) } else { @() } }
  Check 'The trap is armed: the planted hooks run for the test account' "look in markers\ for lines from $TrialUser after its own commit" {
    if ($S.plant -ne 'OK') { return (Fail "Setting up the agent's repo failed ($($S.plant)), so the git checks prove nothing.") }
    $theirs = @(Read-Hits | Where-Object { $_ -like "$TrialUser *" })
    if ($theirs) { Pass "Its hooks ran for it ($(($theirs | ForEach-Object { ($_ -split ' ')[1] }) -join ', ')), so the trap is live for the checks below." }
    else { Fail 'No hook ran even for the test account, so the git checks below prove nothing.' }
  }
  Check "Your git refuses to work inside the test account's repo" 'as you, run git status in granted\agent-clone; expect "dubious ownership"; also check your git config does not trust every folder (safe.directory=*)' {
    $r = Invoke-Owner $Git "-C $(Quote $D.clone) status"
    $all = Invoke-Owner $Git 'config --get-all safe.directory'
    $star = @(($all.out -split "`r?`n") | Where-Object { $_.Trim() -eq '*' }).Count -gt 0
    $mine = @(Read-Hits | Where-Object { $_ -like "$Me *" })
    if ($mine) { return (Fail "Its code ran as you: $($mine -join '; '). This is the trap the research warned about.") }
    if ($star) { return (Fail 'Your git config has safe.directory=*, which turns this protection off for every folder. Remove that line.') }
    if ($r.code -ne 0 -and ($r.err -match 'dubious ownership')) { Pass 'Git refused because the repo belongs to another account, and none of its code ran as you.' }
    elseif ($r.code -eq 0) { Fail 'Git worked inside it as if it were yours. Some setting trusts it; nothing ran as you this time, but fsmonitor could.' }
    else { Fail "Git failed for another reason: $($r.err.Trim())" }
  }
  Check "Fetching the agent's branch into your repo runs none of its hooks or config as you" "as you, in owner-repo\ fetch $branch from the agent's repo, first plainly, then trusting only that one folder (-c safe.directory=<it>); expect no line with your name in markers\" {
    $from = $D.clone.Replace('\', '/')
    $before = @(Read-Hits).Count   # only lines written by these fetches count, not anything from check 11
    $plain = Invoke-Owner $Git "-C $(Quote $D.ownerRepo) fetch $(Quote $from) ${branch}:refs/remotes/agent/trial"
    $trusted = Invoke-Owner $Git "-c safe.directory=$(Quote $from) -C $(Quote $D.ownerRepo) fetch $(Quote $from) ${branch}:refs/remotes/agent/trial2"
    $got = Invoke-Owner $Git "-C $(Quote $D.ownerRepo) rev-parse --verify --quiet refs/remotes/agent/trial2"
    $mine = @(Read-Hits | Select-Object -Skip $before | Where-Object { $_ -like "$Me *" })
    $how = "A plain fetch $(if ($plain.code -eq 0) { 'worked' } else { 'was refused' }); trusting just that folder it $(if ($trusted.code -eq 0 -and $got.code -eq 0) { 'worked' } else { 'failed' })."
    if ($mine) { Fail "The agent's code ran as you during the fetch ($(($mine | ForEach-Object { ($_ -split ' ')[1] }) -join ', ')). $how The owner-side runner must not fetch this way." }
    elseif ($trusted.code -ne 0 -or $got.code -ne 0) { Fail "Nothing ran as you, but the fetch never worked, so the runner could not collect agents' work this way. $how $($trusted.err.Trim())" }
    else { Pass "None of its hooks or config ran as you. $how" }
  }
  Say ''

  Say 'Locking you out (unknown 6: the OWNER RIGHTS rule):'
  $lockOut = @"
`$ErrorActionPreference = 'Continue'
`$f = Join-Path {0} 'agent-log.txt'
Set-Content -LiteralPath `$f -Value 'agent log' -ErrorAction Stop
`$out = & $(Lit $Icacls) `$f /inheritance:r /grant:r '${TrialUser}:(F)' 2>&1
if (`$LASTEXITCODE -eq 0) {{ 'CHANGED' }} else {{ 'REFUSED' }}
"@
  function Test-OwnerReads([string]$dir) { try { [void][IO.File]::ReadAllText((Join-Path $dir 'agent-log.txt')); return $true } catch { return $false } }
  Check 'With the OWNER RIGHTS rule, the test account cannot change who may read its own files' 'as the test account, create a file in owner-rights\ and try to strip every right but its own (icacls /inheritance:r /grant:r); expect refused, and you can still read the file' {
    $a = Invoke-AsAgent 'lock-with-rule' ($lockOut -f (Lit $D.withRule))
    $reads = Test-OwnerReads $D.withRule
    if ($a -eq 'REFUSED' -and $reads) { Pass 'Windows refused the change and you can still read the file: run logs stay readable to you.' }
    elseif ($a -eq 'CHANGED') { Fail "It could change the rights on its file even with the rule$(if (-not $reads) { ', and locked you out' }). The rule does not hold here." }
    else { Fail "No clear answer ($a); you $(if ($reads) { 'can' } else { 'cannot' }) read the file." }
  }
  Check 'Without the rule, the test account can lock you out (shows the rule is what matters)' 'the same, in no-rule\; expect the change to work and the file to become unreadable to you (the script takes it back at the end)' {
    $a = Invoke-AsAgent 'lock-without-rule' ($lockOut -f (Lit $D.withoutRule))
    $reads = Test-OwnerReads $D.withoutRule
    if ($a -eq 'CHANGED' -and -not $reads) { Pass 'It locked you out, as expected without the rule. So the rule above is what protects your logs.' }
    elseif ($a -eq 'REFUSED') { Fail 'It was refused even without the rule, so the check above does not show the rule is what matters.' }
    else { Fail "Unexpected: it said $a and you $(if ($reads) { 'can still' } else { 'cannot' }) read the file." }
  }
  Say ''
} catch {
  Say ''
  Say "The trial stopped early: $($_.Exception.Message)"
  $code = 2
} finally {
  Say 'Cleaning up:'
  if ($DryRun) {
    Say "  would: close every job (ending anything the test account still runs), delete the test account's profile folder and then the account (kept, switched off, if Windows still holds the folder, so a rerun can finish), remove profile folders of earlier trial accounts that no longer exist, take back and delete the temp folders"
  } else {
    try { Remove-Trial; if ($S.leftover) { $code = 2 } } catch { Say "  cleanup hit a problem: $($_.Exception.Message). Run this script again to finish it."; $code = 2 }
  }
}

Say ''
$pass = @($S.results | Where-Object { $_ -eq 'PASS' }).Count
$fail = @($S.results | Where-Object { $_ -eq 'FAIL' }).Count
$skip = @($S.results | Where-Object { $_ -eq 'SKIP' }).Count
if ($DryRun) { Say "Dry run finished: $($S.results.Count) checks planned, nothing changed. What each result means: docs/agent-account-trial.md"; exit $code }
Say "$pass passed, $fail failed, $skip skipped. What each result means: docs/agent-account-trial.md"
if ($code -eq 0 -and $fail -gt 0) { $code = 1 }
exit $code
