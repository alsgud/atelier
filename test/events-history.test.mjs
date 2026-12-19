// The event log rotates by size; the weekly counts and the task journals must still see what was rotated away,
// and reading a project's run changes must not create its folder. Runs in a throwaway ATELIER_HOME.
//   node --test test/events-history.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-history-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_EVENTS_ROTATE_BYTES = '600';
fs.mkdirSync(path.join(root, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const eff = await import('../lib/effectiveness.mjs');
const journal = await import('../lib/journal.mjs');
const { paths } = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const archives = () => fs.readdirSync(root).filter(f => /^events-\d+\.jsonl$/.test(f));

test('after rotations, weekly counts and journal entries keep the earlier events', () => {
  project.init('p', { roster: 'team', trust: 'strict' });
  const at = new Date(Date.now() - 3_600_000).toISOString();
  fs.writeFileSync(cards.cardPath('t1'), cards.serialize({ meta: { id: 't1', title: 'x', status: 'done', project: 'p', created: at, updated: at }, body: '' }));

  events.emit('t1', 'stalled', 'before the rotation');
  fs.appendFileSync(paths.events, '{"torn\n');
  for (let i = 0; i < 12; i++) events.emit('t1', 'note', `filler ${i} ${'x'.repeat(80)}`);
  events.emit('t1', 'stalled', 'after the rotation');
  assert.ok(archives().length >= 2, 'the log rotated more than once');
  assert.ok(!fs.readFileSync(paths.events, 'utf8').includes('before the rotation'));

  const all = events.read({ afterOffset: 0 }).events.map(e => e.msg);
  assert.equal(all.filter(m => /rotation|filler/.test(m)).length, 14);
  assert.ok(all.indexOf('before the rotation') < all.indexOf('after the rotation'), 'oldest first');

  assert.equal(eff.report({ project: 'p', weeks: 1 }).series.stalled[0], 2);

  journal.pass({ rebuild: true });
  const entry = fs.readFileSync(journal.entryFile('p', 't1'), 'utf8');
  assert.match(entry, /before the rotation/);
  assert.match(entry, /after the rotation/);
});

test('reading run changes creates no project folder; writing one still works', () => {
  const folder = path.join(project.PROJECTS, 'bare');
  assert.deepEqual(project.runChanges('bare'), []);
  assert.deepEqual(project.runChangesForOwner('bare'), []);
  assert.throws(() => project.runChangeSeen('bare', 'nope'), /nothing to mark/);
  assert.equal(fs.existsSync(folder), false);

  const change = project.recordRunChange('bare', 'suite', 'a', 'b', { role: 'lead', label: 'the lead' });
  assert.equal(project.runChangeSeen('bare', change.id), 'seen');
  assert.equal(project.runChanges('bare')[0].seen, true);
});
