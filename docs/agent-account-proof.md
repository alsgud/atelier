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

After the fix, the notes go to the agent's own side, which the account is allowed to write. Lessons go there too, but for now a project's first lessons file on the agent side starts empty, not as a copy of yours (see "Still to do").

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

## Second run, as you again (iteration 2)

The second run of this task ran as your own account (`desktop-3ibmd8i\oiyew`) because agents had been switched back to running as you. Your settings no longer name an agent account. So this time the notes were written to your `.atelier` folder and saved, as they were before agents had their own account. All the denial checks above come from the first run, which really did run as the agent account. They weren't repeated as you, because as you they would prove nothing and would mean opening your sign-in file.

The before-and-after was run again on the code as it now stands on this branch:

```
--- main (0a95e06), settings nhq5 saw {"agentAccount":"atelier-agent"}
agentRoot()=""                  PROGRESS -> <~/.atelier>\runs\8tzk\PROGRESS.md   lessons -> <~/.atelier>\lessons
--- this branch, same settings
agentRoot()="C:\\atelier-agent"  PROGRESS -> C:\atelier-agent\runs\8tzk\PROGRESS.md  lessons -> C:\atelier-agent\lessons
--- this branch, agentAccount off (your settings today)
agentRoot()=""                  PROGRESS -> <~/.atelier>\runs\8tzk\PROGRESS.md
```

## Checks

- `node --test test/home.test.mjs test/agent-account-settings.test.mjs`: 19 tests, 19 pass, 0 fail (as the agent account in run 1, and as you in run 2).
- `node --test test/*.test.mjs`, as you in run 2: 406 tests, 404 pass, 0 fail, 2 skipped. This checkout belongs to the agent account, so git refuses to work in it for you. For that one run, the folder was marked safe through git's per-process setting. Nothing was added to your global git settings. Without that setting, two publish tests fail only because git refuses the folder.

## Still to do (filed with the lead, request md6n)

- This branch only changes `lib/home.mjs`, its tests and this page. `lessonsFile()` in `lib/home.mjs` starts an agent's lessons file as a copy of yours, but the runner doesn't call it yet. That change is in `lib/runner.mjs`, which this task isn't allowed to edit. Until then, the first agent-side lessons file for a project starts empty, and your copy is left as it was.
- When the suite runs as the agent account, some sign-in and folder-permission tests fail. They failed the same way before this change, because those tests need an owner action. Run 1 had fixes for them, but they were in files this task may not edit, so they were taken out. They are on commit `ec6b08f` if the lead wants them.
