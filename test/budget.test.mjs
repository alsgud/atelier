// What a project has spent and may spend (lib/budget.mjs), which the dashboard, the CLI and Tuesday's connector all
// show. One status call reads inside cards.hold(), where the project file and the audit logs are read once instead of
// once per task or per total: the figures must be the same either way, and nothing may be remembered after the call.
// Runs in a throwaway ATELIER_HOME.
//   node --test test/budget.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-budget-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const budget = await import('../lib/budget.mjs');
const metrics = await import('../lib/metrics.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const run = (id, name, cost, { daysAgo = 0 } = {}) => {
  const usage = { input_tokens: 1000, output_tokens: 0 };
  const lines = [{ type: 'assistant', message: { id: name, model: 'opus', usage } }];
  if (cost !== null) lines.push({ type: 'result', usage, total_cost_usd: cost, duration_ms: 60000 });
  const f = write(path.join('runs', id, name), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  if (daysAgo) { const at = new Date(Date.now() - daysAgo * 24 * 3600_000); fs.utimesSync(f, at, at); }
};
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, status, project: 'p', role: 'backend', created: '2026-01-01T00:00:00Z', ...extra }, body: 'x' });

fs.mkdirSync(path.join(root, 'board'), { recursive: true });
project.init('p');
project.save({ ...project.load('p'), budget: { task: 7, day: 50 } });
card('taska', 'done');
run('taska', 'iter-01.jsonl', 1.25);
run('taska', 'review-01.jsonl', 0.5);
run('taska', 'iter-00.jsonl', 4, { daysAgo: 3 });
card('taskb', 'running', { iteration: 2 });
run('taskb', 'iter-01.jsonl', 2);
run('taskb', 'iter-02.jsonl', null); // live: 1,000 tokens at the task's own $2 per 1,000
card('taskc', 'queued', { budget: 3 });
for (const id of ['taskd', 'taske', 'taskf']) card(id, 'queued');
const audit = cost => `{"type":"system"}\n{"type":"result","total_cost_usd":${cost}}\n`; // a real log has lines before its result
const now = new Date(), yesterday = new Date(Date.now() - 3 * 24 * 3600_000);
const day = d => { const m = new Date(d); m.setHours(0, 0, 0, 0); return m.toISOString().slice(0, 10); };
write('projects/p/lead-usage.json', JSON.stringify({ days: { [day(now)]: { sessions: { s: { cost: 0.75 } } }, [day(yesterday)]: { sessions: { t: { cost: 10 } } } } }));
write('projects/p/audits/2026-01-01/check.jsonl', audit(0.3));
const old = write('projects/p/audits/2026-01-02/check.jsonl', audit(0.2));
fs.utimesSync(old, yesterday, yesterday);

// What the figures were before anything was remembered, worked out by hand from the files above.
const TOTAL = { spent: 21, tasks: 9.75, lead: 10.75, audits: 0.5 };
const TODAY = { spent: 6.8, tasks: 5.75, lead: 0.75, audits: 0.3, limit: 50, over: false };
const LIMITS = { taska: 7, taskb: 7, taskc: 3, taskd: 7, taske: 7, taskf: 7 };
const figures = () => ({
  total: budget.total('p'), today: budget.today('p'),
  limits: Object.fromEntries(cards.all().map(c => [c.meta.id, budget.taskLimit(c.meta)])),
  spend: Object.fromEntries(cards.all().map(c => [c.meta.id, budget.taskSpend(c.meta)])),
});

// Every file or folder asked for while fn runs.
function asked(fn) {
  const seen = [], real = {};
  for (const n of ['readFileSync', 'readdirSync', 'statSync', 'existsSync']) {
    real[n] = fs[n];
    fs[n] = (p, ...r) => { seen.push(`${n} ${String(p).slice(root.length + 1).replace(/\\/g, '/')}`); return real[n](p, ...r); };
  }
  try { fn(); } finally { Object.assign(fs, real); }
  return seen;
}

test('totals are the same read plainly, inside one call, and as they were before', () => {
  for (const f of [figures(), cards.hold(figures), cards.hold(() => { figures(); return figures(); })]) {
    assert.deepEqual(f.total, TOTAL);
    assert.deepEqual(f.today, TODAY);
    assert.deepEqual(f.limits, LIMITS);
    assert.equal(f.spend.taska, 5.75);
    assert.equal(f.spend.taskb, 4);
  }
});

test('the project status gives the same money and limits inside one call as outside', () => {
  const pick = s => ({ budget: s.budget, metrics: s.metrics, tasks: s.tasks.map(t => [t.id, t.cost, t.liveCost, t.budget]) });
  assert.deepEqual(pick(cards.hold(() => metrics.status('p'))), pick(metrics.status('p')));
});

test('one call reads the project file once for all its task limits, and each audit log folder once', () => {
  const metas = cards.all().map(c => c.meta);
  const seen = asked(() => cards.hold(() => { for (const m of metas) budget.taskLimit(m); budget.total('p'); budget.today('p'); budget.total('p'); }));
  assert.equal(seen.filter(s => s === 'readFileSync projects/p.json').length, 1);
  assert.equal(seen.filter(s => s === 'readdirSync projects/p/audits').length, 1);
  assert.equal(seen.filter(s => s === 'statSync projects/p/audits/2026-01-01/check.jsonl').length, 1);
});

test('nothing is kept after the call: a new limit and a new audit show on the next one', () => {
  cards.hold(() => { budget.today('p'); budget.limits('p'); });
  project.save({ ...project.load('p'), budget: { task: 8, day: 5 } });
  write('projects/p/audits/2026-01-03/check.jsonl', audit(1));
  cards.hold(() => {
    assert.deepEqual(budget.limits('p'), { task: 8, day: 5 });
    assert.equal(budget.today('p').spent, 7.8);
    assert.equal(budget.today('p').over, true);
    budget.limits('p').day = 1000; // a caller's own copy
    assert.equal(budget.limits('p').day, 5);
  });
});
