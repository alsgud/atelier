// The owner's passkeys (Face ID) for signing in to the dashboard: R-23 stage 1, contract in
// atelier/briefs/passkey-signin-contract.md. A cookie or the key file can be read by any process on this PC; a
// passkey signature can only come from the owner's phone. Every check is lib/webauthn.mjs's; this module keeps the
// store (~/.atelier/passkeys.json) and the one-use, expiring challenges, and turns each step into { status, body }
// so lib/dashboard.mjs's routes stay thin.
//
// Nothing here logs. Credential ids, keys and challenges never go to the console, events or any file but the store.
// Adding a passkey needs a device session at most 10 minutes old: a stolen long-lived cookie must not be able to
// enrol its own key and keep signing in after the cookie is signed out. With one already stored, adding another or
// removing one also needs its Face ID: `confirm` (lib/dashboard.mjs passkeyConfirm) answers with a refusal, or nothing.
// The one other way out is for a lost phone, at the PC, with a Yes to Windows: lib/passkey-recover.mjs.
import crypto from 'node:crypto';
import path from 'node:path';
import { HOME, readJson, writeJson } from './home.mjs';
import * as webauthn from './webauthn.mjs';

export const FILE = path.join(HOME, 'passkeys.json');
export const CHALLENGE_MS = 2 * 60_000;
export const FRESH_SESSION_MS = 10 * 60_000;
const MAX_CHALLENGES = 200; // sign-in options are asked for before sign-in, so the map must not grow without end
const MAX_LABEL = 60;

const load = () => { const all = readJson(FILE, []); return Array.isArray(all) ? all.filter(p => p && typeof p.id === 'string' && typeof p.spki === 'string') : []; };
const save = all => writeJson(FILE, all);
// The enrolled passkeys with their public keys, for lib/owner-signatures.mjs (signed approvals). Never sent out.
export const stored = () => load();
const iso = ms => new Date(ms).toISOString();
const fail = (status, error) => ({ status, body: { error } });
const ok = body => ({ status: 200, body: { ok: true, ...body } });

// What Settings shows: never the public key.
export function list() {
  return load().map(({ id, label, created, lastUsed }) => ({ id, label, created: iso(created), lastUsed: lastUsed ? iso(lastUsed) : null }));
}

// challenge -> { kind, expires, session }. In memory only: a restart simply means "start again".
const challenges = new Map();
function issue(kind, session, now) {
  for (const [c, v] of challenges) if (v.expires <= now) challenges.delete(c);
  while (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value);
  const challenge = webauthn.newChallenge();
  challenges.set(challenge, { kind, expires: now + CHALLENGE_MS, session: session?.id || null });
  return challenge;
}
// Used once whatever happens next: a refused reply can't be retried with the same challenge.
function take(challenge, kind, now) {
  if (typeof challenge !== 'string') return null;
  const v = challenges.get(challenge);
  if (!v) return null;
  challenges.delete(challenge);
  return v.kind === kind && v.expires > now ? v : null;
}
const STALE = 'This Face ID request has expired or was already used. Start again from the dashboard.';

// The WebAuthn user handle: the same for every passkey on this dashboard (there is one user, the owner), not secret.
const userId = rpId => crypto.createHash('sha256').update(`atelier-owner:${rpId}`).digest().subarray(0, 16).toString('base64url');

// rp: { rpId, origin } of the dashboard's https address, or null when this request didn't come over it.
// session: the signed-in device ({ id, created }) or null.
export function options({ kind, rp, session }, now = Date.now()) {
  if (!rp) return fail(400, NO_HTTPS);
  if (kind !== 'register' && kind !== 'signin') return fail(400, 'Say whether this is for adding a passkey or signing in.');
  if (kind === 'register' && !session) return fail(401, 'Sign in first, then add Face ID on this device.');
  return { status: 200, body: { challenge: issue(kind, session, now), rpId: rp.rpId, credentialIds: load().map(p => p.id), userId: userId(rp.rpId) } };
}
const NO_HTTPS = 'Face ID works only at the dashboard\'s secure (https) address. Open that address on your phone, or sign in with your code.';

// confirm runs last, once everything else about the request is good, so the owner is never asked to sign for nothing. Its
// refusal is the one that keeps the challenge: the page signs, then sends the same request again.
export function register({ body, rp, session, confirm }, now = Date.now()) {
  if (!rp) return fail(400, NO_HTTPS);
  if (!session) return fail(401, 'Sign in first, then add Face ID on this device.');
  if (!(now - Number(session.created) <= FRESH_SESSION_MS)) {
    return fail(403, 'For safety, Face ID can only be added within 10 minutes of signing in. Sign out, sign in again with your code, then add it.');
  }
  const b = body && typeof body === 'object' ? body : {};
  const issued = take(b.challenge, 'register', now);
  if (!issued || issued.session !== session.id) return fail(400, STALE);
  const all = load();
  const r = webauthn.verifyRegistration({
    credential: { id: b.credentialId, response: { clientDataJSON: b.clientDataJSON, authenticatorData: b.authenticatorData, publicKey: b.publicKey } },
    rpId: rp.rpId, origin: rp.origin, challenge: b.challenge,
  });
  if (!r.ok) return fail(400, r.reason);
  if (all.some(p => p.id === r.credentialId)) return fail(409, 'This passkey is already added.');
  const refused = all.length ? confirm?.() : null;
  if (refused) { challenges.set(b.challenge, issued); return refused; }
  const label = (typeof b.label === 'string' ? b.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : '') || 'Passkey';
  all.push({ id: r.credentialId, spki: r.spki, label, created: now, lastUsed: null });
  save(all);
  return ok({ id: r.credentialId });
}

// On success the caller signs this device in (a new session, the same cookie as the code sign-in).
export function signin({ body, rp }, now = Date.now()) {
  if (!rp) return fail(400, NO_HTTPS);
  const b = body && typeof body === 'object' ? body : {};
  if (!take(b.challenge, 'signin', now)) return fail(400, STALE);
  const all = load();
  const stored = all.find(p => p.id === b.credentialId);
  if (!stored) return fail(400, 'This passkey isn\'t known here; sign in with your code and add it.');
  const r = webauthn.verifyAssertion({
    credential: { id: b.credentialId, response: { clientDataJSON: b.clientDataJSON, authenticatorData: b.authenticatorData, signature: b.signature } },
    stored: { credentialId: stored.id, spki: stored.spki }, rpId: rp.rpId, origin: rp.origin, challenge: b.challenge, now,
  });
  if (!r.ok) return fail(400, r.reason);
  stored.lastUsed = now;
  save(all);
  return ok({});
}

// Takes a passkey away with no Face ID of its own: only for a lost phone, after the owner's Yes to Windows
// (lib/passkey-recover.mjs). Everything else goes through remove() below. Its label, or null when already gone.
export function dropLost(id) {
  const all = load(), gone = all.find(p => p.id === id);
  if (!gone) return null;
  save(all.filter(p => p !== gone));
  return gone.label;
}

// Idempotent: removing one that is already gone is fine (a double tap, or two devices at once).
export function remove({ body, confirm }) {
  const id = body?.id;
  if (typeof id !== 'string' || !id) return fail(400, 'Say which passkey to remove.');
  const all = load();
  const rest = all.filter(p => p.id !== id);
  if (rest.length === all.length) return ok({});
  const refused = confirm?.(id);
  if (refused) return refused;
  save(rest);
  return ok({});
}
