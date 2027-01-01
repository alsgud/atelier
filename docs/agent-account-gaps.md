# What still stops projects under the agents' own account (C-38a, 23 Dec 2026)

Each project was cloned, checked, committed and landed for real as `atelier-agent`, on throwaway copies. Quotes below come from that log, `~/.atelier/runs/xg4m/evidence/real-starts.log` (named by the heading of the entry). `lib/agent-needs.mjs` finds most of these gaps by reading a project's settings and code.

## In short

- **No project's lead can start.** Windows refuses a command line over 1,024 characters for another account, and a lead's is over 3,000.
- **voice-assistant can't set up.** `uv` is out of reach. With `uv` in place, Python hangs, which nobody had seen yet.
- **Task agents do start in all four projects.** realmillion's checks all pass as the account. atelier-ui's full suite doesn't.
- **Don't switch the account on before gaps 1, 2 and 3 are fixed.** atelier-ui also needs gap 4.

## Project by project

All four cloned, committed, landed (`git -c safe.directory=<clone> fetch`, exit 0) and answered one tiny Claude run (`error: false`, under half a cent each).

| Needs | atelier-ui | voice-assistant | tuesday-opt-visual | realmillion |
|---|---|---|---|---|
| Lead starts | **No** (gap 1) | **No** (gap 1) | **No** (gap 1) | **No** (gap 1) |
| Setup | none | **No**: `'uv' is not recognized` (gaps 2, 3) | none | none; `npm ci` not proven, see below |
| Checks | quick check: 24 pass, 1 skipped | **No** until gaps 2 and 3; then `37 passed` | contract check: `248 checks passed, 0 failed`; browser check: `all passed` | `npm test`: 1,102 pass; `npm run validate`: `0 errors` |
| Full suite | **5 of 550 fail** (gap 4) | not run | none set | the checks above |
| Programs its code starts that are missing | `gh`, `tailscale`, `uv` | `python`, `ffmpeg`, `ffprobe`, `tailscale` | `ffmpeg`, `ffprobe`, `magick` | `ffmpeg` (one music script) |
| Folders outside the repo | `.claude`, `Documents` (features the owner's side runs) | `.tuesday`, `.mem0`, `.cache`, `Documents\tuesday-visualiser`, others | `Documents\tuesday-assets`, `Downloads`, `Tools` | none found |
| Model files | none | **No**: 4.3 GB in `.cache\huggingface` (gap 7) | none | none |
| Your keys | none | `OBSIDIAN_API_KEY` | none | none |

What works for every project: `node`, `npm`, `npx`, `git`, `claude` and `atelier` are on the Path; `atelier verify` runs; the browser tool opens a page; Chrome gets WebGPU (73 frames a second, against 101 as the owner). The account can't open any owner folder tried, including `.atelier\runs`, `.claude\plugins`, `npm-cache` and `ms-playwright`: each says `REFUSED EPERM`. npm and Playwright therefore download their own copies once.

**Git remotes:** agents never push. The owner's side fetches from the clone and pushes, so the account needs no GitHub sign-in.

**Already fixed, checked again here:** the MCP settings copy (`0a95e06`), and "dubious ownership" when saving at cancel. The tidy test "saving at cancel and tidying run as the agent, and the owner takes the work" passes as the account.

### Not proven

- voice-assistant's full suite, its model and sound tests, and whether every test file loads. Loading them hit the trial's 100 s limit with no output, so there may be a further gap there.
- `npm ci` for realmillion was cut off at 110 s while the PC was busy, and wasn't timed again. Its checks passed afterwards in the same clone.
- tuesday-opt-visual's clip check. The file (`atelier/design/share/check.mjs`) wasn't in the base copy, which dates from 21 Dec. It uses `ffmpeg` and `ffprobe`, so expect it to fail until gap 5 is fixed.
- atelier-ui's clone passed the 110 s limit while three others were cloning. Its files were there and everything after it worked.

## The gaps, in build order

Sizes: S is one small change with a test; M touches several files or needs a real start to prove it.

### 1. Command lines over 1,024 characters are refused (M, first)

- **Evidence:** "longest command line that starts": `starts at 1024 characters, refused at 1025 (whole line, program included)`. "a lead's launch line", with 3,024 characters of arguments: `The parameter is incorrect`.
- **Who it hits:** every lead; `git commit -m` with a long message (1,100 characters refused, "git with a long argument"); any check or suite that long. Task agents fit, but only just: 801 characters for a builder, 955 for a designer.
- **Fix:** let the bridge start a small relay as the account, with a short command line, and pass the real program and arguments to it in an environment variable. The relay starts the real program itself, where the cap doesn't apply. That covers leads, git and checks in one place. It is a proposal: the relay hasn't been built or tried.
- **Not enough alone:** moving the lead's settings into a file. It would leave long commits and checks failing, and the file would have to sit where the account can't edit the lead's own rules.
- **Files:** `lib/bridge.mjs`, `lib/bridge.ps1`, a new relay file published with the agents' CLI (`lib/agentcli.mjs`), `test/bridge.test.mjs`. Move the lead's settings from `bin/atelier.mjs` to `leadSettings` in `lib/agentcli.mjs`, so `agent-needs` can measure that line too. Once the relay works, drop the length check from `agent-needs`.

### 2. Python can't make its private folders (M)

- **Evidence:** "python private folders (0o700)": `REFUSED [WinError 5] Access is denied` in the account's `home`, `clones` and `lessons`. Python's `mkdtemp` retries this for ever, so it looks like a hang: `uv sync` ran for 540 s twice without finishing. With temp and cache folders moved, the same setup took 55 s.
- **Cause:** the folder rule that stops the account locking the owner out of its files (OWNER RIGHTS, Modify). Python 3.12 sets a folder's rights as it makes it, and that rule forbids it.
- **Rights tried** ("which rights work"):

| Rights on the folder | Python works | Owner can be locked out |
|---|---|---|
| Today: Modify, with the rule | no | **no** |
| Modify, without the rule | yes | yes |
| Modify plus change-permissions, with the rule | yes | yes |
| Modify plus change-permissions, rule plus change-permissions | yes | yes |
| Full, without the rule | yes | yes |

- **Only today's rights keep the owner from being locked out, so leave them alone.**
- **Fix:** give the account's `TEMP`, `TMP` and uv cache a folder in its own Windows profile (`C:\Users\atelier-agent\...`), where Python works. Runs, clones, lessons and transcripts stay where the owner can always read them. This was proven. The trial moved temp and cache together, so it doesn't show whether the cache has to move.
- **Also:** pytest makes its cache folder inside the clone and hangs the same way. The tests passed, then the run never ended ("the same check as tasks run it"). Set `PYTEST_ADDOPTS=-p no:cacheprovider` for agent runs; that option passed on the command line ("no cache folder in the clone": `37 passed`).
- **Cost:** the owner can't open that temp folder, so clearing it must run as the account.
- **Files:** `lib/bridge.mjs` (`agentEnv`), `atelier/scripts/agent-account-setup.ps1` (make the folder, and remove it with `--remove`), the temp cleanup, `test/bridge.test.mjs`.

### 3. `uv` is in the owner's user folder (S)

- **Evidence:** "voice-assistant: its setup command, as it is today": `'uv' is not recognized as an internal or external command`. This is what stopped its tasks on 21 Dec.
- **Fix:** publish a copy of `uv.exe` (66 MB) to `tools\bin`, as the CLI and claude are published, and refresh it when the owner's changes. `uv` then fetches its own Python. Expect about 1.8 GB of cache on first use.
- **Files:** `lib/agentcli.mjs` (`publish`, which the scheduler already calls), `test/agentcli.test.mjs`.
- **Needs gap 2 as well.** With `uv` alone, setup hangs instead of failing.

### 4. Atelier's own tests fail as the account (S)

- **Evidence:** the three "full suite as the account" entries: 550 tests, 543 pass, 5 fail, 2 skipped.
- **The five:**
  - `agent-signin.test.mjs`, two `setAgentAccount` tests: refused because the account isn't the owner. The refusal is right; the tests should expect it.
  - `agent-roles.test.mjs` and `agentcli.test.mjs`, one `sealReceipts` test each: the account may not change folder rights. That is right too; skip them there.
  - `restart-leads.test.mjs`, "restarts each running lead": an old process was still alive. It passes as the owner (4 of 4), and failed in the one run as the account, so the cause is still open. Look at how `atelier/scripts/restart-leads.ps1` finds and stops processes there.
- **Fix:** commit `ec6b08f` already has the changes for the first four; bring over only its test files.
- **Files:** those four test files, and perhaps `atelier/scripts/restart-leads.ps1`.
- **Why it matters:** the suite runs before landing, so until it passes no atelier-ui task can land.

### 5. Media tools are missing (S)

- **Evidence:** "tools on its Path": `MISSING ffmpeg`, `MISSING ffprobe`. ImageMagick is installed for everyone but isn't on the account's Path.
- **Fix:** publish `ffmpeg` and `ffprobe` with `uv`. Copy the real programs, not the scoop shims, which only point back into the owner's folder. Add ImageMagick's folder to the account's Path.
- **Files:** `lib/agentcli.mjs`, `lib/bridge.mjs` (`agentPath`).
- **Leave out:** `gh` and `tailscale`. The owner's side runs those, and `gh` would need the owner's sign-in.

### 6. Two add-ons are dropped (S, after gap 1)

- **Evidence:** `frontend-design` and `security-guidance` are read from the owner's `.claude\plugins`, which is `REFUSED EPERM`. `forAgent` in `lib/agentcli.mjs` leaves them out without saying so. Agents run, but designers and reviewers have less help.
- **Fix:** publish copies under `tools\plugins` and point `--plugin-dir` there.
- **Files:** `lib/agentcli.mjs`, `test/agentcli.test.mjs`.
- **Order matters:** two more folder paths would push a designer's 955-character line over the cap.

### 7. AI models would be downloaded again (M)

- **Evidence:** `.cache\huggingface\hub` and `.cache\torch\hub` are `REFUSED EPERM`. They hold 4.3 GB and 7 MB.
- **Fix:** one read-only copy under `tools\models`, with `HF_HOME` and `TORCH_HOME` pointing at it for agent runs. Untested: some libraries write lock files beside the models, so try one real model test first.
- **Files:** `lib/bridge.mjs` (`agentEnv`), `lib/agentcli.mjs` or the setup script for the copy.

### 8. The switch-over should ask first (S)

- **Fix:** call `whyNot(alias)` from `lib/agent-needs.mjs` for each active project, and refuse with its sentences. Until gap 1 is fixed, refuse for every project: `agent-needs` doesn't measure the lead's line yet.
- **Files:** `lib/owner.mjs` (`setAgentAccount`), its test.
- **What it can't see:** gap 4, and anything under "Not proven". An empty answer means no known cause, not a promise.

### 9. A lead waited on a question nobody could see (found and fixed 2 Jan 2027, 6zq7)

- **Evidence:** a real lead started as the account sat at "Trust this repository?" in its hidden console, and made no transcript.
- **Fix:** `atelier lead` records the trust in the account's `.claude.json` for that lead's checkout alone, as the account, and only when the owner trusts the project themselves (`lib/agentcli.mjs` `trustLead`). A session that hasn't opened in five minutes is told to the owner once and ended (`lib/lead-open.mjs`, `lib/tick.mjs`).

### 10. Git Bash didn't find `atelier` (found and fixed 2 Jan 2027, 6zq7)

- **Evidence:** in the same trial every hook said `atelier: command not found`. Claude runs hooks in Git Bash, which never looks for `atelier.cmd`. So under the account the guard did not run for any agent, and a lead got neither its orders nor its watch.
- **Fix:** a plain `tools\bin\atelier` is published beside the `.cmd`.

### 11. The account can read other programs' consoles (open)

- **Evidence:** in the same trial, a program running as the account attached to the hidden consoles of the owner's own leads and read their screens. Whether it could also type into them was not tried.

## Only the owner can decide

1. **Your Obsidian key.** voice-assistant's runs are given `OBSIDIAN_API_KEY`, and every agent on the account could read it. Suggested: run without it.
2. **Your own data.** voice-assistant code reads `.tuesday` and `.mem0`. They are personal, and `.tuesday` holds a web sign-in token too, so it should never be shared. Suggested: agents get made-up samples, and work on the real data stays with you.
3. **Tuesday's artwork.** tuesday-opt-visual reads `Documents\tuesday-assets`. Suggested: a read-only copy for agents, once you confirm nothing in it is private.
4. **Disk space.** About 1.8 GB for voice-assistant's packages and 4.3 GB for its models. Suggested: yes to the packages, and only the models its tests use.
