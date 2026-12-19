# T1 (C-13): a stale phone link says so; an approval only does what the owner saw

Read atelier/briefs/r4-common.md first. Audit findings 4 and 5, and 16.

## What changes for the owner
A link to an Inbox item that's already decided (or changed) opens a calm "Already decided, or changed since this link was sent" card with no buttons, never a different item. And approving something does exactly what was on screen: if the branch, command or text changed after the page loaded, the server refuses and the page shows the fresh version to look at again.

## Build
1. Stale deep link (4): `dashboard/app.js` around the `L.find(...) || L[0]` fallback (was :1071). An unknown key renders the notice, no decision buttons. Normal navigation to the Inbox without a key still shows the first item.
2. Versions (5): every queue item the server builds carries a `version`:
   - gate merges: the branch tip commit SHA shown;
   - asks with `--run`: a hash of command + cwd + shell;
   - everything else: a hash of the fields the owner sees, or its `updated` stamp.
   The client sends the version with each decision POST; `/api/action` rejects a mismatch with a plain message ("This changed since you opened it. Here's the new version.") and does nothing. Gate merge must merge the SHA that was approved, not the tip at click time (owner.mjs gate path). Ask --run executes the stored command only if its hash matches (lib/asks.mjs).
3. Keep `act()` synchronous (16) and add a test that says why.
4. Tests (none exist today): `assertOwner` refusal from a non-owner context; `/api/action` without the session cookie → 401/403; without `x-atelier` header → refused; version mismatch → refused and nothing changed; stale key → notice, no buttons (headless or a unit test of the render function).

## Proof
Headless screenshots at 390 and 1440 dark: the stale-link notice, and the "changed since you opened it" refusal. Test output.

## Out of scope
Sessions, token handling, HTTPS (T3). CLI guards (T2). No visual redesign (redesign is parked): reuse existing components and tokens.
