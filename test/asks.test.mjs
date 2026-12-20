// What Tuesday is told about the lead's messages and about what waits on the owner (task 2u7n, audit findings F-27
// and F-28): asks.plainEvent() turns the events asks.mjs logs into plain sentences with no A-n ids, [kind] tags or
// pasted command output, while the events themselves stay as the lead and the dashboard read them; and
// mcp.decision() says in one sentence what each kind of Inbox item is deciding. Also plain stage words.
//   node --test test/asks.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-asks-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const asks = await import('../lib/asks.mjs');
const events = await import('../lib/events.mjs');
const mcp = await import('../lib/mcp.mjs');

const ALIAS = 'askp';
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const RAW = /\bA-\d+\b|\[(?:approval|question|feedback|update)\]|Runners still alive|q83g|full output|APPROVED/;

before(() => {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
});
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const logged = () => events.read({}).filter(e => ['ask', 'ask-answered', 'owner-note'].includes(e.type));
const told = () => logged().map(e => asks.plainEvent(e, asks.all(ALIAS)));

test('each event a message makes has a plain sentence, and the event itself is kept', () => {
  events.as('lead', () => asks.ask(ALIAS, { kind: 'approval', title: 'Close leftover programs', body: BODY, todo: 'Approve closing them', separate: true }));
  events.as('lead', () => asks.ask(ALIAS, { kind: 'question', title: 'Which sound?', body: BODY, todo: 'Pick one', separate: true }));
  events.as('owner', () => asks.answer(ALIAS, 'A-1', { verdict: 'approve', text: 'fine by me' }));
  events.as('owner', () => asks.answer(ALIAS, 'A-2', { text: 'the chime' }));
  events.as('owner', () => asks.note(ALIAS, 'Please look at the bell'));
  events.as('lead', () => asks.reply(ALIAS, 'A-2', 'Done, the chime it is', { tell: true }));
  events.as('lead', () => asks.withdraw(ALIAS, 'A-2'));

  assert.match(logged()[0].msg, /^A-1 \[approval\] Close leftover programs$/, 'the lead and the dashboard read the same event as before');
  assert.deepEqual(told(), [
    'The lead asked for your OK: “Close leftover programs”',
    'The lead asked you a question: “Which sound?”',
    'You approved “Close leftover programs”',
    'You answered “Which sound?”',
    'You sent the lead a note',
    'The lead replied about “Which sound?”',
    'The lead withdrew “Which sound?”',
  ]);
  for (const s of told()) assert.doesNotMatch(s, RAW);
});

test('a command\'s output is never read out, and old or orphaned events still read plainly', () => {
  const e = msg => ({ type: 'ask-answered', msg, project: ALIAS });
  const out = 'A-7 "Count the runners" APPROVED and ran: OK. Output: Runners still alive per task | q83g: 1 (full output: atelier asks askp --all)';
  assert.equal(asks.plainEvent(e(out)), 'You approved “Count the runners”, and its command ran fine');
  assert.equal(asks.plainEvent(e('A-7 "Count the runners" APPROVED and ran: FAILED (exit 1).')), 'You approved “Count the runners”, but its command failed');
  assert.equal(asks.plainEvent(e('A-8 "Ship it" NOT APPROVED: not yet')), 'You said no to “Ship it”');
  assert.equal(asks.plainEvent({ type: 'ask', msg: 'A-9 [update] The bell rings' }), 'The lead sent you an update: “The bell rings”');
  assert.equal(asks.plainEvent({ type: 'owner-note', msg: 'on A-9 "The bell rings": louder' }), 'You wrote back to the lead');
  assert.equal(asks.plainEvent({ type: 'started', msg: 'x' }), null, 'other events are not this module\'s');
});

test('every kind of waiting item says what is being decided, not only its title', () => {
  const d = mcp.decision;
  assert.equal(d({ kind: 'gate', phase: 'design', title: 'Approve design', detail: '## Summary\n**Three screens** for the inbox (AC-3). More detail.' }), 'Approve the design: Three screens for the inbox.');
  assert.equal(d({ kind: 'plan', title: 'Build the bell', brief: '# Task\n\n## Goal\n\nRing on every new item. Then more.\n\n## Notes\nx' }), 'Approve the plan “Build the bell”: Ring on every new item.');
  assert.equal(d({ kind: 'criterion', title: 'The bell rings', statement: 'The bell rings' }), 'Approve this outcome: The bell rings.');
  assert.equal(d({ kind: 'criteria', title: 'Approve 2 outcomes', statements: ['The bell rings.', 'It is quiet at night.'] }), 'Approve 2 outcomes: The bell rings; It is quiet at night.');
  assert.equal(d({ kind: 'owner-criterion', title: 'It feels calm' }), 'Say whether this is met: It feels calm.');
  assert.equal(d({ kind: 'ask', title: 'Sounds', ask: { todo: 'Pick the sound you want', body: BODY } }), 'Sounds: Pick the sound you want.');
  assert.equal(d({ kind: 'ask', title: 'The bell is in', ask: { todo: '', body: 'It rings on a new item. More.' } }), 'The bell is in: It rings on a new item.');
  assert.ok(d({ kind: 'gate', phase: 'spec', detail: 'word '.repeat(200) }).length <= 241);
});

test('a task is told by the dashboard\'s own stage words, never a try count', () => {
  const app = fs.readFileSync(path.join(PKG, 'dashboard', 'app.js'), 'utf8');
  assert.ok(app.includes(`const STAGES = [${mcp.STAGES.map(s => `'${s}'`).join(', ')}];`), 'the same words as dashboard/app.js');
  assert.equal(mcp.stageOf({ status: 'planned' }), 'Planning');
  assert.equal(mcp.stageOf({ status: 'running', iteration: '0' }), 'Building');
  assert.equal(mcp.stageOf({ status: 'running', reason: 'in review' }), 'Review');
  assert.equal(mcp.stageOf({ status: 'review' }), 'Review');
  assert.equal(mcp.stageOf({ status: 'review' }, { passed: true }), 'Done');
  assert.equal(mcp.stageOf({ status: 'done' }), 'Done');
});
