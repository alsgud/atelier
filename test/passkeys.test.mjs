// Face ID sign-in, server side (lib/passkeys.mjs and its routes in lib/dashboard.mjs; contract:
// atelier/briefs/passkey-signin-contract.md). Runs a real dashboard on a spare port in a throwaway ATELIER_HOME, told
// that `tailscale serve` gives it https://pc.tailnet.ts.net:4443, and talks to it as that proxy would (loopback,
// X-Forwarded-Proto/Host). A fake phone makes real P-256 keys with node:crypto and answers create() and get() byte for
// byte, so every check runs on genuine signatures. Covers: enrol then sign in gives a device session; replayed,
// expired and foreign challenges are refused; a wrong origin is refused; enrolling needs a session at most 10 minutes
// old; remove; no passkey on the plain http address; the X-Atelier header; and nothing about passkeys is logged.
//   node --test test/passkeys.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-passkeys-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson } = await import('../lib/home.mjs');
const dashboard = await import('../lib/dashboard.mjs');
const passkeys = await import('../lib/passkeys.mjs');

const HOST = 'pc.tailnet.ts.net', RP = HOST, ORIGIN = `https://${HOST}:4443`;
const HTTPS = { 'x-forwarded-proto': 'https', 'x-forwarded-host': `${HOST}:4443` };
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();

// Everything the process prints while the tests run, to check no passkey detail is ever logged.
let printed = '';
const consoleWas = {};
for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
  consoleWas[k] = console[k];
  console[k] = (...a) => { printed += a.map(String).join(' ') + '\n'; };
}

// A phone's passkey: one key pair and one credential id, answering create() and get() like the real thing.
function phone() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = crypto.randomBytes(16), id = b64(raw);
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const authData = (rpId, extra = Buffer.alloc(0), f = 0x1d) => {
    const head = Buffer.alloc(37);
    sha(rpId).copy(head, 0); head[32] = f; // UP, UV, BE, BS; signCount 0 as Apple sends
    return Buffer.concat([head, extra]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id, spki: b64(spki),
    // The body the page posts to /api/passkey/register, from create()'s reply.
    create({ challenge, origin = ORIGIN, rpId = RP, label = 'iPhone' }) {
      const len = Buffer.alloc(2); len.writeUInt16BE(raw.length);
      const attested = Buffer.concat([Buffer.alloc(16), len, raw, Buffer.from([0xa0])]);
      return { challenge, credentialId: id, clientDataJSON: b64(clientData('webauthn.create', challenge, origin)), authenticatorData: b64(authData(rpId, attested, 0x5d)), publicKey: b64(spki), label };
    },
    // The body the page posts to /api/passkey/signin, from get()'s reply.
    get({ challenge, origin = ORIGIN, rpId = RP, key = privateKey }) {
      const ad = authData(rpId), cdj = clientData('webauthn.get', challenge, origin);
      const signature = crypto.sign('sha256', Buffer.concat([ad, sha(cdj)]), key);
      return { challenge, credentialId: id, clientDataJSON: b64(cdj), authenticatorData: b64(ad), signature: b64(signature) };
    },
  };
}

let server, base;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };

// POST to /api/passkey/<step> as the phone would through `tailscale serve`; { status, body, setCookie }.
async function pk(step, body, { cookie, headers = HTTPS, atelier = true } = {}) {
  const r = await fetch(`${base}/api/passkey/${step}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(atelier ? { 'x-atelier': '1' } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json(), setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = setCookie => /atelier_session=([^;]*)/.exec(setCookie)?.[1] ? `atelier_session=${/atelier_session=([^;]*)/.exec(setCookie)[1]}` : '';
// A device signed in just now with the key (the code sign-in), over https.
async function freshCookie() {
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...HTTPS }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  return cookieOf(r.headers.get('set-cookie'));
}
const settings = async (cookie, headers = HTTPS) => (await fetch(`${base}/api/sessions`, { headers: { cookie, ...headers } })).json();
const plain = (r, status, pattern) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(typeof r.body.error, 'string');
  if (pattern) assert.match(r.body.error, pattern);
  assert.doesNotMatch(r.body.error, /Error:|undefined|\bat \w+ \(/); // plain English, no internals
};
// Enrols a new phone with a fresh session; returns the phone.
async function enrol(cookie) {
  const p = phone();
  const opt = await pk('options', { kind: 'register' }, { cookie });
  assert.equal(opt.status, 200, JSON.stringify(opt.body));
  const r = await pk('register', p.create({ challenge: opt.body.challenge }), { cookie });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { ok: true, id: p.id });
  return p;
}
const signinChallenge = async () => (await pk('options', { kind: 'signin' })).body.challenge;

before(async () => {
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, {});
  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  const serveStatus = { Web: { [`${HOST}:4443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${port}` } } } } };
  server = dashboard.serve({ port, tailscale: false, serveStatus });
  // This process is both server and client: a busy PC can block it past Node's 5 s keep-alive, and the next fetch
  // then reuses a socket the server just closed (fetch failed: ECONNRESET). A long keep-alive closes that window.
  server.keepAliveTimeout = 120_000;
  await new Promise(r => server.listening ? r() : server.once('listening', r));
});
after(() => {
  server?.close();
  Object.assign(console, consoleWas);
  fs.rmSync(root, { recursive: true, force: true });
});

test('adding a passkey and then signing in with it gives this device its own session', async () => {
  const cookie = await freshCookie();
  assert.ok(cookie, 'the code sign-in gave a session');
  const opt = await pk('options', { kind: 'register' }, { cookie });
  assert.equal(opt.status, 200);
  assert.equal(opt.body.rpId, RP);
  assert.match(opt.body.challenge, /^[\w-]{43}$/);
  assert.match(opt.body.userId, /^[\w-]+$/);
  assert.deepEqual(opt.body.credentialIds, []);
  const p = phone();
  const reg = await pk('register', p.create({ challenge: opt.body.challenge, label: '  Owner’s   iPhone ' }), { cookie });
  assert.deepEqual(reg.body, { ok: true, id: p.id });

  const stored = JSON.parse(fs.readFileSync(passkeys.FILE, 'utf8'));
  assert.equal(stored.length, 1);
  assert.deepEqual(Object.keys(stored[0]).sort(), ['created', 'id', 'label', 'lastUsed', 'spki']);
  assert.equal(stored[0].spki, p.spki);
  assert.equal(stored[0].label, 'Owner’s iPhone');

  // Signing in: no cookie at all, the signed-out page asking.
  const so = await pk('options', { kind: 'signin' });
  assert.equal(so.status, 200);
  assert.deepEqual(so.body.credentialIds, [p.id]);
  assert.equal(so.body.userId, opt.body.userId, 'one owner, one user handle');
  const signed = await pk('signin', p.get({ challenge: so.body.challenge }));
  assert.equal(signed.status, 200, JSON.stringify(signed.body));
  assert.deepEqual(signed.body, { ok: true });
  for (const attr of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/']) assert.ok(signed.setCookie.includes(attr), `cookie has ${attr}`);
  const mine = cookieOf(signed.setCookie);
  assert.ok(mine && mine !== cookie, 'a new session of its own');

  const s = await settings(mine);
  assert.equal(s.sessions.length, 2, 'the code sign-in and the Face ID sign-in are two devices');
  assert.equal(s.passkeyAvailable, true);
  assert.equal(s.passkeys.length, 1);
  assert.deepEqual(Object.keys(s.passkeys[0]).sort(), ['created', 'id', 'label', 'lastUsed']);
  assert.ok(s.passkeys[0].lastUsed, 'last used is set on sign-in');
  assert.ok(!JSON.stringify(s).includes(p.spki), 'the key itself is never sent');

  const ov = await (await fetch(`${base}/api/overview?wait`, { headers: { cookie: mine, ...HTTPS } })).json();
  assert.equal(ov.passkeyAvailable, true);
  assert.deepEqual(ov.passkeys, s.passkeys);
  assert.ok(Array.isArray(ov.projects), 'the rest of the overview is intact');
  // Clean up for the other tests.
  assert.equal((await pk('remove', { id: p.id }, { cookie: mine })).status, 200);
});

test('a challenge works once, expires after 2 minutes, and only for what it was issued for', async () => {
  const p = await enrol(await freshCookie());
  const challenge = await signinChallenge();
  const body = p.get({ challenge });
  assert.equal((await pk('signin', body)).status, 200);
  plain(await pk('signin', body), 400, /expired or was already used/);

  // Refused once: that challenge is spent too, so a fixed-up retry can't reuse it.
  const c2 = await signinChallenge();
  const bad = p.get({ challenge: c2 });
  plain(await pk('signin', { ...bad, signature: p.get({ challenge: 'x' }).signature }), 400, /signature/);
  plain(await pk('signin', bad), 400, /expired or was already used/);

  // Issued 3 minutes ago (the store's clock), answered now.
  const old = passkeys.options({ kind: 'signin', rp: { rpId: RP, origin: ORIGIN }, session: null }, Date.now() - 3 * 60_000).body.challenge;
  plain(await pk('signin', p.get({ challenge: old })), 400, /expired/);
  // One the server never issued, and a register challenge used to sign in.
  plain(await pk('signin', p.get({ challenge: b64(crypto.randomBytes(32)) })), 400, /expired or was already used/);
  const cookie = await freshCookie();
  const reg = (await pk('options', { kind: 'register' }, { cookie })).body.challenge;
  plain(await pk('signin', p.get({ challenge: reg })), 400, /expired or was already used/);
  // A register challenge issued to one device can't be used by another.
  const other = await freshCookie();
  const forOther = (await pk('options', { kind: 'register' }, { cookie: other })).body.challenge;
  plain(await pk('register', phone().create({ challenge: forOther }), { cookie }), 400, /expired or was already used/);
  await pk('remove', { id: p.id }, { cookie });
});

test('a reply made for another address is refused', async () => {
  const cookie = await freshCookie();
  const p = phone();
  const c = (await pk('options', { kind: 'register' }, { cookie })).body.challenge;
  plain(await pk('register', p.create({ challenge: c, origin: 'https://evil.example' }), { cookie }), 400, /not the dashboard's address/);
  const c2 = (await pk('options', { kind: 'register' }, { cookie })).body.challenge;
  plain(await pk('register', p.create({ challenge: c2, rpId: 'evil.example' }), { cookie }), 400, /different site/);
  assert.deepEqual(passkeys.list(), [], 'nothing was stored');

  const q = await enrol(cookie);
  plain(await pk('signin', q.get({ challenge: await signinChallenge(), origin: `https://${HOST}` })), 400, /not the dashboard's address/);
  plain(await pk('signin', q.get({ challenge: await signinChallenge(), key: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey })), 400, /signature/);
  await pk('remove', { id: q.id }, { cookie });
});

test('adding a passkey needs a signed-in device that signed in at most 10 minutes ago', async () => {
  plain(await pk('options', { kind: 'register' }), 401, /Sign in first/);
  const p = phone();
  plain(await pk('register', p.create({ challenge: await signinChallenge() })), 401, /Sign in first/);

  const old = dashboard.sessions.create({ userAgent: 'iPhone' }, Date.now() - 11 * 60_000);
  const cookie = `atelier_session=${old.cookie}`;
  assert.equal((await settings(cookie)).sessions.length > 0, true, 'the old session is still signed in');
  const c = await pk('options', { kind: 'register' }, { cookie });
  assert.equal(c.status, 200, 'options only need a session');
  plain(await pk('register', p.create({ challenge: c.body.challenge }), { cookie }), 403, /within 10 minutes of signing in/);
  assert.deepEqual(passkeys.list(), [], 'nothing was stored');

  const recent = dashboard.sessions.create({ userAgent: 'iPhone' }, Date.now() - 9 * 60_000);
  const ok = `atelier_session=${recent.cookie}`;
  const c2 = await pk('options', { kind: 'register' }, { cookie: ok });
  assert.equal((await pk('register', p.create({ challenge: c2.body.challenge }), { cookie: ok })).status, 200);
  const c3 = await pk('options', { kind: 'register' }, { cookie: ok });
  plain(await pk('register', p.create({ challenge: c3.body.challenge }), { cookie: ok }), 409, /already added/);
  await pk('remove', { id: p.id }, { cookie: ok });
});

test('removing a passkey: it is gone from the list and can no longer sign in', async () => {
  const cookie = await freshCookie();
  const p = await enrol(cookie);
  const challenge = await signinChallenge();
  plain(await pk('remove', { id: p.id }), 401);
  plain(await pk('remove', {}, { cookie }), 400, /which passkey/);
  assert.deepEqual((await pk('remove', { id: p.id }, { cookie })).body, { ok: true });
  assert.deepEqual((await pk('remove', { id: p.id }, { cookie })).body, { ok: true }, 'removing it twice is fine');
  assert.deepEqual((await settings(cookie)).passkeys, []);
  plain(await pk('signin', p.get({ challenge })), 400, /isn't known here; sign in with your code and add it/);
});

test('no passkey on the plain http address, or at any address but the https one', async () => {
  const cookie = await freshCookie();
  const http = await settings(cookie, {});
  assert.equal(http.passkeyAvailable, false);
  assert.ok(Array.isArray(http.passkeys));
  const ov = await (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json();
  assert.equal(ov.passkeyAvailable, false);
  for (const headers of [{}, { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'other.tailnet.ts.net:4443' }, { 'x-forwarded-proto': 'http', 'x-forwarded-host': `${HOST}:4443` }]) {
    plain(await pk('options', { kind: 'signin' }, { headers }), 400, /secure \(https\) address/);
    plain(await pk('options', { kind: 'register' }, { cookie, headers }), 400, /secure \(https\) address/);
    plain(await pk('signin', phone().get({ challenge: 'abc' }), { headers }), 400, /secure \(https\) address/);
  }
  assert.equal((await settings(cookie, { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'other.ts.net' })).passkeyAvailable, false);
});

test('every passkey call needs the X-Atelier header, and bad input gets a plain answer', async () => {
  const r = await pk('options', { kind: 'signin' }, { atelier: false });
  assert.equal(r.status, 403);
  plain(await pk('options', { kind: 'login' }), 400, /adding a passkey or signing in/);
  const raw = await fetch(`${base}/api/passkey/signin`, { method: 'POST', headers: { 'x-atelier': '1', ...HTTPS }, body: '{nope' });
  assert.equal(raw.status, 400);
  assert.match((await raw.json()).error, /could not read/);
  plain(await pk('signin', { challenge: await signinChallenge(), credentialId: 42, clientDataJSON: null }), 400);
  assert.equal((await fetch(`${base}/api/passkey/options`, { headers: HTTPS })).status, 404);
  assert.equal((await pk('nothing', {})).status, 404);
});

test('nothing about passkeys is logged or written outside the passkey store', async () => {
  const cookie = await freshCookie();
  const p = await enrol(cookie);
  const challenge = await signinChallenge();
  assert.equal((await pk('signin', p.get({ challenge }))).status, 200);
  plain(await pk('signin', p.get({ challenge })), 400);
  const secrets = [p.id, p.spki, challenge];
  for (const s of secrets) assert.ok(!printed.includes(s), 'not printed');
  assert.doesNotMatch(printed, /passkey|webauthn|face id/i);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(process.env.ATELIER_HOME)) {
    if (path.resolve(f) === path.resolve(passkeys.FILE)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const s of secrets) assert.ok(!text.includes(s), `${path.basename(f)} holds no passkey detail`);
  }
  await pk('remove', { id: p.id }, { cookie });
});
