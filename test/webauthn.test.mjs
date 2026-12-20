// lib/webauthn.mjs: the passkey checks behind Face ID sign-in and signed owner decisions (R-23 stage 1). A fake
// authenticator here makes real P-256 keys with node:crypto and builds authData and clientDataJSON by hand, byte for
// byte as a phone would, so every check runs against genuine signatures rather than mocks.
//   node --test test/webauthn.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-webauthn-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
const wa = await import('../lib/webauthn.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const RP = 'pc.tailnet.ts.net', ORIGIN = `https://${RP}`;
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();

// A phone's passkey: one key pair and one credential id, able to answer create() and get() like the real thing.
function authenticator({ flags = 0x1d } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const id = crypto.randomBytes(16);
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const authData = (rpId, f, extra = Buffer.alloc(0)) => {
    const head = Buffer.alloc(37);
    sha(rpId).copy(head, 0); head[32] = f; // signCount stays 0, as Apple sends
    return Buffer.concat([head, extra]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64(id),
    create({ challenge, rpId = RP, origin = ORIGIN, f = flags | 0x40 }) {
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      const attested = Buffer.concat([Buffer.alloc(16), len, id, Buffer.from([0xa0])]); // aaguid 0s, stub COSE
      return {
        id: b64(id), rawId: b64(id), type: 'public-key',
        response: {
          clientDataJSON: b64(clientData('webauthn.create', challenge, origin)),
          authenticatorData: b64(authData(rpId, f, attested)),
          publicKey: b64(spki), publicKeyAlgorithm: -7,
        },
      };
    },
    get({ challenge, rpId = RP, origin = ORIGIN, f = flags, type = 'webauthn.get' }) {
      const ad = authData(rpId, f), cdj = clientData(type, challenge, origin);
      const signature = crypto.sign('sha256', Buffer.concat([ad, sha(cdj)]), privateKey); // DER, as WebAuthn sends
      return {
        id: b64(id), rawId: b64(id), type: 'public-key',
        response: { clientDataJSON: b64(cdj), authenticatorData: b64(ad), signature: b64(signature) },
      };
    },
  };
}

function enroll(phone) {
  const challenge = wa.newChallenge();
  const r = wa.verifyRegistration({ credential: phone.create({ challenge }), rpId: RP, origin: ORIGIN, challenge });
  assert.ok(r.ok, r.reason);
  return { credentialId: r.credentialId, spki: r.spki };
}

const refused = (r, pattern) => {
  assert.equal(r.ok, false);
  assert.equal(typeof r.reason, 'string');
  assert.match(r.reason, pattern);
  assert.doesNotMatch(r.reason, /Error|undefined|\bat \w+ \(/); // plain English, no internals
};

const phone = authenticator();
const stored = enroll(phone);
const signIn = (credential, challenge, extra = {}) =>
  wa.verifyAssertion({ credential, stored, rpId: RP, origin: ORIGIN, challenge, ...extra });

test('registration returns the credential id and the SPKI key the phone sent', () => {
  assert.equal(stored.credentialId, phone.id);
  const key = crypto.createPublicKey({ key: Buffer.from(stored.spki, 'base64url'), format: 'der', type: 'spki' });
  assert.equal(key.asymmetricKeyDetails.namedCurve, 'prime256v1');
});

test('registration refuses a wrong site, no Face ID, a wrong challenge or a non-P-256 key', () => {
  const challenge = wa.newChallenge();
  const check = (credential, ch = challenge) => wa.verifyRegistration({ credential, rpId: RP, origin: ORIGIN, challenge: ch });
  refused(check(phone.create({ challenge, rpId: 'evil.example' })), /different site/);
  refused(check(phone.create({ challenge, f: 0x41 })), /Face ID/);
  refused(check(phone.create({ challenge, f: 0x44 })), /confirm someone was there/);
  refused(check(phone.create({ challenge }), wa.newChallenge()), /different or older/);
  refused(check(phone.create({ challenge, origin: 'https://evil.example' })), /not the dashboard's address/);
  refused(check(phone.get({ challenge })), /not an enrollment/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' });
  const c = phone.create({ challenge }); c.response.publicKey = b64(rsa);
  refused(check(c), /kind of key/);
  const other = phone.create({ challenge }); other.id = other.rawId = b64(crypto.randomBytes(16));
  refused(check(other), /does not match/);
});

test('a valid Face ID sign-in is accepted, and signCount 0 is fine', () => {
  const challenge = wa.newChallenge();
  const r = signIn(phone.get({ challenge }), challenge);
  assert.ok(r.ok, r.reason);
  assert.equal(r.credentialId, phone.id);
  assert.deepEqual(r.flags, { up: true, uv: true, be: true, bs: true });
});

test('a sign-in from another origin is refused', () => {
  const challenge = wa.newChallenge();
  refused(signIn(phone.get({ challenge, origin: 'https://evil.example' }), challenge), /not the dashboard's address/);
  refused(signIn(phone.get({ challenge, origin: `http://${RP}` }), challenge), /not the dashboard's address/);
  refused(signIn(phone.get({ challenge, origin: `${ORIGIN}:8443` }), challenge), /not the dashboard's address/);
});

test('a sign-in for another rpId is refused', () => {
  const challenge = wa.newChallenge();
  refused(signIn(phone.get({ challenge, rpId: 'ts.net' }), challenge), /different site/);
});

test('a sign-in answering a different challenge is refused', () => {
  const challenge = wa.newChallenge();
  refused(signIn(phone.get({ challenge }), wa.newChallenge()), /different or older/);
  refused(signIn(phone.get({ challenge }), undefined), /different or older/);
});

test('a sign-in without user verification (UV) is refused', () => {
  const challenge = wa.newChallenge();
  refused(signIn(phone.get({ challenge, f: 0x19 }), challenge), /Face ID or the passcode/);
  refused(signIn(phone.get({ challenge, f: 0x1c }), challenge), /confirm someone was there/);
});

test('a tampered signature, authData or clientDataJSON is refused', () => {
  const challenge = wa.newChallenge();
  const good = phone.get({ challenge });
  const sig = Buffer.from(good.response.signature, 'base64url'); sig[sig.length - 1] ^= 1;
  refused(signIn({ ...good, response: { ...good.response, signature: b64(sig) } }, challenge), /signature does not check out/);
  refused(signIn({ ...good, response: { ...good.response, signature: b64(Buffer.from('not der')) } }, challenge), /signature does not check out/);
  const ad = Buffer.from(good.response.authenticatorData, 'base64url'); ad[33] = 7; // bump signCount after signing
  refused(signIn({ ...good, response: { ...good.response, authenticatorData: b64(ad) } }, challenge), /signature does not check out/);
  const cd = JSON.parse(Buffer.from(good.response.clientDataJSON, 'base64url'));
  cd.extra = 'x';
  refused(signIn({ ...good, response: { ...good.response, clientDataJSON: b64(JSON.stringify(cd)) } }, challenge), /signature does not check out/);
});

test('a different credential, or one signed by another key, is refused', () => {
  const challenge = wa.newChallenge();
  const stranger = authenticator();
  refused(signIn(stranger.get({ challenge }), challenge), /not the passkey enrolled/);
  const forged = stranger.get({ challenge }); forged.id = forged.rawId = phone.id; // claims the owner's id
  refused(signIn(forged, challenge), /signature does not check out/);
  refused(signIn({ ...phone.get({ challenge }), rawId: b64(crypto.randomBytes(16)) }, challenge), /two different ids/);
});

test('an enrollment reply is not accepted as a sign-in', () => {
  const challenge = wa.newChallenge();
  refused(signIn(phone.get({ challenge, type: 'webauthn.create' }), challenge), /not a sign-in/);
});

test('an action challenge signs one exact decision, and an expired one is refused', () => {
  const now = Date.UTC(2026, 11, 20, 12);
  const action = { action: 'gate.approve', alias: 'atelier-ui', key: 'design', version: 3, nonce: wa.newChallenge(), expires: now + 60_000 };
  const challenge = wa.actionChallenge(action);
  assert.equal(challenge, b64(sha(wa.canonicalJson(action))));
  assert.equal(challenge, wa.actionChallenge({ expires: action.expires, nonce: action.nonce, version: 3, key: 'design', alias: 'atelier-ui', action: 'gate.approve' }));
  const credential = phone.get({ challenge });
  assert.ok(signIn(credential, undefined, { action, now }).ok);
  refused(signIn(credential, undefined, { action: { ...action, version: 4 }, now }), /different or older/);
  refused(signIn(credential, undefined, { action: { ...action, alias: 'other' }, now }), /different or older/);
  refused(signIn(credential, undefined, { action, now: action.expires }), /expired/);
  refused(signIn(credential, undefined, { action, now: action.expires + 1 }), /expired/);
});

test('helpers: fresh challenges are random base64url, canonical JSON sorts keys at every depth', () => {
  const a = wa.newChallenge(), b = wa.newChallenge();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(wa.canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 'x' } }), '{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}');
});

test('junk input is refused with a reason, never a throw', () => {
  for (const credential of [undefined, null, {}, { id: 'a+b/' }, { id: phone.id, response: {} },
    { id: phone.id, response: { clientDataJSON: b64('not json'), authenticatorData: b64('x'), signature: 'AA' } }]) {
    refused(wa.verifyAssertion({ credential, stored, rpId: RP, origin: ORIGIN, challenge: 'x' }), /./);
    refused(wa.verifyRegistration({ credential, rpId: RP, origin: ORIGIN, challenge: 'x' }), /./);
  }
  refused(wa.verifyAssertion({ credential: phone.get({ challenge: 'x' }), stored: { credentialId: phone.id, spki: 'AAAA' }, rpId: RP, origin: ORIGIN, challenge: 'x' }), /damaged/);
});
