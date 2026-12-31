// A lost phone's Face ID removed at the PC (C-76): POST /api/passkey/recover, lib/passkey-recover.mjs. Runs a real
// dashboard on a spare port in a throwaway ATELIER_HOME; Windows' administrator prompt is replaced by askForTests, and
// NEVER comes up: the real asker refuses in a test, which is tested too. Covers yes, no, no answer, a PC that wouldn't
// ask, another device, not signed in, an unknown id, two at once, the 5 minutes after a no, everything else answered
// meanwhile, the other devices signed out, what the owner is told, and a new phone added afterwards.
//   node --test test/passkey-recover.test.mjs
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-recover-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson, HOME, ensureHome } = await import('../lib/home.mjs');
assert.equal(HOME, process.env.ATELIER_HOME);
const dashboard = await import('../lib/dashboard.mjs');
const passkeys = await import('../lib/passkeys.mjs');
const sigs = await import('../lib/owner-signatures.mjs');
const project = await import('../lib/project.mjs');
const asks = await import('../lib/asks.mjs');
const recovery = await import('../lib/passkey-recover.mjs');

const HOST = 'pc.tailnet.ts.net', ORIGIN = `https://${HOST}:4443`;
const HTTPS = { 'x-forwarded-proto': 'https', 'x-forwarded-host': `${HOST}:4443` };
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();

// The body a phone's create() gives for /api/passkey/register.
function newPhone(challenge) {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = crypto.randomBytes(16), head = Buffer.alloc(37), len = Buffer.alloc(2);
  sha(HOST).copy(head, 0); head[32] = 0x5d; len.writeUInt16BE(raw.length);
  return { challenge, credentialId: b64(raw), label: 'New iPhone', publicKey: b64(publicKey.export({ type: 'spki', format: 'der' })),
    clientDataJSON: b64(JSON.stringify({ type: 'webauthn.create', challenge, origin: ORIGIN, crossOrigin: false })),
    authenticatorData: b64(Buffer.concat([head, Buffer.alloc(16), len, raw, Buffer.from([0xa0])])) };
}

let server, port, pc, asked, answer;
// http.request, not fetch: fetch won't send a Host of our choosing. Each call has its own connection.
function call(url, body, { cookie = pc.cookie, headers = {}, method = 'POST' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, agent: false, headers: { 'content-type': 'application/json', 'x-atelier': '1', ...(cookie && { cookie: `atelier_session=${cookie}` }), ...headers } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d), setCookie: String(res.headers['set-cookie'] || '') }));
    }).on('error', reject);
    req.end(method === 'POST' ? JSON.stringify(body) : undefined);
  });
}
const recover = (id = 'lost', opts) => call('/api/passkey/recover', { id }, opts);
const ids = () => passkeys.stored().map(p => p.id);
// A refusal in plain words that changed nothing.
function refused(r, status, code) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
  assert.match(r.body.error, /^[A-Z].*\.$/s);
  assert.doesNotMatch(r.body.error, /undefined|null|Error:|passkey|\bat \w+ \(/);
  assert.deepEqual(ids(), ['lost', 'other']);
}
const events = () => fs.existsSync(paths.events) ? fs.readFileSync(paths.events, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const notices = () => asks.all('demo').filter(a => /Face ID was removed/.test(a.title));

before(async () => {
  ensureHome();
  fs.mkdirSync(path.join(root, 'repo'), { recursive: true });
  writeJson(paths.repos, { demo: path.join(root, 'repo') });
  project.init('demo');
  port = await freePair();
  const serveStatus = { Web: { [`${HOST}:4443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${port}` } } } } };
  server = dashboard.serve({ port, tailscale: false, serveStatus });
  await started(server);
});
beforeEach(() => {
  asked = 0; answer = 'yes';
  recovery.askForTests(() => { asked++; return typeof answer === 'function' ? answer() : answer; });
  fs.rmSync(path.join(HOME, 'sessions.json'), { force: true });
  writeJson(passkeys.FILE, ['lost', 'other'].map(id => ({ id, spki: 'k', label: id === 'lost' ? 'iPhone *14*' : 'iPad', created: 1, lastUsed: null })));
  pc = dashboard.sessions.create({ userAgent: 'Windows Edg/1' });
});
after(() => {
  recovery.askForTests(null);
  server?.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('the real prompt never comes up in a test, in an agent’s task, or for a home that isn’t the owner’s', async () => {
  assert.equal(recovery.mayAsk({}, true), true);
  assert.equal(recovery.mayAsk({ NODE_TEST_CONTEXT: 'child-v8' }, true), false);
  assert.equal(recovery.mayAsk({ ATELIER_TASK: 'hdt5' }, true), false);
  assert.equal(recovery.mayAsk({}, false), false);
  assert.ok(process.env.NODE_TEST_CONTEXT && !recovery.mayAsk(), 'this very process may not ask');
  assert.equal(await recovery.askWindows(), 'cannot');
  recovery.askForTests(null);
  refused(await recover(), 409, 'cannot-ask');
});

test('a PC counts as asking only when every setting says so', () => {
  for (const n of [1, 2, 3, 4, 5]) assert.equal(recovery.reallyAsks(`lua=1 ask=${n} admin=0 exe=0`), true);
  for (const s of ['lua=0 ask=5 admin=0 exe=0', 'lua=1 ask=0 admin=0 exe=0', 'lua= ask=5 admin=0 exe=0', 'lua=1 ask= admin=0 exe=0', 'lua=1 ask=6 admin=0 exe=0',
    'lua=1 ask=5 admin=1 exe=0', 'lua=1 ask=5 admin=0 exe=1', '', 'lua=1 ask=5 admin=0 exe=0 x']) assert.equal(recovery.reallyAsks(s), false, s);
});

test('the settings are really read: this PC gives an answer in the shape that is checked', { skip: process.platform !== 'win32' }, async () => {
  const r = await recovery.runScript(recovery.LOOK, 60_000); // reads only, asks nothing
  assert.equal(r.code, 0);
  assert.match(r.out, /^lua=\d* ask=\d* admin=[01] exe=\d$/);
});

test('only the one exit code is a yes, and a child ended for lateness never is', () => {
  assert.equal(recovery.answerOf({ code: 40, late: false }), 'yes');
  for (const code of [0, 1, 41, null, 1223]) assert.equal(recovery.answerOf({ code, late: false }), 'no');
  assert.equal(recovery.answerOf({ code: 40, late: true }), 'none');
});

test('what Windows is asked to start is its own program by its full path, with nothing else in the line', () => {
  assert.deepEqual(recovery.ASK.match(/Start-Process.*/g), ["Start-Process -FilePath 'C:\\Windows\\System32\\fltMC.exe' -Verb RunAs -WindowStyle Hidden -PassThru"]);
  assert.doesNotMatch(recovery.ASK, /ArgumentList|cmd\.exe|\.ps1|atelier/i);
});

// The same script without the administrator part: no prompt, no window. It shows the plumbing works, and that this
// program without administrator rights is a no.
test('the script answers through its exit code, and without administrator rights the answer is no', { skip: process.platform !== 'win32' }, async () => {
  const plain = recovery.ASK.replace(' -Verb RunAs', '');
  assert.doesNotMatch(plain, /runas|verb/i); // before anything runs: this must never be able to ask
  assert.equal(recovery.answerOf(await recovery.runScript(plain, 60_000)), 'no');
  // One of Windows' programs that does end with 0 gives the yes.
  const fine = plain.replace('fltMC.exe', 'whoami.exe');
  assert.notEqual(fine, plain);
  assert.equal(recovery.answerOf(await recovery.runScript(fine, 60_000)), 'yes');
  const slow = await recovery.runScript('[Threading.Thread]::Sleep(60000); exit 40', 1000);
  assert.equal(recovery.answerOf(slow), 'none');
});

test('yes: that Face ID goes, every other device is signed out, and the owner is told', async () => {
  const phone = dashboard.sessions.create({ userAgent: 'iPhone' });
  sigs.opened({ session: pc.id, id: 'w1', at: new Date().toISOString() });
  sigs.opened({ session: phone.id, id: 'w2', at: new Date().toISOString() });
  const code = (await call('/api/action', { action: 'pair-new' }, { cookie: phone.cookie })).body.result.code; // the lost phone's way back in
  const r = await recover();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { ok: true, id: 'lost', signedOut: 1, left: 1 });
  assert.equal(asked, 1);
  assert.deepEqual(ids(), ['other']);
  assert.equal((await call('/api/sessions', null, { method: 'GET', cookie: phone.cookie })).status, 401, 'the lost phone is signed out');
  assert.equal((await call('/api/sessions', null, { method: 'GET' })).body.sessions.length, 1, 'this browser is not');
  for (const s of [pc, phone]) assert.equal(sigs.graceUntil(s), null, 'every Face ID window is over');
  const back = await fetch(`http://127.0.0.1:${port}/login`, { method: 'POST', body: new URLSearchParams({ token: code }), redirect: 'manual' });
  assert.equal(back.headers.get('location'), '/?login=failed', 'a code it had asked for no longer works');

  const e = events().filter(x => x.type === 'passkey-recover');
  assert.equal(e.length, 1);
  assert.equal(e[0].actor, 'owner');
  assert.equal(e[0].msg, 'Face ID “iPhone 14” was removed on this PC after a Yes to Windows, and 1 other device was signed out');
  const seen = await call('/api/activity?wait', null, { method: 'GET' });
  assert.ok(seen.body.events.some(x => x.type === 'passkey-recover'), 'in Activity');
  const inbox = (await call('/api/overview?wait', null, { method: 'GET' })).body.queue.filter(q => /Face ID was removed/.test(q.title));
  assert.equal(inbox.length, 1, 'and in the Inbox');
  assert.match(inbox[0].ask.body, /from Atelier itself, not the lead.*still ask for Face ID.*If this wasn’t you/s);
});

test('no: nothing is removed, and Windows isn’t asked again for 5 minutes', async () => {
  const phone = dashboard.sessions.create({ userAgent: 'iPhone' }), told = [events().length, notices().length];
  answer = 'no';
  const r = await recover();
  refused(r, 403, 'said-no');
  assert.ok(Date.parse(r.body.retryAt) > Date.now() + 4 * 60_000);
  answer = 'yes'; // even though it would now be a yes
  const again = await recover();
  refused(again, 429, 'wait');
  assert.match(again.body.error, /in 5 minutes\./);
  assert.equal(again.body.retryAt, r.body.retryAt, 'asking again doesn’t make the wait longer');
  refused(await recover('other'), 429, 'wait'); // nor for another one
  assert.equal(asked, 1);
  assert.ok(dashboard.sessions.check(phone.cookie), 'nobody was signed out');
  assert.deepEqual([events().length, notices().length], told);
});

test('no answer: nothing is removed, and the next try waits too', async () => {
  answer = 'none';
  const r = await recover();
  refused(r, 403, 'no-answer');
  assert.match(r.body.error, /within 2 minutes/);
  refused(await recover(), 429, 'wait');
  assert.equal(asked, 1);
});

test('the wait ends after 5 minutes, not before; an asker that breaks, or says anything else, is a no', async () => {
  const at = (now, says) => { answer = says; return recovery.recover({ body: { id: 'x' }, known: () => true, confirmed: () => ({ status: 200 }) }, () => now); };
  const M5 = 5 * 60_000;
  assert.equal((await at(0, 'no')).body.code, 'said-no');
  assert.equal((await at(M5 - 1, 'yes')).body.code, 'wait');
  assert.equal((await at(M5, 'yes')).status, 200);
  assert.equal((await at(M5, () => { throw new Error('boom'); })).body.code, 'said-no');
  assert.equal((await at(2 * M5, true)).body.code, 'said-no');
});

test('a PC that wouldn’t really ask: refused in plain words with what to do, and no wait after it', async () => {
  answer = 'cannot';
  const r = await recover();
  refused(r, 409, 'cannot-ask');
  assert.match(r.body.error, /Change User Account Control settings/);
  answer = 'yes';
  assert.equal((await recover()).status, 200);
});

test('only from a signed-in browser on this PC, and Windows is never asked otherwise', async () => {
  const no = await recover('lost', { cookie: '' });
  assert.equal(no.status, 401);
  assert.equal((await recover('lost', { cookie: `${pc.id}.${'x'.repeat(43)}` })).status, 401);
  assert.equal((await recover('lost', { headers: { 'x-atelier': '0' } })).status, 403);
  for (const headers of [HTTPS, { 'x-forwarded-for': '100.64.0.9' }, { 'tailscale-user-login': 'owner@example.invalid' }, { host: `${HOST}:4443` }, { host: `100.64.0.1:${port}` }, { host: 'localhost.evil.example' }]) {
    const r = await recover('lost', { headers });
    refused(r, 403, 'this-pc-only');
    assert.ok(r.body.error.includes(`http://localhost:${port}`));
  }
  assert.equal(asked, 0);
  assert.equal((await recover('lost', { headers: { host: `localhost:${port}` } })).status, 200);
});

// This PC's own network address: how another device on it would arrive. Without one there is nothing to try.
const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address;
test('a request that didn’t come from this PC’s own loopback is refused, whatever its headers say', { skip: !lan }, async () => {
  const far = http.createServer(server.listeners('request')[0]);
  await new Promise(ok => far.listen(0, lan, ok));
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: lan, port: far.address().port, path: '/api/passkey/recover', method: 'POST', agent: false, headers: { 'x-atelier': '1', cookie: `atelier_session=${pc.cookie}`, host: `localhost:${port}` } }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject);
      req.end(JSON.stringify({ id: 'lost' }));
    });
    assert.equal(status, 403);
    assert.equal(asked, 0);
    assert.deepEqual(ids(), ['lost', 'other']);
  } finally { far.close(); }
});

test('an unknown id, or none, is refused before Windows is asked', async () => {
  refused(await recover('nobody'), 404, 'unknown-passkey');
  for (const id of ['', 7, null, ['lost'], { id: 'lost' }]) refused(await recover(id), 400, 'which-passkey');
  refused(await call('/api/passkey/recover', null), 400, 'which-passkey');
  assert.equal(asked, 0);
});

test('two at once: the second is refused, and everything else is answered while Windows waits', async () => {
  let yes;
  const waiting = new Promise(ok => { yes = ok; });
  answer = () => waiting;
  const first = recover();
  while (!asked) await new Promise(r => setTimeout(r, 5));
  refused(await recover(), 409, 'already-asking');
  refused(await recover('other'), 409, 'already-asking');
  assert.equal((await call('/api/sessions', null, { method: 'GET' })).status, 200);
  assert.equal(asked, 1);
  yes('yes');
  assert.equal((await first).status, 200);
  assert.deepEqual(ids(), ['other']);
  answer = 'yes';
  assert.equal((await recover('other')).status, 200, 'and the next one may ask again');
});

test('a browser signed out while Windows waited no longer removes anything', async () => {
  answer = () => { dashboard.sessions.end(pc.id); return 'yes'; };
  assert.equal((await recover()).status, 401);
  assert.deepEqual(ids(), ['lost', 'other']);
});

test('the only one gone: the notice says what that means, and the new phone signs in and adds its own', async () => {
  writeJson(passkeys.FILE, passkeys.stored().filter(p => p.id === 'lost'));
  const r = await recover();
  assert.deepEqual(r.body, { ok: true, id: 'lost', signedOut: 0, left: 0 });
  assert.match(notices().at(-1).body, /0 other devices were signed out.*approvals need only a signed-in device/s);
  const { code } = (await call('/api/action', { action: 'pair-new' })).body.result;
  const login = await fetch(`http://127.0.0.1:${port}/login`, { method: 'POST', body: new URLSearchParams({ token: code }), headers: HTTPS, redirect: 'manual' });
  const cookie = /atelier_session=([^;]+)/.exec(login.headers.get('set-cookie'))[1], opts = { cookie, headers: HTTPS };
  const { challenge } = (await call('/api/passkey/options', { kind: 'register' }, opts)).body;
  const added = await call('/api/passkey/register', newPhone(challenge), opts);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.deepEqual(ids(), [added.body.id]);
});

test('with another one still stored, adding a phone still asks for its Face ID, and the normal Remove still does', async () => {
  assert.equal((await recover()).body.left, 1);
  const opts = { headers: HTTPS };
  const { challenge } = (await call('/api/passkey/options', { kind: 'register' }, opts)).body;
  assert.equal((await call('/api/passkey/register', newPhone(challenge), opts)).body.code, 'needs-face-id');
  assert.equal((await call('/api/passkey/remove', { id: 'other' }, opts)).body.code, 'needs-face-id');
  assert.deepEqual(ids(), ['other']);
});
