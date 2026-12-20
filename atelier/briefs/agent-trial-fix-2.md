# Agent account trial, third try (C-21)

Second real run, 2026-12-20, log: `C:/Users/oiyew/.atelier/runs/agent-account-trial/trial.log`. 10 of 14 PASS:
1-3, 5 (secrets refused), 8 (claude starts), 10-12 (git trap: armed, refused, fetch runs none of its code), 13-14.
Check 4 FAIL is the expected real finding (agent folders must live outside the owner's profile).

Still broken in the script:
- **6, 7** (bridge, job): node says `EPERM: operation not permitted, lstat 'C:\atelier-agent-trial'`. The root folder
  is open only to the owner, SYSTEM and Administrators, so the test account can't read attributes of it, and node
  examines every folder on its path. Grant the test account read-attributes and list (no write) on the root folder
  itself only, nothing inherited, and check node runs there. Show the before and after with the same snippet as the
  current user (deny yourself those rights on a stand-in root to reproduce, as deqb did).
- **9** (Claude sign-in): the Claude window as the test account closed with exit -1073741510 (the console was closed or
  sent Ctrl+C) before the owner could sign in, then check 9 said Not logged in. Find a way to open an interactive
  window for the test account that stays open until the owner signs in and types /exit (its own console window,
  with the user profile loaded; working folder the empty granted\signin), and print in the trial window, plainly,
  what the owner should do if it closes early. If this can't be made reliable, make check 9 SKIP with that reason
  and say so in docs/agent-account-trial.md; don't let it block the rest.

Run only the dry run for real. In EVIDENCE.md, show the before and after for each snippet, plus the -DryRun.
Change nothing else.
