# T2 (C-14): agents can't speak as the owner, change hidden tests or reopen gates

Read atelier/briefs/r4-common.md first. Audit finding 3. Builds on T1 (its tests for assertOwner exist; extend them).

## What changes for the owner
No agent can reopen an approved gate, replace the hidden tests, or have its answer read as the owner's word. Any change to how tasks run (suite, setup, run settings, roles) shows up in the owner's Inbox as a plain line they can see.

## Build
1. `holdout set` (bin → owner.mjs): guard with `assertOwner`, and never `rmSync` anything outside the holdout store; validate the source path.
2. `gate reopen --quote`: from a non-owner it becomes a request (like `gate ... request`) that reaches the owner; only the owner reopens.
3. `atelier answer`: label the answer with the caller's real role (from ATELIER_TASK/role, lead, or owner via assertOwner), e.g. ANSWER from the lead. Only an owner-context answer may say "from owner". Update `prompts/standing-orders.md` so specialists trust "from owner" only, and treat lead answers as the lead's.
4. `project suite|setup|runenv` and `project role add|remove`: keep them usable by the lead, but each change emits an event the Inbox shows as an informational line (what changed, old → new, who), so the owner sees it. Put the Inbox side through the queue builder in lib/dashboard.mjs (or lib/inbox.mjs if T6a has landed; coordinate via the card's progress note).
5. Tests: each of the above from a non-owner context.

## Proof
Test output; a run log showing each command refused or labelled; one headless screenshot of the Inbox line for a suite change (390 dark).

## Out of scope
Passkeys and accounts (next round). Token and sessions (T3).
