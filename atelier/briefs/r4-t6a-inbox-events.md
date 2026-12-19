# T6a (C-18 foundation): one "what needs me" module and a stable event feed

Read atelier/briefs/r4-common.md first. Audit findings 8, 9, 10, 11 and the "What the MCP server needs → Before Tuesday reads anything" list. Builds on T1 (queue items already carry `version`).

## What changes for the owner
Tuesday, the dashboard and `atelier digest` all agree on what's waiting for the owner, and "Decided today" counts every decision.

## Build
1. `lib/inbox.mjs` with `queue()` and `summary()`, moved out of lib/dashboard.mjs's private queue builders, **with no server imports** (it must not import dashboard.mjs or owner.mjs, must not read the token, must not write). dashboard.mjs uses it. Each item: `key`, `version`, `author` (owner/lead/specialist/auditor/atelier), `href` = `#/inbox/<key>`, plus the plain fields shown today.
2. `atelier digest --json` uses it.
3. Test: `inbox.queue()` equals `/api/overview`'s queue on a fixture home.
4. `events.emit` adds `v`, `project`, `actor`, `key`; `events.read({ afterOffset })` returns events plus the next offset (read-only, no marking); rotation when the file passes a size limit (keep readers working across rotation). Keep old lines readable.
5. "Decided today" (OWNER_EVENT) uses `actor === 'owner'` so ask answers, checklist decisions, answers, pace and dials count (10).
6. (11) Use `budget` for total cost everywhere; rename or remove the misleading metrics cost field.

## Proof
Test output, and a run log of `atelier digest --json` on the real ~/.atelier (read-only) showing the same count as the dashboard's Inbox.

## Out of scope
The MCP server itself (T6b). Any visual change.
