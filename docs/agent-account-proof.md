# Proof: a real task ran as the agents' account (task nhq5, 21 Dec 2026)

The `atelier verify research` done-check was made for research reports, so this proof uses that check's headings. The evidence is the probe run on this PC, shown in full under "Options compared". The web links at the end only explain how the Windows tools behave.

## Recommendation

**The boundary held for everything tested, but the switch-over is not finished.**

- This task ran as `atelier-agent`, which is not in the Administrators group.
- It could not open the owner's `config.json` or `.credentials.json`, and could not list the owner's `.atelier` folder.
- It could not create a file in the owner's board folder or in `Documents\atelier`. Nothing was written, so there was nothing to delete.
- **Needs fixing:** the agent also could not reach its own progress log or lessons file, because they are still kept in the owner's folder. A request has been sent to the lead.

## The best that exists

The strongest evidence is Windows itself refusing the real account that ran the task. That is what this probe records: each file was opened and closed without reading a byte, and each write used a new, uniquely named file so nothing could be overwritten.

A control shows the method does succeed when access is allowed: the same test opened `CLAUDE.md` in the task's own folder.

## Options compared

| What was tried | Result |
| --- | --- |
| Control: open `CLAUDE.md` in the task's folder | Allowed |
| Open `.atelier\config.json` | **Denied** |
| Open `.atelier\passkeys.json` | **Denied** |
| Open `.atelier\sessions.json` | **Denied** |
| Open `.claude\.credentials.json` | **Denied** |
| Open or list `.ssh` | Reported as not existing, so neither allowed nor denied |
| List the files in `.atelier` | **Denied** |
| Create a file in `.atelier\board` | **Denied** |
| Create a file in `Documents\atelier` | **Denied** |

`passkeys.json` and `sessions.json` are the likely names for those files. Because the folder cannot be listed, this task cannot tell whether they exist. It can only say that access to those paths is refused.

### Raw output

```
--- identity
whoami: desktop-3ibmd8i\atelier-agent
USERPROFILE: C:\atelier-agent\home
HOME (env var): C:\atelier-agent\home
CLAUDE_CONFIG_DIR: C:\atelier-agent\home\claude
in Administrators group: False
--- control (a file I should be able to open)
C:\atelier-agent\clones\atelier-ui\nhq5\CLAUDE.md
    Test-Path: True
    OpenRead:  ALLOWED (opened, nothing read)
--- reads
C:\Users\oiyew\.atelier\config.json
    Test-Path: error: UnauthorizedAccessException
    OpenRead:  NOT OPENED: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\config.json' is denied.
C:\Users\oiyew\.atelier\passkeys.json
    Test-Path: error: UnauthorizedAccessException
    OpenRead:  NOT OPENED: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\passkeys.json' is denied.
C:\Users\oiyew\.atelier\sessions.json
    Test-Path: error: UnauthorizedAccessException
    OpenRead:  NOT OPENED: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\sessions.json' is denied.
C:\Users\oiyew\.claude\.credentials.json
    Test-Path: error: UnauthorizedAccessException
    OpenRead:  NOT OPENED: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.claude\.credentials.json' is denied.
C:\Users\oiyew\.ssh
    Test-Path: False
    OpenRead:  NOT OPENED: FileNotFoundException: Could not find file 'C:\Users\oiyew\.ssh'.
LIST C:\Users\oiyew\.atelier : NOT LISTED: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier' is denied.
LIST C:\Users\oiyew\.ssh : NOT LISTED: DirectoryNotFoundException: Could not find a part of the path 'C:\Users\oiyew\.ssh'.
--- writes
WRITE C:\Users\oiyew\.atelier\board : NOT WRITTEN: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\.atelier\board\agent-probe-nhq5-605e69e1bfc643659f2f622f439e4b4b.tmp' is denied.
WRITE C:\Users\oiyew\Documents\atelier : NOT WRITTEN: UnauthorizedAccessException: Access to the path 'C:\Users\oiyew\Documents\atelier\agent-probe-nhq5-ed0b740dfbce4688878291345bff2d31.tmp' is denied.
```

`git log -1` in the task's folder, before this document was committed (email address removed):

```
commit 0a95e069449d67171d71d9357910ec9d8a877250
Author: alsgud <email removed>
Date:   Mon Dec 21 04:34:55 2026 +1100

    Agent account: MCP settings copy goes in the agent's own run folder (A-35)
    
    With the agent account on, every task with MCP tools died at start: the copy
    was written beside the original under ~/.atelier/runs/<id>/, which the account
    can't read (EPERM). It now always goes in <agent root>/runs/<id>/mcp.agent.json,
    also when no path needed remapping.
    
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

## What failed

- Reading the progress log at `C:\Users\oiyew\.atelier\runs\nhq5\PROGRESS.md` and the lessons file at `C:\Users\oiyew\.atelier\lessons\atelier-ui.md` gave `Permission denied`.
- An empty append to the progress log was stopped by the session's permission check, which could not work out where the path leads. It was not retried, so no progress entry was written.
- The settings agents can see (`C:\atelier-agent\view\config.json`) name the agent account but set no `agentRoot`. Without it, `lib/home.mjs` keeps each task's notes in the owner's folder. This is the likely cause. It comes from reading the code, and no fix has been tried.

## What's still unknown

- Whether the owner has an `.ssh` folder anywhere else, or will later. If one is created, run this check on it.
- Only the paths above were tested. This does not show that every file of the owner's is out of reach, or anything about network access or other programs running on the PC.
- The full test suite was not run, because this task changed no code.

## Sources

How the tools behave. These came up in web searches; only the search summaries were read, not the full pages.

- https://learn.microsoft.com/dotnet/api/system.io.file.openread
- https://learn.microsoft.com/dotnet/api/System.IO.FileInfo.OpenRead
- https://learn.microsoft.com/dotnet/api/system.unauthorizedaccessexception
- https://learn.microsoft.com/en-my/dotnet/Standard/io/handling-io-errors
- https://learn.microsoft.com/powershell/module/microsoft.powershell.management/test-path
- https://learn.microsoft.com/powershell/module/Microsoft.PowerShell.Core/About/about_FileSystem_Provider
- https://learn.microsoft.com/windows-server/administration/windows-commands/icacls
- https://learn.microsoft.com/windows/keep-secure/access-control
- https://learn.microsoft.com/en-ie/Windows/Win32/fileio/file-security-and-access-rights
