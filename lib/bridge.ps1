# The spawn bridge: start one program as the agent account and pipe it, so agent code never runs as the owner
# (R-23 stage 2; docs/agent-account-design.md section 5). lib/bridge.mjs starts this owner-side with piped stdio.
# Why a script and not node: node can't start a process under another account's password, and .NET can. This is
# the trial's proven form (atelier/scripts/agent-account-trial.ps1, checks 6 and 7 passed on this PC 2026-12-20).
#
# Protocol. The first stdin line is JSON:
#   { exe, argline, cwd, env: {name: value}, mode: 'stream' | 'console', credFile?, self? }
# credFile is the owner's DPAPI-protected PSCredential (Export-Clixml) for the agent account. self: true runs as
# the current user instead; lib/bridge.mjs only sends it from tests, so a missing credFile can never fall back
# to running as the owner by accident.
#   stream:  every later stdin byte goes to the program, its stdout and stderr come back as raw bytes, and the
#            bridge exits with the program's exit code.
#   console: the program gets its own hidden console and no pipes (what claude --remote-control needs). The
#            bridge prints one line {"pid": n} and exits with the program's exit code.
# The program runs inside a kill-on-close Job Object, so when this bridge ends, for any reason (killTree, a crash,
# the owner's runner dying), Windows ends the program and everything it started. The owner can't always kill the
# agent's processes directly (they belong to another account); closing the job always works.
# The bridge starts lib/agent-relay.mjs, and that starts the program: Windows refuses a command line over 1,024
# characters for another account, and a lead's is three times that (docs/agent-account-gaps.md, gap 1).
# The environment is exactly the header's env: the owner's own variables are cleared first, never inherited. As the
# account, the relay then moves TEMP, TMP, UV_CACHE_DIR and SECURITY_WARNINGS_STATE_DIR into the account's own
# profile (gap 2).
# Bridge failures go to stderr as one plain line starting "atelier bridge:" and exit 70.
$ErrorActionPreference = 'Stop'

function Fail([string]$why) { [Console]::Error.WriteLine("atelier bridge: $why"); exit 70 }

# ---- the header: read raw bytes up to the first newline, so nothing after it is swallowed by a reader's buffer ----
$stdin = [Console]::OpenStandardInput()
$bytes = New-Object System.Collections.Generic.List[byte]
for (;;) {
  $b = $stdin.ReadByte()
  if ($b -lt 0) { Fail 'no start request arrived (stdin closed first).' }
  if ($b -eq 10) { break }
  $bytes.Add([byte]$b)
}
try { $req = [Text.Encoding]::UTF8.GetString($bytes.ToArray()) | ConvertFrom-Json } catch { Fail 'the start request was not valid JSON.' }
if (-not $req.exe) { Fail 'the start request named no program.' }
$mode = if ($req.mode) { [string]$req.mode } else { 'stream' }
if ($mode -ne 'stream' -and $mode -ne 'console') { Fail "unknown mode '$mode'." }

# ---- kill-on-close job object (the trial's AtelierTrialJob, renamed) ----
if (-not ('AtelierBridgeJob' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class AtelierBridgeJob {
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
  public static IntPtr Create() {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Win32Exception();
    Extended e = new Extended(); e.BasicLimits.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!SetInformationJobObject(job, 9, ref e, Marshal.SizeOf(typeof(Extended)))) throw new Win32Exception();
    return job; }
  public static void Assign(IntPtr job, IntPtr process) { if (!AssignProcessToJobObject(job, process)) throw new Win32Exception(); }
  // Copies bytes as they arrive and flushes each chunk. Stream.CopyToAsync into the program's stdin sat in its
  // 4 KB buffer, so a line the runner sent never reached the program until stdin closed (first test run).
  public static System.Threading.Thread Pump(System.IO.Stream from, System.IO.Stream to, bool closeAtEnd) {
    var t = new System.Threading.Thread(() => {
      var buf = new byte[65536];
      try { int n; while ((n = from.Read(buf, 0, buf.Length)) > 0) { to.Write(buf, 0, n); to.Flush(); } } catch { }
      if (closeAtEnd) { try { to.Close(); } catch { } }
    });
    t.IsBackground = true; t.Start(); return t;
  }
}
'@
}

# ---- who it runs as ----
$cred = $null
if ($req.credFile) {
  if (-not (Test-Path -LiteralPath $req.credFile)) { Fail "the agent account's password file is missing ($($req.credFile)). Run: atelier setup agent-account" }
  try { $cred = Import-Clixml -LiteralPath $req.credFile } catch { Fail "the agent account's password file could not be read. Run atelier setup agent-account again to repair it." }
} elseif (-not $req.self) {
  Fail 'no agent account was given, so nothing was started.'
}

# ---- the relay: the agents' published copy of lib/agent-relay.mjs, and the node that runs it ----
# Both are named by the shim behind the agents' own `atelier` (tools\bin\atelier.cmd, first on their Path; written by
# lib/agentcli.mjs, read-only to the account), so the relay is always the version their CLI is.
$relay = $null
$shim = "$(([string]$req.env.Path -split ';')[0])\atelier.cmd"
if ((Test-Path -LiteralPath $shim) -and ([IO.File]::ReadAllText($shim) -match '(?m)^"([^"]+)" "([^"]+)\\bin\\atelier\.mjs"')) {
  $found = @{ node = $Matches[1]; file = "$($Matches[2])\lib\agent-relay.mjs" }
  if (Test-Path -LiteralPath $found.file) { $relay = $found }
}
# Only a test (self) may go without. As the account, a direct start would fail on a long line and hang in Python,
# both hard to trace back to here.
if (-not $relay -and $cred) { Fail "the agents' copy of Atelier is missing or too old to start programs. The scheduler renews it within a minute. If this stays, run: atelier setup agent-account" }

$psi = New-Object System.Diagnostics.ProcessStartInfo
if ($relay) { $psi.FileName = $relay.node; $psi.Arguments = '"' + $relay.file + '"' }
else { $psi.FileName = [string]$req.exe; $psi.Arguments = [string]$req.argline }
if ($req.cwd) { $psi.WorkingDirectory = [string]$req.cwd }
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.EnvironmentVariables.Clear()
if ($req.env) { foreach ($p in $req.env.PSObject.Properties) { $psi.EnvironmentVariables[$p.Name] = [string]$p.Value } }
if ($relay) {
  $who = if ($cred) { 'account' } else { 'self' }
  $psi.EnvironmentVariables['ATELIER_RELAY_START'] = "$mode $who`n$($req.exe)`n$($req.argline)"
}
if ($mode -eq 'stream') { $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true }
if ($cred) {
  $user = $cred.UserName; $domain = $env:COMPUTERNAME
  if ($user -match '^(.+)\\(.+)$') { $domain = $Matches[1]; $user = $Matches[2] }
  $psi.UserName = $user; $psi.Password = $cred.Password; $psi.Domain = $domain
  $psi.LoadUserProfile = $true
}

try { $job = [AtelierBridgeJob]::Create() } catch { Fail "Windows refused a job object ($($_.Exception.Message))." }
try { $proc = [System.Diagnostics.Process]::Start($psi) } catch {
  $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
  Fail "could not start $($req.exe): $($e.Message)"
}
try { [AtelierBridgeJob]::Assign($job, $proc.Handle) } catch {
  try { $proc.Kill() } catch {}
  Fail "could not put the program in a job object, so it was stopped ($($_.Exception.Message))."
}

if ($mode -eq 'console') {
  [Console]::Out.WriteLine('{"pid":' + $proc.Id + '}'); [Console]::Out.Flush()
  $proc.WaitForExit()
  exit $proc.ExitCode
}

# ---- stream: pump bytes both ways until the program ends ----
# When the owner side closes its end, the program sees end of input too (claude -p reads its prompt to EOF).
# The relay starts nothing until this line arrives, so the program can't exist before the relay is in the job object.
if ($relay) { try { $proc.StandardInput.BaseStream.WriteByte(10); $proc.StandardInput.BaseStream.Flush() } catch {} }
$null = [AtelierBridgeJob]::Pump($stdin, $proc.StandardInput.BaseStream, $true)
$toOut = [AtelierBridgeJob]::Pump($proc.StandardOutput.BaseStream, [Console]::OpenStandardOutput(), $false)
$toErr = [AtelierBridgeJob]::Pump($proc.StandardError.BaseStream, [Console]::OpenStandardError(), $false)
$proc.WaitForExit()
# Something the program started may still hold its output open; don't wait on it for long, the job ends it.
$null = $toOut.Join(5000); $null = $toErr.Join(5000)
exit $proc.ExitCode
