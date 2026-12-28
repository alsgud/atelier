# Plan

<!-- The lead's ledger. Read it at the start of every shift and heartbeat; it survives context compaction. -->

## Facts (decided)
- Scope, constraints, taste, roster — BRIEF (drafted with owner, commit 5cd7b68)
- Budget ~$120 total, $40/day, $15 default per task, one audit at the end — BRIEF / project settings
- Owner approves brief and design personally; lead approves spec and contracts — project settings
- Autonomy `branch`: nothing reaches main except by owner merge — BRIEF
- Trust set to `loose` by the owner, 2026-10-24 — dashboard

## Assumptions (guessed)
- Personal-scale process, one milestone, two design directions, phone-first on core screens, one code writer, numbers from one server summary — BRIEF "Assumptions"; owner can overrule at the brief gate
- No cost history for this project yet — first tasks set the per-iteration numbers; size from `atelier costs atelier-ui` once the design task has run

## Round 4 (APPROVED 2026-12-20; charter lines A-35 approved): security first, then Tuesday's connector
Tasks: n2un research · 8ycs T1 C-13 · c5y7 T5 C-17 (sonnet) · r3sk T2 C-14 (after 8ycs) · xhja T6a C-18 (after 8ycs) · x95w T3 C-15 (after r3sk,xhja) · mzct T6b C-18 (after xhja). Team checks AC-25 full suite, AC-26 owner-path, AC-27 stranded work, AC-28 inbox+mcp. Briefs atelier/briefs/r4-*.md and mcp-connector.md. Roles backend + systems added, suite now the full tests.
Owner A-31/A-32/A-34; audit docs/audit-2026-12-20-owner-path.md (finding numbers below). Redesign parked (A-32). Charter lines A-35. Outcomes AC-19..AC-24. ~$125, by 12-28.
Roles to add on approval (finding 3 says role changes should show in the Inbox; told the owner in the round): backend (lib/**, bin/**, test/**, docs/**, prompts/**), systems (lib/sync.mjs, lib/tidy.mjs, cancel path). Suite to switch to `node --test test/*.test.mjs` (today only node --check).
Split (files; order; slots: 3):
- **n2un** research (running now, $12): passkey vs separate Windows account (C-16). Result goes to the owner as a question ask; the build is the next round.
- **T1 C-13** backend, opus: stale deep link (4) + version on every queue item, server rejects mismatch (5). Files dashboard/app.js, lib/dashboard.mjs, lib/asks.mjs, lib/owner.mjs, tests. ~6 it, $16. Start at once.
- **T5 C-17** systems, sonnet: push the checkout branch when simply ahead (17); commit leftover worktree work on cancel (18). Files lib/sync.mjs, lib/tidy.mjs, cancel in bin/atelier.mjs (cancel function only), tests. ~4 it, $10. Start at once.
- **T2 C-14** backend, opus, --after T1: guard holdout set + gate reopen (request instead), CLI answers labelled by role, suite/setup/runenv/role changes shown in the Inbox (3). Files bin/atelier.mjs, lib/owner.mjs, lib/project.mjs, prompts/standing-orders.md, lib/dashboard.mjs queue. ~6 it, $16.
- **T6a C-18** backend, --after T1: lib/inbox.mjs queue()/summary() extracted from dashboard.mjs with equality test (9); emit() gets v/project/actor/key + read({afterOffset}) cursor + rotation (8); OWNER_EVENT via actor (10). ~6 it, $15.
- **T3 C-15** backend, --after T2,T6a: no token print/log, `atelier open` prints only to a real terminal, per-device server-side sessions with expiry + revocation, view signatures expire (1, 12); tailscale serve HTTPS setup script, run by the owner via --run after a dry run (7). ~7 it, $18.
- **T6b C-18** backend, --after T6a: the MCP server, brief atelier/briefs/mcp-connector.md. ~6 it, $15.
- Reviewer on each build task (~$3-4 each). Tests for assertOwner, /api/action auth + header, stale link (audit last list) go in T1/T2/T3.
Later round: build the owner's pick from C-16 (passkey signing or separate account), plus findings 11, 13-16.

### Round 4 outcome (2026-12-20)
All six lines built; C-16, C-17 accepted; C-13, C-14, C-15, C-18 with the owner. Owner picked **both, in stages** (R-23). Extra fixes landed outside the lines: 7s7m CRLF test, 5wgx main/GitHub catch-up, qyzk watch race, ek77 watch across log rotation, yapg/25hb/jg4v/55fy read-only paths, wxbj proof-link TTL, stfm reuse existing serve route.

### Round 5 (approved 2026-12-20, by 12-27, $190): split
- C-19 passkey sign-in: vg3e lib/webauthn.mjs verifier (backend) → nwbx phone trial page + ps1 (--after vg3e) → owner device test via --run → then the dashboard sign-in (backend lib/dashboard.mjs + frontend dashboard/**), queued after the trial result.
- C-20 Face ID on risky approvals: after C-19 sign-in lands; challenge = webauthn action hash of {action, alias, key, version}. Full signing is held until C-21 ships (research: enrolment can't be trusted before B).
- C-21 agent account: asgg trial script (dry run) → owner runs it once, elevated, via --run → build setup command, drop folder ingest, B-owned clones, runner spawn bridge (split by files after the trial).
- C-21 build (plan docs/agent-account-design.md, ma4h 1f51fcb, ~20 iterations, ~$80): wm78 step1 ingest, q2m5 step5 bridge (running) → fnuj step2 CLI drop mode (after wm78) → xwbd step3 answers (after q2m5,fnuj), a99s step4 agentRoot (after fnuj,q2m5), 6kwd step6 setup (after fnuj) → gdzm step7 clones (after q2m5,a99s) → 7qba step8 all roles (after gdzm,6kwd,xwbd) → step9 sign-in + switch-over (frontend, after 7qba). Re-pointed 20 Dec: xwbd → wwpx (wider files, from branch xwbd), 7qba → w3bg, 7hft → new step 9 after w3bg; u3ew drop-box kinds after z9ad. Owner by hand: step 6 setup run (elevated), Claude sign-in as agent, watch step 8's real task, switch on.
- C-22 Tuesday fast: f2er (backend sonnet).
- Audit at the end (~$12).
- Next round candidate (az8t, 20 Dec): owner Accept/Decline (assertOwner + Face ID) on agents' pending project changes (role, setup, suite, runenv) held in run-changes.json after C-21.
- Next round candidates, round-5 audit (21 Dec, lead findings): F-31 phone overview 2.2 MB / 3-5 s rebuild (R-4); F-32 project "Needs you now" count mismatch; F-33 silent agent still shown working; F-34 phone tap targets under 44 px; F-35 sidebar count is busy agents not waiting items; F-36 Outcomes tab hides drafts; F-37 text-only design gate shows only a link; F-38 "pace" unexplained; F-39 watch-once flake, AC-27 status stale, charter out-of-bounds vs R-23 (owner's charter), Inbox frames localhost directly. F-30 (key in old log) handled now via A-59.
- Next round candidate (scyg, 20 Dec): one shared check for add/extend/approve used by CLI and ingest; events.as({by}); checklist.propose repo-root research path; rename the checklist drop's owner/by fields so ingest's identity refusal has no exception.

### Dropped for good (owner A-70, 22 Dec): do not propose again
C-27 phone figures under 1 s (5ku9 half landed), C-29 maybe-stuck look (af2g server half landed), C-31 project names on screen, C-35 sidebar working count. The tool moved them to the "next round" list: leave them off the next checklist. Findings F-31, F-33 stay open but owner-dropped.

### Round 7 (approved 2026-12-23, by 12-29, $65): split
Briefs: atelier/briefs/r7-tasks.md. Three slots; the owner's UI fixes (pxjg, f8dm, s5dq) go first.
- C-38a diagnosis + lib/agent-needs.mjs (backend, opus, $10), at once → C-38b fixes, sized from its report (~$12) → owner switches on after 25 Dec → real task in each active project.
- C-38b, sized 23 Dec from docs/agent-account-gaps.md (~$22, not $12: eight gaps found, not one): 1 relay + Python folders (backend, opus, $10, after xg4m) · 3 tests as the account (backend, sonnet, $3, after xg4m) · 2 tools and add-ons (backend, sonnet, $4, after 1 and 3) · 4 switch refuses with a reason + stale lead process (backend, sonnet, $5, after 2 and 6jsq). Added 23 Dec (request ryur): a Python for the account so the security-guidance add-on works (backend, sonnet, $3, after 6yv4). Owner answered the four decisions 23 Dec (A-79, all as suggested) → 5 read-only copies of the test models and Tuesday's artwork (backend, sonnet, $5, after 4mf8 and 66uc). Nothing of the owner's is copied before the switch-on approval.
- C-42 watch (systems, sonnet, $4), at once: bin/atelier.mjs, lib/events.mjs.
- C-43 videos (backend, sonnet, $3), at once: lib/dashboard.mjs.
- C-41 devices (backend, sonnet, $4) after C-43 (same file).
- C-40 cancel and waiting (backend, sonnet, $6) after C-42 (bin/atelier.mjs).
- C-39a accept/decline server (backend, sonnet, $7) after C-40 and C-41 → C-39b screen (frontend, sonnet, $5) after C-39a and s5dq (app.js).

### Round 8 (proposed 2026-12-26): see and try the project board, design only
Owner's idea: atelier/briefs/idea-project-board.md. Research: atelier/research/project-board.md (n6s5; finished before the owner's "explore freely, quality first, pinching is fine", so its scope is corrected in the lead's note; not re-run, because its measured findings don't depend on it).
- One designer task, all three versions ($32, ~9 it, playwright), brief atelier/briefs/r8-board-directions.md. One task, not three: they share the same pictures, data and look, and the PC is short of memory.
- **C-49, added by the owner 26 Dec with their approval ("start implementing it right away"): talk with any lead inside Atelier.** Brief atelier/briefs/r8-talk.md, which is also the contract between the pieces. Server (backend, $9) and look (designer, $12) side by side → screens (frontend, $14, after both). About $35, on top of the $50. No research: it extends messaging that already works, and no approach is being chosen. The leads' own instructions (roles/lead.md: when to use `atelier say`) change last, once it is live. Add the endpoints to contracts/dashboard-api.md when that gate is next reopened.
- **C-50 and C-51, added by the owner 26 Dec (A-97), design only.** Brief atelier/briefs/r8-map-and-pages.md. C-50, the map: the broad view of the same board, tried on the real voice project (designer, $22, after r7wr so it builds on the boards). C-51, tidier project pages (designer, $18, after the map, because it has to know where the map and the conversation live). Beside them a research task ($8): how to work out a big project's parts and links, and keep them true, for round 9's build. About $48.
- **The owner's pick (26 Dec, R-27):** C-46, C-47, C-48 accepted. Rooms as in A, but the front in words only, in C's text style; inside a room it is A with its pictures. The map (C-50) is drawn on this, so its result also shows the new front.
- **The map again, free-form (26 Dec afternoon, R-28).** C-50 was accepted with a note that it is a boxy flowchart, not the Obsidian or Excalidraw feel asked for. Added to this round on the owner's words: designer, $26, brief atelier/briefs/r8-free-map.md, two takes in one page. Assumption (lead): R-27 still holds with it: seen whole, words carry the map and pictures come up when asked for; the rooms' insides are settled again when the owner picks a take. The data work of the first map is reused. The Map tab in the C-51 sample shows the old map. The design gate and round 9's map build wait for this line.
- **C-51 accepted as shown, 26 Dec, no note:** six tabs, and all eight drops in atelier/design/pages/changes.md agreed. Build in round 9 from atelier/design/pages/README.md; its Map tab takes whatever C-53 settles.
- **The montage, tidied (C-55, 26 Dec evening, R-29).** C-53 accepted with the pick: the montage, but fix its look and organisation (levels, keywords, fewer links, a story in time order on picking). Designer, $16, brief atelier/briefs/r8-montage-tidy.md. Design only. The design gate and C-54 wait for it: approving the gate would freeze atelier/design/**. Then round 9 builds from atelier/design/montage/README.md, not free-map's.
- **C-55 accepted 26 Dec with a note that reverses it (R-30):** the simplified map feels like a lot is missing; go back to the earlier, fuller montage, simplified as an extra. Round 9 builds the free-map montage as the map, with a Full / Simple switch (Full first), from both READMEs. Assumption (lead, put to the owner in the design gate): the time-ordered story on picking stays in both views, because the owner asked for it and the note doesn't mention it. No new design round: both views exist and were tried.
- C-38 is carried in (as C-45) and still waits for the owner's switch.
- **C-58, the map built for real, added by the owner 27 Dec ("Let's start it").** Brief and contract: atelier/briefs/r8-map-build.md. No research: atelier/research/project-map-data.md still answers it. Piece 1 data (backend, $9) starts at once beside bcmc; piece 2 picture (frontend, $14, own files) takes the next free slot; piece 3 into the app (frontend, $8) after 1, 2 and 3ban, because it shares app.js; piece 4 names that keep themselves (backend, sonnet, $4) after 3. About $35. Mark the line ready after piece 3 on the owner's own projects; piece 4 may follow.
- Due dates (owner, 27 Dec): specialists never see the round's date, but `checklist propose` demands one and the lead's instructions cap a round at 14 days. The owner said yes (A-103, 27 Dec): a line for the next round, about $3. No --by, --finish or 14-day cap in lib/checklist.mjs (keep the cap on lines); the lead's start-up line and `atelier checklist` in bin/atelier.mjs; lib/ingest.mjs, lib/versions.mjs; roles/lead.md; the round card in dashboard/app.js shows progress and cost in tokens and dollars. Old rounds still read. The safety stops on tasks stay.
- Round 9, after the pick: build the board (small copies of pictures and the board data on the server, the board itself, then notes on pictures). The charter needs one line for it (notes and areas reach the teams): ask with the design pick, not before.

### Round 9 (approved 28 Dec, no note, about $85): the board, notes on pictures, tidy pages
**The split as queued (wins over the first sketch below).** Briefs: r9-areas-notes.md (contract), r9-answers-and-dates.md. Lines: C-64 account, C-65 areas, C-66 notes, C-67 pages, C-68 note first + phone answers, C-69 no dates. Found while briefing: a map subject already is an area, so no second list.
- mkbj areas data (backend $10) → zdy4 area screen (frontend $16) · 5dte note first, phone answers, round card (frontend $12) → cgwz tidy pages (frontend $20) · vhex no dates (backend $5) · jtvf notes data (backend $8) · s4k3 lead commands (backend $6, after mkbj, vhex, jtvf) · marking a spot (frontend $14, after jtvf, zdy4, cgwz). The budgets are ceilings and add up to $91; expect less.
- 28 Dec, request 8def: s4k3 (never started) is replaced by a task with the same brief that may also edit lib/view.mjs, so a lead under the agents' own account can read picture notes. jtvf's contract as built is in the brief.
- Two slots: mkbj and 5dte first.
Lines, in order: the agents' account (moved from C-45, owner's switch) · areas · notes on a spot · tidy pages · note-before-run and phone answers · no dates. Research: project-board.md, corrected by the lead's note in it and by the owner's picks (R-27, R-30). Commit a brief per piece before adding tasks.
- Assumption (lead, on the card): an area opens from the Map (rooms inside, as in version A of design/board); no seventh tab. The Map itself stays the montage.
- The dates on the card (10 Jan) are only what the tool demands; never quote them (R-31).
- Start at once, no shared files: **S1** approve-with-a-note asks first (backend server part, $3) · **D1** no dates (backend: lib/checklist.mjs, lib/ingest.mjs, lib/versions.mjs, bin/atelier.mjs, roles/lead.md, $4).
- **B1** areas data (backend, $10): areas per project (lead sets, up to 8, fixed order), an area on pictures, lines and answers, which picture is current, small copies about 480 px made in the background. Beside it **N1** notes (backend, $9): picture, spot, words, state, kept copy; only the owner closes one (assertOwner); reaches the lead's watch and the specialist's brief. N1 after B1 if they share lib/dashboard.mjs.
- app.js has one writer at a time, in this order: **S2** the ask before running, and the phone answer box (frontend, $4) → **P1** tidy pages from design/pages/README.md, with `for`, `place` and gone quiet from the server, and the "no open task goes missing" check (frontend, $16) → **D2** round card without dates (frontend, $2; or inside P1) → wiring of the areas.
- **B2** area screens (frontend, own files under dashboard/, $16, after B1) → **N2** marking a spot, before and after (frontend, $13, after B2 and N1). Real iPhone checks are the owner's: say so when ready.
- Follow-ups to put in the briefs: LEDGER.md "For round 9" (Map, Pages, Board, Jumps).
- On approval: record the charter addition (notes and areas reach the teams) and ask the owner to add it in the dashboard, since only they edit the charter.

### Round 10 (approved 28 Dec 2026, about $45): finish and protect what is in use
**As queued (wins over the sketch below).** Brief: r10-finish-and-protect.md. C-71 notes, C-72 exact approvals, C-73 nothing stuck, C-74 tests, C-70 account (owner's switch, no task).
fe5q C-74 ($5, first) · cxh9 C-72 ($6) → bbf8 C-71 server ($6) → gzex C-71 screens ($13) → quiet on the map C-73 (frontend sonnet, $5) · pn3g C-73 (opus, $10). Ceilings add up to $45; one runs at a time.
Line numbers: `atelier checklist atelier-ui`. The account line (was C-64) is carried and waits for the owner's switch; no task.
Split, one at a time on this project (owner's setting). Details of each fault are in the candidates list below. Write one brief, with every file listed, before queuing:
- **Tests can't touch the real home** (backend, sonnet, $4), first, because every later task runs tests: lib/home.mjs refuses the default home when loaded by a test run; test sign-ins expire fast and never reach the real dashboard.
- **Exactly what was on screen** (backend, sonnet, $5): lib/versions.mjs fields left out (d35v), attached files by content, charter-save with a base.
- **Never stuck unseen**: runner lockHolder and superviseLeads check the process's start time, resume of a cancelled task, `--after` with a paused dependency (backend, opus, $8); then the map uses the Overview's rule for quiet (backend, sonnet, $3).
- **Picture notes**: a changed note in the Inbox (backend, sonnet, $4: lib/inbox.mjs, lib/versions.mjs) → its Inbox card, and the task page on the shared viewer (frontend, opus, $11).
- Reviews are included; the rest is slack. This round changes the runner, which the charter leaves alone: the owner's approval of the card covers it (said on the card).

### Next round candidates (left over from round 6; the lines above cover some)
- From bbf8's review (28 Dec), small, server: lib/inbox.mjs:220 `detail` should use the lead's words only when they come after the owner's last ones; the refusal "That picture isn't one of this area's any more" also shows for a task's picture under no area, so word it for both.
- From cxh9's review (28 Dec): at 1440x900 the "This changed" and Undo toast covers part of the main button, seen more now that more presses are refused (put it early); a reworded gate request on a branch keeps its version (lib/versions.mjs:76); the old charter-save handler at dashboard/app.js:5704 is dead, delete it.
- From cxh9 (request fkbm, 28 Dec): test/watch-own.test.mjs:52 gives a watch 10 s to start and, if it doesn't, fails with it still running, so the next test can fail with "a newer watch took over" (cause inferred, cost cxh9 a round). Wait up to 60 s, and end the watch before failing. Do it with the other tight start-up limits below (r43t).
- From fe5q's review (28 Dec): a checkout outside ~/.atelier/worktrees (such as runs/5ku9/base) still gets the real home for its own bin/ and lib/: compare with the installed copy's path in ownProgram, lib/home.mjs. Headless runs that imitate a phone aren't recognised as such, so their sign-ins stay 3 days. CLAUDE.md should tell agents to use `atelier`, not `node bin/atelier.mjs`, for real work (from a worktree that now gets a throwaway folder); no role owns CLAUDE.md, ask with README.md.
- **Put early (safety, 325m, 28 Dec): a test can never open the real Atelier home.** rdss's new test imported lib/home.mjs before setting ATELIER_HOME, so it wrote a made-up project and a sign-in into ~/.atelier. Fix at the source: lib/home.mjs refuses the default home when it is loaded by a test run (or an agent's test), with a plain error, and a test for it. Small backend task.
- From cgwz's review (28 Dec): the big map counts a task gone quiet as working, while the new Overview says quiet (two screens disagree, so put it early). Small: "Limit for a day" keeps the old limit in the line above until the cursor leaves the box; dashboard/app.js:4362 and its check in test/docs-tab.test.mjs are leftovers to remove together.
- **Put early (security, d35v, 28 Dec): versions that leave out things the owner sees**, so a press in the up to 15 s before the page hears of the change is still accepted. lib/versions.mjs: V.criterion (proof notes and files), V.finding (reversibility), V.gate (the document's text when it is already on main), V.plan (default budget, the outcomes' wording), V.runChange (role), V.dial (to); attached files count by name, not by contents. Also taking the lead's charter draft from the Inbox sends charter-save with no base, so it could overwrite a charter written meanwhile. Small backend task.
- A changed picture note also shows in the Inbox (rdss, 28 Dec): today only its area says so, in red; lib/inbox.mjs wasn't in any piece's files.
- From knj4's review (28 Dec): pictures on a task's own page open in that page's older viewer, so they have no "Mark a spot"; move them to the shared viewer. A changed picture of another shape puts the marked box in the wrong place: tell leads in roles/lead.md to send the same size, or line it up. test/ui-picture-notes.test.mjs may leave atelier-ui-notes-* folders in the temp folder.
- One rule for "waits for the owner", shared by lib/inbox.mjs and lib/project-map.mjs (runs/mkbj/REVIEW.md). A task's file list can't be widened once it runs, and edits outside it are taken out: it cost 5dte and d35v a round each (28 Dec).
- Test and screenshot runs never sign in to the real dashboard, and never-reused sign-ins expire fast (owner, 22 Dec: "why are there tens of saved devices"; 34 of 38 were used once).
- Tasks that start, stick or come back when they shouldn't: a cancelled task ran again after a resume (tebf); `--after` tasks start while a dependency is paused or queued (g6ex); a dead runner's briefly held lock strands its task (jxby; check what 9n37 already covers).
- `atelier land` on a task whose branch moved elsewhere tests stale worktree files (an8d).
- The watch wakes the lead for its own answers, closes and cancels (9n37 left this out: the actor field is unreliable).
- Team screen names the reviewer's real model (9rvy): lib/team.mjs:61 shows the reviewer dial, so a project with a team or roster model reads wrong there while `atelier project status` is right (rugc). Reuse rugc's rule in lib/metrics.mjs. Also fix the comment on project.teamModel(), which says the dial beats the team model; the runner does the opposite.
- The full test run can hang to its 30 min limit (cwm8; once, 22 Dec, not reproduced, cause unproven). Suspect: tests that start the dashboard on a "free" port wait only for 'listening', so a port taken in between waits for ever: agent-root, answers, inbox, owner-path, passkeys, overview-speed. Fix: one shared helper that retries on 'error', plus a per-test time limit.
- test/restart-leads.test.mjs "old process ended" fails now and then under load (wf8a, 23 Dec; suspect pid reuse or a slow exit).
- test/agent-root.test.mjs "with agentRoot unset, the dashboard reads..." failed once while landing xg4m (23 Dec): the proof file's view link came back null ("http://127.0.0.1:63737null"). Cause unproven; check it isn't a real missing-link race in lib/dashboard.mjs.
- From x82b (request r43t, 26 Dec): start-up waits too short on a busy PC in test/restart-leads.test.mjs (30 s; one setup took 91 s) and test/watch-batch.test.mjs (10 s). Raise them to 120 s and 30 s, change no assertion. Likely also the cause of the "old process ended" line above; check.
- test/drops.test.mjs:115 (an agent hears back within 10 s) went over its limit on a busy PC and stopped 22zc landing (26 Dec); the 10 s is a real promise, so measure it apart from start-up time rather than just raising it.
- test/pace.test.mjs failed twice in a row in s5dq's full-suite check on a busy PC (23 Dec, no failing test named) and passes alone. Each random failure costs a task a whole extra round: worth its own line on "why did the suite fail" (name the file and test in the notes the task gets).
- test/plan-pause.test.mjs:58 fails when the clock ticks between its two sides (cause proven, 23 Dec, stopped 6jsq landing): it calls waitUntil() and then usage(55) again, whose fresh start is a second later. Fix: `const { start } = usage(55)` first, as line 54 does.
- From faqh (request gjpu, 23 Dec): test/one-watch.test.mjs "a newer copy whose sweep is slow still ends up the one watch" (the older copy survived) and one test in test/cancel-stays.test.mjs failed once each in the full suite, and passed alone and on a rerun. Cause unproven; check the first isn't a real two-watches race. Being fixed now, with test/mcp.test.mjs's 3 s limit, in a $3 task outside the checklist (they failed grke too).
- test/one-watch.test.mjs "a newer copy whose sweep is slow" failed again (request 2c4p, 25 Dec: ENOENT on watch.lock, cost 377t a round). Likely cause from reading, not reproduced: the older watch's exit handler deletes the lock just after the newer pid is written into it, and watchCmd never rewrites a missing lock. If so it is a real race too: the watch should reclaim a missing lock. Fix with endOlderWatches below.
- Two real faults found by e87b (request 7awd, 23 Dec). (1) lib/runner.mjs lockHolder: Windows gives a dead runner's process number to another program, so a new runner sees a live holder for up to 2 h and exits, leaving the task marked running with nobody on it: compare the process's start time too. (2) bin/atelier.mjs endOlderWatches: a sweep over 30 s lets the newer watch yield to an orphaned older one: keep waiting for the sweep. Put (1) first: it strands work. Same cause, from 66uc: superviseLeads in lib/tick.mjs trusts the saved process number alone, so a crashed lead may not be restarted; fix with (1).
- test/unused-devices.test.mjs failed once in a full run on a busy PC and passed 3 of 3 alone (me97, 27 Dec). Cause unproven.
- test/chat.test.mjs "messages sent quickly arrive together" got 2 of 3 messages in one wake, and test/ui-page-end.test.mjs had view-transition aborts, once each in a full run on a busy PC (me97, 27 Dec; both pass alone). Check the first isn't a real split wake.
- From qc54 (request vemk, 28 Dec): test/ui-map-api.test.mjs "1440: the tab row stayed (52, 61)" failed once, then 21 runs passed: the tab row sat 9 px lower after Tasks to Map from a scrolled page. Cause unproven; cgwz is asked to look while it checks the new page head. If it finds nothing: check it isn't a real late layout, and never loosen the 1 px.
- When the check fails after merging the latest main, mergeAndPush (lib/runner.mjs:526) points at last-check.txt but never writes that output there, so nobody can see which test failed (6jsq, 23 Dec). `atelier land` has the same gap: it prints only the last 12 lines, which can be a to-do test that isn't a failure at all (89u2, 27 Dec). Name the failed tests in both.
- Rounds lost to an internet or API outage count against a task's rounds (s5dq lost 2, 6jsq 2, 23 Dec): wait for the connection instead.
- From 5dwp: dashboard wording and the "Only problems" filter for the new land-failed event; NEEDS_LEAD in lib/tick.mjs doesn't list it.
- A blocked model is described as "out until it resets" in lib/runner.mjs:632 and lib/metrics.mjs:95: say blocked (8t8a, wording only).
- Contracts, when that gate is next reopened (tnep, ruled fine 23 Dec): list GET /api/agent-account in contracts/dashboard-api.md. Signed in, read only: agentAccountState() with state, running, canSwitch, switching?, warnings?; read only by Settings, Agents' account.
- From ds7u (request nb65, 23 Dec), wording only: a read-only copy that can't be made is logged as "could not publish the agents' CLI copy: ...". Fix: lib/tick.mjs passes its notes list to agentcli.tickPublish, which puts the copy errors there instead of throwing them, with a test.
- An approval that runs a command goes ahead even when the owner's note says no (A-87 and A-90, both 25 Dec: approved with "no ..." notes, so the opposite of what they wanted ran). Put this one first. Before running, when there is a note, show what will run and ask Run it or Don't run it; make Not yet as easy to reach as Approve when a note is typed.
- From cdju (27 Dec): a lost phone. With one passkey stored, it can't be removed without its own Face ID, and the only way back is deleting a file by hand: an owner-only recovery step. Also: tick(), spawnDetached() and syncProject() refuse from a copied home themselves; answers, plan approvals, findings and Settings dials carry no version yet (the page has none to send); from the Inbox, Face ID for a holdout or the trust, autonomy and gate dials comes after the Undo wait (faceRisky() in dashboard/app.js).
- From 6xg7's review (27 Dec): on the task page at 390 px the answer box covers the last suggested answer, so it can't be tapped on the phone (on main before 6xg7; picture runs/6xg7/review-evidence/r3/task-scrolled-main-390.png). Put this one early. Also: remove the dead data-do click handler in dashboard/app.js; opening another project's charter while a charter save is still going can put the saved text in the box now on screen.
- From hnbf's review (28 Dec): in light mode the glow of a single red "1" is much quieter than in dark (asked the owner to look, C-63); one shared class for the three red-count places in dashboard/talk.css.
- README.md line 44 says the phone stays signed in for 90 days; the code says 30 days after it was last used (request 89ff, 27 Dec). No role owns README.md: ask the owner, with the next checklist, to add it to backend's files.
- F-39, and the out-of-date header in test/team-model.test.mjs.
- From 4k2x (request 42km, 23 Dec): `checklist drop` for a lead running as the agent account (lib/ingest.mjs action list, checklistChange, tests test/ingest + test/agent-mode, docs/agent-account-design.md): do it with round 7 line 1. The dashboard shows the raw word "dropped" and counts dropped lines in "N of M accepted" (LINE_WORD in dashboard/app.js). Moved lines carried into a round that is then withdrawn or declined keep carriedTo and are never carried again (lib/checklist.mjs).

### Older candidates (round 5, propose once round 4 is all accepted)
- R-23 stage 1: passkey sign-in on the existing https address (:4443), owner iPhone device test first (~$45). Stage 2: agent Windows account (~$100). Stage 3: Face ID on risky approvals (~$30). Research: atelier/research/owner-action-protection.md.
- Tuesday connector: warm status at start (first call ~16 s), docs point at `node lib/mcp.mjs`, verify the 2026-07-28 MCP handshake path, clearer latest-step text.
- Inbox/events: dashboard clicks send `key`; Windows rotation race; server background events labelled owner; digest --json ~8 s; per-file view signatures in lib/inbox.mjs (8je6).
- Sync: `problem ||=` hides a second problem; retried cancelled tasks resume on the saved-at-cancel commit.
- Tests: repo test for tailscale-serve.ps1 (j8wa, stand-in test exists in runs/stfm).
- Dashboard: 1440 toast covers the dock's primary button for 6 s.
- Project display names (owner 2026-12-20: "rename projects like this atelier ui and tuesday opt and even va assistant to tuesday"): display name per project, aliases unchanged. Owner picked (A-49): atelier-ui → Atelier, voice-assistant → Tuesday, tuesday-opt → Tuesday: voice (inactive), tuesday-opt-visual → Tuesday visual ("turn the opt visual into tuesday visual"; check vs tuesday-visualiser before building).
- Lead lesson: before landing a stopped task, check its worktree for uncommitted work (xhja).

## Milestone M1: the redesign (~$120)
Rough split (to be re-priced from real costs after the design task):
- Design: directions + all screens — ~$25
- Build slice 1: shell, navigation, one-source summary endpoint, Inbox with inline decisions — ~$25
- Build slice 2: project page and task page (live progress, proof) — ~$25
- Build slice 3: office, new project, settings — ~$20
- Reviews, fixes, integration branch + try-on-another-port — ~$15
- Audit — ~$10

## Task graph
| id | role | task | depends on | status |
|---|---|---|---|---|
| tkvt | designer | D1: inventory + two Inbox directions ($10, 5 it) | spec gate | running |
| 68h6 | designer | D2: production-grade foundation (refs, tokens, components, critique x2) + Inbox in B ($16, 8 it) | R-1 | running |
| w9ew | designer | D3 (old): every other screen | — | cancelled 2026-10-25 (owner: feel/motion lacking) |
| 6dug | frontend | Hotfix: live dashboard too slow to switch tabs ($10, 5 it, priority 1) | R-4 | running |
| 57cv | designer | D3: feel and motion, three refined demos on the Inbox ($16, 8 it) | R-3 | running |
| hspr | designer | D4: brand: logos, colour schemes, layouts, combos for owner pick ($20, 7 it) | R-5 (Flow picked) | running |
| ysk4 | designer | D4b: brand round 2 (N1-N11, K1-K3) | R-6 | done, owner picked N1 + K1 (R-7) |
| 6umt | designer | D5: UX research + walkthrough with numbered decisions ($22, 8 it) | R-8 | running |
| — | designer | D6: every screen high-fi in N1 + K1 dark-first, from D5 answers (old D4 brief below + R-3 motion) | owner answers UX decisions | not started |
| 5u8q | frontend | Slice 1: shell + summary endpoint + Inbox (17 it, $90) | design gate (approved 2026-10-26) | APPROVED round 2, on atelier/5u8q, owner to merge |
| 66eq | frontend | Slice 2: Office, project + task pages, plus slice 1 follow-ups (17 it, $90), base atelier/5u8q | slice 1 (merged by owner 21:33) | merged via a7nb |
| xhen | frontend | Slice 3: Projects, Activity, New project, Settings, palette, states, inventory sweep, plus slice 1-2 follow-ups (17 it, $90), base atelier/66eq | slice 2 | merged via a7nb |
| a46b | frontend | Integration: merge latest main (owner's audio proof, conflict in app.js), small slice 3 follow-ups (6 it, $30), base atelier/xhen | slice 3 | cancelled (unsafe revert); replaced by a7nb, merged 2026-10-27 |
| 9pfh | designer | Office characters: references from games, three directions A1-A3 to pick, base atelier/66eq (10 it, $40). Owner request 2026-10-27; next milestone M2 (build of the picked direction as its own frontend slice after slice 3) | owner request | running |
| 3e5b | designer | Office characters reference board: 10-14 numbered style families with real refs, owner picks a type (R-11). Base atelier/9pfh (6 it, $25) | owner: A3 best but all feel cheap | running |
| m87r | designer | Office inspiration board I1-I16 ($25, 6 it) | R-12 | merged 2026-10-28; owner liked 7, 8, 12 (R-15, R-16) |
| vbnh | designer | Office directions: 2-3 original designs from 7, 8, 12, anonymous but personable (8 it, $30), brief briefs/office-directions.md | R-15, R-16 | done; owner: windows yes, lamp no, needs personality (R-17) |
| 37h3 | designer | Office windows: P1-P3 ways to give the glowing N1 windows real character (6 it, $25), base atelier/vbnh, brief inline (copy in briefs/office-windows.md); replaced kydj | R-17, A-6 | done; owner picked P1 (R-18); design gate requested |
| wad8 | frontend | M2 build: Office windows P1 (8 it, $30), brief briefs/office-p1-build.md, base main (37h3 merged), then audit ~$12 | design gate (approved 2026-10-29 "Good") | cancelled: owner kept the current Office (R-19) |
| 5cbr | frontend | Office upgrade: current look, denser, more animated (8 it, $30), brief briefs/office-upgrade.md, then audit ~$12 | R-19 | cancelled: balance off (A-9, R-20), branch kept |
| f2e6 | designer | Office fresh exploration O1-O3 (7 it, $25), brief inline | R-20 | done (~$13); owner picked O1 (R-21) |
| t652 | designer | O1 PC room strip: desks not cropped into each other (4 it, $12), base atelier/f2e6 | R-21 | done (~$6), A-12 + design gate requested |
| mfyp | frontend | Build O1 Panorama + PC Projects nav row (8 it, $30), brief briefs/office-o1-build.md, then audit ~$12 | design gate (approved 2026-10-30) | done (~$8.40), merged 2026-10-30 (A-15), closed; M2 audit running |
| uey2 | frontend | Fix audit findings F-2..F-13 (10 it, $55), base main, brief briefs/audit-fixes-m1.md | audit + owner confirmed F-2..F-4 | queued; owner merges, lead marks fixed |
| — | auditor | End-of-milestone audit | slice 3 | done 2026-10-27 |
| — | auditor | M2 audit | mfyp merged | done 2026-10-30 ($12.27): F-14..F-18 owner, F-19..F-24 lead |
| 5r4a | frontend | Fix M2 audit F-19..F-24 (6 it, $18), brief briefs/audit-fixes-m2.md, base main | M2 audit | merged A-17, closed, F-19..F-24 fixed |
| 3knx | frontend | Polish after M2 (6 it, 4 h, $15), brief briefs/polish-m2.md | A-21 yes | merged 2026-11-01 (A-22), unreviewed, closed (~$4.42) |
| ghjy | frontend | Fix owner-confirmed F-14..F-18 (8 it, $25 → 18 it, $44), brief briefs/audit-fixes-m2-owner.md | 5r4a | merged 2026-11-01 (A-20), closed, F-14..F-18 fixed (~$37) |

## Ready-to-send briefs
- **D4 (was D3; designer, `--base atelier/68h6`, ~8 it, $16, check `atelier verify design`)**: every other screen on the D2 system: Office (playful, clearer; R12), project page (R13-R16), task page (live progress, proof, history; R17-R20), new project (R21), settings (R22), Activity. Same process as D2 (ruling R-1): wireframe each first, only D2 tokens and components (extend the sheet if needed, logged), real content and images, 390/768/1440 light and dark, two critique rounds per screen group, a toast-up hit test on any screen with a dock. Cover every line of atelier/design/inventory.md (R1, AC-9) and mark where each lives. Numbers on every screen must match the one-summary rule (R2, AC-11). Hand-off: DESIGN.md complete for frontend, plus an "Endpoint needs" list for slice 1.

## Build slice briefs (ready once the design gate is approved)
Base: main after the owner merges atelier/6dug (speed fix) and atelier/pjv7 (whole design chain). If not merged, base on atelier/6dug and read the design from atelier/pjv7 with git show. Role frontend, default model (R-9: quality over cost), --files "dashboard/**,lib/dashboard.mjs", check = AC-8 suite, ~12 it, $30 each. One writer at a time (same files), slices in order. Every slice: DESIGN.md Screens/States/Responsive/Accessibility/Copy/Motion for its screens, the Endpoint needs list (read data only, contracts rules 1-5), R-4 speed (AC-18 numbers re-measured), AC-10 security unchanged, proof = the real dashboard on a spare port with real ~/.atelier data: screenshots at 360/390/768/1440 dark and light, webm of the key journey, timings. Never open windows on the owner's screen.
- Slice 1: shell (tokens K1 dark default, N1 mark + favicon, Y1 sidebar, 64 px rail, phone top bar + tab bar, sign in), the one summary on /api/overview (R2, AC-11), Inbox with every item kind, inline decisions, toast-up rules, undo (R9-R11, AC-1, AC-2, AC-5, AC-15). Criteria AC-1,2,5,8,10,11,12,13,14,15,18.
- Slice 2: Office (floors and lit desks, desk data, finished events), project page (Now first, tabs incl. Docs, Rulings, Audits per round S7), task page (stage track, proof, tries, history). R12-R20. Criteria AC-3,4,6,8,9,10,11,12,13,14,16,18.
- Slice 3: Projects list, Activity, New project, Settings (global + per project), palette, empty/error/stale states everywhere, then an inventory sweep (AC-9: every line of inventory.md works). Criteria AC-6,8,9,10,12,13,14,18.
- Then: integration on one branch, try it on a second port (R25), owner tries it, audit.

## Progress notes
- 2026-10-28 eve: shift restart. Contracts reopened (owner quote) and re-approved with the read-only API shapes (contracts/dashboard-api.md). Lead checked uey2/hn3n proof. m87r inspiration board waiting on the owner's pick (design gate). Nothing running.
- 2026-10-26 13:33: owner approved design ("Good"): recommended UX-1..15 answers stand, D6 screens no longer provisional. Owner merged 6dug and pjv7 (whole design chain) into main. Started slice 1, 5u8q, base main. Project total $188.
- 2026-10-26 ~06:00: D6 pjv7 approved (3 rounds, ~$41). Design gate requested (owner). Approval accepts recommended UX answers unless the owner names changes. Spent so far ~$184.
- 2026-10-26: owner picked N1 + K1 (R-7), asked for a full UX walkthrough with research (R-8). Started 6umt D5 ($22). Re-price: spent ~$115; remaining design D5 22 + D6 ~25; build 3 slices ~70; integration ~10; audit ~10: total ~$250.
- 2026-10-25 later: owner picked Flow; colour, layout and logo not settled (R-5). Started hspr D4 brand ($20). Old D4 brief below becomes D5 (base on hspr). Price estimate ~$185.
- 2026-10-25: owner: feel and animations lacking, wants more demos and refined versions (overrule #2, R-3); live dashboard too slow to switch tabs (R-4, AC-18). Cancelled queued w9ew. Started 6dug hotfix (frontend, priority 1) and 57cv feel/motion demos (designer). Design now ~$56 planned (D1 4 + D2 ~22 + D3 16 + D4 ~16) vs ~$35: total will exceed $120 — told owner, new estimate ~$150.
- 2026-10-24 eve: owner chose B's feel but called D1 sloppy, "winging it, no design guide" (overrule #1, ruling R-1, team check AC-17). Cause: lead's D1 brief cut the designer's research/system/critique steps for cost. D2 68h6 follows the full role process. Design line re-priced ~$25 -> ~$35 (D1 $4 + D2 $16 + D3 ~$15); holding the $120 total by keeping build tight. Charter draft gained a "production grade" line.
- 2026-10-24 later: brief approved ("Continue"; taken as accepting the brief's assumptions incl. two directions + one-branch hand-off). Spec, contracts approved by lead. AC-1..7 approved by owner; AC-8..16 team checks. No holdout tests (personal scale; reviewer + end audit cover). Designer D1 tkvt started.
- 2026-10-24: shift start. Brief already drafted. Charter drafted to atelier/CHARTER-draft.md (CHARTER.md is owner-only); sent owner a play-back + two questions. Next: once charter/brief approved, write SPEC + ~10 criteria, self-approve spec, start designer.
