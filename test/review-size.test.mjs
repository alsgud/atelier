// Reviews sized to the task (usage-waste #2): small, off-owner-path work gets a Sonnet medium review.
//   node --test test/review-size.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-size-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const runner = await import('../lib/runner.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const repo = path.join(root, 'repo');
fs.mkdirSync(path.join(repo, 'lib'), { recursive: true });
const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8' });
const put = (f, text) => { fs.writeFileSync(path.join(repo, f), text); git('add', '-A'); git('commit', '-q', '-m', f); };
git('init', '-q', '-b', 'main');
put('a.txt', 'a');
const base = git('rev-parse', 'HEAD').stdout.trim();

test('a small task off the owner path gets Sonnet at medium; spend, owner-path files and the switch keep Opus', () => {
  put('lib/thing.mjs', 'x');
  const m = { base, cost_usd: '0.50' };
  assert.equal(runner.lightReview(m, repo), true);
  assert.deepEqual(runner.reviewerModel({}, { model: 'opus', effort: 'high' }, true), { model: 'sonnet', effort: 'medium' });
  assert.equal(runner.reviewerModel({}, { model: 'opus', effort: 'high' }).model, 'opus');
  assert.equal(runner.lightReview({ ...m, cost_usd: '2.50' }, repo), false);
  process.env.ATELIER_LIGHT_REVIEW = '0';
  assert.equal(runner.lightReview(m, repo), false);
  delete process.env.ATELIER_LIGHT_REVIEW;
  put('lib/owner.mjs', 'y');
  assert.equal(runner.lightReview(m, repo), false);
});

test('a roster reviewer model still wins over the light review', () => {
  const p = { roster: [{ role: 'reviewer', model: 'opus' }] };
  assert.equal(runner.reviewerModel(p, { model: 'opus', effort: 'high' }, true).model, 'opus');
});
