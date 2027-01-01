// What a task cost, and the limit that stops it, include tries that were cut off and rounds that were started again
// (lib/usage.mjs). Until r11 a run without its `result` counted as 0 once the task stopped, and of the several tries
// appended to one iter-NN.jsonl only the last `result` was read, so a task could pass its limit unseen.
// Made-up logs in a throwaway ATELIER_HOME; no agent starts (the runner's launch is replaced).
//   node --test test/true-cost.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-true-cost-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_ROLE = '';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_CLAUDE = path.join(root, 'no-such-claude');

const { paths, ensureHome, writeJson } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const project = await import('../lib/project.mjs');
const usage = await import('../lib/usage.mjs');
const budget = await import('../lib/budget.mjs');
const checklist = await import('../lib/checklist.mjs');
const metrics = await import('../lib/metrics.mjs');
const runner = await import('../lib/runner.mjs');
after(() => { runner.launchForTests(null); try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

ensureHome();
writeJson(paths.config, { pace: { enabled: false } });
const repo = path.join(root, 'repo');
fs.mkdirSync(repo);
const git = (...a) => assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0);
git('init', '-q', '-b', 'main'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'base');
fs.writeFileSync(paths.tickLock, String(process.pid)); // a runner's closing tick gives up at once
project.save({ ...project.init('p'), base: 'main', repo, roster: [], budget: { task: 100, day: 1000 } });

const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status, project: 'p', role: 'backend', repo, base: 'main', where: 'local', autonomy: 'branch', check: 'node -v', iteration: 0, iterations: 5, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
const status = (id, s) => cards.update(id, { status: s });

// Log lines as claude writes them: a message's usage, and the result that ends a session.
const HOUR = 3600_000;
const ago = ms => new Date(Date.now() - ms).toISOString();
const u = n => ({ input_tokens: n, output_tokens: 0 });
const msg = (session, id, tokens, at = ago(0)) => ({ type: 'assistant', session_id: session, timestamp: at, message: { id, model: 'opus', usage: u(tokens) } });
const result = (session, cost, tokens) => ({ type: 'result', session_id: session, usage: u(tokens), total_cost_usd: cost, duration_ms: 60000 });
function log(id, name, ...lines) {
  const f = path.join(paths.runs, id, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  return f;
}
// A finished try at $1 per 1,000 tokens, which is then the task's own rate for its cut-off ones.
const finished = (session, dollars, at) => [msg(session, `${session}-m`, dollars * 1000, at), result(session, dollars, dollars * 1000)];
const figures = id => { const m = cards.load(id).meta, t = usage.forTask(m); return { ...t, spend: budget.taskSpend(m) }; };

test('a run cut off before its result still counts once the task has stopped, marked as an estimate', () => {
  card('cut1', 'paused');
  log('cut1', 'iter-01.jsonl', ...finished('a', 2));
  log('cut1', 'iter-02.jsonl', msg('b', 'b1', 500), msg('b', 'b1', 1500), msg('b', 'b2', 500)); // b1 repeats as it grows
  const f = figures('cut1');
  assert.equal(f.spend, 4);
  assert.equal(f.cost, 4);
  assert.equal(f.tokens, 4000);
  assert.equal(f.liveCost, 0);
  assert.equal(f.estimated, true);
});

test('a round started again twice adds up every try, and none twice', () => {
  card('again', 'done');
  log('again', 'iter-01.jsonl', msg('a', 'a1', 1000)); // cut off
  log('again', 'iter-01.jsonl', ...finished('b', 2)); // ended by an error, say the internet
  // The third try has background work: one session, several results, its cost a running total.
  log('again', 'iter-01.jsonl', msg('c', 'c1', 3000), result('c', 3, 3000), msg('c', 'c2', 500), result('c', 3.5, 500));
  assert.equal(figures('again').spend, 6.5); // 1.00 cut off at $1 per 1,000 + 2 + 3.5
  assert.equal(figures('again').tokens, 6500);
  assert.equal(usage.runs('again').length, 1);
});

test('two sessions writing one log at once, a turn cut off after a result, and a restarted review all count', () => {
  card('mix', 'paused');
  log('mix', 'iter-01.jsonl', msg('a', 'a1', 1000), msg('b', 'b1', 2000), result('a', 1, 1000), result('b', 2, 2000), msg('a', 'a2', 250));
  log('mix', 'review-1.jsonl', msg('r', 'r1', 750));
  log('mix', 'review-1.jsonl', ...finished('s', 1));
  assert.equal(figures('mix').spend, 5);
});

test('a run in progress is counted once, and its money does not change when it stops', () => {
  card('live', 'running');
  log('live', 'iter-01.jsonl', msg('a', 'a1', 1000)); // cut off, then the same round again, now being written
  log('live', 'iter-01.jsonl', ...finished('b', 1), msg('c', 'c1', 3000));
  const running = figures('live');
  assert.equal(running.cost, 2);
  assert.equal(running.liveCost, 3);
  assert.equal(running.liveTokens, 3000);
  assert.equal(running.spend, 5);
  assert.equal(budget.total('p').tasks >= 5, true);
  status('live', 'paused');
  const stopped = figures('live');
  assert.deepEqual([stopped.spend, stopped.liveTokens, stopped.tokens], [5, 0, 5000]);
});

test('today holds only what ran today, even in one log with yesterday’s try', () => {
  project.save({ ...project.init('day'), budget: { task: 100, day: 50 } });
  card('days', 'paused', { project: 'day' });
  log('days', 'iter-01.jsonl', msg('a', 'a1', 40_000, ago(48 * HOUR))); // cut off two days ago
  log('days', 'iter-01.jsonl', ...finished('b', 2, ago(0)));
  assert.equal(budget.today('day').spent, 2);
  assert.equal(budget.total('day').spent, 42);
});

test('the runner stops a task at its limit because of a cut-off try', async () => {
  card('stop', 'queued', { budget: 3 });
  log('stop', 'iter-01.jsonl', msg('a', 'a1', 2000)); // cut off
  log('stop', 'iter-01.jsonl', ...finished('b', 1)); // the only part that used to count
  let started = 0;
  runner.launchForTests(async () => { started++; return { code: 0, result: { type: 'result', is_error: false, result: 'ATELIER_STATUS: CONTINUE', total_cost_usd: 0 }, tokens: 0, stderr: '' }; });
  await runner.run('stop');
  assert.equal(started, 0);
  assert.match(cards.load('stop').meta.reason, /reached its \$3 budget \(\$3\.00 spent\)/);
});

test('the task, its limit, its project page and its round show the same figure', () => {
  card('fig', 'paused', { for: 'C-1', cost_usd: '2.000', tokens_total: 2000 }); // the card never heard of the cut try
  log('fig', 'iter-01.jsonl', msg('a', 'a1', 1500));
  log('fig', 'iter-01.jsonl', ...finished('b', 2));
  const f = figures('fig'), round = { items: [{ id: 'C-1' }] };
  assert.equal(f.spend, 3.5);
  assert.deepEqual(checklist.used('p', round), { spent: 3.5, tokens: 3500 });
  assert.equal(metrics.status('p').tasks.find(t => t.id === 'fig').cost, 3.5);
});

test('a task whose logs are gone keeps the figure on its card in its round', () => {
  card('gone', 'done', { for: 'C-9', cost_usd: '4.250', tokens_total: 900 });
  assert.deepEqual(checklist.used('p', { items: [{ id: 'C-9' }] }), { spent: 4.25, tokens: 900 });
});

test('what an earlier Atelier remembered about a log is not trusted: it is read again', () => {
  card('old', 'done');
  const f = log('old', 'iter-01.jsonl', msg('a', 'a1', 1000), result('a', 1, 1000), msg('b', 'b1', 1000), result('b', 1, 1000));
  const st = fs.statSync(f);
  fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'run-usage.json'), JSON.stringify({ [f]: { key: `${st.size}:${st.mtimeMs}`, value: { done: true, cost: 1, tokens: 1000 } } }));
  // A fresh process, as after an update.
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const u = await import(${JSON.stringify(new URL('../lib/usage.mjs', import.meta.url).href)}); console.log(u.forTask({ id: 'old', status: 'done' }).cost)`], { env: process.env, encoding: 'utf8', windowsHide: true });
  assert.equal(r.stdout.trim(), '2', r.stderr);
});
