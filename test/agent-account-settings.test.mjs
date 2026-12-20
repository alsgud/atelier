// Settings' "Agents' account" line (agent-account design, step 9): lib/dashboard.mjs agentAccountState(), the one
// state the overview sends. Covers each state the line can say: not set up, set up but off, on and signed in, on and
// never signed in, and expired (found signed out after the last sign-in, cleared by signing in again).
// Also: the sign-in file is only stat'ed, never read, and with agentAccount unset nothing reads the agent's folders.
// Throwaway ATELIER_HOME and agentRoot; nothing starts an agent.
//   node --test test/agent-account-settings.test.mjs   (drafted in runs/6db5/tools; ATELIER_PKG points at the checkout)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-acct-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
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
test('switching over without agentRoot: agents keep notes on their own side, and off restores config exactly', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const { agentRoot, agentRunFolder, readJson, DEFAULT_AGENT_ROOT } = await lib('home.mjs');
  const before = { maxParallel: 3, defaults: { base: 'main' } };
  writeJson(paths.config, before); // no agentRoot, as on the owner's PC
  fs.writeFileSync(credFile, '<saved password>');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'on', 'nothing runs, so the switch is at once');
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
