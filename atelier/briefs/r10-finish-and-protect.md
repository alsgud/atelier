# Round 10: finish and protect what is in use (C-71 to C-74)

Approved by the owner 28 Dec 2026, about $45. Each task does one numbered piece. Read "For every piece", then your own piece. Nothing here is a redesign.

## For every piece
- `atelier/TASTE.md` and the rulings hold. User-facing words are plain English, with a next step.
- Made-up projects in a temporary ATELIER_HOME with ATELIER_NO_TICK=1, **set before anything that reaches `lib/home.mjs` is imported** (use dynamic imports). Never the real home. Nothing that decides is ever pressed on a copy of real data. One headless browser at a time, no window on the owner's screen; close all you start.
- The live install runs from the main checkout: a fault in `lib/home.mjs`, `lib/runner.mjs` or `lib/tick.mjs` stops every project. Prefer the smallest change, and fail safe.
- Line numbers below are from 28 Dec and may have moved. Check first whether a fault still exists: some may be fixed already. If so, prove it with a test and say so, don't rebuild it.
- Don't run the full suite yourself; the runner does. The brief lists the files. If another file is truly needed, say so in a request at once, not at the end.
- PROGRESS.md says whether the dashboard needs a restart, and what was not tried.

## Piece 1: tests can't touch the real Atelier (C-74, backend)
Incident, 28 Dec: a new test imported `lib/home.mjs` before setting ATELIER_HOME, so it wrote a made-up project and a sign-in into the owner's `~/.atelier`. On 22 Dec, 34 of 38 saved devices had been used once: test and screenshot runs.
- In a test run (`NODE_TEST_CONTEXT` is set in every process `node --test` starts, and its children inherit it) `lib/home.mjs` never resolves to the owner's own home. With no ATELIER_HOME it uses a fresh throwaway folder under the temp folder; if ATELIER_HOME names the owner's own home, it stops with a plain error. About 16 test files set no ATELIER_HOME today: they must go on passing unedited (several belong to frontend).
- The same for a script an agent runs with plain `node` (an agent's shell has ATELIER_TASK set), such as a screenshot tool: only Atelier's own CLI may use the real home there. Look at how the runner, the hooks, the leads, the watch and the auditor start before choosing the rule, and test that each still gets the real home. If no rule is safe for all of them, leave this point out and say why.
- An agent's shell can't start a dashboard on the owner's own home, whichever checkout it runs from. Read who legitimately starts it first (the owner, `atelier/scripts/restart-dashboard.ps1` from an approval).
- Saved devices: read `sessions` in `lib/dashboard.mjs` and what `test/unused-devices.test.mjs` already covers. Close what is left: a sign-in made by a headless browser or never used again must not stay in the owner's list. Never end the owner's own devices.
- Files: `lib/home.mjs`, `lib/dashboard.mjs`, `bin/atelier.mjs`, `test/test-home.test.mjs` (new), `test/sessions.test.mjs`, `test/unused-devices.test.mjs`.

## Piece 2: what is approved is exactly what was on screen (C-72, backend)
Left over from d35v. `lib/versions.mjs` leaves out things the owner sees, so a press made before the page hears of the change is accepted.
- Add what is missing: `criterion` (proof notes and files, which the Inbox shows as `proof`), `finding` (reversibility), `gate` (the document's text when it is already on main), `plan` (the default budget shown when the card has none, and the wording of the outcomes it names), `runChange` (role), `dial` (the value it would change to).
- Attached files count by name only today, in `ask`, `line` and proof: a picture swapped under the same name must change the version. Use size and modified time, as `pictureSeen` does, not a hash of the content: the queue is rebuilt often and recordings are large (R-4). Measure the queue build before and after on made-up data of real size.
- Taking the lead's charter draft from the Inbox sends `charter-save` with no `base` (`dashboard/app.js`, about line 1134), so it could overwrite a charter written meanwhile. Send the base, and refuse on the server without the right one.
- The page and the server must work out the same version for the same item: both the queue in `lib/inbox.mjs` and `versionNow` in `lib/dashboard.mjs`. `lib/versions.mjs` must never import owner, dashboard or runner.
- Done means, for each field above: a test that changes it after the page was drawn, then a press that is refused and changes nothing; and one that an unchanged item still goes through. The existing `ui-*` version tests pass unedited.
- Files: `lib/versions.mjs`, `lib/inbox.mjs`, `lib/dashboard.mjs`, `lib/owner.mjs`, `lib/asks.mjs`, `lib/checklist.mjs`, `dashboard/app.js`, `test/versions.test.mjs`, `test/inbox.test.mjs`, `test/mcp.test.mjs`, `test/owner-path.test.mjs`, `test/owner-path-rest.test.mjs`, `test/owner-signatures.test.mjs`, `test/checklist-dates.test.mjs`, `test/cancel-dashboard.test.mjs`.

## Piece 3: work never sits stuck unseen (C-73, backend)
1. **A reused process number.** Windows gives a dead program's number to another one. `lockHolder` in `lib/runner.mjs` then sees a live holder for up to 2 hours, and a card's own `pid` has no limit at all, so a task stays "running" with nobody on it (`tick()`, about line 62). `superviseLeads` (about line 394) and its neighbours trust `lead.pid` the same way, so a crashed lead isn't restarted. `lib/tick.mjs` already knows how to tell a lead's process by its command line (about line 40), and `listProcesses` in `lib/reap.mjs` gives start times and command lines.
   - Asking Windows for its processes is slow: do it only when something looks wrong (an old heartbeat or lock), at most once per pass, never in a read the owner waits for.
   - **Fail safe:** if Windows can't answer, behave as today. Never start a second runner for a live task, and never end a process that isn't proven to be ours.
2. **A cancelled task stays cancelled, and a task made to come after another waits for it.** Much of this was fixed in December (`cards.queue`, `heldBy`, `test/cancel-stays.test.mjs`). Go through every way back into the queue (resume, answer, extend, closing a request, a dead runner, a dependency that is paused) and add a test for any that isn't covered; fix only what fails.
3. **A lead's watch keeps its lock.** An older watch's exit handler can delete `watch.lock` just after the newer one wrote its number (`bin/atelier.mjs`, `watchCmd`, about line 1762), and a missing lock is never written again. The watch takes a missing lock back. Two watches must still never both survive.
4. **An approved command cut off by a dashboard restart** says "running" for ever (A-99, still so today). When the dashboard starts, an ask whose run was left "running" by an earlier dashboard is marked as result unknown, in plain words, and the lead is told once. It is never run again by itself. Mind that a restart asked for from the Inbox finishes its own record first.
- Files: `lib/runner.mjs`, `lib/tick.mjs`, `lib/reap.mjs`, `lib/home.mjs`, `lib/idle.mjs`, `lib/card.mjs`, `lib/asks.mjs`, `lib/dashboard.mjs`, `bin/atelier.mjs`, `test/stuck-work.test.mjs` (new), `test/cancel-stays.test.mjs`, `test/one-runner.test.mjs`, `test/one-watch.test.mjs`, `test/tick.test.mjs`, `test/reap.test.mjs`, `test/restart-leads.test.mjs`, `test/errored-lead.test.mjs`.

## Piece 4: picture notes, behind the scenes (C-71, backend, after piece 2)
The contract for piece 5. Also read `atelier/briefs/r9-areas-notes.md` (the note's shape, and "Added by" sections).
- `inbox.queue()` gains `kind: 'picture-note'`, one item per note in state `changed`, priority 1, author `lead`: `{ id, area, areaName, text, thread, spot, before, after, at, picture, version }`. `before` and `after` are signed addresses made with the signer the dashboard hands in, or null. `version` is the note's own version, the one `picture-note-again` and `picture-note-close` already check. It leaves the queue when the note is closed or sent back.
- `lib/inbox.mjs` must not load `lib/owner.mjs`, and `lib/picture-notes.mjs` does load it: read the store in a way that keeps that rule (its test checks), with one place that works out the note's version.
- It counts in the queue's totals and "Decided today" in plain words, and the read-only connector names it in one plain sentence with a link, as other kinds.
- The event the lead sends with `changed` stays as it is; the Inbox item is what tells the owner.
- **Pictures on a task's page.** `GET /api/picture-notes/<alias>?picture=p:<task>:<file>` and `picture-note` also accept a picture from the proof of one of this project's own tasks when the map doesn't list it. `area` is then the subject the task is under, or `''` when it has none, and everything that shows an area's name copes with that. Only files inside that task's own proof, by name, never a path; the checks on what was seen and on links stay.
- Done means: tests for each state entering and leaving the queue, an old version refused, a picture of another project's task refused, a name with a path in it refused.
- Files: `lib/inbox.mjs`, `lib/versions.mjs`, `lib/picture-notes.mjs`, `lib/dashboard.mjs`, `lib/mcp.mjs`, `lib/project-map.mjs`, `lib/ingest.mjs`, `lib/view.mjs`, `test/picture-notes.test.mjs`, `test/inbox.test.mjs`, `test/mcp.test.mjs`, `test/area-commands.test.mjs`.
- If anything has to differ from this, write it in PROGRESS.md under "Contract", for piece 5.

## Piece 5: picture notes on screen (C-71, frontend, after piece 4)
- **Inbox.** A changed note is an item like the others: what the owner asked, what the lead says changed, before and after of the same spot side by side, and two buttons: "Not yet" (with words) and "Close the note". Reuse the before-and-after view of `dashboard/map/notes.js`; don't build a second one. It follows the Inbox's own rules (undo, the next item, versions, a changed item says so and keeps what was written). On the phone nothing scrolls inside a scroll, and both buttons are in reach.
- **A task's own page.** Its pictures and recordings open in the app's full-screen viewer (`dashboard/talk.js`) instead of the page's older one (`data-ta="shot"` and `showShot` in `dashboard/app.js`), with everything the old one could do: step through all of them, captions, recordings. Remove the old viewer. Pictures there can be marked as in an area.
- From piece 4's review: draw the conversation from the item's `thread`, not `detail`, which can show an old reply of the lead's as if it answered a newer remark. The Inbox must no longer call the item "Just so you know. Nothing to decide". A picture under no area must not lead to words about an area.
- If before and after have different shapes, the marked box must not claim to be the same place: show both whole, without the box on the new one.
- Done means: a browser test on made-up projects at 1440 and 390, dark and light: a note comes to the Inbox, is sent back, comes again and is closed; a task's picture is marked, and a recording plays. Ordinary pictures in a conversation, on the map and in the Inbox still open as before.
- Files: all of `dashboard/**` (mostly `app.js`, `talk.js`, `task.css`, `feel.css`, `phone.css`, `map/notes.*`), and every `test/ui-*.test.mjs`; the new one is `test/ui-note-inbox.test.mjs`.

## Piece 6: the map and Overview agree on who is quiet (C-73, frontend, after piece 5)
- Overview says a task has "gone quiet" (`quietMin` from the live status); the map counts the same task as working, because the stored map doesn't know. Two screens must not disagree.
- `MapTab` in `dashboard/app.js` has the live status: hand the map the tasks that are quiet now, and draw them quiet everywhere the map or an area says or shows "working": counts, light, words, both the Full and the Simple view. Use Overview's own words. Quiet is not red and not lilac: nobody is known to be working there, and nothing needs the owner.
- Nothing on the map changes place because of it, and no picture or note reloads.
- Done means: a browser test where the same task goes quiet and comes back, read on Overview, the map (both views) and its area at 1440 and 390.
- Files: `dashboard/app.js`, `dashboard/map/**`, `test/ui-map-quiet.test.mjs` (new), `test/ui-map.test.mjs`, `test/ui-area.test.mjs`.
