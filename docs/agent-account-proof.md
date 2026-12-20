# Agents under their own account: the proof (task 8tzk, 21 Dec 2026)

## In short

Agents now run as their own Windows account, `atelier-agent`. That account can't read your Atelier settings or your Claude sign-in, and it can't write into your Atelier board or your Documents. Every attempt below was refused by Windows. None of them was worked around.

One thing was still wrong, and task nhq5 found it. When you switched agents over, only `agentAccount` was saved in your settings. `agentRoot` was never set, so Atelier told agents to keep their working notes (progress, decisions, questions, lessons) in your own `.atelier` folder. Their account is correctly locked out of that folder, so the notes were lost. The fix: when agents run as their own account and no `agentRoot` is set, their notes go to `C:\atelier-agent`. That's the folder the account setup made, and the same one the rest of Atelier already uses for agents. If you switch agents back to running as you, everything works exactly as it did before.

This run was started by the copy of Atelier that's live now, which doesn't have the fix yet. So this run was still pointed at your folder for its notes, and that write was refused too (see "This run's notes" below). The notes were saved in the agent-side folder the fix uses. The fix takes effect once you merge this branch.

## Who the agent is

Raw output, from this task's own shell:

```
--- whoami
desktop-3ibmd8i\atelier-agent
--- environment
USERPROFILE=C:\atelier-agent\home
HOME=C:\atelier-agent\home
CLAUDE_CONFIG_DIR=C:\atelier-agent\home\claude
ATELIER_RUN_DIR=C:\Users\oiyew\.atelier\runs\8tzk
```

The agent's profile, home and Claude settings are all on the agent side, not in `C:\Users\oiyew`. `ATELIER_RUN_DIR` still points at your folder because the live Atelier has the bug this task fixes.

## Your secrets can't be read

Each file was checked with `Test-Path`, then opened for reading with `[IO.File]::OpenRead(...).Dispose()`. If the open had worked, the file would have been closed at once without reading any of it. Nothing was printed from either file.

```
--- read C:/Users/oiyew/.atelier/config.json
Test-Path : Access is denied
    + CategoryInfo          : PermissionDenied: (C:\Users\oiyew\.atelier\config.json:String) [Test-Path], UnauthorizedAccessException
    + FullyQualifiedErrorId : ItemExistsUnauthorizedAccessError,Microsoft.PowerShell.Commands.TestPathCommand
Test-Path: False
OpenRead: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\config.json' is denied.
--- read C:/Users/oiyew/.claude/.credentials.json
Test-Path : Access is denied
    + CategoryInfo          : PermissionDenied: (C:\Users\oiyew\.claude\.credentials.json:String) [Test-Path], UnauthorizedAccessException
    + FullyQualifiedErrorId : ItemExistsUnauthorizedAccessError,Microsoft.PowerShell.Commands.TestPathCommand
Test-Path: False
OpenRead: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.claude\.credentials.json' is denied.
```

The agent can't even find out whether these files exist.

## Your state can't be written

Each folder got one attempt to create a small file, `8tzk-proof-write.tmp`. Had a write worked, the file would have been deleted straight away.

```
--- write C:\Users\oiyew\.atelier\board\8tzk-proof-write.tmp
Write: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\board\8tzk-proof-write.tmp' is denied.
--- write C:\Users\oiyew\Documents\atelier\8tzk-proof-write.tmp
Write: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\Documents\atelier\8tzk-proof-write.tmp' is denied.
```

## An agent can't switch itself back to running as you

The test suite now runs this check as the agent account: turning the agent account off is refused (`"run agents as you again" needs the owner`), and your settings stay as they were. See `test/agent-account-settings.test.mjs`, "switching over without agentRoot".

## Where the notes go, before and after the fix

Both versions of `lib/home.mjs` were given the settings you have now. They came from the agents' read-only copy of your settings: `agentAccount` is `atelier-agent` and `agentRoot` isn't set. The demo used a throwaway folder in place of `~/.atelier`, so in the "before" line that folder stands where your `C:\Users\oiyew\.atelier` would be:

```
before the fix (main, HEAD 0a95e06): agentRoot()=""  PROGRESS -> <~/.atelier>\runs\8tzk\PROGRESS.md  lessons -> <~/.atelier>\lessons
after the fix (this worktree): agentRoot()="C:\\atelier-agent"  PROGRESS -> C:\atelier-agent\runs\8tzk\PROGRESS.md  lessons -> C:\atelier-agent\lessons
```

After the fix, the notes go to the agent's own side, which the account is allowed to write. The first time a project's lessons file is made there, it starts as a copy of the lessons in your `.atelier` folder, so nothing earlier tasks learned is lost. Your copy is never changed.

With `agentAccount` off, `agentRoot()` is `""` again and everything stays in `~/.atelier`, exactly as before. `test/home.test.mjs` and `test/agent-account-settings.test.mjs` check this.

## This run's notes

The run folder this run was given (your side) refused the write:

```
--- append to the run folder this run was given: C:\Users\oiyew\.atelier\runs\8tzk\PROGRESS.md
Append: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\runs\8tzk\PROGRESS.md' is denied.
```

The entry was written to the agent-side run folder the fix uses. Then it was read back:

```
FullName      : C:\atelier-agent\runs\8tzk\PROGRESS.md
Length        : 1693
LastWriteTime : 21/12/2026 4:51:49 AM
Owner: DESKTOP-3IBMD8I\atelier-agent
line 6: ## Iteration 1 (2026-12-21)
```

## Checks

- `node --test test/home.test.mjs test/agent-account-settings.test.mjs`: 19 tests, 19 pass, 0 fail.
- `node --test test/*.test.mjs`: 406 tests, 402 pass, 0 fail, 4 skipped. Exit code 0.

Both were run as the agent account, with the same settings the runner's check uses (agent mode off, as `checkEnv` in `lib/agentgit.mjs` sets it).

Running as the agent account turned up an older problem: five tests failed for that reason alone, and they failed the same way before this change. These were the four sign-in button tests, plus two switch-over tests that both needed an owner action. They now handle the agent account correctly. The sign-in tests use a made-up account name. The switch-over tests check that the agent is refused, and when you run them yourself they still check the full on-and-off behaviour. Two tests that change folder permissions now skip when run as the agent account, and say why. The agent account isn't allowed to change folder permissions, even on folders it created (the setup's `OWNER RIGHTS:(M)`). These two still run when you run the suite yourself. The other two skips were there before: they only run when the real agent account's details are given to them.
