// The agent account's copy of the Atelier CLI and its one-time setup (lib/agentcli.mjs,
// atelier/scripts/agent-account-setup.ps1; docs/agent-account-design.md section 6, step 6): a new HEAD publishes a
// new <sha>\ from git archive and repoints the shim, an unchanged HEAD does nothing, an uncommitted edit never
// reaches agents, old copies are pruned safely, nothing happens while agentAccount is unset, and the setup's
// -DryRun prints every step and changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agentcli-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const agentcli = await import('../lib/agentcli.mjs');
const { PKG } = await import('../lib/home.mjs');

const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

// A small stand-in for the Atelier repo: the parts agents run, plus things they must not get.
function fixture(name) {
  const repo = path.join(tmp, name);
  write(path.join(repo, 'bin', 'atelier.mjs'), "console.log('v1')\n");
  write(path.join(repo, 'lib', 'a.mjs'), 'export const a = 1;\n');
  write(path.join(repo, 'roles', 'lead.md'), '# lead\n');
  write(path.join(repo, 'prompts', 'p.md'), 'p\n');
  write(path.join(repo, 'package.json'), '{"name":"atelier"}\n');
  write(path.join(repo, 'test', 'a.test.mjs'), '// tests stay out\n');
  write(path.join(repo, 'dashboard', 'index.html'), '<p>no</p>\n');
  git(tmp, 'init', '-q', '-b', 'main', repo);
  git(repo, 'config', 'core.autocrlf', 'false'); // archive converts line ends as checkout would; keep them exact here
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'one');
  return repo;
}

test('a new HEAD publishes <sha>\\ from git archive and points the shim at it', () => {
  const repo = fixture('r1'), root = path.join(tmp, 'agent1');
  const sha = git(repo, 'rev-parse', 'HEAD');
  const r = agentcli.publish({ repo, root, node: 'C:\\node\\node.exe' });
  assert.deepEqual(r, { sha, published: true, shim: true });
  const dir = path.join(root, 'tools', 'atelier', sha);
  assert.equal(fs.readFileSync(path.join(dir, 'bin', 'atelier.mjs'), 'utf8'), "console.log('v1')\n");
  for (const f of ['lib/a.mjs', 'roles/lead.md', 'prompts/p.md', 'package.json']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  for (const f of ['.git', 'test', 'dashboard']) assert.ok(!fs.existsSync(path.join(dir, f)), `${f} must not be copied`);
  const shim = fs.readFileSync(path.join(root, 'tools', 'bin', 'atelier.cmd'), 'utf8');
  assert.equal(shim, `@echo off\r\n"C:\\node\\node.exe" "${path.join(dir, 'bin', 'atelier.mjs')}" %*\r\n`);
  // No temp folder or tarball left beside it.
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'atelier')), [sha]);
});

test('an unchanged HEAD does nothing', () => {
  const repo = fixture('r2'), root = path.join(tmp, 'agent2');
  agentcli.publish({ repo, root });
  const stamp = path.join(root, 'tools', 'atelier', git(repo, 'rev-parse', 'HEAD'), 'published.json');
  const before = fs.readFileSync(stamp, 'utf8'), shimBefore = fs.statSync(agentcli.shimFile(root)).mtimeMs;
  const r = agentcli.publish({ repo, root });
  assert.equal(r.published, false);
  assert.equal(r.shim, false);
  assert.equal(fs.readFileSync(stamp, 'utf8'), before);
  assert.equal(fs.statSync(agentcli.shimFile(root)).mtimeMs, shimBefore);
});

test('an uncommitted edit in the checkout never reaches the agents\' copy', () => {
  const repo = fixture('r3'), root = path.join(tmp, 'agent3');
  write(path.join(repo, 'bin', 'atelier.mjs'), "console.log('dirty')\n");
  write(path.join(repo, 'lib', 'untracked.mjs'), 'planted\n');
  git(repo, 'add', 'lib/untracked.mjs'); // staged, not committed, is still not published
  const r = agentcli.publish({ repo, root });
  const dir = path.join(root, 'tools', 'atelier', r.sha);
  assert.equal(fs.readFileSync(path.join(dir, 'bin', 'atelier.mjs'), 'utf8'), "console.log('v1')\n");
  assert.ok(!fs.existsSync(path.join(dir, 'lib', 'untracked.mjs')));
});

test('a second commit publishes a new copy beside the first and repoints the shim', () => {
  const repo = fixture('r4'), root = path.join(tmp, 'agent4');
  const first = agentcli.publish({ repo, root }).sha;
  write(path.join(repo, 'bin', 'atelier.mjs'), "console.log('v2')\n");
  git(repo, 'commit', '-q', '-am', 'two');
  const r = agentcli.publish({ repo, root });
  assert.notEqual(r.sha, first);
  assert.ok(r.published && r.shim);
  assert.equal(fs.readFileSync(path.join(root, 'tools', 'atelier', r.sha, 'bin', 'atelier.mjs'), 'utf8'), "console.log('v2')\n");
  assert.ok(fs.existsSync(path.join(root, 'tools', 'atelier', first)), 'the old copy stays for runs that started from it');
  assert.match(fs.readFileSync(agentcli.shimFile(root), 'utf8'), new RegExp(r.sha));
});

test('a half-made copy from a crashed publish is replaced, not trusted', () => {
  const repo = fixture('r5'), root = path.join(tmp, 'agent5');
  const sha = git(repo, 'rev-parse', 'HEAD');
  write(path.join(root, 'tools', 'atelier', sha, 'bin', 'atelier.mjs'), 'half\n'); // no published.json
  assert.equal(agentcli.publish({ repo, root }).published, true);
  assert.equal(fs.readFileSync(path.join(root, 'tools', 'atelier', sha, 'bin', 'atelier.mjs'), 'utf8'), "console.log('v1')\n");
});

test('the published shim runs the agents\' copy', { skip: process.platform !== 'win32' && 'the shim is a Windows .cmd' }, () => {
  const repo = fixture('r6'), root = path.join(tmp, 'agent6');
  agentcli.publish({ repo, root });
  const r = spawnSync(agentcli.shimFile(root), [], { encoding: 'utf8', shell: true });
  assert.equal(r.stdout.trim(), 'v1');
});

test('prune keeps the newest two, the shim\'s and any replaced within the grace time', () => {
  const root = path.join(tmp, 'agent7');
  const hour = 3600_000, now = Date.parse('2026-12-20T12:00:00Z');
  const shas = ['a', 'b', 'c', 'd', 'e'].map(c => c.repeat(40));
  // e newest ... a oldest; d replaced c 30 minutes ago, so c is inside the grace time.
  const at = { e: now - 0.1 * hour, d: now - 0.5 * hour, c: now - 10 * hour, b: now - 20 * hour, a: now - 30 * hour };
  for (const s of shas) write(path.join(root, 'tools', 'atelier', s, 'published.json'), JSON.stringify({ sha: s, at: new Date(at[s[0]]).toISOString() }));
  write(agentcli.shimFile(root), agentcli.shimText(root, shas[0])); // the shim still on the oldest (a): never removed
  const removed = agentcli.prune({ root, now, graceMin: 60 });
  assert.deepEqual(removed, [shas[1]]); // b: third newest, replaced by c 10 h ago, not the shim's
  const left = fs.readdirSync(path.join(root, 'tools', 'atelier')).sort();
  assert.deepEqual(left, [shas[0], shas[2], shas[3], shas[4]]);
});

test('with agentAccount unset the tick publishes and prunes nothing', () => {
  assert.equal(agentcli.tickPublish({}), null);
  assert.deepEqual(agentcli.tickPrune({}), []);
});

test('publishing from this repo itself works and leaves out the tests', () => {
  const root = path.join(tmp, 'agent-self');
  const r = agentcli.publish({ repo: PKG, root });
  const dir = path.join(root, 'tools', 'atelier', r.sha);
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'atelier.mjs')));
  assert.ok(fs.existsSync(path.join(dir, 'lib', 'home.mjs')));
  assert.ok(fs.existsSync(path.join(dir, 'templates')));
  assert.ok(!fs.existsSync(path.join(dir, 'test')));
});

test('sealReceipts breaks inheritance on receipts\\ and gives the account read only', { skip: process.platform !== 'win32' && 'Windows rights' }, () => {
  const run = path.join(tmp, 'agent-seal', 'runs', 't1');
  fs.mkdirSync(run, { recursive: true });
  // Users stands in for the agent account: a real account needs administrator rights to make.
  const dir = agentcli.sealReceipts(run, '*S-1-5-32-545');
  const shown = () => spawnSync('icacls', [dir], { encoding: 'utf8' }).stdout;
  assert.doesNotMatch(shown(), /\(I\)/, 'nothing inherited from the run folder');
  assert.match(shown(), /BUILTIN\\Users:\(OI\)\(CI\)\(RX\)/);
  assert.match(shown(), /\(OI\)\(CI\)\(F\)/);
  agentcli.sealReceipts(run, '*S-1-5-32-545'); // again: same result
  assert.equal((shown().match(/BUILTIN\\Users/g) || []).length, 1);
  assert.throws(() => agentcli.sealReceipts(run, ''), /No agent account/);
});

// The CLI as a separate process, with this file's home and no terminal (as an agent's shell has none).
const CLI = path.join(PKG, 'bin', 'atelier.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], {
  encoding: 'utf8', timeout: 120_000, env: { ...process.env, ATELIER_HOME: process.env.ATELIER_HOME, ATELIER_NO_TICK: '1', ...env },
});
const SCRIPT = path.join(PKG, 'atelier', 'scripts', 'agent-account-setup.ps1');
const win = process.platform !== 'win32' && 'the setup is a Windows script';

test('setup agent-account publish puts the CLI copy under --root and prints the agents\' Path', async () => {
  const root = path.join(tmp, 'agent-cli');
  const r = cli(['setup', 'agent-account', 'publish', '--root', root]);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(out.shim, path.join(root, 'tools', 'bin', 'atelier.cmd'));
  assert.ok(fs.existsSync(out.shim));
  assert.ok(fs.existsSync(path.join(root, 'tools', 'atelier', out.sha, 'bin', 'atelier.mjs')));
  // The bridge's own Path (a root under the profile, as this temp one is, loses its shim folder there by design).
  assert.equal(out.path, (await import('../lib/bridge.mjs')).agentPath(root));
});

test('the setup script parses', { skip: win }, () => {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${SCRIPT.replace(/'/g, "''")}', [ref]$null, [ref]$e); $e | ForEach-Object { $_.Message + ' line ' + $_.Extent.StartLineNumber }; 'errors ' + @($e).Count`],
  { encoding: 'utf8' });
  assert.match(r.stdout, /errors 0/, r.stdout);
});

test('setup -DryRun prints every step and every check, and changes nothing', { skip: win }, () => {
  const root = path.join(tmp, 'never-made');
  const r = cli(['setup', 'agent-account', '--root', root, '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const would = r.stdout.split('\n').filter(l => /^\s+would: /.test(l));
  for (const step of ['create the standard account atelier-agent', 'DPAPI', 'hide atelier-agent from the sign-in screen', `make ${root}, open only to you`,
    'read the attributes of', 'seal receipts', "publish the agents' copy", 'self-check\'s own run folder', 'take back and delete']) {
    assert.ok(would.some(l => l.includes(step)), `no step mentioning "${step}"`);
  }
  for (const dir of ['tools', 'base', 'clones', 'runs', 'lessons', 'view', 'home']) {
    assert.ok(would.some(l => l.includes(`make ${path.join(root, dir)} (`)), `no step makes ${dir}`);
  }
  assert.ok(would.some(l => l.includes(`${path.join(root, 'runs')} (`) && l.includes('OWNER RIGHTS')), 'runs\\ gets the OWNER RIGHTS rule');
  assert.equal(r.stdout.split('\n').filter(l => /^\s+would check \d+\. /.test(l)).length, 14);
  assert.match(r.stdout, /Dry run finished: 14 checks planned, nothing changed/);
  assert.ok(!fs.existsSync(root), 'a dry run makes no folders');
  assert.ok(!fs.existsSync(path.join(process.env.ATELIER_HOME, 'agent-account.xml')), 'nor a password file');
});

test('setup --remove --dry-run lists what it would undo', { skip: win }, () => {
  const root = path.join(tmp, 'never-made-2');
  const r = cli(['setup', 'agent-account', '--root', root, '--remove', '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const step of ['delete its profile folder, then the account', 'stop hiding atelier-agent', 'delete the password file', `take back and delete ${root}`]) {
    assert.ok(r.stdout.includes(step), `no step mentioning "${step}"`);
  }
  assert.ok(!fs.existsSync(root));
});

test('a real setup needs the owner: a shell with no terminal, or an agent, is refused before anything runs', () => {
  const r = cli(['setup', 'agent-account', '--root', path.join(tmp, 'refused')]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /owner/);
  assert.doesNotMatch(r.stdout, /Setting up/);
  const agentRoot = path.join(tmp, 'agent-mode');
  fs.mkdirSync(path.join(agentRoot, 'view'), { recursive: true });
  const a = cli(['setup', 'agent-account', '--dry-run'], { ATELIER_AGENT: '1', ATELIER_HOME: agentRoot, ATELIER_VIEW: path.join(agentRoot, 'view'), ATELIER_TASK: 'x1' });
  assert.equal(a.status, 1);
  assert.match(a.stderr, /needs the owner/);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
