// Face ID on risky approvals, server side (R-23 stage 3; lib/owner-signatures.mjs and /api/action in
// lib/dashboard.mjs). Runs a real dashboard on a spare port in a throwaway ATELIER_HOME, told `tailscale serve` gives
// it https://pc.tailnet.ts.net:4443, and talks to it as that proxy would. A fake phone signs with a real P-256 key.
// Covers: before any passkey a risky action works on the session and says needsPasskey; after one, a valid signature
// over the item acts and appends the signed record; no signature, a signature for another item, an old version, a
// replayed challenge, an expired one, and plain http are each refused with a plain reason and change nothing; a
// low-risk action is unchanged (no signature, no record); a signed approval sent without its version acts on the
// signed version instead of failing after its record is written.
//   node --test test/owner-signatures.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-signatures-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const asks = await import('../lib/asks.mjs');
const dashboard = await import('../lib/dashboard.mjs');
const sigs = await import('../lib/owner-signatures.mjs');

const ALIAS = 'signed';
const repo = path.join(root, 'repo');
const HOST = 'pc.tailnet.ts.net', ORIGIN = `https://${HOST}:4443`;
const HTTPS = { 'x-forwarded-proto': 'https', 'x-forwarded-host': `${HOST}:4443` };
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();
const charterFile = path.join(repo, 'atelier', 'CHARTER.md');

// The owner's phone: create() for enrolling, get() for signing a challenge.
function phone() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = crypto.randomBytes(16), id = b64(raw);
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const authData = (extra = Buffer.alloc(0), f = 0x1d) => { const h = Buffer.alloc(37); sha(HOST).copy(h, 0); h[32] = f; return Buffer.concat([h, extra]); };
  const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  return {
    id,
    create(challenge) {
      const len = Buffer.alloc(2); len.writeUInt16BE(raw.length);
      const attested = Buffer.concat([Buffer.alloc(16), len, raw, Buffer.from([0xa0])]);
      return { challenge, credentialId: id, clientDataJSON: b64(clientData('webauthn.create', challenge)), authenticatorData: b64(authData(attested, 0x5d)), publicKey: b64(spki), label: 'iPhone' };
    },
    get(challenge) {
      const ad = authData(), cdj = clientData('webauthn.get', challenge);
      return { challenge, credentialId: id, clientDataJSON: b64(cdj), authenticatorData: b64(ad), signature: b64(crypto.sign('sha256', Buffer.concat([ad, sha(cdj)]), privateKey)) };
    },
  };
}

let server, base, cookie, iphone;
// A port pair from 20000-29998, below the OS's spare (ephemeral) ports: test/passkeys.test.mjs, run alongside in the
// same check, takes its ports from the ephemeral range, so the two can't pick each other's.
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = 20000 + 2 * crypto.randomInt(5000); if (await portFree(p) && await portFree(p + 1)) return p; } };
async function postTo(url, body, headers = HTTPS) {
  const r = await fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie, ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const act = (body, headers) => postTo('/api/action', body, headers);
const options = item => postTo('/api/passkey/options', { kind: 'action', ...item });
// Asks for a challenge over the item and has the phone sign it.
async function signed(item) {
  const o = await options(item);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  return iphone.get(o.body.challenge);
}
const plain = (r, status, code, pattern) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
  assert.match(r.body.error, pattern);
  assert.doesNotMatch(r.body.error, /Error:|undefined|\bat \w+ \(/);
};
const status = id => decisions.findCriterion(decisions.loadCriteria(ALIAS), id).status;
const recordCount = () => sigs.records().length;
const criterion = n => decisions.addCriterion(ALIAS, { statement: `The owner can decide ${n}`, kind: 'owner', verify: 'try it', serves: 'the charter', level: 'owner' }).id;

before(async () => {
  fs.mkdirSync(path.dirname(charterFile), { recursive: true });
  fs.writeFileSync(charterFile, '# Charter\nWhat we make.\n');
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
  // Another test file running at the same time can take the spare port between the check and the listen: try another.
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = await freePair();
    base = `http://127.0.0.1:${port}`;
    const serveStatus = { Web: { [`${HOST}:4443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${port}` } } } } };
    server = dashboard.serve({ port, tailscale: false, serveStatus });
    server.keepAliveTimeout = 120_000; // as in test/inbox.test.mjs: no ECONNRESET from a reused socket on a busy PC
    if (await new Promise(r => server.listening ? r(true) : server.once('listening', () => r(true)).once('error', () => r(false)))) break;
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...HTTPS }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// Runs first: the owner has no passkey yet.
test('without a passkey, a risky action still works on the session and says so', async () => {
  const id = criterion('before Face ID');
  const r = await act({ action: 'criterion', project: ALIAS, id, verb: 'approve' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.needsPasskey, true);
  assert.match(r.body.notice, /Face ID/);
  assert.equal(status(id), 'approved');
  assert.equal(recordCount(), 0);
  // Then the owner adds Face ID (within 10 minutes of signing in).
  iphone = phone();
  const o = await postTo('/api/passkey/options', { kind: 'register' });
  const reg = await postTo('/api/passkey/register', iphone.create(o.body.challenge));
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
});

test('a risky action with no signature is refused, says what to sign, and changes nothing', async () => {
  const id = criterion('unsigned');
  const r = await act({ action: 'criterion', project: ALIAS, id, verb: 'approve' });
  plain(r, 403, 'needs-face-id', /Face ID/);
  assert.equal(r.body.signWith.action, 'criterion');
  assert.equal(r.body.signWith.alias, ALIAS);
  assert.equal(r.body.signWith.key, `criterion:${id}:approve`);
  assert.equal(typeof r.body.signWith.version, 'string');
  assert.equal(r.body.needsPasskey, undefined);
  assert.equal(status(id), 'draft');
  assert.equal(recordCount(), 0);
});

test('a valid Face ID over the item acts and appends the signed record', async () => {
  const id = criterion('signed');
  const body = { action: 'criterion', project: ALIAS, id, verb: 'approve' };
  const { signWith } = (await act(body)).body;
  const faceId = await signed(signWith);
  const r = await act({ ...body, faceId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { ok: true, result: r.body.result });
  assert.equal(status(id), 'approved');
  const recs = sigs.records();
  assert.equal(recs.length, 1);
  const rec = recs[0];
  for (const k of ['action', 'alias', 'key', 'version']) assert.equal(rec[k], signWith[k]);
  assert.equal(rec.credentialId, iphone.id);
  assert.equal(rec.signature, faceId.signature);
  assert.equal(rec.authData, faceId.authenticatorData);
  assert.equal(rec.clientDataJSON, faceId.clientDataJSON);
  assert.ok(Date.parse(rec.at) > 0 && rec.nonce && rec.expires);

  // The same signature again (a replay) is refused, and does nothing to another item.
  const other = criterion('replayed');
  const again = await act({ action: 'criterion', project: ALIAS, id: other, verb: 'approve', faceId });
  plain(again, 403, 'face-id-stale', /already used/);
  assert.equal(status(other), 'draft');
  assert.equal(recordCount(), 1);
});

test('a Face ID for another item is refused and acts on nothing', async () => {
  const a = criterion('A'), b = criterion('B');
  const signA = (await act({ action: 'criterion', project: ALIAS, id: a, verb: 'approve' })).body.signWith;
  const faceId = await signed(signA);
  const r = await act({ action: 'criterion', project: ALIAS, id: b, verb: 'approve', faceId });
  plain(r, 403, 'face-id-other', /different item/);
  assert.equal(status(a), 'draft');
  assert.equal(status(b), 'draft');
  // A signature to approve doesn't do a different verb on the same criterion either.
  const faceId2 = await signed(signA);
  plain(await act({ action: 'criterion', project: ALIAS, id: a, verb: 'reject', note: 'no', faceId: faceId2 }), 403, 'face-id-other', /different item/);
  assert.equal(status(a), 'draft');
  assert.equal(recordCount(), 1);
});

test('a Face ID over an old version of the item is refused once the item has changed', async () => {
  const body = { action: 'charter-approve', project: ALIAS, quote: 'yes' };
  const { signWith } = (await act(body)).body;
  assert.equal(signWith.key, 'charter');
  const faceId = await signed(signWith);
  fs.writeFileSync(charterFile, '# Charter\nWhat we make, changed by someone after the owner looked.\n');
  const r = await act({ ...body, faceId });
  plain(r, 409, 'changed', /changed after you confirmed/);
  assert.equal(project.load(ALIAS).charter?.approvedAt, undefined);
  assert.equal(recordCount(), 1);
  // And the page's own version check still holds: confirming the version the owner saw, now old, does nothing.
  const faceId2 = await signed(signWith);
  const stale = await act({ ...body, version: signWith.version, faceId: faceId2 });
  assert.equal(stale.status, 409);
  assert.equal(recordCount(), 1);
});

test('an expired Face ID challenge is refused', async () => {
  const id = criterion('expired');
  const body = { action: 'criterion', project: ALIAS, id, verb: 'approve' };
  const { signWith } = (await act(body)).body;
  const realNow = Date.now;
  let faceId;
  try { Date.now = () => realNow() - sigs.CHALLENGE_MS - 1000; faceId = await signed(signWith); }
  finally { Date.now = realNow; }
  plain(await act({ ...body, faceId }), 403, 'face-id-stale', /expired/);
  assert.equal(status(id), 'draft');
  assert.equal(recordCount(), 1);
});

test('a forged signature, or one from an unknown passkey, is refused', async () => {
  const id = criterion('forged');
  const body = { action: 'criterion', project: ALIAS, id, verb: 'approve' };
  const { signWith } = (await act(body)).body;
  const good = await signed(signWith);
  const bad = { ...good, signature: phone().get(good.challenge).signature };
  plain(await act({ ...body, faceId: bad }), 403, 'face-id-refused', /does not check out/);
  const stranger = phone().get((await options(signWith)).body.challenge);
  plain(await act({ ...body, faceId: stranger }), 403, 'face-id-unknown', /isn't known/);
  assert.equal(status(id), 'draft');
  assert.equal(recordCount(), 1);
});

test('over plain http there is no Face ID, so a risky action is refused once a passkey exists', async () => {
  const id = criterion('over http');
  const r = await act({ action: 'criterion', project: ALIAS, id, verb: 'approve' }, {});
  plain(r, 403, 'needs-face-id', /secure \(https\) address/);
  assert.equal(status(id), 'draft');
  plain(await postTo('/api/passkey/options', { kind: 'action', ...r.body.signWith }, {}), 400, undefined, /https/);
});

test('an ask that runs a command needs Face ID; a plain answer and low-risk actions do not', async () => {
  const cmd = asks.ask(ALIAS, { kind: 'approval', title: 'Run the trial', todo: 'Approve running the trial', body: 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.', run: { command: 'node --version' } });
  const r = await act({ action: 'ask-answer', project: ALIAS, id: cmd.id, verdict: 'decline', text: 'not now' });
  plain(r, 403, 'needs-face-id', /Face ID/);
  assert.equal(r.body.signWith.key, `ask:${cmd.id}:decline`);
  assert.equal(asks.all(ALIAS).find(a => a.id === cmd.id).status, 'open');
  const faceId = await signed(r.body.signWith);
  const ok = await act({ action: 'ask-answer', project: ALIAS, id: cmd.id, verdict: 'decline', text: 'not now', faceId });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(asks.all(ALIAS).find(a => a.id === cmd.id).status, 'answered');
  assert.equal(recordCount(), 2);

  const q = asks.ask(ALIAS, { kind: 'question', title: 'Which name', todo: 'Pick a name', body: 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.' });
  const plainAnswer = await act({ action: 'ask-answer', project: ALIAS, id: q.id, verdict: 'answer', text: 'the short one' });
  assert.deepEqual(plainAnswer.body, { ok: true, result: 'answered' });
  const note = await act({ action: 'lead-note', project: ALIAS, text: 'carry on' });
  assert.equal(note.status, 200, JSON.stringify(note.body));
  assert.equal(note.body.needsPasskey, undefined);
  assert.equal(recordCount(), 2);
});

test('a signed approval sent without its version uses the signed one, so it never leaves a record for something not done', async () => {
  const cmd = asks.ask(ALIAS, { kind: 'approval', title: 'Run the check', todo: 'Approve running the check', body: 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.', run: { command: 'node --version' } });
  const before = recordCount();
  const r = await act({ action: 'ask-answer', project: ALIAS, id: cmd.id, verdict: 'approve' });
  plain(r, 403, 'needs-face-id', /Face ID/);
  const faceId = await signed(r.body.signWith);
  const ok = await act({ action: 'ask-answer', project: ALIAS, id: cmd.id, verdict: 'approve', faceId });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.notEqual(asks.all(ALIAS).find(a => a.id === cmd.id).status, 'open');
  assert.equal(recordCount(), before + 1);
  assert.equal(sigs.records().at(-1).version, r.body.signWith.version);
});
