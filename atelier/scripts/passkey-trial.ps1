# Starts the throwaway passkey trial (passkey-trial.mjs) for the owner's phone, and takes it down again with -Stop.
# Why: R-23 stage 1 says to check Face ID passkeys on the owner's own iPhone, at the PC's tailscale https name, in
# Safari and in a home-screen app, before the real sign-in is built (atelier/research/owner-action-protection.md).
#
# It runs the trial server in the background on 127.0.0.1:<Port> (default 4790) and adds one `tailscale serve`
# route, https port <Port> -> that server, only if it isn't there yet. It never touches the dashboard's routes or
# any other app's: https ports 443, 4443, 4444 and 8443 are refused outright, and a port something else already
# serves is left alone. Safe to run twice: a trial that's already running and routed is reused.
#   -Stop    removes only this trial's route (https <Port> -> 127.0.0.1:<Port>) and ends only this trial's server.
#   -DryRun  only reads and says what it would do (with or without -Stop).
# The server keeps passkeys in memory only; its output goes to %TEMP%\atelier-passkey-trial-<Port>.log.
param([switch]$Stop, [switch]$DryRun, [int]$Port = 4790)
# Continue, not Stop: under Windows PowerShell 5.1 'Stop' turns any stderr line from tailscale into a raw red error.
$ErrorActionPreference = 'Continue'

$never = 443, 4443, 4444, 8443, 4747, 4748
if ($never -contains $Port) { Write-Output "Port $Port belongs to the dashboard or another app's secure address, so the trial won't use it. Pick a spare one, e.g. -Port 4790."; exit 1 }
if ($Port -lt 1024 -or $Port -gt 65535) { Write-Output "Port $Port isn't usable for the trial. Pick one between 1024 and 65535, e.g. -Port 4790."; exit 1 }

$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path $ts)) { Write-Output 'Tailscale is not installed on this PC. Install it from https://tailscale.com/download, sign in, then run this again.'; exit 1 }
$status = & $ts status --json 2>$null | Out-String | ConvertFrom-Json
if (-not $status -or $status.BackendState -ne 'Running') { Write-Output 'Tailscale is installed but not connected. Open Tailscale, sign in, then run this again.'; exit 1 }
$name = ([string]$status.Self.DNSName).TrimEnd('.')
if (-not $name) { Write-Output 'This PC has no Tailscale name yet. Turn on MagicDNS in the Tailscale admin console (DNS page), then run this again.'; exit 1 }

$local = "http://127.0.0.1:$Port"
$url = "https://${name}:$Port"
$script = Join-Path $PSScriptRoot 'passkey-trial.mjs'
$log = Join-Path $env:TEMP "atelier-passkey-trial-$Port.log"
$pidFile = Join-Path $env:TEMP "atelier-passkey-trial-$Port.pid"

# What `tailscale serve` has on our https port: $null (nothing), 'ours' (forwards to the trial), or what else is there.
# An unreadable status is never taken for "nothing served": that could overwrite another app's route.
function Get-Route {
  $raw = & $ts serve status --json 2>$null | Out-String
  if ($LASTEXITCODE -ne 0) { return 'unreadable' }
  if (-not $raw.Trim()) { return $null }
  try { $cfg = $raw | ConvertFrom-Json } catch { return 'unreadable' }
  $sessions = @($cfg.Foreground.PSObject.Properties | ForEach-Object { $_.Value })
  foreach ($c in @($cfg) + $sessions) {
    foreach ($w in $c.Web.PSObject.Properties) {
      if ([int]($w.Name -split ':')[-1] -ne $Port) { continue }
      $root = [string]$w.Value.Handlers.'/'.Proxy
      if ([object]::ReferenceEquals($c, $cfg) -and $root -match "^http://(127\.0\.0\.1|localhost):$Port/?$") { return 'ours' }
      return $(if ($root) { "a forward to $root" } else { 'something that is not a plain forward' })
    }
    if ($c.TCP.PSObject.Properties.Name -contains "$Port") { return 'a raw TCP forward' }
  }
  return $null
}

# Is the trial (and not some other program) answering on the local port?
function Get-Trial {
  try { $h = Invoke-RestMethod -Uri "$local/health" -TimeoutSec 2 -UseBasicParsing } catch { return $null }
  if ($h.trial -eq 'passkey') { return $h } else { return $null }
}

# This trial's server processes: node running passkey-trial.mjs with our --port.
function Get-TrialProcesses {
  @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'passkey-trial\.mjs' -and $_.CommandLine -match "--port\s+$Port(\s|$)" })
}

$route = Get-Route
if ($route -eq 'unreadable') { Write-Output "Couldn't read what tailscale serve already forwards, so nothing was changed. Check that ``tailscale serve status`` works, then run this again."; exit 1 }

if ($Stop) {
  if ($route -eq 'ours') {
    if ($DryRun) { Write-Output "would run: tailscale serve --https=$Port off" }
    else {
      $msg = & $ts serve "--https=$Port" off 2>&1 | Out-String
      if ($LASTEXITCODE -ne 0) { Write-Output "Tailscale didn't remove the trial's route on https port ${Port}. It said: $($msg.Trim())"; exit 1 }
      Write-Output "removed: https port $Port -> the trial"
    }
  } elseif ($route) { Write-Output "https port $Port has $route, not the trial; leaving it alone" }
  else { Write-Output "no route on https port $Port; nothing to remove" }
  $procs = @(Get-TrialProcesses) # @() again: PowerShell unwraps a one-item array on return
  if (-not $procs.Count) { Write-Output 'the trial server is not running' }
  foreach ($p in $procs) {
    if ($DryRun) { Write-Output "would end: the trial server (process $($p.ProcessId))"; continue }
    try { Stop-Process -Id $p.ProcessId -Confirm:$false -ErrorAction Stop; Write-Output "ended: the trial server (process $($p.ProcessId))" }
    catch { Write-Output "Couldn't end the trial server (process $($p.ProcessId)): $($_.Exception.Message)" }
  }
  if (-not $DryRun) { Remove-Item $pidFile -ErrorAction SilentlyContinue; Write-Output 'stopped: the trial is down and its passkeys are forgotten' }
  else { Write-Output 'dry run: nothing was changed' }
  exit 0
}

if ($route -and $route -ne 'ours') { Write-Output "https port $Port already has $route. Leaving it alone; pick another port with -Port."; exit 1 }

# The server first, so the route never points at nothing.
$trial = Get-Trial
if ($trial -and $trial.rpId -ne $name) { Write-Output "A trial is already running on port $Port but for $($trial.rpId), not $name. Run this with -Stop first."; exit 1 }
if ($trial) { Write-Output "already running: the trial server on $local" }
else {
  $busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($busy) { Write-Output "Something else is listening on port $Port on this PC (process $($busy[0].OwningProcess)). Pick another port with -Port."; exit 1 }
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { Write-Output 'Node.js is not on this PC''s PATH. Install Node 20 or newer, then run this again.'; exit 1 }
  if ($DryRun) { Write-Output "would start: node passkey-trial.mjs --host $name --port $Port, in the background (log: $log)" }
  else {
    $p = Start-Process -FilePath $node -ArgumentList @("`"$script`"", '--host', $name, '--port', "$Port") -WindowStyle Hidden `
      -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru
    Set-Content -Path $pidFile -Value $p.Id -Encoding ascii
    for ($i = 0; $i -lt 40 -and -not ($trial = Get-Trial); $i++) { Start-Sleep -Milliseconds 250 }
    if (-not $trial) {
      $why = (Get-Content "$log.err" -ErrorAction SilentlyContinue | Out-String).Trim()
      Write-Output "The trial server didn't start.$(if ($why) { " It said: $why" } else { " See $log." })"; exit 1
    }
    Write-Output "started: the trial server on $local (process $($p.Id))"
  }
}

if ($route -eq 'ours') { Write-Output "already set up: https port $Port -> the trial ($local)" }
elseif ($DryRun) { Write-Output "would run: tailscale serve --bg --yes --https=$Port $local" }
else {
  $msg = & $ts serve --bg --yes "--https=$Port" $local 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) {
    if ($msg -match 'HTTPS|cert') { Write-Output 'Tailscale needs HTTPS certificates turned on for your tailnet: in the admin console, DNS page, enable HTTPS Certificates, then run this again.' }
    else { Write-Output "Tailscale didn't set up https port ${Port}. It said: $($msg.Trim())" }
    Write-Output 'The trial server is still running; run this with -Stop to end it.'
    exit 1
  }
  Write-Output "set up: https port $Port -> the trial ($local)"
}

if ($DryRun) { Write-Output "dry run: nothing was changed. The trial would be at $url"; exit 0 }
Write-Output "started: $url"
Write-Output 'Open it on your phone (Tailscale on): tap Register, then Sign in, in Safari, then again from a home-screen icon.'
