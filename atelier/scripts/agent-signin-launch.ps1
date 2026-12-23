# Signs the agents' Windows account (atelier-agent) in to Claude, once, from one Inbox approval.
# Why: setup made the account, but only the owner can sign it in to Claude and answer "do you trust this folder?".
# Agents run with their own CLAUDE_CONFIG_DIR and HOME under <agentRoot>\home (lib/bridge.mjs agentEnv), not the
# account's Windows profile, so the sign-in only counts if the window runs with exactly that environment. This
# script gets the lead's folder ready, opens a console window as the account (check 9 of agent-account-trial.ps1),
# waits, and says plainly whether the sign-in was saved. Your sign-in file is never read, only looked for.
# It also publishes your claude.exe for the agents the way the scheduler does (lib/agentcli.mjs publishClaude: a copy
# in tools\claude\, with tools\bin\claude.cmd pointing at it) and starts that copy. It used to put claude.exe itself in
# tools\bin, where Windows finds it before claude.cmd, so agents would have stayed on that copy and missed every update.
# It lets the account's git trust <agentRoot>\base\, which only you can write: without that, git refuses to clone from
# a folder another account owns.
# Safe to run twice: once signed in and trusted it opens nothing, and a second window is refused.
#   -DryRun   checks the saved password file, the account, the folder and claude. Changes nothing.
#   -Report   says whether the sign-in is saved now (if the wait ran out before you finished).
#   -NoRun, -Atelier, -ClaudeSource and -WaitSeconds are for the tests.
param([switch]$DryRun, [switch]$Report, [switch]$NoRun, [string]$Atelier, [string]$ClaudeSource,
  [string]$Project = 'atelier-ui', [int]$WaitSeconds = 840)   # the Inbox stops an approved command at 15 minutes
$ErrorActionPreference = 'Stop'

if (-not $Atelier) { $Atelier = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$AtelierHome = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$CredFile = Join-Path $AtelierHome 'agent-account.xml'
$Powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function Say([string]$text) { Write-Host $text }
function Lit([string]$a) { "'" + $a.Replace("'", "''") + "'" }   # a PowerShell single-quoted literal

# Atelier's own code says where everything is and what environment agents get, so this can't drift from it.
# The script goes in on stdin: Windows PowerShell 5.1 mangles quotes in arguments to node.
function Invoke-Node([string]$Code) {
  $env:SIGNIN_ATELIER = $Atelier; $env:SIGNIN_PROJECT = $Project; $env:SIGNIN_CLAUDE = $ClaudeSource
  $head = @'
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const lib = f => import(pathToFileURL(path.join(process.env.SIGNIN_ATELIER, 'lib', f)).href);
const home = await lib('home.mjs'), bridge = await lib('bridge.mjs'), agentgit = await lib('agentgit.mjs'), gitx = await lib('git.mjs'), agentcli = await lib('agentcli.mjs');
const alias = process.env.SIGNIN_PROJECT;
const file = path.join(home.HOME, 'projects', alias + '.json');
const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
const repo = meta.repo || home.resolveRepo(alias), base = meta.base || 'main';
const root = bridge.agentSetup().root;
const L = agentgit.layout(alias, root);
const out = o => console.log(JSON.stringify(o));
const source = process.env.SIGNIN_CLAUDE || agentcli.ownerClaude({ root });
// The exe claude.cmd starts, '' when nothing is published.
const published = () => {
  try { const exe = bridge.unshim(bridge.claudeShimFile(root), root); return fs.existsSync(exe) ? exe : ''; } catch { return ''; }
};

'@
  $was = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $lines = @(($head + $Code) | & node --input-type=module - 2>&1 | ForEach-Object { "$_" }) }
  finally { $ErrorActionPreference = $was }
  if ($LASTEXITCODE -ne 0) {
    $why = @($lines | Where-Object { $_ -match 'Error' }) | Select-Object -First 1
    throw "node could not run Atelier's code from $Atelier`: $(if ($why) { $why } else { $lines -join ' ' })"
  }
  return ($lines[-1] | ConvertFrom-Json)
}

# Read only.
function Get-Plan {
  Invoke-Node @'
const env = bridge.agentEnv({}, { root, account: 'atelier-agent' });
// Started from Git Bash, Atelier finds git in mingw64\bin, and the agents' Path gets that folder alone: there, git
// can't start the helper a clone needs and crashes. Git's cmd folder sets its own Path, so use that one.
env.Path = env.Path.split(path.delimiter).map(d => {
  const cmd = path.resolve(d, '..', '..', 'cmd');
  return /[\\/]mingw(32|64)[\\/]bin[\\/]?$/i.test(d) && fs.existsSync(path.join(cmd, 'git.exe')) ? cmd : d;
}).join(path.delimiter);
out({
  root, repo, base, bare: L.base, clone: L.repo, lead: L.lead, env,
  claudeOnPath: bridge.resolveOn('claude', env.Path) || '',
  claudeSource: source, claudePublished: published(),
  gitOnPath: bridge.resolveOn('git', env.Path) || '',
  hasBase: gitx.git(repo, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + base).ok,
  gitName: gitx.git(repo, 'config', 'user.name').out, gitEmail: gitx.git(repo, 'config', 'user.email').out,
});
'@
}

# Whether the sign-in is saved (the file is only looked for, never opened) and whether Claude recorded the trust
# answer. Claude keeps it under the folder, the repository a worktree belongs to, or a folder above.
function Get-State {
  Invoke-Node @'
const dir = path.join(root, 'home', 'claude');
const norm = p => path.resolve(p).replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
let trusted = false;
try {
  const j = JSON.parse(fs.readFileSync(path.join(dir, '.claude.json'), 'utf8'));
  const want = [norm(L.repo)];
  for (let p = L.lead; ; p = path.dirname(p)) { want.push(norm(p)); if (path.dirname(p) === p) break; }
  trusted = Object.entries(j.projects || {}).some(([k, v]) => want.includes(norm(k)) && v?.hasTrustDialogAccepted);
} catch {}
out({ signedIn: fs.existsSync(path.join(dir, '.credentials.json')), trusted, leadReady: fs.existsSync(path.join(L.lead, '.git')) });
'@
}

# The dry run's look at the saved password: the account name in it and that a password is there. Nothing is
# decrypted. The real run is what proves Windows accepts it.
function Get-CredInfo {
  if (-not (Test-Path -LiteralPath $CredFile)) { return @{ ok = $false; why = "there is no password file at $CredFile. Run the agent account setup first." } }
  try {
    [xml]$x = Get-Content -LiteralPath $CredFile -Raw
    $name = @($x.GetElementsByTagName('S') | Where-Object { $_.N -eq 'UserName' })[0].'#text'
    $pw = @($x.GetElementsByTagName('SS') | Where-Object { $_.N -eq 'Password' })
  } catch { return @{ ok = $false; why = "the password file $CredFile can't be read as a saved credential: $($_.Exception.Message)" } }
  if (-not $name -or -not $pw.Count) { return @{ ok = $false; why = "the password file $CredFile holds no account name and password. Run the agent account setup again." } }
  return @{ ok = $true; name = $name }
}
function Read-Credential { Import-Clixml -LiteralPath $CredFile }

# Your claude.exe lives in your user folder, where the account can't go, so it is published where it can. Nothing is
# copied when the published copy is already this one. If it can't be copied, a copy published earlier still serves.
function Publish-Claude {
  Invoke-Node @'
let why = '', copied = false;
try { copied = agentcli.publishClaude({ root, source }).published; } catch (e) { why = e.message; }
out({ exe: published(), found: !!source, copied, why });
'@
}

# The script the new window runs, as the account. Everything is written into it because Windows allows only a
# short command line when starting a program as another account. It lives in tools\, which the account can't write.
function New-WindowScript($plan, [string]$ClaudeExe) {
  $vars = ($plan.env.PSObject.Properties | ForEach-Object { "[Environment]::SetEnvironmentVariable($(Lit $_.Name), $(Lit "$($_.Value)"))" }) -join "`r`n"
  $fwd = { param($p) $p.Replace('\', '/') }
  $head = @"
`$ErrorActionPreference = 'Continue'
$vars
`$env:DISABLE_AUTOUPDATER = '1'
`$Bare = $(Lit (& $fwd $plan.bare))
`$Trusted = $(Lit ((& $fwd (Split-Path -Parent $plan.bare)) + '/*'))
`$Clone = $(Lit $plan.clone)
`$Lead = $(Lit $plan.lead)
`$Base = $(Lit $plan.base)
`$GitName = $(Lit "$($plan.gitName)")
`$GitEmail = $(Lit "$($plan.gitEmail)")
`$Claude = $(Lit $ClaudeExe)
`$LockFile = $(Lit (Join-Path $plan.env.TEMP 'signin.lock'))

"@
  return $head + @'
try { $Host.UI.RawUI.WindowTitle = 'Atelier: sign the agent account in to Claude' } catch {}
function Stop-Here([string]$why) {
  Write-Host ''; Write-Host $why
  [void](Read-Host 'Press Enter to close this window')
  exit 3
}
foreach ($d in $env:TEMP, $env:CLAUDE_CONFIG_DIR, $env:APPDATA, $env:LOCALAPPDATA) { [void](New-Item -ItemType Directory -Force -Path $d) }
try { $lock = [IO.File]::Open($LockFile, 'OpenOrCreate', 'ReadWrite', 'None') } catch { Stop-Here 'Another sign-in window is already open. Use that one.' }

Write-Host "Getting the lead's folder ready..."
function Invoke-Git { & git @args; if ($LASTEXITCODE -ne 0) { Stop-Here "git $($args -join ' ') failed (see above), so the sign-in didn't start." } }
if (@(& git config --global --get-all safe.directory) -notcontains $Trusted) { Invoke-Git config --global --add safe.directory $Trusted }
if (Test-Path -LiteralPath (Join-Path $Clone '.git')) { Invoke-Git -C $Clone fetch -q --prune origin }
else {
  Invoke-Git clone -q --no-checkout $Bare $Clone.Replace('\', '/')
  if ($GitName) { Invoke-Git -C $Clone config user.name $GitName }
  if ($GitEmail) { Invoke-Git -C $Clone config user.email $GitEmail }
}
if (-not (Test-Path -LiteralPath (Join-Path $Lead '.git'))) {
  & git -C $Clone rev-parse --verify --quiet refs/heads/lead | Out-Null
  if ($LASTEXITCODE -eq 0) { Invoke-Git -C $Clone worktree add -q $Lead.Replace('\', '/') lead }
  else { Invoke-Git -C $Clone worktree add -q -b lead $Lead.Replace('\', '/') "origin/$Base" }
}
Set-Location -LiteralPath $Lead

$saved = Join-Path $env:CLAUDE_CONFIG_DIR '.credentials.json'
while ($true) {
  Write-Host ''
  Write-Host 'This window runs Claude as the agent account.'
  Write-Host '  1. If Claude asks whether you trust this folder, say yes.'
  Write-Host '  2. Sign in with your usual Claude account (type /login if it does not ask). If no browser opens,'
  Write-Host '     copy the link into your own browser and paste the code back here.'
  Write-Host '  3. When Claude is ready for a prompt, type /exit. Do not log out.'
  Write-Host ''
  & $Claude
  if (Test-Path -LiteralPath $saved) {
    Write-Host 'Signed in. This window closes in a few seconds.'
    Start-Sleep -Seconds 4
    break
  }
  Write-Host ''
  Write-Host 'Claude closed before your sign-in was saved.'
  $answer = Read-Host 'Press Enter to start Claude again, or type s and press Enter to stop'
  if ($null -eq $answer -or $answer.Trim() -eq 's') { break }
}
$lock.Dispose()
'@
}

# A console of its own, as the account, with its profile loaded. .NET with no redirection, so Claude gets a real
# terminal (PowerShell's Start-Process -Credential would hand it this script's pipes).
function Open-AgentWindow([string]$Script, [string]$WorkDir, $Cred) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Powershell; $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$Script`""
  $psi.WorkingDirectory = $WorkDir; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $false
  $psi.UserName = $Cred.UserName; $psi.Password = $Cred.Password;$psi.Domain = $env:COMPUTERNAME
  $psi.LoadUserProfile = $true
  return [System.Diagnostics.Process]::Start($psi)
}

# The last lines are what the Inbox keeps, so the plain answer comes last. Returns the exit code.
function Write-Result($state) {
  Say ''
  if ($state.signedIn -and $state.trusted) { Say "RESULT: the sign-in was saved and the lead's folder is trusted. Nothing runs as the agent account yet."; return 0 }
  if ($state.signedIn) { Say "RESULT: the sign-in was saved, but Claude has no record that the lead's folder is trusted. Approve this again and answer yes to the trust question."; return 1 }
  Say 'RESULT: the sign-in was NOT saved. It is safe to approve this again.'
  return 1
}

function Invoke-DryRun {
  $bad = 0
  function Ok([string]$t) { Say "OK    $t" }
  function Note([string]$t) { Say "NOTE  $t" }
  Say 'DRY RUN: checks only. No window, no changes.'
  $plan = Get-Plan
  $cred = Get-CredInfo
  if (-not $cred.ok) { Say "FAIL  credential: $($cred.why)"; $bad++ }
  else {
    $user = Get-LocalUser -Name ($cred.name -replace '^.*\\', '') -ErrorAction SilentlyContinue
    if ($user -and $user.Enabled) { Ok "credential: $CredFile is for $($cred.name), an enabled account on this PC (password not decrypted)" }
    else { Say "FAIL  credential: the account $($cred.name) is missing or switched off. Run the agent account setup again."; $bad++ }
  }
  foreach ($d in 'tools\bin', 'base', 'clones', 'home\claude') {
    $p = Join-Path $plan.root $d
    if (-not (Test-Path -LiteralPath $p)) { Say "FAIL  folder: $p is missing. Run the agent account setup again."; $bad++ }
  }
  if ($plan.hasBase) { Ok "project: $($plan.repo) has its $($plan.base) branch" }
  else { Say "FAIL  project: $($plan.repo) has no $($plan.base) branch"; $bad++ }
  if (Test-Path -LiteralPath (Join-Path $plan.lead '.git')) { Ok "folder: $($plan.lead) is there" }
  else { Note "folder: $($plan.lead) is not there yet. The real run makes it, as the agent account." }
  if (-not $plan.gitOnPath) { Say "FAIL  git is not on the agents' Path"; $bad++ } else { Ok "git on the agents' Path: $($plan.gitOnPath)" }
  $old = Join-Path $plan.root 'tools\bin\claude.exe'
  if ($plan.claudeOnPath -eq $old) { Note "claude on the agents' Path: $old, an old copy an earlier sign-in left there. It never updates. Repair the agents' tools folder to remove it." }
  elseif ($plan.claudeOnPath -and $plan.claudePublished) { Ok "claude on the agents' Path: $($plan.claudeOnPath), which starts the published copy $($plan.claudePublished)" }
  else { Note "claude is not published for the agents yet." }
  if ($plan.claudeSource) { Note "the real run publishes $($plan.claudeSource) into $(Join-Path $plan.root 'tools\claude') if that copy isn't there yet, and starts it." }
  elseif ($plan.claudePublished) { Note "Claude Code was not found on this PC, so the real run starts the copy published earlier: $($plan.claudePublished)" }
  else { Say "FAIL  claude: Claude Code was not found on this PC"; $bad++ }
  $state = Get-State
  Say "Now:  sign-in saved: $(if ($state.signedIn) { 'yes' } else { 'no' }); folder trusted: $(if ($state.trusted) { 'yes' } else { 'no' })"
  Say ''
  if ($bad) { Say "RESULT: dry run found $bad problem(s), see FAIL above. Nothing was changed."; return 2 }
  Say 'RESULT: dry run passed. Nothing was changed.'
  return 0
}

function Test-WindowOpen($plan) {
  $lock = Join-Path $plan.env.TEMP 'signin.lock'
  if (-not (Test-Path -LiteralPath $lock)) { return $false }
  try { [IO.File]::Open($lock, 'Open', 'ReadWrite', 'None').Dispose(); return $false } catch [IO.IOException] { return $true } catch { return $false }
}

function Start-SignIn {
  $plan = Get-Plan
  $toolsBin = Join-Path $plan.root 'tools\bin'
  if (-not (Test-Path -LiteralPath $toolsBin) -or -not (Test-Path -LiteralPath $CredFile)) {
    Say 'RESULT: the agent account is not set up on this PC yet, so nothing was done. Approve the account setup first.'; return 2
  }
  if (-not $plan.hasBase) { Say "RESULT: $($plan.repo) has no $($plan.base) branch, so nothing was done."; return 2 }
  if (Test-WindowOpen $plan) { Say 'RESULT: a sign-in window is already open. Finish there; nothing new was started.'; return 1 }
  $claude = Publish-Claude
  if (-not $claude.exe) {
    if (-not $claude.found) { Say 'RESULT: Claude Code was not found on this PC, so nothing was done.' }
    else { Say "RESULT: Claude Code could not be copied for the agents, so nothing was done: $($claude.why)" }
    return 2
  }
  if ($claude.copied) { Say 'Copied Claude Code to where the agent account can run it.' }
  elseif ($claude.why) { Say "Using the copy of Claude Code published earlier, because a new one could not be made: $($claude.why)" }
  $state = Get-State
  if ($state.signedIn -and $state.trusted -and $state.leadReady) { Say 'Already done, so no window was opened.'; return (Write-Result $state) }
  [void](Invoke-Node "out({ refs: agentgit.exportBase({ project: alias, repo, base }, root) });")
  $script = Join-Path $plan.root 'tools\signin.ps1'
  [IO.File]::WriteAllText($script, (New-WindowScript $plan $claude.exe), (New-Object Text.UTF8Encoding($true)))
  try { $window = Open-AgentWindow $script (Join-Path $plan.root 'tools') (Read-Credential) }
  catch { Say "RESULT: Windows could not open a window as the agent account, so you are not signed in: $($_.Exception.Message)"; return 1 }
  Say 'A window is open as the agent account (look on the taskbar). Sign in there, then type /exit.'
  if (-not $window.WaitForExit($WaitSeconds * 1000)) {
    Say 'RESULT: the window is still open. Finish there; the lead can check the result afterwards with -Report.'
    return 3
  }
  return (Write-Result (Get-State))
}

if ($NoRun) { return }
try {
  if ($DryRun) { exit (Invoke-DryRun) }
  if ($Report) { exit (Write-Result (Get-State)) }
  exit (Start-SignIn)
} catch { Say "RESULT: stopped: $($_.Exception.Message) It is safe to run again."; exit 2 }
