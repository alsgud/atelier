// The relay: the small program lib/bridge.ps1 starts as the agent account, which then starts the real one
// (docs/agent-account-gaps.md, gaps 1 and 2). Why: Windows refuses a command line over 1,024 characters when it
// starts a program as another account, and a lead's is over 3,000, so no lead could start. The relay's own line is
// short; the program and its whole command line come in one environment variable, and a start made from here, already
// inside the account, has no such cap.
//
// It runs from the agents' published copy of the CLI (the owner's checkout is closed to the account), so it imports
// nothing of Atelier's. The program inherits the relay's own streams and console, so nothing is copied on the way,
// and it is in the bridge's job object like everything started here: when the bridge ends, all of it ends.
//
// It is also where the account's temp, uv cache and security-guidance folders are made, because only the account can open its own
// Windows profile. They are there because Python can't make its private folders under C:\atelier-agent (the rights
// that keep the owner from being locked out forbid it) and retries for ever, which looks like a hang.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Three parts, one per line: "<stream|console> <account|self>", the program's full path, its command line as is.
export const START = 'ATELIER_RELAY_START';
const DAY = 86_400_000;
const TEMP_KEEP_DAYS = 3;

// The account's own folders, given its real profile folder (Windows' answer, not USERPROFILE, which the bridge
// points at C:\atelier-agent\home).
export function accountFolders(profile) {
  const base = path.join(profile, 'AppData', 'Local', 'atelier');
  const temp = path.join(base, 'temp');
  // security-guidance keeps its state (and the Python packages its reviewer installs) in private folders too, by
  // default under home\claude, where Python is refused them.
  return { TEMP: temp, TMP: temp, UV_CACHE_DIR: path.join(base, 'uv-cache'), SECURITY_WARNINGS_STATE_DIR: path.join(base, 'security') };
}

// Deletes files under `dir` that nothing has touched for `days`, then the folders that leaves empty. The newest of a
// file's times counts, because unpacked archives carry write times years old. A link is removed, never followed.
// What Windows won't delete (still open) waits for the next pass.
export async function clearOld(dir, { now = Date.now(), days = TEMP_KEEP_DAYS } = {}) {
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return; }
  for (const name of names) {
    const p = path.join(dir, name);
    try {
      const st = await fs.promises.lstat(p);
      const old = now - Math.max(st.mtimeMs, st.ctimeMs, st.birthtimeMs) > days * DAY;
      if (st.isDirectory()) {
        await clearOld(p, { now, days });
        if (old) await fs.promises.rmdir(p); // refuses a folder that still holds something
      } else if (old) await fs.promises.unlink(p);
    } catch { /* in use, or gone already */ }
  }
}

// At most one finished pass a day. The mark is written at the end: a short command (git) can exit halfway through.
async function clearDaily(temp) {
  const mark = path.join(path.dirname(temp), 'temp-cleared');
  const last = fs.statSync(mark, { throwIfNoEntry: false })?.mtimeMs || 0;
  if (Date.now() - last < DAY) return;
  await clearOld(temp);
  fs.writeFileSync(mark, '');
}

function fail(why) {
  fs.writeSync(2, `atelier bridge: ${why}\n`);
  process.exit(70);
}

// The bridge sends one line once the relay is in its job object: a program started before that could outlive a stop.
// Read a byte at a time, so everything after the newline is left for the program.
function waitForBridge() {
  const b = Buffer.alloc(1);
  for (;;) {
    let n = 0;
    try { n = fs.readSync(0, b, 0, 1); } catch { /* closed */ }
    if (!n) fail('the bridge closed before the program started, so nothing was started.');
    if (b[0] === 10) return;
  }
}

async function main() {
  const [how, exe, ...rest] = process.env[START].split('\n');
  delete process.env[START];
  const line = rest.join('\n');
  const [mode, who] = how.split(' ');

  const env = { ...process.env };
  if (who === 'account') {
    const folders = accountFolders(os.userInfo().homedir);
    Object.assign(env, folders);
    try { for (const d of new Set(Object.values(folders))) fs.mkdirSync(d, { recursive: true }); } catch (e) { fail(`the agent account couldn't make its temp folder (${e.message}).`); }
  }

  if (mode === 'stream') waitForBridge();
  // Console mode has no stream to wait on (the program needs the console itself). The bridge puts the relay in its
  // job object straight after starting it, so a second is plenty; only a lead starts this way.
  else await new Promise(r => setTimeout(r, 1000));

  // Verbatim: the line is already quoted by Windows' rules, or is a cmd /s /c line that must not be touched. argv0
  // needs its own quotes, or a program in "Program Files" reads the rest of its path as an argument. node refuses to
  // run a .cmd or .bat itself; cmd.exe runs it, as Windows does when it is given one.
  const batch = /\.(cmd|bat)$/i.test(exe);
  const file = batch ? env.ComSpec || path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe') : exe;
  const args = batch ? `/d /s /c ""${exe}" ${line}"` : line;
  // Ctrl+C reaches everything on the console: the program decides what it means, and the relay stays for its exit code.
  for (const s of ['SIGINT', 'SIGBREAK']) process.on(s, () => {});
  let child;
  try {
    child = spawn(file, args ? [args] : [], { argv0: `"${file}"`, windowsVerbatimArguments: true, stdio: 'inherit', env });
  } catch (e) { fail(`could not start ${exe}: ${e.message}`); }
  child.on('error', e => fail(`could not start ${exe}: ${e.message}`));
  child.on('exit', code => process.exit((code ?? 1) | 0)); // | 0: Windows' crash codes are over 2^31
  if (who === 'account') clearDaily(env.TEMP).catch(() => {});
}

if (process.env[START] !== undefined) await main();
