// atelier/scripts/restart-leads.ps1 moves running leads onto the model a fresh lead would get. Real `atelier lead`
// wrappers run on the agent path in a throwaway ATELIER_HOME, with a stand-in for claude that only sleeps; no agent
// starts and the real home is never read. Covers stop and start, a reused pid, a lead that is off, a second run,
// and a lead that doesn't come back. ATELIER_RESTART_LEADS_SCRIPT points it at another copy of the script.
//   node --test test/restart-leads.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = process.env.ATELIER_RESTART_LEADS_SCRIPT || path.resolve(here, '..', 'atelier', 'scripts', 'restart-leads.ps1');
const CLI = path.resolve(here, '..', 'bin', 'atelier.mjs');
const skip = process.platform !== 'win32' ? 'Windows only' : !fs.existsSync(SCRIPT) && 'restart-leads.ps1 is not in atelier/scripts yet';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-restartleads-'));
const home = path.join(tmp, 'home'), agentRoot = path.join(tmp, 'agent'), stub = path.join(tmp, 'claude.mjs');
const broken = path.join(tmp, 'broken'); // while this file exists, the stand-in exits at once
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
const env = { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: stub };
const dir = alias => path.join(home, 'projects', alias);
const read = (alias, f) => { try { return fs.readFileSync(path.join(dir(alias), f), 'utf8').trim(); } catch { return ''; } };
const has = (alias, f) => fs.existsSync(path.join(dir(alias), f));
const alive = pid => { if (!(Number(pid) > 0)) return false; try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const setModel = leadModel => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot, leadModel }));
const OLD = 'claude-opus-5-5', NEW = 'claude-opus-5-6';
// Which process holds each of these pids now: when it was created, and its command line. Windows soon gives an ended
// process's pid to a new one (on a busy PC about one new process in four gets one), so a pid alone doesn't say
// whether a process has ended, or whether it is still the one this test started.
function holders(pids) {
  const list = [...new Set(pids.map(Number).filter(p => p > 0))];
  if (!list.length) return new Map();
  const query = `Get-CimInstance Win32_Process -Filter '${list.map(p => `ProcessId=${p}`).join(' OR ')}' | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.CreationDate.Ticks, ($_.CommandLine -replace '\\s+', ' ') }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  return new Map([...r.stdout.matchAll(/^(\d+) (\d+) (.*?)\r?$/gm)].map(m => [Number(m[1]), { born: m[2], command: m[3] }]));
}
const started = new Map(); // pid and creation time of every lead process seen, so none outlives the test
function note(...aliases) {
  const pids = aliases.flatMap(a => [read(a, 'lead.pid'), read(a, 'lead.loop')]).filter(p => /^\d+$/.test(p));
  for (const [pid, p] of holders(pids)) {
    // Only a stand-in or a test lead's wrapper: a stale file's pid may already be some other program's.
    if (p.command.includes(path.basename(tmp)) || /atelier\.mjs"? lead (alpha|beta)\b/.test(p.command)) started.set(`${pid} ${p.born}`, pid);
  }
}
let bystander;

const run = (...args) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args],
    { env, encoding: 'utf8', windowsHide: true, timeout: 200_000 });
  note('alpha', 'beta');
  return { code: r.status, out: r.stdout + r.stderr };
};
// A lead's wrapper and stand-in can take well over 30 s to start on a busy PC, so give it 120 s. The loop still
// returns as soon as the new pid is alive, so a quiet run is no slower.
async function waitFor(what, ok) {
  for (let i = 0; i < 1200; i++) { if (ok()) return; await sleep(100); }
  assert.fail(`timed out waiting for ${what}`);
}
async function startLead(alias) {
  const before = read(alias, 'lead.pid');
  spawn(process.execPath, [CLI, 'lead', alias], { env, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  await waitFor(`the ${alias} lead`, () => read(alias, 'lead.pid') !== before && alive(read(alias, 'lead.pid')));
  note(alias);
}

before(async () => {
  if (skip) return;
  fs.mkdirSync(path.join(home, 'board'), { recursive: true });
  fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
  fs.writeFileSync(stub, `import fs from 'node:fs';
if (fs.existsSync(${JSON.stringify(broken)})) process.exit(1);
setTimeout(() => {}, 600000);
`);
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
    assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
  }
  fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ alpha: repo, beta: repo, off: repo, reused: repo }));
  const project = await import('../lib/project.mjs');
  for (const a of ['alpha', 'beta', 'off', 'reused']) { project.init(a); fs.mkdirSync(dir(a), { recursive: true }); }
  setModel(OLD);
  await startLead('alpha');
  await startLead('beta');
  // A lead the owner stopped: no lead.wanted, a dead pid left behind.
  fs.writeFileSync(path.join(dir('off'), 'lead.pid'), '999999');
  // A wanted lead whose pid Windows has since given to another program.
  bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(path.join(dir('reused'), 'lead.wanted'), '');
  fs.writeFileSync(path.join(dir('reused'), 'lead.pid'), String(bystander.pid));
  setModel(NEW);
});

after(async () => {
  bystander?.kill();
  // lead.stop first, so no wrapper starts another session while its tree is being ended.
  for (const a of ['alpha', 'beta']) if (fs.existsSync(dir(a))) { fs.writeFileSync(path.join(dir(a), 'lead.stop'), '1'); note(a); }
  const now = holders([...started.values()]);
  for (const [key, pid] of started) {
    if (key === `${pid} ${now.get(pid)?.born}`) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
  }
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const snapshot = () => ['alpha', 'beta'].map(a => [read(a, 'lead.pid'), read(a, 'lead.loop')]);

test('a dry run says what it would do and changes nothing', { skip }, () => {
  const was = snapshot();
  const r = run('-DryRun');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Alpha: would restart it, moving from Opus 5\.5 to Opus 5\.6\r?$/m);
  assert.match(r.out, /^Beta: would restart it/m);
  assert.match(r.out, /^Off: lead is off, left alone/m);
  assert.match(r.out, /^Reused: lead isn't running just now, left alone/m);
  assert.match(r.out, /dry run: nothing was changed/);
  assert.deepEqual(snapshot(), was);
  for (const pid of was.flat()) assert.ok(alive(pid));
});

test('it restarts each running lead on the new model and leaves the others alone', { skip, timeout: 240_000 }, async () => {
  const was = snapshot();
  const old = holders(was.flat());
  assert.equal(old.size, 4, 'both leads and both wrappers are running before the restart');
  const r = run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Alpha: now on Opus 5\.6\r?$/m);
  assert.match(r.out, /^Beta: now on Opus 5\.6\r?$/m);
  assert.match(r.out, /^Off: lead is off/m);
  assert.match(r.out, /^Reused: lead isn't running/m);
  const now = holders([...old.keys()]);
  for (const [pid, p] of old) assert.notEqual(now.get(pid)?.born, p.born, `old process ${pid} ended: ${p.command}`);
  for (const [pid, loop] of snapshot()) {
    assert.ok(alive(pid), 'the new session outlives the script');
    assert.ok(alive(loop), 'and so does its wrapper');
  }
  for (const a of ['alpha', 'beta']) {
    assert.ok(has(a, 'lead.wanted'));
    assert.ok(!has(a, 'lead.stop'));
  }
  assert.ok(alive(bystander.pid), 'the program that reused the pid is untouched');
  assert.equal(read('off', 'lead.pid'), '999999');
  assert.ok(!has('off', 'lead.wanted'));
});

test('a second run does nothing', { skip }, () => {
  const was = snapshot();
  const r = run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Alpha: already on Opus 5\.6\r?$/m);
  assert.match(r.out, /^Beta: already on Opus 5\.6\r?$/m);
  assert.deepEqual(snapshot(), was);
});

test('a lead that does not come back is named, stays wanted, and the next one is not risked', { skip, timeout: 240_000 }, () => {
  setModel('claude-opus-5-7');
  fs.writeFileSync(broken, '');
  const beta = snapshot()[1];
  const r = run();
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^Alpha: did NOT come back/m);
  assert.match(r.out, /^Beta: left on Opus 5\.6 because an earlier lead failed/m);
  assert.match(r.out, /^Not moved: Alpha\r?$/m);
  assert.ok(has('alpha', 'lead.wanted'), 'still wanted, so the scheduler starts it again');
  assert.ok(!has('alpha', 'lead.stop'), 'and nothing holds it off');
  assert.deepEqual(snapshot()[1], beta);
  assert.ok(alive(beta[0]));
});
