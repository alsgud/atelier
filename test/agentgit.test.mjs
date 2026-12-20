// Agent clones and the fetch path (lib/agentgit.mjs; docs/agent-account-design.md section 4, build step 7):
// the owner's base branches reach a bare base\ repo and the agent's own clone and task checkout; the owner side
// takes the work back by the guarded fetch into refs/agent/<id>, during which a hook, core.fsmonitor,
// core.hooksPath (and the trial's other traps) planted in the agent's clone never run (a marker file stays
// empty, while the same traps do fire for the agent's own git, so they are live); a branch tip that doesn't
// descend from the last one taken is refused; and the done-check and suite run as the agent, never falling back
// to the owner; and a whole runner task in the clone keeps proof media out of git, moved out as the agent and
// taken back. Here "the agent" is a plain spawn with the bridge's environment (agentAccount unset), as on any
// PC before setup. The last test runs a check as the real account and is skipped unless you give it one:
//   ATELIER_TEST_AGENT_ACCOUNT=<user> ATELIER_TEST_AGENT_CRED=<Export-Clixml credential file>
//   ATELIER_TEST_AGENT_CWD=<a folder the account may use>  node --test test/agentgit.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
const decisions = await import('../lib/decisions.mjs');
const passcache = await import('../lib/passcache.mjs');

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

test("git lets the agent clone and fetch the owner's base repo, and only because of the trust passed to it", () => {
  const L = ag.layout('proj');
  const home = path.join(tmp, 'no-config-home');
  fs.mkdirSync(home, { recursive: true });
  // Git's own switch for "every repo belongs to someone else", with no config of this PC's to vouch for any.
  const env = { ...process.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_NOSYSTEM: '1', HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home };
  const run = (...args) => spawnSync('git', args, { cwd: tmp, env, encoding: 'utf8', windowsHide: true });
  const bare = L.base.replace(/\\/g, '/');
  const to = path.join(tmp, 'foreign-clone').replace(/\\/g, '/');

  const refused = run('clone', '-q', '--no-checkout', bare, to);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /dubious ownership/);
  const cloned = run(...ag.trustBase(), 'clone', '-q', '--no-checkout', bare, to);
  assert.equal(cloned.status, 0, cloned.stderr);
  // The clone is the agent's own in real life; here the switch makes it foreign too, so vouch for it by name.
  const own = ['-c', `safe.directory=${to}/.git`, '-c', `safe.directory=${to}`, '-C', to];
  // Only the clone is refused by git today; fetch carries the same trust in case a later git checks there too.
  const fetched = run(...own, ...ag.trustBase(), 'fetch', '-q', 'origin');
  assert.equal(fetched.status, 0, fetched.stderr);
});

test("every clone and fetch the agent makes, for a task and for the lead, carries that trust", async () => {
  const { ensureLeadCheckout } = await import('../lib/agentcli.mjs');
  // git logs each command it runs to the file named in the agent's own global config.
  const trace = path.join(tmp, 'agent-git-trace.log').replace(/\\/g, '/');
  const cfg = path.join(agentRoot, 'home', '.gitconfig');
  write(cfg, `[trace2]\n\tnormalTarget = ${trace}\n`);
  try {
    const m = { id: 'tsk3', repo, project: 'traced', base: 'main' };
    ag.ensureCheckout(m);
    ag.ensureCheckout(m);
    ag.syncCheckout(m);
    ensureLeadCheckout('led', repo);
    ensureLeadCheckout('led', repo);
  } finally { fs.rmSync(cfg); }
  const calls = read(trace).split('\n').filter(l => / start .*git(\.exe)?'? .*\b(clone|fetch) -q\b/.test(l));
  assert.equal(calls.filter(l => / clone /.test(l)).length, 2, calls.join('\n'));
  assert.equal(calls.filter(l => / fetch /.test(l)).length, 3, calls.join('\n'));
  for (const l of calls) assert.match(l, /safe\.directory=\S*\/agent\/base\/\*/);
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

test("a task switched back to the owner mid-run still reads its commits from the owner repo, and never runs the owner's git in the clone", () => {
  const m = { id: 'strd', repo, project: 'proj', base: 'main' };
  ag.ensureCheckout(m);
  const wt = ag.checkoutOf(m);
  const sha = agentCommit(wt, 'stranded.txt', 'work\n', 'work before the switch');
  // The owner turns the account off: no agentAccount, and (as on the owner's PC) no agentRoot either.
  fs.writeFileSync(configFile, '{}');
  try {
    assert.equal(ag.enabled(), false);
    const tg = ag.taskGit(m, wt);
    assert.equal(tg.agent, true, 'it stays on the agent side it started on');
    assert.equal(tg.at, repo);
    assert.deepEqual(tg.collect(), { ok: true, sha, moved: true });
    assert.equal(g(repo, 'rev-list', '--count', 'refs/heads/atelier/strd', '^main'), '1', 'the commit is counted in the owner repo');
    const w = tg.write('status', '--porcelain');
    assert.equal(w.ok, false);
    assert.match(w.err, /switched back to your own account/);
    // An ordinary worktree is still the owner's own, as before.
    assert.equal(ag.taskGit(m, repo).agent, false);
  } finally { setConfig({}); }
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

test('with agentAccount set, criteria and holdout commands go through the bridge and never run as the owner', () => {
  const wt = path.join(tmp, 'criteria-wt');
  fs.mkdirSync(wt);
  const ran = name => path.join(tmp, `${name}-ran.txt`);
  const cmd = name => `node -e "require('fs').writeFileSync(process.argv[1], 'x')" "${ran(name)}"`;
  decisions.saveCriteria('proj', { criteria: [{ id: 'AC-1', kind: 'test', verify: cmd('criterion'), status: 'approved' }] });
  write(path.join(decisions.holdoutDir('proj'), 'holdout.json'), JSON.stringify({ command: cmd('holdout') }));
  setConfig({ agentAccount: 'atelier-agent-test-nobody' });
  try {
    const v = decisions.verify('proj', wt, ['AC-1'], { timeoutMin: 1 });
    const why = win ? /password file is missing/ : /only works on Windows/;
    assert.equal(v.results[0].ok, false);
    assert.match(v.results[0].out, why);
    assert.equal(v.holdout.ok, false);
    assert.match(v.holdout.out, why);
    assert.ok(!fs.existsSync(ran('criterion')) && !fs.existsSync(ran('holdout')), 'neither command ran');
  } finally { setConfig({}); }
  // Unset: both run as before.
  const v = decisions.verify('proj', wt, ['AC-1'], { timeoutMin: 1 });
  assert.equal(v.results[0].ok, true, v.results[0].out);
  assert.equal(v.holdout.ok, true, v.holdout.out);
  assert.ok(fs.existsSync(ran('criterion')) && fs.existsSync(ran('holdout')));
});

test('a link left where the holdout tests are copied is removed, not written through', () => {
  const wt = path.join(tmp, 'linked-wt'), elsewhere = path.join(tmp, 'elsewhere');
  fs.mkdirSync(wt); fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(wt, '.atelier-holdout'), 'junction');
  write(path.join(decisions.holdoutDir('linked'), 'holdout.json'), JSON.stringify({ command: 'node -e "process.exit(0)"' }));
  assert.equal(decisions.runHoldouts('linked', wt, 1).ok, true);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("with agentAccount set, the pass cache's git goes through the bridge, never the owner's git", () => {
  const tree = g(repo, 'rev-parse', 'HEAD^{tree}');
  assert.equal(passcache.treeOf(repo), tree);
  setConfig({ agentAccount: 'atelier-agent-test-nobody' });
  try {
    // The owner's git would answer here; the bridge has no password for this account, so nothing is read.
    assert.equal(passcache.treeOf(repo), null);
    let runs = 0;
    const run = () => { runs++; return { ok: true, code: 0, tail: '' }; };
    passcache.once('suite', repo, run);
    passcache.once('suite', repo, run);
    assert.equal(runs, 2, 'no tree, so nothing is cached');
  } finally { setConfig({}); }
  // The same path with no account (ATELIER_AGENT_CLONES) reads the tree with the agent's git.
  process.env.ATELIER_AGENT_CLONES = '1';
  try {
    assert.equal(passcache.treeOf(repo), tree);
    // A pass on record for the tree the agent's git reports never stands in for a real run.
    passcache.remember(repo, 'criterion');
    assert.ok(passcache.passedAt(repo, 'criterion'));
    let runs = 0;
    assert.equal(passcache.once('criterion', repo, () => { runs++; return { ok: false }; }).ok, false);
    assert.equal(runs, 1);
  } finally { delete process.env.ATELIER_AGENT_CLONES; }
});

test("through the bridge, a shell check's output, exit code and environment are the agent's", { skip: !win && 'Windows only' }, () => {
  const r = ag.runAsAgent('node -e "console.log([process.env.ATELIER_AGENT, process.env.OWNER_ONLY_SECRET, process.env.RUN_KEY].join(\'|\')); process.exit(3)"',
    [], { shell: true, cwd: tmp, self: true, vars: { RUN_KEY: 'k1' }, timeout: 60_000 });
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout.trim(), '1||k1');
});

// ---- the whole runner through the agent clones (ATELIER_AGENT_CLONES=1: the clone path with no account) ----

// A stand-in specialist (ATELIER_CLAUDE): what it does each iteration is FAKE_PLAN[mode][iteration].
const FAKE = `
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
for await (const c of process.stdin) {}
const git = (...a) => spawnSync('git', a, { windowsHide: true, encoding: 'utf8' });
const put = (f, s) => { fs.mkdirSync(f.split('/').slice(0, -1).join('/') || '.', { recursive: true }); fs.writeFileSync(f, s); };
const commit = msg => { git('add', '-A'); git('commit', '-q', '-m', msg); };
const step = process.env.FAKE_MODE + process.env.ATELIER_ITER;
let status = 'DONE';
if (step === 'work1') {
  put('src/made.txt', 'made\\n'); commit('my work');
  put('other.txt', 'not mine\\n'); commit('outside my files');
  put('src/left.txt', 'left uncommitted\\n');
}
if (step === 'rewrite1') { put('src/a.txt', 'a\\n'); commit('first'); status = 'CONTINUE'; }
if (step === 'media1') { put('atelier/design/notes.md', 'notes\\n'); put('atelier/design/evidence/shot.png', 'png one'); git('add', '-f', '--', 'atelier'); commit('work and a screenshot'); status = 'CONTINUE'; }
if (step === 'media2') { put('atelier/design/evidence/later.png', 'png two'); commit('another screenshot'); }
if (step === 'rewrite2') { put('src/a.txt', 'a, rewritten\\n'); git('add', '-A'); git('commit', '-q', '--amend', '-m', 'first, rewritten'); }
console.log(JSON.stringify({ type: 'result', result: 'ATELIER_STATUS: ' + status, usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0 }));
`;
const home = process.env.ATELIER_HOME;
const runRepo = path.join(tmp, 'run-repo');
const CLI = fileURLToPath(new URL('../bin/atelier.mjs', import.meta.url));
function runTask(id, mode, extra = {}) {
  const { paths } = runTask.home;
  const fake = path.join(tmp, 'fake-claude.mjs');
  fs.writeFileSync(fake, FAKE);
  const meta = { id, title: `Clone run ${id}`, status: 'queued', repo: runRepo, base: 'main', autonomy: 'branch', where: 'local', files: 'src/**', check: `"${process.execPath}" -e "process.exit(0)"`, iterations: 1, hours: 1, ...extra };
  fs.writeFileSync(path.join(home, 'board', `${id}.md`), `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\nWork in the agent's clone.\n`);
  const r = spawnSync(process.execPath, [CLI, 'run', id], { env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_CLAUDE: fake, FAKE_MODE: mode, ATELIER_ROLE: '' }, windowsHide: true, encoding: 'utf8', timeout: 240_000 });
  assert.equal(r.status, 0, r.stderr);
  const card = fs.readFileSync(path.join(home, 'board', `${id}.md`), 'utf8');
  const field = k => (card.match(new RegExp(`^${k}: (.*)$`, 'm')) || [])[1] || '';
  return { field, log: fs.readFileSync(path.join(paths.runs, id, 'runner.log'), 'utf8') };
}

test('a task run in the agent clone: work, leftovers and the ownership revert come back by the fetch, and the owner repo gets no worktree', async () => {
  runTask.home = await import('../lib/home.mjs');
  const { writeJson, paths } = runTask.home;
  for (const d of ['board', 'runs', 'lessons']) fs.mkdirSync(path.join(home, d), { recursive: true });
  // The runner starts a detached tick as it exits; holding the tick's lock makes it give up at once.
  fs.writeFileSync(path.join(home, 'tick.lock'), String(process.pid));
  fs.mkdirSync(runRepo);
  g(runRepo, 'init', '-q', '-b', 'main');
  g(runRepo, 'config', 'user.name', 'Owner'); g(runRepo, 'config', 'user.email', 'owner@example.invalid');
  write(path.join(runRepo, 'README.md'), '# run repo\n');
  g(runRepo, 'add', '-A'); g(runRepo, 'commit', '-q', '-m', 'start');
  writeJson(paths.repos, { clonerun: runRepo });

  const { field, log } = runTask('ac1', 'work');
  assert.equal(field('status'), 'review', log);
  assert.equal(field('reason'), 'ready on local branch atelier/ac1');
  assert.equal(path.resolve(field('worktree')), path.join(agentRoot, 'clones', 'clonerun', 'ac1'), 'the task worked in the agent clone');
  // What the owner holds is what the agent made, taken by the fetch: its commit, its leftover, and the revert.
  assert.equal(g(runRepo, 'rev-parse', 'refs/agent/ac1'), g(runRepo, 'rev-parse', 'atelier/ac1'));
  assert.equal(g(runRepo, 'show', 'atelier/ac1:src/made.txt'), 'made');
  assert.equal(g(runRepo, 'show', 'atelier/ac1:src/left.txt'), 'left uncommitted', 'leftovers were committed (as the agent) and taken');
  assert.ok(!g(runRepo, 'ls-tree', '-r', '--name-only', 'atelier/ac1').split('\n').includes('other.txt'), 'the edit outside its files was reverted');
  assert.match(g(runRepo, 'log', '-1', '--format=%s', 'atelier/ac1'), /revert edits outside/);
  // No owner worktree, so nothing of the agent's sits inside the owner's .git.
  assert.ok(!g(runRepo, 'worktree', 'list').includes('ac1'));
  assert.ok(!fs.existsSync(path.join(home, 'worktrees', 'ac1')));
});

test("land brings in a task that ran in an agent's clone from a worktree of the owner repo, never from the clone (q83g)", () => {
  // Agents have since been switched back to the owner (no ATELIER_AGENT_CLONES here); the card still names the clone.
  const cardFile = path.join(home, 'board', 'ac1.md');
  fs.writeFileSync(cardFile, fs.readFileSync(cardFile, 'utf8').replace(/^status: .*$/m, 'status: review\nproject: clonerun'));
  fs.mkdirSync(path.join(home, 'projects'), { recursive: true });
  fs.writeFileSync(path.join(home, 'projects', 'clonerun.json'), JSON.stringify({ alias: 'clonerun', autonomy: 'merge' }));
  const tip = g(runRepo, 'rev-parse', 'atelier/ac1');
  const r = spawnSync(process.execPath, [CLI, 'land', 'ac1'], { env: { ...process.env, ATELIER_ROLE: '' }, windowsHide: true, encoding: 'utf8', timeout: 240_000 });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(g(runRepo, 'rev-parse', 'main'), tip, 'main fast-forwarded to the task branch');
  const card = fs.readFileSync(cardFile, 'utf8');
  assert.equal(path.resolve(card.match(/^worktree: (.*)$/m)[1]), path.join(home, 'worktrees', 'ac1'), 'it landed from an owner worktree');
});

test("an agent that rewrites commits already taken can't land them: the owner's branch stays and the check doesn't count", () => {
  const { field, log } = runTask('ac2', 'rewrite', { iterations: 2 });
  const first = g(runRepo, 'log', '-1', '--format=%s', 'atelier/ac2');
  assert.equal(first, 'first', "the owner's branch is still the first commit");
  assert.notEqual(g(runRepo, 'rev-parse', 'refs/agent/ac2'), g(runRepo, 'rev-parse', 'atelier/ac2'), 'the rewritten tip was fetched, not taken');
  assert.match(log, /refused the agent's branch/);
  assert.equal(field('status'), 'paused', log);
  assert.equal(field('last_check'), 'fail');
});

test("proof media stays out of git in the agent clone too: moved out as the agent, taken back, and the clone's exclude list keeps the next one out", () => {
  const { field, log } = runTask('ac3', 'media', { iterations: 2, role: 'designer', files: 'atelier/design/**' });
  assert.equal(field('status'), 'review', log);
  const tree = g(runRepo, 'ls-tree', '-r', '--name-only', 'atelier/ac3').split('\n');
  assert.ok(tree.includes('atelier/design/notes.md'), 'the work itself was taken');
  assert.ok(!tree.some(f => f.endsWith('.png')), `no screenshot on the owner's branch: ${tree.join(', ')}`);
  assert.equal(g(runRepo, 'rev-parse', 'refs/agent/ac3'), g(runRepo, 'rev-parse', 'atelier/ac3'), 'the commit that moved media out was taken back');
  assert.match(g(runRepo, 'log', '--format=%s', 'atelier/ac3'), /keep proof media out of git/);
  const ev = path.join(runTask.home.agentRunFolder('ac3'), 'evidence', 'from-worktree', 'atelier', 'design', 'evidence');
  assert.equal(fs.readFileSync(path.join(ev, 'shot.png'), 'utf8'), 'png one', 'the committed screenshot is in the run folder');
  assert.equal(fs.readFileSync(path.join(ev, 'later.png'), 'utf8'), 'png two', 'the one the exclude list kept out was copied too');
  const wt = field('worktree');
  assert.match(read(path.join(ag.agentMust(wt, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'info', 'exclude')), /proof screenshots and recordings stay out of git/);
  assert.equal(ag.agentMust(wt, 'ls-files', '--', 'atelier/design/evidence'), '', "no screenshot is tracked in the agent's checkout");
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
