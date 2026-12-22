// The relay (lib/agent-relay.mjs; docs/agent-account-gaps.md, gaps 1 and 2): the bridge starts it with a short command
// line and it starts the real program, so a program behaves the same with it as without: arguments of any length and
// content, input, output, exit code, environment, console mode and stopping. Also the account's own temp folders and
// their clearing. The relay runs here as the current user, found the way the account finds it: through the shim in
// <agentRoot>\tools\bin. The last tests run it as the real agent account, from a throwaway agent root, and are
// skipped unless you give them one:
//   ATELIER_TEST_AGENT_ACCOUNT=<user> ATELIER_TEST_AGENT_CRED=<Export-Clixml credential file>
//   ATELIER_TEST_AGENT_TRIAL=<a new folder's path, somewhere the account may write; made and removed by the test>
//   [ATELIER_TEST_AGENT_PYTHON=<a python.exe the account can run>] node --test test/agent-relay.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-relay-')));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
// The temp folder is under the profile, and anything there is dropped from the agents' Path: move the profile away.
process.env.USERPROFILE = path.join(tmp, 'profile');
const agentRoot = path.join(tmp, 'agent root');
const setConfig = o => fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'config.json'), JSON.stringify({ agentRoot, ...o }));
setConfig({});
const PKG = path.resolve(import.meta.dirname, '..');
const shimIn = (root, version) => {
  fs.mkdirSync(path.join(root, 'tools', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tools', 'bin', 'atelier.cmd'), `@echo off\r\n"${process.execPath}" "${path.join(version, 'bin', 'atelier.mjs')}" %*\r\n`);
};
shimIn(agentRoot, PKG);

const bridge = await import('../lib/bridge.mjs');
const relay = await import('../lib/agent-relay.mjs');
const agentgit = await import('../lib/agentgit.mjs');
const agentcli = await import('../lib/agentcli.mjs');
const { killTree } = await import('../lib/runner.mjs');

const started = new Set(); // ChildProcess objects, never bare pids (see test/bridge.test.mjs)
after(() => {
  for (const c of started) if (c.exitCode === null && c.signalCode === null) try { killTree(c.pid); } catch { /* gone */ }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
const win = process.platform === 'win32';
const skip = !win && 'Windows only';
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function gone(pids, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 200))) if (!pids.some(alive)) return true;
  return false;
}
function start(exe, args, opts = {}) {
  const child = bridge.spawnAgent(exe, args, { self: true, cwd: tmp, ...opts });
  started.add(child);
  return child;
}
function finish(child, input) {
  const out = [], err = [];
  child.stdout.on('data', d => out.push(d));
  child.stderr.on('data', d => err.push(d));
  if (input !== undefined) child.stdin.end(input);
  return new Promise(r => child.on('close', code => r({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString() })));
}
// Says what it was given, and who its parent is: the bridge's own process when there is no relay between them.
const DUMP = 'process.stdout.write(JSON.stringify({argv:process.argv.slice(1),env:process.env,ppid:process.ppid,cwd:process.cwd()}))';
const TREE = 'const c=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});process.stdout.write(JSON.stringify([process.ppid,process.pid,c.pid])+"\\n");setInterval(()=>{},1000)';
const firstLine = child => new Promise((r, no) => {
  let b = '', e = '';
  child.stderr.on('data', d => { e += d; });
  child.stdout.on('data', d => { b += d; if (b.includes('\n')) r(b.split('\n')[0]); });
  child.on('close', code => no(new Error(`ended (${code}) before its first line: ${e}`)));
});

const ODD = ['a b', '', 'say "hi"', 'end\\', 'C:\\with space\\', 'a\\\\"b', 'line one\nline two\r\nthree', 'żółć 日本語 🌙', '%PATH% & | < > ^ !', "it's", '\ttab', '--x={"a":"b c"}', ''];

test('arguments arrive exactly as sent, short or thousands of characters long', { skip }, async () => {
  for (const args of [ODD, [...ODD, 'x'.repeat(12_000), JSON.stringify({ hooks: Array(60).fill({ cmd: 'node "a b.mjs" \\ & more' }) })]]) {
    const child = start(process.execPath, ['-e', DUMP, ...args]);
    const r = await finish(child, '');
    assert.equal(r.code, 0, r.err);
    const got = JSON.parse(r.out);
    assert.deepEqual(got.argv, args);
    assert.notEqual(got.ppid, child.pid, 'the relay is between the bridge and the program');
    assert.equal(got.cwd, tmp);
  }
});

test("the program's environment is what the bridge was given: the relay's variable is gone", { skip }, async () => {
  const vars = { ATELIER_TASK: 't1', GREETING: 'zażółć\n"two lines"' };
  const got = JSON.parse((await finish(start(process.execPath, ['-e', DUMP], { vars }), '')).out).env;
  assert.deepEqual(got, bridge.agentEnv(vars));
  assert.equal(got[relay.START], undefined);
});

test('input and output pass through byte for byte, and the exit code comes back', { skip }, async () => {
  const input = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 256));
  const r = await finish(start(process.execPath, ['-e', 'process.stdin.on("end",()=>{process.stderr.write("to err");process.exitCode=9}).pipe(process.stdout)']), input);
  assert.ok(r.out.equals(input), `${r.out.length} of ${input.length} bytes came back`);
  assert.equal(r.err, 'to err');
  assert.equal(r.code, 9);
  // As large as Windows' own crash codes, which don't fit a signed number.
  const crash = code => finish(start(process.execPath, ['-e', `process.exit(${code})`]), '');
  assert.equal((await crash(-1073741819)).code >>> 0, 0xC0000005);
});

test("the runner's own calls go through it too: a long shell command, git and a .cmd", { skip }, () => {
  const long = 'y'.repeat(3000);
  const sh = agentgit.runAsAgent(`"${process.execPath}" -e "console.log(process.argv[1].length)" ${long} && echo second`, [], { shell: true, self: true, cwd: tmp });
  assert.deepEqual([sh.status, sh.stdout.split(/\s+/).filter(Boolean)], [0, ['3000', 'second']], sh.stderr);
  const cmd = path.join(tmp, 'a tool.cmd');
  fs.writeFileSync(cmd, '@echo off\r\necho [%~1] [%~2]\r\nexit /b 5\r\n');
  const c = agentgit.runAsAgent(cmd, ['one two', 'three'], { self: true, cwd: tmp });
  assert.deepEqual([c.status, c.stdout.trim()], [5, '[one two] [three]'], c.stderr);
});

test('stopping the bridge ends the relay, the program and what it started', { skip }, async () => {
  for (const stop of [c => killTree(c.pid), c => process.kill(c.pid)]) {
    const child = start(process.execPath, ['-e', TREE]);
    const pids = JSON.parse(await firstLine(child));
    assert.ok(pids.every(alive));
    stop(child);
    assert.ok(await gone([child.pid, ...pids]), 'something outlived the bridge');
  }
});

test('console mode: the program has the console, and its exit code comes back', { skip }, async () => {
  const file = path.join(tmp, 'console.json');
  const code = 'const t=require("tty");require("fs").writeFileSync(process.argv[1],JSON.stringify([0,1,2].map(n=>t.isatty(n))));process.exit(3)';
  const r = await finish(start(process.execPath, ['-e', code, file], { mode: 'console' }));
  assert.equal(r.code, 3, r.err);
  assert.ok(Number.isInteger(JSON.parse(r.out).pid));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [true, true, true]);
});

test('a program that cannot start is one plain line and exit 70', { skip }, async () => {
  const r = await finish(start(path.join(tmp, 'nothing here.exe'), []), '');
  assert.equal(r.code, 70);
  assert.match(r.err, /^atelier bridge: could not start .*nothing here\.exe: /m);
});

test('the relay runs from the published copy alone, and Atelier publishes it', () => {
  assert.ok(agentcli.PARTS.includes('lib'));
  const imports = [...fs.readFileSync(path.join(PKG, 'lib', 'agent-relay.mjs'), 'utf8').matchAll(/from '([^']+)'/g)].map(m => m[1]);
  assert.ok(imports.length && imports.every(i => i.startsWith('node:')), imports.join(', '));
});

test("the account's temp and uv cache sit in its own profile, and pytest makes no cache folder", () => {
  const f = relay.accountFolders(path.join('C:', 'Users', 'someone'));
  assert.equal(f.TEMP, f.TMP);
  for (const d of Object.values(f)) assert.ok(d.startsWith(path.join('C:', 'Users', 'someone', 'AppData', 'Local') + path.sep), d);
  assert.notEqual(f.TEMP, f.UV_CACHE_DIR);
  const account = { root: agentRoot, account: 'atelier-agent' };
  assert.equal(bridge.agentEnv({}, account).PYTEST_ADDOPTS, '-p no:cacheprovider');
  assert.equal(bridge.agentEnv({ PYTEST_ADDOPTS: '-q' }, account).PYTEST_ADDOPTS, '-q -p no:cacheprovider', "a project's own options stay");
  assert.equal(bridge.agentEnv({}, { root: agentRoot, account: '' }).PYTEST_ADDOPTS, undefined, 'unchanged without the account');
});

test('clearing temp: old files and emptied folders go, new ones and what a link points at stay', async () => {
  const dir = path.join(tmp, 'temp'), outside = path.join(tmp, 'outside');
  for (const d of [path.join(dir, 'old', 'deep'), path.join(dir, 'mixed'), outside]) fs.mkdirSync(d, { recursive: true });
  const write = p => fs.writeFileSync(p, 'x');
  write(path.join(dir, 'old', 'deep', 'f')); write(path.join(dir, 'mixed', 'f')); write(path.join(outside, 'keep'));
  fs.symlinkSync(outside, path.join(dir, 'link'), 'junction');
  // Unpacked from an archive: written long ago by its own clock, but it only just arrived.
  fs.utimesSync(path.join(dir, 'mixed', 'f'), new Date(0), new Date(0));

  await relay.clearOld(dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['link', 'mixed', 'old'], 'nothing is old yet');
  assert.ok(fs.existsSync(path.join(dir, 'mixed', 'f')));
  await relay.clearOld(dir, { now: Date.now() + 4 * 86_400_000 });
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.ok(fs.existsSync(path.join(outside, 'keep')), 'a link is removed, never followed');
});

// ---- as the real agent account ----
const { ATELIER_TEST_AGENT_ACCOUNT: account, ATELIER_TEST_AGENT_CRED: cred, ATELIER_TEST_AGENT_TRIAL: trial, ATELIER_TEST_AGENT_PYTHON: python } = process.env;
const noAccount = (!win || !account || !cred || !trial) && 'set ATELIER_TEST_AGENT_ACCOUNT, _CRED and _TRIAL to run it';

test('as the real agent account', { skip: noAccount }, async t => {
  assert.ok(!fs.existsSync(trial), `${trial} already exists; give a new folder`);
  const credFile = path.join(process.env.ATELIER_HOME, 'agent-account.xml');
  fs.linkSync(cred, credFile); // a link, not a copy: the password file stays the only one
  setConfig({ agentAccount: account, agentRoot: trial });
  const run = (exe, args, opts = {}) => agentgit.runAsAgent(exe, args, { cwd: trial, timeout: 90_000, ...opts });
  try {
    for (const d of ['home', 'old']) fs.mkdirSync(path.join(trial, d), { recursive: true });

    await t.test('an old copy without the relay is refused in plain words', () => {
      shimIn(trial, path.join(trial, 'old'));
      const r = run('node', ['-e', '0']);
      assert.equal(r.status, 70);
      assert.match(r.stderr, /too old to start programs/);
    });
    agentcli.publish({ repo: PKG, root: trial, source: '' });

    await t.test('a lead-length command line starts, in console mode and streamed', async () => {
      const settings = JSON.stringify({ hooks: Array(60).fill({ command: 'node "C:\\some folder\\x.mjs" watch' }) });
      assert.ok(settings.length > 3000);
      const got = JSON.parse(run('node', ['-e', DUMP, ...ODD, settings]).stdout);
      assert.deepEqual(got.argv, [...ODD, settings]);
      assert.ok(!got.env.TEMP.toLowerCase().startsWith(trial.toLowerCase()));
      assert.match(got.env.TEMP, /\\AppData\\Local\\atelier\\temp$/);
      assert.equal(got.env.TMP, got.env.TEMP);
      assert.match(got.env.UV_CACHE_DIR, /\\AppData\\Local\\atelier\\uv-cache$/);
      t.diagnostic(`arguments: ${settings.length}+ characters; TEMP ${got.env.TEMP}`);
      const file = path.join(trial, 'home', 'console.txt');
      const child = bridge.spawnAgent('node', ['-e', 'require("fs").writeFileSync(process.argv[1],require("os").userInfo().username+" "+process.argv[2].length+" "+process.stdout.isTTY)', file, settings], { mode: 'console', cwd: trial });
      started.add(child);
      const r = await finish(child);
      assert.equal(r.code, 0, r.err);
      assert.equal(fs.readFileSync(file, 'utf8'), `${account} ${settings.length} true`);
    });

    await t.test('git commits with a 1,100 character message', () => {
      const repo = path.join(trial, 'home', 'repo'), message = `Long message\n\n${'word '.repeat(220).trim()}`;
      assert.ok(message.length > 1100);
      agentgit.agentMust(trial, 'init', '-q', repo);
      agentgit.agentMust(repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', message);
      assert.equal(agentgit.agentMust(repo, 'log', '-1', '--format=%B'), message);
      t.diagnostic(`commit message: ${message.length} characters`);
    });

    await t.test('a stop leaves nothing running', async () => {
      for (const stop of [c => killTree(c.pid), c => process.kill(c.pid)]) {
        const child = bridge.spawnAgent('node', ['-e', TREE], { cwd: trial });
        started.add(child);
        const pids = JSON.parse(await firstLine(child));
        assert.ok(pids.every(alive));
        stop(child);
        assert.ok(await gone([child.pid, ...pids]), 'something outlived the bridge');
        t.diagnostic(`stopped, and gone: bridge ${child.pid}, relay, program, its child ${pids.join(', ')}`);
      }
    });

    await t.test("Python's mkdtemp finishes", { skip: !python && 'set ATELIER_TEST_AGENT_PYTHON' }, () => {
      const r = run(python, ['-c', 'import sys,tempfile,os\nd=tempfile.mkdtemp()\nopen(os.path.join(d,"f"),"w").close()\nprint(sys.version.split()[0],d)\nos.remove(os.path.join(d,"f"));os.rmdir(d)']);
      assert.equal(r.status, 0, r.stderr || r.error?.message);
      assert.match(r.stdout, /\\AppData\\Local\\atelier\\temp\\/);
      t.diagnostic(`mkdtemp: ${r.stdout.trim()}`);
    });
  } finally {
    // The account's own files go as the account; the rest is the owner's.
    if (fs.existsSync(path.join(trial, 'tools', 'atelier'))) run('node', ['-e', 'require("fs").rmSync(process.argv[1],{recursive:true,force:true})', path.join(trial, 'home', 'repo')]);
    fs.rmSync(credFile, { force: true });
    setConfig({});
    fs.rmSync(trial, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
});
