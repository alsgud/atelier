// The Effectiveness page's figures: outcomes, cost and the owner's involvement, week by week, from known records.
//   node --test test/effectiveness.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-effect-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const eff = await import('../lib/effectiveness.mjs');
const { paths } = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const DAY = 86_400_000, NOW = Date.parse('2026-12-19T12:00:00Z');
const ago = d => new Date(NOW - d * DAY).toISOString();
let n = 0;
// Written directly: cards.save stamps `updated` with the real time.
const task = (daysAgo, meta) => fs.writeFileSync(cards.cardPath(`t${n + 1}`), cards.serialize({ meta: { id: `t${++n}`, title: 'x', repo: root, base: 'main', where: 'local', autonomy: 'merge', iterations: 10, hours: 3, priority: 3, project: 'p', created: ago(daysAgo + 0.25), updated: ago(daysAgo), ...meta }, body: '' }));

test('setup', () => {
  project.init('p', { roster: 'team', trust: 'strict' });
  // Last week: three landed (one after two review rounds), one cancelled; the lead's own request task doesn't count.
  task(1, { status: 'done', role: 'frontend', model: 'claude-opus-5-5', cost_usd: 6, review_rounds: 1, iteration: 2 });
  task(2, { status: 'done', role: 'frontend', model: 'claude-opus-5-5', cost_usd: 6, review_rounds: 2, iteration: 4 });
  task(3, { status: 'done', role: 'backend', model: 'sonnet', cost_usd: 3, review_rounds: 0, iteration: 1 });
  task(3, { status: 'failed', role: 'backend', model: 'sonnet', cost_usd: 5, reason: 'cancelled by the lead', iteration: 5 });
  task(1, { status: 'done', role: 'lead', reason: 'answered' });
  // The week before: one landed.
  task(9, { status: 'done', role: 'designer', model: 'claude-fable-5-2', cost_usd: 20, review_rounds: 1, iteration: 1 });
  // Asks: two for the owner last week, answered after 10 and 30 minutes.
  fs.writeFileSync(path.join(project.dir('p'), 'asks.json'), JSON.stringify([
    { id: 'A-1', kind: 'approval', at: ago(2), from: 'lead', status: 'answered', answer: { at: new Date(Date.parse(ago(2)) + 10 * 60e3).toISOString() } },
    { id: 'A-2', kind: 'question', at: ago(1), from: 'lead', status: 'answered', answer: { at: new Date(Date.parse(ago(1)) + 30 * 60e3).toISOString() } },
  ]));
  fs.writeFileSync(path.join(project.dir('p'), 'lead-usage.json'), JSON.stringify({ days: { [ago(2).slice(0, 10)]: { sessions: { s: { cost: 5 } } } } }));
  fs.writeFileSync(paths.events, [
    { ts: ago(2), id: 't4', type: 'stalled', msg: '' }, { ts: ago(1), id: 'p', type: 'overrule', msg: '' },
    { ts: ago(1), id: 'p', type: 'lead', msg: 'lead restarted fresh' },
  ].map(e => JSON.stringify(e)).join('\n') + '\n');
});

test('outcomes, cost and speed for last week', () => {
  const r = eff.report({ project: 'p', weeks: 2, now: NOW });
  const last = k => r.series[k][1], prev = k => r.series[k][0];
  assert.equal(last('finished'), 4, 'the lead’s request task is left out');
  assert.equal(last('landRate'), 75);
  assert.equal(last('firstPass'), 67, 'two of three landed with at most one review round');
  assert.equal(last('cancelled'), 1);
  assert.equal(last('spend'), 20);
  assert.equal(last('perLanded'), 6.67);
  assert.equal(last('wasted'), 5);
  assert.equal(last('hoursToLand'), 6);
  assert.equal(last('roundsUsed'), 30);
  assert.equal(prev('finished'), 1);
});

test('the owner’s involvement, the lead and events', () => {
  const r = eff.report({ project: 'p', weeks: 2, now: NOW + 1 });
  const last = k => r.series[k][1];
  assert.equal(last('asks'), 2);
  assert.equal(last('answerMin'), 20);
  assert.equal(last('asksPerLanded'), 0.7);
  assert.equal(last('leadShare'), 20, '$5 of lead spend against $20 of task spend');
  assert.equal(last('stalled'), 1);
  assert.equal(last('overrules'), 1);
  assert.equal(last('restarts'), 1);
});

test('split by model', () => {
  const r = eff.report({ project: 'p', weeks: 2, now: NOW + 2 });
  const by = Object.fromEntries(r.byModel.map(x => [x.name, x]));
  assert.equal(by['Opus 5.5'].landed, 2);
  assert.equal(by['Opus 5.5'].perLanded, 6);
  assert.equal(by.Sonnet.landRate, 50);
  assert.equal(by['Fable 5.2'].finished, 1);
  assert.equal(eff.family('sonnet[1m]'), 'Sonnet');
});

test('history: one saved line a day per scope, past weeks backfilled once, and cancel reasons counted', () => {
  task(1.5, { status: 'failed', role: 'backend', reason: 'cancelled by the lead (superseded)', cancel_why: 'superseded', iteration: 0, cost_usd: 0 });
  const first = eff.save({ now: NOW, backfill: 4 });
  assert.ok(first >= 2, 'today for all projects and for p, plus past weeks');
  assert.equal(eff.save({ now: NOW, backfill: 4 }), 0, 'nothing more the same day');
  const h = eff.history();
  assert.ok(h.some(x => x.kind === 'day' && x.date === '2026-12-19' && x.values.finished >= 4 && x.byModel));
  assert.ok(eff.history({ project: 'p' }).length >= 1);
  assert.equal(eff.save({ now: NOW + DAY, backfill: 4 }), 2, 'next day: one line for all, one for p, no second backfill');
  const r = eff.report({ project: 'p', now: NOW + 2 * 60_000 });
  const sup = r.cancels.find(c => c.why === 'superseded');
  assert.equal(sup.n, 1); assert.equal(sup.unstarted, 1);
  assert.ok(r.saved.lines >= 2);
});
