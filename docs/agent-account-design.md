# Agents under their own Windows account: the build plan (R-23 stage 2, C-21)

Task ma4h, 2026-12-20. Built on `atelier/research/owner-action-protection.md` (Option B) and the trial on this PC (`docs/agent-account-trial.md`, results in `runs/agent-account-trial/trial.log`). No code here. This is the plan the lead splits into tasks.

**In one paragraph.** Every agent (specialists, the reviewer, the auditor's checkers, the lead and Tuesday's connector) runs as a second Windows user, `atelier-agent`. It can't read the owner's secrets or write anything the owner decides. Agents keep working the same way. What changes: whatever they want to *tell* Atelier (a request, a message, an ask, a gate or criteria request, a lesson) goes as a small file in their run's `out\` folder. An owner-side process checks it, stamps who really wrote it, and only then writes the real record. Agents work in their own git clones under `C:\atelier-agent\`. The owner-side runner fetches their branches and pushes them, so the agent account never holds GitHub credentials and never touches the owner's `.git`.

**What the trial settled.** Secrets are refused (checks 1 to 3). Owner state kept out of the agent's folders is safe (5). Agent folders **must live outside the owner's profile**, because node and git examine every parent folder (4 failed for exactly that reason). The PowerShell bridge streams line by line with no window, and closing its job ends the whole tree (6, 7). Claude Code starts as the account (8). The brief reports the rest: a git fetch from an agent-owned clone runs none of its code, and the OWNER RIGHTS rule stops the account re-locking its own files (11 to 14). The copy of `trial.log` read for this plan stops at check 9's sign-in window, so **check 9 (Claude signed in as the agent account) is treated as open**. Section 5 plans for both outcomes.

## 1. Every file agent-run code writes today

Read from `lib/` and `bin/atelier.mjs` at `0f8a9c3`. Paths are under `~/.atelier`, and `p/` means `projects/<alias>/`. **Owner state** means it records an owner decision, or the tick, runner, guard or lead trusts it. In the last column, **drop** means the write goes through the drop folder (section 2), **agent side** means the file moves to `C:\atelier-agent\` and stays agent-writable, **owner side** means only owner-side processes write it, and **refused** means agent mode can't do it at all.

| File | Writer | How an agent writes it today | Owner state? | Under the agent account |
|---|---|---|---|---|
| `board/<id>.md` (cards) | `card.mjs` save/update | `add`, `request`, `msg --type contract-change`, `approve` (a requested card), `close`, `stop`, `cancel`, `extend` (raises budget), `resume`, `retry`, `answer`, `land`; the tick and runner too | yes: status, budget, `waits_on` | drop (`request`, `card`) |
| `projects/<alias>.json` | `project.mjs` save, `setGate` | `gate request`, `gate reopen`, `holdout set` requests, `project init`, `role add/remove`, `setup`, `runenv`, `suite`, `overrule`, `audit run`, `sync`; delegated gates auto-approve | yes | drop (`gate-request`, `project-change`, `overrule`); the rest refused |
| `p/criteria.json` | `decisions.mjs` | `criteria add` (team level auto-approves), `criteria retire`; the runner records pass and fail | yes | drop (`criteria`); results owner side |
| `p/asks.json`, `p/asks/<A-n>/` | `asks.mjs` | `ask`, `ask reply`, `ask withdraw`; `from: 'lead'` whoever runs it | yes: answers live here | drop (`ask`); attachments copied in by ingest |
| `p/checklist.json`, `p/checklist/` | `checklist.mjs` | `checklist propose/ready/add/move/drop/withdraw`; `--owner` takes free text | yes | drop (`checklist`); `--owner` text is labelled "lead's note of" |
| `p/screen.json` | `screen.mjs` | `screen request`; the tick's notices | yes: the guard trusts grants | drop (`screen-request`) |
| `p/run-changes.json` | `project.mjs` | `role`, `setup`, `runenv`, `suite` | yes | owner side, from `project-change` drops |
| `p/audits/findings.json`, `p/audits/<stamp>/`, `p/audit-wt/`, `p/audit.lock` | `auditor.mjs` | `audit run`, `audit fixed` | findings yes; logs no, but budget sums their cost | owner-side audit run; findings parsed from the stream; `audit fixed` drop |
| `p/messages.jsonl` | `messages.mjs` | `msg`; `from` is `ATELIER_TASK` or else "owner", so the lead's read as the owner's | no, but read as authored | drop (`msg`) |
| `p/lead-usage.json`, `lead-transcript.txt`, `lead-continue.json` | `bin` lead hooks, `budget.mjs` | the lead's `lead-context` and `lead-stop` hooks | yes: daily budget; the tick restarts leads from it | owner side: the lead wrapper reads the transcript (section 5) |
| `p/lead.pid`, `lead.wanted`, `lead.loop`, `lead.stop`, `lead.restart` | `bin` `lead` | `atelier lead` | yes: the tick supervises from them | owner side: the lead wrapper is an owner process |
| `p/ledger/*.md`, `.git/info/exclude` | `ledger.mjs`, `tidy.mjs` | `sync` | no | owner side |
| `events.jsonl` (+ rotations), `events.seen*` | `events.mjs` | nearly every command; `actor` guessed from env and the console | yes: the lead's watch shows some types as "OWNER DECIDED", the tick wakes leads from it | drop (`event`), actor from the folder; seen marks agent side |
| `runs/<id>/PROGRESS.md`, `DECISIONS.md`, `QUESTIONS.md` | the agent's own edits; headers from `runner.mjs` | direct edits | no, except ANSWER blocks | agent side; answers move owner side (section 2) |
| `runs/<id>/evidence/**`, `REVIEW.md`, `review-evidence/` | the agent and the reviewer; `tidy.keepMediaOut` | direct edits | no, but evidence time gates DONE | agent side; the review verdict comes from the stream |
| `runs/<id>/runner.lock`, `runner.log`, `last-check.txt`, `setup.log`, `iter-NN.jsonl`, `review-N.jsonl`, `pr-body.md`, `BLOCKED.md`, `mcp.json` | `runner.mjs`, `toolkit.mjs` | the runner, but the agent can overwrite them (same folder) | yes: cost meter, last check | owner side, in `~/.atelier/runs/<id>/` |
| `lessons/<repo>.md` | the agent's edits | direct edits | no (fed to every prompt) | agent side |
| `worktrees/<id>/` and the owner repo's `.git` (worktree metadata, refs, commits) | `git.mjs`, `runner.mjs`, `land` | the agent commits in a worktree that shares the owner's `.git` | yes: hooks and config run as the owner | agent clones (section 4) |
| `atelier/RULINGS.md` in the main checkout | `decisions.mjs` (`ruling add`) | `ruling add` (ungated) | yes | the lead's clone, landing by the lead-commit path (section 4) |
| `limits.json`, `model-limits.json` | `limits.mjs`, `models.mjs` | the lead's status line; the runner's stream | yes: pacing for every runner | owner side only (the runner's stream, the wrapper) |
| `passed.json` | `passcache.mjs` | `land`; direct edits | yes: a hit skips the suite | owner side |
| `repos.json`, `config.json` (created if missing), `service/`, `foreman/`, `stt/`, `dashboard*.log` | `bin` | `repo add`, `service install`, `app install`, `init`, `foreman`, `stt setup`, `open`, `dashboard` (all ungated) | yes: `repos.json` drives the guard and gates | refused |
| `tick.lock`, `tidy.json`, `idle.json`, `claude-app.json`, `run-usage.json`, `meter.json`, `library/**`, `effectiveness-history.jsonl`, `runs/*.stamp`, `detached.log`, `p/watch.*` | `tick.mjs` and what it calls | **any command that runs the tick in-process** (`add`, `answer`, `extend`, `resume`, `approve`, `close`, `tick`), and every runner's exit spawns one | runtime, but the tick writes everything above | owner side: agent mode never runs the tick or `spawnDetached` |
| `dashboard-token`, `sessions.json`, `passkeys.json`, `owner-signatures.jsonl`, `p/env.json`, `p/holdout/**` | the dashboard, owner commands | none by design, but the files are readable | owner secrets | owner side; the account can't read them (trial checks 2, 3) |

Two facts from this reading shape the plan. First, **the scheduler runs inside agents' own processes** whenever they call one of the commands above, so today an agent's CLI call can write every file in the table. In agent mode, the CLI sets `ATELIER_NO_TICK` and never starts a detached process. The owner-side tick and runners do all of that. Second, **labels are guessed from environment variables**, so stop, cancel, request and message records can read "owner" when an agent wrote them. Stamping identity from the folder fixes all of these at once.

## 2. The drop folder: how an agent tells Atelier something

**Rule.** Agent-run code never writes owner state. It writes one file per item into `C:\atelier-agent\runs\<id>\out\`. An owner-side process reads it, checks it, stamps `actor`, and appends to the real file under `~/.atelier`. Readers keep trusting only `~/.atelier`, which the agent account can't write.

**What the agent writes.** The `atelier` CLI does this for the agent, so roles and prompts don't change. The agent runs its own published copy of the CLI (section 3, `tools\atelier\`), because today's `atelier` resolves through `%APPDATA%\npm` into the main checkout, both inside the owner's profile, where trial check 4 shows node can't even traverse as the account. **How the CLI knows it is in agent mode:** the bridge sets `ATELIER_AGENT=1`, with `ATELIER_HOME` and `ATELIER_VIEW` pointing at the agent side. It never reads `~/.atelier/config.json`, which the account can't open. Settings it needs come from `view\config.json`, a non-secret subset. The flag is a convenience, not the lock. An agent that clears it only gets direct writes into `~/.atelier`, which Windows refuses. In agent mode, each command in the table's "drop" rows writes `out\<time>-<random>.json`. It writes to `.tmp` first, then renames. The file looks like this:

```json
{ "v": 1, "kind": "request", "to": "lead", "text": "Need the inbox contract to say what an empty queue returns.", "wrote": "2026-12-21T09:14:03Z" }
```

| `kind` | From the command | Fields allowed | Becomes, after the checks |
|---|---|---|---|
| `request` | `atelier request` | `to`, `type?`, `text` | a request card on the board (`board/<id>.md`), with `requested_by` taken from the folder. Today an agent can pass `--from` with any task id |
| `msg` | `atelier msg` | `to`, `type`, `text` | a message (`messages.jsonl`) to someone in the **same project** |
| `ask` | `atelier ask` (lead) | `title`, `body`, `options[]`, `evidence[]` | an Inbox ask with `author` = the lead; never `--run`, which only the owner can add |
| `answer` | `atelier answer` (lead) | `task`, `text` | an answer in the owner-side answers store, labelled "from the lead" |
| `gate-request` / `criteria-request` | `atelier gate … request`, `criteria … request` | as the CLI takes today | a pending Inbox item for the owner. The approval itself is never accepted from a drop |
| `event` | progress notes the CLI emits for agents | `type` from a short list (`note`, `step`, `blocked`), `text` | an `events.jsonl` line with `actor` |
| `card` | `add`, `extend`, `close`, `stop`, `cancel`, `resume`, `retry`, `approve` of a requested card | the fields those commands take today | the board change. The lead may change any card in its project, a specialist only its own (stop or cancel itself). The reason is labelled with the real role, never "owner" |
| `criteria`, `checklist`, `screen-request`, `audit-fixed`, `overrule` | the same commands (lead) | as today | as today, with `by` from the folder. A criterion's level is checked owner-side: a drop can't make one auto-approve |
| `project-change` | `role add/remove`, `setup`, `runenv`, `suite` (lead) | as today | a `run-changes.json` entry for the owner's Inbox, as research Stage 3 item 4 asks. It is applied when the owner accepts it, not before (below) |
| `checklist` (`drop`) | `checklist <alias> drop <C-n> --owner "…"` (lead) | `action: "drop"`, `id`, `owner` | the line is dropped for good; `owner` is the lead's note of what the owner said, and is required |

**Changes to how tasks run (C-39a).** `role add|remove`, `setup`, `suite` and `runenv` from anyone but the owner, by drop or from a shell, are kept pending and change nothing. The owner's own apply at once. A newer request for the same thing replaces the older one.

The Inbox item (`inbox.queue()`, also in `/api/overview`'s `queue`):

| Field | Value |
|---|---|
| `kind` | `"run-change"` |
| `pending` | `true`: waits for Accept or Decline. `false`: an older "just so you know" line, answered with `run-change-seen` |
| `project`, `id`, `key` | the project, the change's id, and `run-change:<project>:<id>` |
| `needs`, `priority` | `true`, `1` while pending |
| `title` | one sentence, such as "The lead asks to change the full test suite; nothing changes until you accept it" |
| `what` | `"suite"`, `"setup"`, `"runenv"` or `"role"`; `role` names the role when `what` is `role` |
| `from`, `to` | old and new as the project is now, plain text; `""` means none. Show them in full, with spaces kept (`white-space: pre-wrap`), escaped |
| `by`, `byLabel`, `author`, `at` | who asked and when |
| `version` | send it back with the answer |

The answer, `POST /api/action`:

```json
{ "action": "run-change-decide", "project": "<alias>", "id": "<id>", "verdict": "accept", "version": "<version>", "note": "" }
```

`verdict` is `accept` or `decline`; `note` is optional (500 characters are kept). Success is `200 { "ok": true, "result": "accepted" }` or `"declined"`. Accept is a risky action: once a passkey exists it gets the usual `403 needs-face-id` with `signWith`, and the usual grace window applies (`useGrace`). Decline needs no Face ID. `409` with code `changed` (the project or the request moved on, or Accept came without a version) or `gone` (already decided): nothing was done, so read the Inbox again. The lead's watch prints the answer as `OWNER DECIDED · run-change-decided · <alias> · Accepted: …` or `Declined: …`, with the note.

**How it is checked.** One module, `lib/ingest.mjs`, used by whichever owner-side process is the agent's parent: the runner (for a task and its reviewer), the `atelier lead` wrapper (for the lead) or the auditor run. It takes in that run's `out\` while the agent runs (every 2 seconds; every half second for the lead) and once more after the agent exits, before the runner reads the result. The tick also sweeps every `out\`, at most once a minute, for stragglers. With no agent side (no `agentRoot` and no `agentAccount`) there is no timer and no sweep. Only one process takes in a folder at a time (a lock in `~/.atelier/ingested\`), so the parent and the sweep never record a drop twice. For each file, oldest first:

1. **It must be a plain file.** Open it first, then check the open handle (`fstat` on that fd: a regular file, `nlink === 1`, at most 64 KB), and read from that same handle. Refuse reparse points (an `lstat` before opening, with `O_NOFOLLOW` semantics). Checking the path and then reopening it would leave a swap window in an agent-writable folder. Without this, the owner-side reader could be pointed at the owner's own secret and copy it into a message the agent can read.
2. **It must parse, with a known `v` and `kind`, and only that kind's fields.** Unknown fields are refused, not ignored. That includes any `actor`, `by`, `from`, `author` or `owner`.
3. **Identity comes from the folder, never the file.** The run id is the folder name. Role, project and task come from that card on the owner's board. The record gets `actor: "<role> (task <id>)"` or `actor: "lead (<project>)"`. Nothing from a drop is ever labelled the owner.
4. **Scope.** A run may touch only its own project, and only its own card unless it is the lead. Lead-only kinds from a specialist's folder are refused. A `card` naming another project's card is refused.
5. **Limits.** At most 30 items per run per hour, and 3 `msg` per iteration, as the standing orders already say. More is refused with a reason.
6. **Write, then record.** Before check 1, the drop file is moved to the owner-only `~/.atelier/ingested/<id>/`, so the agent can't swap it mid-check. The real record is written through the existing owner-side function (`cards`, `messages`, `asks`, `events`), so there is one writer per file as today, and a receipt `{ name, ok, reason, ref }` goes into `runs\<id>\receipts\`. The agent can read that folder but not write it.

**What the agent sees.** The CLI waits up to 10 seconds for the receipt. Then it prints "Sent to the lead (request 41)" or the refusal in plain words, for example "Refused: a message can only go to someone in your own project." If nothing comes back in time, it prints "Queued; it reaches the board within a minute."

**The auditor can't send anything yet.** Its folder is taken in like any other, but `audit-<project>` is neither a task nor a lead, so a file there is refused with a receipt, and the CLI won't write one. Its findings come back in its output, so nothing is lost today.

**What it always refuses**, whatever the file says: any owner decision (gate approve or skip, merge, charter, criteria approve, rulings, holdout set, a run change applied without the owner, an answer labelled "from owner", an ask with a command to run), anything for another project, events of owner-only types (`ask-answered`, `gate-approved`, `charter-approved` and the rest), and anything that names an actor.

**Accepted risk.** All agents share one account, as Codex's do, so one agent could write a file into another run's `out\` and be stamped as that run. It still can't produce an owner decision. Per-task accounts aren't worth their cost (research, last row of the threat table).

**Answers move out of the agent's reach.** Today the owner's answer is appended to `QUESTIONS.md` in the run folder (`lib/dashboard.mjs:887`, `bin/atelier.mjs:342`). Under the agent account that file is agent-writable, so an agent could write its own "ANSWER from owner". Answers move to the owner-only `~/.atelier/answers/<id>.jsonl`. The runner puts them into the prompt with their true labels. `QUESTIONS.md` keeps only the agent's questions, and readers (`lib/inbox.mjs`, `lastQuestion` in the runner) stop treating ANSWER text in it as an answer.

**Reads.** The agent account can't read `~/.atelier`, but agents and the lead read the board, messages, requests and criteria through the CLI today. The owner side publishes a read-only snapshot into `C:\atelier-agent\view\` (owner writes, agent reads). It holds the board, requests, messages, asks and their status, criteria and rulings, but no config secrets, passkeys or signatures. It is refreshed after each ingest and each tick. In agent mode, the CLI's read commands read it.

## 3. The folders, outside the owner's profile

Everything the agent account touches lives under `C:\atelier-agent\` (set by `config.agentRoot`). The owner's `~/.atelier` keeps every file the agent account must not write.

| Folder | Holds | Owner | Agent account |
|---|---|---|---|
| `C:\atelier-agent\` | the root | Full | Read attributes and list folder, **this folder only** (node and git examine it; trial check 6) |
| `tools\` | a copy of Claude Code if the account can't keep its own install (section 5) | Full | Read and run |
| `tools\atelier\<sha>\` and `tools\bin\atelier.cmd` | the agent's copy of the Atelier CLI (`bin\`, `lib\`, `roles\`, `prompts\`, `templates\`, `package.json`; no `.git`, no tests), and the shim on the agent's `Path` | Full | Read and run |
| `tools\python\<id>\`, `tools\shares\<name>\<id>\` | a copy of the owner's Python, and the read-only copies of the test AI models and Tuesday's artwork (below) | Full | Read and run |
| `base\<project>.git` | a bare copy of each project's base branches that the owner pushes into | Full | Read and run |
| `clones\<project>\` | the agent's clone of each project, plus its task and lead checkouts | Full | Modify, inherited, with OWNER RIGHTS |
| `runs\<id>\` | PROGRESS, DECISIONS, QUESTIONS, evidence, and `out\` | Full | Modify, inherited, with OWNER RIGHTS |
| `runs\<id>\receipts\` | ingest receipts | Full | Read: inheritance from `runs\<id>\` is broken on this subfolder, and the owner side creates it before the agent's first run |
| `lessons\` | per-project lessons files | Full | Modify, inherited, with OWNER RIGHTS |
| `view\` | the read-only snapshot (section 2) | Full | Read |
| `home\` | the agent account's home (`USERPROFILE`), with `home\claude` as its `CLAUDE_CONFIG_DIR` (sign-in, plugins, transcripts), so the owner side can read the lead's transcript | Full | Modify |
| `~/.atelier\` (unchanged place) | board, asks, events, requests, messages, projects, config, criteria, answers, ingested, runner logs and locks, dashboard secret, passkeys | Full | **Nothing** (the profile's default rights already refuse it; trial checks 1, 5) |
| the live Atelier checkout and every owner repo | code and `.git` | Full | **Nothing** |

**The agent's CLI copy.** The owner side publishes it and keeps it fresh. On each tick, if the main checkout's HEAD differs from the newest `tools\atelier\<sha>\`, the tick exports that commit's files (`git archive` from the owner repo, so uncommitted edits never leak in) into a temp folder and renames it to `<sha>\`. It then rewrites `tools\bin\atelier.cmd` (temp file plus `renameRetry`) to run `"C:\Program Files\nodejs\node.exe" C:\atelier-agent\tools\atelier\<sha>\bin\atelier.mjs %*`. A new call picks up new code within a minute. A process already running keeps the version it started with, so files are never swapped under it. Tidy removes versions that no live run started from, keeping the newest two. The lead's hooks (`atelier lead-context`, `atelier lead-stop`, `bin/atelier.mjs:1381-1383`) call bare `atelier`, so they resolve to the shim with no change.

"With OWNER RIGHTS" means an inheritable `S-1-3-4` ACE, so files the agent creates can't be re-locked against the owner (trial checks 13 and 14). The owner's own ACE stays explicit on every folder, so the owner can always read run logs and evidence.

The runner's own files move apart from the agent's. Today one run folder mixes both. `runner.lock`, `runner.log`, `last-check.txt`, the iteration logs and anything else the owner-side runner writes stay in `~/.atelier/runs/<id>/`. Only the files agents edit (including the reviewer's `REVIEW.md` and evidence) move to `C:\atelier-agent\runs\<id>\`. Whatever the dashboard shows from the agent side is untrusted text, escaped as today.

**Setup.** `atelier setup agent-account` runs once, elevated:
- creates the standard user and hides it from the sign-in screen;
- stores a random password with DPAPI in the owner's `~/.atelier/agent-account.xml`;
- makes the folders and sets the rights above;
- checks them with the trial's own tests (secrets refused, node and git run in a clone, OWNER RIGHTS holds).

Running it again repairs the rights. `atelier setup agent-account --remove` undoes it.

**The switch-over.** Turning the account on first publishes the agents' copies (Atelier, Claude, the tools and add-ons), then asks `lib/agent-needs.mjs` about every open project and refuses, with its sentences, if one would break. A warning that doesn't stop anything (no Python for the security add-on) is written to the activity log when the switch is made. Showing it in Settings before the switch (`switchWarnings` in `lib/agent-needs.mjs`) is not built yet. Turning it off always works.

**Read-only copies** (owner's answer A-79, `lib/agent-shares.mjs`). What is shared is a fixed list in code; no agent, project setting or drop file can add to it. Never `.tuesday`, `.mem0`, `OBSIDIAN_API_KEY` or any sign-in: agents go without, and the key is taken out of their environment.

| Copy | What is in it | The one project pointed at it | By |
|---|---|---|---|
| `tools\shares\models\<id>\` | only the models voice-assistant's tests load (about 2.4 GB; refused over 4 GB). Parakeet's full-precision files are left out | voice-assistant | `HF_HOME`, `HF_HUB_OFFLINE=1`, `EMBED_CACHE_DIR` |
| `tools\shares\artwork\<id>\tuesday-assets\` | `Documents\tuesday-assets` | tuesday-opt-visual | `TUESDAY_ASSETS`, `SHIBAHU_WORK`, `SHIBAHU_TEXTURES` |

Nothing is copied until the owner switches the account on. The switch, then the scheduler (at most every ten minutes), only start a separate copying process, so gigabytes never hold the scheduler up. It checks free disk space, fills a `.tmp` folder, and names the copy in `current.json` only once it is whole. Unchanged files are hard links to the copy before. Links and junctions that lead outside a shared folder are not followed.

- No `TORCH_HOME`: no voice-assistant test loads a torch hub model, and pointing it at a read-only folder would stop torch downloading.
- Lock files were the known risk. One real model test (Smart Turn) passes from the read-only copy as the account. With `HF_HUB_OFFLINE=0` the library also tries to write a small cache file beside the model, is refused, and carries on. The other models have not been loaded as the account.
- tuesday-opt-visual's scripts that write into `SHIBAHU_WORK` fail on the read-only copy. To run one, point `SHIBAHU_WORK` at a writable copy of that folder.
- One path in that project is fixed to the owner's folder. The one-line change it needs, in `atelier/design/sketches/character-b/browser.mjs` line 25: `export const RAW_HAKU = (process.env.TUESDAY_ASSETS || 'C:/Users/oiyew/Documents/tuesday-assets') + '/haku/Haku v1.51/VRM/Haku_VRM.vrm';` (`setup.ps1` there has the same fixed root.)

**Python for the security add-on.** The security-guidance hooks run on a copy of the owner's newest Python (standard library only) in `tools\python\<id>`, last on the account's Path, with the add-on's state in the account's own profile.
Only the newest two copies are normally kept, so a `python -m venv` made on an older one must be made again (uv projects are unaffected).

## 4. Agent-owned clones, and how work moves

A task worktree today shares the owner repo's `.git`, so the agent could plant a hook or `core.fsmonitor` that later runs as the owner (the research's "git trap"). Under the agent account, no agent-run process ever has a path into an owner `.git`.

**Shape.** There is one agent clone per project, at `clones\<project>\.repo`, cloned *as the agent account* from `base\<project>.git`. Each task gets a worktree of that clone at `clones\<project>\<id>`, so the cheap-worktree habit stays, entirely inside agent-owned git. The lead gets `clones\<project>\lead`, a checkout of the base branch.

**Base into agents (owner to agent).** The owner never pushes into an agent repo, because a push runs the receiving repo's hooks as the pusher. Instead, the owner-side tick pushes the owner repo's base and integration branches into the owner-owned `base\<project>.git`, whose hooks only the owner can write. Agent processes fetch from it as themselves. `mergeBases` and `syncWithBase` run inside the agent checkout through the bridge (section 5).

**Work out of agents (agent to owner).** After each iteration, the owner-side runner fetches the task branch into the owner repo:

```
git -c safe.directory=<that clone> -c core.fsmonitor= -c core.hooksPath=NUL fetch --no-recurse-submodules --no-tags <clone> +atelier/<id>:refs/agent/<id>
```

This is the form trial check 12 proved runs none of the clone's code. The fetch lands only under `refs/agent/`, never in `refs/heads`. The runner then moves `refs/heads/atelier/<id>` to that commit only if it descends from the last one it accepted (no force), and pushes to `origin` from the owner repo as today. The agent account has no GitHub credentials, so the deny-list on `git push` stops being the only lock.

**Owner-side git that runs inside the worktree today has to move.** These calls run git, or the agent's code, in the agent's worktree as the owner. Once the worktree is agent-owned, the owner's git refuses there (trial check 11):

| Today (as the owner, in the worktree) | Under the agent account |
|---|---|
| `commitIfDirty`, `enforceOwnership`'s revert, `keepMediaOut`, `checkout -- .` after review | run as the agent through the bridge (they change the work tree) |
| `head`, `testsTouched`, `reviewDepth`, `taskCommits`, `evidenceState`'s last commit | run in the owner repo on `refs/agent/<id>` after the fetch (read-only) |
| the done-check, the full suite, `passcache`, the project setup command, `decisions.verify` | run as the agent through the bridge: they execute agent-written code and must never run as the owner |
| `gh pr create/view` | in the owner repo, after the push |
| `ensureWorktree`, tidy's worktree removal | as the agent through the bridge, in the agent clone |

**The lead's commits.** The lead commits planning docs to the base branch today, in the main checkout. Under the agent account, it commits in `clones\<project>\lead`. The `atelier lead` wrapper (owner-side) fetches that branch the same way, and fast-forwards the owner's base **only when every new commit touches only lead-owned paths** (`atelier/**` and the housekeeping globs the lead's permissions already list). Otherwise it refuses and tells the lead which file is out of bounds. `atelier/LEDGER.md` stays git-excluded and lives in the lead's checkout.

## 5. The spawn bridge, and every role running as the agent account

**The bridge** is `lib/bridge.mjs` plus `lib/bridge.ps1`, the trial's proven form (checks 6, 7). The owner-side node starts `powershell -NoProfile -File bridge.ps1` with piped stdio. The first stdin line is JSON `{ exe, args, cwd, env }`. The script:
- reads the DPAPI password;
- starts the program as the agent account with .NET `Process` (`UserName`/`Password`, `LoadUserProfile`, no shell, all three streams redirected, no window), inside a kill-on-close Job Object;
- then pumps bytes both ways.

Killing the bridge closes the job and ends the agent's whole tree, so `killTree(pid)` keeps working unchanged.

`spawnAgent(exe, args, opts)` in `lib/bridge.mjs` is the one entry point. When `config.agentAccount` isn't set, it is a plain `spawn`, so tests, other machines and the period before setup behave as today.

**Environment.** It is built from an allowlist, not `...process.env` (today `atelierEnv` passes the owner's whole environment, `lib/runner.mjs:570`): `SystemRoot`, the `ATELIER_*` task variables, the project's run keys, `ATELIER_AGENT=1`, and `ATELIER_HOME`/`ATELIER_VIEW` pointing at the agent side. `Path` is rebuilt, not copied: `C:\atelier-agent\tools\bin` first, then node's folder, Git's folder and the Windows system folders. Nothing from the owner's profile is on it, so `atelier` can only resolve to the agent's copy. `ATELIER_ROLE` and `ATELIER_TASK` stay hints for prompts and the guard only. Identity comes from the folder (section 2). `TEMP`, `TMP` and the uv cache are not under `C:\atelier-agent`: Python can't make its private folders there, so the relay (`lib/agent-relay.mjs`) makes them in the account's own Windows profile (`AppData\Local\atelier`) and clears old temp files. `PYTEST_ADDOPTS` carries `-p no:cacheprovider`.

**Who runs through it:**

| Process | Today | Under the agent account |
|---|---|---|
| Specialist iterations (`runClaude`) | `spawn(CLAUDE, …)` as the owner | `spawnAgent`, stream-json mode |
| Reviewer (`review` in the runner) | same | `spawnAgent`; the verdict is parsed owner-side from the stream as today |
| Auditor and its checkers (`lib/auditor.mjs`) | `callClaude` | `spawnAgent`; its findings come back in the stream, not by writing files |
| Done-check, suite, setup command, criteria checks | `spawnSync(…, { shell: true })` as the owner | `spawnAgent` with a shell, output captured owner-side |
| Lead (`atelier lead`, `bin/atelier.mjs:1410`) | interactive `claude --remote-control` in a hidden console, in the main checkout | the wrapper stays owner-side (it ingests, fetches and restarts). Claude runs as the agent in `clones\<project>\lead`, in **console mode**: the bridge starts it with its own hidden console and no pipes, which is what `--remote-control` needs (check 9's sign-in window shows a console works as the account; hidden is one flag, still to test). Its hooks run as the agent and read `view\`. The trusted files they write today (`lead-usage.json`, `lead-transcript.txt`, the status line's `limits.json`) are written by the wrapper instead, from the transcript in `home\claude` |
| Tuesday's connector (`atelier mcp`) | the owner's process | started as the agent, reading `view\` only, so it can't act even if its read-only rule broke |
| Owner-only and ungated admin CLI commands | `assertOwner` checks for a console; `repo add`, `service install`, `dashboard` and others have no check | refuse outright when the process's Windows user is the agent account, with "This needs the owner: ask from the Inbox" |
| The tick and `spawnDetached` | run inside agent CLI calls | never in agent mode; owner side only |

**Claude's sign-in: check 9's two outcomes.**
- **If the account can sign in and run beside the owner's sessions** (check 9 passes), it gets its own Claude Code install and one sign-in to the owner's plan. Usage pools as now. Settings shows that sign-in's state. When it expires, every agent pauses with one Inbox item: "The agents' Claude sign-in has expired. Sign in again from Settings (it opens a window as the agent account)."
- **If it can't** (sign-in fails, or the two clash), use a `claude setup-token` token. The owner makes it once and it is kept with DPAPI in `~/.atelier`. The bridge passes it to each run as `CLAUDE_CODE_OAUTH_TOKEN`. Any agent can read it, but it is only the plan credential: it doesn't let anyone act as the owner in Atelier, and it can be revoked. Whether `--remote-control` works with such a token isn't known. If it doesn't, the lead alone stays in the owner account until it does, and its writes still go through the drop folder (the wrapper sets the lead's drop mode explicitly).
- **If neither works**, build stages 1 to 4 below anyway. They are useful on their own (true `actor` on every record, no agent push rights, answers out of agent reach), and stage 5 waits.

The plugins, skills and MCP settings the toolkit relies on are copied into the account's `home\claude` by `atelier setup agent-account`, and again whenever the toolkit changes.

## 6. Build order

Each step is one task card. Each keeps the full suite green with `agentAccount` unset, so main never breaks while this is built. Sizes are Ralph iterations.

| # | Piece | Files | The test that proves it | Size |
|---|---|---|---|---|
| 1 | **Ingest and drop format**: `lib/ingest.mjs`, the kind schemas, receipts, refusals; the real writers record `actor` | `lib/ingest.mjs`; the writers in `lib/card.mjs`, `lib/messages.mjs`, `lib/asks.mjs` and `lib/events.mjs`; `test/ingest.test.mjs` | A forged file in a temp `out\` can't create an owner decision, an owner-labelled answer, an event of an owner type, or a record for another project; a junction to a secret is refused unread; a good request lands with `actor` from the folder; an oversize or unknown-field file is refused with a receipt | 2 |
| 2 | **CLI drop mode**: commands write drops when `ATELIER_AGENT=1`, wait for the receipt, read settings and state from `view\` (never `config.json`); publish `view\` | `bin/atelier.mjs`, `lib/home.mjs` (agent-mode paths and config), `lib/owner.mjs` (refuse in agent mode), `lib/view.mjs`, tests | Every "drop" row in section 1 produces a drop instead of a direct write; owner-only commands refuse in agent mode; agent mode starts with no `config.json` present; `view\` holds no secret fields | 2 to 3 |
| 3 | **Answers out of QUESTIONS.md**: the owner-side answers store, prompt rendering, readers updated | `lib/dashboard.mjs`, `bin/atelier.mjs` (`answer`), `lib/runner.mjs`, `lib/inbox.mjs`, test | "ANSWER from owner" typed into QUESTIONS.md is not shown as an answer anywhere; a real answer reaches the next prompt with its label | 1 |
| 4 | **Split run folders and move agent folders under `agentRoot`**: runner files stay in `~/.atelier`, agent files move; lessons move | `lib/home.mjs`, `lib/runner.mjs`, `lib/journal.mjs`, `lib/dashboard.mjs` readers, tests | With `agentRoot` set to a temp folder, a task's PROGRESS and evidence land there and the runner's lock and log don't; the dashboard still shows both | 2 |
| 5 | **The bridge**: `spawnAgent`, the allowlisted environment, stream and console modes, the job object | `lib/bridge.mjs`, `lib/bridge.ps1`, `lib/runner.mjs`, `lib/auditor.mjs`, test | Unit: without `agentAccount` it is a plain spawn with the allowlisted env (no owner variables leak, and nothing on `Path` sits under the owner's profile). On this PC, a gated test (skipped elsewhere) streams `node -e` as the account and kills its tree | 2 |
| 6 | **Setup command and the agent's CLI copy**: create and hide the account, DPAPI password, folders and rights (`receipts\` with inheritance broken), self-check, `--remove`; the tick's publish of `tools\atelier\<sha>\` and the shim, and tidy's pruning | `bin/atelier.mjs`, `atelier/scripts/agent-account-setup.ps1`, `lib/agentcli.mjs`, `lib/tick.mjs`, `lib/tidy.mjs`, docs, tests | Unit: a new main HEAD publishes a new `<sha>\` from `git archive` and repoints the shim, an unchanged HEAD does nothing, and an uncommitted edit doesn't appear. `-DryRun` prints every step. The self-check is the trial's checks 1 to 7 and 11 to 14 against the real folders, plus: as the account, with the bridge's `Path`, `where atelier` gives the shim and `atelier request --to lead "self-check"` leaves a drop in a test run's `out\`. The owner runs it once, elevated | 2 to 3 |
| 7 | **Agent clones and the fetch path**: `base\` export, clone and worktree as the agent, the guarded fetch into `refs/agent/`, fast-forward-only branch update, owner-side push and PR; worktree git calls moved per the section 4 table | `lib/git.mjs`, `lib/agentgit.mjs`, `lib/runner.mjs`, `lib/sync.mjs`, `lib/tidy.mjs`, tests | A hook, `core.fsmonitor` and `core.hooksPath` planted in an agent clone never run during the owner's fetch (a marker file stays absent); a non-descendant branch tip is refused; done-check and suite run as the agent | 3 |
| 8 | **Every role as the agent**: specialists, reviewer, auditor, checks on the bridge; the lead's clone, console mode and lead-commit fast-forward; Tuesday's connector | `lib/runner.mjs`, `lib/auditor.mjs`, `bin/atelier.mjs` (`lead`, `mcp`), `lib/dashboard.mjs` (lead start), tests | A lead commit touching `lib/` is refused and one touching `atelier/` lands on base; on this PC, one real small task runs end to end as the account (the owner can watch it in the dashboard) | 3 |
| 9 | **Sign-in state and the switch-over**: the Settings line, the expiry Inbox item, the setup-token fallback, migrating running projects (finish or cancel live tasks, then turn on `agentAccount`) | `lib/dashboard.mjs`, `dashboard/`, `lib/runner.mjs` (not-signed-in path), docs | An expired sign-in pauses agents with one plain Inbox item, not a crash loop; turning `agentAccount` off again restores today's behaviour | 1 to 2 |

Steps 1 to 4 need no Windows account and can run in parallel with 5 and 6. They mostly touch different files. Two pairs share one, so run each pair in sequence: 2 and 6 (`bin/atelier.mjs`), and 2 and 4 (`lib/home.mjs`). Step 7 needs 5 and 6. Step 8 needs 1 to 7. In total that is about 19 to 21 iterations.

**What the owner does by hand:** run step 6's setup once, elevated (about 10 minutes); sign in to Claude once as the agent account from the window it opens (or make the setup-token if check 9 failed); watch the one real task in step 8; then turn the switch on.

**Not in this plan (stage 3):** Face ID on each risky approval, and signed owner records that readers verify. Stage 2 is what makes those signatures mean something, because after it no agent can edit the verifier or the trusted-key file.
