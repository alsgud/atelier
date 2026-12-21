# Round 6, C-34: cut plan waste (owner, 22 Dec)

Owner: "Can we make sure the efficiency of workflow is up to standard and all agents are working optimally without wasting so many usage credits? If we're using models that are way too smart, excessively, or agents are running in loops where they don't need to, or they're auditing things in inefficient ways when they don't need to, we need to eliminate all of that."

Evidence: atelier/research/usage-waste-2026-12.md (task j5c2). Read its table "Options compared"; the fix numbers below are its rows. Read atelier/TASTE.md. Every task: the full suite passes, new behaviour has a test, EVIDENCE.md shows the change working (a real or dry run, read-only on ~/.atelier). These change how every project's agents run, so keep each change small, default-safe and reversible by a setting, and say in EVIDENCE.md how to turn it off.

## E1 backend (sonnet): no model smarter than the job by accident (#4, #8, #10)
- #4: tasks that name no model must not fall through to the account default (Fable on 18-19 Dec). Resolve them to the role's roster model, else a pinned project default (Opus), never the account default. lib/models.mjs:61 assumes Fable is the account default: fix that assumption. lib/project.mjs DIAL_DEFAULTS / teamModel.
- #8: roster default model per role for new and existing projects: sonnet for builder, backend, systems, reviewer-of-small (see E2); opus for designer, researcher, ml, frontend, lead. Existing explicit --model on a task still wins. Show the change in `atelier project status`.
- #10: agents get only the toolkit's MCP servers, not the owner's claude.ai connectors, unless the task names them with --tools: add --strict-mcp-config to the agent's claude args (lib/runner.mjs claudeArgs, ~656) together with its --mcp-config. Drop playwright from ROLE_KITS (lib/toolkit.mjs:55-64) for reviewer and auditor; keep it for designer and frontend only when the task asks (`--tools playwright`), since they mostly drive it from scripts. Measure first-turn cache_creation tokens before and after on one tiny dry iteration.

## E2 backend (sonnet), after E1 (same runner file): reviews and proof gates sized to the task (#2, #7)
- #2: in needsReview() (lib/runner.mjs:385) and reviewerModel() (:651): a task whose own spend is under $2 and that changed no security or owner-path file (lib/owner.mjs, lib/dashboard.mjs auth, lib/webauthn.mjs, lib/inbox.mjs versions, guard) gets a Sonnet review at medium effort; others keep Opus high. Never skip review entirely.
- #7: evidenceState() (runner.mjs ~320): evidence is fresh if newer than the last commit that touched non-evidence files (committing EVIDENCE.md itself must not make it stale). Move the evidence rule into the task prompt before the work, not after DONE (evidenceBrief, ~333).

## E3 backend, after 4f3b (lib/tick.mjs): the lead wakes less and stays lean (#5, #6, #9)
- #6: debounce `atelier watch --once` (bin/atelier.mjs ~1485): after the first event, wait up to 3 minutes for more and print them as one batch, except owner decisions (ask-answered, approvals, owner-note, checklist-judged), which print at once. Don't wake for paced, a repeated push-failed in one outage, or a request the lead already closed.
- #5: rotate a lead to a fresh session (the existing fresh-restart path) when its context passes about 200k tokens, or when it resumes after over 1 h idle, rather than resuming a cold large session.
- #9: a runner that died: resume it once without a stalled event to the lead. A task paused on its iteration limit whose check passes and whose last iteration made commits: extend it once by 1 iteration automatically, and tell the lead only if it pauses again.
- Also: the lead's Stop hook keeps saying "Your watch isn't running" when the watch was started from PowerShell rather than Bash (lead sessions where Bash is denied), which costs a lead turn each time. Make the check find the watch however it was started.

## E4 backend (sonnet): lead rules (#3, and the extension half of #9)
roles/lead.md: no cancel after round 2 without reading the branch and salvaging what's good; say why on every cancel (already enforced by `atelier cancel --why`; check the board's lead-cancel path too); before extending, ask "is it converging?" (compare the last two progress notes), else replan. Lead's own turns: on a watch wake with nothing to decide, re-arm and stop without writing to the owner. Keep it short; lead.md is already long.
