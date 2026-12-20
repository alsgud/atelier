// Passkey (WebAuthn) checks for the owner's Face ID, with node:crypto and nothing else. R-23 stage 1: a token in a
// cookie proves only that some process had the token, and any agent on this PC could read it (audit, 20 Dec 2026).
// A passkey signature can only come from the owner's phone. Plan: atelier/research/owner-action-protection.md.
//
// Deliberately narrow: ES256 (P-256 + SHA-256) only, attestation "none", so there is no CBOR or COSE to parse. The
// browser hands us the key itself as SPKI DER through getPublicKey(). signCount is ignored: Apple passkeys always
// send 0. Nothing here stores anything; callers keep { credentialId, spki } and the challenges they issued.
//
// API (every value crossing the wire is base64url, the shape PublicKeyCredential.toJSON() produces):
//
//   newChallenge() -> string
//     32 random bytes for a sign-in or enrollment challenge. Remember it server-side, use it once.
//
//   actionChallenge({ action, alias, key, version, nonce, expires }) -> string
//     sha256 of canonicalJson(those six fields), so a Face ID signs one exact decision. `expires` is epoch ms.
//     Pass the same object back as `action` to verifyAssertion, which recomputes it and refuses it once expired.
//
//   verifyRegistration({ credential, rpId, origin, challenge })
//     credential: { id|rawId, response: { clientDataJSON, authenticatorData, publicKey, publicKeyAlgorithm? } }
//     -> { ok: true, credentialId, spki } (both base64url; store them) | { ok: false, reason }
//
//   verifyAssertion({ credential, stored, rpId, origin, challenge | action, now? })
//     credential: { id|rawId, response: { clientDataJSON, authenticatorData, signature } }
//     stored: { credentialId, spki } from registration. Give `challenge` (sign-in) or `action` (a decision).
//     -> { ok: true, credentialId, flags: { up, uv, be, bs } } | { ok: false, reason }
//
//   canonicalJson(value) -> string   JSON with object keys sorted, no whitespace.
//
// rpId is the dashboard's host name (e.g. pc.tailnet.ts.net); origin is exact, e.g. https://pc.tailnet.ts.net.
// Every { ok: false } carries one plain-English sentence fit to show the owner. Nothing here throws on bad input.
import crypto from 'node:crypto';

const ES256 = -7;
const UP = 0x01, UV = 0x04, BE = 0x08, BS = 0x10, AT = 0x40;
const B64URL = /^[A-Za-z0-9_-]*$/;
const ACTION_FIELDS = ['action', 'alias', 'key', 'version', 'nonce', 'expires'];

const sha256 = buf => crypto.createHash('sha256').update(buf).digest();
const b64url = buf => Buffer.from(buf).toString('base64url');
const fromB64url = s => (typeof s === 'string' && s.length && B64URL.test(s) ? Buffer.from(s, 'base64url') : null);
const no = reason => ({ ok: false, reason });

export function newChallenge() {
  return b64url(crypto.randomBytes(32));
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(k => value[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function actionChallenge(fields) {
  const picked = {};
  for (const k of ACTION_FIELDS) picked[k] = fields?.[k] ?? null;
  return b64url(sha256(canonicalJson(picked)));
}

// The checks registration and sign-in share: clientDataJSON's type, challenge and origin, then authData's
// rpIdHash and flags. Returns { ok, clientDataJSON, authData, flags } or a refusal.
function common({ response, type, rpId, origin, challenge }) {
  const cdj = fromB64url(response?.clientDataJSON);
  const authData = fromB64url(response?.authenticatorData);
  if (!cdj || !authData) return no('The phone sent an incomplete passkey reply. Try again.');
  let client;
  try { client = JSON.parse(cdj.toString('utf8')); } catch { client = null; }
  if (!client || typeof client !== 'object') return no('The phone sent a passkey reply that could not be read. Try again.');
  if (client.type !== type) {
    return no(type === 'webauthn.get'
      ? 'This was a passkey enrollment, not a sign-in. Try signing in again.'
      : 'This was a passkey sign-in, not an enrollment. Start adding the passkey again.');
  }
  if (typeof challenge !== 'string' || !challenge || client.challenge !== challenge) {
    return no('This passkey reply answers a different or older request. Start again from the dashboard.');
  }
  if (typeof origin !== 'string' || client.origin !== origin) {
    return no(`The passkey was used from ${client.origin || 'an unknown page'}, not the dashboard's address. Open the dashboard at ${origin} and try again.`);
  }
  if (client.crossOrigin === true) return no('The passkey was used from inside another site. Open the dashboard directly and try again.');
  if (authData.length < 37) return no('The phone sent an incomplete passkey reply. Try again.');
  if (typeof rpId !== 'string' || !rpId || !crypto.timingSafeEqual(authData.subarray(0, 32), sha256(rpId))) {
    return no(`This passkey belongs to a different site, not ${rpId}. Use the passkey made for this dashboard.`);
  }
  const f = authData[32];
  if (!(f & UP)) return no('The phone did not confirm someone was there. Try again and complete the prompt.');
  if (!(f & UV)) return no('The phone did not check Face ID or the passcode. Turn on Face ID or a passcode for passkeys and try again.');
  return { ok: true, cdj, authData, flags: { up: true, uv: true, be: !!(f & BE), bs: !!(f & BS), at: !!(f & AT) } };
}

function p256Key(spkiDer) {
  try {
    const key = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null;
  } catch { return null; }
}

export function verifyRegistration({ credential, rpId, origin, challenge } = {}) {
  const response = credential?.response;
  const idStr = credential?.rawId ?? credential?.id;
  const id = fromB64url(idStr);
  if (!id) return no('The phone sent a passkey with no id. Try adding it again.');
  if (credential.id !== undefined && credential.rawId !== undefined && credential.id !== credential.rawId) {
    return no('The phone sent a passkey with two different ids. Try adding it again.');
  }
  if (response?.publicKeyAlgorithm !== undefined && response.publicKeyAlgorithm !== ES256) {
    return no('This passkey uses a kind of key the dashboard does not accept. Use an iPhone or Mac passkey.');
  }
  const c = common({ response, type: 'webauthn.create', rpId, origin, challenge });
  if (!c.ok) return c;
  // With attested credential data present (it always is on create()), its id must be the one the client named.
  if (c.flags.at) {
    const at = c.authData;
    if (at.length < 55) return no('The phone sent an incomplete passkey reply. Try adding it again.');
    const len = at.readUInt16BE(53);
    if (at.length < 55 + len || !at.subarray(55, 55 + len).equals(id)) {
      return no('The passkey id does not match the one the phone signed. Try adding it again.');
    }
  }
  const spki = fromB64url(response?.publicKey);
  if (!spki || !p256Key(spki)) {
    return no('This passkey uses a kind of key the dashboard does not accept. Use an iPhone or Mac passkey.');
  }
  return { ok: true, credentialId: b64url(id), spki: b64url(spki) };
}

export function verifyAssertion({ credential, stored, rpId, origin, challenge, action, now = Date.now() } = {}) {
  const response = credential?.response;
  const idStr = credential?.rawId ?? credential?.id;
  if (!fromB64url(idStr)) return no('The phone sent a passkey reply with no id. Try again.');
  if (credential.id !== undefined && credential.rawId !== undefined && credential.id !== credential.rawId) {
    return no('The phone sent a passkey reply with two different ids. Try again.');
  }
  if (!stored?.credentialId || idStr !== stored.credentialId) {
    return no('This is not the passkey enrolled for this dashboard. Use the one you added, or add this one first.');
  }
  const key = p256Key(fromB64url(stored.spki));
  if (!key) return no('The enrolled passkey is damaged. Remove it in Settings and add it again.');
  let expected = challenge;
  if (action !== undefined) {
    if (!action || typeof action !== 'object') return no('There is no decision to confirm. Start again from the dashboard.');
    if (!Number.isFinite(action.expires) || action.expires <= now) {
      return no('This approval request has expired. Open the item again and confirm it with a fresh Face ID.');
    }
    expected = actionChallenge(action);
  }
  const c = common({ response, type: 'webauthn.get', rpId, origin, challenge: expected });
  if (!c.ok) return c;
  const sig = fromB64url(response?.signature);
  if (!sig) return no('The phone sent a passkey reply with no signature. Try again.');
  let good = false;
  try { good = crypto.verify('sha256', Buffer.concat([c.authData, sha256(c.cdj)]), key, sig); } catch { good = false; }
  if (!good) return no('The passkey signature does not check out, so this was not accepted. Try again.');
  const { at, ...flags } = c.flags;
  return { ok: true, credentialId: stored.credentialId, flags };
}
