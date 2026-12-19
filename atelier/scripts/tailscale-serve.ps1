# Puts the Atelier dashboard on HTTPS for your phone, through `tailscale serve` (audit 2026-12-20, finding 7).
# Why: over plain http on the Tailscale IP, iOS can't keep a Secure cookie, use Web Push or (next round) passkeys.
# `tailscale serve` gives this PC a real certificate at https://<pc>.<tailnet>.ts.net and forwards to the dashboard,
# which still listens only on this PC. Two ports, so agent-made pages keep their own origin, as on http:
#   https 443 -> the dashboard (127.0.0.1:4747)     https 444 -> its view port (127.0.0.1:4748)
# or 8443/8444 (then 10443/10444) when another app of yours already has 443: nothing else is ever taken over.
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

# What `tailscale serve` already forwards, as "https-port -> target".
function Get-Served {
  $raw = & $ts serve status --json 2>$null | Out-String
  $out = @{}
  if (-not $raw.Trim()) { return $out }
  $cfg = $raw | ConvertFrom-Json
  if (-not $cfg.Web) { return $out }
  foreach ($hp in $cfg.Web.PSObject.Properties) {
    $p = ($hp.Name -split ':')[-1]
    foreach ($h in $hp.Value.Handlers.PSObject.Properties) { if ($h.Value.Proxy) { $out[$p] = [string]$h.Value.Proxy } }
  }
  return $out
}

$dash = "http://127.0.0.1:$Port"; $view = "http://127.0.0.1:$($Port + 1)"
$served = Get-Served
$ours = { param($p, $target) $served[$p] -eq $target -or $served[$p] -eq "$target/" }
# Never take over a port that already forwards somewhere else (another app of yours may live there): use the first
# pair that is free or already Atelier's. The view port must be the dashboard's + 1, which is what the page expects.
$pair = $null
foreach ($p in 443, 8443, 10443) {
  $q = $p + 1
  $okA = (-not $served["$p"]) -or (& $ours "$p" $dash)
  $okB = (-not $served["$q"]) -or (& $ours "$q" $view)
  if ($okA -and $okB) { $pair = $p; break }
  foreach ($x in "$p", "$q") { if ($served[$x] -and -not ((& $ours $x $dash) -or (& $ours $x $view))) { Write-Output "https port $x is in use by something else ($($served[$x])); leaving it alone" } }
}
if (-not $pair) { Write-Output 'Ports 443, 8443 and 10443 (and the one after each) are all in use by other things. Free one pair with `tailscale serve --https=<port> off`, then run this again.'; exit 1 }
$want = [ordered]@{ "$pair" = $dash; "$($pair + 1)" = $view }
$failed = $false
foreach ($https in $want.Keys) {
  $target = $want[$https]
  $what = if ($target -eq $dash) { 'the dashboard' } else { 'its view port (agent-made pages)' }
  if (& $ours $https $target) { Write-Output "already set up: https port $https -> $what ($target)"; continue }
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
if ($DryRun) { Write-Output "dry run: nothing was changed. Your phone's address would be $url" }
else { Write-Output "Open this on your phone (Tailscale on): $url" }
