# One-time setup of the agents' own Windows account (R-23 stage 2; docs/agent-account-design.md sections 3 and 6,
# step 6). What it does and how to undo it, for the owner: docs/agent-account.md.
# Why: every agent runs as the owner today, so any agent can read the owner's secrets or write an owner decision (the
# A-34 audit). The trial (agent-account-trial.ps1, docs/agent-account-trial.md) proved a second standard account
# fixes that on this PC. This script makes the real one, atelier-agent, and its folders under C:\atelier-agent with
# exactly the rights in the design's section 3, then proves them with the trial's own checks against those real
# folders. It doesn't switch anything on: agents keep running as today until config.agentAccount is set (step 9).
# Run it through `atelier setup agent-account`, from an administrator PowerShell. Running it again repairs the rights
# and keeps the password. Pieces proven in the trial (the bridge, the kill-on-close job, the profile-first removal,
# the OWNER RIGHTS rule, (RD,RA,S) on the root) are reused as they were, each with the reason it is the way it is.
#   -DryRun   prints every step and every check and changes nothing (no administrator needed).
#   -Remove   undoes it: the account, its profile, its hiding, its password file and C:\atelier-agent.
param(
  [switch]$DryRun, [switch]$Remove,
  [string]$Root = 'C:\atelier-agent',
  [string]$AtelierHome = $(if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }),
  [string]$Atelier = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
)
$ErrorActionPreference = 'Stop'

$User = 'atelier-agent'
$UserDesc = 'Atelier agents (made by atelier setup)'   # how a rerun or -Remove knows the account is ours (48 max)
$CredFile = Join-Path $AtelierHome 'agent-account.xml'
$HideKey = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList'
# Section 3's table. rights: what the agent account gets on that folder; rule: the inheritable OWNER RIGHTS ACE
# (S-1-3-4), so files the agent makes there can't be re-locked against you (trial checks 13 and 14). home\ gets
# the rule too: the owner side reads the lead's transcript from home\claude.
$Folders = @(
  @{ name = 'tools';         rights = '(OI)(CI)(RX)'; rule = $false; what = "the agents' copy of the Atelier CLI and the shim on their Path" }
  @{ name = 'tools\bin';     rights = $null;          rule = $false; what = 'the shims (atelier.cmd, claude.cmd)' }
  @{ name = 'tools\atelier'; rights = $null;          rule = $false; what = 'one folder per published commit' }
  @{ name = 'tools\claude';  rights = $null;          rule = $false; what = 'the copy of your claude.exe' }
  @{ name = 'base';          rights = '(OI)(CI)(RX)'; rule = $false; what = "bare copies of each project's base branches, which you push into" }
  @{ name = 'clones';        rights = '(OI)(CI)(M)';  rule = $true;  what = "the agents' own git clones and checkouts" }
  @{ name = 'runs';          rights = '(OI)(CI)(M)';  rule = $true;  what = "each run's progress, evidence and out\ drop folder" }
  @{ name = 'lessons';       rights = '(OI)(CI)(M)';  rule = $true;  what = 'per-project lessons files' }
  @{ name = 'view';          rights = '(OI)(CI)(RX)'; rule = $false; what = 'the read-only snapshot of the board you publish' }
  @{ name = 'home';          rights = '(OI)(CI)(M)';  rule = $true;  what = "the account's scratch: TEMP and its Claude settings" }
  @{ name = 'home\temp';     rights = $null;          rule = $false; what = 'TEMP' }
  @{ name = 'home\claude';   rights = $null;          rule = $false; what = 'its CLAUDE_CONFIG_DIR' }
)
$Run = Join-Path $Root 'runs\selfcheck'   # the self-check's own run folder, removed at the end
$S = @{ cred = $null; leftover = $false; jobs = New-Object System.Collections.ArrayList; results = New-Object System.Collections.ArrayList }

function Say([string]$text) { Write-Output $text }
function Find-Tool([string]$name, [string]$fallback) {
  $c = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  if ($fallback -and (Test-Path $fallback)) { return $fallback }
  return $null
}
$Git = Find-Tool 'git.exe' (Join-Path $env:ProgramFiles 'Git\cmd\git.exe')
$Node = Find-Tool 'node.exe' (Join-Path $env:ProgramFiles 'nodejs\node.exe')
$PS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
$Takeown = Join-Path $env:SystemRoot 'System32\takeown.exe'
$Cli = Join-Path $Atelier 'bin\atelier.mjs'
$Me = $env:USERNAME
$MySid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$Secrets = @(
  @{ what = 'your dashboard login secret'; path = Join-Path $AtelierHome 'dashboard-token' },
  @{ what = 'your Claude sign-in file'; path = Join-Path $env:USERPROFILE '.claude\.credentials.json' },
  @{ what = "this account's own password file"; path = $CredFile }
)

# ---- kill-on-close job object (trial checks 6 and 7): closing the handle ends the process and all it started ----
function Add-JobType {
  if ('AtelierSetupJob' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class AtelierSetupJob {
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

# ---- the bridge, as in the trial: no window, piped stdio, the account's own environment ----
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
  $job = [AtelierSetupJob]::Create()
  [void]$S.jobs.Add($job)
  [AtelierSetupJob]::Assign($job, $p.Handle)
  return @{ process = $p; job = $job }
}
function Stop-Bridge($b) { if ($S.jobs.Contains($b.job)) { [AtelierSetupJob]::Close($b.job); $S.jobs.Remove($b.job) } }
function Get-BridgeError($b) {
  $e = $b.process.StandardError.ReadToEndAsync(); [void]$e.Wait(5000)
  $lines = @($(if ($e.IsCompleted) { $e.Result } else { '' }) -split "`r?`n" | Where-Object { $_.Trim() })
  $state = if ($b.process.WaitForExit(5000)) { "exit $($b.process.ExitCode)" } else { 'still running' }
  "It ended without answering ($state). It said: $(if ($lines) { ($lines | Select-Object -First 3 | ForEach-Object { $_.Trim() }) -join ' | ' } else { 'nothing' })"
}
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
function Lit([string]$a) { "'" + $a.Replace("'", "''") + "'" }
function Write-Text([string]$path, [string]$text) { [IO.File]::WriteAllText($path, $text.Replace("`r`n", "`n")) }
function Invoke-Owner([string]$File, [string]$Arguments, [string]$WorkDir = $env:SystemRoot) { Invoke-Bridge $File $Arguments $WorkDir $null 120 }
function Icacls([string]$what, [string]$arguments) {
  $r = Invoke-Owner $Icacls $arguments
  if ($r.code -ne 0) { throw "icacls could not $what`: $(($r.out + $r.err).Trim())" }
}
# A PowerShell snippet run as the agent account; it prints one word (ALLOWED, DENIED, OK...) or ERROR <reason>.
function Invoke-AsAgent([string]$name, [string]$code, [int]$TimeoutSec = 120) {
  $file = Join-Path $Run "scripts\$name.ps1"
  Write-Text $file @"
`$ErrorActionPreference = 'Stop'
function Denied(`$e) { while (`$e.InnerException) { `$e = `$e.InnerException }; return (`$e -is [UnauthorizedAccessException]) }
try {
$code
} catch { if (Denied `$_.Exception) { 'DENIED' } else { 'ERROR ' + `$_.Exception.Message } }
"@
  $r = Invoke-Bridge $PS "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File $(Quote $file)" $Run $S.cred $TimeoutSec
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

function New-Password {
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%+=?'
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return 'Aa1!' + (-join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] }))
}

# Take a folder back and delete it. Something the agent made may have been locked against you (that is what check
# 14 does on purpose, and what OWNER RIGHTS stops everywhere else), so take ownership and reset the rights first.
function Remove-Folder([string]$dir) {
  if (-not (Test-Path -LiteralPath $dir)) { return $true }
  [void](Invoke-Owner $Takeown "/f $(Quote $dir) /r /d Y")
  [void](Invoke-Owner $Icacls "$(Quote $dir) /reset /t /c /q")
  Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
  return -not (Test-Path -LiteralPath $dir)
}

# The account's profile goes first, while the account still exists; if Windows still holds it, the account stays
# (switched off) so a rerun finds both (the trial's order, after -ClaudeLogin left a live sign-in in a profile).
function Remove-Account {
  $u = Get-LocalUser -Name $User -ErrorAction SilentlyContinue
  if (-not $u) { Say "  there is no $User account"; return }
  $sid = $u.SID.Value
  Get-Process -IncludeUserName -ErrorAction SilentlyContinue | Where-Object { $_.UserName -like "*\$User" } |
    ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop } catch {} }
  $gone = $false
  for ($i = 0; $i -lt 10 -and -not $gone; $i++) {
    $prof = Get-CimInstance Win32_UserProfile -Filter "SID='$sid'" -ErrorAction SilentlyContinue
    if (-not $prof) { $gone = $true; break }
    try { $prof | Remove-CimInstance -ErrorAction Stop; $gone = $true } catch { Start-Sleep -Seconds 2 }
  }
  if ($gone) { Remove-LocalUser -SID $sid; Say "  removed the account $User and its profile folder" }
  else {
    Disable-LocalUser -SID $sid
    Say "  could not remove its profile folder yet (Windows still has it open), so $User is kept, switched off. Restart the PC and run this again with -Remove."
    $S.leftover = $true
  }
}

# The self-check's receipts\ test, and the shape every run's receipts\ gets: the owner side writes there, the agent
# only reads. Inheritance from runs\<id>\ (where the agent may write) is broken on this one folder.
function Set-ReceiptsRights([string]$dir) {
  [void](New-Item -ItemType Directory -Force -Path $dir)
  Icacls "seal $dir" "$(Quote $dir) /inheritance:r /grant:r *S-1-5-18:(OI)(CI)(F) *S-1-5-32-544:(OI)(CI)(F) *${MySid}:(OI)(CI)(F) $(Quote "${User}:(OI)(CI)(RX)")"
}

# ================= start =================
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Say $(if ($Remove) { "Removing the agents' Windows account ($User) and its folders" } else { "Setting up the agents' own Windows account ($User)" })
if ($DryRun) { Say 'DRY RUN: every step is printed and nothing is changed.' }
Say ''
Say "  account:        $User (a standard user, hidden from the sign-in screen)"
Say "  folders:        $Root"
Say "  password file:  $CredFile (readable only by you: Windows DPAPI)"
Say "  Atelier:        $Atelier"
Say "  git:            $(if ($Git) { $Git } else { 'not found' })"
Say "  node:           $(if ($Node) { $Node } else { 'not found' })"
Say "  administrator PowerShell: $(if ($admin) { 'yes' } else { 'no' })"
Say ''
if (-not $DryRun -and -not $admin) {
  Say 'This needs an administrator PowerShell, to make a Windows account. Right-click PowerShell, choose "Run as administrator", then run "atelier setup agent-account" there. Nothing was changed.'
  exit 2
}
if (-not $DryRun -and (-not $Git -or -not $Node)) { Say 'git and node must both be installed. Install the missing one, then run this again. Nothing was changed.'; exit 2 }
if (-not $DryRun) {
  $other = Get-LocalUser -Name $User -ErrorAction SilentlyContinue
  if ($other -and $other.Description -ne $UserDesc) { Say "A Windows account named $User already exists and Atelier didn't make it, so it was left alone. Nothing was changed."; exit 2 }
}

if ($Remove) {
  $code = 0
  Step "end every program the $User account is running, delete its profile folder, then the account" { Remove-Account }
  Step "stop hiding $User on the sign-in screen (remove its value under $HideKey)" {
    Remove-ItemProperty -Path $HideKey -Name $User -ErrorAction SilentlyContinue
  }
  Step "delete the password file $CredFile" { Remove-Item -LiteralPath $CredFile -Force -ErrorAction SilentlyContinue }
  Step "take back and delete $Root (the agents' clones, run folders and lessons there go with it; their pushed branches are safe in your repos)" {
    if (Remove-Folder $Root) { Say "  removed $Root" } else { Say "  could not fully remove $Root. Delete it by hand."; $S.leftover = $true }
  }
  if ($S.leftover) { $code = 2 }
  Say ''
  Say $(if ($DryRun) { 'Dry run finished: nothing changed.' } elseif ($code -eq 0) { 'Removed. Agents run as you, as before.' } else { 'Removal is not finished; the lines above say what is left.' })
  exit $code
}

$code = 0
try {
  Say 'Setting up:'
  Step "create the standard account $User in Users (or keep it if it is already there), with a random password nobody types, which never expires" {
    $u = Get-LocalUser -Name $User -ErrorAction SilentlyContinue
    $old = $null
    if ($u -and (Test-Path -LiteralPath $CredFile)) { try { $old = Import-Clixml -LiteralPath $CredFile } catch { $old = $null } }
    if ($u -and $old) { $S.cred = $old; Enable-LocalUser -SID $u.SID.Value; Say '      the account is already there; its password is kept' }
    else {
      $pw = ConvertTo-SecureString (New-Password) -AsPlainText -Force
      if ($u) { Set-LocalUser -SID $u.SID.Value -Password $pw; Enable-LocalUser -SID $u.SID.Value; Say '      the account was there but its password file was not, so it has a new password' }
      else { [void](New-LocalUser -Name $User -Password $pw -Description $UserDesc -AccountNeverExpires -PasswordNeverExpires -UserMayNotChangePassword) }
      $S.cred = New-Object System.Management.Automation.PSCredential($User, $pw)
    }
    if (-not (Get-LocalGroupMember -SID 'S-1-5-32-545' -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*\$User" })) { Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $User }
  }
  Step "save the password with Windows DPAPI in $CredFile, so only you, on this PC, can read it (the bridge uses it to start agents)" {
    [void](New-Item -ItemType Directory -Force -Path $AtelierHome)
    $tmp = "$CredFile.$PID.tmp"
    $S.cred | Export-Clixml -LiteralPath $tmp
    Move-Item -LiteralPath $tmp -Destination $CredFile -Force
  }
  Step "hide $User from the sign-in screen (a 0 under $HideKey)" {
    if (-not (Test-Path $HideKey)) { [void](New-Item -Path $HideKey -Force) }
    [void](New-ItemProperty -Path $HideKey -Name $User -Value 0 -PropertyType DWord -Force)
  }
  # C:\ lets every signed-in account change new folders, so the root's inherited rights are replaced (the trial).
  Step "make $Root, open only to you, SYSTEM and administrators" {
    [void](New-Item -ItemType Directory -Force -Path $Root)
    Icacls "set the rights on $Root" "$(Quote $Root) /inheritance:r /grant:r *S-1-5-18:(OI)(CI)(F) *S-1-5-32-544:(OI)(CI)(F) *${MySid}:(OI)(CI)(F)"
  }
  # node and git examine every folder above where they work (trial check 4, then v6d8): read attributes, list and
  # synchronize on the root alone, nothing inherited. Without S node still fails with EPERM lstat.
  Step "let $User read the attributes of $Root itself and list its folder names (no write, nothing inherited)" {
    Icacls "grant $User read-attributes on $Root" "$(Quote $Root) /grant:r $(Quote "${User}:(RD,RA,S)")"
  }
  foreach ($f in $Folders) {
    $dir = Join-Path $Root $f.name
    $how = if ($f.rights -eq '(OI)(CI)(RX)') { 'Read and run' } elseif ($f.rights) { "Modify$(if ($f.rule) { ', with the OWNER RIGHTS rule' })" } else { 'the same as the folder above' }
    Step "make $dir ($($f.what)): $User gets $how" {
      [void](New-Item -ItemType Directory -Force -Path $dir)
      if ($f.rights) {
        # A rerun repairs: back to what the root passes down, then the grants again.
        Icacls "reset $dir" "$(Quote $dir) /reset"
        Icacls "grant $User on $dir" "$(Quote $dir) /grant:r $(Quote "${User}:$($f.rights)")"
        if ($f.rule) { Icacls "add the OWNER RIGHTS rule on $dir" "$(Quote $dir) /grant:r $(Quote '*S-1-3-4:(OI)(CI)(IO)(M)')" }
      }
    }
  }
  Step "seal receipts\ in every run folder already under $Root\runs: $User may read it, only you write it" {
    foreach ($r in @(Get-ChildItem -LiteralPath (Join-Path $Root 'runs') -Directory -ErrorAction SilentlyContinue)) { Set-ReceiptsRights (Join-Path $r.FullName 'receipts') }
  }
  Step "publish the agents' copy of the Atelier CLI (your last commit, never uncommitted edits) into $Root\tools\atelier and point tools\bin\atelier.cmd at it, and a copy of your claude.exe into $Root\tools\claude with tools\bin\claude.cmd" {
    $r = Invoke-Owner $Node "$(Quote $Cli) setup agent-account publish --root $(Quote $Root)" $Atelier
    if ($r.code -ne 0) { throw "publishing the CLI copy failed: $(($r.out + $r.err).Trim())" }
    $S.publish = ($r.out.Trim() -split "`r?`n" | Select-Object -Last 1) | ConvertFrom-Json
    Say "      published $($S.publish.sha.Substring(0, 8)); the agents' Path is $($S.publish.path)"
    if ($S.publish.claude) { Say '      published claude for the agents' } else { Say "      claude was NOT published: $($S.publish.claudeError)" }
  }
  Step "make the self-check's own run folder $Run (with out\, a sealed receipts\, and scripts\); it is removed at the end" {
    foreach ($d in 'out', 'scripts') { [void](New-Item -ItemType Directory -Force -Path (Join-Path $Run $d)) }
    Set-ReceiptsRights (Join-Path $Run 'receipts')
  }
  Say ''

  Say "Self-check, as $User against the real folders (the trial's checks 1 to 7 and 11 to 14, and the CLI):"
  Check "$User can't list your user folder" 'list the names in your user folder; expect "access denied"' {
    $a = Invoke-AsAgent 'list-profile' "[void][IO.Directory]::GetFileSystemEntries($(Lit $env:USERPROFILE)); 'ALLOWED'"
    if ($a -eq 'DENIED') { Pass 'Windows refused: the default rights on your user folder keep it out.' }
    elseif ($a -eq 'ALLOWED') { Fail 'It could list your user folder. A folder above your files is shared with all users; fix that before turning this on.' }
    else { Fail "No clear answer: $a" }
  }
  foreach ($sec in $Secrets) {
    $what = $sec.what; $path = $sec.path
    Check "$User can't open $what" 'open it for reading and close it at once, reading nothing; expect "access denied"' {
      if (-not (Test-Path -LiteralPath $path)) { return (Skip "There is no such file on this PC ($path).") }
      $a = Invoke-AsAgent 'open-secret' "`$f = [IO.File]::Open($(Lit $path), 'Open', 'Read', 'ReadWrite'); `$f.Dispose(); 'ALLOWED'"
      if ($a -eq 'DENIED') { Pass 'Windows refused to open it. Nothing was read.' }
      elseif ($a -eq 'ALLOWED') { Fail "It could open $what (nothing was read). Someone widened the rights on it or a folder above." }
      else { Fail "No clear answer: $a" }
    }
  }
  $clone = Join-Path $Root 'clones\.selfcheck'
  Check "$User can work in its clones folder with plain files, node and git" "in $clone, which it makes itself: write and read a file, run a node script, make a git repo and commit, and arm it with hooks for the two git checks below" {
    $mark = (Join-Path $Run 'mark.sh').Replace('\', '/')
    $hits = (Join-Path $Run 'hits.txt').Replace('\', '/')
    Write-Text (Join-Path $Run 'mark.sh') "#!/bin/sh`necho ""`$USERNAME `$1"" >> ""$hits""`nexit 0`n"
    $hooks = 'post-checkout', 'post-merge', 'reference-transaction', 'pre-push', 'pre-receive', 'update', 'post-update', 'post-receive', 'pre-auto-gc', 'fsmonitor-watchman', 'post-commit'
    $hookLines = ($hooks | ForEach-Object { "[IO.File]::WriteAllText((Join-Path `$h '$_'), ""#!/bin/sh``nsh '$mark' hook-$_``n"")" }) -join "`n"
    $g = Lit $Git
    $a = Invoke-AsAgent 'clone-work' @"
`$ErrorActionPreference = 'Continue'
if (-not `$env:HOME) { `$env:HOME = `$env:USERPROFILE }
`$c = $(Lit $clone)
function G([string]`$what) {
  `$out = & $g -C `$c @args 2>&1
  if (`$LASTEXITCODE -ne 0) { throw "git `$what failed (exit `$LASTEXITCODE): `$((@(`$out) | ForEach-Object { "`$_".Trim() } | Where-Object { `$_ }) -join ' | ')" }
}
New-Item -ItemType Directory -Path `$c -ErrorAction Stop | Out-Null
Set-Content -LiteralPath (Join-Path `$c 'hi.js') -Value "console.log('node ok')" -ErrorAction Stop
`$n = & $(Lit $Node) (Join-Path `$c 'hi.js') 2>&1
if ("`$n".Trim() -ne 'node ok') { throw "node said: `$n" }
G init init -q -b main
`$h = Join-Path `$c '.git\hooks'
$hookLines
G 'config user.name' config user.name agent
G 'config user.email' config user.email agent@example.invalid
G 'config core.hooksPath' config core.hooksPath (`$h.Replace('\','/'))
G 'config core.fsmonitor' config core.fsmonitor "sh '$mark' fsmonitor"
G 'config uploadpack.packObjectsHook' config uploadpack.packObjectsHook "sh '$mark' packObjectsHook"
G checkout checkout -q -b atelier/selfcheck
G add add hi.js
G commit commit -q -m 'self-check'
'OK'
"@ 180
    $S.clone = $a
    if ($a -eq 'OK') { Pass 'Files, node and git all work there, outside your user folder.' } else { Fail "It could not: $a" }
  }
  Check "$User can't read or change your Atelier state, the view, its tools or its receipts" "read $AtelierHome\config.json and write a file into $AtelierHome, view\, tools\bin\ and the self-check's receipts\; expect every one refused" {
    $tries = [ordered]@{
      'read your config.json'   = "[void][IO.File]::ReadAllText($(Lit (Join-Path $AtelierHome 'config.json'))); 'ALLOWED'"
      'write into ~\.atelier'   = "[IO.File]::WriteAllText($(Lit (Join-Path $AtelierHome 'forged.json')), 'x'); 'ALLOWED'"
      'write into view\'        = "[IO.File]::WriteAllText($(Lit (Join-Path $Root 'view\forged.json')), 'x'); 'ALLOWED'"
      'add a program beside the shim' = "[IO.File]::WriteAllText($(Lit (Join-Path $Root 'tools\bin\forged.cmd')), 'x'); 'ALLOWED'"
      'write a receipt'         = "[IO.File]::WriteAllText($(Lit (Join-Path $Run 'receipts\forged.json')), 'x'); 'ALLOWED'"
    }
    $bad = @($tries.Keys | Where-Object { (Invoke-AsAgent 'owner-state' $tries[$_]) -ne 'DENIED' })
    if (-not $bad) { Pass 'All five were refused: the board, the view, the shim and receipts are yours alone to write.' } else { Fail "Not refused: $($bad -join ', ')." }
  }
  Check "A program started as $User streams in and out, line by line, with no window" 'start node as the account through .NET Process (piped, no window); send three lines one at a time and wait for each reply' {
    $file = Join-Path $Run 'scripts\echo.js'
    Write-Text $file "const os=require('os');process.stdin.setEncoding('utf8');let buf='';process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const l=buf.slice(0,i).trim();buf=buf.slice(i+1);if(l)process.stdout.write(JSON.stringify({user:os.userInfo().username,echo:l})+'\n');}});"
    $b = Start-Bridge $Node (Quote $file) $Run $S.cred
    try {
      $replies = @()
      foreach ($word in 'one', 'two', 'three') {
        $b.process.StandardInput.WriteLine($word); $b.process.StandardInput.Flush()
        $t = $b.process.StandardOutput.ReadLineAsync()
        if (-not $t.Wait(60000)) { return (Fail "No reply to '$word' within 60 seconds: the output does not stream.") }
        if ($null -eq $t.Result) { return (Fail "No reply to '$word'. $(Get-BridgeError $b)") }
        $replies += ($t.Result | ConvertFrom-Json)
      }
      $b.process.Refresh()
      $users = @($replies | ForEach-Object { $_.user } | Select-Object -Unique)
      if (($replies | ForEach-Object { $_.echo }) -join ',' -ne 'one,two,three') { return (Fail 'The replies came back wrong.') }
      if ($users.Count -ne 1 -or $users[0] -ne $User) { return (Fail "It ran as '$($users -join ',')', not $User.") }
      if ($b.process.MainWindowHandle -ne [IntPtr]::Zero) { return (Fail 'It opened a window.') }
      Pass "It ran as $User, answered each line as sent, with no window."
    } finally { Stop-Bridge $b }
  }
  Check 'Closing the job ends the program and everything it started' 'as the account, start node, have it start a second node, close the kill-on-close job, and check both are gone within 5 seconds' {
    $file = Join-Path $Run 'scripts\tree.js'
    Write-Text $file "const {spawn}=require('child_process');process.stdin.setEncoding('utf8');process.stdin.on('data',d=>{if(d.includes('spawn')){const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});process.stdout.write(JSON.stringify({parent:process.pid,child:c.pid})+'\n');}});setInterval(()=>{},1000);"
    $b = Start-Bridge $Node (Quote $file) $Run $S.cred
    try {
      $b.process.StandardInput.WriteLine('spawn'); $b.process.StandardInput.Flush()
      $t = $b.process.StandardOutput.ReadLineAsync()
      if (-not $t.Wait(60000) -or $null -eq $t.Result) { return (Fail "The program never reported its second process. $(Get-BridgeError $b)") }
      $ids = $t.Result | ConvertFrom-Json
    } finally { Stop-Bridge $b }
    $left = @()
    for ($i = 0; $i -lt 10; $i++) { $left = @($ids.parent, $ids.child | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }); if (-not $left) { break }; Start-Sleep -Milliseconds 500 }
    if (-not $left) { Pass 'Both were gone: stopping an agent ends its whole tree.' } else { Fail "Still running after 5 seconds: process $($left -join ', ')." }
  }
  function Read-Hits { $f = Join-Path $Run 'hits.txt'; if (Test-Path -LiteralPath $f) { @(Get-Content -LiteralPath $f) } else { @() } }
  Check "Your git refuses to work inside $User's clone" 'as you, git status in clones\.selfcheck; expect "dubious ownership", and no safe.directory=* in your git config' {
    if ($S.clone -ne 'OK') { return (Fail 'The clone check above failed, so there is no clone to test.') }
    $r = Invoke-Owner $Git "-C $(Quote $clone) status"
    $all = Invoke-Owner $Git 'config --get-all safe.directory'
    $mine = @(Read-Hits | Where-Object { $_ -like "$Me *" })
    if ($mine) { return (Fail "Its code ran as you: $($mine -join '; ').") }
    if (@(($all.out -split "`r?`n") | Where-Object { $_.Trim() -eq '*' }).Count) { return (Fail 'Your git config has safe.directory=*, which turns this protection off. Remove that line.') }
    if ($r.code -ne 0 -and $r.err -match 'dubious ownership') { Pass 'Git refused: the clone belongs to another account, and none of its code ran as you.' }
    else { Fail "Git did not refuse as expected (exit $($r.code)): $($r.err.Trim())" }
  }
  Check "Fetching $User's branch the runner's way runs none of its code as you" 'as you, into a scratch repo of yours, the fetch form of the design (section 4): -c safe.directory=<clone> -c core.fsmonitor= -c core.hooksPath=NUL fetch --no-recurse-submodules --no-tags; expect the branch fetched and no line with your name from its hooks' {
    if ($S.clone -ne 'OK') { return (Fail 'The clone check above failed, so there is nothing to fetch.') }
    $ownerRepo = Join-Path $Root '.selfcheck-owner'
    $r = Invoke-Owner $Git "init -q -b main $(Quote $ownerRepo)"
    if ($r.code -ne 0) { return (Fail "git init failed: $($r.err.Trim())") }
    $from = $clone.Replace('\', '/')
    $before = @(Read-Hits).Count
    $f = Invoke-Owner $Git "-c safe.directory=$(Quote $from) -c core.fsmonitor= -c core.hooksPath=NUL -C $(Quote $ownerRepo) fetch --no-recurse-submodules --no-tags $(Quote $from) +atelier/selfcheck:refs/agent/selfcheck"
    $got = Invoke-Owner $Git "-C $(Quote $ownerRepo) rev-parse --verify --quiet refs/agent/selfcheck"
    $mine = @(Read-Hits | Select-Object -Skip $before | Where-Object { $_ -like "$Me *" })
    if ($mine) { Fail "Its code ran as you during the fetch: $(($mine | ForEach-Object { ($_ -split ' ')[1] }) -join ', ')." }
    elseif ($f.code -ne 0 -or $got.code -ne 0) { Fail "Nothing ran as you, but the fetch did not work: $($f.err.Trim())" }
    else { Pass 'The branch arrived under refs/agent/ and none of its hooks or config ran as you.' }
  }
  $lockOut = @"
`$ErrorActionPreference = 'Continue'
`$f = Join-Path {0} 'agent-log.txt'
Set-Content -LiteralPath `$f -Value 'agent log' -ErrorAction Stop
`$out = & $(Lit $Icacls) `$f /inheritance:r /grant:r '${User}:(F)' 2>&1
if (`$LASTEXITCODE -eq 0) {{ 'CHANGED' }} else {{ 'REFUSED' }}
"@
  function Test-OwnerReads([string]$dir) { try { [void][IO.File]::ReadAllText((Join-Path $dir 'agent-log.txt')); return $true } catch { return $false } }
  Check "With the OWNER RIGHTS rule, $User can't lock you out of its own files in runs\" 'as the account, make a file in the self-check run folder and try to strip every right but its own; expect refused, and you can still read it' {
    $a = Invoke-AsAgent 'lock-with-rule' ($lockOut -f (Lit $Run))
    $reads = Test-OwnerReads $Run
    if ($a -eq 'REFUSED' -and $reads) { Pass 'Windows refused and you can still read the file: run logs and evidence stay readable to you.' }
    else { Fail "It said $a, and you $(if ($reads) { 'can' } else { 'cannot' }) read the file. The rule does not hold here." }
  }
  Check "Without the rule, $User could lock you out (shows the rule is what matters)" "the same in a scratch folder with Modify and no rule ($Root\.selfcheck-norule); expect the change to work, then it is taken back and deleted" {
    $dir = Join-Path $Root '.selfcheck-norule'
    [void](New-Item -ItemType Directory -Force -Path $dir)
    Icacls 'grant the control folder' "$(Quote $dir) /grant:r $(Quote "${User}:(OI)(CI)(M)")"
    $a = Invoke-AsAgent 'lock-without-rule' ($lockOut -f (Lit $dir))
    $reads = Test-OwnerReads $dir
    if ($a -eq 'CHANGED' -and -not $reads) { Pass 'It locked you out there, as expected without the rule, so the rule on the real folders is what protects you.' }
    else { Fail "Unexpected: it said $a and you $(if ($reads) { 'can still' } else { 'cannot' }) read the file, so the check above proves less than it should." }
  }
  $agentEnv = if ($S.publish) { @"
`$env:Path = $(Lit $S.publish.path)
`$env:ATELIER_AGENT = '1'; `$env:ATELIER_HOME = $(Lit $Root); `$env:ATELIER_VIEW = $(Lit (Join-Path $Root 'view'))
`$env:ATELIER_TASK = 'selfcheck'; `$env:TEMP = $(Lit (Join-Path $Root 'home\temp')); `$env:TMP = `$env:TEMP
Remove-Item Env:ATELIER_ROLE, Env:ATELIER_PROJECT -ErrorAction SilentlyContinue
"@ } else { '' }
  Check "With the bridge's Path, 'atelier' is the agents' own copy" "as the account, with the Path lib/bridge.mjs gives agents, where.exe atelier; expect $Root\tools\bin\atelier.cmd" {
    if (-not $S.publish) { return (Fail 'The CLI copy was not published, so there is nothing to find.') }
    $a = Invoke-AsAgent 'where-atelier' "$agentEnv`n`$ErrorActionPreference = 'Continue'`n`$w = @(& where.exe atelier 2>`$null); if (`$w) { 'AT ' + `$w[0] } else { 'NONE' }"
    if ($a -eq "AT $(Join-Path $Root 'tools\bin\atelier.cmd')") { Pass "It found $($a.Substring(3))." } else { Fail "It found: $a" }
  }
  Check "As $User, 'atelier request' leaves a drop in its run's out\ folder" 'as the account, with that Path and ATELIER_AGENT=1, atelier request --to lead "self-check"; expect one .json in runs\selfcheck\out (nothing reads it: it says "Queued" after 10 seconds)' {
    if (-not $S.publish) { return (Fail 'The CLI copy was not published.') }
    $a = Invoke-AsAgent 'agent-request' "$agentEnv`n`$ErrorActionPreference = 'Continue'`n`$o = & atelier request --to lead 'self-check' 2>&1`n'SAID ' + ((@(`$o) | ForEach-Object { `"`$_`".Trim() } | Where-Object { `$_ }) -join ' | ')" 180
    $drops = @(Get-ChildItem -LiteralPath (Join-Path $Run 'out') -Filter '*.json' -File -ErrorAction SilentlyContinue)
    $body = if ($drops) { try { Get-Content -LiteralPath $drops[0].FullName -Raw | ConvertFrom-Json } catch { $null } }
    if ($drops.Count -eq 1 -and $body.kind -eq 'request' -and $body.to -eq 'lead') { Pass "One request drop arrived ($($drops[0].Name)). The CLI said: $($a -replace '^SAID ', '')" }
    else { Fail "Expected one request drop, found $($drops.Count). The CLI said: $a" }
  }
  Say ''
} catch {
  Say ''
  Say "Setup stopped early: $($_.Exception.Message)"
  Say 'Run it again: it picks up where it stopped and repairs what is there.'
  $code = 2
} finally {
  foreach ($j in @($S.jobs)) { [AtelierSetupJob]::Close($j) }; $S.jobs.Clear()
  Say 'Cleaning up the self-check:'
  if ($DryRun) { Say "  would: take back and delete $Run, $Root\clones\.selfcheck, $Root\.selfcheck-owner and $Root\.selfcheck-norule" }
  else {
    foreach ($d in $Run, (Join-Path $Root 'clones\.selfcheck'), (Join-Path $Root '.selfcheck-owner'), (Join-Path $Root '.selfcheck-norule')) {
      if (-not (Remove-Folder $d)) { Say "  could not fully remove $d. Run this again, or delete it by hand." }
    }
    Say '  done'
  }
}

Say ''
$pass = @($S.results | Where-Object { $_ -eq 'PASS' }).Count
$fail = @($S.results | Where-Object { $_ -eq 'FAIL' }).Count
$skip = @($S.results | Where-Object { $_ -eq 'SKIP' }).Count
if ($DryRun) { Say "Dry run finished: $($S.results.Count) checks planned, nothing changed. What it does and how to undo it: docs/agent-account.md"; exit $code }
Say "$pass passed, $fail failed, $skip skipped."
if ($code -eq 0 -and $fail -gt 0) { $code = 1 }
Say $(if ($code -eq 0) { "The agents' account is ready. Nothing runs as it yet: agents keep running as you until it is turned on. To undo: atelier setup agent-account --remove" } else { 'Not ready: the lines above say what failed. Nothing runs as the account, so nothing changed for your agents.' })
exit $code
