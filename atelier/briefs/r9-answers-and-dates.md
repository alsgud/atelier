# Answers that do what I mean, and rounds without dates (round 9: C-68, C-69)

Read first: `atelier/TASTE.md`, rulings R-31 and R-33.

## Screen (frontend): C-68, and the round card of C-69
Files: `dashboard/app.js`, `dashboard/components.css`, `dashboard/task.css`, `dashboard/project.css`, `dashboard/phone.css`, `lib/dashboard.mjs`, `test/ui-note-first.test.mjs`.

**1. A note stops the command (C-68).** Twice on 25 Dec the owner approved an item that runs a command and wrote a note beginning "no ..."; the command ran, so the opposite of what they wanted happened (A-87, A-90).
- When an approval would run a command, or start plans, and the owner has typed a note, pressing Approve does not send. In the same place the item shows their note, what would run (the command as the item shows it, or the plans' names) and two equal choices: **Run it** and **Don't run it**. "Don't run it" sends the note as Not yet.
- With no note, approving works as today. Face ID comes after this question, not before, and only for Run it.
- While a note is typed, Not yet is as easy to reach as Approve, on the PC and the phone.
- The server holds the rule too, so an old open page can't skip it: in `lib/dashboard.mjs`, `ask-answer` with approve and a note, on an item that runs a command or carries plans, is refused unless the request says the owner confirmed it. Nothing changes and nothing runs; the page then asks the question. The refusal is plain English.
- Keep the version check, the Undo wait and the typed text as they are now.

**2. Every suggested answer can be tapped on the phone (C-68).** On the task page at 390 px the answer box covers the last suggested answer: `C:/Users/oiyew/.atelier/runs/6xg7/review-evidence/r3/task-scrolled-main-390.png`. Fix the cause, check the same dock on the Inbox and the task page at 360, 390 and 430 px, with one long answer and with six, and with the keyboard open. The screen never moves by itself.

**3. The round card (C-69).** `roundFacts` in `dashboard/app.js`: no "Ready for you by", no "Whole project done by". Instead: how far along (lines built and accepted, of all lines still in the round) and the cost: about how many dollars were agreed, what is spent so far in dollars and in tokens (`tokens` on the round, sent by the other task; leave the words out when it is missing). A round without `by` and `finish`, and an old one with them, both draw without dates, everywhere the dashboard shows a round.

Done means: tests that fail first for the server rule and the page; and the real page on made-up projects in a headless browser at 1440 and 390, dark and light, with screenshots: note typed, the question, Run it, Don't run it, no note, the last suggested answer tapped, the round card. The command in the test only writes a file in its temporary folder, and the test shows it did not run until Run it.

Safety: made-up projects in a temporary ATELIER_HOME with ATELIER_NO_TICK=1 only. Never the real `~/.atelier` or a copy of it. One headless browser at a time, never a window on the owner's screen.

## Behind it (backend): C-69
Files: `lib/checklist.mjs`, `lib/inbox.mjs`, `lib/versions.mjs`, `lib/ingest.mjs`, `bin/atelier.mjs`, `roles/lead.md`, `test/checklist-dates.test.mjs`, `test/agent-mode.test.mjs`, `test/ingest.test.mjs`, `test/versions.test.mjs`.

The owner, 27 Dec: "Yes, drop the dates" (R-31). What matters is tokens, not the timeline.
- `checklist propose` needs neither `--by` nor `--finish`, and has no 14-day limit. Given, they are ignored with one line saying dates are gone, so a lead on old instructions isn't stopped. The cap on the number of lines and `--cost` stay.
- New rounds store no dates. Old rounds still read, and a round approved today with dates keeps working; the version of an old waiting round stays valid.
- No message, event, command output or lead start-up line says a target date: `atelier checklist`, the approval event, the "Current checklist" line, the usage text, and the hint when there is no checklist. They say how many lines are done of how many, and spent of agreed.
- The round the dashboard gets (`lib/inbox.mjs`, beside `spent`) also has `tokens`: what its tasks used, from `tokens_total` plus `live_tokens` on their cards. `atelier checklist` prints both.
- `roles/lead.md`: remove the dates from Small rounds and its command, and the lines about an honest finish date; a round is sized by what the owner wants and its cost. Keep it as short as it is now. The safety stops on tasks stay.
- Look for other words about target dates in `prompts/`, `templates/` and `docs/`, and list them in the notes; change only the files named above.

Done means: a new test file covering no dates needed, dates ignored, old rounds still read and still approvable, `tokens` summed, and no date in any of those outputs.
