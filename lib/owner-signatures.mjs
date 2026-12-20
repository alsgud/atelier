// Face ID on each risky approval: R-23 stage 3 (atelier/research/owner-action-protection.md, "Stage 3"). A device
// session is a cookie, and any process on this PC that can read a cookie or the key file can use it. So the decisions
// that change what the team builds or runs (gates, merges, the charter, criteria, plans, asks that run a command) need
// a fresh passkey signature from the owner's phone over exactly that item at exactly the version they saw: the
// challenge is lib/webauthn.mjs's actionChallenge over { action, alias, key, version, nonce, expires }, and the server
// recomputes it from the item as it is now, so a signature for another item, or for an item that has since changed,
// checks out against nothing.
//
// Each accepted signature is appended to ~/.atelier/owner-signatures.jsonl (authData, clientDataJSON, signature and
// credential id, everything needed to verify it again later against the passkey's public key) before the dashboard
// acts on it. Readers verifying those records wait for the agent account (C-21), which keeps agents from writing here.
//
// Until the owner has added a passkey, risky actions still work on the session (so the owner is never locked out);
// lib/dashboard.mjs then says so in the reply. Nothing here logs: challenges and signatures go only to the record.
//
// On the wire (for the page):
//   1. POST /api/action as today. A risky one with no signature gets 403 { error, code: 'needs-face-id',
//      signWith: { action, alias, key, version } }: the item exactly as the server will check it.
//   2. POST /api/passkey/options { kind: 'action', ...signWith } -> { challenge, rpId, credentialIds, expires }.
//   3. navigator.credentials.get() with that challenge, then POST /api/action again with the same body plus
//      faceId: { challenge, credentialId, clientDataJSON, authenticatorData, signature } (base64url, as for sign-in).
//   Refusals: 403 code 'face-id-stale' (used, expired, other device), 'face-id-other' (signed a different item),
//   'face-id-unknown', 'face-id-refused' (bad signature), 'needs-face-id' (none, or not over https); 409 'changed'
//   (the item changed after it was signed). Each carries signWith, so the page can ask again at once.
//   Without any passkey: 200 { ok, result, needsPasskey: true, notice } (done on the session alone).
//   Which actions are risky: signedItem() in lib/dashboard.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './home.mjs';
import * as webauthn from './webauthn.mjs';
import * as passkeys from './passkeys.mjs';

export const FILE = path.join(HOME, 'owner-signatures.jsonl');
export const CHALLENGE_MS = 2 * 60_000;
const MAX_CHALLENGES = 200;

const fail = (status, error, code) => ({ ok: false, status, body: { error, ...(code && { code }) } });
const field = v => v === null || (typeof v === 'string' && v.length <= 400) || Number.isFinite(v);
const sameItem = (a, b) => ['action', 'alias', 'key'].every(k => String(a[k]) === String(b[k]));

export const enrolled = () => passkeys.stored().length > 0;

// challenge -> { action, alias, key, version, nonce, expires, session }. In memory: a restart means "confirm again".
const challenges = new Map();

// The page asks for this once it knows which item the owner is confirming: the fields come from the refusal the
// dashboard sent (signWith) or from the item itself. rp: the dashboard's https address this request came in by.
export function options({ item, rp, session }, now = Date.now()) {
  if (!rp) return fail(400, 'Face ID works only at the dashboard\'s secure (https) address. Open that address on your phone to confirm this.');
  if (!session) return fail(401, 'Sign in first, then confirm with Face ID.');
  const it = item && typeof item === 'object' ? item : {};
  if (!['action', 'alias', 'key', 'version'].every(k => field(it[k])) || !it.action) {
    return fail(400, 'Say which decision this Face ID is for. Reload the page and try again.');
  }
  for (const [c, v] of challenges) if (v.expires <= now) challenges.delete(c);
  while (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value);
  const signed = { action: it.action, alias: it.alias, key: it.key, version: it.version, nonce: webauthn.newChallenge(), expires: now + CHALLENGE_MS };
  const challenge = webauthn.actionChallenge(signed);
  challenges.set(challenge, { ...signed, session: session.id });
  const stored = passkeys.stored();
  return { ok: true, status: 200, body: { challenge, rpId: rp.rpId, credentialIds: stored.map(p => p.id), expires: new Date(signed.expires).toISOString() } };
}

// item: { action, alias, key, version } as the server sees the item now (never the page's word for it).
// assertion: get()'s reply { challenge, credentialId, clientDataJSON, authenticatorData, signature }.
// -> { ok: true, record } | { ok: false, status, body: { error, code } }. The challenge is used up either way.
export function verify({ item, assertion, rp, session }, now = Date.now()) {
  const a = assertion && typeof assertion === 'object' ? assertion : null;
  if (!rp) return fail(403, 'Face ID works only at the dashboard\'s secure (https) address. Open that address on your phone to confirm this.', 'needs-face-id');
  if (!a) return fail(403, 'This needs Face ID: confirm it on your phone.', 'needs-face-id');
  const issued = typeof a.challenge === 'string' ? challenges.get(a.challenge) : undefined;
  if (!issued) return fail(403, 'This Face ID confirmation was already used or is unknown here. Confirm again.', 'face-id-stale');
  challenges.delete(a.challenge);
  if (issued.session !== session?.id) return fail(403, 'This Face ID confirmation was started on another device. Confirm again here.', 'face-id-stale');
  if (issued.expires <= now) return fail(403, 'This Face ID confirmation has expired (they last 2 minutes). Confirm again.', 'face-id-stale');
  if (!sameItem(issued, item)) return fail(403, 'This Face ID was for a different item, so nothing was done. Confirm this one.', 'face-id-other');
  if (String(issued.version) !== String(item.version)) {
    return fail(409, 'This item changed after you confirmed it, so nothing was done. Look at it again and confirm the new version.', 'changed');
  }
  const stored = passkeys.stored().find(p => p.id === a.credentialId);
  if (!stored) return fail(403, 'This passkey isn\'t known here. Use the Face ID you added in Settings.', 'face-id-unknown');
  // Recomputed from the server's own view of the item: the version is the item's current one, not the page's.
  const signed = { action: item.action, alias: item.alias, key: item.key, version: item.version, nonce: issued.nonce, expires: issued.expires };
  const r = webauthn.verifyAssertion({
    credential: { id: a.credentialId, response: { clientDataJSON: a.clientDataJSON, authenticatorData: a.authenticatorData, signature: a.signature } },
    stored: { credentialId: stored.id, spki: stored.spki }, rpId: rp.rpId, origin: rp.origin, action: signed, now,
  });
  if (!r.ok) return fail(403, r.reason, 'face-id-refused');
  return { ok: true, record: { ...signed, authData: a.authenticatorData, clientDataJSON: a.clientDataJSON, signature: a.signature, credentialId: stored.id, rpId: rp.rpId, origin: rp.origin, at: new Date(now).toISOString() } };
}

// Appended before the action runs: if this write fails, the action doesn't happen.
export function append(record) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.appendFileSync(FILE, JSON.stringify(record) + '\n');
}

export function records() {
  if (!fs.existsSync(FILE)) return [];
  return fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
