# Puts the Atelier dashboard on HTTPS for your phone, through `tailscale serve` (audit 2026-12-20, finding 7).
# Why: over plain http on the Tailscale IP, iOS can't keep a Secure cookie, use Web Push or (next round) passkeys.
# `tailscale serve` gives this PC a real certificate at https://<pc>.<tailnet>.ts.net and forwards to the dashboard,
# which still listens only on this PC. Two ports, so agent-made pages keep their own origin, as on http:
#   https 443 -> the dashboard (127.0.0.1:4747)     https 444 -> its view port (127.0.0.1:4748)
# A route that already forwards to the dashboard is reused whatever its port (the script once looked only at
# 443/8443/10443, so on a PC already serving it on 4443 it would have added a second address). With none, it uses
# 443/444, or 8443/8444, or 10443/10444: a port another app of yours has is never taken over.
# Safe to run twice: what's already set up is left as it is. It never prompts. -DryRun only reads and says what
# it would do. -Port picks another dashboard port (the view port is always the next one).
param([switch]$DryRun, [int]$Port = 4747)
# Continue, not Stop: under Windows PowerShell 5.1 'Stop' turns any stderr line from tailscale into a raw red
# error, so the plain messages below would never show. Failures are read from $LASTEXITCODE instead.
$ErrorActionPreference = 'Continue'

$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path $ts)) { Write-Output 'Tailscale is not installed on this PC. Install it from https://tailscale.com/download, sign in, then run this again.'; exit 1 }

$status = & $ts status --json 2>$null | Out-String | ConvertFrom-Json
if (-not $status -or $status.BackendState -ne 'Running') { Write-Output 'Tailscale is installed but not connected. Open Tailscale, sign in, then run this again.'; exit 1 }
$name = ([string]$status.Self.DNSName).TrimEnd('.')
if (-not $name) { Write-Output 'This PC has no Tailscale name yet. Turn on MagicDNS in the Tailscale admin console (DNS page), then run this again.'; exit 1 }

# Every port `tailscale serve` has something on: port number -> where its "/" forwards, or '' for anything else
# (files, text, a raw TCP forward, a `tailscale serve` running in a terminal). All of those are taken.
# Reading it must work: taking an unreadable status for "nothing served" could overwrite another app's route.
function Get-Served {
  $raw = & $ts serve status --json 2>$null | Out-String
  $cfg = $null
  if ($LASTEXITCODE -eq 0) {
    if (-not $raw.Trim()) { return @{} }
    try { $cfg = $raw | ConvertFrom-Json } catch {}
  }
  if (-not $cfg) { Write-Output 'unreadable'; return }
  $out = @{}
  $sessions = @($cfg.Foreground.PSObject.Properties | ForEach-Object { $_.Value })
  foreach ($c in @($cfg) + $sessions) {
    foreach ($t in $c.TCP.PSObject.Properties) { if (-not $out.ContainsKey([int]$t.Name)) { $out[[int]$t.Name] = '' } }
    foreach ($w in $c.Web.PSObject.Properties) {
      $p = [int]($w.Name -split ':')[-1]
      if (-not $out.ContainsKey($p)) { $out[$p] = '' }
      # Only a lasting route can be reused: a terminal's goes away when the terminal closes.
      $root = $w.Value.Handlers.'/'.Proxy
      if ($root -and [object]::ReferenceEquals($c, $cfg)) { $out[$p] = [string]$root }
    }
  }
  return $out
}

$dash = "http://127.0.0.1:$Port"; $view = "http://127.0.0.1:$($Port + 1)"
$served = Get-Served
if ($served -isnot [hashtable]) { Write-Output "Couldn't read what tailscale serve already forwards, so nothing was changed. Check that ``tailscale serve status`` works, then run this again."; exit 1 }
function Test-Taken($p) { $served.ContainsKey($p) }
function Test-Forwards($p, $n) { [string]$served[$p] -match "^http://(127\.0\.0\.1|localhost):$n/?$" }
function Get-Use($p) { if ($served[$p]) { $served[$p] } else { 'not a plain forward' } }

# The view port must be the dashboard's https port + 1, which is what the page expects. In order of preference:
# a pair that's already there; a dashboard route whose next port is free; a view route whose previous port is free.
$ports = @($served.Keys | Sort-Object)
$dashAt = @($ports | Where-Object { Test-Forwards $_ $Port })
$pair = @($dashAt | Where-Object { Test-Forwards ($_ + 1) ($Port + 1) }) + @($dashAt | Where-Object { -not (Test-Taken ($_ + 1)) }) +
  @($ports | Where-Object { (Test-Forwards $_ ($Port + 1)) -and -not (Test-Taken ($_ - 1)) } | ForEach-Object { $_ - 1 }) | Select-Object -First 1
if (-not $pair) {
  foreach ($p in $dashAt) { Write-Output "https port $p already forwards to the dashboard, but $($p + 1), which its view port needs, is in use ($(Get-Use ($p + 1))); leaving both alone" }
  # Nothing to reuse: the first free pair.
  foreach ($p in 443, 8443, 10443) {
    if (-not (Test-Taken $p) -and -not (Test-Taken ($p + 1))) { $pair = $p; break }
    foreach ($x in $p, ($p + 1)) { if ((Test-Taken $x) -and $dashAt -notcontains ($x - 1)) { Write-Output "https port $x is in use ($(Get-Use $x)); leaving it alone" } }
  }
}
if (-not $pair) { Write-Output 'Ports 443, 8443 and 10443 (and the one after each) are all taken. Free one pair with `tailscale serve --https=<port> off`, then run this again.'; exit 1 }
$want = [ordered]@{ "$pair" = $dash; "$($pair + 1)" = $view }
$failed = $false
$missing = 0
foreach ($https in $want.Keys) {
  $target = $want[$https]
  $what = if ($target -eq $dash) { 'the dashboard' } else { 'its view port (agent-made pages)' }
  if (Test-Forwards ([int]$https) ([uri]$target).Port) { Write-Output "already set up: https port $https -> $what ($target)"; continue }
  $missing++
  if ($DryRun) { Write-Output "would run: tailscale serve --bg --yes --https=$https $target"; continue }
  $msg = & $ts serve --bg --yes "--https=$https" $target 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) {
    $failed = $true
    if ($msg -match 'HTTPS|cert') { Write-Output 'Tailscale needs HTTPS certificates turned on for your tailnet: in the admin console, DNS page, enable HTTPS Certificates, then run this again.' }
    else { Write-Output "Tailscale didn't set up https port $https. It said: $($msg.Trim())" }
  } else { Write-Output "set up: https port $https -> $what ($target)" }
}
if ($failed) { exit 1 }
$url = if ($pair -eq 443) { "https://$name" } else { "https://${name}:$pair" }
if (-not $missing) { Write-Output "Nothing to change. Open this on your phone (Tailscale on): $url" }
elseif ($DryRun) { Write-Output "dry run: nothing was changed. Your phone's address would be $url" }
else { Write-Output "Open this on your phone (Tailscale on): $url" }
