# Passkey sign-in: the contract between server and page (round 5, C-19)

Owner tested on their iPhone 2026-12-20 (A-45): Register and Sign in on the trial page "worked".
Builds on lib/webauthn.mjs (vg3e) and the trial at atelier/scripts/passkey-trial.mjs (nwbx), which already does the
browser half end to end — reuse its page code.

## Where
- RP ID = the dashboard's https host from `tailscale serve` (the same detection the phone pairing and `atelier mcp` use;
  today desktop-3ibmd8i.tail5bd6c8.ts.net). Origin = `https://<host>:<https port>` (4443 today). On plain http or
  127.0.0.1 there is no passkey: the page shows the existing sign-in only.
- Credentials: `~/.atelier/passkeys.json` via writeJson: `[{id, spki, label, created, lastUsed}]`. Never logged.

## Endpoints (all POST, all need the X-Atelier header, JSON in and out, plain-English `error` on failure)
1. `/api/passkey/options` `{kind: "register"|"signin"}` → `{challenge, rpId, credentialIds: [...], userId}`.
   Challenges are one-use and expire in 2 minutes. `register` needs a signed-in device session.
2. `/api/passkey/register` `{challenge, credentialId, clientDataJSON, authenticatorData, publicKey, label}` →
   `{ok, id}`. Needs a signed-in device session **and** that session must be at most 10 minutes old (signed in just
   now with the device code or the key), so a stolen long-lived cookie can't add a passkey.
3. `/api/passkey/signin` `{challenge, credentialId, clientDataJSON, authenticatorData, signature}` → sets the same
   per-device session cookie the round-4 sign-in sets (Secure, HttpOnly, SameSite=Strict), `{ok}`.
4. `/api/passkey/remove` `{id}` → `{ok}` (signed-in session).
- GET `/api/overview` (or the existing settings payload) gains `passkeys: [{id, label, created, lastUsed}]` and
  `passkeyAvailable: true|false` (true only on the https origin).

## Page
- Sign-in page: on the https origin, a primary "Sign in with Face ID" button calling `navigator.credentials.get()`
  straight from the tap (no awaits before it except the options fetch made on page load). The device-code / key
  sign-in stays below as the fallback.
- Settings > Devices: "Add Face ID on this device" (calls create(): ES256, attestation none, userVerification
  required, residentKey preferred), a list of passkeys with label, added and last used, and Remove.
- Plain words on every failure ("Face ID was cancelled", "This passkey isn't known here; sign in with your code and add it").

## Out of scope (C-20, later)
Signing each risky approval. Turning the key fallback off.
