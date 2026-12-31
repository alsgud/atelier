# Round 11: reliable when something goes wrong (C-76 to C-79)

Approved by the owner 31 Dec 2026, about $40. Each task does one numbered piece. Read "For every piece", then your own piece. Nothing here is a redesign.

## For every piece
- `atelier/TASTE.md` and the rulings hold. User-facing words are plain English, with a next step.
- Made-up projects in a temporary ATELIER_HOME with ATELIER_NO_TICK=1, **set before anything that reaches `lib/home.mjs` is imported** (use dynamic imports). Never the real home. Nothing that decides is ever pressed on a copy of real data. One headless browser at a time, no window on the owner's screen; close all you start.
- The live install runs from the main checkout: a fault in `lib/runner.mjs`, `lib/usage.mjs` or `lib/dashboard.mjs` hurts every project. Prefer the smallest change, and fail safe.
- Line numbers are from 31 Dec and may have moved. Check first that the fault still exists, with a test that fails before your change. If it is already fixed, keep the test, say so, and don't rebuild it.
- Don't run the full suite yourself; the runner does. The piece lists its files. If another file is truly needed, say so in a request at once, not at the end.
- PROGRESS.md says whether the dashboard needs a restart, and what was not tried.

## Piece 1: a lost phone, on the server (C-76, backend)
Today, with one passkey stored, removing it (`lib/passkeys.mjs` `remove`) and adding another (`register`) both ask for the lost phone's own Face ID. The only way out is deleting `~/.atelier/passkeys.json` by hand.

- A new step, `POST /api/passkey/recover` with the passkey's id: the owner, sitting at the PC, removes a passkey they can't sign with any more.
- **What proves it is the owner: a "Yes" on Windows' own administrator prompt.** An agent can hold a sign-in to the dashboard, but it can't press that prompt. This is the lead's design; check that it holds, and stop with a question if it doesn't.
  - The dashboard asks Windows to start one of Windows' own programs, by its full path, that does nothing and ends (for example `cmd.exe /c exit 0`) with `-Verb RunAs`. Yes means it started and ended with 0; anything else, or no answer within two minutes, is a no, and nothing is removed. Start from the call at `atelier/scripts/agent-account-setup-launch.ps1:114`, the only one proven on this PC. Full System32 paths for PowerShell and the program, fixed arguments, and nothing from the request in the command line.
  - After a no or no answer, refuse new tries for 5 minutes, so nothing can keep bringing the prompt up.
  - **Never run a file from this repo, or from any folder an agent can write to, as administrator.** The removal itself runs in the dashboard, not elevated.
  - The answer goes straight from the child the dashboard started to the dashboard: no file, no address another program could call to say "yes".
  - If this PC wouldn't really ask (`EnableLUA` is 0, or `ConsentPromptBehaviorAdmin` is 0, or the settings can't be read), refuse in plain words. Fail closed.
- Only from a signed-in browser on this PC: refuse a request that came through `tailscale serve` or from another device. `passkeyRp` in `lib/dashboard.mjs` shows how each one is told apart.
- One at a time, and the dashboard keeps answering everything else while it waits.
- When it goes through: remove that passkey, end every Face ID window (`sigs.endAllGrace`), sign out every other device (the lost phone still holds a sign-in; `sessions.endOthers` in `lib/dashboard.mjs`, about line 164), and write an event the owner can see in Activity. With no passkey left, approvals pass on a sign-in alone until the new phone is added, as before Face ID existed. That is accepted (holding them could lock the owner out), but the owner must notice: also put a notice in the Inbox if a kind it already shows fits without new page code; if none does, say so in PROGRESS.md and leave it out. The normal way in then works for the new phone: sign in with the code, add Face ID. If another passkey is still stored, adding one still asks for its Face ID, as today.
- The normal Remove, with Face ID, stays exactly as it is.
- **Never bring up the real Windows prompt**, in a test or by hand: it would appear on the owner's screen. Make the asking replaceable by an exported function, as `launchForTests` in `lib/runner.mjs` is: only code in the same process can set it, never a request or an environment variable. The browser tests start the server in their own process (`dashboard.serve`, as in `test/ui-agent-account.test.mjs`), so piece 5 uses the same function. The real asker also refuses, without asking, whenever `NODE_TEST_CONTEXT` or `ATELIER_TASK` is set, with a test. Say in PROGRESS.md that the real prompt was not tried, and list what the owner should see.
- Done means, with a test for each: yes, no, no answer, a PC that wouldn't ask, a request from another device, one not signed in, an unknown id, two at once; the other devices are signed out; a new passkey can be added afterwards.
- Never call it proof against agents: until the agents run under their own account (C-75), one running as the owner can rewrite `passkeys.json` itself. This guards against a stolen sign-in.
- Write the request, its answers and their words in PROGRESS.md under "Contract", for piece 5.
- Files: `lib/passkeys.mjs`, `lib/dashboard.mjs`, `lib/owner-signatures.mjs`, `lib/asks.mjs`, `lib/passkey-recover.mjs` (new, if you want one), `lib/events.mjs`, `test/passkeys.test.mjs`, `test/passkey-recover.test.mjs` (new), `test/owner-path-rest.test.mjs`, `test/sessions.test.mjs`.

## Piece 2: a dropped connection (C-77, backend)
`callClaude` in `lib/runner.mjs` (about line 686) waits out plan limits, but a connection error falls through and comes back as an ordinary answer. The round is then counted (about line 198). On 23 Dec two tasks lost two rounds each this way.

- When Claude can't be reached, the task waits and tries again by itself, and the round is not counted. While it waits it says so in plain words on its card ("waiting for the internet"), its heartbeat goes on, and Cancel and Stop still work.
- Recognise it carefully. Look at how real outages read in old run logs, if you can read any, and at how `lib/tick.mjs` (about line 592) asks whether Claude's API answers. An ordinary failure must not become an endless wait: call it an outage only if the API really doesn't answer, or the error is plainly a connection error. Wait a little longer each time, up to a few minutes apart.
- Time spent waiting must not use up the task's hours.
- A run cut off half way keeps the work in its folder; the next try is told it was cut off.
- The auditor uses `callClaude` too (`lib/auditor.mjs`): it gains the same waiting, and nothing else about it changes.
- **Name what failed.** When the check fails after merging the latest main (`mergeAndPush`, about line 558), the message points at `last-check.txt`, but that output is never written there. Write it, and name the failed tests (file and test) in the reason, briefly. `atelier land` (`bin/atelier.mjs`, about line 965) prints only the last 12 lines, which can be a to-do test that didn't fail: name the failed tests there too. One shared helper that reads `node --test` output in both its forms (✖ and `not ok`), leaves out to-do and skipped tests, and falls back to the last lines for any other command.
- **Added 31 Dec, both seen on task xxau; keep them small.** (a) When the acceptance criteria or the project's full suite fail after the task's own check passed (about lines 254 and 273), the output lives only in the runner's memory, while `last-check.txt` still says PASS. If the task then pauses, its next round is never told what failed. Write that failure to `last-check.txt` too, and name the failed tests in the `criteria` or `suite` event. Hidden holdout output must never be written there: keep only the plain sentence used today. (b) Waiting for the plan's pace (`pacing:` in `runner.log`) uses up the task's hours, about two of three hours on xxau: treat it like the outage wait above. A test for each.
- Done means, with a test for each: an outage and then success counts one round; a cancel while waiting; an ordinary error behaves as today; a plan limit behaves as today; the hours aren't used up; the names in both messages; output that isn't from `node --test`.
- Files: `lib/runner.mjs`, `lib/tick.mjs`, `lib/failed-tests.mjs` (new), `bin/atelier.mjs`, `test/runner.test.mjs`, `test/outage.test.mjs` (new), `test/failed-tests.test.mjs` (new), `test/agent-signin.test.mjs`, `test/cancel-stays.test.mjs`.

## Piece 3: the true cost of a task (C-78, backend, after piece 2)
A task's spend is added up from its run logs (`lib/usage.mjs`, used by `taskSpend` in `lib/budget.mjs`). Two things go missing, so a task can pass its limit unseen:
1. A run cut off before its last line has no `result`, so once it stops it counts as 0.
2. A round that is started again writes to the same `iter-NN.jsonl` (`lib/runner.mjs`, about line 161), over the earlier try. Read in the code, not tried: confirm it first. Reviews have the same shape (about line 471).

- A cut-off run counts at the estimate already used for a run in progress, marked as an estimate. A run being written now is not counted twice.
- An earlier try's log is kept beside the new one, never written over. Everything that reads these files by name must still pick the newest try: `lib/usage.mjs`, `lib/team.mjs` (about line 102), `lib/inbox.mjs` (about line 412), and `lib/tidy.mjs` and `lib/reap.mjs` if they do.
- **Keep it narrow:** the task's own figure and the limit that stops it, both from the logs through `lib/usage.mjs`. The round's cost adds up the card's `cost_usd` (`lib/checklist.mjs`, about line 45): make it read the same figure, so the task's page and the round agree. Don't rebuild the project meter; it reads the same logs and should follow by itself.
- **Old totals:** old cut-off runs would now count, so past totals may rise. That is right, but never let it hold up a project today: today's spend counts only what ran today. Say in PROGRESS.md what changes.
- If a screen would still show another figure after this, name it in PROGRESS.md; don't widen the piece.
- No slower: cards and the overview read this often (R-4). `test/usage-cache.test.mjs` and `test/overview-speed.test.mjs` pass unedited.
- Done means, with a test for each: a cut-off run, a round started again twice, a run in progress, a task that now stops at its limit because of a cut-off run, and the same figure for the task, its limit and its round.
- Files: `lib/usage.mjs`, `lib/budget.mjs`, `lib/runner.mjs`, `lib/checklist.mjs`, `lib/team.mjs`, `lib/inbox.mjs`, `lib/dashboard.mjs`, `lib/tidy.mjs`, `lib/reap.mjs`, `test/usage.test.mjs`, `test/budget.test.mjs`, `test/meter.test.mjs`, `test/true-cost.test.mjs` (new), `test/team.test.mjs`, `test/inbox.test.mjs`.

## Piece 4: an early link and the pop-up message, on screen (C-79, frontend)
- **An early link.** An Inbox link opened before the page has heard of the item says "Already decided, or changed", and goes on saying so once the item is listed (`dashboard/app.js`, about lines 1510 to 1529, `S.stale`). It must open the item as soon as it is there. Until the page has fresh data, say it is looking, not that it was decided. An item that really is gone still says so, and nothing may take the owner away from something they are typing or have since opened. The screen never moves by itself: here the change is what the owner asked for by opening the link.
- **The pop-up message.** At 1440x900 the message ("This changed", Undo) covers part of the main button. On a PC it must never cover a button the owner can need: check the Inbox with every kind of item, a project's pages, a task's page and Settings at 1440, 1280 and 820. Moving it must not move anything else. The phone's place for it stays, unless you find the same fault there.
- Done means: browser tests that fail first, on made-up projects, at 1440 and 390, dark and light, with pictures of each state before and after.
- Files: all of `dashboard/**`, and every `test/ui-*.test.mjs`; the new one is `test/ui-early-link.test.mjs`, which covers both.

## Piece 5: a lost phone, on screen (C-76, frontend, after piece 1)
- In Settings, under Face ID, on the PC only: a quiet "I've lost this phone" beside a passkey. It says in one or two plain sentences what will happen: Windows asks you to confirm, that Face ID is removed, every other device is signed out. It also says that Windows only ever asks right after this press, so an unexpected prompt gets a No, and names the program the prompt will show: Filter Manager Control Program, by Microsoft Windows (see "Not tried" in hdt5's PROGRESS.md). Then it waits, saying that Windows is asking.
- Every refusal from piece 1's "Contract" shows in plain words with a next step. Afterwards it says how to add the new phone. On the phone it isn't shown.
- From piece 1's review, small and in `dashboard/app.js` only: Activity heads this event with its raw type, "Passkey recover": give it a plain heading, such as "Lost phone removed" (`eventSay`). Activity and the Inbox say the lead sent the notice, when Atelier did: label it so only if that is a small, safe change, otherwise say so in PROGRESS.md and leave it.
- **Do this first, it is two lines and it fails other tasks' full suites now and then** (kbtp's request zw42): both `document.startViewTransition` calls in `dashboard/app.js` (about lines 877 and 1654) handle `finished` but never `ready`, so a screen switch that interrupts another leaves an unhandled "Transition was skipped" error, which `test/ui-page-end.test.mjs` counts. Catch `ready` at both, and change nothing else about the slides. Put a test in `test/ui-lost-phone.test.mjs` that starts one switch on top of another, at both calls, and sees no page error; it must fail before the change.
- Done means: a browser test against the real server with the Windows question replaced as in piece 1's tests: yes, no, no answer, a PC that wouldn't ask. **Never bring up the real Windows prompt.** Pictures at 1440, dark and light.
- Files: `dashboard/app.js`, `dashboard/settings.css`, `test/ui-lost-phone.test.mjs` (new).
