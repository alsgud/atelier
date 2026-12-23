// The dashboard's buttons can't bring a cancelled task back by accident (C-40): `answer` and `stop` refuse a
// cancelled task and change nothing, and an answered task that still waits on another one (--after) keeps waiting and
// says so. A stop used to turn a cancel into "stopped by owner", which resume restarts. Runs a real dashboard over
// HTTP in a throwaway ATELIER_HOME.
//   node --test test/cancel-dashboard.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-cancel-dash-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson, ensureHome } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const inbox = await import('../lib/inbox.mjs');
const events = await import('../lib/events.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const WHY = 'cancelled by the lead (replanned)';
let server, base, cookie;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };
const post = async body => {
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status, iterations: 3, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
const meta = id => cards.load(id).meta;
const typesOf = id => events.read({ sinceMin: 5 }).filter(e => e.id === id).map(e => e.type);

before(async () => {
  ensureHome();
  // An answer starts a real `tick` in its own process: no slots, so it never starts an agent.
  writeJson(paths.config, { pace: { enabled: false }, maxParallel: 0 });
  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});

after(async () => {
  server?.closeAllConnections?.();
  await new Promise(r => server ? server.close(r) : r());
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

test('answering a cancelled task is refused, and nothing is recorded', async () => {
  card('ca1', 'failed', { reason: WHY });
  const r = await post({ action: 'answer', id: 'ca1', text: 'The chime.' });
  assert.notEqual(r.status, 200);
  assert.equal(r.body.error, 'That task was cancelled, so it takes no answer. Nothing was sent.');
  assert.deepEqual([meta('ca1').status, meta('ca1').reason], ['failed', WHY]);
  assert.deepEqual(inbox.answers('ca1'), []);
  assert.ok(!typesOf('ca1').includes('answered'));
});

test('stopping a cancelled task is refused, and it stays cancelled', async () => {
  card('cs1', 'failed', { reason: WHY });
  const r = await post({ action: 'task-stop', id: 'cs1' });
  assert.notEqual(r.status, 200);
  assert.equal(r.body.error, 'That task is already cancelled, so there is nothing to stop.');
  assert.deepEqual([meta('cs1').status, meta('cs1').reason], ['failed', WHY]);
  assert.ok(!typesOf('cs1').includes('paused'));
});

test('an answered task still waiting on another goes back to waiting and says so', async () => {
  card('dep', 'running');
  card('wt1', 'needs-you', { reason: 'Which bell?', waits_on: 'dep' });
  const r = await post({ action: 'answer', id: 'wt1', text: 'The chime.' });
  assert.equal(r.status, 200);
  assert.deepEqual([meta('wt1').status, meta('wt1').reason], ['paused', 'waiting for dep to be done']);
  assert.equal(inbox.answers('wt1').length, 1);
});

test('an answered task with nothing to wait for is queued, with more iterations if it ran out', async () => {
  card('ok1', 'needs-you', { reason: 'Used all 3 iterations' });
  assert.equal((await post({ action: 'answer', id: 'ok1', text: 'Carry on.' })).status, 200);
  assert.deepEqual([meta('ok1').status, meta('ok1').reason || '', Number(meta('ok1').iterations), Number(meta('ok1').hours)], ['queued', '', 8, 2]);
});
