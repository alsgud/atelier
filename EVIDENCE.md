# EVIDENCE: F-26, Tuesday's working count (2026-12-21, real ~/.atelier, read-only)

Tuesday `status` for atelier-ui: "1 task working: Tuesday's count of what is running uses the dashboard's own counter (Building)".
Dashboard counter (`team(metrics.status(a), leadState(a)).working`, what `/api/overview` sums into `working`), all projects:
atelier-ui 1, every other project 0 (11 projects). Same as Tuesday: 1 = this task (the lead was not running, no audit, nothing paced).
Test: test/mcp.test.mjs adds a paced task to the fixture board; Tuesday's working list equals `team().working` and leaves the paced task out.
Full suite: 437 pass, 0 fail, 2 skipped.
