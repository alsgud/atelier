// Tests and agents' scripts can never touch the owner's own Atelier (28 Dec 2026: a test imported lib/home.mjs before
// setting ATELIER_HOME and wrote a project and a sign-in into ~/.atelier), while every way Atelier itself starts still
// gets it. Nothing here writes to, serves or signs in to the real home: where a child process is given it, the child
// only prints which folder it would use.
//   node --test test/test-home.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-testhome-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const home = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const PKG = fileURLToPath(new URL('..', import.meta.url));
const REAL = path.join(os.userInfo().homedir, '.atelier');
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// A made-up owner and installed copy, for the rule on its own.
const owner = path.join(root, 'owner', '.atelier'), pkg = path.join(root, 'installed');
const pick = (env, entry, at = pkg) => home.pickHome({ env, entry: entry && path.resolve(at, entry), pkg: at, owner, fallback: owner });

test('every way Atelier itself starts still gets the owner’s home', () => {
  const starts = {
    'the owner’s terminal': [{}, 'bin/atelier.mjs'],
    'the scheduled task’s dashboard (run-dashboard.vbs) and restart-dashboard.ps1': [{}, 'bin/atelier.mjs'],
    'the tick and a runner': [{}, 'bin/atelier.mjs'],
    'a tick or runner started by a task agent’s command': [{ ATELIER_TASK: 'ab12' }, 'bin/atelier.mjs'],
    'a task agent’s atelier command and hooks': [{ ATELIER_TASK: 'ab12', ATELIER_ROLE: 'backend' }, 'bin/atelier.mjs'],
    'a lead, its hooks and its watch': [{ ATELIER_TASK: '', ATELIER_ROLE: 'lead', ATELIER_PROJECT: 'p' }, 'bin/atelier.mjs'],
    'the auditor': [{ ATELIER_TASK: 'audit-p', ATELIER_ROLE: 'auditor' }, 'bin/atelier.mjs'],
    'the leftover sweep': [{ ATELIER_TASK: 'ab12' }, 'lib/reap.mjs'],
    'the map refresh': [{ ATELIER_TASK: 'ab12' }, 'lib/project-map.mjs'],
    'the map names': [{ ATELIER_TASK: 'ab12' }, 'lib/project-map-names.mjs'],
    'the agents’ shares': [{ ATELIER_TASK: 'ab12' }, 'lib/agent-shares.mjs'],
    'the owner’s approved note script': [{}, 'atelier/scripts/owner-note.mjs'],
  };
  for (const [name, [env, entry]] of Object.entries(starts)) assert.equal(pick(env, entry), owner, name);
});

test('a test run never gets the owner’s home', () => {
  const env = { NODE_TEST_CONTEXT: 'child-v8' };
  for (const entry of ['test/new.test.mjs', 'bin/atelier.mjs', 'lib/reap.mjs', null]) {
    assert.equal(pick(env, entry), null, `${entry}: a throwaway folder`);
    assert.throws(() => pick({ ...env, ATELIER_HOME: owner }, entry), /must not touch/);
    assert.throws(() => pick({ ...env, ATELIER_HOME: `${owner}${path.sep}` }, entry), /must not touch/);
    assert.equal(pick({ ...env, ATELIER_HOME: path.join(root, 'mine') }, entry), path.join(root, 'mine'));
  }
});

test('a script in a task agent’s shell is not Atelier: a task’s worktree copy neither', () => {
  const env = { ATELIER_TASK: 'ab12' };
  for (const entry of ['atelier/scripts/owner-note.mjs', 'tools/shots.mjs', 'test/x.mjs', null]) {
    assert.equal(pick(env, entry), null, String(entry));
    assert.throws(() => pick({ ...env, ATELIER_HOME: owner }, entry), /`atelier` command/);
  }
  const worktree = path.join(owner, 'worktrees', 'ab12');
  assert.equal(pick(env, 'bin/atelier.mjs', worktree), null);
  assert.equal(pick({}, 'bin/atelier.mjs', worktree), owner, 'the owner trying a branch is not an agent');
});

test('a made-up home folder stays what it was', () => {
  const fallback = path.join(root, 'pretend', '.atelier');
  assert.equal(home.pickHome({ env: { NODE_TEST_CONTEXT: '1' }, entry: null, owner, fallback }), fallback);
});

// ---------- real processes ----------
function child(args, extra, cwd = root) {
  const env = { ...process.env, ...extra };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  return spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
}
const unset = { ATELIER_HOME: undefined, ATELIER_TASK: undefined, ATELIER_ROLE: undefined, ATELIER_AGENT: undefined, NODE_TEST_CONTEXT: undefined };
const url = pathToFileURL(path.join(PKG, 'lib', 'home.mjs')).href;
// The incident's shape: home.mjs imported first, ATELIER_HOME set only afterwards.
const incident = `const h = await import(${JSON.stringify(url)}); process.env.ATELIER_HOME = ${JSON.stringify(path.join(root, 'late'))}; console.log(JSON.stringify([h.HOME, h.paths.config]));`;

for (const [name, vars] of [['a test run', { NODE_TEST_CONTEXT: 'child-v8' }], ['an agent’s shell', { ATELIER_TASK: 'ab12' }]]) {
  test(`${name}: the incident’s import lands in a throwaway folder`, () => {
    const r = child(['--input-type=module', '-e', incident], { ...unset, ...vars });
    assert.equal(r.status, 0, r.stderr);
    const [used, config] = JSON.parse(r.stdout);
    assert.ok(!same(used, REAL), used);
    assert.match(path.basename(used), /^atelier-throwaway-/);
    assert.equal(path.dirname(config), used);
    assert.ok(!fs.existsSync(used), 'and it is removed when the process ends');
    assert.equal(/throwaway folder/.test(r.stderr), !vars.NODE_TEST_CONTEXT, 'said out loud outside tests');
  });

  test(`${name}: naming the owner’s home stops with a plain error`, () => {
    const r = child(['--input-type=module', '-e', incident], { ...unset, ...vars, ATELIER_HOME: REAL });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /must not touch\. Set ATELIER_HOME to a temporary folder/);
    assert.equal(r.stdout, '');
  });
}

test('an installed copy’s own programs get the real home from a task agent’s shell', () => {
  // A copy outside any worktree, holding only home.mjs and programs that print the folder.
  const installed = path.join(root, 'copy');
  fs.mkdirSync(path.join(installed, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(installed, 'bin'));
  fs.copyFileSync(path.join(PKG, 'lib', 'home.mjs'), path.join(installed, 'lib', 'home.mjs'));
  const print = from => `import { HOME } from '${from}'; console.log(HOME);\n`;
  fs.writeFileSync(path.join(installed, 'bin', 'atelier.mjs'), print('../lib/home.mjs'));
  fs.writeFileSync(path.join(installed, 'lib', 'helper.mjs'), print('./home.mjs'));
  for (const program of ['bin/atelier.mjs', 'lib/helper.mjs']) {
    const r = child([path.join(installed, program)], { ...unset, ATELIER_TASK: 'ab12', USERPROFILE: os.userInfo().homedir, HOME: os.userInfo().homedir });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(same(r.stdout.trim(), REAL), `${program}: ${r.stdout}`);
  }
});

test('an agent’s shell can’t start a dashboard on the owner’s home', () => {
  const may = (env, at = owner, agent = false) => () => home.assertMayServe({ env, home: at, owner, agent });
  assert.throws(may({ ATELIER_TASK: 'ab12' }), /can’t start a dashboard/);
  assert.throws(may({ ATELIER_ROLE: 'lead', ATELIER_TASK: '' }), /file an ask/);
  assert.throws(may({}, owner, true), /can’t start a dashboard/);
  assert.doesNotThrow(may({}), 'the owner, the scheduled task and an approved restart');
  assert.doesNotThrow(may({ ATELIER_TASK: 'ab12' }, path.join(root, 'trial')), 'a trial on a made-up home');
});
