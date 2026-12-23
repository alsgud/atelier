# Idle hold: a wait the owner agreed to stops waking the lead

## Objective
When the owner has answered an ask by agreeing that the team waits until a date, the "your team has had nothing running" alarm stays quiet until that date for the lines covered.

## Why now
The owner answered A-86 on 23 Dec: "Wait until 25 December". `idle.pass()` in lib/idle.mjs should nudge once per idle stretch, but the lead's own turn answering the nudge makes `leadNow.forProject(alias)?.busy` true. That makes `reasons()` null and deletes idle.json, so the clock starts again and the lead is woken about every 13 minutes, day and night. Seen at 22:08 and 22:23 on 23 Dec. Each wake costs the owner's plan and does nothing.

## Build
- `atelier idle hold <project> --until YYYY-MM-DD --ask A-n`: the lead may run it. Refuse, in plain words with the next step, when the ask doesn't exist in that project, isn't a question or approval, or has no owner answer; when the date is past or more than 7 days away; or when no round is active.
- `atelier idle release <project>` ends a hold early. `atelier idle show <project>` says what is held, until when and by which ask.
- Store it in the project's folder in ~/.atelier (for example idle-hold.json) with writeJson: the ask, the until date, the round, and the ids of the lines that were open or sent back when it was set.
- `reasons()` leaves out the round reason only while the hold is current, the round is the same, and every open or sent-back line is one it covers and still has the status it had when the hold was set. A new line, or a line sent back since, is reported as today.
- Paused or stalled tasks, unanswered requests and "no checklist" are never hidden by a hold.
- The hold ends at the start of the until date, local time. The alarm then works as before without anyone clearing it. A damaged or missing file means no hold.
- Add to the nudge text, briefly, that a wait the owner agreed to can be recorded with this command.
- Reading a hold must not create the project's folder, and lib/idle.mjs must still not load the runner, sync or git (test/readonly-paths.test.mjs checks both).

## Out of scope
The Stop hook's own reminder, the Inbox screens, the lead prompt, and any change to when a lead counts as busy. Don't set a hold on the real project: the lead does that after landing. If a lead running as the agents' own account would need lib/ingest.mjs for this command, note it in PROGRESS as a follow-up; don't build it.

## Done means
- Tests in test/idle-team.test.mjs: quiet under a hold, including after the lead has been busy and idle again; back at the date; back for a new or sent-back line; paused tasks still reported; each refusal.
- The new "quiet" test fails without the change.
- The check and the full suite pass.
- Proof: a run log of the real command in a throwaway ATELIER_HOME, showing the refusals, the quiet stretch and the alarm coming back.
