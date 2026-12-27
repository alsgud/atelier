// Settings > Lead: the lead's model dropdown, saved through /api/action like the page's other per-project dials, on a
// real dashboard on a spare port in a throwaway ATELIER_HOME. Covers: the owner sets and clears it and the overview
// says which is set; a caller who isn't the owner (not signed in, no X-Atelier header, or an agent's account) is
// refused; a model the dropdown doesn't offer is refused; each refusal changes nothing.
//   node --test test/ui-lead-model.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-lead-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson, readJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const dashboard = await import('../lib/dashboard.mjs');
const { versions } = await import('../lib/versions.mjs');

const ALIAS = 'quiet';
let server, base, cookie;

const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
// Below the ephemeral range (49152 up), and apart from the other files' fixed ranges (owner-signatures 20000-29998,
// agent-account-settings 30000-33999): a server that finds its port taken can leave a test file waiting for ever.
const freePair = async () => { for (;;) { const p = 40000 + 2 * crypto.randomInt(4000); if (await portFree(p) && await portFree(p + 1)) return p; } };

async function act(body, headers = { 'x-atelier': '1', cookie }) {
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const choose = (value, headers) => act({ action: 'dial', project: ALIAS, dial: 'leadModel', value, version: versions.dial('leadModel', project.load(ALIAS).leadModel || '') }, headers);
const stored = () => project.load(ALIAS).leadModel;
const shown = async () => (await (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json()).projects.find(p => p.alias === ALIAS).leadModel;

before(async () => {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = await freePair();
    base = `http://127.0.0.1:${port}`;
    server = dashboard.serve({ port, tailscale: false });
    server.keepAliveTimeout = 120_000; // as in test/inbox.test.mjs: no ECONNRESET from a reused socket on a busy PC
    if (await new Promise(r => server.listening ? r(true) : server.once('listening', () => r(true)).once('error', () => r(false)))) break;
    server.emit('close'); // it never listened, so this is what shuts its view port and lets the file exit
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

test('the owner sets the lead’s model and clears it again, and the page is told which is set', async () => {
  assert.equal(await shown(), '');
  for (const model of ['sonnet', 'fable']) {
    const r = await choose(model);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(stored(), model);
    assert.equal(await shown(), model);
  }
  const off = await choose('off');
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(stored(), undefined, 'off removes the field: the default');
  assert.equal(await shown(), '');
});

test('a caller who is not the owner is refused and nothing changes', async () => {
  assert.equal((await choose('sonnet', { 'x-atelier': '1' })).status, 401, 'not signed in');
  assert.equal((await choose('sonnet', { 'x-atelier': '1', cookie: 'atelier_session=made.up' })).status, 401, 'a cookie nobody was given');
  assert.equal((await choose('sonnet', { cookie })).status, 403, 'without the page’s header');
  // A dashboard running as the agents' account is an agent, whatever it was sent.
  const config = readJson(paths.config, {});
  writeJson(paths.config, { ...config, agentAccount: os.userInfo().username });
  try {
    const r = await choose('sonnet');
    assert.notEqual(r.status, 200);
    assert.match(r.body.error, /needs the owner/);
  } finally { writeJson(paths.config, config); }
  assert.equal(stored(), undefined);
});

test('a made-up model is refused and nothing changes', async () => {
  await choose('sonnet');
  for (const bad of ['sonet', 'gpt-5', 'claude-made-up', 'sonnet; rm -rf /', ['fable'], '']) {
    const r = await choose(bad);
    assert.notEqual(r.status, 200, JSON.stringify(bad));
    assert.match(r.body.error, /nothing was changed|missing value/, JSON.stringify(bad));
    assert.equal(stored(), 'sonnet', JSON.stringify(bad));
  }
});
