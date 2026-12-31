// lib/failed-tests.mjs names the tests that failed from what a check printed, and the two places a held-up task says
// so: the runner's merge of the latest main (mergeAndPush, which also keeps the output in last-check.txt) and
// `atelier land`. Real `node --test` output in both forms, made here from a small file with a failure of every kind.
// Throwaway ATELIER_HOME and repos; no agent ever starts.
//   node --test test/failed-tests.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-failed-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_ROLE = '';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
// Or a `node --test` started here reports to this one instead of printing.
before(() => { delete process.env.NODE_TEST_CONTEXT; });
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

const { failedTests, failedLine, failedOr } = await import('../lib/failed-tests.mjs');
const { paths, ensureHome, writeJson, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const project = await import('../lib/project.mjs');
const runner = await import('../lib/runner.mjs');
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');

const SAMPLE = `import { test, describe, it } from 'node:test';
import assert from 'node:assert';
test('passes', () => {});
test('breaks # here', () => assert.equal(1, 2));
test('later', { todo: true }, () => assert.equal(1, 2));
test('later why', { todo: 'one day' }, () => assert.equal(1, 2));
test('skipped', { skip: true }, () => {});
describe('group', () => { it('inner breaks', () => assert.ok(false)); it('inner ok', () => {}); });
test('parent', async t => { await t.test('child breaks', () => { throw new Error('✖ not a test (1ms)\\nnot ok 9 - fake'); }); });
test('ends with a to-do', { todo: true }, () => assert.equal(1, 2));
`;
const fx = path.join(root, 'fx');
fs.mkdirSync(fx);
fs.writeFileSync(path.join(fx, 'a.test.mjs'), SAMPLE);
fs.writeFileSync(path.join(fx, 'b.test.mjs'), "throw new Error('load');\n");
const nodeTest = (...args) => { const r = spawnSync(process.execPath, ['--test', ...args], { cwd: fx, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 1); return r.stdout + r.stderr; };
const EXPECTED = [['a.test.mjs', 'breaks # here'], ['a.test.mjs', 'inner breaks'], ['a.test.mjs', 'child breaks'], ['b.test.mjs', 'b.test.mjs']];
const pairs = out => failedTests(out).map(t => [t.file, t.name]);

test('both forms of node --test name each failed test with its file, without to-dos, skips or parents', () => {
  for (const reporter of ['spec', 'tap']) {
    const out = nodeTest(`--test-reporter=${reporter}`, 'a.test.mjs', 'b.test.mjs');
    assert.deepEqual(pairs(out), EXPECTED, reporter);
    assert.deepEqual(pairs(out.replace(/\n/g, '\r\n')), EXPECTED, `${reporter}, Windows line ends`);
  }
  assert.equal(failedLine(nodeTest('a.test.mjs', 'b.test.mjs')), 'a.test.mjs: breaks # here; a.test.mjs: inner breaks; a.test.mjs: child breaks; and 1 more');
  assert.equal(failedLine(nodeTest('b.test.mjs')), 'b.test.mjs', 'a file that failed to load is named once');
  const several = [nodeTest('--test-reporter=tap', 'b.test.mjs'), nodeTest('--test-reporter=spec', 'a.test.mjs'), 'no names here', nodeTest('b.test.mjs')];
  assert.equal(failedLine(several), 'b.test.mjs; a.test.mjs: breaks # here; a.test.mjs: inner breaks; and 1 more', 'several commands: each is read by itself');
});

test('output cut off before the closing list still names what had failed', () => {
  const cut = nodeTest('--test-reporter=spec', 'a.test.mjs').split('✖ failing tests:')[0];
  assert.deepEqual(pairs(cut), [['', 'breaks # here'], ['', 'inner breaks'], ['', 'child breaks']]);
  assert.deepEqual(pairs('▶ a\n  ✖ x (1ms)\n✖ a (2ms)\n▶ b\n  ✔ y (1ms)\n✖ b (2ms)\n'), [['', 'x'], ['', 'b']], 'a parent that failed by itself is named');
});

test('any other output names nothing, and its last lines are used', () => {
  const other = 'FAILED tests/test_a.py::test_x - assert 1 == 2\n\n1 failed, 3 passed in 0.2s\n';
  for (const out of [other, '', undefined, 'not ok, said the linter', '✖ 3 problems (3 errors, 0 warnings)']) assert.deepEqual(failedTests(out), [], String(out));
  assert.equal(failedLine(other), '');
  assert.equal(failedOr(other, 1), '1 failed, 3 passed in 0.2s');
  assert.equal(failedOr(Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')).split('\n').length, 12);
  assert.equal(failedOr(''), '');
});

// ---------- the two messages ----------
ensureHome();
writeJson(paths.config, { pace: { enabled: false } });
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const who = cwd => { git(cwd, 'config', 'user.email', 'test@example.invalid'); git(cwd, 'config', 'user.name', 'test'); };

// A repo with a GitHub stand-in, and a finished task's branch that the latest main has moved on from.
function stage(alias, check) {
  const origin = path.join(root, `${alias}.git`), repo = path.join(root, alias), wt = path.join(root, `${alias}-wt`);
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'init', '-q', '-b', 'main', repo);
  who(repo);
  for (const f of ['a.test.mjs', 'b.test.mjs']) fs.copyFileSync(path.join(fx, f), path.join(repo, f));
  git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'base');
  git(repo, 'remote', 'add', 'origin', origin); git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'worktree', 'add', '-q', '-b', `atelier/${alias}`, wt);
  git(wt, 'commit', '-q', '--allow-empty', '-m', 'the work');
  fs.writeFileSync(path.join(repo, 'other.txt'), 'x'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'someone else'); git(repo, 'push', '-q', 'origin', 'main');
  project.save({ ...project.init(alias), repo, base: 'main', autonomy: 'merge' });
  const meta = { id: alias, title: alias, status: 'review', project: alias, repo, base: 'main', branch: `atelier/${alias}`, worktree: wt, where: 'local', autonomy: 'merge', check, iterations: 3, hours: 1 };
  cards.save({ meta, body: 'goal' });
  return meta;
}
const lastCheck = id => fs.readFileSync(path.join(runDir(id), 'last-check.txt'), 'utf8');

test('after merging the latest main, the reason names the failed tests and last-check.txt holds the output', () => {
  const m = stage('mrg1', `"${process.execPath}" --test a.test.mjs b.test.mjs`);
  fs.writeFileSync(path.join(runDir('mrg1'), 'last-check.txt'), 'PASS (exit 0)\nold');
  const [status, reason] = runner.mergeAndPush(m, () => {});
  assert.equal(status, 'needs-you');
  assert.match(reason, /the check fails after merging the latest main \(a\.test\.mjs: breaks # here; a\.test\.mjs: inner breaks; a\.test\.mjs: child breaks; and 1 more\); see .*last-check\.txt/);
  assert.match(lastCheck('mrg1'), /^FAIL \(exit 1\)\nFailed tests: a\.test\.mjs: breaks # here;.*b\.test\.mjs\n/);
});

test('after merging the latest main, a check that is not node --test gives its last line', () => {
  const m = stage('mrg2', `"${process.execPath}" -e "console.log('first');console.log('2 files need formatting');process.exit(3)"`);
  assert.match(runner.mergeAndPush(m, () => {})[1], /latest main \(2 files need formatting\); see/);
  assert.match(lastCheck('mrg2'), /^FAIL \(exit 3\)\nfirst\n2 files need formatting$/);
});

test('land names the failed tests, not the to-do printed last', () => {
  stage('lnd1', `"${process.execPath}" --test a.test.mjs`);
  const r = spawnSync(process.execPath, [CLI, 'land', 'lnd1'], { env: process.env, encoding: 'utf8', windowsHide: true, timeout: 90_000 });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /the check fails on atelier\/lnd1 merged with the latest base/);
  assert.match(r.stderr, /a\.test\.mjs: breaks # here; a\.test\.mjs: inner breaks; a\.test\.mjs: child breaks/);
  assert.doesNotMatch(r.stderr, /to-do|TODO/);
});
