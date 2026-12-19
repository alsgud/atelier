# T5 (C-17): no finished work is stranded on the PC

Read atelier/briefs/r4-common.md first. Audit findings 17 and 18.

## What changes for the owner
Work the team committed always reaches GitHub, and cancelling a task never silently strands real work in its folder.

## Build
1. (17) `lib/sync.mjs` pushes only the base branch. Also push the checkout branch when it isn't the base and is simply ahead of its upstream (fast-forward, not diverged). Diverged: don't push, emit one plain event saying so. Never force.
2. (18) When a task is cancelled (`atelier cancel` path in bin/atelier.mjs and wherever cards move to cancelled/archived), commit what's left in its worktree before archiving it, reusing `commitIfDirty` (the same helper used after each iteration), with a message saying it was saved at cancel. Then tidy can treat the worktree as clean.
3. Tests for both, using temp git repos (bare remote + clone) inside the mkdtemp home.
4. Also, as a separate small check: run `powershell -NoProfile -ExecutionPolicy Bypass -File atelier/scripts/delete-merged-branches.ps1 -DryRun` from the **main checkout path** (C:/Users/oiyew/Documents/atelier) in dry-run only (it only prints; never run it without -DryRun) and paste the output into EVIDENCE.md. If the script has a bug, say what; don't fix it outside your files, the lead will.

## Proof
Test output, plus a run log of each behaviour on throwaway repos.

## Out of scope
Anything else in sync/tidy. No change to push timing.
