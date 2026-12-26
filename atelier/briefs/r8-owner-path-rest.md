# What is left of the 20 December audit (owner path)

The owner, 27 Dec 2026, about `docs/audit-2026-12-20-owner-path.md`: "This needs to be addressed." Finding numbers below are that document's. A read of today's code on 27 Dec found most of it done and this left. Line numbers are from that day: find the code again.

Findings 1 and 2 at their core (an agent running as the owner's own Windows user can read the key and write state files) are closed by the agents' own Windows account, not by code here. The owner switches that on. Everything below is wrong with or without it.

## Rules for every piece
- First reproduce each fault with a test that fails, in a temporary ATELIER_HOME. If it doesn't reproduce, say so in PROGRESS.md and leave the code alone.
- Never open or print the real dashboard-token, sessions.json, passkeys.json or `.credentials`, and never touch the real `~/.atelier`.
- Builders and reviewers alike: never run the dashboard on a copy of the real board or projects, and never press a decision button on anything but made-up projects. A stub in the browser is not protection (see point 10).
- Don't make Face ID nag: the existing window (one check covers a while on that device) applies to every new signed action, except where it says otherwise.
- Nothing weaker than today: no test's assertion loosened, no check removed.
- Size the work to what is asked. The rounds and hours on the card are a safety stop, not a target.

## Piece 1: the server (backend)
Files: `lib/dashboard.mjs`, `lib/owner.mjs`, `lib/owner-signatures.mjs`, `lib/passkeys.mjs`, `lib/asks.mjs`, `lib/home.mjs`, `lib/card.mjs`, `bin/atelier.mjs`, `test/owner-path.test.mjs`, `test/owner-signatures.test.mjs`, `test/passkeys.test.mjs`, `test/owner-path-rest.test.mjs`.
1. **Face ID for the risky actions that miss it** (`signedItem`): approving a holdout; the dials that hand power away (`ownerGates`, `trust`, `autonomy`). Not the everyday ones: budgets, pace, reporting, lead model, answers, checklist reviews.
2. **Removing a passkey** needs Face ID when one is stored, never covered by the window. It answers an unsigned request the same way `/api/action` does, with `signWith`, so the page can reuse its flow. Item: `{ action: 'passkey-remove', alias: '', key: 'passkey:<id>', version: null }`.
3. **Enrolling a passkey:** try, in a test, whether a local program holding a session can enrol its own software key by sending the forwarded headers itself. If it can, adding a second passkey must need Face ID with one already stored (`action: 'passkey-add'`, `key: 'passkey:add'`, same `signWith` answer). The first enrolment stays as it is.
4. **An Inbox decision must carry the version the owner saw** (5): the actions `versionNow` knows are refused without one, with a plain sentence saying to reload. First check what every caller in `dashboard/app.js` sends, Settings included; where a caller has no version to send, leave that action as it is and list it in PROGRESS.md for the lead.
5. `atelier gate approve --merge` in the CLI takes the branch tip: make it take the commit under review, as the dashboard does.
6. **Forged news** (2): the watch prints "OWNER DECIDED" for an owner-type event with no recorded actor. Print it only when the event's actor is the owner, or Atelier itself reporting an approved command's result. Check that every real owner decision records its actor first, or leads will miss decisions.
7. An approved ask that runs a command is recorded as the owner's decision (10), so "Decided today" counts it. Also record the lead model, agents at once, agent account and Face ID window changes, if they aren't.
8. **Ids** (15): `runDir()` and `cardPath()` refuse an id that isn't `^[\w-]+$`; `/api/action` refuses a bad `id` or `project` before anything uses it; `taskDetail` never creates a folder on a read. Some real ids may hold other characters (audit and lead folders): check before you tighten.
9. The plain writes in `lib/owner.mjs` and `lib/dashboard.mjs` go through a temp file and `renameRetry` (14).
10. **Do this one first (added 27 Dec, so there are ten points, whatever the card says): a copy of the owner's data can never act on the real world.** On 27 Dec at 08:59 a reviewer ran the dashboard on a copy of the real board and projects in a temporary ATELIER_HOME and pressed Approve. The browser stub missed the send the page makes as it closes, and `runApproved` ran the owner's real command: it pushed realmillion's test site without their approval (A-225). A rule in the lessons file already forbade it and didn't stop it, so the code must. Suggested: an ask that carries a command records the home it was made in, and `runApproved` refuses, in plain words, when that isn't the home it is running from. Older asks have no record: run those only from the real default home. Real approvals, and tests that make their own asks in a temporary home, keep working. Then check the other decisions that reach outside the home (approving a merge or a gate, pushing, starting a lead) from a copied home, and close the ones that would act on a real repo. Tests use made-up projects and a harmless command that writes a marker file, never a copy of the real data.

## Piece 2: the page (frontend)
Files: `dashboard/app.js`, `test/ui-stale-link.test.mjs`.
1. **A stale link still ends on the wrong item** (4). The first draw shows "Already decided, or changed since this link was sent", but the next refresh (every 15 s, or on coming back to the tab) appears to swap in the first waiting item with live buttons: `sync()` clears the unknown key, `show()` doesn't put it back during a refresh, and `inboxPick(L, null)` returns the first item. The first step is a test that fails on a refresh after the notice. Then: the notice stays until the owner picks something. Decisions made in the normal flow still move on to the next item as today.
2. **Removing or adding a passkey** in Settings: when the server answers with `signWith`, use the same Face ID flow as other signed actions. The contract is points 2 and 3 of piece 1; build to it, whichever lands first.
Proof: a recording at 390 and 1440 of a stale link staying put through three refreshes.

## Piece 3: tidying up (backend, after 1 and 2)
Files: `lib/journal.mjs`, `lib/effectiveness.mjs`, `lib/inbox.mjs`, `lib/budget.mjs`, `lib/screen.mjs`, `lib/idle.mjs`, `lib/auditor.mjs`, `lib/decisions.mjs`, `lib/projenv.mjs`, `lib/mcp.mjs`, `test/audit-tidy.test.mjs`, `docs/audit-2026-12-20-owner-path.md`.
1. One meaning of cost (11): what `lib/journal.mjs` calls "in all" and the lead's share in `lib/effectiveness.mjs` include the lead and audits (`budget.total`), or say plainly that they are task runs only. The round's "so far" in `lib/inbox.mjs` is task runs: say so in its words.
2. The remaining plain writes of shared state in these files go through a temp file and `renameRetry` (14).
3. `role` and `pr` in the connector's answers are marked as untrusted text like the rest.
   Also in `lib/inbox.mjs`: "Decided today" lists the owner's changes to the lead model, agents at once, the Face ID window and the agent account, which are already recorded as the owner's (left over from piece 1, point 7).
4. In the audit document, add a section "Where it stands" with the date and one line per finding: fixed, closed by the agents' account, or left and why. Judge from the code and tests as they are then. Don't change the original findings.

## Left out, with the reason
- Notifications on the phone (7) and links opening in Safari (13): new features, not faults in what exists. For the owner to choose on a later round.
- The rest of the event feed (8), and file links signed per task rather than per file (12): they expire within a day and nothing depends on the rest.
