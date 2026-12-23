// atelier/scripts/agent-signin-launch.ps1, the one-time Claude sign-in for the agent account: the dry run, and the
// real flow on temp folders. The account switch is the only thing replaced: the window script runs as the current
// user, with a stand-in claude.exe, and with git told every repository belongs to someone else (what the agent
// account sees of the owner-owned base\). Nothing touches the real account, its folders or ~/.atelier.
// ATELIER_CODE is the checkout to test (default: two folders above this file's folder, as when placed in test/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PKG = process.env.ATELIER_CODE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = process.env.ATELIER_SIGNIN_SCRIPT || path.join(PKG, 'atelier', 'scripts', 'agent-signin-launch.ps1');
const skip = process.platform !== 'win32' && 'Windows only';

const fwd = p => p.replace(/\\/g, '/');
const lit = s => `'${s.replace(/'/g, "''")}'`;
const PS = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];

// A throwaway owner side: ATELIER_HOME with one project, its repo, and the agent folders.
function fixture(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'signin-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const home = path.join(dir, 'owner'), root = path.join(dir, 'agent'), repo = path.join(dir, 'repo');
  for (const d of [path.join(home, 'projects'), repo, ...['tools/bin', 'base', 'clones', 'home/claude', 'home/temp'].map(p => path.join(root, p))]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot: root }));
  fs.writeFileSync(path.join(home, 'projects', 'proj.json'), JSON.stringify({ alias: 'proj', repo }));
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: repo }).status, 0, `git ${a.join(' ')}`);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Owner');
  git('config', 'user.email', 'owner@example.invalid');
  git('commit', '-q', '--allow-empty', '-m', 'start');
  const env = { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1' };
  return { dir, home, root, repo, env };
}

const credXml = name => `<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><Obj RefId="0"><Props><S N="UserName">${name}</S><SS N="Password">00</SS></Props></Obj></Objs>`;

test('the dry run checks the password file, folders and claude, and changes nothing', { skip }, t => {
  const f = fixture(t);
  const dry = () => spawnSync('powershell.exe', [...PS, '-File', SCRIPT, '-DryRun', '-Atelier', PKG, '-Project', 'proj', '-ClaudeSource', process.execPath], { env: f.env, encoding: 'utf8' });

  const without = dry();
  assert.equal(without.status, 2, without.stdout + without.stderr);
  assert.match(without.stdout, /FAIL {2}credential: there is no password file/);

  fs.writeFileSync(path.join(f.home, 'agent-account.xml'), credXml(os.userInfo().username));
  const before = fs.readdirSync(f.dir, { recursive: true }).sort();
  const r = dry();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /RESULT: dry run passed\. Nothing was changed\./);
  assert.match(r.stdout, /clones\\proj\\lead is not there yet/);
  assert.deepEqual(fs.readdirSync(f.dir, { recursive: true }).sort(), before);
});

// Stands in for claude.exe: it records trust for the folder it was started in and saves a "sign-in", unless a
// file named no-signin sits beside the settings folder.
const FAKE_CLAUDE = `
using System; using System.IO;
class P { static void Main() {
  var dir = Environment.GetEnvironmentVariable("CLAUDE_CONFIG_DIR");
  if (File.Exists(Path.Combine(dir, "..", "no-signin"))) return;
  var cwd = Directory.GetCurrentDirectory().Replace('\\\\', '/');
  File.WriteAllText(Path.Combine(dir, ".claude.json"), "{\\"projects\\":{\\"" + cwd + "\\":{\\"hasTrustDialogAccepted\\":true}}}");
  File.WriteAllText(Path.Combine(dir, ".credentials.json"), "stand-in");
} }`;

test('signing in makes the lead folder, says it was saved, and a second run opens nothing', { skip }, t => {
  const f = fixture(t);
  const claude = path.join(f.dir, 'fake-claude.exe');
  // Atelier started from Git Bash: git's inner folder comes first on Path, and a clone from there alone crashes.
  const inner = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim().replace(/libexec[\\/]git-core$/, 'bin');
  const key = Object.keys(f.env).find(k => /^path$/i.test(k));
  f.env[key] = `${path.resolve(inner)}${path.delimiter}${f.env[key]}`;
  fs.writeFileSync(path.join(f.home, 'agent-account.xml'), credXml(os.userInfo().username));
  // The clone is the agent's own in real life, so only base\ is left for the script to trust.
  fs.writeFileSync(path.join(f.root, 'home', '.gitconfig'), `[safe]\n\tdirectory = ${fwd(f.root)}/clones/*\n`);
  const answers = path.join(f.dir, 'answers.txt');
  fs.writeFileSync(answers, 's\r\n\r\n');

  const harness = path.join(f.dir, 'harness.ps1');
  fs.writeFileSync(harness, `
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath ${lit(claude)})) { Add-Type -OutputType ConsoleApplication -OutputAssembly ${lit(claude)} -TypeDefinition @'
${FAKE_CLAUDE}
'@ }
. ${lit(SCRIPT)} -NoRun -Atelier ${lit(PKG)} -Project proj -ClaudeSource ${lit(claude)} -WaitSeconds 90
function Read-Credential { 'stand-in' }
function Open-AgentWindow([string]$Script, [string]$WorkDir, $Cred) {
  Write-Host 'WINDOW OPENED'
  $env:GIT_TEST_ASSUME_DIFFERENT_OWNER = '1'; $env:GIT_CONFIG_NOSYSTEM = '1'
  try {
    $p = Start-Process -FilePath $Powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File \`"$Script\`"" -WorkingDirectory $WorkDir -WindowStyle Hidden -PassThru -RedirectStandardInput ${lit(answers)} -RedirectStandardOutput ${lit(path.join(f.dir, 'window.log'))}
  } finally { Remove-Item Env:GIT_TEST_ASSUME_DIFFERENT_OWNER, Env:GIT_CONFIG_NOSYSTEM }
  return $p
}
exit (Start-SignIn)
`);
  const run = () => {
    const r = spawnSync('powershell.exe', [...PS, '-File', harness], { env: f.env, encoding: 'utf8', timeout: 150_000 });
    const log = path.join(f.dir, 'window.log');
    return { ...r, all: `${r.stdout}${r.stderr}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''}` };
  };

  const noSignIn = path.join(f.root, 'home', 'no-signin');
  fs.writeFileSync(noSignIn, '');
  const gaveUp = run();
  assert.equal(gaveUp.status, 1, gaveUp.all);
  assert.match(gaveUp.stdout, /RESULT: the sign-in was NOT saved/);

  fs.rmSync(noSignIn);
  const first = run();
  assert.equal(first.status, 0, first.all);
  assert.match(first.stdout, /WINDOW OPENED/);
  assert.match(first.stdout, /RESULT: the sign-in was saved and the lead's folder is trusted/);
  const lead = path.join(f.root, 'clones', 'proj', 'lead');
  assert.ok(fs.existsSync(path.join(lead, '.git')), first.all);
  assert.match(fs.readFileSync(path.join(f.root, 'home', '.gitconfig'), 'utf8'), /base\/\*/);
  assert.ok(fs.existsSync(path.join(f.root, 'tools', 'bin', 'claude.cmd')));
  assert.ok(!fs.existsSync(path.join(f.root, 'tools', 'bin', 'claude.exe')));

  const again = run();
  assert.equal(again.status, 0, again.all);
  assert.match(again.stdout, /Already done, so no window was opened/);
  assert.doesNotMatch(again.stdout, /WINDOW OPENED/);
});
