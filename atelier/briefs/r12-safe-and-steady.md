# Round 12: safe and steady

Lines: C-80 the agents' own account (its brief is atelier/briefs/r11-account-leads.md, all three pieces), C-81 screens
agree, C-82 a changed item is refused, C-83 chance failures. This file covers C-81 to C-83. The facts below were read
in the code on 2 Jan 2027, not tried: check each before building on it.

Rules for all: never touch the real `~/.atelier`; proof uses made-up projects; plain English in every message; a test
for each new behaviour; no assertion loosened.

## Piece A, server (backend): C-82, and the data C-81 needs
1. **Answering an ask.** lib/asks.mjs:128-131 checks the version only when one is sent, and requires it only for an
   approval that runs a command. Require it for every answer the owner gives from the dashboard. The page sends it
   already (dashboard/app.js:1757). Keep the paths that aren't the page working; find them first.
2. **The spending limit in Settings** (`pace`, dashboard/app.js:3951) sends no version: check one on the server as the
   other dials do (lib/versions.mjs `V.dial`), and give the page one to send.
3. **Rulings.** lib/decisions.mjs:61 writes only the date and source. Add who recorded it ("recorded by the lead", "by
   the owner"), from the same place the event log takes it, not from an argument the caller can choose. Old rulings
   stay as they are and still read. The lead may still add rulings: no assertOwner here.
4. **Estimated costs.** lib/usage.mjs:186 sets `estimated` and nothing reads it. Pass it on with every figure the
   dashboard shows for a task, a round and a project, true when any run inside it was estimated.
5. **Waiting for the plan window.** lib/project-map.mjs:447 calls every running task "working". Give the map the same
   waiting state the Overview uses, from the same rule, not a second copy of it.

Done: a test for each; a press with no version, or an old one, is refused in plain words with the next step.

## Piece B, screens (frontend, after A): C-81, and the page's half of C-82
1. The map shows a task waiting for the plan window as waiting, in the Overview's words, never as working. A quiet task
   has a grey edge in both (the Overview draws it lilac today). In the "in order" list, a title "Working now" goes when
   its only task went quiet or waits (dashboard/map/map.js:323).
2. An estimated cost reads "about $4.20" wherever that figure is shown: task, round, project, Inbox, sidebar. An exact
   one is unchanged. One shared helper, so no screen is missed.
3. The spending limit sends its version; when it is refused, the new value is shown and what the owner typed is kept.
4. test/ui-map-quiet.test.mjs waits a fixed 800 ms many times and takes 140 s: wait on the page's state instead.

Proof: screenshots of map and Overview side by side on the same made-up project, 390 and 1440, dark and light.

## Piece C, the final check (backend): C-83
The cost today: a full suite that fails on one unrelated test sends the task back for a whole extra round.
1. When the full suite fails, run again only the test files that failed, once, by themselves, before the result counts
   (lib/runner.mjs about lines 290-300, and the check after merging main at about line 588; `atelier land` too).
   Use lib/failed-tests.mjs to find them. If the files can't be told, or there are more than five, don't run again:
   the failure stands.
2. They fail again: the failure stands, exactly as now. They pass: the suite counts as passed, and it is recorded.
3. **Never hide a real fault.** A file the task itself changed, or a test of a file it changed where that can be told,
   gets no second run. Say in PROGRESS.md which rule you used and what it can't see.
4. The record: one event and a line in last-check.txt and on the task ("passed on the second try: <file>, <test>"),
   and a count per test file, so the lead can see which check is unreliable. The dashboard shows events already; no new
   screen.
5. A test file that dies before its tests start: keep its error text and exit code in last-check.txt.
6. Only suites in the `node --test` form are understood. Any other project's suite behaves exactly as today: test it.

Done: tests with a made-up suite for a chance failure, a real one, too many, a file that dies, and another kind of
suite; evidence/ has a run log of a made-up task that passes on the second try with its round count unchanged.
