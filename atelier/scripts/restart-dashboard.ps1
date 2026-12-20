# Restarts the Atelier dashboard so an update to it goes live: the page is read from disk on every request, but the
# server only picks up new code when its process starts again (n7p3, 20 Dec: a day-old server couldn't list devices).
# For the owner, from an Inbox approval or a terminal:
#   powershell -NoProfile -ExecutionPolicy Bypass -File atelier/scripts/restart-dashboard.ps1 [-DryRun] [-Port 4747]
#
# It touches only node processes whose script is atelier.mjs, whose command is "dashboard", on this port. Runners,
# leads, watches, MCP servers and dashboards on other ports are never stopped.
#
# An Inbox approval runs this *inside* the dashboard being restarted, and Windows ends that dashboard's direct
# children with it. So there it starts a separate copy of itself to do the work a few seconds later (-After), says
# so, and finishes while the old dashboard is still there to record the result.
param(
  [int]$Port = 4747,
  [switch]$DryRun,
  [int]$After = 0   # set by the hand-off above: wait this long first, and write what happens to the log
)
$ErrorActionPreference = 'Stop'
$atelierHome = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$log = Join-Path $atelierHome 'restart-dashboard.log'

function Write-Line([string]$text) {
  Write-Output $text
  if ($After -gt 0) { try { Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) $text" -Encoding utf8 } catch {} }
}
function Stop-WithError([string]$text) { Write-Line "FAILED: $text"; exit 1 }

# Windows doesn't offer another process's working folder or environment through WMI; both live in its own memory.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class AtelierProc {
  [StructLayout(LayoutKind.Sequential)] struct Info { public IntPtr a; public IntPtr Peb; public IntPtr b, c, d, e; }
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, ref Info i, int len, out int got);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h, IntPtr at, byte[] buf, IntPtr size, out IntPtr got);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string line, out int count);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);

  public static string[] Argv(string line) {
    int n; IntPtr p = CommandLineToArgvW(line, out n);
    if (p == IntPtr.Zero) return new string[0];
    var r = new string[n];
    for (int i = 0; i < n; i++) r[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, i * IntPtr.Size));
    LocalFree(p);
    return r;
  }
  static byte[] Read(IntPtr h, long at, int size) {
    var b = new byte[size]; IntPtr got;
    if (!ReadProcessMemory(h, (IntPtr)at, b, (IntPtr)size, out got)) throw new Exception("couldn't read the process");
    return b;
  }
  static long Ptr(IntPtr h, long at) { return BitConverter.ToInt64(Read(h, at, 8), 0); }
  // [0] is the working folder, the rest its ATELIER_* settings as NAME=value. 64-bit processes only.
  public static string[] Look(int pid) {
    if (IntPtr.Size != 8) throw new Exception("needs 64-bit PowerShell");
    IntPtr h = OpenProcess(0x0410, false, pid);
    if (h == IntPtr.Zero) throw new Exception("couldn't open the process");
    try {
      var i = new Info(); int got;
      if (NtQueryInformationProcess(h, 0, ref i, Marshal.SizeOf(i), out got) != 0) throw new Exception("couldn't query the process");
      long pp = Ptr(h, i.Peb.ToInt64() + 0x20);
      int len = BitConverter.ToUInt16(Read(h, pp + 0x38, 2), 0);
      var found = new List<string>();
      found.Add(System.Text.Encoding.Unicode.GetString(Read(h, Ptr(h, pp + 0x40), len)));
      long env = Ptr(h, pp + 0x80), size = Ptr(h, pp + 0x3F0);
      if (env != 0 && size > 0 && size < 1000000)
        foreach (var v in System.Text.Encoding.Unicode.GetString(Read(h, env, (int)size)).Split('\0'))
          if (v.StartsWith("ATELIER_", StringComparison.OrdinalIgnoreCase)) found.Add(v);
      return found.ToArray();
    } finally { CloseHandle(h); }
  }
}
'@

# Every running "node ... atelier.mjs dashboard", whatever its port, with what it takes to start it again.
function Get-Dashboards {
  foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name='node.exe'")) {
    if (-not $p.CommandLine) { continue }
    $argv = [AtelierProc]::Argv($p.CommandLine)
    $at = 1
    while ($at -lt $argv.Count -and $argv[$at].StartsWith('-')) { $at++ }   # node's own options
    if ($at + 1 -ge $argv.Count) { continue }
    if ((Split-Path -Leaf $argv[$at]) -ne 'atelier.mjs' -or $argv[$at + 1] -ne 'dashboard') { continue }
    $on = 4747
    for ($i = $at + 2; $i -lt $argv.Count; $i++) {
      $value = $null
      if ($argv[$i] -eq '--port' -and $i + 1 -lt $argv.Count) { $value = $argv[$i + 1] }
      elseif ($argv[$i] -like '--port=*') { $value = $argv[$i].Substring(7) }
      if ($value -match '^\d+$' -and [int]$value -gt 0) { $on = [int]$value }
    }
    # The arguments exactly as they were typed: everything after the program's own name.
    $rest = [regex]::Match($p.CommandLine, '^\s*(?:"[^"]*"|\S+)\s*(.*)$', 'Singleline').Groups[1].Value.TrimEnd()
    $folder = $null; $settings = @{}; $why = $null; $read = $false
    try {
      $seen = [AtelierProc]::Look($p.ProcessId)
      $folder = $seen[0]; $read = $true
      foreach ($v in ($seen | Select-Object -Skip 1)) { $name, $val = $v -split '=', 2; $settings[$name] = $val }
    } catch {
      # A full path to the script runs the same from anywhere; a relative one can't be started again without its folder.
      if ([IO.Path]::IsPathRooted($argv[$at])) { $folder = Split-Path -Parent $argv[$at] } else { $why = $_.Exception.Message }
    }
    $exe = if ($p.ExecutablePath) { $p.ExecutablePath } else { $argv[0] }
    [pscustomobject]@{ Id = [int]$p.ProcessId; Port = $on; Exe = $exe; Arguments = $rest; Folder = $folder; Settings = $settings; Read = $read; Why = $why; Started = $p.CreationDate }
  }
}

function Get-Listeners([int]$number) {
  @(Get-NetTCPConnection -State Listen -LocalPort $number -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalAddress -in '127.0.0.1', '0.0.0.0', '::', '::1' } | ForEach-Object { [int]$_.OwningProcess } | Select-Object -Unique)
}

# Any reply counts, a "sign in first" one too: the server is up.
function Test-Answers([int]$number) {
  try {
    $req = [Net.HttpWebRequest]::Create("http://127.0.0.1:$number/")
    $req.Proxy = $null; $req.Timeout = 3000; $req.AllowAutoRedirect = $false
    $req.GetResponse().Close()
    return $true
  } catch {
    $e = $_.Exception
    while ($e -and -not ($e -is [Net.WebException])) { $e = $e.InnerException }
    if ($e -and $e.Response) { $e.Response.Close(); return $true }
    return $false
  }
}

# Whether one of these processes is what started us, directly or further up.
function Test-StartedBy([int[]]$ids) {
  $next = $PID
  for ($i = 0; $i -lt 12 -and $next; $i++) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$next"
    if (-not $p) { return $false }
    if ($ids -contains [int]$p.ParentProcessId) { return $true }
    $next = [int]$p.ParentProcessId
  }
  return $false
}

try {
  if ($After -gt 0) { Start-Sleep -Seconds $After }

  $all = @(Get-Dashboards)
  $mine = @($all | Where-Object { $_.Port -eq $Port })
  foreach ($d in @($all | Where-Object { $_.Port -ne $Port })) { Write-Line "leaving alone: process $($d.Id), a dashboard on port $($d.Port)" }

  # Something else on the port would make the new dashboard give up at once: say so before stopping anything.
  foreach ($n in $Port, ($Port + 1)) {
    $other = @(Get-Listeners $n | Where-Object { @($mine.Id) -notcontains $_ })
    if ($other.Count) { Stop-WithError "port $n is used by process $($other[0]), which isn't the dashboard on $Port. Nothing was stopped; close that program, then run this again." }
  }

  if ($mine.Count) {
    # If there's more than one, the one actually serving the port is the command to start again.
    $serving = @(Get-Listeners $Port)
    $keep = @($mine | Where-Object { $serving -contains $_.Id }) + @($mine | Sort-Object Started -Descending) | Select-Object -First 1
    if ($keep.Why) { Stop-WithError "couldn't read the folder process $($keep.Id) runs in ($($keep.Why)), so it couldn't be started the same way. Nothing was stopped." }
  } else {
    $node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $node) { Stop-WithError "node isn't on the PATH, so no dashboard can be started. Install Node, then run this again." }
    $root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
    $script = Join-Path $root 'bin\atelier.mjs'
    if (-not (Test-Path -LiteralPath $script)) { Stop-WithError "$script doesn't exist. Run this from the Atelier folder." }
    $keep = [pscustomobject]@{ Id = 0; Exe = $node; Arguments = "`"$script`" dashboard --port $Port"; Folder = $root; Settings = @{}; Read = $false }
  }

  $describe = "`"$($keep.Exe)`" $($keep.Arguments)"
  if ($DryRun) {
    if (-not $mine.Count) { Write-Line "no dashboard is running on port ${Port}: nothing to stop" }
    foreach ($d in $mine) { Write-Line "would stop: process $($d.Id) (started $($d.Started.ToString('d MMM HH:mm'))): `"$($d.Exe)`" $($d.Arguments)" }
    Write-Line "would start, hidden: $describe"
    Write-Line "  in folder: $($keep.Folder)"
    if ($keep.Settings.Count) { Write-Line "  keeping its settings: $(($keep.Settings.Keys | Sort-Object) -join ', ')" }
    Write-Line 'dry run: nothing was changed'
    exit 0
  }

  if ($After -eq 0 -and $mine.Count -and (Test-StartedBy @($mine.Id))) {
    $again = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Port $Port -After 5"
    Start-Process -FilePath 'powershell.exe' -ArgumentList $again -WindowStyle Hidden -WorkingDirectory $env:USERPROFILE | Out-Null
    Write-Line "restarting: the dashboard on $Port goes down in about 5 seconds and comes back by itself; reload the page in half a minute."
    Write-Line "If it doesn't come back, the reason is in $log"
    exit 0
  }

  # One restart at a time: a second tap waits for the first, then restarts what it started.
  $lock = New-Object Threading.Mutex($false, "atelier-restart-dashboard-$Port")
  try { if (-not $lock.WaitOne(60000)) { Stop-WithError 'another restart has been running for a minute. Wait for it, then run this again.' } }
  catch [Threading.AbandonedMutexException] {}
  try {
    # Read again under the lock: the process we saw may have been replaced while we waited.
    foreach ($d in @(Get-Dashboards | Where-Object { $_.Port -eq $Port })) {
      Write-Line "stopping process $($d.Id): `"$($d.Exe)`" $($d.Arguments)"
      try { Stop-Process -Id $d.Id -Force; Wait-Process -Id $d.Id -Timeout 10 -ErrorAction SilentlyContinue }
      catch { if (Get-Process -Id $d.Id -ErrorAction SilentlyContinue) { Stop-WithError "couldn't stop process $($d.Id): $($_.Exception.Message)" } }
    }
    for ($i = 0; $i -lt 20 -and ((Get-Listeners $Port).Count -or (Get-Listeners ($Port + 1)).Count); $i++) { Start-Sleep -Milliseconds 250 }

    Write-Line "starting, hidden: $describe (in $($keep.Folder))"
    # The new one inherits our environment, so give it the old one's Atelier settings and none of the caller's (a test
    # home stays a test home; a setting in the shell this was run from doesn't move into the real dashboard).
    if ($keep.Read) { Get-ChildItem Env: | Where-Object { $_.Name -like 'ATELIER_*' } | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" } }
    foreach ($name in $keep.Settings.Keys) { Set-Item -LiteralPath "Env:$name" -Value $keep.Settings[$name] }
    # Start-Process with a hidden window: its own console, none of our output pipes, so it outlives this script.
    $new = Start-Process -FilePath $keep.Exe -ArgumentList $keep.Arguments -WorkingDirectory $keep.Folder -WindowStyle Hidden -PassThru

    $up = $false; $view = $false; $id = $null
    $until = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $until) {
      $id = Get-Listeners $Port | Select-Object -First 1
      if ($id -and (Test-Answers $Port)) {
        $up = $true
        $view = (Get-Listeners ($Port + 1)) -contains $id
        if ($view) { break }
      }
      if ($new.HasExited -and -not $id) { break }
      Start-Sleep -Milliseconds 500
    }
    $errors = if ($keep.Settings['ATELIER_HOME']) { Join-Path $keep.Settings['ATELIER_HOME'] 'dashboard-errors.log' } else { Join-Path $atelierHome 'dashboard-errors.log' }
    if (-not $up) {
      $how = if ($new.HasExited) { 'it stopped straight away' } else { "process $($new.Id) is running but didn't answer within 30 seconds" }
      Stop-WithError "the dashboard is not back on ${Port}: $how. See $errors, then run this again."
    }
    if (-not $view) { Stop-WithError "the dashboard answers on $Port (process $id) but its second port $($Port + 1), used for design previews, didn't come back. Run this again." }
    Write-Line "restarted: the dashboard is back on $Port (process $id)"
    exit 0
  } finally { $lock.ReleaseMutex() }
} catch {
  Stop-WithError "$($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))"
}
