// Settings' "Agents' account" line (agent-account design, step 9): lib/dashboard.mjs agentAccountState(), the one
// state the overview sends. Covers each state the line can say: not set up, set up but off, on and signed in, on and
// never signed in, and expired (a "not signed in" failure after the last sign-in, cleared by signing in again).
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
const failedEv = (msg, ts) => ({ type: 'failed', msg, ts: new Date(ts).toISOString() });

before(() => { ensureHome?.(); fs.mkdirSync(path.dirname(signin), { recursive: true }); });

test('agentAccount unset: none before setup, ready after, and the agent folders are not looked at', () => {
  cfg({});
  assert.equal(dash.agentAccountState().state, 'none');
  fs.writeFileSync(credFile, '<saved password>');
  fs.writeFileSync(signin, '{}');
  const s = dash.agentAccountState([failedEv('Claude Code CLI is not signed in. Run: claude auth login', Date.now())]);
  assert.deepEqual(Object.keys(s).sort(), ['canSwitch', 'running', 'state']);
  assert.equal(s.state, 'ready');
  fs.rmSync(signin);
});

test('agentAccount on: signed-out with no sign-in file, signed-in once there is one', () => {
  cfg({ agentAccount: 'atelier-agent' });
  let s = dash.agentAccountState([]);
  assert.equal(s.state, 'signed-out');
  assert.equal(s.account, 'atelier-agent');
  fs.writeFileSync(signin, '{}');
  s = dash.agentAccountState([]);
  assert.equal(s.state, 'signed-in');
  assert.ok(Date.parse(s.signedAt) > 0);
});

test('expired: a "not signed in" failure after the last sign-in; signing in again clears it', () => {
  cfg({ agentAccount: 'atelier-agent' });
  const old = Date.now() - 60 * 60e3;
  fs.utimesSync(signin, new Date(old), new Date(old));
  const ts = Date.now() - 10 * 60e3;
  const recent = [failedEv('some other failure', ts), failedEv('Claude Code CLI is not signed in. Run: claude auth login', ts)];
  let s = dash.agentAccountState(recent);
  assert.equal(s.state, 'expired');
  assert.equal(s.since, new Date(ts).toISOString());
  // A failure from before the last sign-in is history, not an expiry.
  fs.utimesSync(signin, new Date(), new Date());
  s = dash.agentAccountState(recent);
  assert.equal(s.state, 'signed-in');
  // Other failures never read as a sign-in problem.
  fs.utimesSync(signin, new Date(old), new Date(old));
  assert.equal(dash.agentAccountState([failedEv('check failed', ts)]).state, 'signed-in');
});

test('the sign-in file is never opened, only stat\'ed', () => {
  cfg({ agentAccount: 'atelier-agent' });
  const real = fs.readFileSync, opened = [];
  fs.readFileSync = (f, ...r) => { if (String(f).toLowerCase().includes('.credentials')) opened.push(f); return real(f, ...r); };
  try { dash.agentAccountState([]); } finally { fs.readFileSync = real; }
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
  }
  const missing = await act({ action: 'agent-account', version: 'false' });
  assert.notEqual(missing.status, 200);
  assert.equal(config().agentAccount, undefined);
});
