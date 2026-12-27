# Audit, 20 Dec 2026: the owner path (Tuesday → Atelier → owner's phone)

Read-only code audit made before Tuesday gets a connector to Atelier. Line numbers are as of commit `f3a457c`. The suite passed, but **no test covers `assertOwner`, `asOwner`, dashboard sign-in or `/api/action`.**

## The headline
On one Windows account, **any agent with a shell can act as the owner today**. `assertOwner` slows an agent down; it doesn't stop one. Fix this before Tuesday (or anything else) is wired in.

## Findings, most serious first

1. **CRITICAL: the dashboard token is readable by every agent, and the session cookie is derived from it.**
   - The token is in `~/.atelier/dashboard-token` (dashboard.mjs:36–41). The cookie is `HMAC(token,'session')` (dashboard.mjs:46, 1159–1163). So any process can compute the cookie and `POST /api/action` with `x-atelier: 1`. That runs `owner.asOwner(act)`: gates, charter, criteria, pace, dials, and `ask-answer`, which runs a lead's `--run` command (dashboard.mjs:780).
   - The token is also printed at startup (dashboard.mjs:78), logged to `~/.atelier/dashboard.log` (bin:1022) and printed by `atelier open` (bin:1027). The lead's allowlist includes `atelier *`, so the lead can read it that way too.
   - **Fix:**
     - Sign each owner action with a factor no process on the PC holds. Best: a WebAuthn passkey on the iPhone (Face ID).
     - Otherwise, run agents under a separate Windows account.
     - Use random server-side sessions per device, never print or log the token, and have `atelier open` print it only to a real terminal.
2. **CRITICAL: `assertOwner` can be spoofed, and its state files can be written directly.**
   - owner.mjs:22 trusts TTY plus environment variables. An agent can open a hidden console without those variables, the same way `needsTerminal` does (bin:457–475).
   - Nothing stops shell writes to `projects/<alias>.json`, `criteria.json`, `asks.json` or `board/*.md`; guard.mjs:12–34 only checks Write/Edit paths and a few patterns.
   - A forged `ask-answered … APPROVED` line in `events.jsonl` wakes the lead, which acts on it (lead.md:93).
   - **Fix:** the same as 1, plus readers (tick, lead context, MCP) trust only signed owner records.
3. **HIGH: some CLI commands act for the owner, or widen an agent's powers, with no owner check.**
   - `gate reopen --quote` (bin:697–701) takes an unverified quote.
   - `holdout set` (bin:1177 → owner.mjs:155) has no guard and runs `rmSync` on any directory it's given.
   - `project setup|suite|runenv` (bin:616–670) set commands that later run.
   - `project role add --owns "**"` (bin:566) has no guard.
   - `atelier answer` writes "ANSWER from owner" for any caller (bin:318). Specialists are told to treat that as the owner's word (standing-orders.md:9).
   - **Fix:**
     - Guard `holdout set` and `gate reopen`, or make reopen a request.
     - Label CLI answers with the caller's role.
     - Show changes to `suite`/`setup`/`runenv`/roles in the Inbox.
4. **HIGH (phone): a stale deep link opens the wrong item.** app.js:1071 `L.find(...) || L[0]`. A link to an item that's already decided, or whose key changed, shows the first item instead, and one tap approves something else. **Fix:** an unknown key shows "Already decided or changed since this link was sent", with no buttons.
5. **HIGH: approvals aren't tied to what the owner saw.**
   - A gate merges the branch tip at click time (dashboard.mjs:1048, owner.mjs:75).
   - An ask runs whatever command is stored at click time (asks.mjs:109–126).
   - **Fix:** every queue item carries a `version` (commit SHA, a hash of the command, or `updated`), and the server rejects a mismatch.
6. **HIGH for Tuesday: agent-written text is a prompt-injection channel.** Ask titles and bodies, event messages, QUESTIONS.md, findings and rulings. **Fix:** the MCP returns structured fields with `author` (owner/lead/specialist/auditor/atelier) and marks free text as untrusted. Tuesday summarises and links; she never acts on Atelier text.
7. **MEDIUM: nothing notifies the owner.**
   - There's no Web Push and no service worker. The dashboard is plain http on the Tailscale IP, so iOS Web Push can't work.
   - **Fix:** `tailscale serve` for HTTPS, which also enables passkeys. Tuesday can be the notifier once there's a feed (8).
8. **MEDIUM: `events.jsonl` isn't a stable feed.**
   - About 35k lines and 5.4 MB, never rotated, with 70 types. Reads parse the whole file.
   - `id` mixes tasks, projects and `atelier`, and the meaning lives in regexes over free text. `answered` and `ask-answered` are ambiguous.
   - **Fix:** add `v`, `project`, `actor` and `key` to `emit`; a `read({afterOffset})` cursor; rotation.
9. **MEDIUM: there's no "what needs me" query outside the dashboard.** The Inbox comes from private functions (dashboard.mjs:287, 309–345, 421–501), and `atelier digest` doesn't match it. **Fix:** a `lib/inbox.mjs` with `queue()`/`summary()` and no server imports, used by the dashboard, `digest --json` and the MCP, with a test that they're equal.
10. **MEDIUM: "Decided today" undercounts.** `OWNER_EVENT` (dashboard.mjs:348–359) misses ask-answered, checklist decisions, answers, pace and dials. Fixed by the `actor` field from 8.
11. **MEDIUM: "total cost" means two things.** `metrics.status().metrics.cost` counts task runs only; `budget.total()` adds the lead and audits. Use `budget` everywhere, and rename or remove the metrics field.
12. **MEDIUM: sessions can't be revoked, and view signatures never expire.** One cookie serves every device, and the server accepts it forever. The `view:`/`ask:`/`round:` signatures are permanent per project (dashboard.mjs:674–676, 809, 824). **Fix:** server-side sessions per device with expiry and revocation; signatures per file with expiry. Tuesday's links are only `#/inbox/<key>` and carry no secret.
13. **LOW–MEDIUM (iOS):** links open in Safari, not the home-screen app. The two keep separate cookies, so the owner signs in twice.
14. **LOW: some writes aren't atomic** (owner.mjs:149, budget.mjs:47, screen.mjs:20, idle.mjs:66, auditor.mjs:183, dashboard.mjs:1053, usage.mjs:28). There are stray `limits.json.*.tmp` files in `~/.atelier`.
15. **LOW: ids aren't always validated** (dashboard.mjs:1063 → `runDir()` mkdirs; card.mjs:44). The MCP must validate `^[\w-]+$` and never call `runDir()` on a read.
16. **LOW:** `asOwner` is safe only because `act()` is synchronous. Keep it that way, and add a test.

## Found during the cleanup on 20 Dec
17. **MEDIUM: commits on the checkout branch are never pushed when it isn't the base.** In voice-assistant the base is `v2`, but the lead commits planning docs on `main`. sync.mjs pushes only the base, so `main` sat 130 commits ahead of GitHub with work that existed only on the PC. **Fix:** also push the checkout branch when it's simply ahead and hasn't diverged.
18. **LOW: cancelled tasks can leave real work uncommitted in their worktree.** Tidy correctly skips dirty worktrees, but nothing tells anyone. w9ew, h4j9, 7dr7, six tuesday-opt tasks and hm95 all held work. **Fix:** when a task is cancelled, commit what's left in its worktree before archiving it, as `commitIfDirty` already does after each iteration.

## What the MCP server needs
**Before Tuesday reads anything**
- [ ] `lib/inbox.mjs` (`queue()`, `summary()`), with a test that it matches the dashboard's `/api/overview.queue`.
- [ ] Each queue item has a `key`, a `version`, an `author` and an `href` (`#/inbox/<key>`).
- [ ] Events carry `v`, `project`, `actor` and `key`, with an offset cursor.
- [ ] Money comes from `budget.today`/`total`; counts come from `inbox.summary()`.

**What it must not import or expose.** It runs over stdio as a child of Tuesday, with no network listener.
- No imports of `dashboard.mjs` (its `token()` reads or creates the token, and it holds `act()`), `owner.mjs`, `runner.mjs`, `tick.mjs`, `sync`/`tidy`, `newproject`, or git writes.
- No `spawnDetached`, `ensureHome()`, `runDir()`, or `events.read({mark})`.
- No reads of `dashboard-token`, `dashboard.log`, projenv keys or `.credentials`, and no HTTP calls to `/api/*`.
- Validate every id against `^[\w-]+$` and every alias against `project.list()`.
- Read-only tools only. A "note to the lead" tool would be an owner action, because the lead obeys `owner-note`. Don't add one until owner actions are signed.
- Mark agent-written text as untrusted.

**Phone flow**
- [ ] The stale-link fix (4), version checks (5), per-device sessions (12), HTTPS via `tailscale serve`, and passkey-signed owner actions (1–2).
- [ ] Tests for `assertOwner`, `/api/action` auth and the header check, and the stale-link behaviour.

## Where it stands (2026-12-27)

Judged from the code and tests on this date. The findings above are unchanged. "Closed by the agents' account" means that only running agents under their own Windows account (`docs/agent-account.md`) closes it: it protects nothing until the owner has switched that on.

1. **Closed by the agents' account.** Sessions are now random and per device, the key is not printed at startup, `atelier open` shows it only in a real terminal, and risky decisions take Face ID once a passkey is added. The key is still a plain file that any program running as the owner can read and sign in with, and it is never changed. A sign-in without Face ID still covers the everyday decisions (for example checklist rounds and lines, screen requests, rulings, budgets).
2. **Closed by the agents' account.** `assertOwner` still trusts a terminal and environment variables (it does refuse the agent account), the state files can still be written by the same user, and no reader checks signed owner records. The watch says "OWNER DECIDED" only for events recorded as the owner's, which a forged line can also claim.
3. **Fixed.** Reopening a gate, the hidden tests, and changes to setup, test, run settings and roles wait for the owner; CLI answers carry the caller's role. Not in the original list: `atelier ruling <project> add` still has no owner check.
4. **Fixed.** An unknown or decided link shows the notice with no buttons, and stays there through refreshes.
5. **Left in part.** Every action in `NEEDS_VERSION` (lib/dashboard.mjs) is refused without the version the owner saw: answers, plan and charter approval, findings, the dials, the Face ID window, gates, criteria, screen requests, rounds, lines, holdouts, run changes, the agent account and sign-in, and the lead and Claude app fixes. A command ask checks its version in `asks.answer` (lib/asks.mjs). Not covered: pace, agent limits, rulings, charter saves (which check their base instead) and the passkey actions; none of them is an Inbox decision with a version.
6. **Fixed.** The connector marks agent-written text as untrusted, a task's role and pull request included.
7. **Left.** There are still no phone notifications: a new feature, for the owner to choose.
8. **Left in part.** Events carry their version, project, actor and key, with an offset cursor and rotation. Types are still loose ("answered" and "ask-answered"), some meaning is still read from the message text, and full-history reads still read every file. Nothing depends on the rest.
9. **Fixed.** One queue (`lib/inbox.mjs`) serves the dashboard, the digest and the connector, with a test that they agree.
10. **Fixed.** "Decided today" counts the owner's decisions, now including the lead model, agents at once, the Face ID window and the agent account.
11. **Fixed.** Project cost is one meter (`budget.total`), the lead's share counts audits and unfinished tasks, and the journal says its totals are task runs. A checklist round's money reads "so far on its tasks" (`roundFacts`, dashboard/app.js), summed from those tasks' cost (`roundView`, lib/inbox.mjs).
12. **Fixed.** Sessions are per device, expire and can be ended, and file links expire within a day. Links are signed per task or project rather than per file (left: nothing depends on it), and ending a device does not cancel links it already holds.
13. **Left.** Links still open in Safari, which signs in separately: a new feature, for the owner to choose. A pairing code and Face ID sign-in make the second sign-in quicker.
14. **Left in part.** Every write this finding names now goes to a temporary file first. Other modules still write some shared files directly, among them the hidden-test store (`lib/owner.mjs`), the model limits, pass cache, Claude app state and lead restart logs, and several small marker files in `bin/atelier.mjs`. A process stopped mid-write can still leave a `.tmp` file behind.
15. **Fixed.** An id that could be a path is refused before it reaches the file system, and reading a task creates no folder.
16. **Fixed.** `asOwner` refuses an action that returns a promise, with a test.
17. **Fixed.** A checkout branch that is simply ahead is pushed, in projects where Atelier merges by itself.
18. **Fixed.** Cancelling a task commits what is left in its folder; if that fails, the folder is kept and an event says so.
