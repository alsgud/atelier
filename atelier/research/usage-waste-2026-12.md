# Where the last two weeks of plan usage went, and what was waste (8–21 Dec 2026)

Read-only study of `~/.atelier`: 921 board cards, 1,830 run logs (`iter-*` and `review-*`), 12,849 lead turns from the 56 lead sessions' own transcripts, 11,900 events, the three audits, and `atelier effectiveness`. All dollars are "API-equivalent" (what the plan's usage measures), at the account's own list rates. Two weeks total about **$4,400** ($2,200 a week on average; last week alone was about $2,900). I give weekly figures as the two-week figure halved unless I say otherwise.

## Recommendation

The week is going on three things, not on any single bug. **The lead costs 36% ($1,574 over two weeks)**, and almost all of that is steady "wake, re-read about 185k tokens of context, act, re-arm the watch" turns, not restarts. **Review runs 14% ($609)**, and for small tasks the review costs more than the build. **Everything else is the build loops (50%)**, where the waste is cancelled work ($458, 16% of task spend), a model that is pricier than the job needs (Fable by default on 18–19 Dec, Opus for routine work), and about 390 pointless "you forgot your proof" retries.

Cut these ten, in this order, for about **$600–700 a week (roughly 30%) with no change in what the owner sees**. The savings overlap, so don't add the columns naively:

1. Run leads on Sonnet, or at least medium effort (up to $280/wk, riskiest, so trial it on one project).
2. Skip or downgrade the reviewer on small tasks (about $130/wk).
3. Stop cancelling started work, and always say why (about $115/wk).
4. Pin a default model, so nothing runs on Fable by accident (about $110/wk on 18–19 Dec's pattern).
5. Stop leads going cold or fat: rotate a lead before its context passes about 200k, and avoid idle gaps over 1 h (about $95/wk).
6. Debounce the lead's watch, so one wake handles a batch (about $90/wk).
7. Put "evidence" in the task prompt up front and fix its timestamp trap (about $60/wk).
8. Default routine builder, backend and systems tasks to Sonnet (about $65/wk).
9. Auto-handle stalls, budget pauses and re-arms without waking the lead (about $70/wk).
10. Drop the Playwright MCP and the owner's connectors from agents that don't use them (about $30–45/wk, plus fewer stray processes).

Audits are not a problem: about $11 each, roughly $23 for the fortnight. Lead *restarts* are alarming as a count (466 last week) but cheap in dollars (about $30–60 in total); they matter for reliability, not for spend.

Confidence: high on the measured figures (they come straight from the logs). Medium on the savings, which assume the fix works as described. Low on the Sonnet-lead saving, because nobody has tried it. The lead's dollar figure carries one caveat, explained under "What's still unknown".

## The best that exists

There is no outside "best" to copy here. The reference points are Atelier's own measured numbers, plus what Anthropic documents about cost.

### Where the money went (8–21 Dec)

| Bucket | $ (2 wk) | Share of ~$4,400 |
|---|---|---|
| Lead sessions (6 projects, 12,849 turns) | 1,574 | 36% |
| Task iterations (1,381 runs) | 2,211 | 50% |
| Reviews (449 runs, avg $1.36) | 609 | 14% |
| Audits (3 runs) | about 23 | 0.5% |

By project (lead + tasks + reviews): realmillion about $1,016, voice-assistant about $1,008, tuesday-opt-visual about $977, tuesday-opt about $666, atelier-ui about $467, tuesday-visualiser about $259.

Task spend by model (iterations plus reviews, $2,820): Opus $1,913 (68%), Fable $524 (19%), Sonnet $357 (13%), Haiku $26. The Fable money was spent on only two days, 18 Dec ($385) and 19 Dec ($136). It went to tasks that named no model, which then ran on the account default; 282 of 602 tasks name none and carry 78% of task dollars.

Task spend by role (iter + review): designer $883, builder $615, researcher $260, backend $332, frontend $342, ml $211, cognition $80, others under $55 each. Designer on `tuesday-opt-visual` alone is $639.

### Lead (the largest single line)

- 12,849 turns in 14 days (about 920 a day; peak 1,841 on 18 Dec). Average **$0.12 a turn**, with an average prompt of **185k tokens** (14% of turns sit above 300k).
- About 2,850 "wakes" (a wake is one burst from a trigger to the lead going quiet): $0.55 average, or 1,700 of them are the watch ending. Per day about 200 wakes across the six projects.
- Per-wake size: 1 turn $0.15; 2 turns $0.26; 3–5 turns $0.46 (1,472 wakes, $680); 6–15 turns $0.94 (738 wakes, $693); 16+ turns $1.9–3.7 (36 wakes).
- **1,170 "quiet" wakes** (3 turns or fewer, no edit, write or agent call) cost $367 (23% of lead spend). 1,249 of 1,700 watch wakes made no edit at all ($674).
- Which events woke it (watch wakes, $1,045 in total): "requested" (agent request cards) 224 wakes, $158; "done" 185, $143; "needs-lead" 178, $120; "needs-you" 81, $55; stalled 71, $31; push-failed 56, $26; paced 34, $12. Another 767 wakes ($423) had no event text in the first read, mostly the watch ending and the lead reading its output file.
- Where cost sits: with the account's real cache prices (reads about 0.05× input, one-hour writes 2×), cache reads are about 54% of lead dollars, **cache writes 36%** and output 10%. Turns that rebuilt a cold cache (over 150k written at once, typically after an idle gap over 1 h) number 62 and cost about **$190**.
- Context size bands: under 100k $154; 100–200k $704; 200–300k $494; over 300k $222.
- Fresh-restart sessions are cheap: 16 sessions, 142 turns, $15, because they start at about 53k context. 24 sessions cost under $2 each ($13 in all): restarts that died at once on a limit error.
- Lead restarts by cause (events, 8–21 Dec): "restarted fresh" 188; "lead's model ran out" (the Fable limit) 97; "had stopped on an error: usage limit" about 77 (21 weekly, 6+3+3 five-hour, the rest Fable); "keeps stopping, waiting for the owner" 66; "started" about 73; other errors (API unreachable, login expired) 9; stopped listening 4. 18–21 Dec account for nearly all of them, on 19 Dec alone 141 fresh restarts, 97 model-ran-out, 66 keeps-stopping.
- Lead model: 95% of turns Opus, 5% Fable (Fable lead sessions on tuesday-opt and tuesday-opt-visual on 18 Dec).

### Loops

- 1,325 iteration events cost $2,165. Outcome of spend by task: landed 73% ($2,064), **cancelled by the lead 16% ($458, 138 tasks)**, left in review 6%, paused 3%, "check passes but no commits" 2% ($53, 11 tasks).
- `atelier effectiveness` last week: tasks finished 367, landed 59, cancelled 146, stalled loops 70, tasks given more rounds 68, spent on work that never landed $419.74, lead share 36%, lead restarts 466. My figures agree with those.
- **Cancelled work was concentrated.** Cancel dates 15–18 Dec cost $355 of the $458 (about 105 tasks): the realmillion "Party Run" screens (73 cancelled tasks, $266) and tuesday-opt (17, $66). 51 cancelled tasks had run three or more rounds before the cancel ($282). 118 of 138 cancels carry no `--why`, so the owner can't tell a replan from a failure.
- **Retries after "done · check pass".** 391 "no proof of a real run yet" events (181 "evidence older than your last code change", 160 "EVIDENCE.md missing or empty", 50 "no screenshots") each forced another iteration: next-iteration cost **$194**. Reviewer "changes" verdicts (133) caused $152 more rework. Failed criteria cost $28, a failed full suite $10.
- Extensions: 104 (69 tasks), $642 of spend sits on extended tasks; 31 landed ($404), **27 were later cancelled ($189)**. 126 pauses for budget or iteration limit each woke the lead.
- Stalls: 85 "runner process is gone" events across 79 tasks, 63 of which were then cancelled ($293 of their total cost). The half-finished iteration that dies leaves no result record, so the true loss is not in the logs. I estimate it at $60–80.

### Reviews and audits

- 449 reviews, $609, every one on Opus (high effort) or Fable. Round 1 is 77% of them ($495). 70% approve; 133 changes verdicts; 86 round-2 reviews cost $98.
- Review cost against build cost for landed, reviewed tasks: builds under $2 cost $109 in total and their reviews **$125 (115%)**; builds $2–5: 54%; $5–15: 35%; over $15: 16%. Reviews of tasks whose own build cost under $2 total $202 across 179 tasks.
- Audits (three, 11–20 Dec): voice-assistant $11, atelier-ui $12, the two realmillion attempts $0 (failed at once). One checker per area plus a cross-check, about 5 runs, 25–60 shell calls each. No sign of repeated probing worth money.

### Tools loaded and not used

- Playwright MCP (50 tools) was loaded in 408 runs and used in **16** (designers 8 of 197, frontend 8 of 184, builder 3 of 32). Designers and frontend use Playwright through scripts in Bash instead.
- The owner's claude.ai connectors ride into every agent: Figma (102 tools) in 891 runs, used in 93 calls; Mobbin (16) in 786 runs, used once; Claude Docs (16) in 902 runs, never used. Average tool count per run: 85. Anthropic documents that MCP tool definitions are deferred by default, so only tool names and server instructions enter context (code.claude.com costs page). The cost is therefore a few thousand tokens per turn plus server start-up, not the schemas.

## Options compared

The ten wastes, ranked by weekly saving. "Where" is the smallest fix and where it lives. Savings are per week, mid-estimate, from the two-week figures.

| # | Waste | Evidence ($ in 2 wk) | Smallest fix and where | Saving /wk |
|---|---|---|---|---|
| 1 | Lead on Opus at high effort for routine wakes | Lead $1,488 on Opus. 1,170 quiet wakes cost $367 | Launch leads with `--model sonnet` (or `--effort medium`) per project: `bin/atelier.mjs` lead launch (~line 1826) via `project.teamModel(alias)`; or per project in its settings. Try tuesday-visualiser first. Account-measured unit price puts Sonnet at about 0.62 of Opus. | up to $280 (low confidence); $70 if only for quiet projects |
| 2 | Reviews of small tasks | Builds under $2: review $125 vs build $109. All reviews on Opus: $609 | `needsReview()` in `lib/runner.mjs:385`: skip when the task's own spend is under about $2, or run those reviews on Sonnet through `reviewerModel()` (`runner.mjs:651`). Keep Opus for big or risky tasks. | $100–135 |
| 3 | Cancelled and replanned work | $458, 138 tasks; 51 had 3+ rounds ($282); 118 with no reason | `roles/lead.md` line 16 already warns that a third of cancels come before a round runs; add: no cancel after round 2 without reading the branch, and `--why` required in `atelier cancel` (`bin/atelier.mjs`). Salvage the branch before cancelling. | about $115 |
| 4 | Fable by default | $524 Fable (19%), all on 18–19 Dec, on tasks with no model set | Set `claudeDefaultModel` to Opus in `config.json`, or default roster models in `lib/project.mjs` (`DIAL_DEFAULTS`/`teamModel`). `lib/models.mjs:61` assumes Fable is the account default. Fable runs about 1.75× Opus per token. | about $110 (Fable→Opus); $165 if Sonnet for mechanical ones |
| 5 | Fat or cold lead context | Cache writes 36% of lead; 62 cold rebuilds about $190; 300k+ turns $222 | Rotate a lead (the existing "fresh restart" path) when context passes about 200k or after a gap over 1 h, instead of resuming a cold 200k session: `lib/tick.mjs` supervisor (~line 150) with `lib/lead-activity.mjs` for idle. A fresh start is about 53k. | about $95 |
| 6 | Watch wakes for every event | 1,700 watch wakes, $1,045; quiet ones $367 | Debounce `watchCmd` (`bin/atelier.mjs:1485`): wait 3–5 min after the first event so several arrive in one wake; skip `push-failed` during an outage (once per outage), `paced`, repeated `requested` for the same files. | about $90 |
| 7 | Evidence-gate retries | 391 events, next-iteration cost $194 | `evidenceState()` (`lib/runner.mjs:~320`): compare against the last commit that touched non-evidence files (committing the evidence itself makes it "older"); and put the evidence rule in the task prompt up front, not after DONE (`evidenceBrief`, `runner.mjs:333`). | about $60 |
| 8 | Opus on routine builder, backend and systems tasks | Opus non-design, non-research iterations $811; tasks under $3 on Opus $289 | Roster `model: sonnet` per role in `lib/project.mjs`/project JSON. Sonnet tasks landed as often in the sample (backend 13 of 15). Keep Opus for designer, researcher, ml. | about $55–75 |
| 9 | Churn that wakes the lead for no decision | 126 budget/iteration pauses (extended 104 times; 27 later cancelled, $189); 85 stalls; 815 turns that only re-arm the watch ($91) | `lib/tick.mjs:44`: resume a dead runner once without emitting `stalled`; auto-extend a paused task once when its check passes and it made progress; make the extension prompt in `roles/lead.md` ask "is it converging?" first. | about $70 |
| 10 | Unused tools in every agent | Playwright MCP loaded 408×, used 16×; Figma/Mobbin/Docs connectors in about 900 runs, used 94 calls | Remove `playwright` from `ROLE_KITS` (`lib/toolkit.mjs:55-64`) for designer, frontend, reviewer, auditor; add `--strict-mcp-config` to `claudeArgs` (`lib/runner.mjs:~656`) so agents get only toolkit MCPs, not the owner's connectors. | about $30–45 (also fewer stray browser processes) |

Not worth chasing: audits ($23), the restart count itself ($30–60), failed suites ($10), failed criteria ($28). Task 4f3b (leads reopening while the plan is empty) overlaps #5 and #6; don't count both.

**What would change the order.** If Sonnet leads work (#1), the value of #5, #6 and #9 shrinks by about 38%. If the owner is happy to lose the review on small tasks, #2 is free. If Fable is the plan's separate allowance (it showed its own "Fable limit" and reset time), then #4 is about where that allowance goes, not the shared weekly total; check the plan page before counting it.

## What failed

- **Restarts as the explanation.** "466 lead restarts" suggests a re-reading bill. The logs say otherwise: restarts that start cost about $1; most of the 466 died at once on a usage-limit error and cost nothing. The real cost is the long sessions between them.
- **Cheap tasks, expensive gates.** The review and evidence gates were built for $10+ tasks. On sub-$2 tasks they cost as much as the work.
- **Replanning mid-flight.** The 15–18 Dec realmillion cancel wave: tasks queued, run 3–6 rounds, then replaced by a differently-shaped task. No reason recorded, so nobody can learn from it.
- **Extending on hope.** 27 of 69 extended tasks ended cancelled, $189 after the extension decision.
- **Estimating the lead from a flat rate.** `recordLead` (`lib/budget.mjs`) prices lead tokens at the tasks' blended rate, so it overstates cache-heavy turns and overstates Fable leads ($213 recorded vs about $90 from the transcripts). Use transcripts' own token mix when a number is a decision.
- **Dead-end search:** I looked for lead cost per restart in `lead-transcript.txt`; it holds one line (107 bytes). The real data is Claude's session files under `~/.claude/projects`.

## What's still unknown

- **Whether Sonnet can lead a project.** Nothing in the logs says. Cheapest test: run one low-stakes project's lead on Sonnet for three days; compare asks per landed task, cancel rate and owner overrules (all in `atelier effectiveness`) against the previous three days.
- **The dollars Anthropic actually charged the plan.** All figures are list-price estimates; the lead's are token-mix estimates scaled to the recorded $1,574. Plan usage may weigh Fable and cache writes differently. Cheapest check: compare the plan page's weekly percent with the sum for the same hours.
- **Cost of the dead iterations.** A runner that dies mid-iteration writes no result line, so stalls are undercounted. Cheapest fix: log the live token count when a stall is detected (the runner already writes live usage every 20 seconds).
- **How many cancels were really waste.** Some cancelled branches were salvaged. Cheapest check: count commits from cancelled branches that reached main.
- **Real token size of the unused tools.** I did not measure the connector list in the prompt. Cheapest experiment: run one iteration with `--strict-mcp-config` and compare the first-turn `cache_creation` tokens (my own run's first turn was 46k).
- **Which small reviews caught something.** Whether the 30% of reviews that ask for changes were on small tasks is not split out; check `reviewed` events against build cost before skipping reviews.
- **Week 1 vs week 2.** Spend rose from about $1,300 to about $2,900 in the second week; this report does not separate growth in work from growth in waste beyond the items above.

## Sources

Local sources come first (all read-only, window 8–21 Dec 2026). Their locations, since they are files not links, are under `C:\Users\oiyew\.atelier\`: `board/*.md` (cards), `runs/*/iter-*.jsonl` and `review-*.jsonl` (usage per call, model), `projects/*/lead-usage.json`, `events.jsonl` and `events-0.jsonl`, `projects/*/audits/*`, and `~/.claude/projects/<project>/<session>.jsonl` (lead transcripts). Code read: `lib/tick.mjs`, `lib/runner.mjs`, `lib/toolkit.mjs`, `lib/models.mjs`, `lib/budget.mjs`, `roles/lead.md`, `bin/atelier.mjs` in this repo.

External, read 22 Dec 2026 (the pages carry no publication date; the cache page's examples use API version 2026-10-21):

- https://platform.claude.com/docs/en/build-with-claude/prompt-caching : cache reads 0.1× input (0.05× for Opus 5.5 and Sonnet 5.5, 0.025× for Fable), 5-minute writes 1.25×, 1-hour writes 2×, default lifetime 5 minutes. Used to weight the lead's cache costs.
- https://code.claude.com/docs/en/costs : average about $13 per developer per active day; advice to use Opus for hard work and Sonnet for lighter, well-scoped tasks; /clear and /compact for fresh context; disable unused MCP servers; MCP tool definitions deferred by default so only names and server instructions enter context.
- https://code.claude.com/docs/en/cli-reference : `--model`, `--effort` (low to max), and `--strict-mcp-config` (load only servers from `--mcp-config`). Basis for fixes #1, #4 and #10.
- https://code.claude.com/docs/en/mcp : tool search is on by default and can be switched off with `ENABLE_TOOL_SEARCH=false`; I could not confirm its context savings figure.
- https://docs.claude.com/en/docs/build-with-claude/prompt-caching : the older address for the caching page; it redirects to the platform.claude.com page above.
- https://docs.claude.com/en/docs/claude-code/costs : the older address for the costs page; redirects to code.claude.com.
- https://docs.claude.com/en/docs/claude-code/cli-reference : the older address for the CLI reference; redirects to code.claude.com.
- https://docs.claude.com/en/docs/claude-code/mcp : the older address for the MCP page; redirects to code.claude.com.
