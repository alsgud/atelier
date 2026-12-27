# The project map, built for real (C-58)

Shared by every piece, and the contract between them. The owner accepted the design and said "Let's start it" (27 Dec 2026).

## What the owner gets
A **Map** tab on every project, PC and phone: the fuller montage (**Full**, shown first) with a **Simple** switch beside it, live, searchable, with pictures that pop up where they point and what happened in time order when they pick something.

Read first: `atelier/TASTE.md` (the map lines), rulings R-27 to R-30, `atelier/design/free-map/README.md` (Full: the **montage** take only, not the vault), `atelier/design/montage/README.md` (Simple, and the story, which serves both), `atelier/research/project-map-data.md` (where facts come from).

This is a port, not a redesign. The design's code runs already: reuse it. Improve it only where this brief says.

## Rules for every piece
- No dependencies, no build step, works offline. Project and owner text goes in as text only (`textContent`), never as HTML.
- The dashboard stays fast (R-4): nothing is worked out inside a request the owner waits for. First paint under about 100 ms on the PC.
- Nothing moves by itself. Old things keep their places for good; new ones find room. The camera never moves unless the owner moves it. Leaving a search or a story brings back the exact view.
- Nothing is invented: a link has a written reason; a guess says "Not confirmed"; a thing without a known time is left out of the story and counted.
- Read the project's team branch from git, never the folder on disk (it can be thousands of commits behind). Never write in a project's repo.
- Real project data stays in `~/.atelier` and in run folders: never committed. Tests use made-up projects.
- Never print or store keys, emails or folder paths in the map's data.
- Tests set ATELIER_HOME to a temporary folder. One headless browser at a time; never a window on the owner's screen; close everything you start.
- Size the work to what is asked. The numbers of rounds and hours on the card are a safety stop, not a target: finish when it is done.

## The contract
`GET /api/map/<alias>` answers from a stored copy, signed in and read only:

    { v, at, building, problem?, nodes, links, places: { pc, phone }, simple: { places: { pc, phone }, top, heard }, counts: { unplaced, undated } }

- `v`: changes whenever the content does. `?v=<v>` answers `{ v, same: true }` when nothing changed.
- `nodes`: `id, kind, name, key, words, line, sub, t`. kind is subject, idea, decision, words, work, paper or picture. Ideas also `open, status, asked`; decisions `plain, dayOnly`; work `role, state, life`; pictures `big, small, large`: addresses made with the same signed file links the dashboard uses for evidence today, refreshed as those are.
- `links`: `a, b, why, n, unsure`.
- `building: true` with no nodes: the first map is still being made. `problem`: one plain sentence for the owner.
- The exact inner shape is what `sample.js` in both design folders shows. If a piece has to differ, it writes the difference here first, in the same commit.

**As built by piece 1 (lead's ruling on request cjvr, 27 Dec). Where it differs from the lines above, this wins.** The header of `lib/project-map.mjs` has the full list.
- `kind` is the design's own word: `part` (subject), `piece` (a named piece of a subject; Full only), `idea`, `rule` (decision), `said` (the owner's words), `task` (work), `doc` (paper), `pic` (picture).
- The answer also has `now, name, left, looked`. `t` is 0 when no time is known: leave that thing out of the story.
- `simple` also has `tier` (`{ id: 0|1|2 }`) and `weight` (`{ id: n }`). `simple.heard` is `{ decisionId: keyword }`: the page splits each one into the words and the decision itself (`splitHeard` in `lib/project-map-place.mjs`); places, tier and weight already hold the ids `q:<decisionId>`.
- Piece 3 calls `readMap(alias, { v, picture })`, where `picture(nodeId, 'small' | 'large')` returns the signed address. It adds the signed picture route, which serves only what `pictureFile(alias, id, size)` returns.
- Seed names, ready to copy as `names.json`: `C:/Users/oiyew/.atelier/runs/927u/seed/voice.names.json` and `visual.names.json`. Never commit them.

Names live in `~/.atelier/projects/<alias>/map/names.json`, places in `places.json` and the finished map in `map.json`, beside it. A name the owner or a lead corrected is never overwritten.

## Piece 1: the data (backend)
Files: `lib/project-map.mjs`, `lib/project-map-place.mjs`, `test/project-map.test.mjs`, `test/project-map-place.test.mjs`. No HTTP and no dashboard file: piece 3 wires it.
- Port `collect.mjs` and `place.mjs` of both folders into modules: `readMap(alias)` (the stored copy, instant), `refreshMap(alias)` (works it out, stores it, returns whether it changed), `mapState(alias)`.
- Sources, all already on disk: criteria and checklist lines (ideas), rulings (decisions and the owner's words in them), the owner's messages in the conversation, task cards (work, state, files, times), research and design papers, evidence pictures.
- `refreshMap` runs in a child process, so it never blocks the dashboard. Fingerprint the sources and do nothing when none changed.
- **Works with no names file:** subjects come from the criteria's groups or the main folders, names are cut to four words, anything unplaced is counted. It must be worth looking at for a project nobody has named yet.
- Seed names exist for two real projects (the lead gives the folder in the task). Read them, check them, say in the notes how they would be copied in; piece 3 does the copying.
- Pictures: when a picture was made is its own file or log time, never its card's last change.
- Done means: tests on made-up projects for places kept (add 12, remove 1: 0 moved), nothing changed means no work, no names file, untrusted text left as plain text, team branch read and not the folder; and a log of real runs on the voice, visual and atelier-ui projects with time taken and counts.

## Piece 2: the picture (frontend)
Files: `dashboard/map/**`, `test/ui-map.test.mjs`. Not app.js, index.html or any other file. The folder keeps it clear of other tasks' files.
- `dashboard/map/map.js` offers `mount(element, { load, frame, onTalk, onOpen })` and `update(data)` and `unmount()`: Full, Simple, the switch (the choice is remembered on the device), search, story, list, opened thing, keys, touch.
- The dashboard's own tokens, dark and light. Shapes say the kind of thing. Only lilac, red and green carry status.
- The story in time order opens on picking, in both views.
- Opened large: a decision shows its `plain` sentence when it has one, with its full text one press away.
- Pictures: small ones first, the large one fetched only when shown large. Opening one uses the app's full-screen viewer through `onOpen`, not a second viewer.
- A pinch on the map zooms the map; it never zooms or scrolls the page. The map fills the tab: no scroll inside a scroll.
- `update` changes states and adds new things in place: they fade in, nothing else moves.
- Empty, building, problem and offline states, in plain words. The offline notice must not hide any part of the map on a phone.
- Fix two known faults on the way: in Simple, a few story lines cross a subject's name; `checks/use.mjs` crashes on a project with nothing stuck.
- Port `still.mjs` and `read.mjs` into the test tools; prove with them that nothing jumps and all that is lit can be read, at 1440 and 390, on the made-up projects and on the two real maps (the lead gives the folder).

## Piece 3: into the app (frontend, after 1 and 2 and after the two fixes in app.js)
Files: `dashboard/app.js`, `dashboard/index.html`, `dashboard/map/**`, `dashboard/phone.css`, `lib/dashboard.mjs`, `test/ui-map-api.test.mjs`, `test/ui-map.test.mjs`.
- `version()` in `lib/dashboard.mjs` looks only at the top of `dashboard/`: make it see `dashboard/map/` too, so open pages reload when the map changes.
- The endpoint above, the Map tab in every project (after Overview), refreshes in the background when a project's sources change, and the app's live updates feeding `update`.
- "Talk about this" opens the conversation with that project's lead with the thing named in the message box. It sends nothing by itself.
- Copy the seed names for the voice and visual projects in on first start, only where there is no names file.
- Nothing else on the project page changes: the tidied pages are a later line.
- **Safety, for the builder and the reviewer; this wins over the words on the card (27 Dec):** that morning a test on a copy of the real data pressed Approve, and the owner's real command ran. So before the dashboard starts on a copy: set ATELIER_NO_TICK=1, leave out every Inbox item, waiting approval and gate (copy only what the map and the task list read), leave out tokens, sessions and passkeys, and point every project at a throwaway clone with no remote, never the real repo. Never press approve, answer, merge, start, stop or send there. Anything that needs a press is tested on made-up projects. A stub in the browser is not protection.
- `load` must fail, not hang: give the request a time limit, or the map stays on "Opening the map". Each `onOpen` item needs `a` (the project), or `cover()` in `dashboard/talk.js` won't offer "Talk about this". Mounting notes: the header of `dashboard/map/map.js`.
- Run `still` and `read` on real `readMap` answers (`C:/Users/oiyew/.atelier/runs/a559/review-evidence/round2.mjs` does it). Three small faults to fix on the way are under Follow-ups in `runs/a559/REVIEW.md`: a story step with no room on a phone, one short line at 1440, and the focus lost on "Try again".
- Proof on such a copy of the real projects: opening the tab, a task starting and finishing while it is open, search, story, both views, both sizes, and timings with the full history.

## Piece 4: names that keep themselves (backend, after 3)
Files: `lib/project-map-names.mjs`, `lib/project-map.mjs`, `test/project-map-names.test.mjs`.
- New things without a keyword or subject are named in one small batch by the cheapest model, at most once a day per project, and only when something new exists. Its tokens count in the project's meter. It gets only the new items and the fixed subject list, never code. It may never rename or move anything that has a name.
- A project with no names at all gets its subjects drafted once, the first time the owner opens its map.
- Offline, or over the day's limit: keep the plain names and try later.
