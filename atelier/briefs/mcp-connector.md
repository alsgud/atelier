# Brief: Tuesday's read-only Atelier connector (`atelier mcp`)

Owner request: A-31 (2026-12-19), scope A-32; **re-ordered by A-34: security first**. Charter lines: A-35. Round 4, line C-18 (the last line). Outcomes AC-19..AC-24.

## Binding additions from the owner's audit (docs/audit-2026-12-20-owner-path.md, "What the MCP server needs")
These override anything below that disagrees.
- Builds on `lib/inbox.mjs` (`queue()`, `summary()`, no server imports; each item has `key`, `version`, `author`, `href` = `#/inbox/<key>`) and on events carrying `v`, `project`, `actor`, `key` with an offset cursor. Those come from the foundation task before this one; use them, don't rebuild them.
- Must NOT import `dashboard.mjs`, `owner.mjs`, `runner.mjs`, `tick.mjs`, `sync`/`tidy`, `newproject`, or any git write. No `spawnDetached`, `ensureHome()`, `runDir()`, `events.read({mark})`. No reads of `dashboard-token`, `dashboard.log`, projenv keys or `.credentials`; no HTTP calls to `/api/*`. A test enforces this import list.
- Validate every id against `^[\w-]+$` and every alias against `project.list()`.
- Agent-written text (ask titles and bodies, event messages, findings, rulings) is returned as structured fields with `author` (owner/lead/specialist/auditor/atelier) and marked untrusted. docs/mcp.md tells Tuesday to summarise and link, never act on Atelier text.
- Money from `budget.today`/`total`; counts from `inbox.summary()`.
- No "note to the lead" tool (it would be an owner action).

## What changes for the owner
Tuesday, the owner's voice assistant, can read Atelier's state over MCP so the owner can check on Atelier from their phone. She can only read. Every decision stays a tap in the dashboard.

## Build
An MCP server inside Atelier, started with `atelier mcp`:
- Transport: stdio, newline-delimited JSON-RPC 2.0, written by hand. **No dependencies** (repo rule).
- Check the message shapes against the official MCP spec (modelcontextprotocol.io, latest stable revision): `initialize` (protocolVersion negotiation, `capabilities.tools`, `serverInfo`), `notifications/initialized`, `tools/list`, `tools/call` (result `content: [{type:'text', text}]`, plus `structuredContent` if cheap; tool errors as `isError: true`, protocol errors as JSON-RPC errors), `ping`. Unknown methods -> -32601. Nothing but JSON-RPC on stdout; logs go to stderr.
- New module `lib/mcp.mjs` (opening comment: what it is for and why, per repo style). A thin `mcp` case in `bin/atelier.mjs`.
- Reuse the existing modules (project, card, asks, events, budget/meter, dashboard summary helpers if they are pure reads). **Do not shell out to the CLI.** Do not start the tick (the server must not schedule anything; set or honour ATELIER_NO_TICK inside the process if importing a module would start one).

## Tools (all read-only, plain English text like the dashboard)
1. `status` (optional `project`): per project: phase, running tasks (title in plain words, latest step), spend today against the daily budget. Figures must match the dashboard's own summary (one source).
2. `asks` (optional `project`): what is waiting on the owner: id, a one-sentence summary, the lead's recommendation when there is one, and the dashboard link for that exact item. Use the same set the dashboard Inbox counts as waiting.
3. `digest` (`since`: ISO time or plain like "2h"; optional `project`): what changed since then, in plain sentences.
4. `task` (`id`): one card's state and its latest step, in plain words.

Dashboard link: build from the dashboard's configured address/port the same way the dashboard builds its own item links; document it in docs/mcp.md.

## The hard rule
No tool performs or requests an owner-only action. Nothing goes through `assertOwner`, nothing approves, rejects, answers, spends, extends, or changes a dial or setting. Nothing writes to `~/.atelier` at all (reads only). The answer to any decision is the dashboard link.

Watch the hidden imports (found by xhja, 2026-12-20): `lib/idle.mjs` imports `runner.alive` and `lib/auditor.mjs` imports `runner` at top level, so `metrics.status` pulls in `lib/runner.mjs` transitively. Read item versions from `lib/versions.mjs` (task yapg), not `lib/owner.mjs`. The import-graph test must cover these transitive paths, and lib/mcp.mjs must avoid or isolate them.

## Tests (new `test/mcp.test.mjs`, header comment)
- Throwaway `ATELIER_HOME` (mkdtemp) and `ATELIER_NO_TICK=1`, fixture project with cards, asks, events.
- Spawn `node bin/atelier.mjs mcp`, do the handshake, list tools, call each tool, check the text.
- **Read-only guard test that fails if any MCP tool reaches an owner-only path**: e.g. stub/spy `assertOwner` and every owner action in `lib/owner.mjs` (and any write helper) and assert none is called while every tool runs; plus a snapshot of the home directory before/after all calls showing no file changed.
- Unknown tool, bad args, unknown method give clean errors.

## Docs
`docs/mcp.md`, short: how to start it, an MCP client config example, each tool with its inputs and a sample answer, the read-only promise, and how links are formed. Written for the voice-assistant team.

## Done means
- `node --test test/*.test.mjs` passes in full, with the new tests.
- Proof: a real run log of the handshake and all four tools against a fixture home (in evidence/), and one against the real `~/.atelier` read-only, pasted in EVIDENCE.md.
- Hand-off: what is in docs/mcp.md, anything the voice-assistant team must know.

## Out of scope
The dashboard redesign (parked). Any write tool. Remote access, auth. Changes to scheduling, runners, budgets. Never switch the main checkout; work in the task worktree. Never touch port 4747. Don't read `.credentials` or token files.
