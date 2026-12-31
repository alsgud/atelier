// Removing the passkey of a phone the owner no longer has (C-76, atelier/briefs/r11-reliable.md piece 1). Taking a
// passkey away needs its own Face ID (lib/passkeys.mjs), so losing the only phone left one way out: deleting
// passkeys.json by hand. Here the owner, sitting at the PC, proves it is them with a Yes on Windows' own administrator
// prompt instead: a program holding a stolen dashboard sign-in can ask for the prompt, but can't press it.
//
// What it is not: proof against an agent running as the owner. Such a program can rewrite passkeys.json itself, until
// agents run under their own Windows account (C-75). This guards against a stolen sign-in.
//
// Windows starts one of its own programs as administrator, and nothing else: never a file from this repo, or from any
// folder an agent can write to. Two reasons it is fltMC.exe (lists disk filter drivers, changes nothing), not cmd.exe:
//   - cmd.exe first runs whatever the user's registry names under "Command Processor\AutoRun". An agent can write
//     there, and the owner's Yes would then have run the agent's command as administrator.
//   - cmd.exe ends with 0 whether or not it is an administrator. fltMC.exe only does with administrator rights, so a
//     start that Windows quietly let through without asking for them doesn't count as a Yes.
// The answer is the exit code of the child this process started: no file, no address another program could call.
import { spawn } from 'node:child_process';
import { madeHere } from './home.mjs';

export const WAIT_MS = 2 * 60_000;
export const COOL_MS = 5 * 60_000; // after a no or no answer, so nothing can keep bringing the prompt up

// ---------- asking Windows ----------
// Fixed, not from the environment: whoever starts the dashboard chooses its variables.
const WINDOWS = 'C:\\Windows', SYSTEM = `${WINDOWS}\\System32`;
const POWERSHELL = `${SYSTEM}\\WindowsPowerShell\\v1.0\\powershell.exe`;
const YES = 40, NO = 41; // not 0 or 1, which PowerShell also ends with for reasons of its own
// PowerShell looks for its commands in the user's own folders first; this keeps it to Windows' own.
const OWN_COMMANDS = `$ErrorActionPreference = 'Stop'; $env:PSModulePath = '${SYSTEM}\\WindowsPowerShell\\v1.0\\Modules'`;

// Would Windows really ask? `admin`: a dashboard that is itself an administrator starts others without a prompt.
// `exe`: the user's registry can change what starting an .exe runs, and the prompt would then be for that instead.
export const LOOK = `${OWN_COMMANDS}
$rules = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System')
$me = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
$admin = [int]$me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$exe = 0
foreach ($k in 'exefile', '.exe', 'SystemFileAssociations\\.exe') { if ($null -ne [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Classes\\' + $k)) { $exe++ } }
[Console]::Out.Write('lua=' + $rules.GetValue('EnableLUA') + ' ask=' + $rules.GetValue('ConsentPromptBehaviorAdmin') + ' admin=' + $admin + ' exe=' + $exe)`;
// Fails closed: a setting that is missing, unreadable or unknown is not a PC that asks.
export const reallyAsks = said => /^lua=1 ask=[1-5] admin=0 exe=0$/.test(said);

// The call is the one in atelier/scripts/agent-account-setup-launch.ps1, proven on this PC. A No raises an error.
export const ASK = `${OWN_COMMANDS}
try {
  $p = Start-Process -FilePath '${SYSTEM}\\fltMC.exe' -Verb RunAs -WindowStyle Hidden -PassThru
  if ($p.WaitForExit(20000) -and $p.ExitCode -eq 0) { exit ${YES} }
} catch { }
exit ${NO}`;
// { code, late } of the finished ASK -> 'yes' | 'no' | 'none' (no answer in time).
export const answerOf = ({ code, late }) => late ? 'none' : code === YES ? 'yes' : 'no';

// Runs one of the fixed scripts above; { code, out, late }. Never throws. Only these variables go along, so one set for
// the dashboard can't change how the programs start. Past `ms` the child is ended: a prompt still on the screen then
// has nobody waiting for its answer, and Windows takes it away by itself.
export function runScript(script, ms) {
  return new Promise(resolve => {
    const env = { SystemRoot: WINDOWS, windir: WINDOWS, SystemDrive: 'C:', ComSpec: `${SYSTEM}\\cmd.exe`, PATH: SYSTEM, PATHEXT: '.EXE' };
    for (const k of ['USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP']) if (process.env[k]) env[k] = process.env[k];
    let out = '', late = false, child;
    try { child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { cwd: SYSTEM, env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { return resolve({ code: null, out, late }); }
    const timer = setTimeout(() => { late = true; child.kill(); }, ms);
    const end = code => { clearTimeout(timer); resolve({ code, out, late }); };
    child.stdout.on('data', d => { out = (out + d).slice(-2000); });
    child.on('error', () => end(null));
    child.on('close', end);
  });
}

// The prompt may only come up for the owner's own dashboard: never in a test, from an agent's task, or for a dashboard
// on a throwaway or copied home, which has nothing of the owner's to take away.
export const mayAsk = (env = process.env, own = madeHere()) => !env.NODE_TEST_CONTEXT && !env.ATELIER_TASK && own;

// 'yes' | 'no' | 'none' | 'cannot' (this PC wouldn't really ask, so it wasn't tried).
export async function askWindows() {
  if (process.platform !== 'win32' || !mayAsk()) return 'cannot';
  const look = await runScript(LOOK, 30_000);
  if (look.code !== 0 || !reallyAsks(look.out)) return 'cannot';
  return answerOf(await runScript(ASK, WAIT_MS));
}

// ---------- one try ----------
let ask = askWindows, asking = false, quietUntil = 0;
// Tests only: stands in for the prompt, set from inside the same process, so no request or variable can. Each call also
// ends the 5-minute wait, so a test starts clean. null restores the real one.
export function askForTests(fn) { ask = fn || askWindows; quietUntil = 0; }
const no = (status, code, error, extra) => ({ status, body: { error, code, ...extra } });

// known(id): is that passkey stored. confirmed(id): does the removal, only after a Yes; its answer is the reply.
export async function recover({ body, known, confirmed }, now = Date.now) {
  const id = body?.id;
  if (typeof id !== 'string' || !id) return no(400, 'which-passkey', 'Say which Face ID to remove. Reload the page and try again.');
  if (!known(id)) return no(404, 'unknown-passkey', 'That Face ID isn’t stored here any more, so there is nothing to remove. Reload the page to see the ones that are.');
  if (asking) return no(409, 'already-asking', 'Windows is already asking about this. Answer that prompt first; if you don’t see it, look on the taskbar.');
  const wait = quietUntil - now();
  if (wait > 0) {
    const min = Math.ceil(wait / 60_000);
    return no(429, 'wait', `The last try didn’t get a Yes, so Windows won’t be asked again yet. Try again in ${min} minute${min === 1 ? '' : 's'}.`, { retryAt: new Date(quietUntil).toISOString() });
  }
  asking = true;
  try {
    const said = await Promise.resolve().then(() => ask()).catch(() => 'no');
    if (said === 'yes') return confirmed(id);
    if (said === 'cannot') return no(409, 'cannot-ask', 'This PC wouldn’t really ask you, so nothing was removed. In Windows, open “Change User Account Control settings” and move the slider up from “Never notify”. Then start the dashboard again, not as administrator, and try again.');
    quietUntil = now() + COOL_MS;
    return said === 'none'
      ? no(403, 'no-answer', 'Nobody answered Windows within 2 minutes, so nothing was removed. You can try again in 5 minutes; look on the taskbar if you don’t see the prompt.', { retryAt: new Date(quietUntil).toISOString() })
      : no(403, 'said-no', 'Windows didn’t get a Yes, so nothing was removed. If that was a mistake, you can try again in 5 minutes.', { retryAt: new Date(quietUntil).toISOString() });
  } finally { asking = false; }
}
