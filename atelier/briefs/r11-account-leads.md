# C-75: leads and agents keep working under the agents' own Windows account

On 2 January 2027 the owner switched the account on (02:35) and had to switch it off again (07:03). Two faults. The
owner approved up to $8 for both pieces together (A-127). The account is OFF now: leave it off. Only the owner
switches it, in Settings.

## What was seen
1. **A lead never speaks.** tuesday-opt-visual's lead was started as the account at 06:49 and 06:51. Its process
   lived, but no transcript was ever made for its folder under `C:\atelier-agent\home\claude\projects`, so the owner's
   messages went unanswered. Very likely cause, NOT proven: Claude's "do you trust this folder?" question, waiting in a
   hidden console. `C:\atelier-agent\home\claude\.claude.json` records trust only for `clones/atelier-ui/.repo`, and
   `lead()` in bin/atelier.mjs takes trust for granted (`trusted = asAgent || ...`). Task agents run with `-p` and
   aren't asked. Nothing told the owner.
2. **The account was locked by Windows.** At 07:00 both running tasks (ayhw in atelier-ui, 2wtd in voice-assistant)
   failed with "The referenced account is currently locked out and may not be logged on to". ayhw lost two rounds in
   ten seconds. It came during or just after ayhw's full test run (06:51 to 07:00). Cause unknown. Suspects: a test,
   or something an agent runs, signing in as the real account with a wrong password. Windows unlocks it by itself
   after its lockout time.
3. ayhw's full suite, run as the account, failed on test-home.test.mjs (two tests: "a test run: the incident's import
   lands in a throwaway folder", "an agent's shell: ..."), ui-fresh-reads.test.mjs ("a build whose git has finished,
   but whose output another program holds open, still ends") and one more. Tests also inherit ATELIER_VIEW and reach
   the real `C:\atelier-agent\view` (request bv33).

## Piece 1: a lead starts and answers under the account
- First prove the cause with a real start as the account, on a made-up project in a throwaway Atelier home, and write
  what you saw. If it isn't the trust question, fix what it really is and say so.
- The owner's rule (A-127): switching the account on also covers the folders of projects **they already trust**
  themselves (`folderTrusted` in bin/atelier.mjs). Record it for exactly those projects' lead checkouts, nothing wider
  (never a parent folder, never every folder). A project the owner hasn't trusted is refused in plain words, with the
  next step, as today's Inbox item does. A project trusted after the switch must work too, at its lead's next start.
- The account's `.claude.json` is also written by Claude itself: keep everything else in it, write it safely (temp
  file plus renameRetry), and don't lose a change made by a running session. It sits in a folder the agents can write:
  follow the same care with links as `prepareLead`. Never print it or read credential files.
- `lead()` reads `asAgent` once, so a Restart after the switch keeps the old account: read it again at every launch.
- A lead whose session hasn't opened a few minutes after its start (no transcript newer than the start) tells the
  owner once, in the Inbox, in plain words with the next step. No restart loop.
- Done: tests for each point above; and as proof a run log of a real lead, as the account, on a made-up project, that
  starts and answers one message. Remove the made-up folders and their trust lines afterwards.

- **After review 1 (2 Jan):** do the first "Must fix" in runs/6zq7/REVIEW.md (a lead that ends, or fails to start,
  before it ever opened: one Inbox item, no restarts), and correct the note in PROGRESS.md its first follow-up names.
  Ruling on the second "Must fix" (the setup script's `where.exe atelier` check): it moves to piece 3. Only the owner
  runs that script, and the account stays off until piece 3 is in, so it doesn't hold this piece back.

## Piece 2: a locked account is never caused by us, and never costs rounds
- Find what locks it: read every test and script that can start something as the account (bridge, agentgit,
  agent-relay, agentsignin, signin-claude, agent-account scripts) and say which can send a wrong password. Don't lock
  the real account to prove it. If the cause can't be proven, say so plainly.
- When the bridge says the account is locked out, the runner waits and tries again, as it does for a dropped
  connection (C-77, lib/runner.mjs), without counting the round; the check command is treated the same. The owner hears
  once if it lasts over 30 minutes.
- The same for a lead: piece 1 leaves a lead off after a start that failed. When the reason is the lockout, it starts
  again by itself once the lockout has passed. Any other reason still waits for the owner's Start.
- Item 3 above: the named tests pass when the suite runs as the account, and tests clear the agents' variables. No
  assertion is loosened to get there.

## Piece 3: an agent can't reach the owner's consoles (added 2 Jan, needs the owner's yes to its cost)
Piece 1 found that a program running as the account can attach to the hidden consoles of the owner's own leads and
read them (`AttachConsole`, then `CONOUT$`). If it can also type there, an agent could act as the owner, which the
charter forbids. So the account stays off until this is closed.
- **First, measure, on made-up consoles only.** Start a hidden console as the owner, the way `atelier lead` does, and
  try from the account: attach, read, type. Attach by process number to that one process and nothing else: never list
  or sweep processes, and never attach to a real lead. Write down which of the three work.
- **Then find out why it is allowed, and close it at the cause.** Ideas, none tried: rights on the owner's process or
  console that refuse the account; starting the account's programs on a desktop, window station or logon session of
  their own; starting the owner's leads where the account can't attach. Look the Windows behaviour up in Microsoft's
  documentation rather than trusting memory. Choose the one that protects every owner console (leads, runners, an
  ordinary terminal), not leads alone, and say what it doesn't cover.
- Also try the near relatives from the account, on a made-up window only: sending it keys or messages, and reading the
  clipboard. Fix them if the same change does; otherwise report them, don't widen the task.
- It must not break what works under the account: leads, task agents, the browser tool, git.
- Done: a test, or a script where a test can't run as the account, in which the attach is refused; a run log showing it
  worked before and is refused after; and piece 1's gaps 9 to 11 in docs/agent-account-gaps.md (text in commit
  9702ded, which was taken out only because the file wasn't on that task's list; in gap 9 the code is now in lib/tick.mjs, not lib/lead-open.mjs), with 11 brought up to date.

- Also here, from piece 1's review: `atelier/scripts/agent-account-setup.ps1` (the "'atelier' is the agents' own copy"
  check) expects `where.exe atelier` to list `atelier.cmd` first, but the plain `atelier` now comes first. It must pass
  when both are in the agents' tools\bin, and still fail when the first one found is anywhere else. Say in
  docs/agent-account-design.md that tools\bin holds both files.

## Rules for all
Never touch the real `~/.atelier`. Plain English in every message. If the guard refuses something you need for the
proof, stop and ask; don't work around it.
