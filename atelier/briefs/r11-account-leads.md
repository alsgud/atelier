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

## Piece 2: a locked account is never caused by us, and never costs rounds
- Find what locks it: read every test and script that can start something as the account (bridge, agentgit,
  agent-relay, agentsignin, signin-claude, agent-account scripts) and say which can send a wrong password. Don't lock
  the real account to prove it. If the cause can't be proven, say so plainly.
- When the bridge says the account is locked out, the runner waits and tries again, as it does for a dropped
  connection (C-77, lib/runner.mjs), without counting the round; the check command is treated the same. The owner hears
  once if it lasts over 30 minutes.
- Item 3 above: the named tests pass when the suite runs as the account, and tests clear the agents' variables. No
  assertion is loosened to get there.

## Rules for both
Never touch the real `~/.atelier`. Plain English in every message. If the guard refuses something you need for the
proof, stop and ask; don't work around it.
