# Brief: the agent account build plan (C-21, R-23 stage 2)

Read atelier/research/owner-action-protection.md (Option B, Stage 2), docs/agent-account-trial.md and the real
results in C:/Users/oiyew/.atelier/runs/agent-account-trial/trial.log: secrets refused; the bridge streams and the
job kills the whole tree; a git fetch from an agent-owned clone runs none of its code; the OWNER RIGHTS rule holds;
agent folders must live outside the owner's profile (check 4). Check 9 (Claude signed in as the agent account) may
still be open: plan for both outcomes.

Write **docs/agent-account-design.md**, a build plan the lead can split into tasks. No code.

1. A table of every file under ~/.atelier that agent-run code writes today (board cards, asks, events, requests,
   messages, progress, evidence, worktrees, lessons and the rest), found by reading lib/ and bin/atelier.mjs: which
   module writes it, and whether it is owner state.
2. The drop-folder protocol: what an agent writes in its run's out/ folder, how the owner-side tick validates it,
   stamps `actor`, and appends to the real file, and what it refuses.
3. The folder layout outside the profile (for example C:/atelier-agent/...) and the rights on each folder.
4. Agent-owned clones instead of worktrees, and how the runner fetches and pushes.
5. The runner's spawn bridge, and how the lead, reviewer and auditor also run as the agent account.
6. The order to build these in: each piece with its files, the test that proves it, and a rough size in iterations.

Plain English, tables welcome, under about 4 pages. Done: the file exists, the full suite still passes.
