// Step 8 of docs/agent-account-design.md (sections 4 and 5): every role runs as the agent account.
// Covers:
//   - request qmer: the runner seals the agent run folder's receipts\ before the agent's first iteration (a real
//     icacls seal against your own account: inheritance broken, a junction refused), and a runner that can't seal
//     pauses the task for the lead without ever starting the agent;
//   - the lead's commits: made in its own checkout of the agent clone, taken onto the owner's base only when every
//     new commit touches lead-owned paths. One touching atelier/ lands in the owner's main checkout; one touching
//     lib/, the charter, or a lib/ change undone again, is refused with the file named; a rewrite is refused; the
//     ledger stays out of the clone's git; a hook planted in the clone never runs during the owner's fetch;
//   - claude's arguments under the account name the published CLI copy, never the owner's checkout or profile;
//   - the auditor's checkers run in a plan-blind checkout of the agent's clone, writing only agent-side.
// "The agent" is a plain spawn with the bridge's environment (agentAccount unset), as on any PC before setup.
//   node --test test/agent-roles.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-roles-'));
const home = path.join(tmp, 'home');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
for (const d of ['board', 'runs', 'worktrees', 'lessons', 'foreman']) fs.mkdirSync(path.join(home, d), { recursive: true });
const agentRoot = path.join(tmp, 'agent');
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
const configFile = path.join(home, 'config.json');
const setConfig = extra => fs.writeFileSync(configFile, JSON.stringify({ agentRoot, ...extra }));
setConfig({});
// The auditor's stand-in claude (read when lib/runner.mjs loads): notes where it ran and what it could see.
const auditSeen = path.join(tmp, 'audit-seen.jsonl');
process.env.ATELIER_CLAUDE = path.join(tmp, 'audit-claude.mjs');
fs.writeFileSync(process.env.ATELIER_CLAUDE, `import fs from 'node:fs';
let input = '';
process.stdin.on('data', c => { input += c; }).on('end', () => {
  fs.appendFileSync(${JSON.stringify(auditSeen)}, JSON.stringify({ cwd: process.cwd(), runDir: process.env.ATELIER_RUN_DIR, plan: fs.existsSync('atelier/PLAN.md'), charter: fs.existsSync('atelier/CHARTER.md') }) + '\\n');
  console.log(JSON.stringify({ type: 'result', result: 'No drift.\\n\`\`\`json\\n[]\\n\`\`\`' }));
});
`);

const agentcli = await import('../lib/agentcli.mjs');
const ag = await import('../lib/agentgit.mjs');

after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const win = process.platform === 'win32';
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
function g(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const icacls = dir => spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe'), [dir], { encoding: 'utf8', windowsHide: true }).stdout;

// ---------- request qmer: the run folder's receipts\ ----------

test('sealReceipts makes receipts\\ with its own rights, inheritance broken, and refuses a junction', { skip: !win && 'Windows rights' }, () => {
  const me = os.userInfo().username;
  const run = path.join(agentRoot, 'runs', 'seal');
  fs.mkdirSync(run, { recursive: true });
  const dir = agentcli.sealReceipts(run, me);
  assert.equal(dir, path.join(run, 'receipts'));
  const acl = icacls(dir);
  assert.ok(acl.includes(me), `the account is named in the folder's rights:\n${acl}`);
  assert.doesNotMatch(acl, /\(I\)/, `nothing is inherited from the run folder:\n${acl}`);
  assert.equal(agentcli.sealReceipts(run, me), dir, 'sealing again is harmless');

  // A junction planted where receipts\ goes would carry the new rights onto its target: refused, target untouched.
  const run2 = path.join(agentRoot, 'runs', 'seal2'), target = path.join(tmp, 'owner-folder');
  fs.mkdirSync(run2, { recursive: true }); fs.mkdirSync(target, { recursive: true });
  const before = icacls(target).replace(target, '');
  fs.symlinkSync(target, path.join(run2, 'receipts'), 'junction');
  assert.throws(() => agentcli.sealReceipts(run2, me), /is a link, junction or file/);
  assert.equal(icacls(target).replace(target, ''), before, "the junction's target kept its rights");
});

test('a runner that cannot seal receipts\\ pauses the task for the lead before the agent ever runs', async () => {
  const repo = path.join(tmp, 'seal-repo');
  fs.mkdirSync(repo);
  g(repo, 'init', '-q', '-b', 'main');
  write(path.join(repo, 'README.md'), '# r\n');
  g(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'add', '-A');
  g(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'start');
  fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ sealrepo: repo }));
  const ran = path.join(tmp, 'agent-ran.txt');
  const fake = path.join(tmp, 'fake-claude.mjs');
  fs.writeFileSync(fake, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(ran)}, 'ran'); console.log(JSON.stringify({ type: 'result', result: 'ATELIER_STATUS: DONE' }));\n`);
  const id = 'sl01';
  const meta = { id, title: 'Seal first', status: 'queued', repo, base: 'main', autonomy: 'branch', where: 'local', check: `"${process.execPath}" -e "process.exit(0)"`, iterations: 1, hours: 1 };
  fs.writeFileSync(path.join(home, 'board', `${id}.md`), `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\nSeal first.\n`);
  // An account no PC has: icacls can't grant it anything, so the seal fails (on any OS, for its own reason).
  setConfig({ agentAccount: 'no-such-atelier-agent-qmer' });
  fs.writeFileSync(path.join(home, 'tick.lock'), String(process.pid)); // the runner's exit tick gives up at once
  try {
    const child = spawn(process.execPath, [CLI, 'run', id], { env: { ...process.env, ATELIER_CLAUDE: fake, ATELIER_ROLE: '' }, windowsHide: true, stdio: 'ignore' });
    await new Promise(r => child.on('close', r));
  } finally { setConfig({}); }
  const card = fs.readFileSync(path.join(home, 'board', `${id}.md`), 'utf8');
  assert.match(card, /^status: paused$/m);
  assert.match(card, /^reason: for the lead: the agent's run folder couldn't be prepared/m);
  assert.ok(!fs.existsSync(ran), 'the agent never started');
  assert.ok(!fs.existsSync(path.join(agentRoot, 'clones', 'sealrepo', id)), 'no checkout was made for it either');
  assert.match(fs.readFileSync(path.join(home, 'runs', id, 'runner.log'), 'utf8'), /could not seal/);
});

// ---------- the lead's commits ----------

// The owner's project repo, on main in its "main checkout" (as the live install is).
const repo = path.join(tmp, 'owner-repo');
fs.mkdirSync(repo);
g(repo, 'init', '-q', '-b', 'main');
g(repo, 'config', 'user.name', 'Owner'); g(repo, 'config', 'user.email', 'owner@example.invalid');
write(path.join(repo, 'lib', 'app.mjs'), 'export const v = 1;\n');
write(path.join(repo, 'atelier', 'PLAN.md'), '# Plan\n');
write(path.join(repo, 'atelier', 'CHARTER.md'), '# Charter\n');
g(repo, 'add', '-A'); g(repo, 'commit', '-q', '-m', 'first');

const leadCommit = (wt, files, msg) => {
  for (const [f, s] of Object.entries(files)) write(path.join(wt, f), s);
  ag.agentMust(wt, 'add', '-A');
  ag.agentMust(wt, 'commit', '-q', '-m', msg);
  return ag.agentMust(wt, 'rev-parse', 'HEAD');
};
const resetLead = wt => { ag.agentMust(wt, 'fetch', '-q', 'origin'); ag.agentMust(wt, 'reset', '-q', '--hard', 'origin/main'); };

test("the lead works in its own checkout of the agent clone, and its ledger stays out of git", () => {
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  assert.equal(path.resolve(wt), path.join(agentRoot, 'clones', 'proj', 'lead'));
  assert.equal(ag.agentGit(wt, 'symbolic-ref', '--short', 'HEAD').out, 'lead');
  assert.equal(ag.agentMust(wt, 'rev-parse', 'HEAD'), g(repo, 'rev-parse', 'main'));
  assert.ok(!g(wt, 'remote', 'get-url', 'origin').includes('owner-repo'), "the clone doesn't point at the owner's .git");
  write(path.join(wt, 'atelier', 'LEDGER.md'), '# Ledger\n');
  assert.equal(ag.agentMust(wt, 'status', '--porcelain'), '', 'the ledger is excluded in the clone');
  assert.equal(agentcli.ensureLeadCheckout('proj', repo, 'main'), wt, 'a second call reuses it');
});

test('a lead commit touching atelier/ lands on the owner\'s base, in the main checkout', () => {
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  const sha = leadCommit(wt, { 'atelier/PLAN.md': '# Plan\n\nRound 2.\n', '.gitignore': 'node_modules\n' }, 'Plan round 2');
  const r = agentcli.landLead('proj', repo, 'main');
  assert.deepEqual(r, { ok: true, moved: true, sha });
  assert.equal(g(repo, 'rev-parse', 'main'), sha);
  assert.match(fs.readFileSync(path.join(repo, 'atelier', 'PLAN.md'), 'utf8'), /Round 2/, "the owner's checkout has it on disk");
  assert.equal(g(repo, 'status', '--porcelain'), '', 'and is clean');
  assert.deepEqual(agentcli.landLead('proj', repo, 'main'), { ok: true, moved: false, sha }, 'nothing new: nothing moves');
});

test('a lead commit touching lib/ is refused, naming the file, and the base stays where it was', () => {
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  const was = g(repo, 'rev-parse', 'main');
  leadCommit(wt, { 'atelier/PLAN.md': '# Plan\n\nRound 3.\n' }, 'Plan round 3');
  leadCommit(wt, { 'lib/app.mjs': 'export const v = 2;\n' }, 'sneak a code change');
  const r = agentcli.landLead('proj', repo, 'main');
  assert.equal(r.ok, false);
  assert.deepEqual(r.files, ['lib/app.mjs']);
  assert.match(r.reason, /lib\/app\.mjs, outside what the lead may change/);
  assert.equal(g(repo, 'rev-parse', 'main'), was, "the owner's base didn't move, not even for the planning commit");
  assert.equal(fs.readFileSync(path.join(repo, 'lib', 'app.mjs'), 'utf8').replace(/\r\n/g, '\n'), 'export const v = 1;\n');

  // Undoing it in a later commit still leaves the commit itself: refused all the same.
  leadCommit(wt, { 'lib/app.mjs': 'export const v = 1;\n' }, 'undo it');
  assert.deepEqual(agentcli.landLead('proj', repo, 'main').files, ['lib/app.mjs']);
  resetLead(wt);
});

test('the charter, the rulings and the ledger are not the lead\'s to commit, even under atelier/', () => {
  for (const f of ['atelier/CHARTER.md', 'atelier/RULINGS.md', 'atelier/LEDGER.md', 'atelier\\LEDGER-archive.md']) assert.equal(agentcli.leadMayCommit(f), false, f);
  for (const f of ['atelier/PLAN.md', 'atelier/briefs/x.md', '.gitignore', 'web/.gitignore', '.editorconfig']) assert.equal(agentcli.leadMayCommit(f), true, f);
  for (const f of ['lib/app.mjs', 'package.json', 'atelierx/PLAN.md']) assert.equal(agentcli.leadMayCommit(f), false, f);
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  const was = g(repo, 'rev-parse', 'main');
  leadCommit(wt, { 'atelier/CHARTER.md': '# Charter\n\nThe lead rewrote it.\n' }, 'edit the charter');
  const r = agentcli.landLead('proj', repo, 'main');
  assert.deepEqual([r.ok, r.files], [false, ['atelier/CHARTER.md']]);
  assert.equal(g(repo, 'rev-parse', 'main'), was);
  resetLead(wt);
});

test('lead commits that rewrite the base are refused, and a merge of a newer base lands', () => {
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  // The owner side moves on (a task landed) while the lead commits on the older base.
  write(path.join(repo, 'lib', 'app.mjs'), 'export const v = 3;\n');
  g(repo, 'commit', '-q', '-am', 'a task landed');
  const landed = g(repo, 'rev-parse', 'main');
  leadCommit(wt, { 'atelier/PLAN.md': '# Plan\n\nRound 4.\n' }, 'Plan round 4');
  const r = agentcli.landLead('proj', repo, 'main');
  assert.equal(r.ok, false);
  assert.match(r.reason, /don't build on the newest main/);
  assert.equal(g(repo, 'rev-parse', 'main'), landed);
  // The lead merges the newer base in (its checkout is refreshed on every start); the task's lib/ change came from
  // the base, not from the lead, so it doesn't count against the lead.
  agentcli.ensureLeadCheckout('proj', repo, 'main');
  const merged = ag.agentMust(wt, 'rev-parse', 'HEAD');
  const r2 = agentcli.landLead('proj', repo, 'main');
  assert.deepEqual(r2, { ok: true, moved: true, sha: merged });
  assert.match(fs.readFileSync(path.join(repo, 'atelier', 'PLAN.md'), 'utf8'), /Round 4/);
});

test("a hook planted in the lead's clone never runs during the owner's fetch", () => {
  const wt = agentcli.ensureLeadCheckout('proj', repo, 'main');
  const marker = path.join(tmp, 'lead-hook-ran.txt');
  const clone = path.join(agentRoot, 'clones', 'proj', '.repo', '.git');
  const hook = `#!/bin/sh\necho ran >> "${marker.replace(/\\/g, '/')}"\n`;
  for (const h of ['pre-upload-pack', 'post-checkout', 'reference-transaction', 'pre-commit']) write(path.join(clone, 'hooks', h), hook);
  for (const h of ['pre-upload-pack', 'post-checkout', 'reference-transaction', 'pre-commit']) fs.chmodSync(path.join(clone, 'hooks', h), 0o755);
  ag.agentMust(wt, 'config', 'core.fsmonitor', `echo ran >> "${marker.replace(/\\/g, '/')}"`);
  leadCommit(wt, { 'atelier/PLAN.md': '# Plan\n\nRound 5.\n' }, 'Plan round 5');
  assert.ok(fs.existsSync(marker), "the planted traps are live for the agent's own git");
  fs.rmSync(marker);
  const r = agentcli.landLead('proj', repo, 'main');
  assert.equal(r.ok, true, r.reason);
  assert.ok(!fs.existsSync(marker), 'nothing of the clone ran as the owner');
  ag.agentMust(wt, 'config', '--unset', 'core.fsmonitor');
});

// ---------- claude's arguments, and the auditor ----------

test("claude's arguments name only files the agent account can read once it is on", async () => {
  const { claudeArgs } = await import('../lib/runner.mjs');
  const { config, PKG } = await import('../lib/home.mjs');
  const root = path.join(tmp, 'fa-root'), sha = 'a'.repeat(40);
  write(agentcli.shimFile(root), agentcli.shimText(root, sha));
  const on = { ...config(), agentRoot: root, agentAccount: 'atelier-agent' };
  const args = claudeArgs({ id: 'fa01', role: 'builder' }, path.join(root, 'runs', 'fa01'), 'iteration 1', on);
  assert.deepEqual(agentcli.forAgent(args, { ...on, agentAccount: '' }), args, 'unchanged while the account is off');
  const out = agentcli.forAgent(args, on);
  assert.equal(out[out.indexOf('--append-system-prompt-file') + 1], path.join(root, 'tools', 'atelier', sha, 'prompts', 'standing-orders.md'));
  assert.ok(!out.some(a => String(a).toLowerCase().startsWith(PKG.toLowerCase())), `nothing names the owner's checkout:\n${out.join('\n')}`);
  assert.equal(out.length, args.length, 'nothing else is lost');
  // A kit bundled in the checkout moves to the copy; a plugin in the owner's own profile is dropped.
  const owners = path.join(os.homedir(), '.claude', 'plugins', 'x');
  assert.deepEqual(agentcli.forAgent(['--plugin-dir', owners, '--plugin-dir', path.join(PKG, 'kits', 'threejs'), '-p'], on),
    ['--plugin-dir', path.join(root, 'tools', 'atelier', sha, 'kits', 'threejs'), '-p']);
  assert.ok(agentcli.PARTS.includes('kits'), 'the kits are published with the CLI');
});

test("the auditor checks a plan-blind checkout in the agent's clone, never a worktree of the owner's repo", async () => {
  const arepo = path.join(tmp, 'audit-repo');
  fs.mkdirSync(arepo);
  g(arepo, 'init', '-q', '-b', 'main');
  g(arepo, 'config', 'user.name', 'Owner'); g(arepo, 'config', 'user.email', 'owner@example.invalid');
  write(path.join(arepo, 'lib', 'app.mjs'), 'export const v = 1;\n');
  write(path.join(arepo, 'atelier', 'CHARTER.md'), '# Charter\n\n## What we make\nA small app.\n');
  write(path.join(arepo, 'atelier', 'PLAN.md'), '# Plan\n');
  g(arepo, 'add', '-A'); g(arepo, 'commit', '-q', '-m', 'first');
  const repos = path.join(home, 'repos.json');
  const known = fs.existsSync(repos) ? JSON.parse(fs.readFileSync(repos, 'utf8')) : {};
  fs.writeFileSync(repos, JSON.stringify({ ...known, auditproj: arepo }));
  const project = await import('../lib/project.mjs');
  project.init('auditproj');
  const auditor = await import('../lib/auditor.mjs');
  const wt = path.join(agentRoot, 'clones', 'auditproj', 'audit-auditproj');
  process.env.ATELIER_AGENT_CLONES = '1';
  try {
    const r1 = await auditor.audit('auditproj', { log: () => {} });
    assert.equal(r1.product, g(arepo, 'rev-parse', '--short=7', 'main'));
    let seen = fs.readFileSync(auditSeen, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.ok(seen.length >= 1, 'the checkers ran');
    for (const s of seen) {
      assert.equal(path.resolve(s.cwd).toLowerCase(), wt.toLowerCase(), 'in the agent clone');
      assert.equal(path.resolve(s.runDir), path.join(agentRoot, 'runs', 'audit-auditproj'), 'writing only agent-side');
      assert.equal(s.plan, false, "the lead's plan was taken out");
      assert.equal(s.charter, true, "the owner's charter is there to check against");
    }
    assert.ok(!fs.existsSync(wt), 'the checkout is gone afterwards');
    assert.equal(g(arepo, 'worktree', 'list').split('\n').length, 1, "no worktree was ever added to the owner's repo");
    assert.ok(!fs.existsSync(path.join(project.dir('auditproj'), 'audit-wt')));
    assert.ok(fs.existsSync(path.join(project.dir('auditproj'), 'audits')), 'the report stays owner-side');

    // The next audit starts from the owner's base as it is then.
    write(path.join(arepo, 'lib', 'app.mjs'), 'export const v = 2;\n');
    g(arepo, 'commit', '-q', '-am', 'second');
    fs.rmSync(auditSeen);
    const r2 = await auditor.audit('auditproj', { log: () => {} });
    assert.equal(r2.product, g(arepo, 'rev-parse', '--short=7', 'main'));
    seen = fs.readFileSync(auditSeen, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.ok(seen.every(s => s.plan === false));
  } finally { delete process.env.ATELIER_AGENT_CLONES; }
});
