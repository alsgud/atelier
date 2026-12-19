# Round 4: shared rules for every task

Owner request A-34 (2026-12-20), charter lines approved in A-35: **security first: no agent on my PC can act as me.** Source of truth: `docs/audit-2026-12-20-owner-path.md` (finding numbers below refer to it; line numbers there are as of f3a457c, so re-find the code).

- Repo rules: CLAUDE.md. No dependencies. Windows target: temp file + `renameRetry` for writes. Git via `lib/git.mjs`. Module header comments say why. Plain English user-facing text with a next step.
- Never weaken `assertOwner` or bypass it. Never read `.credentials`, token files or `~/.atelier/dashboard-token` from your own shell.
- Tests: `ATELIER_HOME` = mkdtemp, `ATELIER_NO_TICK=1` before imports, never the real `~/.atelier`. Header comment per test file. New behaviour has a test.
- This repo is the live install: work only in your task worktree; never switch the main checkout; never touch port 4747; headless browsers only.
- Done means: `node --test test/*.test.mjs` passes in full (paste the summary line), plus proof the change works as the owner will meet it (real run log, or headless screenshots for anything on screen), in `evidence/` and `EVIDENCE.md`.
- If you need a file outside your --files, list it in your first progress note rather than stopping; the lead widened scopes up front to avoid that.
