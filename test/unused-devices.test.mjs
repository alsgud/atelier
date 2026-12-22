// Leftover saved devices (C-41): entries written before unused sign-ins dropped off follow the same rule, so they clear
// without the owner doing anything, and the device making the request is never dropped. Runs a real dashboard on a
// spare port in a throwaway ATELIER_HOME, with a sessions.json as the old code wrote it (no mark, only created/seen).
//   node --test test/unused-devices.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-unused-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { readJson, writeJson } = await import('../lib/home.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const FILE = path.join(process.env.ATELIER_HOME, 'sessions.json');
const DAY = 24 * 3600_000;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };

let server, base;
before(async () => {
  fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
  const port = await freePair();
  server = await dashboard.serve({ port, host: '127.0.0.1', tailscale: false });
  base = `http://127.0.0.1:${port}`;
});
after(() => {
  server?.closeAllConnections?.(); server?.close();
  fs.rmSync(root, { recursive: true, force: true });
});
beforeEach(() => fs.rmSync(FILE, { force: true }));

// An entry signed in `age` days ago and last seen `seenAge` days ago.
function entry(age, seenAge) {
  const id = crypto.randomBytes(8).toString('hex'), secret = crypto.randomBytes(32).toString('base64url'), now = Date.now();
  writeJson(FILE, { ...readJson(FILE, {}), [id]: { hash: crypto.createHash('sha256').update(secret).digest('base64url'), label: 'Windows, Edge', created: now - age * DAY, seen: now - seenAge * DAY } });
  return { id, cookie: `atelier_session=${id}.${secret}` };
}
const devices = cookie => fetch(`${base}/api/sessions`, { headers: { cookie } });

test('today’s leftovers clear on the next request, and devices in use stay', async () => {
  const run = entry(10, 10), recent = entry(1.5, 1.5), phone = entry(20, 2), pc = entry(5, 0);
  const res = await devices(pc.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).sessions.map(d => d.id).sort(), [recent.id, phone.id, pc.id].sort());
  assert.deepEqual(Object.keys(readJson(FILE, {})).sort(), [recent.id, phone.id, pc.id].sort());
  assert.equal((await devices(run.cookie)).status, 401);
});

test('the device making the request is never dropped, even when it looks like a leftover', async () => {
  const mine = entry(10, 10), leftover = entry(10, 10);
  const res = await devices(mine.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).sessions.map(d => [d.id, d.current]), [[mine.id, true]]);
  assert.match(res.headers.get('set-cookie') || '', /Max-Age=2592000/, 'it is in use again: 30 days');
  assert.equal(readJson(FILE, {})[mine.id].kept, true);
  assert.equal((await devices(leftover.cookie)).status, 401);
});

test('more than 30 days unused is still signed out', async () => {
  assert.equal((await devices(entry(40, 31).cookie)).status, 401);
});
