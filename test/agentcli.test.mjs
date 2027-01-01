// The agent account's copy of the Atelier CLI and its one-time setup (lib/agentcli.mjs,
// atelier/scripts/agent-account-setup.ps1; docs/agent-account-design.md section 6, step 6): a new HEAD publishes a
// new <sha>\ from git archive and repoints the shim, an unchanged HEAD does nothing, an uncommitted edit never
// reaches agents, old copies are pruned safely, nothing happens while agentAccount is unset, and the setup's
// -DryRun prints every step and changes nothing. Also the programs and add-ons agents would otherwise lack (uv,
// ffmpeg, ffprobe, ImageMagick, frontend-design, security-guidance), from a stand-in for the owner's profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agentcli-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
// A stand-in for the owner's claude.exe, so no publish here copies the real one (about 300 MB).
const fakeClaude = path.join(tmp, 'owner', 'claude.exe');
fs.mkdirSync(path.dirname(fakeClaude), { recursive: true });
fs.writeFileSync(fakeClaude, 'claude v1');
process.env.ATELIER_CLAUDE = fakeClaude;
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
  const { claude, ...cliPart } = r;
  assert.deepEqual(cliPart, { sha, published: true, shim: true, claudeError: '' });
  assert.ok(claude.published && claude.shim);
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

// Sealing is the runner's job, owner side. The agent account's own folders carry OWNER RIGHTS:(M) (the setup), so
// as that account (the runner's check runs the suite as it) changing rights is refused by design.
const asAgentAccount = os.userInfo().username.toLowerCase() === 'atelier-agent' && 'changing folder rights is refused to the agent account, by design';
test('sealReceipts breaks inheritance on receipts\\ and gives the account read only', { skip: (process.platform !== 'win32' && 'Windows rights') || asAgentAccount }, () => {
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

const bridge = await import('../lib/bridge.mjs');

test('publish copies claude.exe into tools\\claude and points tools\\bin\\claude.cmd at it', () => {
  const repo = fixture('c1'), root = path.join(tmp, 'agent-claude1');
  const source = path.join(tmp, 'c1-claude', 'claude.exe');
  write(source, 'claude one');
  const first = agentcli.publish({ repo, root, source }).claude;
  const exe = path.join(root, 'tools', 'claude', first.id, 'claude.exe');
  assert.equal(fs.readFileSync(exe, 'utf8'), 'claude one');
  const shim = agentcli.claudeShimFile(root);
  assert.equal(shim, path.join(root, 'tools', 'bin', 'claude.cmd'));
  assert.equal(fs.readFileSync(shim, 'utf8'), `@echo off\r\n"${exe}" %*\r\n`);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'claude')), [first.id], 'no temp folder left');

  const again = agentcli.publish({ repo, root, source });
  assert.equal(again.published, false);
  assert.equal(again.shim, false);

  write(source, 'claude two, after an update'); // the CLI is unchanged, so only claude is new
  const updated = agentcli.publish({ repo, root, source });
  assert.ok(updated.published && updated.shim);
  assert.notEqual(updated.claude.id, first.id);
  assert.ok(fs.readFileSync(shim, 'utf8').includes(updated.claude.id));

  // The old copy stays through the grace time (a run may be on it), then goes. The shim's never does.
  assert.deepEqual(agentcli.pruneClaude({ root }), []);
  assert.deepEqual(agentcli.pruneClaude({ root, now: Date.now() + 24 * 3600_000 }), [first.id]);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'claude')), [updated.claude.id]);
});

test('with no claude to copy the CLI is still published, and the reason is given', () => {
  const root = path.join(tmp, 'agent-claude2');
  const r = agentcli.publish({ repo: fixture('c2'), root, source: '' });
  assert.ok(r.published);
  assert.equal(r.claude, null);
  assert.match(r.claudeError, /claude\.exe wasn't found/);
  assert.ok(!fs.existsSync(agentcli.claudeShimFile(root)));
});

test('ownerClaude finds the native install, npm\'s exe and ATELIER_CLAUDE, never our own copy', () => {
  const home = path.join(tmp, 'oc-home'), root = path.join(tmp, 'oc-agent'), npm = path.join(tmp, 'oc-npm');
  const find = env => agentcli.ownerClaude({ env, home, root });
  assert.equal(find({}), '');
  const native = path.join(home, '.local', 'bin', 'claude.exe');
  write(native, 'n');
  assert.equal(find({ Path: '' }), native, 'found even when a stale Path misses it');
  const packaged = path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  write(packaged, 'p');
  write(path.join(root, 'tools', 'bin', 'claude.exe'), 'ours');
  assert.equal(find({ Path: [path.join(root, 'tools', 'bin'), npm].join(path.delimiter) }), packaged);
  assert.equal(find({ ATELIER_CLAUDE: native, Path: npm }), native);
  assert.equal(find({ ATELIER_CLAUDE: path.join(tmp, 'stand-in.mjs'), Path: npm }), '');
});

test('spawnAgent starts the exe behind claude\'s shim, so cmd.exe never reads claude\'s arguments', async () => {
  const root = path.join(tmp, 'agent-claude3');
  const source = path.join(tmp, 'c3-claude', 'claude.exe');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.copyFileSync(process.execPath, source); // node as the stand-in: it can echo its arguments back
  const { claude } = agentcli.publish({ repo: fixture('c3'), root, source });
  const exe = path.join(root, 'tools', 'claude', claude.id, 'claude.exe');
  const shim = agentcli.claudeShimFile(root);
  assert.equal(bridge.unshim(bridge.resolveOn('claude', path.dirname(shim), '.EXE;.CMD'), root).toLowerCase(), exe.toLowerCase());
  assert.equal(bridge.unshim(source, root), source, 'any other program is left alone');
  if (process.platform !== 'win32') return;
  // Through the real bridge (as the current user), with arguments cmd.exe would break.
  const tricky = '{"command":"a & b | c > %TEMP%"}';
  write(path.join(process.env.ATELIER_HOME, 'config.json'), JSON.stringify({ agentRoot: root }));
  try {
    const child = bridge.spawnAgent(shim, ['-e', 'process.stdout.write(process.argv[1])', tricky], { self: true, cwd: tmp });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.stdin.end();
    const code = await new Promise(done => child.on('close', done));
    assert.equal(code, 0, err);
    assert.equal(out, tricky);
  } finally { fs.rmSync(path.join(process.env.ATELIER_HOME, 'config.json'), { force: true }); }
});

// A stand-in for the owner's profile: uv installed in .local\bin, ffmpeg and ffprobe behind scoop shims, and the
// add-on catalog, with what must not be copied beside each.
function ownerProfile(name) {
  const home = path.join(tmp, name);
  const exe = n => path.join(home, 'scoop', 'apps', 'ffmpeg', '8.1', 'bin', `${n}.exe`);
  write(path.join(home, '.local', 'bin', 'uv.exe'), 'uv one');
  for (const n of ['ffmpeg', 'ffprobe']) {
    write(exe(n), `real ${n}`);
    write(path.join(home, 'scoop', 'shims', `${n}.exe`), 'shim');
    write(path.join(home, 'scoop', 'shims', `${n}.shim`), `path = "${exe(n)}"\r\n`);
  }
  write(path.join(home, '.local', 'bin', 'gh.exe'), 'gh stays the owner\'s');
  write(path.join(home, '.local', 'bin', 'tailscale.exe'), 'so does tailscale');
  const catalog = path.join(home, '.claude', 'plugins', 'marketplaces', 'claude-plugins-official', 'plugins');
  for (const p of ['frontend-design', 'security-guidance', 'code-simplifier']) write(path.join(catalog, p, '.claude-plugin', 'plugin.json'), `{"name":"${p}"}`);
  write(path.join(catalog, 'security-guidance', 'hooks', 'hook.py'), 'hook one');
  write(path.join(catalog, 'security-guidance', 'hooks', '__pycache__', 'hook.pyc'), 'cache');
  write(path.join(catalog, 'security-guidance', 'tests', 'test_hook.py'), 'test');
  return { home, catalog, exe, env: { Path: '' } };
}
const read = f => fs.readFileSync(f, 'utf8');
// Every file and folder under `dir` with when it was last written: equal before and after means nothing was touched.
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(f => `${f} ${fs.statSync(path.join(dir, f)).mtimeMs}`);

test('publishExtras puts real copies of uv, ffmpeg and ffprobe in tools\\bin and the two add-ons in tools\\plugins', () => {
  const owner = ownerProfile('ex1'), root = path.join(tmp, 'agent-ex1');
  assert.deepEqual(agentcli.publishExtras({ root, env: owner.env, home: owner.home }), { published: true, errors: [] });
  const bin = path.join(root, 'tools', 'bin');
  assert.deepEqual(fs.readdirSync(bin).sort(), ['ffmpeg.exe', 'ffprobe.exe', 'uv.exe'], 'no shims, no gh, no tailscale');
  assert.equal(read(path.join(bin, 'ffmpeg.exe')), 'real ffmpeg', 'the program, not the scoop shim');
  assert.equal(read(path.join(bin, 'uv.exe')), 'uv one');
  const plugins = path.join(root, 'tools', 'plugins');
  assert.deepEqual(fs.readdirSync(plugins).sort(), ['frontend-design', 'security-guidance']);
  assert.equal(read(path.join(plugins, 'security-guidance', 'hooks', 'hook.py')), 'hook one');
  assert.ok(!fs.existsSync(path.join(plugins, 'security-guidance', 'tests')));
  assert.ok(!fs.existsSync(path.join(plugins, 'security-guidance', 'hooks', '__pycache__')));
});

test('publishExtras writes nothing when nothing changed, and takes the owner\'s changes when they do', () => {
  const owner = ownerProfile('ex2'), root = path.join(tmp, 'agent-ex2');
  const opts = { root, env: owner.env, home: owner.home };
  agentcli.publishExtras(opts);
  const before = snapshot(root);
  // Python writing its cache as the owner uses the add-on is not a change.
  write(path.join(owner.catalog, 'security-guidance', 'hooks', '__pycache__', 'more.pyc'), 'x');
  assert.deepEqual(agentcli.publishExtras(opts), { published: false, errors: [] });
  assert.deepEqual(snapshot(root), before);

  write(owner.exe('ffmpeg'), 'real ffmpeg, updated');
  write(path.join(owner.catalog, 'security-guidance', 'hooks', 'hook.py'), 'hook two, longer');
  fs.rmSync(path.join(owner.catalog, 'security-guidance', '.claude-plugin'), { recursive: true });
  assert.deepEqual(agentcli.publishExtras(opts), { published: true, errors: [] });
  const plugin = agentcli.pluginDir(root, 'security-guidance');
  assert.equal(read(path.join(root, 'tools', 'bin', 'ffmpeg.exe')), 'real ffmpeg, updated');
  assert.equal(read(path.join(plugin, 'hooks', 'hook.py')), 'hook two, longer');
  assert.ok(!fs.existsSync(path.join(plugin, '.claude-plugin')), 'a file the owner no longer has is gone');
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'bin')).sort(), ['ffmpeg.exe', 'ffprobe.exe', 'uv.exe'], 'nothing left beside them');
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'plugins')).sort(), ['frontend-design', 'security-guidance']);
});

test('a program or add-on the owner lacks is skipped quietly, and a copy already made stays', () => {
  const root = path.join(tmp, 'agent-ex3'), home = path.join(tmp, 'ex3-empty');
  assert.deepEqual(agentcli.publishExtras({ root, env: { Path: '' }, home }), { published: false, errors: [] });
  assert.ok(!fs.existsSync(path.join(root, 'tools')), 'nothing is made for nothing');
  // A shim whose program was uninstalled, and our own copy on the Path, are not the owner's program.
  write(path.join(home, 'scoop', 'shims', 'ffmpeg.exe'), 'shim');
  write(path.join(home, 'scoop', 'shims', 'ffmpeg.shim'), `path = "${path.join(home, 'gone', 'ffmpeg.exe')}"\r\n`);
  write(path.join(root, 'tools', 'bin', 'uv.exe'), 'ours');
  assert.equal(agentcli.ownerTool('ffmpeg', { env: { Path: '' }, home, root }), '');
  assert.equal(agentcli.ownerTool('uv', { env: { Path: path.join(root, 'tools', 'bin') }, home, root }), '');
  assert.deepEqual(agentcli.publishExtras({ root, env: { Path: path.join(root, 'tools', 'bin') }, home }), { published: false, errors: [] });
  assert.equal(read(path.join(root, 'tools', 'bin', 'uv.exe')), 'ours');
});

test('a program an agent is running is still replaced', { skip: process.platform !== 'win32' && 'Windows holds a running exe' }, async () => {
  const owner = ownerProfile('ex4'), root = path.join(tmp, 'agent-ex4');
  const uv = path.join(owner.home, '.local', 'bin', 'uv.exe');
  fs.copyFileSync(process.execPath, uv); // node as the stand-in: a real program that can stay running
  const opts = { root, env: owner.env, home: owner.home };
  agentcli.publishExtras(opts);
  const dest = path.join(root, 'tools', 'bin', 'uv.exe');
  const child = spawn(dest, ['-e', 'console.log("up"); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  try {
    await new Promise((done, fail) => { child.stdout.once('data', done); child.once('error', fail); });
    write(uv, 'uv two');
    assert.deepEqual(agentcli.publishExtras(opts), { published: true, errors: [] });
    assert.equal(read(dest), 'uv two');
  } finally {
    const ended = new Promise(done => child.once('close', done));
    child.kill();
    await ended;
  }
  agentcli.publishExtras(opts);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'bin')).filter(n => n.startsWith('uv')), ['uv.exe'], 'the old one is cleared once it has ended');
});

test('once the account is on, the two add-ons are read from the agents\' copy and any other is dropped', () => {
  const owner = ownerProfile('ex5'), root = path.join(tmp, 'agent-ex5');
  const on = { agentAccount: 'atelier-agent', agentRoot: root };
  const args = ['--plugin-dir', path.join(owner.catalog, 'frontend-design'), '--plugin-dir', path.join(owner.catalog, 'code-simplifier'),
    '--plugin-dir', path.join(owner.catalog, 'security-guidance'), '-p'];
  assert.deepEqual(agentcli.forAgent(args, {}, { home: owner.home }), args);
  const [design, guidance] = ['frontend-design', 'security-guidance'].map(n => agentcli.pluginDir(root, n));
  assert.deepEqual(agentcli.forAgent(args, on, { home: owner.home }), ['--plugin-dir', design, '--plugin-dir', guidance, '-p']);
  assert.ok(fs.existsSync(path.join(design, '.claude-plugin', 'plugin.json')), 'published on first use');
});

test('the tick copies programs and add-ons only once the account has its password file', () => {
  const root = path.join(tmp, 'agent-ex6');
  agentcli.tickPublish({ agentAccount: 'atelier-agent', agentRoot: root });
  assert.ok(!fs.existsSync(path.join(root, 'tools', 'plugins')));
  assert.deepEqual(fs.readdirSync(path.join(root, 'tools', 'bin')).sort(), ['atelier', 'atelier.cmd', 'claude.cmd']);
});

test('a failed copy of the owner\'s models or artwork goes into the tick\'s notes in its own words; a real publishing error still throws', () => {
  const owner = ownerProfile('ex7'), root = path.join(tmp, 'agent-ex7');
  const cfg = { agentAccount: 'atelier-agent', agentRoot: root };
  const cred = path.join(tmp, 'ex7-agent-account.xml'); // not HOME's: that is the read-only view when run as the agents' account
  const opts = { home: owner.home, env: owner.env, credFile: cred };
  write(cred, 'password file');
  const state = path.join(root, 'tools', 'shares', 'state.json');
  const said = 'could not copy the test models for the agents: disk full';
  write(state, JSON.stringify({ checkedAt: new Date().toISOString(), errors: [said] }));
  try {
    const notes = [];
    assert.doesNotThrow(() => agentcli.tickPublish(cfg, notes, opts));
    assert.deepEqual(notes, [said]);

    // A real publishing error (no claude.exe) still throws, and the copy error is still noted, not thrown with it.
    const moved = fakeClaude + '.away';
    fs.renameSync(fakeClaude, moved);
    const more = [];
    try { assert.throws(() => agentcli.tickPublish(cfg, more, opts), e => /claude\.exe wasn't found/.test(e.message) && !e.message.includes(said)); }
    finally { fs.renameSync(moved, fakeClaude); }
    assert.deepEqual(more, [said]);
  } finally {
    fs.rmSync(cred, { force: true });
  }
});

test('ImageMagick\'s folder goes last on the account\'s Path when it is installed', { skip: process.platform !== 'win32' && 'a Windows Path' }, () => {
  const programs = path.join(tmp, 'pf');
  for (const v of ['ImageMagick-7.1.2-Q16', 'ImageMagick-7.1.10-Q16']) write(path.join(programs, v, 'magick.exe'), v);
  assert.equal(bridge.magickDir({ Path: '', ProgramFiles: programs }), path.join(programs, 'ImageMagick-7.1.10-Q16'), 'the newest');
  assert.equal(bridge.magickDir({ Path: '', ProgramFiles: path.join(tmp, 'no-such') }), '');
  // Outside the profile, as Program Files is: anything under it is dropped from the Path.
  const magick = path.join(path.parse(os.tmpdir()).root, 'ImageMagick-test');
  const dirs = bridge.agentPath(path.join(tmp, 'x'), { magick }).split(path.delimiter);
  assert.equal(dirs.at(-1), magick);
  assert.ok(!bridge.agentPath(path.join(tmp, 'x'), { magick: '' }).includes('ImageMagick'));
});

test('forAgent points the browser tool\'s settings at the published copy, and leaves them alone when the account is off', () => {
  const root = path.join(tmp, 'agent-mcp');
  const repo = fixture('m1');
  write(path.join(repo, 'lib', 'playwright-gpu.json'), '{}\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'gpu');
  const { sha } = agentcli.publish({ repo, root });
  const file = path.join(tmp, 'mcp-run', 'mcp.json');
  const settings = { mcpServers: { playwright: { command: 'npx', args: ['-y', '--config', path.join(repo, 'lib', 'playwright-gpu.json')] }, context7: { type: 'http', url: 'https://example.invalid' } } };
  const text = JSON.stringify(settings);
  write(file, text);
  const args = [`--mcp-config=${file}`];
  assert.deepEqual(agentcli.forAgent(args, {}, { pkg: repo }), args);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['mcp.json']);

  const [arg] = agentcli.forAgent(args, { agentAccount: 'atelier-agent', agentRoot: root }, { pkg: repo });
  // The owner's run folder is out of the account's reach, so the copy goes in the agent's own runs\<id>\ (A-35).
  const copy = path.join(root, 'runs', 'mcp-run', 'mcp.agent.json');
  assert.equal(arg, `--mcp-config=${copy}`);
  const out = JSON.parse(fs.readFileSync(copy, 'utf8')).mcpServers;
  const gpu = path.join(root, 'tools', 'atelier', sha, 'lib', 'playwright-gpu.json');
  assert.deepEqual(out.playwright.args, ['-y', '--config', gpu]);
  assert.ok(fs.existsSync(gpu));
  assert.equal(out.context7.url, 'https://example.invalid');
  assert.equal(fs.readFileSync(file, 'utf8'), text, 'the original is not touched');

  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['mcp.json'], 'nothing is written beside the original');

  // Settings that name nothing of the checkout still move to where the account can read them.
  write(file, JSON.stringify({ mcpServers: { context7: settings.mcpServers.context7 } }));
  assert.deepEqual(agentcli.forAgent(args, { agentAccount: 'atelier-agent', agentRoot: root }, { pkg: repo }), [`--mcp-config=${copy}`]);
  assert.deepEqual(JSON.parse(fs.readFileSync(copy, 'utf8')).mcpServers, { context7: settings.mcpServers.context7 });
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
  assert.ok(fs.existsSync(path.join(root, 'tools', 'bin', 'claude.cmd')), 'the setup publishes claude too');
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

// A stand-in for a full Python install: what must be copied, and what must not (the owner's own packages, tests).
function fakePython(dir, minor = 14, dll = 'dll one') {
  for (const [f, t] of [['python.exe', 'python'], [`python3${minor}.dll`, dll], ['python3.dll', 'stable abi'], ['NEWS.txt', 'news'],
    ['DLLs/_ssl.pyd', 'ssl'], ['Lib/os.py', 'os'], ['Lib/venv/__init__.py', 'venv'], ['Lib/ensurepip/_bundled/pip.whl', 'pip'],
    ['Lib/site-packages/owners/secret.py', 'private'], ['Lib/test/test_os.py', 'test'], ['Scripts/pip.exe', 'pip'], ['Doc/x.html', 'doc']]) write(path.join(dir, f), t);
  return dir;
}

test("the newest full Python the owner has is found, and a venv, an old one or a Store alias isn't one", () => {
  const home = path.join(tmp, 'py1'), root = path.join(tmp, 'agent-py1');
  const env = { Path: '' };
  assert.equal(agentcli.ownerPython({ env, home, root }), '');
  const uv = fakePython(path.join(home, 'AppData', 'Roaming', 'uv', 'python', 'cpython-3.12.13-windows-x86_64-none'), 12);
  assert.equal(agentcli.ownerPython({ env, home, root }), uv);
  fakePython(path.join(home, 'AppData', 'Local', 'Programs', 'Python', 'Python39'), 9);
  write(path.join(home, 'venv', 'python.exe'), 'venv');
  write(path.join(home, 'alias', 'python.exe'), '');
  assert.equal(agentcli.ownerPython({ env: { Path: [path.join(home, 'venv'), path.join(home, 'alias')].join(path.delimiter) }, home, root }), uv);
  const core = fakePython(path.join(home, 'AppData', 'Local', 'Python', 'pythoncore-3.14-64'));
  assert.equal(agentcli.ownerPython({ env, home, root }), core);
});

test('publishExtras copies the interpreter and standard library only, once, and again when the owner updates it', () => {
  const home = path.join(tmp, 'py2'), root = path.join(tmp, 'agent-py2');
  const source = fakePython(path.join(home, 'AppData', 'Local', 'Python', 'pythoncore-3.14-64'));
  const opts = { root, env: { Path: '' }, home };
  assert.deepEqual(agentcli.publishExtras(opts), { published: true, errors: [] });
  const first = bridge.pythonDir(root);
  const files = fs.readdirSync(first, { recursive: true }).map(f => f.replace(/\\/g, '/')).filter(f => fs.statSync(path.join(first, f)).isFile()).sort();
  assert.deepEqual(files, ['DLLs/_ssl.pyd', 'Lib/ensurepip/_bundled/pip.whl', 'Lib/os.py', 'Lib/venv/__init__.py', 'published.json', 'python.exe', 'python3.dll', 'python314.dll']);
  assert.ok(fs.existsSync(path.join(first, 'Lib', 'site-packages')), 'empty, but there');
  const before = snapshot(root);
  assert.deepEqual(agentcli.publishExtras(opts), { published: false, errors: [] });
  assert.deepEqual(snapshot(root), before);

  write(path.join(source, 'python314.dll'), 'dll two, longer');
  assert.deepEqual(agentcli.publishExtras(opts), { published: true, errors: [] });
  const second = bridge.pythonDir(root);
  assert.notEqual(second, first);
  assert.ok(fs.existsSync(path.join(first, 'python.exe')), 'a hook still running from the old copy keeps it');
  write(path.join(source, 'python314.dll'), 'the third dll, longer again');
  agentcli.publishExtras(opts);
  assert.equal(agentcli.prunePython({ root, keep: 2, now: Date.now() + 86_400_000 }).length, 1);
  assert.ok(!fs.existsSync(first) && fs.existsSync(second) && fs.existsSync(bridge.pythonDir(root)));
});

// A pass can land while the owner's Python is being installed or updated, after the dll is in place.
test('a Python copy taken mid-install is replaced once the install finishes, though the dll is the same', () => {
  const home = path.join(tmp, 'py-mid'), root = path.join(tmp, 'agent-py-mid');
  const source = fakePython(path.join(home, 'AppData', 'Local', 'Python', 'pythoncore-3.14-64'));
  fs.rmSync(path.join(source, 'Lib', 'venv'), { recursive: true }); // not written yet
  write(path.join(source, 'DLLs', '_ssl.pyd'), 'ss'); // half written
  const opts = { root, env: { Path: '' }, home };
  agentcli.publishExtras(opts);
  const partial = bridge.pythonDir(root);
  const left = path.join(bridge.pythonRoot(root), '.3.14-0123456789abcdef.99999.tmp'); // a pass that was killed
  write(path.join(left, 'python.exe'), 'half');

  write(path.join(source, 'Lib', 'venv', '__init__.py'), 'venv');
  write(path.join(source, 'DLLs', '_ssl.pyd'), 'ssl');
  assert.deepEqual(agentcli.publishExtras(opts), { published: true, errors: [] });
  const full = bridge.pythonDir(root);
  assert.notEqual(full, partial);
  assert.equal(fs.readFileSync(path.join(full, 'Lib', 'venv', '__init__.py'), 'utf8'), 'venv');
  assert.equal(fs.readFileSync(path.join(full, 'DLLs', '_ssl.pyd'), 'utf8'), 'ssl');
  assert.ok(!fs.existsSync(left), 'the killed pass leaves nothing behind');

  // Python writing its cache as the owner uses it is not an update; a new copy still brings the cache along.
  write(path.join(source, 'Lib', '__pycache__', 'os.cpython-314.pyc'), 'cache');
  assert.deepEqual(agentcli.publishExtras(opts), { published: false, errors: [] });
  write(path.join(source, 'Lib', 'os.py'), 'os, updated');
  agentcli.publishExtras(opts);
  assert.ok(fs.existsSync(path.join(bridge.pythonDir(root), 'Lib', '__pycache__', 'os.cpython-314.pyc')));
});

test('only the account gets the Python copy, last on its Path, and uv still fetches its own', () => {
  const home = path.join(tmp, 'py3'), root = path.join(tmp, 'agent-py3');
  agentcli.publishExtras({ root, env: { Path: '' }, home });
  assert.equal(bridge.agentEnv({}, { root, account: 'atelier-agent' }).UV_PYTHON_PREFERENCE, undefined, 'no copy, nothing changes');
  agentcli.publishPython({ root, source: fakePython(path.join(home, 'py')) });
  const python = bridge.pythonDir(root);
  // This root is under the profile, which agentPath drops, so the order is checked with a folder outside it.
  const outside = path.join(path.parse(os.tmpdir()).root, 'python-test');
  assert.equal(bridge.agentPath(path.join(tmp, 'x'), { magick: '', python: outside }).split(path.delimiter).at(-1), outside);
  assert.equal(bridge.agentEnv({}, { root, account: 'atelier-agent' }).UV_PYTHON_PREFERENCE, 'only-managed');
  assert.equal(bridge.agentEnv({ UV_PYTHON_PREFERENCE: 'system' }, { root, account: 'atelier-agent' }).UV_PYTHON_PREFERENCE, 'system', "a project's own setting wins");
  assert.equal(bridge.agentEnv({}, { root, account: '' }).UV_PYTHON_PREFERENCE, undefined);
  assert.ok(python.startsWith(path.join(root, 'tools', 'python')));
});

// Neither call could touch the real folder if the refusal broke: no Python to copy, and nothing is ever old enough.
test("a throwaway Atelier never copies or prunes Python in the real agents' folder", { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  const refused = /leaves .*atelier-agent alone/;
  assert.throws(() => agentcli.publishPython({ root: bridge.AGENT_ROOT, source: path.join(tmp, 'no-python') }), refused);
  assert.throws(() => agentcli.prunePython({ root: bridge.AGENT_ROOT, keep: Infinity }), refused);
});

test("the security add-on's folder is in the account's own profile, where Python can make its private folders", () => {
  const root = path.join(tmp, 'agent-state');
  const state = (account, vars = {}) => bridge.agentEnv(vars, { root, account }).SECURITY_WARNINGS_STATE_DIR;
  // The one profile folder sure to exist here is our own, so it stands in for the account's.
  const mine = path.basename(os.homedir());
  assert.equal(state(mine), path.join(os.homedir(), 'AppData', 'Local', 'atelier', 'security'));
  assert.equal(state(mine, { SECURITY_WARNINGS_STATE_DIR: 'D:\\elsewhere' }), 'D:\\elsewhere', "a project's own setting wins");
  assert.equal(state('no-such-account-4mf8'), undefined, 'no profile folder, nothing set');
  assert.equal(state(''), undefined);
});
