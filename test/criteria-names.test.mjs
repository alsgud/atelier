// A failed outcome names every failed test with its file, in the `criteria` event and in last-check.txt
// (lib/decisions.mjs verify, lib/runner.mjs). verify used to hand on only the output's last 25 lines, and a long
// assertion diff pushes the names above them, often leaving just a to-do test that didn't fail (task hqh9's review).
// Real `node --test` outcomes, rounds of the real runner in this process, a stand-in claude, throwaway
// ATELIER_HOME and repo. Hidden tests' output must not get out the same way.
//   node --test test/criteria-names.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-names-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_ROLE = '';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_CLAUDE = path.join(root, 'no-such-claude');

const { paths, ensureHome, writeJson, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const runner = await import('../lib/runner.mjs');

ensureHome();
writeJson(paths.config, { pace: { enabled: false } });
// Each runner starts a detached tick as it ends; held by this process, it gives up at once.
fs.writeFileSync(paths.tickLock, String(process.pid));

// A deepEqual failure whose diff is far longer than the tail an outcome keeps.
const long = name => `test('${name}', () => assert.deepEqual(Array.from({ length: 30 }, (_, i) => 'got ' + i), Array.from({ length: 30 }, (_, i) => 'want ' + i)));\n`;
const HEAD = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";
const repo = path.join(root, 'repo');
fs.mkdirSync(repo);
const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
git('init', '-q', '-b', 'main'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
fs.writeFileSync(path.join(repo, 'a.test.mjs'), HEAD + long('totals add up') + "test('export to csv', { todo: true }, () => assert.equal(1, 2));\n");
fs.writeFileSync(path.join(repo, 'b.test.mjs'), HEAD + long('inbox opens') + long('inbox sorts'));
fs.writeFileSync(path.join(repo, 'c.test.mjs'), HEAD + long('sign-in holds'));
git('add', '.'); git('commit', '-qm', 'base');

// The full-suite and outcome runs would otherwise report to this `node --test` instead of printing.
before(() => { delete process.env.NODE_TEST_CONTEXT; });
after(() => { runner.launchForTests(null); try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

const nodeTest = (...files) => `"${process.execPath}" --test ${files.join(' ')}`;

// Two rounds of one task whose own check passes and whose outcomes are `commands`. Returns what it left behind.
async function run(id, commands, hidden) {
  project.save({ ...project.init(id), base: 'main', repo, roster: [] }); // no reviewer
  project.dir(id);
  writeJson(path.join(project.PROJECTS, id, 'criteria.json'), { criteria: commands.map((verify, i) => ({ id: `AC-${i + 1}`, statement: 's', kind: 'test', verify, status: 'approved' })) });
  if (hidden) {
    const hold = decisions.holdoutDir(id);
    fs.mkdirSync(hold, { recursive: true });
    fs.writeFileSync(path.join(hold, 'h.test.mjs'), hidden);
    fs.writeFileSync(path.join(hold, 'holdout.json'), JSON.stringify({ command: nodeTest('.atelier-holdout/h.test.mjs') }));
  }
  cards.save({ meta: { id, title: id, status: 'queued', project: id, repo, base: 'main', where: 'local', autonomy: 'branch', check: `"${process.execPath}" -e ""`, evidence: 'none', criteria: commands.map((_, i) => `AC-${i + 1}`).join(','), iteration: 0, iterations: 2, hours: 1, created: new Date().toISOString() }, body: 'goal' });
  const prompts = [];
  runner.launchForTests(async prompt => { prompts.push(prompt); return { code: 0, result: { type: 'result', is_error: false, result: 'ATELIER_STATUS: DONE', total_cost_usd: 0 }, tokens: 10, stderr: '' }; });
  await runner.run(id);
  const said = events.read().filter(e => e.id === id).map(e => ({ type: e.type, msg: e.msg }));
  return { event: said.find(e => e.type === 'criteria').msg, lastCheck: fs.readFileSync(path.join(runDir(id), 'last-check.txt'), 'utf8'), prompts, said };
}

test('a multi-line failure followed by a to-do test is named, and the to-do is not', async () => {
  const r = await run('long1', [nodeTest('a.test.mjs')]);
  assert.equal(r.event, '0/1 criteria pass: a.test.mjs: totals add up');
  assert.match(r.lastCheck, /^FAIL \(exit criteria\)\nFailed tests: a\.test\.mjs: totals add up\n/);
  assert.match(r.prompts[1], /Failed tests: a\.test\.mjs: totals add up\n/);
});

test('three failures in two files are all named, with their files', async () => {
  const names = 'b.test.mjs: inbox opens; b.test.mjs: inbox sorts; c.test.mjs: sign-in holds';
  const r = await run('two1', [nodeTest('b.test.mjs', 'c.test.mjs')]);
  assert.equal(r.event, `0/1 criteria pass: ${names}`);
  assert.ok(r.lastCheck.startsWith(`FAIL (exit criteria)\nFailed tests: ${names}\n`), r.lastCheck.slice(0, 300));
});

test('hidden tests’ output never leaves runHoldouts: no name, file or message of theirs is passed on', async () => {
  const hidden = HEAD + "test('SECRET-NAME', () => assert.fail('SECRET-MESSAGE'));\n";
  const r = await run('hid1', [nodeTest('a.test.mjs')], hidden);
  assert.equal(r.event, '0/1 criteria pass, holdout FAIL: a.test.mjs: totals add up');
  assert.match(r.lastCheck, /Hidden holdout tests failed\./);
  assert.doesNotMatch(r.lastCheck + r.prompts.join('\n') + r.said.map(e => e.msg).join('\n'), /SECRET|h\.test\.mjs/);
  // Nor does its result carry the whole output, which is what failed tests are named from.
  assert.deepEqual(Object.keys(decisions.runHoldouts('hid1', repo, 1)), ['ok', 'out']);
});
