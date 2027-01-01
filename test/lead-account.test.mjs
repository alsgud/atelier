// A project's lead under the agents' own Windows account (A-127, 2 January 2027: one never spoke, because Claude was
// asking "Trust this repository?" in a console nobody could see). Covers:
//   - the owner's trust in a project is recorded in the account's Claude settings for that lead's checkout alone, and
//     nothing else in that file is lost: not its other settings, not a change a running session makes meanwhile;
//   - a project the owner hasn't trusted isn't started, they are told once, and it starts once they have;
//   - a restart follows the account being switched on since; a start that fails is told once and not tried in a loop;
//   - a lead whose session never opens is told once and ended, its slot is free, and switching the account starts it;
//   - Git Bash, where Claude runs a lead's hooks, finds the agents' `atelier`.
// The agents' account is never used: its part is a plain spawn (ATELIER_AGENT_CLONES), or an account name with no
// password file, which the bridge refuses before it signs in. Everything is in a throwaway folder.
//   node --test test/lead-account.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadaccount-'));
const home = path.join(tmp, 'home'), agentRoot = path.join(tmp, 'agent'), me = path.join(tmp, 'me');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
for (const d of [path.join(home, 'board'), me, path.join(agentRoot, 'home', 'temp'), path.join(agentRoot, 'home', 'claude')]) fs.mkdirSync(d, { recursive: true });
const setConfig = extra => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot, ...extra }));
setConfig({});
const project = await import('../lib/project.mjs');
const agentcli = await import('../lib/agentcli.mjs');
const leadOpen = await import('../lib/lead-open.mjs');
const asks = await import('../lib/asks.mjs');
const { endUnopenedLeads, superviseLeads } = await import('../lib/tick.mjs');

const win = process.platform === 'win32';
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const fwd = p => p.replace(/\\/g, '/');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(what, ok) {
  for (let i = 0; i < 1200; i++) { if (ok()) return; await sleep(50); }
  assert.fail(`timed out waiting for ${what}`);
}

const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
  assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
}
fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ demo: repo }));
project.init('demo');
const dir = project.dir('demo');
fs.mkdirSync(dir, { recursive: true });
const at = f => path.join(dir, f);
const read = f => { try { return fs.readFileSync(at(f), 'utf8').trim(); } catch { return ''; } };
const inbox = () => asks.all('demo');

const children = [];
beforeEach(() => {
  setConfig({});
  for (const f of fs.readdirSync(dir)) fs.rmSync(at(f), { recursive: true, force: true });
});
after(async () => {
  const gone = children.filter(c => c.exitCode === null && !c.signalCode).map(c => new Promise(r => { c.once('exit', r); c.kill(); }));
  await Promise.all(gone);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

// ---------- the account's Claude settings ----------
const settings = path.join(tmp, 'settings', '.claude.json');
fs.mkdirSync(path.dirname(settings));
const LEAD = 'C:/agents/clones/demo/lead';
function record(io = fs, folder = LEAD) {
  let said = '';
  agentcli.recordTrust(io, settings, folder, s => { said += s; });
  const failed = process.exitCode === 1;
  process.exitCode = undefined; // it runs in a node of its own, and says so there
  return { said, failed };
}
const put = v => fs.writeFileSync(settings, typeof v === 'string' ? v : JSON.stringify(v));
const got = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
const beside = () => fs.readdirSync(path.dirname(settings));

test('trust is added for that one folder, and everything else in the file is kept', () => {
  const was = { numStartups: 7, oauthAccount: { made: 'up' }, projects: { 'C:/other': { allowedTools: ['x'] }, [LEAD]: { lastCost: 3 } } };
  put(was);
  assert.deepEqual(record(), { said: 'recorded', failed: false });
  assert.deepEqual(got(), { ...was, projects: { 'C:/other': { allowedTools: ['x'] }, [LEAD]: { lastCost: 3, hasTrustDialogAccepted: true } } });
  const before = fs.statSync(settings).mtimeMs;
  assert.equal(record().said, 'already');
  assert.equal(fs.statSync(settings).mtimeMs, before, 'not written again');
  assert.deepEqual(beside(), ['.claude.json'], 'no lock or temp file left');
});

test('a change a running session makes meanwhile is not lost', () => {
  put({ n: 1 });
  let once = true;
  const io = { ...fs, writeFileSync: (f, ...rest) => { fs.writeFileSync(f, ...rest); if (once) { once = false; put({ n: 2, theirs: true }); } } };
  assert.equal(record(io).said, 'recorded');
  assert.deepEqual(got(), { n: 2, theirs: true, projects: { [LEAD]: { hasTrustDialogAccepted: true } } });
});

test('Claude\'s own lock on the file is waited for; one left by a dead session is not', async () => {
  put({});
  fs.mkdirSync(`${settings}.lock`);
  const holder = spawn(process.execPath, ['-e', `setTimeout(() => { const fs = require('fs'); fs.writeFileSync(${JSON.stringify(settings)}, '{"theirs":1}'); fs.rmdirSync(${JSON.stringify(`${settings}.lock`)}); }, 300)`], { windowsHide: true });
  children.push(holder);
  assert.equal(record().said, 'recorded');
  assert.equal(got().theirs, 1);
  fs.mkdirSync(`${settings}.lock`);
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(`${settings}.lock`, old, old);
  assert.equal(record(fs, 'C:/agents/clones/two/lead').said, 'recorded');
  assert.deepEqual(beside(), ['.claude.json']);
});

test('a link or a file that isn\'t settings is left alone', () => {
  const owners = path.join(tmp, 'owners.json');
  fs.writeFileSync(owners, '{"mine":1}');
  fs.rmSync(settings);
  fs.linkSync(owners, settings);
  const r = record();
  assert.ok(r.failed); assert.match(r.said, /is a link/);
  assert.equal(fs.readFileSync(owners, 'utf8'), '{"mine":1}');
  fs.rmSync(settings);
  for (const bad of ['{"half":', '[]', '{"projects":[]}']) {
    put(bad);
    assert.ok(record().failed);
    assert.equal(fs.readFileSync(settings, 'utf8'), bad);
  }
});

// ---------- `atelier lead` ----------
// The lead's stand-in claude: says it started, and stays until it is ended.
const seen = path.join(tmp, 'seen.txt'), stub = path.join(tmp, 'claude.mjs');
fs.writeFileSync(stub, `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(seen)}, process.cwd() + '\\n');\nsetTimeout(() => {}, 600000);\n`);
const starts = () => (fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8').trim().split('\n') : []);
const ownerTrusts = yes => fs.writeFileSync(path.join(me, '.claude.json'), JSON.stringify({ projects: { [fwd(repo)]: { hasTrustDialogAccepted: yes } } }));
const claudeJson = path.join(agentRoot, 'home', 'claude', '.claude.json');
const CHECKOUT = path.join(agentRoot, 'clones', 'demo', 'lead');
function startLead(extra = {}) {
  const env = { ...process.env, USERPROFILE: me, ATELIER_LEAD_CLAUDE: stub, ATELIER_LEAD_TRUST: '1', ATELIER_LEAD_KEEP_MS: '100', ...extra };
  const c = spawn(process.execPath, [CLI, 'lead', 'demo'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c);
  c.said = '';
  for (const s of [c.stdout, c.stderr]) s.on('data', d => { c.said += d; });
  c.done = new Promise(r => c.once('close', r));
  return c;
}
const clones = { ATELIER_AGENT_CLONES: '1' };
async function stopLead(c) {
  fs.writeFileSync(at('lead.stop'), '1');
  process.kill(Number(read('lead.pid')));
  await c.done;
}

test('a project the owner hasn\'t trusted is refused and told once; trusted later, its lead starts with its checkout trusted', { skip: !win && 'Windows only' }, async () => {
  fs.rmSync(seen, { force: true });
  fs.writeFileSync(claudeJson, JSON.stringify({ theirs: 1 }));
  for (const set of [() => ownerTrusts(false), () => fs.rmSync(path.join(me, '.claude.json'))]) { // not trusted; can't tell
    set();
    const c = startLead(clones);
    assert.equal(await c.done, 1, c.said);
    assert.match(c.said, /haven't told Claude you trust/);
  }
  assert.deepEqual(starts(), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(claudeJson, 'utf8')), { theirs: 1 });
  assert.deepEqual(inbox().map(a => a.title), [leadOpen.NOT_TRUSTED], 'told once');
  assert.match(inbox()[0].body, /Next step: .*type claude.*Start the lead/s);
  assert.ok(inbox()[0].body.includes(repo));
  const started = [];
  superviseLeads([], { start: a => started.push(a), list: () => [] });
  assert.deepEqual(started, [], 'no restart loop');

  ownerTrusts(true);
  // An earlier session's transcript in the same folder isn't this session's.
  const old = path.join(agentRoot, 'home', 'claude', 'projects', CHECKOUT.replace(/[^A-Za-z0-9]/g, '-'), 'earlier.jsonl');
  fs.mkdirSync(path.dirname(old), { recursive: true });
  fs.writeFileSync(old, '{}\n');
  const ago = new Date(Date.now() - 60_000);
  fs.utimesSync(old, ago, ago);
  const c = startLead(clones);
  await until('the lead', () => starts().length === 1 || c.exitCode !== null);
  assert.equal(c.exitCode, null, c.said);
  assert.equal(starts()[0].toLowerCase(), CHECKOUT.toLowerCase());
  assert.deepEqual(JSON.parse(fs.readFileSync(claudeJson, 'utf8')), { theirs: 1, projects: { [fwd(CHECKOUT)]: { hasTrustDialogAccepted: true } } }, 'that checkout, and nothing wider');
  await sleep(500); // a few of the wrapper's passes
  assert.equal(read('lead-transcript.txt'), '');
  assert.equal(leadOpen.opened('demo'), false);
  fs.writeFileSync(path.join(path.dirname(old), 'now.jsonl'), '{}\n');
  assert.equal(leadOpen.opened('demo'), true);
  await until('the wrapper to record it', () => read('lead-transcript.txt').endsWith('now.jsonl'));
  await stopLead(c);
});

test('a restart uses the account if it was switched on since, and a start that fails is told once, not looped', { skip: !win && 'Windows only' }, async () => {
  fs.rmSync(seen, { force: true });
  ownerTrusts(true);
  const c = startLead();
  await until('the lead', () => starts().length === 1 && read('lead.pid'));
  assert.equal(starts()[0].toLowerCase(), repo.toLowerCase(), 'as the owner, in their checkout');
  setConfig({ agentAccount: 'atelier-nobody' }); // no password file: the bridge refuses it without signing in
  fs.writeFileSync(at('lead.restart'), '1');
  process.kill(Number(read('lead.pid')));
  assert.equal(await c.done, 1, c.said);
  assert.equal(starts().length, 1, 'never started as the owner again');
  assert.deepEqual(inbox().map(a => a.title), [leadOpen.NOT_OPENED]);
  assert.match(inbox()[0].body, /password file is missing/);
  const started = [], pass = () => superviseLeads([], { start: a => started.push(a), list: () => [] });
  pass();
  assert.deepEqual(started, []);
  setConfig({}); // the owner switches it off again: worth another try
  pass();
  assert.deepEqual(started, ['demo']);
});

// ---------- a session that never opens ----------
const MIN = 60_000;
function stuck({ agent = true, min = 6, transcript } = {}) {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
  children.push(p);
  const root = path.join(tmp, 'stuck'), cwd = path.join(root, 'clones', 'demo', 'lead'), now = Date.now();
  const folder = path.join(root, 'home', 'claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  if (transcript !== undefined) {
    const f = path.join(folder, 's.jsonl'), t = new Date(now - transcript * MIN);
    fs.writeFileSync(f, '{}\n'); fs.utimesSync(f, t, t);
  }
  fs.writeFileSync(at('lead.wanted'), ''); fs.writeFileSync(at('lead.pid'), String(p.pid)); fs.writeFileSync(at('lead.loop'), String(p.pid));
  leadOpen.began('demo', { agent, cwd, root });
  fs.writeFileSync(at('lead-session.json'), JSON.stringify({ ...leadOpen.session('demo'), at: now - min * MIN }));
  return p;
}
const ended = p => until('the stuck lead to end', () => !alive(p.pid));

test('a lead whose session never opens is told once and ended, and not started again until the account is switched', async () => {
  setConfig({ agentAccount: 'atelier-nobody' });
  const p = stuck({ transcript: 30 }); // only an earlier session's transcript
  fs.writeFileSync(at('lead.restart'), '1');
  const changes = [], started = [], pass = () => { endUnopenedLeads(changes); superviseLeads(changes, { start: a => started.push(a), list: () => [] }); };
  pass();
  await ended(p);
  pass(); pass();
  assert.deepEqual(changes, ['demo: lead never opened, ended']);
  assert.ok(!fs.existsSync(at('lead.restart')), 'its loop must not start another');
  assert.deepEqual(inbox().map(a => [a.kind, a.title]), [['update', leadOpen.NOT_OPENED]]);
  assert.match(inbox()[0].body, /Your messages to it are kept.*Next step: .*Start the lead/s);
  assert.deepEqual(started, []);
  setConfig({});
  pass();
  assert.deepEqual(started, ['demo'], 'switched off: it starts as the owner');
});

test('a lead that opened, or is still within its five minutes, is left alone; so is a program with its old number', async () => {
  for (const o of [{ transcript: 5 }, { min: 4 }]) {
    const p = stuck(o), changes = [];
    endUnopenedLeads(changes);
    await sleep(200);
    assert.ok(alive(p.pid)); assert.deepEqual([changes, inbox()], [[], []]);
  }
  const p = stuck();
  fs.writeFileSync(at('lead.loop'), '999999');
  endUnopenedLeads([], { list: () => [{ pid: p.pid, ppid: 1, name: 'other.exe', cmd: 'other', created: Date.now() + MIN }] });
  await sleep(200);
  assert.ok(alive(p.pid)); assert.deepEqual(inbox(), []);
});

test('the owner\'s own lead that hasn\'t opened is told once and left running', async () => {
  const p = stuck({ agent: false });
  endUnopenedLeads(); endUnopenedLeads();
  await sleep(200);
  assert.ok(alive(p.pid));
  assert.deepEqual(inbox().map(a => a.title), [leadOpen.NOT_OPENED]);
  assert.match(inbox()[0].body, /Restart the lead/);
  fs.writeFileSync(at('lead-transcript.txt'), 'x');
  assert.equal(leadOpen.opened('demo'), true);
});

// ---------- the agents' `atelier` in Git Bash ----------
const bash = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
test('Git Bash, where Claude runs hooks, finds the agents\' atelier', { skip: !fs.existsSync(bash) && 'Git Bash is not installed' }, () => {
  const src = path.join(tmp, "it's a repo"), root = path.join(tmp, "agent's root");
  fs.mkdirSync(path.join(src, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(src, 'bin', 'atelier.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)));\n');
  for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=x', '-c', 'user.email=x@example.invalid', 'commit', '-q', '-m', 'x']]) assert.equal(spawnSync('git', a, { cwd: src, windowsHide: true }).status, 0);
  assert.equal(agentcli.publish({ repo: src, root, source: '' }).shim, true);
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.Path = [path.join(root, 'tools', 'bin'), path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')].join(path.delimiter);
  const r = spawnSync(bash, ['-c', `atelier guard "two words" $'two\\nlines' '%PATH% & "q"'`], { env, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['guard', 'two words', 'two\nlines', '%PATH% & "q"']);
  assert.equal(agentcli.publish({ repo: src, root, source: '' }).shim, false, 'unchanged: nothing written');
});
