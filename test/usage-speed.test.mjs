// usage.runs() keeps a finished task's runs between dashboard builds while its run folder stands still, and checks
// only logs that have no result line yet (tebf, R6-A): every build used to list every task's run folder and check
// every log in it. Covers: runs and the spend built on them (budget.total, budget.today, usage.today) are the same
// in a build, in the next build and read plainly; a second build really skips the checks; kept runs refresh when a
// log is added or removed, when an unfinished log gets its result, and when a task is reopened.
// Runs in a throwaway ATELIER_HOME.
//   node --test test/usage-speed.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-usage-speed-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const budget = await import('../lib/budget.mjs');
const usage = await import('../lib/usage.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const logText = cost => {
  const u = { input_tokens: 1000, output_tokens: 0 };
  const lines = [{ type: 'assistant', message: { id: 'm1', model: 'opus', usage: u } }];
  if (cost !== null) lines.push({ type: 'result', usage: u, total_cost_usd: cost, duration_ms: 60000 });
  return lines.map(l => JSON.stringify(l)).join('\n') + '\n';
};
// Runs are kept only once a finished task's logs have been still for ten minutes, so the fixture's logs are older.
const MIN = 60_000;
const run = (id, name, cost, { daysAgo = 0, minAgo = 15 } = {}) => {
  const f = path.join(root, 'runs', id, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, logText(cost));
  const at = new Date(Date.now() - daysAgo * 24 * 3600_000 - minAgo * MIN);
  fs.utimesSync(f, at, at);
  return f;
};
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, status, project: 'p', role: 'backend', created: '2026-01-01T00:00:00Z', ...extra }, body: 'x' });

fs.mkdirSync(path.join(root, 'board'), { recursive: true });
project.init('p');
project.init('q');
card('donea', 'done');
run('donea', 'iter-01.jsonl', 1.25);
run('donea', 'review-01.jsonl', 0.5);
run('donea', 'iter-00.jsonl', 4, { daysAgo: 3 });
fs.writeFileSync(path.join(root, 'runs', 'donea', 'PROGRESS.md'), 'notes');
card('cut', 'failed');                      // finished, but its last run was cut short: no result line
run('cut', 'iter-01.jsonl', 0.75);
run('cut', 'iter-02.jsonl', null);
card('live', 'running', { iteration: 2 });
run('live', 'iter-01.jsonl', 2);
run('live', 'iter-02.jsonl', null);         // live: 1,000 tokens at the task's own $2 per 1,000
card('norun', 'done');                      // finished without a run folder
card('wait', 'queued');
card('other', 'done', { project: 'q' });
run('other', 'iter-01.jsonl', 3);
const IDS = ['donea', 'cut', 'live', 'norun', 'wait', 'other', 'nocard'];
run('nocard', 'iter-01.jsonl', 5);          // a run folder whose card is gone

// Every figure the change touches, as one plain value.
const figures = () => ({
  runs: Object.fromEntries(IDS.map(id => [id, usage.runs(id)])),
  total: { p: budget.total('p'), q: budget.total('q') },
  today: { p: budget.today('p'), q: budget.today('q') },
  usageToday: usage.today(),
  forTask: usage.forTask(cards.load('donea').meta),
});
// Outside cards.hold() nothing is kept between calls: figures() alone is the plain read to compare with.
const build = () => cards.hold(figures);

test('runs and spend are the same in a build, in the next build, and read plainly', () => {
  const plain = figures();
  assert.equal(plain.total.p.tasks, 1.25 + 0.5 + 4 + 0.75 + 2 + 2, 'the fixture adds up: finished runs plus the live estimate');
  assert.equal(plain.total.p.tasks - budget.today('p').tasks >= 4, true, 'the three-day-old run is not today\'s');
  assert.deepEqual(plain.runs.donea.map(r => r.file), ['iter-00.jsonl', 'iter-01.jsonl', 'review-01.jsonl']);
  assert.deepEqual(build(), plain, 'first build');
  assert.deepEqual(build(), plain, 'second build, from kept runs');
  assert.deepEqual(figures(), plain);
});

test('each caller gets its own copy of kept runs', () => {
  build();
  cards.hold(() => {
    usage.runs('donea')[0].cost = 99;
    assert.equal(usage.runs('donea')[0].cost, 4);
  });
  assert.equal(build().runs.donea[0].cost, 4);
});

test('a second build does not list a finished task\'s folder or check its finished logs again', () => {
  build();
  const rel = p => path.relative(path.join(root, 'runs'), String(p)).replace(/\\/g, '/');
  const stat = fs.statSync, readdir = fs.readdirSync, checked = new Set(), listed = new Set();
  fs.statSync = (p, ...rest) => { if (String(p).endsWith('.jsonl')) checked.add(rel(p)); return stat(p, ...rest); };
  fs.readdirSync = (p, ...rest) => { if (String(p).startsWith(path.join(root, 'runs'))) listed.add(rel(p)); return readdir(p, ...rest); };
  try { build(); } finally { fs.statSync = stat; fs.readdirSync = readdir; }
  // Tasks that aren't finished are read as ever; of the finished ones, only the log with no result line is checked.
  assert.deepEqual([...checked].sort(), ['cut/iter-02.jsonl', 'live/iter-01.jsonl', 'live/iter-02.jsonl', 'nocard/iter-01.jsonl']);
  assert.deepEqual([...listed].sort(), ['live', 'nocard', 'wait']);
});

test('kept runs refresh when a log is added to a finished task, and when one is removed', () => {
  const before = build();
  run('donea', 'review-02.jsonl', 0.4);
  const added = build();
  assert.deepEqual(added.runs.donea.map(r => r.file), ['iter-00.jsonl', 'iter-01.jsonl', 'review-01.jsonl', 'review-02.jsonl']);
  assert.equal(added.total.p.tasks, Number((before.total.p.tasks + 0.4).toFixed(2)));
  assert.deepEqual(added, figures());
  fs.rmSync(path.join(root, 'runs', 'donea', 'review-02.jsonl'));
  assert.deepEqual(build(), before);
});

test('a finished task\'s log without a result is read again when it gets one', () => {
  assert.equal(build().runs.cut[1].done, false);
  run('cut', 'iter-02.jsonl', 0.3); // written in place: the folder's time stands still
  const got = build();
  assert.equal(got.runs.cut[1].done, true);
  assert.equal(got.runs.cut[1].cost, 0.3);
  assert.deepEqual(got, figures());
});

test('a reopened task is read afresh, so a log it rewrites shows when it finishes again', () => {
  build();
  cards.update('donea', { status: 'running' });
  run('donea', 'iter-01.jsonl', 9);
  assert.equal(build().runs.donea.find(r => r.file === 'iter-01.jsonl').cost, 9, 'while it runs');
  cards.update('donea', { status: 'done' });
  const got = build();
  assert.equal(got.runs.donea.find(r => r.file === 'iter-01.jsonl').cost, 9);
  assert.deepEqual(got, figures());
});

test('runs are not kept while a finished task\'s logs are still fresh: an agent winding down may yet write to them', () => {
  card('fresh', 'done');
  run('fresh', 'iter-01.jsonl', 1, { minAgo: 0 });
  assert.equal(build().runs.donea.length, 3);
  assert.equal(cards.hold(() => usage.runs('fresh'))[0].cost, 1);
  fs.writeFileSync(path.join(root, 'runs', 'fresh', 'iter-01.jsonl'), logText(1) + logText(2.5)); // more after its result line
  assert.equal(cards.hold(() => usage.runs('fresh'))[0].cost, 2.5);
  run('fresh', 'iter-01.jsonl', 2.5); // now long still: kept from here on
  cards.hold(() => usage.runs('fresh'));
  const stat = fs.statSync; let checks = 0;
  fs.statSync = (p, ...rest) => { if (String(p).endsWith('.jsonl')) checks++; return stat(p, ...rest); };
  try { assert.equal(cards.hold(() => usage.runs('fresh'))[0].cost, 2.5); } finally { fs.statSync = stat; }
  assert.equal(checks, 0);
});
