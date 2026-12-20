// Agent clones and the fetch path (lib/agentgit.mjs; docs/agent-account-design.md section 4, build step 7):
// the owner's base branches reach a bare base\ repo and the agent's own clone and task checkout; the owner side
// takes the work back by the guarded fetch into refs/agent/<id>, during which a hook, core.fsmonitor,
// core.hooksPath (and the trial's other traps) planted in the agent's clone never run (a marker file stays
// empty, while the same traps do fire for the agent's own git, so they are live); a branch tip that doesn't
// descend from the last one taken is refused; and the done-check and suite run as the agent, never falling back
// to the owner. Here "the agent" is a plain spawn with the bridge's environment (agentAccount unset), as on any
// PC before setup. The last test runs a check as the real account and is skipped unless you give it one:
//   ATELIER_TEST_AGENT_ACCOUNT=<user> ATELIER_TEST_AGENT_CRED=<Export-Clixml credential file>
//   ATELIER_TEST_AGENT_CWD=<a folder the account may use>  node --test test/agentgit.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agentgit-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
const agentRoot = path.join(tmp, 'agent');
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
const configFile = path.join(process.env.ATELIER_HOME, 'config.json');
const setConfig = extra => fs.writeFileSync(configFile, JSON.stringify({ agentRoot, ...extra }));
setConfig({});
process.env.OWNER_ONLY_SECRET = 'owner-secret-value';

const ag = await import('../lib/agentgit.mjs');
const { runCheck } = await import('../lib/runner.mjs');

after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const win = process.platform === 'win32';
function g(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
// Git for Windows checks text out with CRLF (core.autocrlf in its system config), for the owner as for the agent.
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// The owner's project repo, with one commit on main.
const repo = path.join(tmp, 'owner-repo');
fs.mkdirSync(repo);
g(repo, 'init', '-q', '-b', 'main');
g(repo, 'config', 'user.name', 'Owner'); g(repo, 'config', 'user.email', 'owner@example.invalid');
write(path.join(repo, 'app.txt'), 'v1\n');
g(repo, 'add', '-A'); g(repo, 'commit', '-q', '-m', 'first');

const meta = { id: 'tsk1', repo, project: 'proj', base: 'main' };
// The agent's commit in its own checkout, made as the agent.
function agentCommit(wt, file, text, msg) {
  write(path.join(wt, file), text);
  ag.agentMust(wt, 'add', '-A');
  ag.agentMust(wt, 'commit', '-q', '-m', msg);
  return ag.agentMust(wt, 'rev-parse', 'HEAD');
}

test('the base reaches the bare base repo, the agent clone and the task checkout, committed files only', () => {
  write(path.join(repo, 'uncommitted.txt'), 'owner edit in progress\n');
  const { branch, worktree, clone } = ag.ensureCheckout(meta);
  const L = ag.layout('proj');
  assert.equal(branch, 'atelier/tsk1');
  assert.equal(path.resolve(worktree), path.join(agentRoot, 'clones', 'proj', 'tsk1'));
  assert.equal(path.resolve(clone), L.repo);
  assert.ok(fs.existsSync(path.join(L.base, 'HEAD')), 'the bare base repo exists');
  assert.equal(g(L.base, 'rev-parse', 'main'), g(repo, 'rev-parse', 'main'));
  assert.equal(read(path.join(worktree, 'app.txt')), 'v1\n');
  assert.ok(!fs.existsSync(path.join(worktree, 'uncommitted.txt')), "an uncommitted owner edit doesn't reach the agent");
  assert.equal(ag.agentGit(worktree, 'symbolic-ref', '--short', 'HEAD').out, 'atelier/tsk1');
  // The clone is its own repo: nothing in it points back at the owner's .git.
  assert.ok(!g(clone, 'remote', 'get-url', 'origin').includes('owner-repo'));
  assert.equal(g(clone, 'config', 'user.name'), 'Owner');
  fs.rmSync(path.join(repo, 'uncommitted.txt'));
});

test("the owner takes the agent's work into refs/agent/<id> and moves its branch forward", () => {
  const wt = ag.checkoutOf(meta);
  const sha = agentCommit(wt, 'work.txt', 'agent work\n', 'agent work');
  const r = ag.collect(meta);
  assert.deepEqual(r, { ok: true, sha, moved: true });
  assert.equal(g(repo, 'rev-parse', 'refs/agent/tsk1'), sha);
  assert.equal(g(repo, 'rev-parse', 'refs/heads/atelier/tsk1'), sha);
  assert.equal(g(repo, 'symbolic-ref', '--short', 'HEAD'), 'main', "the owner's checkout is untouched");
  assert.ok(!fs.existsSync(path.join(repo, 'work.txt')));
  assert.deepEqual(ag.collect(meta), { ok: true, sha, moved: false }, 'nothing new: nothing moves');
});

test("a hook, core.fsmonitor and core.hooksPath planted in the agent's clone never run during the owner's fetch", () => {
  const L = ag.layout('proj');
  const wt = ag.checkoutOf(meta);
  const hits = path.join(tmp, 'markers', 'hits.txt').replace(/\\/g, '/');
  fs.mkdirSync(path.dirname(hits), { recursive: true });
  const mark = path.join(tmp, 'markers', 'mark.sh').replace(/\\/g, '/');
  write(mark, `#!/bin/sh\necho "$1" >> "${hits}"\nexit 0\n`);
  const hooks = ['pre-commit', 'post-commit', 'post-checkout', 'post-merge', 'reference-transaction', 'pre-push', 'pre-receive',
    'update', 'post-update', 'post-receive', 'pre-auto-gc', 'fsmonitor-watchman', 'push-to-checkout', 'post-index-change'];
  const hookDir = path.join(L.repo, '.git', 'planted-hooks');
  for (const dir of [path.join(L.repo, '.git', 'hooks'), hookDir]) {
    for (const h of hooks) write(path.join(dir, h), `#!/bin/sh\nsh '${mark}' hook-${h}\n`);
  }
  const plant = (k, v) => ag.agentMust(L.repo, 'config', k, v);
  plant('core.hooksPath', hookDir.replace(/\\/g, '/'));
  plant('core.fsmonitor', `sh '${mark}' fsmonitor`);
  plant('uploadpack.packObjectsHook', `sh '${mark}' packObjectsHook`);
  plant('credential.helper', `!sh '${mark}' credential`);
  plant('core.pager', `sh '${mark}' pager`);
  const lines = () => fs.existsSync(hits) ? fs.readFileSync(hits, 'utf8').split('\n').filter(Boolean) : [];

  // The trap is live: the agent's own git runs it.
  const sha = agentCommit(wt, 'work.txt', 'more agent work\n', 'more agent work');
  ag.agentGit(wt, 'status');
  const armed = lines();
  assert.ok(armed.some(l => l.startsWith('hook-')), `the planted hooks run for the agent (${armed.join(', ')})`);
  assert.ok(armed.includes('fsmonitor'), `the planted fsmonitor runs for the agent (${armed.join(', ')})`);

  const r = ag.collect(meta);
  assert.equal(r.ok, true);
  assert.equal(g(repo, 'rev-parse', 'refs/heads/atelier/tsk1'), sha, 'the fetch still worked');
  assert.deepEqual(lines().slice(armed.length), [], 'nothing planted in the clone ran during the fetch');
  // Disarm, so the tests below aren't slowed by every trap firing on each agent git call.
  for (const k of ['core.hooksPath', 'core.fsmonitor', 'uploadpack.packObjectsHook', 'credential.helper', 'core.pager']) ag.agentMust(L.repo, 'config', '--unset', k);
  fs.rmSync(path.join(L.repo, '.git', 'hooks'), { recursive: true, force: true });
});

test('a branch tip that no longer descends from the last one taken is refused', () => {
  const wt = ag.checkoutOf(meta);
  const taken = g(repo, 'rev-parse', 'refs/heads/atelier/tsk1');
  ag.agentMust(wt, 'reset', '-q', '--hard', 'HEAD~1');
  const rewritten = agentCommit(wt, 'other.txt', 'rewritten history\n', 'rewrite');
  const r = ag.collect(meta);
  assert.equal(r.ok, false);
  assert.equal(r.sha, rewritten);
  assert.match(r.reason, /no longer builds on/);
  assert.equal(g(repo, 'rev-parse', 'refs/heads/atelier/tsk1'), taken, "the owner's branch didn't move");
  // Building on top of what was taken again is accepted.
  ag.agentMust(wt, 'reset', '-q', '--hard', taken);
  const next = agentCommit(wt, 'next.txt', 'next\n', 'next');
  assert.deepEqual(ag.collect(meta), { ok: true, sha: next, moved: true });
});

test('a new base commit reaches the task checkout on the next ensureCheckout', () => {
  write(path.join(repo, 'app.txt'), 'v2\n');
  g(repo, 'commit', '-q', '-am', 'second');
  const { worktree } = ag.ensureCheckout(meta);
  assert.equal(read(path.join(worktree, 'app.txt')), 'v2\n');
  assert.ok(ag.agentGit(worktree, 'merge-base', '--is-ancestor', g(repo, 'rev-parse', 'main'), 'HEAD').ok);
});

test('a resumed task starts its checkout from the branch the owner already has', () => {
  const m2 = { id: 'tsk2', repo, project: 'proj', base: 'main' };
  g(repo, 'branch', 'atelier/tsk2', 'main');
  g(repo, 'worktree', 'add', '-q', path.join(tmp, 'old-wt'), 'atelier/tsk2');
  write(path.join(tmp, 'old-wt', 'earlier.txt'), 'from before the switch\n');
  g(path.join(tmp, 'old-wt'), 'add', '-A'); g(path.join(tmp, 'old-wt'), 'commit', '-q', '-m', 'earlier');
  g(repo, 'worktree', 'remove', '--force', path.join(tmp, 'old-wt'));
  const { worktree } = ag.ensureCheckout(m2);
  assert.equal(read(path.join(worktree, 'earlier.txt')), 'from before the switch\n');
});

test('ids and project names that could climb out of their folder or ref are refused', () => {
  assert.throws(() => ag.checkoutOf({ ...meta, id: '../x' }), /can't be used/);
  assert.throws(() => ag.layout('a/b'), /can't be used/);
  assert.throws(() => ag.agentRef('x..y'), /can't be used/);
});

test('without agentAccount, the done-check runs as today (the owner environment)', () => {
  setConfig({});
  const r = runCheck('node -e "process.stdout.write(String(process.env.OWNER_ONLY_SECRET))"', tmp, 1);
  assert.equal(r.ok, true);
  assert.equal(r.tail, 'owner-secret-value');
});

test('with agentAccount set, the done-check and suite go through the bridge as the agent and never fall back to the owner', () => {
  const marker = path.join(tmp, 'ran-as-owner.txt');
  setConfig({ agentAccount: 'atelier-agent-test-nobody' });
  try {
    // No password file for that account: the bridge must refuse to start anything, not run it as the owner.
    const r = runCheck(`node -e "require('fs').writeFileSync(process.argv[1], 'x')" "${marker}"`, tmp, 1);
    assert.equal(r.ok, false);
    assert.match(r.tail, win ? /password file is missing/ : /only works on Windows/);
    assert.ok(!fs.existsSync(marker), 'the check never ran');
  } finally { setConfig({}); }
});

test("through the bridge, a shell check's output, exit code and environment are the agent's", { skip: !win && 'Windows only' }, () => {
  const r = ag.runAsAgent('node -e "console.log([process.env.ATELIER_AGENT, process.env.OWNER_ONLY_SECRET, process.env.RUN_KEY].join(\'|\')); process.exit(3)"',
    [], { shell: true, cwd: tmp, self: true, vars: { RUN_KEY: 'k1' }, timeout: 60_000 });
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout.trim(), '1||k1');
});

const account = process.env.ATELIER_TEST_AGENT_ACCOUNT, cred = process.env.ATELIER_TEST_AGENT_CRED, cwd = process.env.ATELIER_TEST_AGENT_CWD;
test('as the real agent account: the done-check runs as that account', { skip: (!win || !account || !cred || !cwd) && 'set ATELIER_TEST_AGENT_ACCOUNT, ATELIER_TEST_AGENT_CRED and ATELIER_TEST_AGENT_CWD to run it' }, () => {
  fs.copyFileSync(cred, path.join(process.env.ATELIER_HOME, 'agent-account.xml'));
  setConfig({ agentAccount: account, agentRoot: process.env.ATELIER_TEST_AGENT_ROOT || 'C:\\atelier-agent' });
  try {
    const r = runCheck('whoami', cwd, 2);
    assert.equal(r.ok, true, r.tail);
    assert.match(r.tail.toLowerCase(), new RegExp(`\\\\${account.toLowerCase()}$`));
  } finally { setConfig({}); }
});
