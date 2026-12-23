// Reading Atelier's state (the Inbox, Tuesday) has no side effects: no folder is created by a read, writes
// still create theirs, and lib/idle.mjs never loads the agent runner, sync or git. Runs in a throwaway ATELIER_HOME.
//   node --test test/readonly-paths.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-readonly-'));
const home = path.join(root, 'home');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
const ALIAS = 'quiet';
const projects = path.join(home, 'projects');
const dir = path.join(projects, ALIAS);
fs.mkdirSync(projects, { recursive: true });
fs.writeFileSync(path.join(projects, `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, roster: [], gates: {} }));

const asks = await import('../lib/asks.mjs');
const checklist = await import('../lib/checklist.mjs');
const decisions = await import('../lib/decisions.mjs');
const screen = await import('../lib/screen.mjs');
const idle = await import('../lib/idle.mjs');
const leadActivity = await import('../lib/lead-activity.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const tree = () => fs.readdirSync(home, { recursive: true }).map(String).sort();

test('reading a project with no folder creates nothing', () => {
  const before = tree();
  assert.deepEqual(asks.all(ALIAS), []);
  assert.deepEqual(asks.forOwner(ALIAS), []);
  assert.deepEqual(asks.forLead(ALIAS), []);
  asks.filesDir(ALIAS, 'A-1');
  assert.deepEqual(checklist.rounds(ALIAS), []);
  assert.equal(checklist.current(ALIAS), null);
  assert.deepEqual(checklist.forOwner(ALIAS), { proposed: null, review: [] });
  checklist.filesDir(ALIAS, 'C-1');
  assert.deepEqual(decisions.loadCriteria(ALIAS), { criteria: [] });
  decisions.criteriaFile(ALIAS);
  decisions.holdoutDir(ALIAS);
  assert.deepEqual(screen.load(ALIAS).requests, []);
  assert.equal(screen.granted(ALIAS, 't1'), false);
  assert.equal(idle.forOwner(ALIAS), null);
  assert.equal(idle.reasons(ALIAS), null);
  assert.equal(idle.held(ALIAS), null);
  idle.describe(ALIAS);
  assert.deepEqual(tree(), before);
});

test("reading the lead's activity on a project with no folder creates nothing", () => {
  const before = tree();
  assert.equal(leadActivity.forProject(ALIAS), null);
  assert.deepEqual(tree(), before);
});

test('writing still creates the project folder', () => {
  const writes = {
    'asks.json': () => asks.note(ALIAS, 'hello'),
    'checklist.json': () => checklist.propose(ALIAS, { goal: 'Ship it', items: ['One thing works'], by: '2027-01-01', finish: '2027-02-01', cost: '1', noResearch: 'nothing to look up' }),
    'criteria.json': () => decisions.saveCriteria(ALIAS, { criteria: [] }),
    'screen.json': () => screen.request(ALIAS, 't1', 'show the owner a window'),
  };
  for (const [name, write] of Object.entries(writes)) {
    fs.rmSync(dir, { recursive: true, force: true });
    write();
    assert.ok(fs.existsSync(path.join(dir, name)), name);
  }
});

// Everything a module loads, following static imports, re-exports and import() of relative paths.
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const source = fs.readFileSync(entry, 'utf8');
  const specifiers = /^\s*(?:import|export)\b(?:[^'";]*?\bfrom)?\s*['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]/gm;
  for (const m of source.matchAll(specifiers)) graph(path.resolve(path.dirname(entry), m[1] || m[2]), seen);
  return seen;
}

test("idle.mjs's import graph never reaches the runner, sync or git", () => {
  const loaded = [...graph(fileURLToPath(new URL('../lib/idle.mjs', import.meta.url)))].map(f => path.basename(f));
  assert.ok(loaded.includes('home.mjs') && loaded.includes('passcache.mjs'), `the walk missed modules: ${loaded}`);
  for (const banned of ['runner.mjs', 'sync.mjs', 'git.mjs']) assert.ok(!loaded.includes(banned), `idle.mjs loads ${banned}`);
});

test('the runner still exports the same alive()', async () => {
  const [{ alive }, runner] = await Promise.all([import('../lib/home.mjs'), import('../lib/runner.mjs')]);
  assert.equal(runner.alive, alive);
  assert.equal(alive(process.pid), true);
  assert.equal(alive(0), false);
});
