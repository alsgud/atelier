# Tidier project pages: hand-off

One rule decides everything: **a thing is said once, where the owner would look for it; the rest waits one tap away.** Approval pending: everything marked *drop* is a proposal to the owner (`changes.md` is the one-page list in their words).

    node build.mjs out.html [pictures]    one page, no network, made-up data

`?state=busy|quiet|wrong|off|new|draft|proposed|review|crowded|nolist|rare|loading|offline` (`rare` holds one of each thing that seldom happens), `?theme=light`, `?bare` (no sample bar), `?view=was|list`. The optional folder holds pictures of today's pages for the "Today" switch.

| File | What it is |
|---|---|
| `pages.css` | Exactly what is added to the dashboard's own sheets (except "Sample only"). Tokens only |
| `pages.js` | The pages, on the server's data. A model for `dashboard/app.js`, not a drop-in: no patching, no real actions |
| `sample.js` | Made-up project in the shape of `/api/overview`, `/api/project`, `/api/activity`. NEW marks fields the server doesn't send |
| `wireframes.html`, `critique.md`, `changes.md` | Three arrangements, four critique rounds, the list for the owner |

## Where things live
**Overview · Map · Tasks · Outcomes · Docs · Settings.** Six tabs fit at 358 px with no scrolling; on the phone they lose their counts and keep the red dot. The dot means something there needs the owner now: a question or screen request on Tasks, an open finding on Outcomes (today's dot on Audits), a charter or an urgent message on Docs (today's dot on Messages).
- **Map** is a tab (`../map`, unchanged but for its own title, day button and Talk, which the page already has). A small one in words sits beside Overview on the PC, and is the second thing on the phone. A place on any task opens the map at that room.
- **The conversation** stays the Talk button: a panel on the PC, a tab in the bottom bar on the phone. "Talk about this" stays on documents, outcomes and past questions. The record of what was asked is Docs › Questions and answers.
- **Old addresses keep working:** `/messages` → `/docs/questions`, `/audits` → `/outcomes/audits`, `/criteria` → `/outcomes`, `#/activity?p=x` → `/activity` and `#/settings?p=x` → `/settings` inside the project. Jump entries (Ctrl K) for Messages and Audits point to the new homes.

## Every item of today, and where it went
Why, in short: **R** said more than once on the page. **I** already in the Inbox. **S** rarely changed (in the event log from 17 Oct to 25 Dec: 91 setting changes in all projects against 627 checklist lines judged). **O** the owner asked for it.

| Today | Verdict | Where, and why |
|---|---|---|
| **Head:** back, name, Talk | keep | |
| Not on GitHub | keep | Now a link to its Inbox item; an icon on the phone |
| Lead on/off + Lead menu (restart, stop with confirm) | merge | One button. R |
| Start the lead | keep | In the same place, primary, when it is off |
| "Updated just now" | drop | Silent while well. "Last updated … Retrying" stays |
| **Overview:** Now sentence | keep | First thing seen |
| Its explanation and button | merge | The list under it is the button. R |
| Phase track | fold | Shown until building starts |
| Outcome pips on it | merge | The Outcomes tab says 3/7. R |
| Figures line | drop | Each figure is in a tab, a list or the money line. R |
| Paced ("waiting for your plan window") | merge | The task's own word on its row, as today's sentence says it |
| Needs you now, When you have a minute | keep | Same words, right under the sentence. Five at most, then "All n in the Inbox" |
| Checklist: goal, dates, cost, count | keep | One sentence, near the top (it was at the bottom) |
| Checklist lines, "You said" | merge | With In progress: each line shows the task working on it |
| Accepted, moved and dropped lines | fold | "Show the 2 you accepted, 1 moved to the next round and 1 dropped". Each keeps its word and what the owner said |
| "n of m accepted" | keep | Counts only lines still in the round. **Differs from today**, which leaves out dropped lines but still counts moved ones |
| A line whose task is over, or sent back with nobody on it | keep | "Not ready yet" / "Sent back · Nobody is on it yet" |
| A round to approve | keep | "Next round", "Waits for your OK", its lines, one link to the Inbox (`?state=proposed`) |
| A round that is built | keep | "Everything is built. 3 lines wait for you to look" (`?state=review`) |
| Outside this checklist | keep | "Other open tasks", with why it was added. Finished ones fold under it. Its cost is on the task's page |
| In progress: glyph, step | merge | This round, on the line the task works on. **Every open task without a row there stands under "Other open tasks"**; see the rule below |
| An open task whose line was accepted, moved or dropped | keep | "Other open tasks", with its line and what became of it: For "A failed payment…", which was dropped (`?state=crowded`) |
| An open task on a line that is ready | keep | The line adds "1 task still open on it", and the task is under "Other open tasks" (`?state=crowded`) |
| Several tasks at work on one line | keep | The line shows the one that says most, and "1 more task on it"; the others are under "Other open tasks" (`?state=crowded`) |
| Open tasks and no checklist | keep | "There is no list yet…", then "Open tasks" (`?state=nolist`) |
| **Gone quiet** ("Quiet for 40 min, longer than usual") | keep | "Gone quiet · Nothing for 40 min, longer than usual". The window goes dark with a lilac edge; so does the place on the small map |
| Role and age on a card | move | Role and time to the Tasks tab. A stuck line keeps its "since 04:34" here too |
| Five-stage bar on a card | drop | One word instead. The task's page keeps the stages |
| All n open tasks | keep | "29 more in Tasks: 24 built, 5 paused", when they do not all fit. The Tasks tab has the full number |
| Recent, with Details | keep | "Lately", three. Details stay on Activity rows, as today (not drawn in this sample) |
| All activity | keep | "Everything that happened" |
| A past problem in red | merge | Red only while its task is still stuck or asking. After that it is history |
| Spent today, so far, where it went, "not a bill" | fold | One money line. From 80% it adds "most of it used"; at the limit it opens by itself |
| Claude plan week | drop | Sidebar, phone's top bar, Settings for every project. R |
| Team states, Open the Office | drop | Map and Office. Roles in Settings. R |
| How it runs: shipping, gating, app name, GitHub | move | Settings; the app name is in the Lead menu |
| **Messages:** open ones | merge | Inbox, and the top of Questions and answers. I |
| Earlier threads: body, pictures, choices, suggestion, command and output, replies, Talk about this | move | Docs › Questions and answers, with a find box. Pictures and commands draw with today's `askMedia` and `askRun` |
| State of a message | keep | On its row: Waiting for you, New, Waiting for the lead, The lead replied, The lead read it, Withdrawn by the lead, You approved it, Not yet, You read it, or what you said. Open ones stand first, under "Still open" |
| Kind of a message (question, approval, news, something to try, your note) | fold | First line inside the row |
| Its explanation | merge | One sentence |
| Count on the Messages and Audits tabs | merge | The red dot, and "1 for you" beside Questions and answers |
| **Tasks:** 12 groups | merge | Stuck (asked, stalled), Now (working, gone quiet, plan window, in review), Next (queued, waiting for OK, requests, paused), Finished. Failed and cancelled are folded |
| Rows: title, role, reason, minutes left, time | keep | Plus the place. Every row has its time; a stuck one says since when |
| Done, but really cancelled or replaced | fold | With the cancelled ones, as today; never a green Finished |
| "Grouped by status" | drop | Explained the page |
| **Outcomes:** count, explanation, drafts, outcomes, met when, built by | keep | Unmet first. A row opens in place |
| State of an outcome | keep | See "Words for each state". Waiting for the owner's judgement stands first and has a button to the Inbox |
| Retired and rejected outcomes | keep | Not listed and not counted, as today |
| Codes (AC-4) | fold | Inside the row; on a team check, at its end |
| Team checks | fold | As today; failing ones first |
| **Audits:** running panel | keep | First in "What the auditor found" while one runs: how long, what it is doing, checks done, gone quiet. "Run an audit" is off meanwhile |
| Last audit, when audits start | keep / fold | A line; the rule is in "How audits work" (say the project's real rule: `auditMode`) |
| Run an audit now (confirm) | keep | Same section |
| Your call: impact, severity, costly, technical, note, yes/no | keep | Open. Technical details folded, as today |
| Being fixed | keep | Under your call |
| Settled, past audits, who the auditor is | fold | |
| **Docs:** charter with edit, save, approve, quote, changed | keep | Read first, Edit when wanted |
| The lead's charter draft: read, change, save, approve | keep | Docs › Charter (`?state=draft`). It shows as text with Approve above it, and Edit opens the editor. Approving with no words says what to write |
| No charter yet: write it yourself | keep | A button under "The lead is writing it" |
| Approval state of brief, spec, design, contracts | keep | Under each name: approved by whom and when, waits for your OK, skipped, being written, "not in the project yet" |
| Rulings, add | keep | Newest first (was last); the code, date and any note stay small beside it |
| Brief, spec, design (clickable screens, merged, files), contracts, approval lines | keep | "The plan" |
| Lead's plan, ledger, team messages | keep | "Behind the scenes" |
| Talk about this | keep | On every document that has it today |
| **Activity:** days, rows, Only problems, Details, older, How well it's working | move | A page under Overview; the tabs stay |
| Its project picker | drop | The big Activity page has it |
| Count summary | drop | R; on the big Activity page |
| **Settings:** section list at the side | drop | All of it fits in about one screen and a half |
| Approvals, Gating (earned note) | merge | "What you approve" |
| Money, Shipping, Reporting, What you read, agents at once, lead's model | fold | One line each with its value; opens in place. S |
| Team table, numbers, close or reopen | fold | At the end |
| Lead state, restart, stop, start | merge | The Lead button on every page. R |
| Saved, Undo | keep | |
| Every project's settings | keep | Link at the end |
| Loading, didn't load, no such project | keep | Today's words. Loading is drawn here |
| Empty tasks, outcomes, audits, docs, activity | keep | One sentence each (`?state=new`) |

A **closed** project: today's words, "Closed" in place of the Lead button, and Reopen in Settings.

## No open task may go missing from Overview
`otherOpen()` in `pages.js`. It starts from all open tasks and takes away only those that already have a row on a line above; it never asks what state a line is in. So a new line state can't hide a task. A line that is ready gives no task a row.
1. Stuck, asking (you or the lead), gone quiet, working and being checked: **always a row of its own**, however many there are.
2. The calm ones (plan window, waiting for your OK, built, next, requested, paused, in that order, those with a reason first) fill the list up to five rows.
3. The rest is one line that says how many and in what state, and opens Tasks. A count of one is never used; its row takes the same room.

Port the check with it: over random mixes of line, task and round states, tasks without a row must equal the number on that line, and none of them may be of the first kind.

## Words for each state
A task (`stateOf` and `taskWords` in `pages.js`; the reason follows where there is one). Red only when it is stuck or the Inbox item needs the owner now.

| State | Word | Then |
|---|---|---|
| running / in review | Working / Being checked | its current step, or "Getting started" / "The reviewer is on it" |
| running or in review with `quietMin` | Gone quiet | Nothing for n min, longer than usual |
| review, nobody on it | Built | Waits for the reviewer, or "Ready on its branch for you to merge" |
| agent `paced` | Waiting for your plan window | Carries on at 14:30 |
| needs-you: urgent / not urgent / still with the lead | Asked you a question / the same, not red / Asked a question | Answer it in your Inbox / for when you have a minute / The lead answers it first |
| a screen request | Needs you | It asks to open a window on your screen |
| stalled | Stuck | why. The lead decides what happens next |
| planned / requested / queued / paused | Waits for your OK / Request / Next / Paused | |
| failed, or cancelled or replaced | Failed / Cancelled | why |

An outcome: Met (you accepted it, or its check passed, and when) · Built, and waiting for you · its task's word and name · "Not yet · Its check is failing, and no task is on it" · Not started, only when nothing was tried.

## What the first sentence says
First that is true: n things need you now / n things wait for you / the lead is off / still in planning (words per phase) / the team is building / finished work is being checked / gone quiet / n tasks are stuck / the round is finished / the auditor or the lead is at work / waiting for your plan window / next tasks / paused / built and waiting / nothing is being built / all finished, only when no task is open. `say()` draws them all, after today's `nowOf`. The second line says what happens meanwhile, and says work goes on only when someone is working: with the lead off, or nobody busy, it says that.

## What the server must add
1. `for` on each task: **the checklist lines it serves, one or more**. A card stores them as a list with commas (`C-11,C-17`, `lib/ingest.mjs`), so split it; never compare it whole. A task then shows on each of its lines ("Same task: …" from the second on), and a line with several tasks shows the one that says most, then "n more tasks on it". The project read must send `for`. Without it a line says "Not started" and its task appears under "Other open tasks". `criteria`, sent today, is a list in the same way.
2. `place: [part, name]` on each task, and which parts are lit or stuck, from the map's data (`../map/README.md`). Until a project is mapped, leave the place and the small map out.
Everything else is sent today.

## Sizes and motion
- PC from 1280: sidebar, and the map column at 340–400 px. The page is a container: under 900 px (a tablet, or Talk open) the side column goes below the round. Docs become list, then page, under 820 px.
- Phone: 44 px targets, 16 px fields. One scroll; only the opened map room scrolls inside its frame.
- Content fades in over `--dur-base`; arrows turn. A refresh never fades (`.is-still`), and folds, typed text and scroll stay, as `patchRegions` does today. With reduced motion there is neither.
- Colour never speaks alone: each state has its word or heading.

## Looked at
Linear (overview, tabs, properties aside), Basecamp (one page per project, latest first), GitHub Projects (status beside the work), Vercel (settings in groups), Apple's Settings (grouped, searchable), Nielsen Norman on progressive disclosure (few things first, at most two levels). Taken: summary first, one level of folding. Not taken: a properties column, saved views, charts.

## For the lead and the owner
- The eight drops at the top of `changes.md` need the owner's yes. Each can stay without changing the rest.
- The big map (`../map`) doesn't know "gone quiet": it would light that place as if someone worked there. The small one on Overview does it right; the map's data needs the same fact.
- `../../DESIGN.md` and `../inventory.md` still describe eight tabs. They are out of this task's scope; the lead updates them once the owner has chosen.
