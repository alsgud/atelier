// cards.all(keep) copies only the cards asked for (tebf, R6-A): a dashboard build asked for "this project's cards"
// per project and each ask copied the whole board before filtering. Covers: the same cards, in the same order, as
// filtering afterwards (plainly and inside cards.hold()), each caller still getting its own copy, and project.tasks
// built on it giving what it gave before. Runs in a throwaway ATELIER_HOME.
//   node --test test/card-speed.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-card-speed-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, status, project: 'p', role: 'backend', created: '2026-01-01T00:00:00Z', ...extra }, body: `body of ${id}` });
fs.mkdirSync(path.join(root, 'board'), { recursive: true });
card('donea', 'done');
card('cut', 'failed', { created: '2026-01-02T00:00:00Z' });
card('live', 'running', { iteration: 2 });
card('wait', 'queued', { priority: 1 });
card('other', 'done', { project: 'q' });
card('loose', 'done', { project: '' });

const keeps = [c => c.meta.project === 'p', c => c.meta.status === 'done', c => !c.meta.project, c => c.body.includes('live'), () => false, () => true];

test('all(keep) gives the same cards as filtering afterwards, in board order', () => {
  for (const keep of keeps) {
    assert.deepEqual(cards.all(keep), cards.all().filter(keep));
    assert.deepEqual(cards.hold(() => cards.all(keep)), cards.all().filter(keep));
  }
  assert.deepEqual(cards.all(c => c.meta.project === 'p').map(c => c.meta.id), ['wait', 'donea', 'live', 'cut'], 'priority first, then oldest first');
  assert.equal(cards.all().length, 6, 'all() with nothing to keep by is still every card');
});

test('each caller still gets its own copy', () => {
  cards.hold(() => {
    const [mine] = cards.all(c => c.meta.id === 'donea');
    mine.meta.status = 'changed'; mine.body = 'changed';
    assert.equal(cards.all(c => c.meta.id === 'donea')[0].meta.status, 'done');
    assert.equal(cards.all().find(c => c.meta.id === 'donea').body, 'body of donea');
    assert.notEqual(cards.all(() => true)[0], cards.all(() => true)[0]);
  });
});

test('a project\'s tasks are what filtering the whole board gave', () => {
  for (const alias of ['p', 'q', 'nobody']) {
    const before = cards.all().filter(c => c.meta.project === alias);
    assert.deepEqual(project.tasks(alias), before);
    assert.deepEqual(cards.hold(() => project.tasks(alias)), before);
  }
  assert.equal(project.tasks('p').length, 4);
  assert.deepEqual(project.tasks('nobody'), []);
});
