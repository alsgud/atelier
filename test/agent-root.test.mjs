// Step 4 of docs/agent-account-design.md (section 3): with config.agentRoot set, a run splits in two. What the agent
// writes (PROGRESS, DECISIONS, QUESTIONS, evidence, lessons) lands under <agentRoot>, outside the owner's profile,
// and the runner's own files (lock, log, last check, iteration logs) stay in ~/.atelier/runs/<id>. The dashboard
// reads each from its own side. Runs the real CLI runner with a stand-in agent (a .mjs ATELIER_CLAUDE) in a
// throwaway ATELIER_HOME, then the real dashboard handler. With agentRoot unset both sides are one folder, as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agentroot-'));
const home = path.join(root, 'home');
const agentRoot = path.join(root, 'agent');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Agent root test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const { paths, writeJson, agentRunFolder, agentRoot: rootOf } = await import('../lib/home.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const ID = 'ar1';
const repo = path.join(root, 'repo');
const fake = path.join(root, 'fake-claude.mjs');
const seenFile = path.join(root, 'seen.json');
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8', windowsHide: true });

// The stand-in agent: writes where the runner told it (ATELIER_RUN_DIR), commits one file, notes what it saw.
const FAKE = `
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
let prompt = '';
for await (const c of process.stdin) prompt += c;
const run = process.env.ATELIER_RUN_DIR;
fs.appendFileSync(path.join(run, 'PROGRESS.md'), '\\n## Iteration 1\\nThe stand-in agent was here.\\n');
fs.mkdirSync(path.join(run, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(run, 'evidence', 'EVIDENCE.md'), '# Evidence\\n\\nA stand-in run: the agent wrote this file and one picture, and committed one file.\\n');
fs.writeFileSync(path.join(run, 'evidence', 'shot.png'), 'png');
fs.writeFileSync('made.txt', 'made\\n');
spawnSync('git', ['add', 'made.txt'], { windowsHide: true });
spawnSync('git', ['commit', '-q', '-m', 'stand-in work'], { windowsHide: true });
const lock = path.join(process.env.ATELIER_HOME, 'runs', process.env.ATELIER_TASK, 'runner.lock');
fs.writeFileSync(process.env.FAKE_SEEN, JSON.stringify({ run, lockInHome: fs.existsSync(lock), args: process.argv.slice(2), prompt }));
console.log(JSON.stringify({ type: 'result', result: 'Done.\\nATELIER_STATUS: DONE', usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0 }));
`;

let server, base, viewBase, cookie, seen;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };

before(async () => {
  for (const d of ['board', 'runs', 'worktrees', 'lessons', 'foreman']) fs.mkdirSync(path.join(home, d), { recursive: true });
  writeJson(paths.config, { agentRoot });
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'README.md'), '# repo\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'start');
  writeJson(paths.repos, { agentroot: repo });
  fs.writeFileSync(fake, FAKE);
  const meta = { id: ID, title: 'Split run folders', status: 'queued', repo, base: 'main', autonomy: 'branch', where: 'local', check: `"${process.execPath}" -e "process.exit(0)"`, iterations: 1, hours: 1 };
  fs.writeFileSync(path.join(home, 'board', `${ID}.md`), `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\nSplit the run folder.\n`);

  // The runner starts a detached tick as it exits; holding the tick's lock makes any such tick give up at once.
  fs.writeFileSync(path.join(home, 'tick.lock'), String(process.pid));
  const child = spawn(process.execPath, [CLI, 'run', ID], { env: { ...process.env, ATELIER_CLAUDE: fake, FAKE_SEEN: seenFile, ATELIER_ROLE: '' }, windowsHide: true, stdio: 'ignore' });
  await new Promise(r => child.on('close', r));
  seen = JSON.parse(fs.readFileSync(seenFile, 'utf8'));

  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  viewBase = `http://127.0.0.1:${port + 1}`;
  const log = console.log; console.log = () => {}; // the banner is not for test output
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000;
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

const agentRun = path.join(agentRoot, 'runs', ID);
const ownerRun = path.join(home, 'runs', ID);

test('the agent is pointed at the agent side: its run folder, its lessons, and nothing of the runner', () => {
  assert.equal(path.resolve(seen.run), agentRun, 'ATELIER_RUN_DIR is the agent-side run folder');
  assert.ok(seen.lockInHome, 'the runner held its lock in ~/.atelier while the agent ran');
  const added = seen.args.flatMap((a, i) => seen.args[i - 1] === '--add-dir' ? [a, seen.args[i + 1]] : []);
  assert.deepEqual(added.map(a => path.resolve(a)), [agentRun, path.join(agentRoot, 'lessons')]);
  for (const f of ['PROGRESS.md', 'DECISIONS.md', 'QUESTIONS.md']) assert.ok(seen.prompt.includes(path.join(agentRun, f)), `the prompt names the agent-side ${f}`);
  assert.ok(seen.prompt.includes(path.join(agentRoot, 'lessons', 'agentroot.md')), 'the prompt names the agent-side lessons file');
  assert.ok(!seen.prompt.includes(ownerRun), 'the prompt never points the agent into ~/.atelier/runs');
});

test("PROGRESS and evidence land under agentRoot; the runner's lock, log, check and iteration logs don't", () => {
  assert.match(fs.readFileSync(path.join(agentRun, 'PROGRESS.md'), 'utf8'), /stand-in agent was here/);
  for (const f of ['DECISIONS.md', 'QUESTIONS.md', path.join('evidence', 'EVIDENCE.md'), path.join('evidence', 'shot.png')]) assert.ok(fs.existsSync(path.join(agentRun, f)), `${f} is on the agent side`);
  assert.ok(fs.existsSync(path.join(agentRoot, 'lessons', 'agentroot.md')), 'the lessons file is on the agent side');
  assert.ok(!fs.existsSync(path.join(home, 'lessons', 'agentroot.md')), 'and not in ~/.atelier');

  const agentFiles = fs.readdirSync(agentRun);
  for (const f of agentFiles) assert.doesNotMatch(f, /^(runner\.(lock|log)|last-check\.txt|iter-\d+\.jsonl|review-\d+.*\.jsonl|BLOCKED\.md|pr-body\.md)$/, `${f} is a runner file on the agent side`);
  assert.match(fs.readFileSync(path.join(ownerRun, 'runner.log'), 'utf8'), /started in/);
  assert.match(fs.readFileSync(path.join(ownerRun, 'last-check.txt'), 'utf8'), /^PASS/);
  assert.ok(fs.existsSync(path.join(ownerRun, 'iter-01.jsonl')), 'the iteration log stays with the runner');
  for (const f of ['PROGRESS.md', 'DECISIONS.md', 'QUESTIONS.md', 'evidence']) assert.ok(!fs.existsSync(path.join(ownerRun, f)), `${f} isn't written in ~/.atelier`);
  assert.match(fs.readFileSync(path.join(home, 'board', `${ID}.md`), 'utf8'), /^status: (review|done)$/m, 'and the task finished');
});

test('the dashboard shows both sides: the agent\'s notes and proof, the runner\'s last check', async () => {
  const t = await (await fetch(`${base}/api/task/${ID}?wait`, { headers: { cookie } })).json();
  assert.match(t.progress, /stand-in agent was here/);
  assert.match(t.lastCheck, /^PASS/);
  assert.match(t.evidence.notes, /stand-in run/);
  const shot = t.evidence.files.find(f => f.name === 'shot.png');
  assert.ok(shot?.url, 'the proof picture has a view link');
  const r = await fetch(`${viewBase}${shot.url}`);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'png');
});

// Request ushd: every other reader of the agent's notes reads the agent side too, not ~/.atelier/runs.
test('the Inbox, the lead\'s proof, the connector and `atelier show` read the agent side', async () => {
  fs.writeFileSync(path.join(agentRun, 'QUESTIONS.md'), '# Questions\n\n## Should the badge be lilac?\nContext: the design says lilac means active.\n');
  const inbox = await import('../lib/inbox.mjs');
  assert.deepEqual(inbox.openQuestion(ID), { title: 'Should the badge be lilac?', body: 'Context: the design says lilac means active.' });
  assert.match(inbox.evidenceFor(ID).notes, /stand-in run/);
  const asks = await import('../lib/asks.mjs');
  assert.deepEqual(asks.collect({ task: ID }).map(p => [p.src, p.name]), [[path.join(agentRun, 'evidence', 'shot.png'), `${ID}-shot.png`]]);
  const mcp = await import('../lib/mcp.mjs');
  const told = mcp.callTool('task', { id: ID }, { base });
  assert.equal(told.isError, false, told.content[0].text);
  assert.match(told.structuredContent.latest.text, /stand-in agent was here/);
  const shown = spawnSync(process.execPath, [CLI, 'show', ID], { env: process.env, encoding: 'utf8', windowsHide: true });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /--- progress \(latest\) ---[\s\S]*stand-in agent was here/);
  assert.match(shown.stdout, /--- questions ---[\s\S]*Should the badge be lilac\?/);
  assert.match(shown.stdout, /--- last check ---\nPASS/, 'the last check still comes from the runner\'s side');
});

test('with agentRoot unset, the dashboard reads a task\'s notes and proof from ~/.atelier/runs, as before', async () => {
  const cfg = paths.config, saved = fs.readFileSync(cfg, 'utf8');
  const id = 'ar2', run = path.join(home, 'runs', id);
  fs.writeFileSync(path.join(home, 'board', `${id}.md`), `---\nid: ${id}\ntitle: One folder\nstatus: review\nrepo: ${repo}\nbase: main\niterations: 1\nhours: 1\n---\n\nOne run folder.\n`);
  fs.mkdirSync(path.join(run, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(run, 'PROGRESS.md'), '# Progress\n\n- Wrote it in the one folder.\n');
  fs.writeFileSync(path.join(run, 'last-check.txt'), 'PASS one folder\n');
  fs.writeFileSync(path.join(run, 'evidence', 'EVIDENCE.md'), '# Evidence\n\nProof in the one folder.\n');
  fs.writeFileSync(path.join(run, 'evidence', 'one.png'), 'one');
  try {
    writeJson(cfg, {});
    const t = await (await fetch(`${base}/api/task/${id}?wait`, { headers: { cookie } })).json();
    assert.match(t.progress, /Wrote it in the one folder/);
    assert.match(t.lastCheck, /^PASS one folder/);
    assert.match(t.evidence.notes, /Proof in the one folder/);
    const one = t.evidence.files.find(f => f.name === 'one.png');
    const r = await fetch(`${viewBase}${one.url}`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'one');
    assert.ok(!fs.existsSync(path.join(agentRoot, 'runs', id)), 'nothing is made on an agent side');
  } finally { fs.writeFileSync(cfg, saved); }
});

test('with agentRoot unset, the agent side is the run folder in ~/.atelier, as before', () => {
  const cfg = paths.config;
  const saved = fs.readFileSync(cfg, 'utf8');
  try {
    assert.equal(rootOf(), path.resolve(agentRoot));
    writeJson(cfg, {});
    assert.equal(rootOf(), '');
    assert.equal(agentRunFolder(ID), path.join(home, 'runs', ID));
    assert.equal(paths.lessons, path.join(home, 'lessons'));
  } finally { fs.writeFileSync(cfg, saved); }
  assert.equal(agentRunFolder(ID), agentRun);
  assert.equal(paths.lessons, path.join(agentRoot, 'lessons'));
});
