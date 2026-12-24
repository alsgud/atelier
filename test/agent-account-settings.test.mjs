// Settings' "Agents' account" line (agent-account design, step 9): lib/dashboard.mjs agentAccountState(), the one
// state the overview sends. Covers each state the line can say: not set up, set up but off, on and signed in, on and
// never signed in, and expired (found signed out after the last sign-in, cleared by signing in again).
// Also: the sign-in file is only stat'ed, never read, and with agentAccount unset nothing reads the agent's folders.
// Also the switch-over itself (C-38b-4): it publishes what agents run from, refuses with a reason while a project would
// break, and the scheduler starts nothing as the account before that copy is there.
// And, while it waits (task bdas): the running tasks it names, and cancelling it from Settings.
// Throwaway ATELIER_HOME, agentRoot and user folder; nothing starts an agent.
//   node --test test/agent-account-settings.test.mjs   (drafted in runs/6db5/tools; ATELIER_PKG points at the checkout)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-acct-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
// The switch publishes the owner's programs: a user folder and Path with none of the real ones, and a stand-in claude.
const userDir = path.join(root, 'user'), ownerBin = path.join(userDir, '.local', 'bin');
fs.mkdirSync(ownerBin, { recursive: true });
process.env.ATELIER_CLAUDE = path.join(ownerBin, 'claude.exe');
fs.writeFileSync(process.env.ATELIER_CLAUDE, 'stand-in');
process.env.USERPROFILE = userDir;
delete process.env.SCOOP;
const pathKey = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH');
process.env[pathKey] = [ownerBin, ...process.env[pathKey].split(path.delimiter).filter(d => d && !['uv', 'ffmpeg', 'ffprobe'].some(n => fs.existsSync(path.join(d, `${n}.exe`))))].join(path.delimiter);
const PKG = process.env.ATELIER_PKG || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lib = f => import(pathToFileURL(path.join(PKG, 'lib', f)).href);
const { paths, writeJson, ensureHome } = await lib('home.mjs');
const dash = await lib('dashboard.mjs');

const AGENT = path.join(root, 'agent');
const signin = path.join(AGENT, 'home', 'claude', '.credentials.json');
const credFile = path.join(process.env.ATELIER_HOME, 'agent-account.xml');
const cfg = extra => writeJson(paths.config, { agentRoot: AGENT, ...extra });
const signinState = path.join(process.env.ATELIER_HOME, 'agent-signin.json'); // what the runner writes (inbox.SIGNIN_STATE)

before(() => { ensureHome?.(); fs.mkdirSync(path.dirname(signin), { recursive: true }); });

test('agentAccount unset: none before setup, ready after, and the agent folders are not looked at', () => {
  cfg({});
  assert.equal(dash.agentAccountState().state, 'none');
  fs.writeFileSync(credFile, '<saved password>');
  fs.writeFileSync(signin, '{}');
  writeJson(signinState, { since: new Date(Date.now() + 60e3).toISOString(), task: 't1' });
  const s = dash.agentAccountState();
  assert.deepEqual(Object.keys(s).sort(), ['canSwitch', 'running', 'state']);
  assert.equal(s.state, 'ready');
  fs.rmSync(signin);
  fs.rmSync(signinState);
});

test('a switch-over waiting for running tasks says since when', () => {
  const since = new Date().toISOString();
  cfg({ agentAccountPending: since });
  assert.equal(dash.agentAccountState().switching, since);
  cfg({});
  assert.equal('switching' in dash.agentAccountState(), false);
});

test('agentAccount on: signed-out with no sign-in file, signed-in once there is one', () => {
  cfg({ agentAccount: 'atelier-agent' });
  let s = dash.agentAccountState();
  assert.equal(s.state, 'signed-out');
  assert.equal(s.account, 'atelier-agent');
  fs.writeFileSync(signin, '{}');
  s = dash.agentAccountState();
  assert.equal(s.state, 'signed-in');
  assert.ok(Date.parse(s.signedAt) > 0);
});

test('expired: a run found it signed out after the last sign-in; signing in again clears it', () => {
  cfg({ agentAccount: 'atelier-agent' });
  const old = Date.now() - 60 * 60e3;
  fs.utimesSync(signin, new Date(old), new Date(old));
  const since = new Date(Date.now() - 10 * 60e3).toISOString();
  writeJson(signinState, { since, task: 't1' });
  let s = dash.agentAccountState();
  assert.equal(s.state, 'expired');
  assert.equal(s.since, since);
  // One from before the last sign-in is history, not an expiry.
  fs.utimesSync(signin, new Date(), new Date());
  s = dash.agentAccountState();
  assert.equal(s.state, 'signed-in');
  fs.rmSync(signinState);
});

test('the sign-in file is never opened, only stat\'ed', () => {
  cfg({ agentAccount: 'atelier-agent' });
  const real = fs.readFileSync, opened = [];
  fs.readFileSync = (f, ...r) => { if (String(f).toLowerCase().includes('.credentials')) opened.push(f); return real(f, ...r); };
  try { dash.agentAccountState(); } finally { fs.readFileSync = real; }
  assert.deepEqual(opened, []);
});

// The switch-over (Settings' button): /api/action 'agent-account' on a real dashboard over plain HTTP, signed in with
// the login form. No passkey is enrolled, so the action rides on the session (as on a PC before Face ID is set up).
const owner = await lib('owner.mjs');
const { config } = await lib('home.mjs');
let server, base, cookie;
const ready = async () => {
  if (server) return;
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = 30000 + Math.floor(Math.random() * 4000);
    base = `http://127.0.0.1:${port}`;
    server = dash.serve({ port, tailscale: false });
    server.keepAliveTimeout = 120_000;
    if (await new Promise(r => server.listening ? r(true) : server.once('listening', () => r(true)).once('error', () => r(false)))) break;
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dash.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
};
const act = async body => {
  await ready();
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
after(async () => { await new Promise(r => server ? server.close(r) : r()); server?.closeAllConnections?.(); });

test('canSwitch says whether this server can do the switch-over', () => {
  cfg({});
  assert.equal(dash.agentAccountState().canSwitch, typeof owner.setAgentAccount === 'function');
  cfg({ agentAccount: 'atelier-agent' });
  assert.equal(dash.agentAccountState().canSwitch, typeof owner.setAgentAccount === 'function');
});

test('a switch-over click from a stale page changes nothing', async () => {
  cfg({});
  const r = await act({ action: 'agent-account', on: false, version: 'true' }); // the page thought agents were on
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'changed');
  assert.equal(config().agentAccount, undefined);
});

test('switching over: owner.setAgentAccount does it, or a plain refusal that changes nothing', async () => {
  cfg({});
  const r = await act({ action: 'agent-account', on: true, version: 'false' });
  if (typeof owner.setAgentAccount !== 'function') {
    assert.notEqual(r.status, 200);
    assert.match(r.body.error, /can’t switch who agents run as yet, so nothing was changed/);
    assert.doesNotMatch(r.body.error, /Error:|undefined|\bat \w+ \(/);
    assert.equal(config().agentAccount, undefined);
  } else {
    assert.equal(r.status, 200, JSON.stringify(r.body));
    cfg({}); // that click turned the account on; the next one starts from off again
  }
  const missing = await act({ action: 'agent-account', version: 'false' });
  assert.notEqual(missing.status, 200);
  assert.equal(config().agentAccount, undefined);
});

// Task nhq5: the switch-over set agentAccount but never agentRoot, so agents were sent to ~/.atelier for their notes.
// No extra config write is needed: home.agentRoot() falls back to the default root. Off puts config back exactly.
// The default root is the owner's live install, so the copy made here goes to the throwaway one instead, after
// showing that a throwaway home is refused at the default.
test('switching over without agentRoot: agents keep notes on their own side, and off restores config exactly', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const { agentRoot, agentRunFolder, readJson, DEFAULT_AGENT_ROOT } = await lib('home.mjs');
  const before = { maxParallel: 3, defaults: { base: 'main' } };
  writeJson(paths.config, before); // no agentRoot, as on the owner's PC
  fs.writeFileSync(credFile, '<saved password>');
  const agentcli = await lib('agentcli.mjs');
  assert.throws(() => agentcli.checkRoot(DEFAULT_AGENT_ROOT), /leaves .*atelier-agent alone/); // first: if this breaks, don't try the switch
  assert.throws(() => owner.asOwner(() => owner.setAgentAccount(true)), /copy of itself \(this Atelier runs from a temporary folder/);
  assert.deepEqual(readJson(paths.config, {}), before, 'the refusal changed nothing');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true, { root: AGENT })), 'on', 'nothing runs, so the switch is at once');
  assert.equal(config().agentAccount, 'atelier-agent');
  assert.equal(readJson(paths.config, {}).agentRoot, undefined, 'no extra config write');
  assert.equal(agentRoot(), path.resolve(DEFAULT_AGENT_ROOT));
  assert.equal(agentRunFolder('t1'), path.join(path.resolve(DEFAULT_AGENT_ROOT), 'runs', 't1'));
  assert.equal(paths.lessons, path.join(path.resolve(DEFAULT_AGENT_ROOT), 'lessons'));

  // Run as the agent account itself (the runner's check is), turning it off is refused and changes nothing.
  if (os.userInfo().username.toLowerCase() === 'atelier-agent') {
    assert.throws(() => owner.asOwner(() => owner.setAgentAccount(false)), /needs the owner/);
    assert.equal(readJson(paths.config, {}).agentAccount, 'atelier-agent', 'an agent cannot switch itself off');
    writeJson(paths.config, { ...readJson(paths.config, {}), agentAccount: 'atelier-agent-test-nobody' }); // the same switch, under a name this process isn't
  }
  assert.equal(owner.asOwner(() => owner.setAgentAccount(false)), 'off');
  assert.deepEqual(readJson(paths.config, {}), before, 'config is exactly as before the switch');
  assert.equal(agentRoot(), '');
  assert.equal(agentRunFolder('t1'), path.join(paths.runs, 't1'));
  assert.equal(paths.lessons, path.join(process.env.ATELIER_HOME, 'lessons'));
  cfg({});
});

// The sign-in button (request cgtb): owner.signInAgents runs the sign-in script, here a stand-in, so no window opens.
const onWindows = { skip: process.platform !== 'win32' && 'Windows only' };
// Not the real account's name: the runner runs this suite as the atelier-agent Windows user, and to that user every
// owner action is refused (home.agentProcess), rightly. These tests are about the button, not who may press it.
const expire = () => {
  cfg({ agentAccount: 'atelier-agent-test-nobody' });
  fs.writeFileSync(signin, 'old');
  const old = new Date(Date.now() - 60 * 60e3);
  fs.utimesSync(signin, old, old);
  fs.rmSync(owner.SIGNIN_RUN, { force: true });
  const since = new Date(Date.now() - 10 * 60e3).toISOString();
  writeJson(signinState, { since, task: 't1' });
  return since;
};
const standIn = body => { const f = path.join(root, 'stand-in.ps1'); fs.writeFileSync(f, `${body}\n`); return f; };
const signIn = script => new Promise(done => {
  assert.equal(owner.asOwner(() => owner.signInAgents({ script, done })), 'opening');
});

test('the sign-in button: a new sign-in file clears the expiry and shows the RESULT line', onWindows, async () => {
  expire();
  // The script must find no sign-in file, or the real one would open no window.
  const run = signIn(standIn(`if (Test-Path -LiteralPath '${signin}') { exit 9 }
Set-Content -LiteralPath '${signin}' -Value new
Write-Host "RESULT: the sign-in was saved and the lead's folder is trusted. Nothing runs as the agent account yet."`));
  assert.deepEqual(dash.agentAccountState().signin, { running: true });
  assert.throws(() => owner.asOwner(() => owner.signInAgents({ script: 'unused' })), /already on its way/);
  await run;
  const s = dash.agentAccountState();
  assert.equal(s.state, 'signed-in');
  assert.deepEqual(s.signin, { ok: true, result: "the sign-in was saved and the lead's folder is trusted." });
  assert.equal(fs.existsSync(`${signin}.expired`), false);
});

test('the sign-in button: no new sign-in puts the old file back and stays expired', onWindows, async () => {
  expire();
  await signIn(standIn(`Write-Host 'RESULT: the sign-in was NOT saved. It is safe to approve this again.'; exit 1`));
  const s = dash.agentAccountState();
  assert.equal(s.state, 'expired');
  assert.deepEqual(s.signin, { ok: false, result: 'the sign-in was NOT saved. It is safe to try again.' });
  assert.equal(fs.readFileSync(signin, 'utf8'), 'old');
});

test('the sign-in button: a window left open keeps the old file aside, so it can\'t pass for a new sign-in', onWindows, async () => {
  expire();
  await signIn(standIn(`Write-Host 'RESULT: the window is still open. Finish there; the lead can check the result afterwards with -Report.'; exit 3`));
  const s = dash.agentAccountState();
  assert.equal(s.state, 'expired');
  assert.equal(s.signin.result, 'the window is still open. Finish there.');
  assert.equal(fs.existsSync(signin), false);
});

test('the sign-in button: owner only, and only while expired', async () => {
  const since = expire();
  assert.throws(() => owner.signInAgents({ script: 'unused' }));
  assert.equal(fs.readFileSync(signin, 'utf8'), 'old', 'a refusal moves nothing');
  fs.utimesSync(signin, new Date(), new Date()); // signed in again since the page was drawn
  const r = await act({ action: 'agent-signin', version: since });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'gone');
  assert.throws(() => owner.asOwner(() => owner.signInAgents({ script: 'unused' })), /hasn’t expired/);
  cfg({});
});

// ---------- the switch refuses with a reason (C-38b-4) ----------
// Every owner action is refused to a process running as the agents' account, so these are the owner's to run.
const asOwnerOnly = { skip: (process.platform !== 'win32' && 'Windows only') || (os.userInfo().username.toLowerCase() === 'atelier-agent' && 'owner actions are refused as the agent account') };
const projectFile = (alias, extra) => (fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'projects'), { recursive: true }), writeJson(path.join(process.env.ATELIER_HOME, 'projects', `${alias}.json`), { alias, roster: [{ role: 'backend', owns: [] }], gates: {}, base: 'main', ...extra }));
const dropProjects = () => fs.rmSync(path.join(process.env.ATELIER_HOME, 'projects'), { recursive: true, force: true });
const switchOn = () => owner.asOwner(() => owner.setAgentAccount(true));
const current = async () => (await lib('agentcli.mjs')).current(AGENT);
const freshAgent = () => { fs.rmSync(path.join(AGENT, 'tools'), { recursive: true, force: true }); cfg({}); fs.writeFileSync(credFile, '<saved password>'); };

test('switching on publishes the agents\' copies first, so a tool never copied before does not stop it', asOwnerOnly, async () => {
  freshAgent(); dropProjects();
  fs.writeFileSync(path.join(ownerBin, 'uv.exe'), 'stand-in uv');
  projectFile('voice', { setup: 'uv sync' });
  assert.equal(switchOn(), 'on');
  assert.ok(fs.existsSync(path.join(AGENT, 'tools', 'bin', 'uv.exe')));
  assert.ok(fs.existsSync(path.join(AGENT, 'tools', 'atelier', await current(), 'lib', 'agent-relay.mjs')));
  fs.rmSync(path.join(ownerBin, 'uv.exe'));
});

test('a project that would break refuses the switch with its sentences and changes nothing; closed ones do not count, and off works', asOwnerOnly, () => {
  freshAgent(); dropProjects();
  projectFile('fine', { suite: 'node a.mjs' });
  projectFile('broken', { name: 'Tuesday', suite: 'no-such-program --run' });
  projectFile('gone', { suite: 'no-such-program', closed: true });
  writeJson(paths.config, { agentRoot: AGENT, agentAccountPending: new Date().toISOString() });
  assert.throws(switchOn, e => /waiting has been cancelled\.$/.test(e.message) && /^Nothing was changed\. Tuesday can't work under the agents' own account yet\. Its full test suite runs no-such-program/.test(e.message) && !/fine|gone/.test(e.message));
  assert.deepEqual(config().agentAccount, undefined);
  assert.equal(config().agentAccountPending, undefined, 'a switch that was waiting is given up');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(false)), 'off');
  projectFile('broken', { suite: 'node a.mjs' });
  assert.equal(switchOn(), 'on');
  // Off needs no check, whatever a project has become.
  projectFile('broken', { suite: 'no-such-program' });
  assert.equal(owner.asOwner(() => owner.setAgentAccount(false)), 'off');
  dropProjects();
});

test('only a switch that goes through starts the read-only copy of the owner\'s artwork', asOwnerOnly, async () => {
  freshAgent(); dropProjects();
  fs.mkdirSync(path.join(userDir, 'Documents', 'tuesday-assets'), { recursive: true });
  fs.writeFileSync(path.join(userDir, 'Documents', 'tuesday-assets', 'made-up.png'), 'made up');
  const { sharedDir, sharesDir, copying, stateFile } = await lib('agent-shares.mjs');
  projectFile('broken', { suite: 'no-such-program' });
  assert.throws(switchOn, /Nothing was changed/);
  assert.ok(!fs.existsSync(sharesDir(AGENT)), 'a refused switch copies nothing');
  projectFile('broken', { suite: 'node a.mjs' });
  assert.equal(switchOn(), 'on');
  const until = Date.now() + 60_000;
  while (!fs.existsSync(stateFile(AGENT)) || copying(AGENT)) {
    assert.ok(Date.now() < until, 'no copy after a minute');
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(fs.readFileSync(path.join(sharedDir(AGENT, 'artwork'), 'tuesday-assets', 'made-up.png'), 'utf8'), 'made up');
  owner.asOwner(() => owner.setAgentAccount(false));
  fs.rmSync(path.join(userDir, 'Documents'), { recursive: true });
  dropProjects();
});

// The scheduler and the switch: a copy from before the relay refuses every start, so nothing starts before the publish.
const { tick } = await lib('tick.mjs');
const cards = await lib('card.mjs');
const queued = id => {
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  cards.save({ meta: { id, title: id, status: 'queued', iteration: 0, iterations: 3, hours: 1 }, body: '' });
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
};

test('a pass that finishes a waiting switch-over publishes the agents\' copy before it starts a task', async () => {
  freshAgent(); dropProjects();
  writeJson(paths.config, { agentRoot: AGENT, pace: { enabled: false }, agentAccountPending: new Date().toISOString() });
  queued('q1');
  const { current: at } = await lib('agentcli.mjs');
  const seen = [];
  tick({ quiet: true, start: () => { seen.push({ account: config().agentAccount, copy: at(AGENT) }); return process.pid; } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].account, 'atelier-agent');
  assert.ok(seen[0].copy, 'the copy was there when the task started');
});

test('a switch that goes through after a pass published starts nothing until the next pass', async () => {
  freshAgent(); dropProjects();
  writeJson(paths.config, { agentRoot: AGENT, pace: { enabled: false } });
  queued('q2');
  const started = [];
  const start = id => { started.push(id); return process.pid; };
  // A runner finishing a waiting switch-over while this pass was busy: it saw the account off when it published.
  const r = tick({ quiet: true, start, beforeStart: () => writeJson(paths.config, { agentRoot: AGENT, pace: { enabled: false }, agentAccount: 'atelier-agent' }) });
  assert.deepEqual(started, []);
  assert.match(r.changes.join('\n'), /tasks start at the next pass/);
  assert.equal(cards.load('q2').meta.status, 'queued');
  tick({ quiet: true, start });
  assert.deepEqual(started, ['q2']);
  assert.ok(await current(), 'published before it started');
  cfg({});
});

// ---------- while the switch waits (task bdas) ----------
const running = list => {
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  list.forEach(([title, project], i) => cards.save({ meta: { id: `r${i}`, title, project, status: 'running', iteration: 1, iterations: 3, hours: 1 }, body: '' }));
};
const pending = () => { const since = new Date().toISOString(); cfg({ agentAccountPending: since }); return since; };

test('the running tasks a switch waits for are named with their project, the first three', () => {
  running([]);
  cfg({});
  fs.writeFileSync(credFile, '<saved password>');
  assert.equal('tasks' in dash.agentAccountState({ warnings: false }), false, 'nothing running, nothing named');
  running([['Draw <b>it</b>', 'shop'], ['Two', 'voice'], ['Three', 'shop'], ['Four', 'shop'], ['Five', 'shop']]);
  for (const set of [() => cfg({}), pending]) {
    set();
    const s = dash.agentAccountState({ warnings: false });
    assert.equal(s.running, 5);
    assert.equal(s.tasks.length, 3);
    for (const t of s.tasks) assert.deepEqual(Object.keys(t), ['title', 'project']);
    assert.ok(s.tasks.every(t => ['Draw <b>it</b>', 'Two', 'Three', 'Four', 'Five'].includes(t.title)));
  }
  cfg({ agentAccount: 'atelier-agent-test-nobody' });
  assert.equal('tasks' in dash.agentAccountState(), false, 'once switched there is nothing to wait for');
  running([]);
  cfg({});
});

test('cancelling needs a session and the version of a waiting switch; anything else leaves it waiting', async () => {
  const since = pending();
  await ready();
  const body = JSON.stringify({ action: 'agent-account', on: false, version: 'false' });
  const post = headers => fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  assert.equal((await post({ 'x-atelier': '1' })).status, 401, 'no session');
  assert.notEqual((await post({ cookie })).status, 200, 'no X-Atelier header');
  // 'true' is what the off button sends once agents are on their own account: stale while a switch only waits.
  const stale = await act({ action: 'agent-account', on: false, version: 'true' });
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.equal(config().agentAccountPending, since);
  cfg({});
});

test('cancelling a waiting switch clears it, so new tasks stop being held', asOwnerOnly, async () => {
  pending();
  const inbox = await lib('inbox.mjs');
  assert.match(inbox.agentHold(), /switching agents/);
  const r = await act({ action: 'agent-account', on: false, version: 'false' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result, 'off');
  assert.equal(config().agentAccountPending, undefined);
  assert.equal(config().agentAccount, undefined);
  assert.equal(inbox.agentHold(), '');
  cfg({});
});

// The section's own code from dashboard/app.js, with the page around it stood in.
const SRC = fs.readFileSync(path.join(PKG, 'dashboard', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const piece = (head, close) => {
  const start = SRC.indexOf(head), end = SRC.indexOf(close, start);
  assert.ok(start >= 0 && end > start, `${head.trim()} is in app.js`);
  return SRC.slice(start, end + close.length);
};
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function page() {
  const sent = [], toasts = [], handlers = {};
  const listen = (type, fn) => { handlers[type] = fn; };
  const ctx = {
    esc, I: () => '', cap1: s => s, longAgo: () => 'now', addEventListener: listen,
    document: { addEventListener: listen, querySelector: () => null },
    post: async body => { sent.push(JSON.parse(JSON.stringify(body))); return 'off'; },
    toast: t => toasts.push(t), refresh: async () => {}, faceRisky: () => false, faceOn: () => true,
    q: () => new URLSearchParams(), here: () => true, A: () => '',
  };
  vm.createContext(ctx);
  vm.runInContext(`${piece('async function act(body', '\n}\n')}
${piece('  let acctWarn = []', '\n  // ── Every project ──')}
${piece("  document.addEventListener('click', async e => {\n    const nav = e.target.closest('.sets .s-nav", '\n  });\n')}
this.line = acctLine;`, ctx);
  const button = { dataset: { sa: 'acct-cancel' }, innerHTML: '', isConnected: true, setAttribute() {}, removeAttribute() {} };
  const click = () => handlers.click({ target: { closest: s => (s === '.sets [data-sa]' ? button : null) } });
  return { sent, toasts, click, html: a => ctx.line({ state: 'ready', canSwitch: true, running: 0, ...a }) };
}
const RUNNING = { running: 5, tasks: [{ title: 'Draw <img src=x> "it"', project: 'shop' }, { title: 'Long '.repeat(40), project: 'voice<lab' }, { title: 'Third', project: '' }] };

test('ready with tasks running: the wait and the tasks are said by the Switch button, escaped', () => {
  const html = page().html(RUNNING);
  assert.match(html, /new tasks in every project wait until these finish, which can take an hour or more\./);
  assert.match(html, /Draw &lt;img src=x&gt; &quot;it&quot; · shop<br>/);
  assert.match(html, /· voice&lt;lab<br>Third<br>and 2 more<\/p>/);
  assert.doesNotMatch(html, /<img/);
  assert.ok(!html.includes('Long '.repeat(30)), 'a long title is cut short');
  assert.ok(html.indexOf('acct-tasks') < html.indexOf('data-sa="acct-on"'));
  assert.doesNotMatch(page().html(), /acct-tasks|an hour or more/);
});

test('waiting: says nothing new starts, names the tasks, and offers to cancel rather than switch', () => {
  const html = page().html({ ...RUNNING, switching: 'x' });
  assert.match(html, /No new task starts in any project until these finish\./);
  assert.match(html, /and 2 more/);
  assert.match(html, /<button class="btn btn-secondary" type="button" data-sa="acct-cancel">Cancel the switch<\/button>/);
  assert.doesNotMatch(html, /acct-on|<img/);
  assert.doesNotMatch(page().html({ switching: 'x', canSwitch: false }), /acct-cancel/);
});

test('Cancel the switch sends the version a waiting switch has, with no confirm, and says what follows', async () => {
  const p = page();
  await p.click();
  assert.deepEqual(p.sent, [{ action: 'agent-account', on: false, version: 'false' }]);
  assert.deepEqual(p.toasts, ['Agents still run as you, and waiting tasks can start']);
});
