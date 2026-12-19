# Plan: one kind of project, a Pair mode, and a Library

Status: draft for the owner to review. Nothing here is built yet.

## Why

New projects make you choose a team shape (Pair, Team or Game). That choice belongs to the lead, and it changes as the work goes on. A game is just a project whose lead hires a game designer.

Two things Atelier can't do today:

- **Work side by side with an agent.** Today you approve things in the Inbox. There's no way to go back and forth live, with a reviewer watching.
- **Keep documents that aren't code.** That covers your notes, research, and a written history of what each project did, why, and when.

The plan has four parts. Each part ships separately and works without the parts after it.

---

## Part 1: Drop the team picker; the lead builds the team

**What you'd see**

- The New project form loses the Team section.
- Each round's plan in the Inbox includes a line like *"Team this round: designer, frontend, reviewer (adds frontend, lets systems go)"*. Approving the round approves its team, so you never get a separate question about staffing.
- The Office shows the current team, as it does now.

**How it works**

- A new project starts with the lead and a reviewer. The reviewer stays because separate checking is where the evidence says the gains are (see [research-team-design.md](research-team-design.md)).
- When the lead proposes a round, it names the roles that round needs. It adds and removes them with `atelier project role add|remove`, which already exists.
  - A role leaves only when it has no live task.
  - A role's file ownership (`owns`) comes from its template, as now.
- `ROSTERS` stops being something the owner picks. Instead the lead gets a list of known roles to hire from, with one line on each, in `roles/lead.md`.
- The `researcher` role stays available at any time, as now.

**Existing projects** keep their current teams. The lead may change them from its next round on.

**Changes**

- `dashboard/app.js`: remove the Team section from the form.
- `lib/newproject.mjs` and `lib/project.mjs`: the default team becomes the reviewer.
- `--roster` keeps working for the CLI and for old scripts.
- `lib/checklist.mjs`: a round can carry an optional `team` list, shown in the round's Inbox item.
- `roles/lead.md`: a new rule on shaping the team each round, with the list of roles.
- Tests: proposing a round with a team changes the roster on approval, and a role with a live task isn't removed.

**Size:** small, about one sitting.

---

## Part 2: Pair mode

**What you'd see**

- The project page gets a switch with two settings:
  - **Team**: the lead runs the work and you answer in the Inbox. This is how it works today.
  - **Pair**: you work directly with one agent.
- You can switch at any time. Switching to Pair pauses new team tasks; work already running finishes.
- In Pair, a session called *"<project> pair"* appears in your Claude app, the same way *"<project> lead"* does today. You talk to it there.
- A reviewer watches what the pair session changes and posts notes to an Inbox item:
  - **must-fix** notes reach you;
  - **minor** notes stay on the item.
- Switching back to Team: the pair session writes a short hand-off (what changed and what's half-done). The lead reads it before its next round.

**How it works**

- `atelier pair <alias>` starts a Claude session with remote control, the same way `atelier lead` does.
  - It runs with the `pair` role: a builder that may edit anywhere in the repo except the files no agent may touch (charter and rulings).
  - It works in its own worktree, so the team's worktrees aren't touched, and lands through the same checks as any other task.
- While Pair is on, the lead stays in a watch-only state. It doesn't propose rounds, and its Stop hook doesn't push it to plan.
- The reviewer runs after each commit the pair session lands. It uses the existing reviewer prompt, pointed at that commit, and checks against the charter and acceptance criteria.
- Cost: Pair mostly costs one session plus a short review per commit. The project's day limit still applies.

**Changes**

- New `pair` command and a `roles/pair.md` role.
- A `mode: 'team' | 'pair'` field on the project.
- The Stop hook and tick skip team planning while in Pair.
- A reviewer trigger on each commit the pair session lands.
- Dashboard: the switch, plus "Pair session on/off" on the project page.

**Size:** medium.

---

## Part 3: The Library

**What you'd see**

- A new **Library** item in the side nav, under Projects.
- **Folders and documents**, like a small Drive:
  - Each project gets a folder automatically.
  - You can make your own folders, such as *Ideas*, *Research* or *Personal*.
- **Documents are Markdown.** You can read and edit them in the dashboard, with a simple editor and a preview.
- **Search** across everything.
- **History** for every document: who changed it (you or which lead) and when, with the earlier versions viewable.
- **Access per folder**: on each folder you choose which leads can read it and which can write to it.
  - Each project's lead can read and write its own folder by default.
  - Everything else is closed to agents until you open it.

**Where it lives**

- The documents are ordinary files in `~/.atelier/library/`, so you can also open them in Explorer or any editor.
- That folder is a git repo, which is where the history comes from.
  - The dashboard and the CLI commit each save.
  - Changes you make outside Atelier are committed the next time Atelier looks.
- Folder access is stored in `~/.atelier/library/.access.json`.
- It isn't pushed to GitHub unless you choose that later.

**How leads use it**

- New CLI commands, which check access before they act:
  ```
  atelier library ls [folder]
  atelier library read <path>
  atelier library write <path> --from <file>
  atelier library search <words>
  ```
- Agents use the CLI rather than file tools. The existing guard (`lib/guard.mjs`) blocks direct edits under `~/.atelier/library/`, so access is always checked and every change is recorded under the agent's name.
- Leads can share across projects through a folder you open to both. Research reports that a lead decides are worth keeping can be copied into the Library.

**Changes**

- New `lib/library.mjs`: paths, access checks and git commits.
- A `library` command in `bin/atelier.mjs`.
- Dashboard API routes in `lib/dashboard.mjs`.
- A Library screen in `dashboard/app.js`: tree, document view and edit, history, and access settings.
- A guard rule.
- Tests:
  - access is refused without a grant;
  - every write makes a commit with the right author;
  - edits made outside Atelier are picked up;
  - a refresh never wipes text you're typing.

**Size:** the biggest part, a few sittings. It can ship in two steps:
1. Read and write with history (CLI and dashboard).
2. Access settings and search.

---

## Part 4: Project history (the Chronicler)

**What you'd see**

Each project's Library folder gains a **History** folder:

- `timeline.md`: what happened, week by week.
- `decisions.md`: each real decision, covering what was chosen, the options, why, who decided, and when. It links to the Inbox item or ruling it came from.
- `milestones.md`: the moments that mattered, such as the first playable build, a design freeze or a launch.
- `research.md`: an index of research reports, what each one decided, and whether that still holds.

You can also sit down with it in Pair style. A *"history"* session in the Claude app asks you what things meant ("the move of C-48 to the next round: was that a scope cut or just timing?"). Your answers go into the documents.

**Where the facts come from**

Atelier already records all of this, so nothing is rebuilt from memory:

- events: `~/.atelier/events.jsonl`
- Inbox items with your answers: `projects/<alias>/asks.json`
- rounds and lines: `projects/<alias>/checklist.json`
- charter, rulings and research in the project repo: `atelier/CHARTER.md`, `atelier/RULINGS.md`, `atelier/research/`
- lessons: `~/.atelier/lessons/<alias>.md`
- git history

**How it works**

- A `chronicler` role, started with `atelier chronicle <alias>`:
  - It reads only these sources and writes only to `library/<alias>/history/`.
  - It keeps a marker of where it read up to, so each run only adds what's new.
  - It never rewrites your own edits to those documents; it adds below them.
- It runs when you ask. There's an optional weekly refresh, which stays off until you turn it on, because it costs tokens.
- A one-time first run per project builds the full history. It will cost more than the weekly runs, so it asks before starting.
- Atelier itself could be the first project it covers.

**Size:** medium, after Part 3.

---

## Order

1. **Part 1.** It's small and removes the confusing choice right away.
2. **Part 3, step 1.** The Library with history.
3. **Part 4.** The Chronicler. This is what you asked for, and it shows whether the Library works in practice.
4. **Part 3, step 2.** Access settings and search, once leads start sharing.
5. **Part 2.** Pair mode.

## Questions for you

1. **Where the Library lives.** `~/.atelier/library/`, or a folder you'd rather see, such as `Documents/Atelier Library`?
2. **Lead access by default.** Can each lead read and write only its own project's folder, with everything else closed? Or should leads be able to read the whole Library?
3. **Where Pair happens.** In the Claude app, like leads today, or in a chat panel inside the dashboard? The dashboard would be more work.
4. **The Chronicler's weekly refresh.** Should it stay off until you turn it on?

## Not in this plan

Cleaning up the Activity and project screens. You said that can wait. It would also be easier once the Library shows how the side nav should look.
