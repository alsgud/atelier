// Which claude the sign-in script (atelier/scripts/agent-signin-launch.ps1) leaves the agents with: the published copy
// behind tools\bin\claude.cmd, never a claude.exe in tools\bin, which Windows would find first and which would never
// update. Covers the real flow and the dry run on a throwaway agent root. As in agentsignin.test.mjs only the account
// switch is replaced (the window script runs hidden, as the current user) and claude is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(PKG, 'atelier', 'scripts', 'agent-signin-launch.ps1');
const bridge = await import(pathToFileURL(path.join(PKG, 'lib', 'bridge.mjs')).href);
const win = { skip: process.platform !== 'win32' && 'Windows only' };
const PS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];
const lit = s => `'${s.replace(/'/g, "''")}'`;

// Stands in for claude.exe: saves a "sign-in", records trust for the folder it was started in, and notes which exe
// was started.
const FAKE_CLAUDE = `
using System; using System.IO;
class P { static void Main() {
  var dir = Environment.GetEnvironmentVariable("CLAUDE_CONFIG_DIR");
  var cwd = Directory.GetCurrentDirectory().Replace('\\\\', '/');
  File.WriteAllText(Path.Combine(dir, ".claude.json"), "{\\"projects\\":{\\"" + cwd + "\\":{\\"hasTrustDialogAccepted\\":true}}}");
  File.WriteAllText(Path.Combine(dir, ".credentials.json"), "stand-in");
  File.WriteAllText(Path.Combine(dir, "started.txt"), System.Reflection.Assembly.GetExecutingAssembly().Location);
} }`;

const shared = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'signin-claude-')));
const fake = path.join(shared, 'fake-claude.exe');
test.after(() => fs.rmSync(shared, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
test.before(() => {
  if (win.skip) return;
  const r = spawnSync('powershell.exe', [...PS, '-Command', `Add-Type -OutputType ConsoleApplication -OutputAssembly ${lit(fake)} -TypeDefinition @'\n${FAKE_CLAUDE}\n'@`], { encoding: 'utf8', windowsHide: true });
  assert.ok(fs.existsSync(fake), r.stderr);
});

// A throwaway owner side. The user folder is a stand-in: the agents' Path leaves out everything under the real one,
// which is where temp folders sit.
function fixture(name) {
  const dir = path.join(shared, name);
  const home = path.join(dir, 'owner'), root = path.join(dir, 'agent'), repo = path.join(dir, 'repo'), user = path.join(dir, 'user');
  // With no AppData\Local in the stand-in, PowerShell writes its module cache into whatever folder it started in.
  for (const d of [path.join(home, 'projects'), repo, path.join(user, 'AppData', 'Local'), path.join(user, 'AppData', 'Roaming'), ...['tools/bin', 'base', 'clones', 'home/claude', 'home/temp'].map(p => path.join(root, p))]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot: root }));
  fs.writeFileSync(path.join(home, 'projects', 'proj.json'), JSON.stringify({ alias: 'proj', repo }));
  fs.writeFileSync(path.join(home, 'agent-account.xml'), `<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><Obj RefId="0"><Props><S N="UserName">${os.userInfo().username}</S><SS N="Password">00</SS></Props></Obj></Objs>`);
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: repo }).status, 0, `git ${a.join(' ')}`);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Owner');
  git('config', 'user.email', 'owner@example.invalid');
  git('commit', '-q', '--allow-empty', '-m', 'start');
  const env = { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1', USERPROFILE: user };
  delete env.ATELIER_CLAUDE;
  return { dir, home, root, repo, user, env };
}

// A real sign-in run, with only the window replaced.
function signIn(f, source = fake) {
  const harness = path.join(f.dir, 'harness.ps1'), log = path.join(f.dir, 'window.log');
  fs.writeFileSync(path.join(f.dir, 'answers.txt'), 's\r\n\r\n');
  fs.writeFileSync(harness, `
$ErrorActionPreference = 'Stop'
. ${lit(SCRIPT)} -NoRun -Atelier ${lit(PKG)} -Project proj -ClaudeSource ${lit(source)} -WaitSeconds 90
function Read-Credential { 'stand-in' }
function Open-AgentWindow([string]$Script, [string]$WorkDir, $Cred) {
  Write-Host 'WINDOW OPENED'
  return Start-Process -FilePath $Powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File \`"$Script\`"" -WorkingDirectory $WorkDir -WindowStyle Hidden -PassThru -RedirectStandardInput ${lit(path.join(f.dir, 'answers.txt'))} -RedirectStandardOutput ${lit(log)}
}
exit (Start-SignIn)
`);
  const r = spawnSync('powershell.exe', [...PS, '-File', harness], { cwd: f.dir, env: f.env, encoding: 'utf8', timeout: 150_000, windowsHide: true });
  return { ...r, all: `${r.stdout}${r.stderr}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''}` };
}

const dryRun = (f, ...more) => spawnSync('powershell.exe', [...PS, '-File', SCRIPT, '-DryRun', '-Atelier', PKG, '-Project', 'proj', ...more], { cwd: f.dir, env: f.env, encoding: 'utf8', timeout: 150_000, windowsHide: true });

function agentClaude(f) {
  const was = process.env.USERPROFILE;
  process.env.USERPROFILE = f.user;
  try { return bridge.resolveOn('claude', bridge.agentPath(f.root, { magick: '' })); } finally { process.env.USERPROFILE = was; }
}
const shim = f => path.join(f.root, 'tools', 'bin', 'claude.cmd');
const publishedExe = f => bridge.unshim(shim(f), f.root);
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(n => { const s = fs.statSync(path.join(dir, n)); return s.isFile() ? `${n} ${s.size} ${s.mtimeMs}` : n; });

test('a sign-in run publishes claude, starts that copy, leaves no claude.exe in tools\\bin, and a second run changes nothing', win, () => {
  const f = fixture('run');
  const first = signIn(f);
  assert.equal(first.status, 0, first.all);
  assert.match(first.stdout, /RESULT: the sign-in was saved and the lead's folder is trusted/);
  assert.equal(agentClaude(f), shim(f), first.all);
  assert.equal(fs.existsSync(path.join(f.root, 'tools', 'bin', 'claude.exe')), false);
  const exe = publishedExe(f);
  assert.ok(exe.startsWith(path.join(f.root, 'tools', 'claude') + path.sep), exe);
  assert.deepEqual(fs.readFileSync(exe), fs.readFileSync(fake));
  const started = fs.readFileSync(path.join(f.root, 'home', 'claude', 'started.txt'), 'utf8');
  assert.equal(started.toLowerCase(), exe.toLowerCase());

  const before = snapshot(path.join(f.root, 'tools'));
  const again = signIn(f);
  assert.equal(again.status, 0, again.all);
  assert.match(again.stdout, /Already done, so no window was opened/);
  assert.deepEqual(snapshot(path.join(f.root, 'tools')), before);

  // Claude updated itself since: the next run publishes the new one.
  const newer = path.join(f.dir, 'newer', 'claude.exe');
  fs.mkdirSync(path.dirname(newer));
  fs.writeFileSync(newer, Buffer.concat([fs.readFileSync(fake), Buffer.alloc(16)]));
  const updated = signIn(f, newer);
  assert.equal(updated.status, 0, updated.all);
  assert.notEqual(publishedExe(f), exe);
  assert.equal(fs.statSync(publishedExe(f)).size, fs.statSync(newer).size);

  // And if claude can't be found just now, the copy published earlier serves.
  const gone = signIn(f, path.join(f.dir, 'not-there.exe'));
  assert.equal(gone.status, 0, gone.all);
  assert.match(gone.stdout, /Using the copy of Claude Code published earlier/);
});

test('a sign-in run with no claude anywhere it can copy says so and stops', win, () => {
  const f = fixture('none');
  const r = signIn(f, path.join(f.dir, 'not-there.exe'));
  assert.equal(r.status, 2, r.all);
  assert.match(r.stdout, /RESULT: Claude Code could not be copied for the agents, so nothing was done/);
  assert.doesNotMatch(r.stdout, /WINDOW OPENED/);
});

test('the dry run says which claude the agents have, and changes nothing', win, () => {
  const f = fixture('dry');
  const check = () => {
    // Not the stand-in user folder: Windows PowerShell keeps its own cache in it.
    const all = () => ['agent', 'owner', 'repo'].map(d => snapshot(path.join(f.dir, d)));
    const before = all();
    const r = dryRun(f, '-ClaudeSource', fake);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(all(), before);
    return r.stdout;
  };
  const none = check();
  assert.match(none, /claude is not published for the agents yet/);
  assert.ok(none.includes(`the real run publishes ${fake}`), none);

  assert.equal(signIn(f).status, 0);
  const published = check();
  assert.ok(published.includes(`claude on the agents' Path: ${shim(f)}, which starts the published copy ${publishedExe(f)}`), published);

  const old = path.join(f.root, 'tools', 'bin', 'claude.exe');
  fs.writeFileSync(old, 'left by an earlier sign-in');
  const stale = check();
  assert.ok(stale.includes(`claude on the agents' Path: ${old}, an old copy`), stale);
});
