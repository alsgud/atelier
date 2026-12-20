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

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
