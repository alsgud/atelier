// The scheduler while the agents are held (request hem7): with an expired sign-in or a waiting switch-over, tick()
// starts no queued task and says why, and it finishes a switch-over itself once nothing runs. With agentAccount
// unset it schedules as before. Throwaway ATELIER_HOME; no runner or claude is started: the control case holds the
// task's runner lock, so tick() finds a runner already there instead of spawning one.
//   node --test test/tick.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-tick-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
// A tick with the account on publishes the agents' copies: without this it would copy the real claude.exe into temp.
process.env.ATELIER_CLAUDE = path.join(root, 'no-claude.exe');

const { paths, readJson, writeJson, ensureHome, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const inbox = await import('../lib/inbox.mjs');
const { tick } = await import('../lib/tick.mjs');

ensureHome();
const AGENT = path.join(root, 'agent');
const cfg = (extra = {}) => writeJson(paths.config, { agentRoot: AGENT, pace: { enabled: false }, maxParallel: 3, ...extra });
const card = (id, status) => cards.save({ meta: { id, title: `task ${id}`, status, pid: status === 'running' ? process.pid : '', iteration: 0, iterations: 3, hours: 1 }, body: '' });
const statusOf = id => cards.load(id).meta.status;
const fakeRunner = id => { fs.mkdirSync(runDir(id), { recursive: true }); fs.writeFileSync(path.join(runDir(id), 'runner.lock'), String(process.pid)); };

beforeEach(() => {
  fs.rmSync(inbox.SIGNIN_STATE, { force: true });
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  // Fresh stamps, so tick() doesn't start its own sync and effectiveness processes.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
});
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('an expired sign-in: queued tasks stay queued, and the change line says why', () => {
  cfg({ agentAccount: 'atelier-agent' });
  writeJson(inbox.SIGNIN_STATE, { since: new Date().toISOString(), task: 'x' });
  card('q1', 'queued');
  fakeRunner('q1');
  const res = tick({ quiet: true });
  assert.equal(statusOf('q1'), 'queued');
  assert.ok(res.changes.includes(inbox.agentHold()), res.changes.join('\n'));
});

test('a switch-over waits for the running task, then tick finishes it even with no runner left to', () => {
  cfg({ agentAccountPending: new Date().toISOString() });
  card('r1', 'running');
  card('q2', 'queued');
  fakeRunner('q2');
  let res = tick({ quiet: true });
  assert.equal(statusOf('q2'), 'queued');
  assert.ok(res.changes.includes(inbox.agentHold()), res.changes.join('\n'));
  assert.equal(readJson(paths.config, {}).agentAccount, undefined);

  cards.update('r1', { status: 'done', pid: '' });
  res = tick({ quiet: true });
  assert.equal(readJson(paths.config, {}).agentAccount, 'atelier-agent');
  assert.equal(readJson(paths.config, {}).agentAccountPending, undefined);
  assert.equal(statusOf('q2'), 'running');
});

test('tick starts no leftover-helper sweep from a throwaway home (it would judge this PC by a test board)', () => {
  cfg();
  fs.rmSync(path.join(paths.runs, 'reap.stamp'), { force: true });
  tick({ quiet: true });
  assert.equal(fs.existsSync(path.join(paths.runs, 'reap.stamp')), false);
});

test('agentAccount unset: a queued task is scheduled, whatever an old sign-in record says', () => {
  cfg();
  writeJson(inbox.SIGNIN_STATE, { since: new Date().toISOString(), task: 'x' });
  card('q3', 'queued');
  fakeRunner('q3');
  tick({ quiet: true });
  assert.equal(statusOf('q3'), 'running');
});
