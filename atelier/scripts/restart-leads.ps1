# Moves running leads onto the model a fresh lead would get now. A lead keeps the model (and the code) it was
# started with until its whole "atelier lead <project>" process ends; the dashboard's restart button reuses it
# (2f2g, 22 Dec: every lead was to start on Opus 5.6, and four were still running on older ones).
# For the owner, from an Inbox approval or a terminal:
#   powershell -NoProfile -ExecutionPolicy Bypass -File atelier/scripts/restart-leads.ps1 [-DryRun]
#
# It acts only on a project whose lead is wanted and whose lead.pid is that lead's own claude session (Windows
# reuses pids, so the command line is checked). A lead that is off stays off, and one already on the right model is
# left running. Runners, the dashboard and the owner's own Claude windows are never stopped; a lead's watch ends
# with its lead, as it does when the dashboard stops one.
#
# lead.wanted is never removed here: if this script is cut short, or a lead doesn't come back, Atelier's scheduler
# still knows the owner wants it and starts it again.
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$atelierHome = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$projects = Join-Path $atelierHome 'projects'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$atelier = Join-Path $root 'bin\atelier.mjs'
$clock = [Diagnostics.Stopwatch]::StartNew()

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AtelierArgs {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string line, out int count);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
  public static string[] Split(string line) {
    int n; IntPtr p = CommandLineToArgvW(line, out n);
    if (p == IntPtr.Zero) return new string[0];
    var r = new string[n];
    for (int i = 0; i < n; i++) r[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, i * IntPtr.Size));
    LocalFree(p);
    return r;
  }
}
'@

function Get-Proc([int]$id) { if ($id) { Get-CimInstance Win32_Process -Filter "ProcessId=$id" } }
function Get-Argv($p) { if ($p -and $p.CommandLine) { [AtelierArgs]::Split($p.CommandLine) } else { @() } }
function Get-Number([string]$file) {
  try { $text = ([IO.File]::ReadAllText($file)).Trim(); if ($text -match '^\d+$') { return [int]$text } } catch {}
  return 0
}

# The command after "atelier.mjs" in a node process's command line: @('lead', 'realmillion'), or nothing.
function Get-AtelierCommand($p) {
  if (-not $p -or $p.Name -ne 'node.exe') { return @() }
  $argv = @(Get-Argv $p)
  for ($i = 1; $i -lt $argv.Count - 1; $i++) {
    if ((Split-Path -Leaf $argv[$i]) -eq 'atelier.mjs') { return @($argv[($i + 1)..($argv.Count - 1)]) }
  }
  return @()
}
function Test-Wrapper($p, [string]$alias) {
  $command = @(Get-AtelierCommand $p)
  return $command.Count -ge 2 -and $command[0] -eq 'lead' -and $command[1] -eq $alias
}

# The process in lead.pid, if it really is this project's lead: claude (or a test's stand-in, ATELIER_LEAD_CLAUDE)
# started with --remote-control "<alias> lead". Under the agent account lead.pid is the bridge that runs claude as
# another user, whose model can't be read from here: that comes back with Hidden set.
function Get-Lead([string]$alias) {
  $p = Get-Proc (Get-Number (Join-Path $projects "$alias\lead.pid"))
  if (-not $p) { return $null }
  $argv = @(Get-Argv $p)
  $isClaude = $p.Name -eq 'claude.exe' -or ($env:ATELIER_LEAD_CLAUDE -and $p.Name -eq 'node.exe' -and $argv.Count -gt 1 -and $argv[1] -eq $env:ATELIER_LEAD_CLAUDE)
  if ($isClaude) {
    $at = [array]::IndexOf($argv, '--remote-control')
    if ($at -lt 0 -or $argv[$at + 1] -ne "$alias lead") { return $null }
    $m = [array]::IndexOf($argv, '--model')
    $model = if ($m -ge 0) { $argv[$m + 1] } else { '' }
    return [pscustomobject]@{ Proc = $p; Model = $model; Hidden = $false }
  }
  if ($p.Name -eq 'powershell.exe' -and $p.CommandLine -match '[\\/]lib[\\/]bridge\.ps1' -and (Test-Wrapper (Get-Proc $p.ParentProcessId) $alias)) {
    return [pscustomobject]@{ Proc = $p; Model = ''; Hidden = $true }
  }
  return $null
}

# What a lead started now would be given, from Atelier itself (the project's own choice, the default, a stand-in).
function Get-Target([string]$alias) {
  $said = @(& $node $atelier project model $alias) -join "`n"
  if ($LASTEXITCODE -eq 0 -and $said -match 'lead on (\S+)\s*$') { return $Matches[1] }
  throw "couldn't work out which model its lead should be on"
}
function Get-ModelName([string]$id) {
  if (-not $id) { return 'the account default' }
  if ($id -match '^claude-([a-z]+)-(\d+)-(\d+)') { return "$((Get-Culture).TextInfo.ToTitleCase($Matches[1])) $($Matches[2]).$($Matches[3])" }
  return $id
}

# The lead and what it started, except runners and dashboards (with whatever those started): a lead may have
# opened the dashboard, and stopping the lead must not take it along.
function Get-Tree($top) {
  $all = @(Get-CimInstance Win32_Process)
  $tree = New-Object Collections.ArrayList
  [void]$tree.Add($top)
  for ($i = 0; $i -lt $tree.Count; $i++) {
    $parent = $tree[$i]
    foreach ($child in $all) {
      # A "child" older than its parent is left over from an earlier process with the same pid.
      if ($child.ParentProcessId -ne $parent.ProcessId -or $child.ProcessId -eq $parent.ProcessId -or $child.CreationDate -lt $parent.CreationDate) { continue }
      $command = @(Get-AtelierCommand $child)
      if ($command.Count -and $command[0] -in 'run', 'dashboard') { continue }
      [void]$tree.Add($child)
    }
  }
  return $tree
}

function Wait-Gone([int]$id, [int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while (Get-Process -Id $id -ErrorAction SilentlyContinue) {
    if ((Get-Date) -gt $until) { return $false }
    Start-Sleep -Milliseconds 250
  }
  return $true
}

# The dashboard's lead-stop: the stop flag, then end the session. The flag is taken away again before returning,
# whatever happened, so a lead can never be left both wanted and held off.
function Stop-Lead([string]$alias, $lead) {
  $dir = Join-Path $projects $alias
  $wrapper = Get-Proc $lead.Proc.ParentProcessId
  if (-not (Test-Wrapper $wrapper $alias)) { $wrapper = $null }
  # The hidden console Atelier opened for it ("cmd /k ... atelier lead x") would otherwise stay behind, empty.
  $console = $null
  if ($wrapper) {
    $above = Get-Proc $wrapper.ParentProcessId
    if ($above -and $above.Name -eq 'cmd.exe' -and $above.CommandLine -match "/k title $alias lead && atelier lead $alias\s*`"?\s*$") { $console = $above }
  }
  $tree = @(Get-Tree $lead.Proc)
  if (@($tree | Where-Object { $_.ProcessId -eq $PID }).Count) { throw 'this script is running inside that lead: run it from the Inbox or your own terminal' }

  $flag = Join-Path $dir 'lead.stop'
  [IO.File]::WriteAllText($flag, '1')
  try {
    Remove-Item -LiteralPath (Join-Path $dir 'lead.restart') -Force -ErrorAction SilentlyContinue
    foreach ($p in $tree) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    if (-not (Wait-Gone $lead.Proc.ProcessId 15)) { throw "couldn't stop it (process $($lead.Proc.ProcessId))" }
    # Its wrapper must be gone first: while it lives, a new "atelier lead" says "already running" and does nothing.
    if ($wrapper -and -not (Wait-Gone $wrapper.ProcessId 20)) {
      Stop-Process -Id $wrapper.ProcessId -Force -ErrorAction SilentlyContinue
      if (-not (Wait-Gone $wrapper.ProcessId 10)) { throw "couldn't stop it (process $($wrapper.ProcessId))" }
    }
    if ($console) { Stop-Process -Id $console.ProcessId -Force -ErrorAction SilentlyContinue }
  } finally {
    Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
  }
}

# As lib/dashboard.mjs startLead: "node bin/atelier.mjs lead <alias>", detached with no input or output. It goes
# through a short-lived node started with Start-Process, which hands on none of our own output pipes: a lead
# holding one would keep the Inbox approval waiting, and would be tied to the dashboard that ran it.
function Start-Lead([string]$alias) {
  $hop = "require('child_process').spawn(process.execPath,[process.argv[1],'lead',process.argv[2]],{detached:true,stdio:'ignore',windowsHide:true}).unref()"
  Start-Process -FilePath $node -ArgumentList "-e `"$hop`" `"$atelier`" $alias" -WorkingDirectory $root -WindowStyle Hidden | Out-Null
}

# Waits for a new session that is this lead and stays up for a few seconds.
function Wait-Lead([string]$alias, [int]$old) {
  $until = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $until) {
    $lead = Get-Lead $alias
    if ($lead -and $lead.Proc.ProcessId -ne $old) {
      Start-Sleep -Seconds 4
      $again = Get-Lead $alias
      if ($again -and $again.Proc.ProcessId -eq $lead.Proc.ProcessId) { return $again }
    }
    Start-Sleep -Milliseconds 500
  }
  return $null
}

$lock = $null
$failed = @()
try {
  $node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $node) { throw "node isn't on the PATH. Install Node, then run this again." }
  if (-not (Test-Path -LiteralPath $atelier)) { throw "$atelier doesn't exist. Run this from the Atelier folder." }

  if (-not $DryRun) {
    # One run at a time: a second tap waits, then finds the leads already moved.
    $lock = New-Object Threading.Mutex($false, ('atelier-restart-leads-' + ($atelierHome -replace '[^\w]', '-')))
    try { if (-not $lock.WaitOne(600000)) { $lock = $null; throw 'another run of this script is still going. Wait for it, then run this again.' } }
    catch [Threading.AbandonedMutexException] {}
  }

  $aliases = @(Get-ChildItem -LiteralPath $projects -Filter '*.json' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.BaseName } | Where-Object { $_ -match '^[\w-]+$' } | Sort-Object)
  if (-not $aliases.Count) { Write-Output "no projects in ${atelierHome}: nothing to do" }
  $started = 0
  foreach ($alias in $aliases) {
    $name = $alias.Substring(0, 1).ToUpper() + $alias.Substring(1)
    $dir = Join-Path $projects $alias
    try {
      if (-not (Test-Path -LiteralPath (Join-Path $dir 'lead.wanted')) -or (Test-Path -LiteralPath (Join-Path $dir 'lead.stop'))) { Write-Output "${name}: lead is off, left alone"; continue }
      $lead = Get-Lead $alias
      if (-not $lead) { Write-Output "${name}: lead isn't running just now, left alone"; continue }
      if ($lead.Hidden) { $failed += $name; Write-Output "${name}: runs under the agent account, so its model can't be checked; stop and start its lead in the dashboard"; continue }
      $target = Get-Target $alias
      $to = Get-ModelName $target
      $from = Get-ModelName $lead.Model
      if ($lead.Model -eq $target) { Write-Output "${name}: already on $to"; continue }
      if ($DryRun) { Write-Output "${name}: would restart it, moving from $from to $to"; continue }
      # After one that didn't come back, the rest keep working on their old model rather than risk going down too.
      if ($failed.Count) { Write-Output "${name}: left on $from because an earlier lead failed; run this again"; continue }
      # An approved command is stopped after 15 minutes, and a restart can take two.
      if ($clock.Elapsed.TotalMinutes -gt 11) { $failed += $name; Write-Output "${name}: left on $from, out of time; run this again"; continue }

      if ($started) { Start-Sleep -Seconds 5 }
      Stop-Lead $alias $lead
      Start-Lead $alias
      $started++
      $new = Wait-Lead $alias $lead.Proc.ProcessId
      if (-not $new) { $failed += $name; Write-Output "${name}: did NOT come back. It is still marked as wanted, so Atelier will try again; check it in the dashboard" }
      elseif ($new.Model -ne $target) { $failed += $name; Write-Output "${name}: came back on $(Get-ModelName $new.Model), not $to" }
      else { Write-Output "${name}: now on $to" }
    } catch {
      $failed += $name
      Write-Output "${name}: FAILED, $($_.Exception.Message)"
    }
  }
  if ($DryRun) { Write-Output 'dry run: nothing was changed' }
} catch {
  Write-Output "FAILED: $($_.Exception.Message)"
  exit 1
} finally {
  if ($lock) { $lock.ReleaseMutex() }
}
if ($failed.Count) { Write-Output "Not moved: $($failed -join ', ')"; exit 1 }
exit 0
