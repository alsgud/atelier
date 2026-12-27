// lib/versions.mjs: the Inbox fingerprints, moved out of owner.mjs (audit 2026-12-20, finding 9). The values are
// pinned to what owner.mjs produced, so a version the owner's screen already holds stays valid across the move;
// owner.mjs still hands out the very same functions; and nothing versions.mjs imports, however indirectly,
// reaches owner.mjs, dashboard.mjs or runner.mjs.
//   node --test test/versions.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-versions-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const v = await import('../lib/versions.mjs');
const owner = await import('../lib/owner.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const LIB = fileURLToPath(new URL('../lib/', import.meta.url));
const PINNED = {
  hashOf: '135f17a475a61afd', run: '0a2b6d95ad4fee1c', charter: '0a1217d364d34bb0', gate: '1953334b362aae7b',
  criteria: '39e4478770bdadd4', ask: '0ee09e4efeaf3fde', holdout: '1b89af682e42c1a6',
};

test('fingerprints are what they were before the move', () => {
  // Computed with the functions as they stood in owner.mjs.
  const got = {
    hashOf: v.hashOf('a', 1),
    run: v.versions.run({ command: 'npm test', cwd: 'C:/x', shell: 'bash' }),
    charter: v.versions.charter('# Title\r\n<!-- note -->\r\nBody\r\n'),
    gate: v.versions.gate({ summary: 's', at: 't', status: 'requested' }),
    criteria: v.versions.criteria([{ id: 'AC-1', statement: 'works', status: 'proposed' }]),
    ask: v.versions.ask({ id: 'A-1', kind: 'question', title: 'Which?', thread: [{ from: 'owner', at: 't', text: 'hm' }], plans: ['nope'] }),
    holdout: v.versions.holdout({ from: 'd', command: 'c', files: [{ name: 'a', sha: 'b' }] }),
  };
  assert.deepEqual(got, PINNED);
  assert.equal(v.versions.run(null), '');
  assert.equal(v.versions.gate({}, 'abc'), 'abc');
});

test('a round stored with dates, before rounds lost them (R-31), keeps its fingerprint', () => {
  const old = { n: 1, goal: 'Old goal', why: '', by: '2026-12-30', finish: '2027-02-01', cost: 40, status: 'proposed', items: [{ id: 'C-1', text: 'First' }, { id: 'C-2', text: 'Second' }] };
  assert.equal(v.versions.round(old), 'f45ec2f162b9f91d');
});

test('an ask’s fingerprint changes when a plan it carries changes', () => {
  fs.mkdirSync(path.dirname(cards.cardPath('pl1')), { recursive: true });
  cards.save({ meta: { id: 'pl1', title: 'Plan', status: 'planned' }, body: 'one' });
  const a = { id: 'A-1', kind: 'approval', plans: ['pl1'] };
  const before = v.versions.ask(a);
  cards.update('pl1', { status: 'queued' });
  assert.notEqual(v.versions.ask(a), before);
});

test('a refused decision says whether the item changed or is gone', () => {
  const changed = new v.Changed(false), gone = new v.Changed(true);
  assert.deepEqual([changed.status, changed.code, gone.status, gone.code], [409, 'changed', 409, 'gone']);
  assert.match(changed.message, /changed since you opened it.*Nothing was done/);
  assert.match(gone.message, /Already decided.*Nothing was done/);
});

test('hidden tests are listed, checked and read as they are now', () => {
  const src = path.join(root, 'drafts');
  fs.mkdirSync(path.join(src, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(src, 'sub', 'b.test.mjs'), 'b\n');
  fs.writeFileSync(path.join(src, 'a.test.mjs'), 'a\n');
  assert.deepEqual(v.holdoutFiles(src).map(f => f.name), ['a.test.mjs', 'sub/b.test.mjs']);

  assert.equal(v.holdoutNow('demo'), null, 'no such project');
  project.save({ alias: 'demo' });
  assert.equal(v.holdoutNow('demo'), null, 'no request');
  assert.throws(() => v.checkHoldoutSource('demo', src, ' '), /say how the tests run/);
  assert.throws(() => v.checkHoldoutSource('demo', path.join(root, 'nope'), 'x'), /doesn't exist/);
  assert.throws(() => v.checkHoldoutSource('demo', project.dir('demo'), 'x'), /outside Atelier’s holdout store/);

  project.save({ alias: 'demo', holdoutRequest: { from: src, command: 'x', files: [] } });
  const now = v.holdoutNow('demo');
  assert.equal(now.files.length, 2);
  assert.equal(now.version, v.versions.holdout({ from: src, command: 'x', files: now.files }));
  fs.writeFileSync(path.join(src, 'a.test.mjs'), 'weakened\n');
  assert.notEqual(v.holdoutNow('demo').version, now.version);
  fs.rmSync(src, { recursive: true });
  assert.equal(v.holdoutNow('demo'), null, 'the source can no longer be read');
});

test('owner.mjs hands out the same functions', () => {
  for (const name of ['hashOf', 'Changed', 'versions', 'checkHoldoutSource', 'holdoutFiles', 'holdoutNow']) assert.equal(owner[name], v[name], name);
});

// Every local module reachable from `entry`, following import, export-from and import('…').
function reaches(entry) {
  const seen = new Set();
  const walk = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^\s*(?:(?:import|export)\s[^'";]*?\bfrom\s*|import\s*)['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]/gm)) walk(path.resolve(path.dirname(file), m[1] || m[2]));
  };
  walk(path.join(LIB, entry));
  return [...seen].map(f => path.relative(LIB, f).replace(/\\/g, '/'));
}

test('versions.mjs never reaches owner.mjs, dashboard.mjs or runner.mjs', () => {
  const forbidden = ['owner.mjs', 'dashboard.mjs', 'runner.mjs'];
  const graph = reaches('versions.mjs');
  assert.ok(graph.includes('card.mjs') && graph.includes('home.mjs'), 'the walk follows imports');
  assert.ok(reaches('dashboard.mjs').includes('runner.mjs'), 'and would see a forbidden one');
  assert.deepEqual(graph.filter(f => forbidden.includes(f)), []);
});
