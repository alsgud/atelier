// The spawn bridge (lib/bridge.mjs, lib/bridge.ps1; docs/agent-account-design.md section 5, build step 5):
// agent programs get an allowlisted environment (no owner variables, nothing on Path under the owner's profile);
// without agentAccount spawnAgent is a plain spawn; on Windows the real bridge script streams line by line,
// passes arguments, exit codes and only the given environment, and closing it ends the program's whole tree
// (the job object). Those run the bridge as the current user (opts.self), so they prove the script on any
// Windows PC. The last test runs it as the real agent account and is skipped unless you give it one:
//   ATELIER_TEST_AGENT_ACCOUNT=<user> ATELIER_TEST_AGENT_CRED=<Export-Clixml credential file>
//   [ATELIER_TEST_AGENT_ROOT=C:\atelier-agent] [ATELIER_TEST_AGENT_CWD=<a folder the account may use>]
//   node --test test/bridge.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-bridge-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
// Outside the owner's profile, as the real C:\\atelier-agent is (anything under the profile is dropped from Path).
// Never created: nothing here needs the folders to exist.
const agentRoot = path.join(path.parse(os.tmpdir()).root, `atelier-agent-test-${process.pid}`);
const configFile = path.join(process.env.ATELIER_HOME, 'config.json');
const setConfig = extra => fs.writeFileSync(configFile, JSON.stringify({ agentRoot, ...extra }));
setConfig({});
// Stands in for anything of the owner's: a token in the environment must never reach an agent.
process.env.OWNER_ONLY_SECRET = 'owner-secret-value';

const bridge = await import('../lib/bridge.mjs');
const { killTree, taskVars, atelierEnv, TASK_VARS } = await import('../lib/runner.mjs');

// The processes the tests started, as ChildProcess objects, never bare pids. A pid that has ended is soon another
// process's on Windows: killing remembered numbers here ended whatever held them seconds later (another test file's
// CLI, exit 1 with no output, or any app on the PC). A child still running holds its pid, so killing that one is
// safe, and the bridge's job object ends what it started.
const started = new Set();
after(() => {
  for (const c of started) if (c.exitCode === null && c.signalCode === null) try { killTree(c.pid); } catch { /* already gone */ }
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const win = process.platform === 'win32';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }; // EPERM: alive, but another account's
async function gone(pids, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (!pids.some(alive)) return true;
  return false;
}
// The next stdout line from a child, or null at the time limit.
function lines(child) {
  let buf = '';
  const queue = [], waiting = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', d => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      const l = buf.slice(0, i).trim();
      if (!l) continue;
      if (waiting.length) waiting.shift()(l); else queue.push(l);
    }
  });
  return (ms = 30_000) => queue.length ? Promise.resolve(queue.shift())
    : new Promise(r => { const t = setTimeout(() => r(null), ms); waiting.push(l => { clearTimeout(t); r(l); }); });
}
function finish(child) {
  let out = '', err = '';
  child.stdout?.on('data', d => { out += d; });
  child.stderr?.on('data', d => { err += d; });
  return new Promise(r => child.on('close', code => r({ code, out, err })));
}
const ENV_DUMP = 'process.stdout.write(JSON.stringify({env:process.env,argv:process.argv.slice(1),user:require("os").userInfo().username}))';

function assertAllowlisted(env) {
  assert.equal(env.OWNER_ONLY_SECRET, undefined, 'an owner variable leaked into the agent environment');
  const dirs = (env.Path || env.PATH).split(path.delimiter).filter(Boolean);
  assert.ok(dirs.length, 'the agent has a Path');
  for (const d of dirs) assert.ok(!path.resolve(d).toLowerCase().startsWith(os.homedir().toLowerCase()), `${d} is under the owner's profile`);
  assert.equal(dirs[0], path.join(agentRoot, 'tools', 'bin'), "the agent's own shim folder comes first");
  assert.equal(env.ATELIER_AGENT, '1');
  assert.equal(env.ATELIER_HOME, agentRoot);
  assert.equal(env.ATELIER_VIEW, path.join(agentRoot, 'view'));
  assert.ok(env.TEMP.startsWith(path.join(agentRoot, 'home')), 'TEMP is inside the agent home');
}

test('agentEnv is built from an allowlist: no owner variables, no owner Path, task variables kept', () => {
  const env = bridge.agentEnv({ ATELIER_TASK: 't1', PROJECT_KEY: 'k', Path: 'C:\\evil', PATH: 'C:\\evil' });
  assertAllowlisted(env);
  assert.equal(env.ATELIER_TASK, 't1');
  assert.equal(env.PROJECT_KEY, 'k', "the project's run keys reach the agent");
  assert.ok(!env.Path.includes('C:\\evil'), 'a task variable cannot replace the rebuilt Path');
  assert.equal(env.PATH, undefined, 'only one Path variable');
  if (win) assert.equal(env.SystemRoot, process.env.SystemRoot);
  for (const k of ['APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'CLAUDE_CONFIG_DIR']) assert.ok(env[k].startsWith(agentRoot), `${k} is on the agent side`);
});

test("as the account, uv copies from its cache: a hard link would keep the account's rights and shut the owner out", () => {
  assert.equal(bridge.agentEnv({}, { root: agentRoot, account: 'atelier-agent' }).UV_LINK_MODE, 'copy');
  assert.equal(bridge.agentEnv({}, { root: agentRoot, account: '' }).UV_LINK_MODE, undefined, 'unchanged without the account');
});

test("agentPath drops node or git when they sit under the owner's profile", () => {
  const p = bridge.agentPath(agentRoot, { node: path.join(os.homedir(), 'nvm', 'node.exe'), git: path.join(os.homedir(), 'git', 'cmd') });
  assert.ok(!p.toLowerCase().includes(os.homedir().toLowerCase()), p);
  assert.ok(p.startsWith(path.join(agentRoot, 'tools', 'bin')));
});

test("the agent account gets Git's cmd folder when git was found in mingw64\\bin", { skip: !win && 'Windows only' }, t => {
  const git = path.join(root, 'Git'), mingw = path.join(git, 'mingw64', 'bin'), cmd = path.join(git, 'cmd');
  for (const d of [mingw, cmd]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'git.exe'), ''); }
  const bare = path.join(root, 'bare', 'mingw64', 'bin');
  fs.mkdirSync(bare, { recursive: true });
  // The fake Git is in TEMP, which is under the profile and would be dropped from Path: move the profile away.
  const { USERPROFILE, Path } = process.env;
  t.after(() => Object.assign(process.env, { USERPROFILE, Path }));
  process.env.USERPROFILE = path.join(root, 'profile');
  process.env.Path = mingw;
  const dirs = env => env.Path.split(path.delimiter);

  const agent = dirs(bridge.agentEnv({}, { root: agentRoot, account: 'atelier-agent' }));
  assert.ok(agent.includes(cmd) && !agent.includes(mingw), agent.join(path.delimiter));
  const owner = dirs(bridge.agentEnv({}, { root: agentRoot, account: '' }));
  assert.ok(owner.includes(mingw) && !owner.includes(cmd), 'unchanged without agentAccount');
  assert.ok(bridge.agentPath(agentRoot).split(path.delimiter).includes(cmd), 'the Path setup publishes is the account one');
  assert.ok(bridge.agentPath(agentRoot, { git: bare }).split(path.delimiter).includes(bare), 'no cmd\\git.exe: left alone');
});

test("the runner hands the bridge only the task's own variables", () => {
  const m = { id: 'x1', role: 'backend', project: '', files: 'lib/**' };
  const env = atelierEnv(m, 'D', 'R', 3);
  assert.equal(env.OWNER_ONLY_SECRET, 'owner-secret-value', 'as the owner, runs keep the whole environment as today');
  assert.deepEqual(env[TASK_VARS], taskVars(m, 'D', 'R', 3));
  assert.equal(env[TASK_VARS].OWNER_ONLY_SECRET, undefined);
  assert.equal(env[TASK_VARS].ATELIER_ITER, '3');
  assert.ok(!Object.keys({ ...env }).some(k => typeof k === 'symbol'), 'the task variables are not an environment variable');
});

test('quoteArg follows the Windows rules', () => {
  assert.equal(bridge.quoteArg('plain'), 'plain');
  assert.equal(bridge.quoteArg(''), '""');
  assert.equal(bridge.quoteArg('a b'), '"a b"');
  assert.equal(bridge.quoteArg('say "hi"'), '"say \\"hi\\""');
  assert.equal(bridge.quoteArg('C:\\dir with space\\'), '"C:\\dir with space\\\\"');
  assert.equal(bridge.quoteArg('a\\\\"b c'), '"a\\\\\\\\\\"b c"');
});

test('without agentAccount, spawnAgent is a plain spawn with the allowlisted environment', async () => {
  const child = bridge.spawnAgent(process.execPath, ['-e', ENV_DUMP, 'one arg'], { cwd: root, vars: { ATELIER_TASK: 't2' } });
  assert.equal(child.spawnfile, process.execPath, 'no bridge in between');
  child.stdin.end();
  const r = await finish(child);
  assert.equal(r.code, 0, r.err);
  const got = JSON.parse(r.out);
  assertAllowlisted(got.env);
  assert.equal(got.env.ATELIER_TASK, 't2');
  assert.deepEqual(got.argv, ['one arg']);
  assert.equal(got.user, os.userInfo().username);
});

test('with agentAccount set, a program not on the agent Path is refused with a plain next step', { skip: !win && 'Windows only' }, () => {
  setConfig({ agentAccount: 'atelier-agent' });
  try {
    assert.throws(() => bridge.spawnAgent('no-such-program-xyz', []), /isn't on the agent account's Path.*tools\\bin/);
  } finally { setConfig({}); }
});

test('through the bridge: arguments, exit code and exactly the given environment', { skip: !win && 'Windows only' }, async () => {
  const args = ['-e', `${ENV_DUMP};process.exitCode=7`, 'a b', 'q"x', 'end\\', '', 'C:\\path with space\\'];
  const child = bridge.spawnAgent(process.execPath, args, { self: true, cwd: root, vars: { ATELIER_TASK: 't3' } });
  started.add(child);
  assert.match(child.spawnfile, /powershell\.exe$/i, 'it goes through the bridge script');
  child.stdin.end();
  const r = await finish(child);
  assert.equal(r.code, 7, `the program's exit code comes back. stderr: ${r.err}`);
  const got = JSON.parse(r.out);
  assert.deepEqual(got.argv, args.slice(2));
  // The bridge itself runs with the owner's environment; the program must get only the allowlist.
  assertAllowlisted(got.env);
  assert.equal(got.env.ATELIER_TASK, 't3');
  assert.deepEqual(Object.keys(got.env).sort(), Object.keys(bridge.agentEnv({ ATELIER_TASK: 't3' })).sort(), 'nothing added on the way');
});

test('through the bridge: the program streams in and out line by line', { skip: !win && 'Windows only' }, async () => {
  const echo = 'process.stdin.setEncoding("utf8");let b="";process.stdin.on("data",d=>{b+=d;let i;while((i=b.indexOf("\\n"))>=0){const l=b.slice(0,i).trim();b=b.slice(i+1);if(l)process.stdout.write(JSON.stringify({echo:l})+"\\n");}});process.stdin.on("end",()=>process.exit(0))';
  const child = bridge.spawnAgent(process.execPath, ['-e', echo], { self: true, cwd: root });
  started.add(child);
  const next = lines(child);
  const done = new Promise(r => child.on('close', r));
  for (const word of ['one', 'two', 'three']) {
    child.stdin.write(word + '\n');
    const reply = await next();
    assert.ok(reply, `no reply to '${word}': the output does not stream`);
    assert.equal(JSON.parse(reply).echo, word);
  }
  child.stdin.end();
  assert.equal(await done, 0, 'closing stdin ends the program (claude -p reads its prompt to the end)');
});

const TREE = 'const {spawn}=require("child_process");const c=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});process.stdout.write(JSON.stringify({parent:process.pid,child:c.pid})+"\\n");setInterval(()=>{},1000)';

async function startTree(opts = {}) {
  const child = bridge.spawnAgent(process.execPath, ['-e', TREE], { self: true, cwd: root, ...opts });
  started.add(child);
  child.stderr.on('data', d => process.stderr.write(d));
  const line = await lines(child)();
  assert.ok(line, 'the program reported its second process');
  const ids = JSON.parse(line);
  assert.ok(alive(ids.parent) && alive(ids.child), 'both are running before the kill');
  return { child, ids };
}

test('ending only the bridge ends the program and everything it started (the job object)', { skip: !win && 'Windows only' }, async () => {
  const { child, ids } = await startTree();
  process.kill(child.pid); // TerminateProcess on the bridge alone: no tree walk, so only the job can end the rest
  assert.ok(await gone([child.pid, ids.parent, ids.child]), 'the program and its child outlived the bridge');
});

test('killTree on the bridge pid ends the whole tree, as the runner does today', { skip: !win && 'Windows only' }, async () => {
  const { child, ids } = await startTree();
  killTree(child.pid);
  assert.ok(await gone([child.pid, ids.parent, ids.child]));
});

test('console mode: the bridge reports the pid and passes the exit code', { skip: !win && 'Windows only' }, async () => {
  const child = bridge.spawnAgent(process.execPath, ['-e', 'process.exit(3)'], { self: true, cwd: root, mode: 'console' });
  started.add(child);
  const r = await finish(child);
  assert.equal(r.code, 3, r.err);
  assert.ok(Number.isInteger(JSON.parse(r.out.trim()).pid));
});

// The script itself, sent requests lib/bridge.mjs never sends: it must refuse plainly and start nothing.
function rawBridge(request) {
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, '..', 'lib', 'bridge.ps1')], { windowsHide: true });
  started.add(child);
  const r = finish(child);
  child.stdin.end(request + '\n');
  return r;
}

test('the bridge refuses to start anything without an account, a password file or a valid request', { skip: !win && 'Windows only' }, async () => {
  const marker = path.join(root, 'ran.txt');
  const exe = process.execPath, argline = `-e "require('fs').writeFileSync(process.argv[1],'x')" "${marker}"`;
  const cases = [
    [JSON.stringify({ exe, argline }), /no agent account was given/],
    [JSON.stringify({ exe, argline, credFile: path.join(root, 'missing.xml') }), /password file is missing.*atelier setup agent-account/],
    ['not json', /not valid JSON/],
    [JSON.stringify({ exe, argline, self: true, mode: 'weird' }), /unknown mode/],
  ];
  for (const [request, why] of cases) {
    const r = await rawBridge(request);
    assert.equal(r.code, 70, `${request}: ${r.err}`);
    assert.match(r.err, /^atelier bridge: /m);
    assert.match(r.err, why);
  }
  assert.ok(!fs.existsSync(marker), 'nothing was started');
});

// On this PC, once `atelier setup agent-account` exists (step 6) or with the trial's account: the real thing.
const account = process.env.ATELIER_TEST_AGENT_ACCOUNT, cred = process.env.ATELIER_TEST_AGENT_CRED;
test('as the real agent account: streams node -e and kills its tree', { skip: (!win || !account || !cred) && 'set ATELIER_TEST_AGENT_ACCOUNT and ATELIER_TEST_AGENT_CRED to run it' }, async () => {
  const realRoot = process.env.ATELIER_TEST_AGENT_ROOT || bridge.AGENT_ROOT;
  fs.writeFileSync(configFile, JSON.stringify({ agentAccount: account, agentRoot: realRoot }));
  fs.copyFileSync(cred, path.join(process.env.ATELIER_HOME, 'agent-account.xml'));
  try {
    const cwd = process.env.ATELIER_TEST_AGENT_CWD || path.join(realRoot, 'home');
    const node = bridge.resolveOn('node', bridge.agentPath(realRoot));
    assert.ok(node, "node is on the agent account's Path");
    const who = 'const os=require("os");process.stdin.setEncoding("utf8");let b="";process.stdin.on("data",d=>{b+=d;let i;while((i=b.indexOf("\\n"))>=0){const l=b.slice(0,i).trim();b=b.slice(i+1);if(l==="spawn"){const c=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});process.stdout.write(JSON.stringify({parent:process.pid,child:c.pid})+"\\n");}else if(l)process.stdout.write(JSON.stringify({user:os.userInfo().username,echo:l,secret:process.env.OWNER_ONLY_SECRET||null})+"\\n");}});setInterval(()=>{},1000)';
    const child = bridge.spawnAgent('node', ['-e', who], { cwd });
    started.add(child);
    let err = ''; child.stderr.on('data', d => { err += d; });
    const next = lines(child);
    for (const word of ['one', 'two']) {
      child.stdin.write(word + '\n');
      const reply = await next(60_000);
      assert.ok(reply, `no reply to '${word}'. ${err}`);
      const r = JSON.parse(reply);
      assert.equal(r.echo, word);
      assert.equal(r.user.toLowerCase(), account.toLowerCase(), 'it runs as the agent account');
      assert.equal(r.secret, null);
    }
    child.stdin.write('spawn\n');
    const ids = JSON.parse(await next(60_000));
    killTree(child.pid);
    assert.ok(await gone([child.pid, ids.parent, ids.child]), "the agent's tree outlived killTree");
  } finally {
    fs.rmSync(path.join(process.env.ATELIER_HOME, 'agent-account.xml'), { force: true });
    setConfig({});
  }
});
