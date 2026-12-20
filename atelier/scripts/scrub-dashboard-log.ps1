# Removes old "access token:" lines from ~/.atelier/dashboard.log (audit F-30, 21 Dec 2026).
# Why: an October dashboard printed its sign-in key at start-up and the log kept it. Current code no longer prints
# it. This drops only those lines, never shows them, and keeps everything else. Safe to run twice.
$ErrorActionPreference = 'Stop'
$AtelierHome = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$log = Join-Path $AtelierHome 'dashboard.log'
if (-not (Test-Path -LiteralPath $log)) { 'RESULT: there is no dashboard log, so nothing to remove.'; exit 0 }
$lines = [IO.File]::ReadAllLines($log)
$keep = @($lines | Where-Object { $_ -notmatch 'access token:' })
$gone = $lines.Count - $keep.Count
if (-not $gone) { 'RESULT: the dashboard log holds no sign-in key. Nothing changed.'; exit 0 }
$tmp = "$log.tmp"
[IO.File]::WriteAllLines($tmp, [string[]]$keep, (New-Object Text.UTF8Encoding($false)))
Move-Item -LiteralPath $tmp -Destination $log -Force
"RESULT: removed $gone line(s) holding the sign-in key from the dashboard log. Everything else in it is kept."
