// atelier/scripts/repair-agent-tools.mjs, on a throwaway folder with the faults 66uc's tests left in the real one:
// the repair, the dry run, the refusals, a failed check, a second run, and what it doesn't recognise left alone.
// Also the old tools\bin\claude.exe the sign-in script left: gone afterwards, so the agents' Path finds claude.cmd,
// but kept and reported while a program runs from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-repair-test-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_AGENT;
fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = await import(pathToFileURL(path.join(PKG, 'atelier', 'scripts', 'repair-agent-tools.mjs')).href);
const bridge = await import(pathToFileURL(path.join(PKG, 'lib', 'bridge.mjs')).href);
const win = { skip: process.platform !== 'win32' && 'Windows only' };
test.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

// A stand-in Atelier that starts and answers like `atelier help`.
const repo = path.join(tmp, 'repo');
put(path.join(repo, 'package.json'), '{"version":"0.1.0"}');
put(path.join(repo, 'bin', 'atelier.mjs'), "console.log('atelier — stand-in help');\n");
git(repo, 'init', '-q', '-b', 'main');
git(repo, 'add', '.');
git(repo, 'commit', '-qm', 'one');
const inMain = git(repo, 'rev-parse', 'HEAD');
put(path.join(repo, 'note'), 'two');
git(repo, 'add', '.');
git(repo, 'commit', '-qm', 'two');
const HEAD = git(repo, 'rev-parse', 'HEAD');
const side = n => { git(repo, 'checkout', '-q', '-b', n, inMain); git(repo, 'commit', '-qm', n, '--allow-empty'); const s = git(repo, 'rev-parse', 'HEAD'); git(repo, 'checkout', '-q', 'main'); return s; };
const unmergedThatDay = side('that-day'), unmergedEarlier = side('earlier');

// node.exe stands in for claude.exe: a real program of real size that prints a version.
const claude = path.join(tmp, 'owner', 'claude.exe');
fs.mkdirSync(path.dirname(claude), { recursive: true });
fs.copyFileSync(process.execPath, claude);

const FOUR = ['a18bb6922885a5bdc3eb164230260872d3f1f4e8', '1a2fe382fe4355ffc16d9d0c0692d1833c5fe272', '40b3166844c3a446a0a16a863d86a3a48008123c', 'cdf923207becff03d58e9cc2be7df933a20880c5'];
const STANDINS = Array.from({ length: 12 }, (_, i) => `8-${1797996475229 + i}`);
const noon = d => new Date(2026, 11, d, 12).toISOString();

function faulty(name) {
  const root = path.join(tmp, name);
  const tools = path.join(root, 'tools');
  const copy = (sha, d) => put(path.join(tools, 'atelier', sha, 'published.json'), JSON.stringify({ sha, at: noon(d) }));
  for (const s of FOUR) copy(s, 23);
  copy(unmergedThatDay, 23);
  copy(unmergedEarlier, 22);
  copy(inMain, 23);
  for (const id of STANDINS) put(path.join(tools, 'claude', id, 'claude.exe'), 'claude 1');
  put(path.join(tools, 'claude', '2000000-1', 'claude.exe'), Buffer.alloc(2_000_000));
  put(path.join(tools, 'claude', 'notes', 'keep.txt'), 'mine');
  put(path.join(tools, 'atelier', 'my-folder', 'keep.txt'), 'mine');
  put(path.join(tools, 'bin', 'claude.exe'), 'someone put this here');
  put(path.join(tools, 'signin.ps1'), 'x');
  put(path.join(tools, 'bin', 'atelier.cmd'), `@echo off\r\n"node" "${path.join(tools, 'atelier', FOUR[3], 'bin', 'atelier.mjs')}" %*\r\n`);
  put(path.join(tools, 'bin', 'claude.cmd'), `@echo off\r\n"${path.join(tools, 'claude', STANDINS[11], 'claude.exe')}" %*\r\n`);
  put(path.join(root, 'runs', 'abcd', 'PROGRESS.md'), 'not ours');
  return root;
}

// Every file under a folder with its size and time, to show that nothing changed.
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(f => { const s = fs.statSync(path.join(dir, f)); return s.isFile() ? `${f} ${s.size} ${s.mtimeMs}` : f; });

const idle = () => ({ account: false, lines: [] });
function run(root, more = {}) {
  const said = [];
  const result = script.repair({ root, repo, claudeSource: claude, running: idle, say: s => said.push(s), ...more });
  return { result, out: said.join('\n') };
}
const has = (root, ...p) => fs.existsSync(path.join(root, 'tools', ...p));

// What `claude` means to an agent. The throwaway root sits under the user folder, which the agents' Path leaves out,
// so the user folder is somewhere else while the Path is built.
function agentClaude(root) {
  const was = process.env.USERPROFILE;
  process.env.USERPROFILE = path.join(tmp, 'user');
  try { return bridge.resolveOn('claude', bridge.agentPath(root, { magick: '' })); } finally { process.env.USERPROFILE = was; }
}

test('the dry run says what it would do and changes nothing', win, () => {
  const root = faulty('dry');
  const before = snapshot(root);
  const { result, out } = run(root, { dryRun: true });
  assert.deepEqual(snapshot(root), before);
  assert.match(result, /nothing was changed.*remove 18 leftovers/s);
  assert.match(out, /claude\.cmd starts a stand-in \(8 bytes\)/);
  assert.match(out, /Would remove atelier\\cdf9232/);
  assert.match(out, /Would remove bin\\claude\.exe: an old copy of claude/);
  assert.match(out, /not recognised: atelier\\my-folder/);
});

test('it repairs the shortcuts, removes only the known leftovers, and is safe to run twice', win, () => {
  const root = faulty('fix');
  const runsBefore = snapshot(path.join(root, 'runs'));
  assert.equal(agentClaude(root), path.join(root, 'tools', 'bin', 'claude.exe'), 'before: the old copy wins');
  const { result, out } = run(root);
  assert.match(result, /^OK\..*Removed 18 leftovers/);
  assert.equal(agentClaude(root), path.join(root, 'tools', 'bin', 'claude.cmd'));
  assert.equal(has(root, 'bin', 'claude.exe'), false);
  assert.match(out, new RegExp(`atelier\\.cmd starts Atelier 0\\.1\\.0 \\(commit ${HEAD.slice(0, 7)}\\)`));
  assert.match(out, /claude\.cmd prints "v\d+/);
  for (const s of [...FOUR, unmergedThatDay]) assert.equal(has(root, 'atelier', s), false, s);
  for (const id of STANDINS) assert.equal(has(root, 'claude', id), false, id);
  assert.ok(has(root, 'atelier', HEAD, 'bin', 'atelier.mjs'));
  for (const p of [['atelier', unmergedEarlier], ['atelier', inMain], ['claude', '2000000-1'], ['claude', 'notes', 'keep.txt'], ['atelier', 'my-folder', 'keep.txt'], ['signin.ps1']]) assert.ok(has(root, ...p), p.join('/'));
  for (const u of ['claude\\notes', 'atelier\\my-folder', 'signin.ps1']) assert.ok(out.includes(`not recognised: ${u}`), u);
  assert.deepEqual(snapshot(path.join(root, 'runs')), runsBefore);

  const after = snapshot(root);
  assert.match(run(root).result, /^OK\..*Removed 0 leftovers/);
  assert.deepEqual(snapshot(root), after);
});

test('the old claude.exe is left and reported while the process list shows it running', win, () => {
  const root = faulty('old-listed');
  const old = path.join(root, 'tools', 'bin', 'claude.exe');
  const running = () => ({ account: false, lines: [`${old} "${old}" -p`] });
  assert.match(run(root, { running, dryRun: true }).out, /In use: bin\\claude\.exe is in use, so a real run would leave it/);
  const said = [];
  assert.throws(() => script.repair({ root, repo, claudeSource: claude, running, say: s => said.push(s) }), /not finished: bin\\claude\.exe is in use, so it was left/);
  assert.ok(fs.existsSync(old));
  assert.match(said.join('\n'), /In use: bin\\claude\.exe/);
  assert.equal(has(root, 'claude', STANDINS[0]), false, 'the other leftovers still go');
  assert.match(run(root).result, /^OK\..*Removed 1 leftovers/);
});

// A program really running from it, which the process list here doesn't show: Windows' own refusal must be enough.
test('the old claude.exe is left and reported while a program runs from it', win, async () => {
  const root = faulty('old-running');
  const old = path.join(root, 'tools', 'bin', 'claude.exe');
  fs.copyFileSync(process.execPath, old);
  const child = spawn(old, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('error', no); });
    assert.throws(() => run(root), /not finished: bin\\claude\.exe is in use/);
    assert.ok(fs.existsSync(old));
  } finally {
    if (child.exitCode === null && child.signalCode === null) await new Promise(done => { child.once('exit', done); child.kill(); });
  }
});

test('a folder a program is running from is kept', win, () => {
  const root = faulty('busy');
  const dir = path.join(root, 'tools', 'claude', STANDINS[0]);
  run(root, { running: () => ({ account: false, lines: [`${dir}\\claude.exe --x`] }) });
  assert.ok(fs.existsSync(dir));
  assert.equal(has(root, 'claude', STANDINS[1]), false);
});

test('it refuses while the account is on, switching on, or in use', win, () => {
  const root = faulty('refuse');
  const before = snapshot(root);
  const config = path.join(process.env.ATELIER_HOME, 'config.json');
  try {
    for (const cfg of ['{"agentAccount":"atelier-agent"}', '{"agentAccountPending":"2026-12-23"}']) {
      fs.writeFileSync(config, cfg);
      for (const dryRun of [false, true]) assert.throws(() => run(root, { dryRun }), /switched on/);
    }
    fs.writeFileSync(config, '{ broken');
    assert.throws(() => run(root), /can't be read/);
  } finally {
    fs.rmSync(config, { force: true });
  }
  assert.throws(() => run(root, { running: () => ({ account: true, lines: [] }) }), /still running as the agents' account/);
  git(repo, 'checkout', '-q', 'earlier');
  try { assert.throws(() => run(root), /is on "earlier", not main/); } finally { git(repo, 'checkout', '-q', 'main'); }
  assert.deepEqual(snapshot(root), before);
});

test('it removes nothing when a shortcut does not start, and never publishes a stand-in', win, () => {
  const root = faulty('broken');
  const before = snapshot(root);
  const standin = path.join(tmp, 'standin', 'claude.exe');
  put(standin, 'claude 1');
  assert.throws(() => run(root, { claudeSource: standin }), /too small/);
  assert.deepEqual(snapshot(root), before);
  const junk = path.join(tmp, 'junk', 'claude.exe');
  put(junk, Buffer.alloc(2_000_000));
  assert.throws(() => run(root, { claudeSource: junk }), /did not start properly.*no leftovers were removed/);
  for (const s of FOUR) assert.ok(has(root, 'atelier', s));
  for (const id of STANDINS) assert.ok(has(root, 'claude', id));
  assert.ok(has(root, 'bin', 'claude.exe'), 'the old claude.exe stays until claude.cmd is known to work');
});

test('the command line ends with one RESULT line and a failing exit code', win, t => {
  const out = [];
  t.mock.method(console, 'log', s => out.push(s));
  assert.equal(script.main(['--dryrun']), 1);
  assert.equal(script.main(['--repo', repo]), 1);
  assert.equal(script.main(['--dry-run', '--root', faulty('cli'), '--repo', repo], { running: idle, claudeSource: claude }), 0);
  const results = out.filter(l => l.startsWith('RESULT:'));
  assert.equal(results.length, 3);
  assert.match(results[0], /FAILED, unknown option/);
  assert.match(results[1], /only for a throwaway copy/);
  assert.match(out.at(-1), /^RESULT: dry run/);
});
