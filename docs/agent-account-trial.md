# Agent account trial: what each result means

`atelier/scripts/agent-account-trial.ps1` tests, on this PC, whether Atelier's agents could run under their own Windows account (R-23 stage 2; the unknowns in rows 3 to 6 of `atelier/research/owner-action-protection.md`). It makes a throwaway standard account, `atelier-trial`, and temp folders: `C:\atelier-agent-trial` (open only to you, SYSTEM and administrators, then granted folder by folder; on that folder itself the test account may only read its attributes and list the names in it, which node needs to start there) and, for check 4 only, `atelier-agent-trial` under your TEMP folder. The first run kept everything under TEMP, and node, git and Claude Code broke there because they examine every folder above where they work, which the test account may not. At the end it deletes both, even if something fails. It never touches your real repos, and it never reads your secrets: it only checks that the test account is refused.

**Run it** from an administrator PowerShell, in the Atelier folder:
`powershell -NoProfile -ExecutionPolicy Bypass -File atelier\scripts\agent-account-trial.ps1 -ClaudeLogin`
With `-ClaudeLogin`, a window opens as the test account and runs Claude there (look on the taskbar if you don't see it). Sign in with your usual Claude account, then type `/exit` (don't log out: check 9 uses that sign-in). If Claude quits before your sign-in is saved, that window stays and offers to start Claude again. If the window itself closes early (on the second run it closed with exit -1073741510, which means its console was closed or got Ctrl+C), the trial window says so and offers to open it again, up to 3 times, or to skip. If you never finish signing in, check 9 is **skipped** with that reason, never failed, and the rest of the trial carries on. The sign-in's files go with the test account's profile at cleanup. Without `-ClaudeLogin`, check 9 is skipped. `-DryRun` prints every step and changes nothing. Running it twice is safe. It takes about 5 minutes.

**Or start it from the Inbox:** approving `atelier\scripts\agent-account-trial-launch.ps1` asks Windows for an administrator window (choose Yes; it may wait on the taskbar), runs the trial there with `-ClaudeLogin`, and keeps that window open until you press Enter.
The Inbox approval returns at once, saying the trial is running. The full output is saved as it goes to `.atelier\runs\agent-account-trial\trial.log`, and the lead reads the results there afterwards.

Each check prints **PASS**, **FAIL** or **SKIP** with a plain reason. A FAIL tells us the plan must change. It doesn't mean something is broken today.

| # | Check | PASS means | FAIL means |
|---|---|---|---|
| 1 | Can't list your user folder | Windows' default rights already keep a second account out of your files | A folder above your files is shared with all users; fix that before Option B |
| 2, 3 | Can't open your dashboard secret or Claude sign-in file | The two files an agent could use to act as you are out of its reach | Someone widened the rights on that file; nothing was read |
| 4 | Can work in a granted folder inside your profile, with plain files, node and git | Agents' runs and clones can stay where they are today, granted folder by folder | Agent folders must move outside your user folder; the reason says which tool refused and why |
| 5 | Can't read or change a stand-in for owner state | Files kept out of its folders (board, asks, criteria) are safe from it | The rights plan doesn't hold here |
| 6 | The bridge pipes a program as the account, line by line, with no window | The runner can start agents as that account and keep the stream-json pipe (unknown 3) | Needs a compiled helper or OpenSSH, as the research's fallback says |
| 7 | Closing the job ends the program and all it started | Stopping an agent ends its whole tree, though it runs as another account | Stopped agents would leave stray processes |
| 8 | Claude Code starts as the account | A copy outside your profile runs for it (unknown 4, part 1) | It needs its own install |
| 9 | Signed in, Claude answers a prompt in stream-json beside your sessions | Agents can use your plan from their own account (unknown 4) | Read the reason: plan or a clash with your sessions. No finished sign-in gives SKIP, not FAIL |
| 10 | The planted hooks run for the test account | The git test below is real: the trap was armed | The git checks prove nothing; tell the lead |
| 11 | Your git refuses to work inside its repo | Git's ownership check holds, and your config doesn't trust every folder | Something trusts its repo; its fsmonitor could run as you |
| 12 | Fetching its branch runs none of its code as you | The owner-side runner can collect agents' work by fetch (unknown 5); the reason says whether `-c safe.directory=<that folder>` was needed | Its code ran as you: the runner must not fetch this way |
| 13 | With the OWNER RIGHTS rule it can't re-lock its own files | You can always read agent run logs (unknown 6) | The rule doesn't hold here; logs need another guard |
| 14 | Without the rule it can lock you out | Proves the rule in 13 is what protects you | 13's PASS doesn't prove anything |

**Not covered here:** building the real agent account, moving agent state behind a drop folder, and changing the runner. Those are later R-23 stage 2 tasks, and they use what this trial finds.

**If it stops early or can't clean up**, it says so. Run it again: it removes its own leftovers first. It only deletes an `atelier-trial` account if that account carries its own description. It deletes the test account's profile folder before the account. If Windows is still holding that folder, it keeps the account, switched off, and says so: restart the PC and run it again, and it finds the account and removes both. It also removes profile folders left by trial accounts that no longer exist.
