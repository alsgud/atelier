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
//   - the auditor's checkers run in a plan-blind checkout of the agent's clone, writing only agent-side;
//   - `atelier lead` (as the dashboard's lead start runs it) starts claude in the lead's checkout with its prompt in
//     its own run folder, lands its planning commits and refuses a code commit, telling the lead; the lead's hooks
//     and watch work in agent mode (these tests share the leadp project and run in file order);
//   - `atelier mcp` runs as the agent and answers from the view, not the owner's board.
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

// Sealing is the runner's job, owner side. The agent account's own folders carry OWNER RIGHTS:(M) (the setup), so
// as that account (the runner's check runs the suite as it) changing rights is refused by design.
const asAgentAccount = os.userInfo().username.toLowerCase() === 'atelier-agent' && 'changing folder rights is refused to the agent account, by design';
test('sealReceipts makes receipts\\ with its own rights, inheritance broken, and refuses a junction', { skip: (!win && 'Windows rights') || asAgentAccount }, () => {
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

// ---------- `atelier lead` as the agent ----------

// The lead's stand-in claude: notes how it was started, makes the commit leadStub.mode names in its checkout, leaves a
// transcript where Claude Code keeps it in the account's home\claude, and exits. Its env is the bridge's allowlist,
// so everything it needs is baked into the file.
const leadSeen = path.join(tmp, 'lead-seen.json'), leadMode = path.join(tmp, 'lead-mode.txt');
const leadStub = path.join(tmp, 'lead-claude.mjs');
fs.writeFileSync(leadStub, `import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
process.on('uncaughtException', e => { fs.writeFileSync(${JSON.stringify(leadSeen + '.err')}, String(e.stack) + String(e.stderr || '') + String(e.stdout || '')); process.exit(1); });
const args = process.argv.slice(2);
const prompt = args[args.indexOf('--append-system-prompt-file') + 1];
fs.writeFileSync(${JSON.stringify(leadSeen)}, JSON.stringify({ cwd: process.cwd(), args, prompt, promptText: fs.readFileSync(prompt, 'utf8').slice(0, 4000),
  env: { ATELIER_AGENT: process.env.ATELIER_AGENT, ATELIER_ROLE: process.env.ATELIER_ROLE, ATELIER_PROJECT: process.env.ATELIER_PROJECT, USERPROFILE: process.env.USERPROFILE, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR } }));
const mode = fs.readFileSync(${JSON.stringify(leadMode)}, 'utf8'), file = mode.slice(0, mode.indexOf('\\n')), text = mode.slice(mode.indexOf('\\n') + 1);
fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text + '\\n');
execFileSync('git', ['add', '-A']); execFileSync('git', ['commit', '-q', '-m', 'lead: ' + file], { stdio: 'pipe' });
const t = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', process.cwd().replace(/[^A-Za-z0-9]/g, '-'), 'sess-' + Date.now() + '.jsonl');
fs.mkdirSync(path.dirname(t), { recursive: true });
fs.writeFileSync(t, JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 5 } } }) + '\\n');
`);

test("atelier lead runs claude as the agent in the lead's checkout, and lands only the planning commits it may make", async () => {
  const lrepo = path.join(tmp, 'lead-repo');
  fs.mkdirSync(lrepo);
  g(lrepo, 'init', '-q', '-b', 'main');
  g(lrepo, 'config', 'user.name', 'Owner'); g(lrepo, 'config', 'user.email', 'owner@example.invalid');
  write(path.join(lrepo, 'lib', 'app.mjs'), 'export const v = 1;\n');
  write(path.join(lrepo, 'atelier', 'PLAN.md'), '# Plan\n');
  g(lrepo, 'add', '-A'); g(lrepo, 'commit', '-q', '-m', 'first');
  const repos = path.join(home, 'repos.json');
  const known = fs.existsSync(repos) ? JSON.parse(fs.readFileSync(repos, 'utf8')) : {};
  fs.writeFileSync(repos, JSON.stringify({ ...known, leadp: lrepo }));
  const project = await import('../lib/project.mjs');
  project.init('leadp');
  const events = path.join(home, 'events.jsonl');
  const lead = async () => {
    const child = spawn(process.execPath, [CLI, 'lead', 'leadp'], {
      env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: leadStub, ATELIER_LEAD_KEEP_MS: '200' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = ''; child.stderr.on('data', c => { err += c; });
    const code = await new Promise(r => child.on('close', r));
    assert.equal(code, 0, `${err}${fs.existsSync(leadSeen + '.err') ? fs.readFileSync(leadSeen + '.err', 'utf8') : ''}`);
    return JSON.parse(fs.readFileSync(leadSeen, 'utf8'));
  };

  fs.writeFileSync(leadMode, 'atelier/PLAN.md\n# Plan\n\nRound 2: the lead\'s own words.');
  const seen = await lead();
  const checkout = path.join(agentRoot, 'clones', 'leadp', 'lead');
  assert.equal(path.resolve(seen.cwd).toLowerCase(), checkout.toLowerCase(), "claude ran in the lead's checkout of the agent clone, not the owner's repo");
  assert.equal(path.resolve(seen.prompt), path.join(agentRoot, 'runs', 'lead-leadp', 'lead.md'), 'its instructions are in its own run folder');
  assert.match(seen.promptText, /leadp/, 'with the project filled in');
  assert.ok(!seen.args.some(a => a.toLowerCase().includes(home.toLowerCase())), `no argument names the owner's ~/.atelier:\n${seen.args.join('\n')}`);
  assert.deepEqual([seen.env.ATELIER_AGENT, seen.env.ATELIER_ROLE, seen.env.ATELIER_PROJECT], ['1', 'lead', 'leadp']);
  assert.equal(path.resolve(seen.env.USERPROFILE), path.join(agentRoot, 'home'), "the agent's own profile, not the owner's");
  // The wrapper took the planning commit onto the owner's main, in the main checkout, and recorded the transcript.
  assert.match(fs.readFileSync(path.join(lrepo, 'atelier', 'PLAN.md'), 'utf8'), /the lead's own words/);
  assert.match(g(lrepo, 'log', '-1', '--format=%s', 'main'), /^lead: atelier\/PLAN\.md/);
  assert.match(fs.readFileSync(events, 'utf8'), /planning commits landed on main/);
  const transcript = fs.readFileSync(path.join(project.dir('leadp'), 'lead-transcript.txt'), 'utf8');
  assert.ok(transcript.startsWith(path.join(agentRoot, 'home', 'claude', 'projects')), transcript);

  // A lead commit to code is refused, the lead is told on its watch, and main stays where it was.
  const before = g(lrepo, 'rev-parse', 'main');
  fs.writeFileSync(leadMode, 'lib/app.mjs\nexport const v = 666;');
  await lead();
  assert.equal(g(lrepo, 'rev-parse', 'main'), before);
  assert.equal(fs.readFileSync(path.join(lrepo, 'lib', 'app.mjs'), 'utf8'), 'export const v = 1;\n');
  const told = fs.readFileSync(events, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.type === 'needs-lead' && e.id === 'leadp');
  assert.equal(told.length, 1, 'told once');
  assert.match(told[0].msg, /lib\/app\.mjs/);
});

test("the lead's hooks run in agent mode against the view, keeping their own notes in the lead's run folder", async () => {
  const view = await import('../lib/view.mjs');
  const vdir = path.join(agentRoot, 'view');
  view.publish(vdir);
  const env = { SystemRoot: process.env.SystemRoot, Path: process.env.Path || process.env.PATH, PATH: process.env.PATH || process.env.Path,
    ATELIER_AGENT: '1', ATELIER_HOME: agentRoot, ATELIER_VIEW: vdir, ATELIER_ROLE: 'lead', ATELIER_PROJECT: 'leadp', ATELIER_NO_TICK: '1' };
  const cli = (argv, input) => spawnSync(process.execPath, [CLI, ...argv], { env, input, encoding: 'utf8', windowsHide: true, cwd: path.join(agentRoot, 'clones', 'leadp', 'lead') });
  const stop = cli(['lead-stop', 'leadp'], JSON.stringify({ session_id: 's', transcript_path: path.join(tmp, 'nowhere.jsonl'), stop_hook_active: false }));
  assert.equal(stop.status, 0, stop.stderr);
  assert.match(stop.stdout, /Your watch isn't running/, 'it still keeps the lead listening');
  const ctx = cli(['lead-context', 'leadp'], '{}');
  assert.equal(ctx.status, 0, ctx.stderr);
  assert.match(JSON.parse(ctx.stdout).hookSpecificOutput.additionalContext, /You are the lead for leadp/);
  const line = cli(['statusline'], '{}');
  assert.equal(line.status, 0, line.stderr);
  assert.match(line.stdout, /^atelier · \d+ running/);
  assert.ok(!fs.existsSync(path.join(vdir, 'projects', 'leadp', 'lead-transcript.txt')), 'nothing owner-side was written from the hooks');
  // An owner-only command is still refused in the same shell.
  const refused = cli(['gate', 'leadp', 'spec', 'approve'], '');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /needs the owner/);
});

test("Tuesday's connector runs as the agent and reads only the view", async () => {
  const view = await import('../lib/view.mjs');
  const vdir = path.join(agentRoot, 'view');
  const card = (id, title) => `---\nid: ${id}\ntitle: ${title}\nstatus: running\nproject: leadp\nrepo: ${path.join(tmp, 'lead-repo')}\n---\n\n${title}.\n`;
  // One card the owner's board has but the view doesn't yet, and one only in the view: what it answers shows where it read.
  view.publish(vdir);
  write(path.join(vdir, 'board', 'vw01.md'), card('vw01', 'Only the view has this'));
  write(path.join(home, 'board', 'ow01.md'), card('ow01', 'Only the owner board has this'));
  const child = spawn(process.execPath, [CLI, 'mcp', '--url', 'http://127.0.0.1:4747'], { env: { ...process.env, ATELIER_AGENT_CLONES: '1' }, windowsHide: true });
  let out = '', err = '';
  child.stderr.on('data', d => { err += d; });
  const replies = new Map();
  child.stdout.setEncoding('utf8').on('data', d => { out += d; let i; while ((i = out.indexOf('\n')) >= 0) { const m = JSON.parse(out.slice(0, i)); out = out.slice(i + 1); replies.set(m.id, m); } });
  const send = (id, method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); };
  const reply = async id => { for (const until = Date.now() + 30_000; Date.now() < until; await new Promise(r => setTimeout(r, 50))) if (replies.has(id)) return replies.get(id); throw new Error(`no reply ${id}: ${err}`); };
  try {
    send(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    await reply(1);
    send(2, 'tools/call', { name: 'task', arguments: { id: 'vw01' } });
    assert.match(JSON.stringify(await reply(2)), /Only the view has this/);
    send(3, 'tools/call', { name: 'task', arguments: { id: 'ow01' } });
    assert.match(JSON.stringify(await reply(3)), /There's no task \\"ow01\\"/, "the owner's own board is out of its reach");
  } finally {
    child.stdin.end();
    await new Promise(r => child.on('close', r));
    fs.rmSync(path.join(home, 'board', 'ow01.md'), { force: true });
  }
});
