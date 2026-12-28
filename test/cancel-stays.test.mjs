// A cancelled task stays cancelled (C-40): a cancel landing in the middle of a tick survives each pass that writes a
// status (dead runner resumed or stalled, one-more-iteration, waits_on, daily budget, merged branch, the "running"
// write), a runner never writes over a cancel, `resume`, `answer`, `extend` and `stop` refuse it while `retry` brings
// it back, and a new runner waits out a dead runner's briefly held lock (jxby). Throwaway ATELIER_HOME; the only
// "agent" is a stand-in script, and the tick starts nothing (its `start` is replaced).
//   node --test test/cancel-stays.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-cancel-')));
const HOME = path.join(root, 'home');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_ROLE = '';

const { paths, writeJson, ensureHome, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
const tickMod = await import('../lib/tick.mjs');
const { tick, resumeDeadOnce, extendOnce } = tickMod;

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const repo = path.join(root, 'repo');
const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
ensureHome();
fs.mkdirSync(repo);
git('init', '-q', '-b', 'main');
git('config', 'user.email', 'test@example.invalid');
git('config', 'user.name', 'test');
git('commit', '-q', '--allow-empty', '-m', 'base');
project.save({ ...project.init('alpha'), base: 'main' });
writeJson(paths.config, { pace: { enabled: false }, maxParallel: 3 });

const OLD = new Date(Date.now() - 10 * 60_000).toISOString();
const meta = id => cards.load(id).meta;
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status, repo, base: 'main', where: 'local', autonomy: 'branch', check: 'node -e ""', iteration: 0, iterations: 3, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
const WHY = 'cancelled by the lead (replanned)';
const cancel = id => cards.update(id, { status: 'failed', reason: WHY, pid: '' });
const stays = id => assert.deepEqual([meta(id).status, meta(id).reason], ['failed', WHY]);
const typesOf = id => events.read({ sinceMin: 5 }).filter(e => e.id === id).map(e => e.type);
const lockFile = id => { fs.mkdirSync(runDir(id), { recursive: true }); return path.join(runDir(id), 'runner.lock'); };
// A number no process has: far past any Windows or Linux hands out. A real ended process's number won't do, as
// Windows gives it to another process within moments on a busy PC, and then the "dead" holder looks alive.
const gonePid = () => 2 ** 31 - 4;
const started = [];
const run = (afterRead, start = id => { started.push(id); return process.pid; }) => tick({ quiet: true, afterRead, start });

beforeEach(() => {
  started.length = 0;
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  // Fresh stamps, so tick() doesn't start its own sync and effectiveness processes.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
});
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a detached tick may still hold a file */ } });

test('tick: cancelled before a dead runner is resumed or called stalled', () => {
  for (const [id, extra] of [['dead1', {}], ['dead2', { auto_resumed: new Date().toISOString() }]]) {
    card(id, 'running', { pid: gonePid(), heartbeat: OLD, ...extra });
    run(() => cancel(id));
    stays(id);
    assert.deepEqual(typesOf(id), []);
  }
  assert.deepEqual(started, []);
});

test('the two self-healing steps leave a card alone that changed since it was read', () => {
  card('heal1', 'running', { pid: gonePid(), heartbeat: OLD });
  const stale = meta('heal1');
  cancel('heal1');
  assert.equal(resumeDeadOnce(stale), false);
  stays('heal1');
  git('branch', '-f', 'atelier/heal2');
  card('heal2', 'paused', { reason: 'for the lead: used all 3 iterations; check pass', branch: 'atelier/heal2', iter_started: OLD });
  const paused = meta('heal2');
  cancel('heal2');
  assert.equal(extendOnce(paused), false);
  stays('heal2');
});

test('tick: cancelled before the pass for finished requests or the daily-budget pass', () => {
  card('dep1', 'done');
  card('wait1', 'paused', { waits_on: 'dep1', reason: 'waiting on request dep1' });
  card('day1', 'paused', { project: 'alpha', reason: 'daily budget: alpha has spent $1 of $1 today' });
  run(() => { cancel('wait1'); cancel('day1'); });
  stays('wait1');
  stays('day1');
  assert.deepEqual(started, []);
});

test('tick: a stopped or closed task is left alone by those passes too', () => {
  card('dep2', 'done');
  card('stop1', 'paused', { waits_on: 'dep2', reason: 'stopped by the lead' });
  card('day2', 'paused', { project: 'alpha', reason: 'daily budget: alpha has spent $1 of $1 today' });
  run(() => cards.update('day2', { status: 'done', reason: 'closed by lead' }));
  assert.deepEqual([meta('stop1').status, meta('day2').status], ['paused', 'done']);
});

test('tick: cancelled before a merged branch is marked done', () => {
  git('branch', '-f', 'atelier/merged');
  card('merged', 'review', { branch: 'atelier/merged' });
  run(() => cancel('merged'));
  stays('merged');
});

test('tick: cancelled before the start, or while the runner is being launched', () => {
  card('go1', 'queued');
  run(() => cancel('go1'));
  stays('go1');
  assert.deepEqual(started, []);
  card('go2', 'queued');
  run(() => {}, id => { cancel(id); return process.pid; });
  stays('go2');
});

const env = extra => ({ ...process.env, ATELIER_HOME: HOME, ATELIER_NO_TICK: '1', ATELIER_ROLE: '', ...extra });
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { env: env(), encoding: 'utf8', windowsHide: true, timeout: 60_000 });
// The CLI's own tick (and a runner's) must not start anything here: hold its lock with this process's pid.
const holdTick = fn => async () => {
  fs.writeFileSync(paths.tickLock, String(process.pid));
  try { await fn(); } finally { fs.rmSync(paths.tickLock, { force: true }); }
};

test('closing a request never brings back the cancelled or stopped task that asked for it', async () => {
  for (const [id, status, reason] of [['par1', 'failed', WHY], ['par2', 'paused', 'stopped by the lead']]) {
    card(`${id}r`, 'requested', { requested_by: id });
    card(id, status, { reason, waits_on: `${id}r` });
    await holdTick(() => { const r = cli('close', `${id}r`, 'done by the lead'); assert.equal(r.status, 0, r.stderr); })();
    assert.equal(meta(`${id}r`).status, 'done');
    run();
    run();
    assert.deepEqual([meta(id).status, meta(id).reason], [status, reason], id);
  }
  assert.deepEqual(started, []);
});

test('a closed request does not start a task that also comes after a paused one', () => {
  card('req3', 'done', { requested_by: 'par3' });
  card('dep3', 'paused', { reason: 'for the lead: blocked' });
  card('par3', 'paused', { waits_on: 'req3,dep3', reason: 'waiting on request req3' });
  run();
  assert.equal(meta('par3').status, 'paused');
  assert.deepEqual(started, []);
  cards.update('dep3', { status: 'done', reason: '' });
  run();
  assert.deepEqual(started, ['par3']);
});

test('resume, answer, extend and stop refuse a cancelled task in plain words; retry brings it back', holdTick(() => {
  card('back', 'failed', { reason: WHY });
  for (const args of [['resume', 'back'], ['answer', 'back', 'go on'], ['extend', 'back'], ['stop', 'back']]) {
    const r = cli(...args);
    assert.notEqual(r.status, 0, args[0]);
    assert.match(r.stderr, /was cancelled.*atelier retry back/, args[0]);
    stays('back');
  }
  const r = cli('retry', 'back');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([meta('back').status, meta('back').reason], ['queued', undefined]);
}));

// A stand-in agent that changes its own card while it "works", then says it is done.
const agent = path.join(root, 'agent.mjs');
fs.writeFileSync(agent, `
import fs from 'node:fs';
import path from 'node:path';
const file = path.join(process.env.ATELIER_HOME, 'board', process.env.ATELIER_TASK + '.md');
const text = fs.readFileSync(file, 'utf8');
fs.writeFileSync(file, text.replace(/^status: .*$/m, 'status: ' + process.env.STAND_IN_STATUS).replace(/^reason: .*\\r?\\n/m, '').replace(/^---\\n/, '---\\nreason: ' + process.env.STAND_IN_REASON + '\\n'));
console.log(JSON.stringify({ type: 'result', result: 'ATELIER_STATUS: ' + process.env.STAND_IN_SAYS }));
`);

test('a runner never writes over a cancel, a stop or a close made while it works', holdTick(() => {
  for (const [id, status, reason, says] of [['run1', 'failed', WHY, 'DONE'], ['run2', 'failed', WHY, 'BLOCKED'], ['run3', 'paused', 'stopped by the lead', 'CONTINUE'], ['run4', 'done', 'closed by lead', 'DONE']]) {
    card(id, 'queued');
    const r = spawnSync(process.execPath, [CLI, 'run', id], { env: env({ ATELIER_CLAUDE: agent, STAND_IN_STATUS: status, STAND_IN_REASON: reason, STAND_IN_SAYS: says }), encoding: 'utf8', windowsHide: true, timeout: 90_000 });
    assert.equal(r.status, 0, r.stderr);
    const log = fs.readFileSync(path.join(runDir(id), 'runner.log'), 'utf8');
    assert.match(log, /iteration 1 done/, log);
    assert.deepEqual([meta(id).status, meta(id).reason, meta(id).pid], [status, reason, undefined], log);
    assert.deepEqual(typesOf(id).filter(t => ['done', 'failed', 'paused', 'review', 'needs-you'].includes(t)), []);
  }
}));

// jxby: the dead runner's lock can't be cleared for a few seconds, because another process holds the clearing guard.
// The runner says on stderr when it first finds the guard held, and the 3 s count from then: counted from the spawn,
// a slow start on a busy PC could find the guard already gone and have nothing to wait out.
const REFUSED = path.join(root, 'refused.mjs');
fs.writeFileSync(REFUSED, `
import fs from 'node:fs';
import module from 'node:module';
const mkdir = fs.mkdirSync;
let said = false;
fs.mkdirSync = function (p, ...rest) {
  try { return mkdir.call(this, p, ...rest); } catch (e) {
    if (!said && String(p).endsWith('runner.lock.clearing')) { said = true; process.stderr.write('guard held\\n'); }
    throw e;
  }
};
module.syncBuiltinESMExports();
`);

test('a new runner waits out a dead runner\'s briefly held lock instead of leaving the task stranded', holdTick(async () => {
  card('held', 'running', { iterations: 1 });
  const lock = lockFile('held');
  fs.writeFileSync(lock, String(gonePid()));
  fs.mkdirSync(`${lock}.clearing`);
  const child = spawn(process.execPath, ['--import', pathToFileURL(REFUSED).href, CLI, 'run', 'held'], { env: env({ ATELIER_CLAUDE: path.join(root, 'no-such-claude') }), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '', release;
  child.stderr.on('data', d => { err += d; if (!release && err.includes('guard held')) release = setTimeout(() => fs.rmSync(`${lock}.clearing`, { recursive: true, force: true }), 3000); });
  const code = await new Promise(r => child.on('close', r));
  clearTimeout(release);
  assert.ok(release, `the runner found the clearing guard held (exit ${code})\n${err}`);
  assert.ok(typesOf('held').includes('started'), `the runner took the lock and started the task (exit ${code})\n${err}`);
}));

// `land` runs the full tests for minutes, then wrote `done` or a failure reason without looking again.
test('land: a cancelled task is not landed, and a cancel made while its tests run stands', () => {
  project.save({ ...project.init('beta'), base: 'main', autonomy: 'merge' });
  const script = path.join(root, 'cancel-mid-check.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs';
const [file, code] = process.argv.slice(2);
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^status: .*$/m, 'status: failed').replace(/^reason: .*\\r?\\n/m, '').replace(/^---\\r?\\n/, '---\\nreason: ${WHY}\\n'));
process.exit(Number(code));
`);
  const tip = () => spawnSync('git', ['rev-parse', 'main'], { cwd: repo, encoding: 'utf8', windowsHide: true }).stdout.trim();
  const land = id => spawnSync(process.execPath, [CLI, 'land', id], { env: env(), encoding: 'utf8', windowsHide: true, timeout: 90_000 });
  for (const [id, code] of [['land1', 0], ['land2', 1]]) {
    const branch = `atelier/${id}`;
    git('checkout', '-q', '-b', branch);
    git('commit', '-q', '--allow-empty', '-m', id);
    git('checkout', '-q', 'main');
    card(id, 'review', { project: 'beta', branch, check: `node "${script}" "${cards.cardPath(id)}" ${code}` });
    const before = tip();
    const r = land(id);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /was cancelled.*nothing was brought in/);
    stays(id);
    assert.equal(tip(), before);
    assert.ok(!meta(id).landing);
    // Asked again, it refuses before running anything.
    const again = land(id);
    assert.match(again.stderr, /was cancelled, so it stays cancelled/);
    assert.equal(tip(), before);
  }
});
