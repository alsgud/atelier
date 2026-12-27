// Rounds need no dates (R-31, C-69): a round is proposed with what the owner wants and its cost, old rounds that
// carry dates still read and can still be approved, what a round's tasks used is counted in tokens too, and no
// message, event or command output says a target date. Runs in a throwaway ATELIER_HOME.
//   node --test test/checklist-dates.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-dates-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const checklist = await import('../lib/checklist.mjs');
const events = await import('../lib/events.mjs');
const cards = await import('../lib/card.mjs');
const inbox = await import('../lib/inbox.mjs');
const { versions } = await import('../lib/versions.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const BIN = fileURLToPath(new URL('../bin/atelier.mjs', import.meta.url));
const projects = path.join(process.env.ATELIER_HOME, 'projects');
const shot = path.join(root, 'shot.png');
fs.writeFileSync(shot, 'png');

// A project of its own for each test, so rounds never meet.
function project(alias, extra = {}) {
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, `${alias}.json`), JSON.stringify({ alias, ...extra }));
}
function card(id, meta) {
  fs.mkdirSync(path.dirname(cards.cardPath(id)), { recursive: true });
  cards.save({ meta: { id, title: id, status: 'running', ...meta }, body: '' });
}
// The command as someone at a terminal runs it: no task or role in the environment.
function atelier(...args) {
  const env = { ...process.env };
  for (const k of ['ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT', 'ATELIER_AGENT_ROOT', 'ATELIER_RUN']) delete env[k];
  return execFileSync(process.execPath, [BIN, ...args], { env, encoding: 'utf8', cwd: root });
}
const propose = (alias, more = {}) => checklist.propose(alias, { goal: 'Try it', items: ['One', 'Two', 'Three'], cost: 40, noResearch: 'small', ...more });
// No day anywhere, and none of the words that promise one.
const noDates = text => {
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}(?!T)/);
  assert.doesNotMatch(text, /\btarget\b|whole project|ready by|YYYY|--by\b|--finish\b/i);
};
const msgs = alias => events.read({ project: alias }).map(e => e.msg).join('\n');

test('a round needs no dates and stores none; dates that are given are ignored', () => {
  project('plain');
  const r = propose('plain');
  assert.equal(r.status, 'proposed');
  assert.ok(!('by' in r) && !('finish' in r));
  project('old-habits');
  // Past, more than 14 days away, out of order and not a day at all: none of it stops the round.
  for (const [by, finish] of [['2020-01-01', '2019-01-01'], ['2999-01-01', ''], ['next week', 'soon']]) {
    const x = propose('old-habits', { by, finish });
    assert.ok(!('by' in x) && !('finish' in x));
    checklist.withdraw('old-habits');
  }
  assert.throws(() => propose('old-habits', { cost: 0 }), /--cost/);
  assert.throws(() => propose('old-habits', { items: 'a b c d e f g h'.split(' ') }), /at most 7/);
});

test('the command says once that dates are gone, and only when they were given', () => {
  project('said');
  const without = atelier('checklist', 'said', 'propose', 'Try it', '--items', 'One | Two', '--cost', '5', '--no-research', 'small');
  assert.match(without, /sent to the owner's Inbox/);
  assert.doesNotMatch(without, /dates/i);
  noDates(without);
  atelier('checklist', 'said', 'withdraw');
  const withThem = atelier('checklist', 'said', 'propose', 'Try it', '--items', 'One', '--by', '2020-01-01', '--finish', '2019-01-01', '--cost', '5', '--no-research', 'small');
  assert.equal(withThem.split('\n').filter(l => /dates/i.test(l)).length, 1);
  assert.match(withThem, /sent to the owner's Inbox/);
  noDates(withThem);
});

// A round exactly as it was stored before R-31.
const OLD = { n: 1, goal: 'Old goal', why: '', by: '2026-12-30', finish: '2027-02-01', cost: 40, noResearch: 'x', status: 'proposed', at: '2026-12-26T10:00:00.000Z',
  items: [{ id: 'C-1', text: 'First', status: 'open' }, { id: 'C-2', text: 'Second', status: 'open' }] };
const store = (alias, round) => {
  fs.mkdirSync(path.join(projects, alias), { recursive: true });
  fs.writeFileSync(path.join(projects, alias, 'checklist.json'), JSON.stringify([round]));
};

test('an old round with dates still reads, keeps its version, can be approved and worked to the end', () => {
  project('old');
  store('old', OLD);
  assert.equal(checklist.current('old').goal, 'Old goal');
  // The fingerprint an already open page holds (taken before the dates went).
  assert.equal(versions.round(checklist.forOwner('old').proposed), 'f45ec2f162b9f91d');
  noDates(atelier('checklist', 'old'));
  checklist.decide('old', 1, true, 'go');
  assert.equal(checklist.current('old').status, 'active');
  noDates(msgs('old'));
  checklist.checkFor('old', ['C-1']);
  noDates(atelier('checklist', 'old'));
  for (const id of ['C-1', 'C-2']) {
    checklist.ready('old', id, { how: 'open it', attach: [`${shot}=It working`] });
    checklist.judge('old', id, true);
  }
  assert.equal(checklist.rounds('old')[0].status, 'done');
  noDates(msgs('old'));
});

test('the round says what its tasks used in tokens and dollars, to the dashboard and on the command line', () => {
  project('used');
  propose('used', { items: ['One', 'Two', 'Three', 'Four'] });
  checklist.decide('used', 1, true);
  assert.equal(inbox.roundView('used', checklist.current('used')).tokens, 0);
  card('aaaa', { project: 'used', for: 'C-1', cost_usd: 2.5, tokens_total: 1_200_000, live_tokens: 34_000 });
  card('bbbb', { project: 'used', for: 'C-2,C-3', cost_usd: 1, tokens_total: 800_000, status: 'done' });
  card('cccc', { project: 'used', outside: 'small fix', cost_usd: 9, tokens_total: 5_000_000 }); // not the round's
  card('dddd', { project: 'elsewhere', for: 'C-1', cost_usd: 9, tokens_total: 5_000_000 });
  const view = inbox.roundView('used', checklist.current('used'));
  assert.deepEqual([view.tokens, view.spent], [2_034_000, 3.5]);

  checklist.ready('used', 'C-1', { how: 'open it', attach: [`${shot}=It working`] });
  checklist.judge('used', 'C-1', true);
  checklist.ready('used', 'C-2', { how: 'open it', attach: [`${shot}=It working`] });
  checklist.drop('used', 'C-4', 'never'); // no longer one of the round's lines
  const out = atelier('checklist', 'used');
  assert.match(out, /2 of 3 lines done \(1 accepted\), \$3\.50 of \$40 spent/);
  assert.match(out, /\$3\.50 of \$40 spent/);
  assert.match(out, /2,034,000 tokens/);
  noDates(out);
});

test('the round\'s one figure is the same whether used() reads the cards or is handed them', () => {
  const r = checklist.current('used');
  const handed = cards.all().map(c => c.meta); // every project's, as a caller might hand them over
  assert.deepEqual(checklist.used('used', r, handed), { spent: 3.5, tokens: 2_034_000 });
  assert.deepEqual(checklist.used('used', r), { spent: 3.5, tokens: 2_034_000 });
  const view = inbox.roundView('used', r);
  assert.deepEqual({ spent: view.spent, tokens: view.tokens }, checklist.used('used', r));
});

test('the approval event, the lead\'s start-up line and the hints say progress and spend, never a date', () => {
  project('lead-view', { gates: {}, trust: 'new' });
  fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'repos.json'), JSON.stringify({ 'lead-view': root }));
  assert.throws(() => checklist.checkFor('lead-view', ['C-1']), e => (noDates(e.message), /propose "<goal>" --items "a \| b" --cost/.test(e.message)));
  propose('lead-view', { by: '2999-01-01', finish: '2999-02-01' });
  checklist.decide('lead-view', 1, true);
  const approved = events.read({ project: 'lead-view' }).at(-1);
  assert.equal(approved.type, 'checklist-approved');
  assert.match(approved.msg, /0 of 3 lines done, \$0 of \$40 spent/);
  noDates(approved.msg);

  const start = JSON.parse(atelier('lead-context', 'lead-view')).hookSpecificOutput.additionalContext;
  const line = start.split('\n').find(l => l.startsWith('Current checklist'));
  assert.match(line, /round 1 \(active\), 0 of 3 lines done, \$0 of \$40 spent: Try it\./);
  noDates(line);

  assert.throws(() => atelier('checklist'), e => (noDates(e.stderr), /propose "<goal>" --items "a \| b \| c" --cost/.test(e.stderr)));
  project('none-yet');
  noDates(atelier('checklist', 'none-yet'));
});

test('the lead is not told to give dates', () => {
  const role = fs.readFileSync(new URL('../roles/lead.md', import.meta.url), 'utf8');
  const rounds = role.split('## Small rounds')[1].split('\n## ')[0];
  assert.doesNotMatch(rounds, /--by\b|--finish\b|YYYY|14 days|under a week|honest date|when it will be finished/);
  assert.match(rounds, /--cost <dollars>/);
  assert.doesNotMatch(role, /price and date|finish date|target date/);
});
