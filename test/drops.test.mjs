// Who takes in what agents drop (lib/ingest.mjs takingIn and sweep; task bmnf). The checks on a drop are
// test/ingest.test.mjs's; here it is that the owner side actually goes and gets it.
// Covers: a running task agent's `atelier request` gets its receipt within 10 seconds; what it dropped just before
// exiting is recorded before the runner reads the result; the auditor's folder is answered while the audit runs; the
// tick takes in a straggler, at most once a minute; a folder another process is taking in is left to it, and runners
// and sweeps meeting the same drops record each once; with no agent side nothing is taken in. The runner and the
// audit are the real ones, with a stand-in for claude and the real CLI in agent mode. Throwaway ATELIER_HOME and
// agent folder; no agent account.
//   node --test test/drops.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(PKG, 'bin', 'atelier.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-drops-'));
const HOME = path.join(root, 'home');
const AGENT = path.join(root, 'agent');
const REPO = path.join(root, 'repo');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
for (const d of ['board', 'runs', 'worktrees', 'lessons', 'foreman']) fs.mkdirSync(path.join(HOME, d), { recursive: true });
fs.mkdirSync(REPO, { recursive: true });
const git = (...a) => assert.equal(spawnSync('git', a, { cwd: REPO, windowsHide: true }).status, 0, a.join(' '));
git('init', '-q', '-b', 'main');
git('config', 'user.email', 'test@example.invalid');
git('config', 'user.name', 'test');
fs.writeFileSync(path.join(REPO, 'a.txt'), 'a\n');
git('add', '.');
git('commit', '-qm', 'first');
fs.writeFileSync(path.join(HOME, 'repos.json'), JSON.stringify({ alpha: REPO }));

const ingest = await import('../lib/ingest.mjs');
const cards = await import('../lib/card.mjs');
const project = await import('../lib/project.mjs');
const { tick } = await import('../lib/tick.mjs');
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

project.save({ ...project.init('alpha'), base: 'main' });
const settings = cfg => fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(cfg));
const task = (id, extra = {}) => cards.save({ meta: { id, title: `work ${id}`, status: 'paused', project: 'alpha', role: 'backend', repo: REPO, base: 'main', autonomy: 'branch', where: 'local', check: 'node -v', iterations: 1, hours: 1, iteration: 0, created: new Date().toISOString(), ...extra }, body: 'goal\n' });
const runOf = id => path.join(AGENT, 'runs', id);
function drop(folder, text, name = `${text}.json`) {
  fs.mkdirSync(path.join(folder, 'out'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'out', name), JSON.stringify({ v: 1, kind: 'request', to: 'lead', text }));
}
const waiting = folder => { try { return fs.readdirSync(path.join(folder, 'out')); } catch { return []; } };
// The request cards filed for a text: one per time it was recorded.
const filed = text => cards.all().filter(c => c.meta.status === 'requested' && c.body.includes(`\n\n${text}\n`));

// The stand-in for claude. It writes down what it saw to seen.json, then ends its turn as claude would.
const STAND_IN = path.join(root, 'stand-in.mjs');
fs.writeFileSync(STAND_IN, `
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [mode, cli, agentRoot, seenFile] = ['STAND_IN_MODE', 'STAND_IN_CLI', 'STAND_IN_AGENT', 'STAND_IN_SEEN'].map(k => process.env[k]);
const folder = process.env.ATELIER_RUN_DIR, out = path.join(folder, 'out');
const pause = ms => new Promise(r => setTimeout(r, ms));
const plain = text => ({ v: 1, kind: 'request', to: 'lead', text });
const write = (name, body) => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.tmp'), JSON.stringify(body)); fs.renameSync(path.join(out, name + '.tmp'), path.join(out, name)); };
const seen = {};
let said = 'ATELIER_STATUS: BLOCKED';
if (mode === 'task') {
  const t = Date.now();
  const r = spawnSync(process.execPath, [cli, 'request', '--to', 'lead', 'sent while running'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ATELIER_AGENT: '1', ATELIER_HOME: agentRoot, ATELIER_VIEW: '' } });
  Object.assign(seen, { status: r.status, out: r.stdout, err: r.stderr, ms: Date.now() - t });
  write('zz-last.json', plain('sent just before exit'));
} else if (mode === 'off') {
  write('off.json', plain('sent with the account off'));
  await pause(3000);
  seen.waiting = fs.readdirSync(out);
} else if (mode === 'audit') {
  const t = Date.now();
  write('audit.json', plain('sent by a checker'));
  const receipt = path.join(folder, 'receipts', 'audit.json');
  while (!fs.existsSync(receipt) && Date.now() - t < 10000) await pause(100);
  seen.receipt = fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null;
  seen.folder = folder;
  said = '\\u0060\\u0060\\u0060json\\n[]\\n\\u0060\\u0060\\u0060';
}
fs.writeFileSync(seenFile, JSON.stringify(seen));
process.stdout.write(JSON.stringify({ type: 'result', result: said, total_cost_usd: 0 }) + '\\n');
`);

// Runs the real CLI with the stand-in as claude, and returns what the stand-in saw.
function withStandIn(mode, args, extra = {}) {
  const seenFile = path.join(root, `seen-${mode}.json`);
  const env = { ...process.env, ATELIER_AGENT: '', ATELIER_ROLE: '', ATELIER_TASK: '', ATELIER_CLAUDE: STAND_IN, STAND_IN_MODE: mode, STAND_IN_CLI: CLI, STAND_IN_AGENT: AGENT, STAND_IN_SEEN: seenFile, ...extra };
  const r = spawnSync(process.execPath, [CLI, ...args], { env, encoding: 'utf8', windowsHide: true, timeout: 90_000 });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.ok(fs.existsSync(seenFile), `the stand-in never finished:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(fs.readFileSync(seenFile, 'utf8'));
}

// One tick that really ran. A runner starts a tick of its own as it exits, which may still hold the lock.
function ticked() {
  for (const until = Date.now() + 20_000; ; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)) {
    const r = tick({ quiet: true });
    if (!r.skipped) return r;
    assert.ok(Date.now() < until, r.skipped);
  }
}

test('a running task agent hears back within 10 seconds, and its last drop is taken in before the result is read', () => {
  settings({ agentRoot: AGENT });
  task('live', { status: 'queued' });
  const seen = withStandIn('task', ['run', 'live']);
  assert.equal(seen.status, 0, seen.err);
  assert.match(seen.out, /^Sent to the lead \(request \w+\)/);
  assert.ok(seen.ms < 10_000, `took ${seen.ms} ms`);
  const [running] = filed('sent while running'), [last] = filed('sent just before exit');
  assert.equal(filed('sent while running').length, 1);
  assert.equal(filed('sent just before exit').length, 1);
  assert.equal(running.meta.requested_by, 'live');
  assert.deepEqual(waiting(runOf('live')), []);
  // The runner read the board after taking in the last drop: a BLOCKED agent is waiting on both requests.
  const m = cards.load('live').meta;
  assert.equal(m.status, 'paused', m.reason);
  for (const c of [running, last]) assert.ok(m.reason.includes(c.meta.id), m.reason);
});

test('the auditor’s folder is answered while the audit runs', () => {
  settings({ agentRoot: AGENT });
  const seen = withStandIn('audit', ['audit', 'alpha', 'run'], { ATELIER_AGENT_CLONES: '1' });
  assert.equal(seen.folder, runOf('audit-alpha'));
  // Refused, since an audit's folder is neither a task's nor a lead's (design section 2), but answered, not left unread.
  assert.equal(seen.receipt?.ok, false);
  assert.match(seen.receipt.reason, /doesn't belong to a task or a lead/);
});

test('the tick picks up a straggler, at most once a minute', () => {
  settings({ agentRoot: AGENT });
  task('gone');
  // Sync and the daily effectiveness save are their own processes; fresh stamps keep this tick from starting them.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(HOME, 'runs', f), '');
  const stamp = path.join(HOME, 'runs', 'ingest.stamp');
  drop(runOf('gone'), 'left behind');
  fs.rmSync(stamp, { force: true }); // an earlier runner's own tick has swept already
  assert.ok(ticked().changes.some(c => /took in 1 item/.test(c)));
  assert.equal(filed('left behind').length, 1);
  drop(runOf('gone'), 'left behind later');
  ticked();
  assert.equal(filed('left behind later').length, 0, 'swept again within the minute');
  const old = new Date(Date.now() - 61_000);
  fs.utimesSync(stamp, old, old);
  ticked();
  assert.equal(filed('left behind later').length, 1);
  assert.equal(filed('left behind').length, 1);
});

test('a folder another process is taking in is left to it', () => {
  settings({ agentRoot: AGENT });
  task('held');
  drop(runOf('held'), 'wait your turn');
  const lock = path.join(ingest.INGESTED, 'held.lock');
  fs.mkdirSync(ingest.INGESTED, { recursive: true });
  fs.writeFileSync(lock, String(process.ppid)); // a live process that isn't this one
  assert.deepEqual(ingest.ingestRun(runOf('held')), []);
  assert.deepEqual(ingest.sweep(AGENT), []);
  assert.deepEqual(waiting(runOf('held')), ['wait your turn.json']);
  fs.rmSync(lock);
  assert.equal(ingest.ingestRun(runOf('held')).length, 1);
  assert.deepEqual(ingest.sweep(AGENT), []);
  assert.equal(filed('wait your turn').length, 1);
});

test('runners and sweeps meeting the same drops at once record each of them once', async () => {
  settings({ agentRoot: AGENT });
  task('race');
  const texts = Array.from({ length: 24 }, (_, i) => `raced ${String(i).padStart(2, '0')}`);
  for (const t of texts) drop(runOf('race'), t);
  // Every process waits for the same moment, then half act as the runner and half as the tick.
  const code = `const i = await import(${JSON.stringify(pathToFileURL(path.join(PKG, 'lib', 'ingest.mjs')).href)});
    const [as, at, agent, folder] = process.argv.slice(1);
    while (Date.now() < Number(at)) {}
    console.log(JSON.stringify(as === 'runner' ? i.ingestRun(folder, { wait: 20000 }) : i.sweep(agent)));`;
  const at = String(Date.now() + 1500);
  const results = await Promise.all(['runner', 'sweep', 'runner', 'sweep', 'runner', 'sweep'].map(as => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, as, at, AGENT, runOf('race')], { env: process.env, windowsHide: true });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', status => status === 0 ? resolve(JSON.parse(out)) : reject(new Error(err)));
  })));
  const receipts = results.flat();
  assert.equal(receipts.length, texts.length, JSON.stringify(receipts));
  assert.ok(receipts.every(r => r.ok), JSON.stringify(receipts));
  for (const t of texts) assert.equal(filed(t).length, 1, t);
});

test('with the account off, neither the runner nor the tick takes anything in', () => {
  settings({});
  task('off', { status: 'queued' });
  const seen = withStandIn('off', ['run', 'off']);
  assert.deepEqual(seen.waiting, ['off.json']);
  const own = path.join(HOME, 'runs', 'off');
  fs.rmSync(path.join(HOME, 'runs', 'ingest.stamp'), { force: true });
  drop(runOf('gone'), 'never swept');
  ticked();
  assert.equal(fs.existsSync(path.join(HOME, 'runs', 'ingest.stamp')), false);
  assert.deepEqual(waiting(own), ['off.json']);
  assert.deepEqual(waiting(runOf('gone')), ['never swept.json']);
  assert.equal(fs.existsSync(path.join(ingest.INGESTED, 'off')), false);
  assert.equal(filed('sent with the account off').length + filed('never swept').length, 0);
});
