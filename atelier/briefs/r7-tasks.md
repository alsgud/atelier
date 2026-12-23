# Round 7 task briefs (approved by the owner 23 Dec 2026)

Shared rules: read atelier/TASTE.md and CLAUDE.md. Tests and trial runs use a throwaway ATELIER_HOME, never the real
~/.atelier, and never port 4747. Nothing you start may be left running. Causes named here come from reading the code:
confirm each with a failing test before you fix it. Stay in your task's files; other round 7 tasks work beside you.

## C-38a Find out why projects' tasks can't start under the agents' account
The owner switched the account off on 21 Dec (local) because voice-assistant's tasks couldn't start (its asks A-745 to
A-748) and tuesday-opt-visual had trouble too (its ask A-35). Strong lead for voice-assistant: `uv` is in
C:\Users\oiyew\.local\bin, inside the owner's profile, which the account can't open. A-35's cause (the MCP settings
copy) was fixed in 0a95e06; notes and lessons in ec6b08f; landing from clones in 4a622fb, f8996cf, 71ccc15. Task 8tzk
also hit "detected dubious ownership" when leftover work was saved at cancel. Design: docs/agent-account-design.md.
1. For each active project (atelier-ui, voice-assistant, tuesday-opt-visual, realmillion), list what a task needs from
   start to landing: tools on Path, setup command, suite, check commands, run settings, package caches, model files,
   git remotes, MCP and browser tools, folders outside the repo. Mark what the account can't reach, with the evidence.
2. Prove it with real starts as the account, on throwaway copies of the repos and a throwaway ATELIER_HOME. Setup, a
   quick check and a commit are enough; no paid model calls beyond one tiny run per project.
3. Build `lib/agent-needs.mjs`: given a project, it says in plain words what would stop its tasks under the account.
   It reads only. The switch-over will use it later to refuse with a reason instead of breaking a project.
4. Write docs/agent-account-gaps.md: each gap, its fix, the files the fix touches and its size, in build order.
Never: change the real config.json, the real account, its folders' permissions or its password; copy the owner's keys,
sign-ins or .env files anywhere the account can read (if a project needs one, list it as a decision for the owner).
Out of scope: the fixes themselves, and switching the account on.

## C-38b The fixes (split 23 Dec, from docs/agent-account-gaps.md: read it first, gap numbers are its)
For all four: the agents' account stays switched off. Never change the real config.json, the account, its password or
any existing folder's permissions, and never copy the owner's keys, sign-ins or .env files. Real starts as the account
use throwaway copies and a throwaway ATELIER_HOME; remove what you made and leave nothing running.

### C-38b-1 Long command lines and Python's folders (gaps 1 and 2)
Files: lib/bridge.mjs, lib/bridge.ps1, lib/agent-relay.mjs (new), lib/agentcli.mjs, their tests.
1. A relay, started as the account with a short command line, starts the real program with its full arguments. Program
   and arguments travel in an environment variable, which the relay removes before it starts the program. Arguments
   arrive exactly as sent (quotes, spaces, newlines, trailing backslashes, non-English letters, empty ones). Input,
   output, exit code, and stopping the whole process tree work as they do without the relay. If the relay idea fails in
   practice, stop and say so with the evidence; don't build a second design.
2. Agent runs get TEMP, TMP and the uv cache in the account's own Windows profile, and PYTEST_ADDOPTS=-p no:cacheprovider
   added to any value already set. The account makes the folder itself on first use, so the owner need not run the
   setup again. Old temp files there are cleared as the account. Leave the current folder rights alone.
Proof as the account: a 3,000 character launch line, a 1,100 character git commit message, a stop that leaves no child
running, and Python's mkdtemp finishing.

### C-38b-2 Tools and add-ons agents are missing (gaps 3, 5 and 6), after 1 and 3
Files: lib/agentcli.mjs, lib/bridge.mjs, test/agentcli.test.mjs. Publish real copies (not scoop shims) of uv, ffmpeg and
ffprobe to tools\bin, refreshed when the owner's change; a tool the owner lacks is skipped quietly. Put ImageMagick's
folder on the account's Path when it is installed. Publish the frontend-design and security-guidance add-ons under
tools\plugins and point agents there. Leave out gh and tailscale. The scheduler calls publish often: when nothing
changed it must cost next to nothing. Proof as the account: voice-assistant's setup and its quick check finish on a
throwaway copy (about 1.8 GB of downloads; delete it afterwards).

### C-38b-3 Atelier's own tests pass as the account (gap 4, and request bw67)
Files: test/agent-signin, agent-roles, agentcli, restart-leads and lead-model test files. Bring over only the test
changes of ec6b08f, and the test change of 6d641ff. (ec6b08f is already in main's history and d22299d took its test
changes out again, so a cherry-pick may bring nothing: take those files' contents from the commit.) Find out why restart-leads fails as the account; if the cause is in
atelier/scripts/restart-leads.ps1, report it with the fix instead of loosening the test. Tests keep checking what they
check today for the owner. Proof: the full suite as the owner, and those five files as the account.

### C-38b-4 The switch refuses with a reason (gap 8, and request bw67), after 2 and C-40
Files: bin/atelier.mjs, lib/agentcli.mjs, lib/agent-needs.mjs, lib/owner.mjs, lib/tick.mjs, the design doc, tests.
1. Move the lead's launch settings from bin/atelier.mjs to leadSettings in lib/agentcli.mjs (see 304aec5). agent-needs
   then checks that a lead can start; with the relay, length alone is no longer a stop. Also from xg4m's review: check
   that PYTEST_ADDOPTS is set; see programs behind `VAR=x python`, `call ffmpeg` and `.venv\Scripts\python.exe`; and
   whyNot's comment should say "no known cause", not "nothing stops it".
2. Switching the account on asks agent-needs about every active project and refuses with its sentences if one would
   break. Switching off always works. The switch-over also publishes the agents' copy of Atelier before any task can
   start: the old copy has no relay and refuses every start, and one scheduler pass can finish a waiting switch-over
   and start tasks with settings it read before (from zrvs's review; confirm with a test; the
   fix may be in lib/tick.mjs). agent-needs must drop its length and Python-folder stops now that zrvs has landed, and
   docs/agent-account-design.md lines 98 and 155 still put TEMP inside home: correct them.
   From 6yv4 (M-7): the switch-over must publish the tools and add-ons too (agentcli.publishExtras or tickPublish)
   BEFORE it asks agent-needs, or it refuses over uv and ffmpeg that were never copied: the tick copies them only once
   the account is on. agent-needs must also stop saying frontend-design is missing (6yv4 publishes it).
   Lead's ruling, 23 Dec (request ryur, corrects M-7): do NOT simply drop the security-guidance limit. Its hook needs a
   Python 3 the account can find, or it quietly does nothing. agent-needs looks for that Python where the account would,
   and says in plain words that agents would lose their security warnings when there is none. That is a warning shown
   before the switch, not a reason to refuse it. A separate task gives the account a Python.
3. `atelier lead` trusts a saved process number alone, so after a crash or reboot it can say "already running" and start
   nothing. It must check that the process really is that project's lead before refusing.

### C-38b-5 Read-only copies: AI models and Tuesday's artwork (gap 7, owner's answer A-79), after 4mf8 and 66uc
Files: lib/agent-shares.mjs (new), lib/agentcli.mjs, lib/bridge.mjs, lib/agent-needs.mjs, lib/owner.mjs, the design doc,
tests. The owner's answer: read-only copies of (a) only the AI models voice-assistant's tests use, up to 4 GB, and (b)
Documents\tuesday-assets for tuesday-opt-visual. Never .tuesday, .mem0, OBSIDIAN_API_KEY or any sign-in: agents go without.
1. Copy both under the account's tools folder, readable but not writable by the account, with no change to the rights of
   any existing folder. Refresh when the owner's change; when nothing changed it must cost next to nothing, and a large
   copy must never hold up the scheduler. An interrupted copy is never used as if whole. Check free disk space first.
2. Point agent runs at them: HF_HOME and TORCH_HOME for the models (a library that must write lock files beside a model
   is the known risk: try one real model test), and whatever tuesday-opt-visual's code uses to find its artwork. If it
   has a fixed path inside the owner's folder, don't edit that project: write down the one-line change it needs.
3. What is shared is a fixed list in code. No agent, project setting or drop file can add to it. Links or junctions
   inside a shared folder that lead outside it are not followed.
4. agent-needs stops naming these two as missing once they would be copied, and says plainly that the Obsidian key and
   the owner's own data are left out on purpose. That is a note, not a reason to refuse the switch.
5. Two lines for docs/agent-account-design.md, from 4mf8 (request 7nmx): the security-guidance hooks run on a copy of the
   owner's newest Python (standard library only) in tools\python\<id>, last on the account's Path, with the add-on's
   state in the account's own profile; only the newest two copies are kept, so a `python -m venv` made on an older one
   must be made again (uv projects are unaffected). Check it against the code as landed.
6. From 4mf8 (request jbhr): PYTHON_FIX in lib/agent-needs.mjs says to install Python for all users with its launcher. The
   account now gets a copy of the owner's own Python, a per-user one included, so say "Install Python 3.10 or newer from
   python.org." Correct the comments beside it that say 4mf8 is still to come, and call agentcli.ownerPython directly.
NOTHING OF THE OWNER'S IS COPIED YET: the real copy may start only as part of the owner switching the account on. Build
and prove it with made-up artwork files and one public model downloaded to a throwaway folder; delete both afterwards.
Do not open or list what is inside Documents\tuesday-assets beyond its total size.
Proof as the account: it reads a sample of each, is refused when it tries to write, change or delete one, and one real
model test passes from the read-only copy.

## C-40 A cancelled task stays cancelled; a waiting task waits
1. tebf ran again after a cancel. Likely: tick() reads all cards, then acts minutes later on that old list.
   resumeDeadOnce, extendOnce, the waits_on pass, the daily-budget pass and the "running" write after spawn all save a
   status without looking at the card as it is now. Every such write must re-read the card and leave a cancelled, done
   or stopped one alone. The runner must also never write a status over a cancel.
   `atelier resume` and `answer` on a cancelled task should refuse in plain words; `retry` is the deliberate way back.
2. g6ex started while a task it waited on was paused or queued. A task made with --after starts only when every task it
   waits on is done, whichever way it gets back in the queue (answer, extend, resume, retry, budget, dead runner).
   If one it waits on was cancelled or failed, it stays waiting and the lead is told once.
3. jxby: a dead runner's lock, held briefly by another process, stranded its task. Check what 9n37 already covers and
   fix only what is left.
Tests: a cancel landing in the middle of a tick for each path above, and each way back into the queue.

## C-42 A lead isn't woken by its own actions
The lead's own `close`, `cancel`, `answer`, `approve` and `land` come back on its watch as TEAM lines: seen three
times on 23 Dec after `atelier close`. 9n37 left this out because the event's actor field was unreliable. Find out
where the actor is wrong or missing, fix that, then have the watch skip events the project's own lead caused. Never
skip: anything the owner did, anything a specialist, the runner, the scheduler or another project's lead did, and the
result of a landing that finishes or fails after the lead's turn. When the actor is unknown, wake the lead.
Tests: each of those, plus the once-only wake on a mixed batch.

## C-43 Videos in the Inbox play, on PC and iPhone
lib/dashboard.mjs sendAttachment and serveEvidence send files as a plain 200 stream. iOS needs byte ranges, and an mp4
with its index at the end doesn't play without them. A GET with a Range header answers 206 with Content-Range and the
right bytes (open-ended, suffix and `bytes=0-1` forms); a bad range answers 416; a plain GET carries Content-Length and
Accept-Ranges: bytes; HEAD works. Check any other route that serves video or sound the same way. Sign-in checks, view
signatures and content types stay as they are. A closed connection must close the file. Use one shared helper.
Proof: an mp4 with its index at the end playing in a headless browser through the real page, before and after.

## C-41 Saved devices are only the owner's
34 of the owner's 38 saved devices were test and screenshot runs that signed in to the real dashboard once.
1. A sign-in that is never used again after its first day drops off by itself within a few days; one used again keeps
   the 30 days. `seen` is written at most hourly, so use a mark that can't mistake a phone used only in its first hour
   for one never used. Existing entries follow the same rule, so today's leftovers clear without the owner doing it.
   Never drop the device making the request.
2. Find what makes agents sign in to the real dashboard (standing orders, role prompts, tests, scripts) and point them
   at a throwaway ATELIER_HOME on a spare port. Add one line to prompts/standing-orders.md.
Out of scope: the look of the Settings screen, and passkeys.

## C-39a Accept or Decline on agents' project changes (server side)
Today a lead's `project role add|remove`, `setup`, `suite` and `runenv` apply at once from the command line, with only a
"just so you know" line. From an agent's drop file they are kept as pending in run-changes.json (lib/ingest.mjs
projectChange), with no way to accept them. Make both the same: a change made by anyone but the owner is kept pending
and nothing changes until the owner accepts it. Accept applies exactly the change shown, through assertOwner and the
same Face ID and version checks as the other risky approvals (lib/owner-signatures.mjs); if the project has changed
since, refuse and show it afresh. Decline keeps a record, with the owner's note. The lead hears either answer on its
watch as an owner decision. The owner's own changes apply at once, as now. A pending change is an Inbox item that waits
on the owner and counts as one (lib/inbox.mjs, atelier digest, lib/mcp.mjs).
Also from request 42km: a lead running as the agents' account can use `checklist drop` (lib/ingest.mjs action list and
checklistChange, tests in test/ingest.test.mjs and test/agent-mode.test.mjs, a row in docs/agent-account-design.md).
Write down the exact item fields and actions for the frontend task that follows.

## C-39b Accept or Decline on agents' project changes (the screen)
The Inbox item: one plain sentence on what would change and for whom, old and new shown clearly, Accept and Decline
with an optional note, Face ID like the other risky approvals. It follows the existing item patterns; nothing new in
style. Also: LINE_WORD in dashboard/app.js needs the word for a dropped checklist line, and dropped lines must not
count in "N of M accepted".
Also two sentences about sign-ins, wrong since C-41 (request mgdp). Sign-in card help: "It stays signed in until 30 days
after you last use it, or 3 days if you only use it on the first day." Settings, Devices note: "until 30 days after it
was last used (3 days if it is only used on its first day)." Screenshots at 390 and 1440 on a throwaway home.
