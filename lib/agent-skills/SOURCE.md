# Where these skills come from

- Source: https://github.com/addyosmani/agent-skills (MIT, the text is in `LICENSE`)
- Commit `702dac3bb2282d8c88c003acb15070e21331cd08`, version 0.6.21, committed 22 Dec 2026, read and copied 26 Dec 2026
- The git history keeps the verbatim copy as its own commit, so `git log -p lib/agent-skills` shows every change.

Each skill is its own plugin folder, so a role loads only its own (`lib/toolkit.mjs`). No scripts, hooks, agents or commands were copied.

## Changed in every skill

- A note at the top: standing orders, the role prompt, the brief and the owner's rulings win; nobody is watching, so questions go to QUESTIONS.md or the lead; nothing is downloaded or installed.
- A much shorter description (every description is sent with every round).

## Changed per skill

| Skill | Changes |
|---|---|
| debugging-and-error-recovery | Removed the reference on command-line tools, the `npm` command blocks and `git bisect` (no moving the worktree to old commits). "Ask the user" became "record it". A missing package is reported, not installed. |
| test-driven-development | Removed the browser DevTools section, the spawn-a-subagent section and the JavaScript testing patterns reference. |
| api-and-interface-design | Added that an approved contract wins. Removed the pointer to a skill that isn't here. |
| security-and-hardening | "Ask first" became a request to the lead. The package-manager section no longer tells anyone to install or run an audit tool the project doesn't have. Left out `references/shared/security-checklist.md` (mostly install commands) and its links. Reviewers change nothing. |
| code-review-and-quality | Rewritten much shorter: its own severity labels, approval bar, change-size rules, review-speed and disagreement rules repeated or contradicted the reviewer's role prompt. Mutation testing happens in a copy, never in the worktree. |
| accessibility-engineering | Rewritten: the `npx` scanners and the audit script are replaced by checks in the headless browser; screen reader testing is recorded as untested. Removed pointers to a skill and an agent that aren't here, and the checklist's testing-tools block. |
| performance-optimization | Measuring uses the headless browser and the project's own tools. Removed the `npx` checks, the field-library example and the links to a checklist that isn't here. |
