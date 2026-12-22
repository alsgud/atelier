// A line the owner drops for good stays dropped: it settles its round, keeps its text and history, and is never
// carried to a new round (unlike 'move', which propose() always puts back). Runs in a throwaway ATELIER_HOME.
//   node --test test/checklist-drop.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-drop-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const checklist = await import('../lib/checklist.mjs');
const events = await import('../lib/events.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const shot = path.join(root, 'shot.png');
fs.writeFileSync(shot, 'png');
const ready = (alias, id) => checklist.ready(alias, id, { how: 'open it', attach: [`${shot}=It working`] });
const next = (alias, items) => checklist.propose(alias, { goal: 'Try it', items, by: day(3), finish: day(10), cost: 5, noResearch: 'small' });
// A project of its own for each test, with an approved first round.
function project(alias, items) {
  const projects = path.join(process.env.ATELIER_HOME, 'projects');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, `${alias}.json`), JSON.stringify({ alias }));
  next(alias, items);
  checklist.decide(alias, 1, true);
}
const lastEvent = alias => events.read({ project: alias }).at(-1).msg;
const line = (alias, id) => checklist.rounds(alias).flatMap(r => r.items).find(i => i.id === id);

test('an open, ready or sent-back line can be dropped; it keeps its history and settles the round', () => {
  project('now', ['Open one', 'Ready one', 'Sent back one', 'Kept one']);
  ready('now', 'C-2'); ready('now', 'C-3'); ready('now', 'C-4');
  checklist.judge('now', 'C-3', false, 'not right');
  for (const id of ['C-1', 'C-2', 'C-3']) checklist.drop('now', id, `drop ${id} for good`);
  const [a, b, c] = checklist.rounds('now')[0].items;
  assert.deepEqual([a, b, c].map(i => [i.status, i.text, i.ownerDropped]), [
    ['dropped', 'Open one', 'drop C-1 for good'], ['dropped', 'Ready one', 'drop C-2 for good'], ['dropped', 'Sent back one', 'drop C-3 for good']]);
  assert.ok(a.droppedAt);
  assert.equal(b.how, 'open it');
  assert.equal(c.feedback, 'not right');
  assert.equal(checklist.current('now').status, 'review');
  assert.deepEqual(checklist.forOwner('now').review.map(q => q.item.id), ['C-4']);
  assert.match(lastEvent('now'), /C-3 dropped for good at the owner's word; the rest of round 1 waits/);
  assert.throws(() => ready('now', 'C-1'), /was dropped by the owner/);
  assert.throws(() => checklist.move('now', 'C-1', 'later'), /already dropped/);
  assert.throws(() => checklist.drop('now', 'C-1', 'again'), /already dropped/);
  assert.throws(() => checklist.checkFor('now', ['C-1']), /isn't an open line/);
});

test('drop needs the owner\'s words, refuses an accepted line, and keeps something to review', () => {
  project('rules', ['Accepted', 'Moved', 'Last']);
  assert.throws(() => checklist.drop('rules', 'C-1', ''), /only when the owner said so/);
  assert.throws(() => checklist.drop('rules', 'C-1', '   '), /only when the owner said so/);
  assert.equal(line('rules', 'C-1').status, 'open');
  checklist.move('rules', 'C-2', 'later');
  assert.throws(() => checklist.drop('rules', 'C-2', 'drop it'), /drop it once the round is done/);
  checklist.drop('rules', 'C-1', 'drop it');
  assert.throws(() => checklist.drop('rules', 'C-3', 'drop it'), /all that's left/);
  assert.throws(() => checklist.move('rules', 'C-3', 'later'), /all that's left/);
  ready('rules', 'C-3');
  checklist.judge('rules', 'C-3', true);
  assert.equal(checklist.rounds('rules')[0].status, 'done');
  assert.throws(() => checklist.drop('rules', 'C-3', 'drop it'), /already accepted/);
  assert.throws(() => checklist.drop('rules', 'C-9', 'drop it'), /no checklist line/);
});

test('a round waiting for approval or withdrawn is left alone', () => {
  project('early', ['One', 'Two']);
  checklist.move('early', 'C-1', 'later');
  ready('early', 'C-2'); checklist.judge('early', 'C-2', true);
  next('early', ['Three']);
  assert.throws(() => checklist.drop('early', 'C-4', 'drop it'), /round 2 is proposed/);
  checklist.withdraw('early');
  assert.throws(() => checklist.drop('early', 'C-4', 'drop it'), /round 2 is withdrawn/);
});

test('moved lines of a finished round can be dropped, and a new round then holds only its own lines', () => {
  project('later', ['One', 'Two', 'Three', 'Four', 'Kept']);
  for (const id of ['C-1', 'C-2', 'C-3', 'C-4']) checklist.move('later', id, 'next round');
  ready('later', 'C-5'); checklist.judge('later', 'C-5', true);
  const doneAt = checklist.rounds('later')[0].doneAt;
  for (const id of ['C-1', 'C-2', 'C-3', 'C-4']) checklist.drop('later', id, 'Drop them for good');
  const [first] = checklist.rounds('later');
  assert.deepEqual([first.status, first.doneAt], ['done', doneAt]);
  assert.equal(first.items[0].ownerMoved, 'next round');
  assert.match(lastEvent('later'), /C-4 dropped for good/);
  const r = next('later', ['Its own line']);
  assert.deepEqual(r.items.map(i => [i.id, i.text, i.from]), [['C-6', 'Its own line', undefined]]);
  assert.ok(checklist.rounds('later')[0].items.every(i => !i.carriedTo));
});

test('a line already carried on is refused', () => {
  project('carried', ['Goes on', 'Stays']);
  checklist.move('carried', 'C-1', 'later');
  ready('carried', 'C-2'); checklist.judge('carried', 'C-2', true);
  next('carried', []);
  assert.throws(() => checklist.drop('carried', 'C-1', 'drop it'), /already carried on as C-3/);
});

test('the command line drops a line, refuses without words, and lists it as dropped', () => {
  project('cli', ['One', 'Two']);
  const env = { ...process.env };
  delete env.ATELIER_TASK;
  delete env.ATELIER_ROLE;
  const cli = (...args) => execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'bin', 'atelier.mjs'), 'checklist', 'cli', ...args], { env, encoding: 'utf8', stdio: 'pipe' });
  assert.throws(() => cli('drop', 'C-1'), /only when the owner said so/);
  assert.match(cli('drop', 'C-1', '--owner', 'never mind'), /C-1 is dropped for good.*1 line\(s\) still to build/);
  assert.match(cli(), /C-1 dropped\s+One/);
});
