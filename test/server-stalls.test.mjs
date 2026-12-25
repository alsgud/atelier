// The dashboard's thread must not be held by jobs that walk thousands of files (jcqw): with 3,200 cards the window
// watcher's read of every card, every 15 s, held every request back for up to 4 s, and dating 2,900 run folders did
// the same at start. Guarded by counting what is read and how often the thread is given back, never by a clock.
// Everything runs in a throwaway ATELIER_HOME; the process ids in its cards can't exist, and no window is touched.
//   node --test test/server-stalls.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-stalls-'));
const HOME = process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
for (const k of Object.keys(process.env)) if (/^ATELIER_(AGENT|TASK|ROLE|PROJECT|ROOT|FILES|ITER|RUN_DIR|VIEW)/.test(k)) delete process.env[k];
const BOARD = path.join(HOME, 'board'), RUNS = path.join(HOME, 'runs');
fs.mkdirSync(BOARD, { recursive: true });
fs.writeFileSync(path.join(HOME, 'repos.json'), '{}');

const screen = await import('../lib/screen.mjs');
const cards = await import('../lib/card.mjs');
const dashboard = await import('../lib/dashboard.mjs');

after(async () => {
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(r => setTimeout(r, 100))) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch { /* a reads worker is still in it */ }
  }
});

const card = (id, meta) => cards.save({ meta: { id, title: 'Some work', project: 'app', created: '2026-12-01T00:00:00Z', ...meta }, body: 'A brief.' });
const CARDS = screen.BATCH * 6;
for (let i = 0; i < CARDS - 3; i++) card(`d${i}`, { status: 'done' });
// Far past any pid Windows or Linux hands out.
card('run1', { status: 'running', pid: 999999991 });
card('run2', { status: 'running', pid: 999999995 });
card('wait', { status: 'queued' });

// Calls to the named fs functions on paths under dir, while fn runs.
async function counting(obj, names, dir, fn) {
  const real = names.map(n => obj[n]), seen = Object.fromEntries(names.map(n => [n, 0]));
  names.forEach((n, i) => { obj[n] = (p, ...rest) => { if (String(p).startsWith(dir)) seen[n]++; return real[i].call(obj, p, ...rest); }; });
  try { return { value: await fn(), seen }; } finally { names.forEach((n, i) => { obj[n] = real[i]; }); }
}
const running = list => list.map(m => m.id).sort();
// The watcher's read of the board, with every way of reading a card counted, and the event loop's turns during it.
async function round() {
  let turns = 0, going = true;
  const turn = () => { if (going) { turns++; setImmediate(turn); } };
  setImmediate(turn);
  const sync = await counting(fs, ['readFileSync', 'statSync', 'readdirSync'], BOARD, () => counting(fs.promises, ['readFile'], BOARD, () => screen.runningTasks()));
  going = false;
  return { ids: running(sync.value.value), read: sync.value.seen.readFile, sync: sync.seen, turns };
}

test('the window watcher never reads the board in one go, and reads again only what changed', async () => {
  const first = await round();
  assert.deepEqual(first.ids, ['run1', 'run2'], 'running tasks with a process, and no others');
  assert.equal(first.read, CARDS);
  assert.deepEqual(first.sync, { readFileSync: 0, statSync: 0, readdirSync: 0 }, 'nothing read on the thread itself');
  assert.ok(first.turns >= CARDS / screen.BATCH, `the thread was given back between batches (${first.turns} turns)`);

  const second = await round();
  assert.deepEqual([second.ids, second.read], [['run1', 'run2'], 0], 'nothing changed, so nothing is read');
  assert.ok(second.turns >= CARDS / screen.BATCH);
});

test('the window watcher still finds every running task as the board changes', async () => {
  cards.update('wait', { status: 'running', pid: 999999999 });
  cards.update('run1', { status: 'done' });
  const started = await round();
  assert.deepEqual([started.ids, started.read], [['run2', 'wait'], 2]);

  fs.rmSync(cards.cardPath('run2'));
  assert.deepEqual((await round()).ids, ['wait'], 'a card that has gone is forgotten');

  fs.writeFileSync(cards.cardPath('wait'), 'half a ca');
  assert.deepEqual((await round()).ids, ['wait'], 'a torn card goes by what it last said');
});

test('starting the dashboard does not date the run folders on its thread', async () => {
  const folders = screen.BATCH * 3;
  for (let i = 0; i < folders; i++) fs.mkdirSync(path.join(RUNS, `r${i}`), { recursive: true });
  const port = await freePair(), log = console.log;
  let server, dated = 0;
  const realStat = fs.promises.stat;
  fs.promises.stat = (p, ...rest) => { if (String(p).startsWith(RUNS)) dated++; return realStat.call(fs.promises, p, ...rest); };
  try {
    console.log = () => {};
    const sync = await counting(fs, ['statSync', 'readdirSync'], RUNS, async () => {
      server = dashboard.serve({ port, tailscale: false });
      await started(server);
      for (const end = Date.now() + 30_000; dated < folders && Date.now() < end;) await new Promise(r => setTimeout(r, 20));
    });
    assert.deepEqual(sync.seen, { statSync: 0, readdirSync: 0 });
    assert.equal(dated, folders, 'every run folder is still looked at, so task pages are warmed');
  } finally {
    console.log = log;
    fs.promises.stat = realStat;
    server?.closeAllConnections?.();
    if (server) await new Promise(r => server.close(r));
  }
});
