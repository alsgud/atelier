# Atelier

The owner's own agent studio: task cards, Ralph loops (a fresh `claude -p` per iteration), a lead agent per project, and a phone-friendly dashboard. Node >=20, ESM, **no dependencies** (don't add any). Design: `README.md`, `SPEC-v3.md` (`SPEC-v2.md` is history).

This repo is also registered as Atelier's own project, `atelier-ui`, so Atelier's agents work in it too. `atelier/` holds that project's planning docs (charter, plan, rulings, briefs), not product code.

## Commands
- Run all tests: `node --test test/*.test.mjs` (~45 s, 93 tests). **`node --test test/` alone fails here**, so always use the glob.
- One test file: `node --test test/tidy.test.mjs`
- CLI: `node bin/atelier.mjs <command>`. Dashboard: `node bin/atelier.mjs dashboard`.

## Map
- `bin/atelier.mjs`: the CLI. `lib/*.mjs`: modules. `lib/runner.mjs` is the Ralph loop. `tick.mjs` is the scheduler. `sync.mjs` and `tidy.mjs` handle git and branch upkeep. `ledger.mjs` is the lead's ledger. `dashboard.mjs` is the server, `dashboard/` the web UI. `owner.mjs` holds owner-only actions.
- `roles/*.md`: agent role prompts (`lead.md` is the big one). `prompts/`: shared prompts. `templates/`: files for new projects.
- `test/*.test.mjs`: `node:test`. `lib/home.mjs` defines paths and config.
- State is in `~/.atelier` (board, runs, worktrees, projects, `config.json`), never in this repo.

## Conventions
- Each module opens with a comment saying what it is for and why it exists, often with the incident behind it. Keep that style, and comment the why, not the what.
- User-facing messages (errors, dashboard text) are plain English, with a next step where there is one.
- Windows is the target. Write files via a temp file plus `renameRetry` (`lib/home.mjs`); `writeJson` already does. Don't use a bare `renameSync`.
- Git goes through the helpers in `lib/git.mjs`, not ad-hoc `spawnSync('git')`.
- Owner decisions (gate approve, charter approve, criteria changes) call `assertOwner(...)` in `lib/owner.mjs`. Never bypass it. Agent shells aren't interactive terminals, so they can't perform these. Request them with `atelier gate|criteria ... request`.
- Tests set `ATELIER_HOME` to a `mkdtemp` directory and `ATELIER_NO_TICK=1` before importing lib modules, and never touch the real `~/.atelier`. Give a test file a header comment saying what it covers.

## Gotchas
- The main checkout is the live install the tick runs from. Edits there take effect immediately, so never switch this checkout off `main` (a project lead's gate merges refuse while it's switched). For bigger changes, use a separate `git worktree`.
- The working tree may hold someone's uncommitted or staged work. Don't stash, reset or commit what you didn't change.
- The lead's `atelier/LEDGER.md` and `LEDGER-archive.md` are git-excluded on purpose (`lib/ledger.mjs`). Never commit or force-add them.
- Don't read `.credentials` or token files.

## Done means
The full suite passes (`node --test test/*.test.mjs`), and new behaviour has a test.
