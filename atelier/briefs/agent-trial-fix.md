# Agent account trial, second try (C-21)

The owner ran the trial for real on 2026-12-20. Full log: `C:/Users/oiyew/.atelier/runs/agent-account-trial/trial.log`.

Passed: 1-5 (secrets and owner state refused), 8 (Claude Code starts as the test account), 13-14 (OWNER RIGHTS rule).

Broke inside the script (not the plan):
- **6, 7** (bridge, job): `Cannot bind argument to parameter 'InputObject' because it is null`.
- **9** (Claude sign-in): the owner never got to sign in. Claude refused the settings files under `granted\.claude`
  ("path could not be vetted"), then exited with "Input must be provided either through stdin or as a prompt argument
  when using --print". The sign-in window must start plain interactive `claude` (no `-p`), with its working folder
  somewhere that has no `.claude` folder. Check 9 then reported "Not logged in".
- **10-12** (git trap): the test account's commit failed, so nothing after it proved anything. Set user.name and
  user.email for that repo (and HOME if it is needed), and print git's own error when a step fails.
- **Launcher**: the Inbox stops waiting after 15 minutes. The launcher should open the trial window and return at once,
  saying the trial is running and where the log is. The lead reads the log afterwards.

Reproduce each failure as far as you can as the current user (run the same snippets, as asgg did), then fix it. In
EVIDENCE.md, show the error before and the output after for each snippet, plus the `-DryRun` output. Run only the
dry run, never the real thing. Change nothing else.
