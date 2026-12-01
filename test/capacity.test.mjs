// The lead's view of its team: free task slots, roles with nothing to do, and tasks a file clash holds back.
//   node --test test/capacity.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-capacity-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const capacity = await import('../lib/capacity.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const card = meta => fs.writeFileSync(cards.cardPath(meta.id), cards.serialize({ meta: { title: meta.id, project: 'va', created: new Date().toISOString(), ...meta }, body: '' }));

test('one busy role and a held task show as free slots and idle roles', () => {
  project.init('va', { roster: 'team', trust: 'strict' });
  const roles = project.load('va').roster.map(r => r.role);
  const [a, b] = roles.filter(r => !['lead', 'reviewer', 'auditor'].includes(r));
  card({ id: 'run1', status: 'running', role: a, files: 'src/tts/**' });
  card({ id: 'que1', status: 'queued', role: a, files: 'src/tts/voice.py' });
  const c = capacity.of('va');
  assert.equal(c.running.length, 1);
  assert.deepEqual(c.held.map(x => [x.q.id, x.by.id]), [['que1', 'run1']]);
  assert.equal(c.free, c.slots - 1, 'a held task does not fill a slot');
  assert.ok(c.idleRoles.includes(b) && !c.idleRoles.includes(a));
  assert.ok(!c.idleRoles.includes('reviewer'));
  const text = capacity.describe('va');
  assert.match(text, /1 of \d task slots in use/);
  assert.match(text, /que1 waits on run1/);
});

test('nothing is said when every slot is in use', () => {
  const slots = capacity.of('va').slots;
  for (let i = 0; i < slots; i++) card({ id: `full${i}`, status: 'running', role: 'researcher', files: `docs/r${i}.md` });
  assert.equal(capacity.describe('va'), '');
});
