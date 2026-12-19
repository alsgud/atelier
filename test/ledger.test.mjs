// The lead's ledger stays in the project folder but out of git: a repo that tracks it stops in one commit of its
// own, the exclude list keeps it out afterwards, a daily copy lives in Atelier's state, and a missing ledger comes
// back from that copy. Runs in a throwaway ATELIER_HOME.
//   node --test test/ledger.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ledger-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
const ledger = await import('../lib/ledger.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };

function repoWithLedger(name) {
  const repo = path.join(root, name);
  fs.mkdirSync(path.join(repo, 'atelier'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.email', 't@t'], ['user.name', 't'], ['commit.gpgsign', 'false']]) git(repo, 'config', k, v);
  fs.writeFileSync(path.join(repo, 'atelier', 'LEDGER.md'), '# Ledger\nv1\n');
  fs.writeFileSync(path.join(repo, 'atelier', 'LEDGER-archive.md'), '# Archive\n');
  fs.writeFileSync(path.join(repo, 'atelier', 'PLAN.md'), '# Plan\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'start');
  return repo;
}

test('a tracked ledger stops being tracked in a commit of its own and stays on disk', () => {
  const repo = repoWithLedger('r1');
  ledger.ensureExcluded(repo);
  assert.deepEqual(ledger.untrack(repo).sort(), ['atelier/LEDGER-archive.md', 'atelier/LEDGER.md']);
  assert.equal(git(repo, 'ls-files', 'atelier'), 'atelier/PLAN.md');
  assert.equal(git(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort().join(','), 'atelier/LEDGER-archive.md,atelier/LEDGER.md');
  assert.ok(fs.existsSync(path.join(repo, 'atelier', 'LEDGER.md')));
  // Later edits and `git add atelier` leave it out.
  fs.writeFileSync(path.join(repo, 'atelier', 'LEDGER.md'), '# Ledger\nv2\n');
  git(repo, 'add', 'atelier');
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.deepEqual(ledger.untrack(repo), []);
  assert.equal(ledger.ensureExcluded(repo), false, 'the exclude block is written once');
});

test('it waits while something else is staged', () => {
  const repo = repoWithLedger('r2');
  fs.writeFileSync(path.join(repo, 'atelier', 'PLAN.md'), '# Plan\nchanged\n');
  git(repo, 'add', 'atelier/PLAN.md');
  assert.deepEqual(ledger.untrack(repo), []);
  assert.match(git(repo, 'ls-files', 'atelier'), /LEDGER\.md/);
  assert.equal(git(repo, 'diff', '--cached', '--name-only'), 'atelier/PLAN.md', "the owner's staged work is untouched");
});

test('one copy a day, only when it changed, and a missing ledger is put back', () => {
  const repo = repoWithLedger('r3');
  const dir = path.join(root, 'copies');
  const d1 = new Date('2026-12-19T10:00:00Z'), d2 = new Date('2026-12-20T10:00:00Z');
  ledger.backup('r3', repo, { now: d1, dir });
  ledger.backup('r3', repo, { now: d2, dir });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['LEDGER-2026-12-19.md', 'LEDGER-archive-2026-12-19.md'], 'unchanged: no new copy');
  fs.writeFileSync(path.join(repo, 'atelier', 'LEDGER.md'), '# Ledger\nv2\n');
  ledger.backup('r3', repo, { now: d2, dir });
  assert.ok(fs.readdirSync(dir).includes('LEDGER-2026-12-20.md'));
  fs.rmSync(path.join(repo, 'atelier', 'LEDGER.md'));
  assert.deepEqual(ledger.backup('r3', repo, { now: d2, dir }), ['atelier/LEDGER.md']);
  assert.equal(fs.readFileSync(path.join(repo, 'atelier', 'LEDGER.md'), 'utf8'), '# Ledger\nv2\n');
});
