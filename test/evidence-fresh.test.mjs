// Proof isn't called stale by its own commit (usage-waste #7): only non-evidence commits date the code.
//   node --test test/evidence-fresh.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-evfresh-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const runner = await import('../lib/runner.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const repo = path.join(root, 'repo');
fs.mkdirSync(path.join(repo, 'lib'), { recursive: true });
fs.mkdirSync(path.join(repo, 'evidence'), { recursive: true });
const g = (date, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
const put = (f, text, date) => { fs.writeFileSync(path.join(repo, f), text); g(date, 'add', '-A'); g(date, 'commit', '-q', '-m', f); };
g('2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main');

test('committing the evidence after it was made keeps it fresh; a later code change makes it stale', () => {
  const dir = path.join(root, 'run');
  const ev = path.join(dir, 'evidence');
  put('lib/code.mjs', 'c', '2026-02-01T00:00:00Z');
  fs.mkdirSync(ev, { recursive: true });
  fs.writeFileSync(path.join(ev, 'EVIDENCE.md'), 'what I ran and what happened '.repeat(5));
  fs.writeFileSync(path.join(ev, 'run.log'), 'ok');
  const t = new Date('2026-02-01T12:00:00Z');
  for (const f of ['EVIDENCE.md', 'run.log']) fs.utimesSync(path.join(ev, f), t, t);
  assert.equal(runner.evidenceState(dir, repo).ok, true);
  put('evidence/EVIDENCE.md', 'later', '2026-03-01T00:00:00Z');
  assert.equal(runner.evidenceState(dir, repo).ok, true);
  put('lib/code.mjs', 'c2', '2026-03-02T00:00:00Z');
  assert.equal(runner.evidenceState(dir, repo).ok, false);
});

test('the task prompt carries the proof rule before the work', () => {
  assert.match(runner.EVIDENCE_RULE, /newer than your last commit of non-evidence files/);
});
