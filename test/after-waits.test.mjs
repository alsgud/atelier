// A task made with --after starts only when every task it waits on is done, whichever way it gets back in the queue
// (C-40; g6ex started while one was paused): answer, extend, resume, retry, the daily budget, a dead runner, an
// approval, a plain tick and a direct `run`, from the CLI and from a lead's drop. One that was cancelled or failed
// leaves it waiting and the lead is told once. Throwaway ATELIER_HOME; the tick starts nothing (its `start` is
// replaced) and no agent runs.
//   node --test test/after-waits.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-after-')));
const HOME = path.join(root, 'home');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_ROLE = '';

const { paths, writeJson, ensureHome, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
const ingest = await import('../lib/ingest.mjs');
const { tick, resumeDeadOnce, extendOnce } = await import('../lib/tick.mjs');

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const repo = path.join(root, 'repo');
const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
ensureHome();
fs.mkdirSync(repo);
git('init', '-q', '-b', 'main');
git('config', 'user.email', 'test@example.invalid');
git('config', 'user.name', 'test');
git('commit', '-q', '--allow-empty', '-m', 'base');
git('branch', 'atelier/b');
project.save({ ...project.init('alpha'), base: 'main' });
writeJson(paths.config, { pace: { enabled: false }, maxParallel: 3 });

const OLD = new Date(Date.now() - 10 * 60_000).toISOString();
const meta = id => cards.load(id).meta;
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status, project: 'alpha', repo, base: 'main', where: 'local', autonomy: 'branch', check: 'node -e ""', iteration: 0, iterations: 3, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
// The task under test, made to come after `dep`.
const waiter = (status, extra = {}) => card('bbbb', status, { waits_on: 'aaaa', ...extra });
const isWaiting = why => assert.deepEqual([meta('bbbb').status, meta('bbbb').reason], ['paused', 'waiting for aaaa to be done'], why);
const told = () => events.read({ sinceMin: 5 }).filter(e => e.id === 'bbbb' && e.type === 'needs-lead');
const started = [];
const run = () => tick({ quiet: true, start: id => { started.push(id); return process.pid; } });
const env = () => ({ ...process.env, ATELIER_HOME: HOME, ATELIER_NO_TICK: '1', ATELIER_ROLE: '' });
const cli = (...args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { env: env(), encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

beforeEach(() => {
  started.length = 0;
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
  fs.rmSync(path.join(HOME, 'events.jsonl'), { force: true });
  fs.rmSync(paths.tickLock, { force: true });
});
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a detached tick may still hold a file */ } });

for (const [name, status, extra, args] of [
  ['answer', 'needs-you', {}, ['answer', 'bbbb', 'yes']],
  ['extend', 'stalled', {}, ['extend', 'bbbb']],
  ['resume', 'paused', { reason: 'stopped by the lead' }, ['resume', 'bbbb']],
  ['retry', 'failed', { reason: 'cancelled by the lead (replanned)' }, ['retry', 'bbbb']],
]) {
  test(`${name}: back to waiting while what it comes after isn't done`, () => {
    fs.writeFileSync(paths.tickLock, String(process.pid)); // the command's own tick would tidy up after it
    for (const dep of ['queued', 'paused', 'running']) {
      card('aaaa', dep);
      waiter(status, extra);
      assert.match(cli(...args), /waiting for aaaa to be done/, dep);
      isWaiting(dep);
    }
    card('aaaa', 'done');
    waiter(status, extra);
    cli(...args);
    assert.equal(meta('bbbb').status, 'queued');
  });
}

test('daily budget, dead runner and one-more-iteration: waiting, not queued', () => {
  card('aaaa', 'paused', { reason: 'for the lead: blocked' });
  waiter('paused', { reason: 'daily budget: alpha has spent $1 of $1 today' });
  run();
  isWaiting('budget');
  waiter('running', { pid: 999999, heartbeat: OLD });
  assert.equal(resumeDeadOnce(meta('bbbb')), true);
  isWaiting('dead runner');
  waiter('paused', { reason: 'for the lead: used all 3 iterations; check pass', branch: 'atelier/b', iter_started: OLD });
  assert.equal(extendOnce(meta('bbbb')), true);
  isWaiting('extension');
  assert.ok(!started.includes('bbbb'));
});

test('queued by any other path: the tick holds it, then starts it once everything is done', () => {
  card('aaaa', 'queued', { priority: 9 });
  card('cccc', 'done');
  waiter('queued', { waits_on: 'aaaa,cccc' });
  run();
  assert.equal(meta('bbbb').status, 'paused');
  assert.deepEqual(started, ['aaaa']);
  run();
  assert.equal(meta('bbbb').status, 'paused', 'its dependency is only running');
  cards.update('aaaa', { status: 'done', pid: '' });
  run();
  assert.deepEqual([meta('bbbb').status, meta('bbbb').waits_on], ['running', undefined]);
  assert.deepEqual(started, ['aaaa', 'bbbb']);
});

test('a runner started directly stands down while there is something to wait for', () => {
  fs.writeFileSync(paths.tickLock, String(process.pid));
  card('aaaa', 'paused');
  waiter('queued');
  cli('run', 'bbbb');
  isWaiting('run');
  assert.match(fs.readFileSync(path.join(runDir('bbbb'), 'runner.log'), 'utf8'), /waiting for aaaa/);
});

test('a cancelled or failed one leaves it waiting, and the lead is told once', () => {
  card('aaaa', 'failed', { reason: 'cancelled by the lead (replanned)' });
  waiter('paused', { reason: 'waiting for aaaa to be done' });
  run();
  run();
  run();
  isWaiting('cancelled dependency');
  assert.equal(told().length, 1);
  assert.match(told()[0].msg, /aaaa was cancelled or failed/);
  // Retried, then cancelled again: that is news again.
  cards.update('aaaa', { status: 'running', pid: process.pid, reason: '' });
  run();
  cards.update('aaaa', { status: 'failed', reason: 'PR closed', pid: '' });
  run();
  assert.equal(told().length, 2);
});

test('a task resumed past its own declined request is not held by it', () => {
  card('aaaa', 'failed', { requested_by: 'bbbb', reason: 'cancelled by the lead (wrong)' });
  waiter('paused', { reason: 'waiting on request aaaa', iteration: 2 });
  run();
  // The lead is pointed at resume, never at cancelling work already started.
  assert.equal(told().length, 1);
  assert.match(told()[0].msg, /request aaaa .*atelier resume bbbb$/);
  assert.doesNotMatch(told()[0].msg, /cancel this task|retry/i);
  fs.writeFileSync(paths.tickLock, String(process.pid)); // only now: a held lock makes run() above do nothing
  cli('resume', 'bbbb');
  assert.equal(meta('bbbb').status, 'queued');
});

test('a lead\'s drop: resume waits too, a cancelled task refuses it, and retry brings it back', () => {
  const out = path.join(root, 'agent', 'runs', 'lead-alpha', 'out');
  let n = 0;
  const drop = body => {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, `${++n}.json`), JSON.stringify({ v: 1, kind: 'card', task: 'bbbb', ...body }));
    return ingest.ingestRun(path.dirname(out))[0];
  };
  fs.writeFileSync(paths.tickLock, String(process.pid));
  card('aaaa', 'queued');
  waiter('paused', { reason: 'stopped by the lead' });
  assert.equal(drop({ action: 'resume' }).ok, true);
  isWaiting('drop resume');
  waiter('failed', { reason: 'cancelled by the lead (replanned)' });
  for (const action of ['resume', 'stop', 'extend']) assert.match(drop({ action }).reason, /was cancelled/, action);
  assert.equal(meta('bbbb').status, 'failed');
  const r = drop({ action: 'resume', retry: true });
  assert.equal(r.ok, true, r.reason);
  isWaiting('drop retry');
});
