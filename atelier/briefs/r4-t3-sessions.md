# T3 (C-15): the owner's sign-in stays private

Read atelier/briefs/r4-common.md first. Audit findings 1 (the token part), 12, 7. Builds on T1 and T2.

## What changes for the owner
The sign-in key is never printed or written to a log. Each device (PC, iPhone app, Safari) gets its own session that expires and can be ended from Settings. The phone reaches the dashboard over HTTPS through Tailscale.

## Build
1. Stop printing the token at dashboard startup and logging it to dashboard.log; `atelier open` prints the sign-in link only when stdout is a real terminal (not to an agent shell); everything else says how to open it.
2. Sessions: the cookie is a random per-device session id stored server-side (hashed), with expiry and a device label; **no longer derived from the token**. Sign-in with the token creates a session. Settings lists sessions with "Sign out this device" and "Sign out everywhere else". Existing signed-in devices sign in once more after the change: say so on the sign-in page.
3. View/ask/round signatures: per file, with expiry (12).
4. HTTPS via `tailscale serve`: a script under atelier/scripts/ that sets it up idempotently (safe to run twice, no prompts) and prints the https address; dry-run it (or run with a harmless status flag) in your worktree and paste the output. The lead sends it to the owner as a one-tap run. The dashboard must work at that https address (secure cookie when served over https).
5. Tests: no token in startup output or log; session create/expire/revoke; old token-derived cookie refused; signatures expire.

## Proof
Test output; headless screenshots of sign-in and the Settings sessions list (390 and 1440 dark); the tailscale script's dry-run output.

## Out of scope
Passkeys or a separate Windows account (next round, the owner's pick from C-16).
