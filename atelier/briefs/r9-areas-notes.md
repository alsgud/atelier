# Areas and notes on pictures (round 9: C-65, C-66)

Shared by every piece, and the contract between them. The owner tried the designs, picked them (R-27, R-30) and approved the round on 28 Dec 2026.

## What the owner gets
- **C-65.** On a project's map they open a subject and stand in its **area**: the design now, large; the work under way, live; older pictures around it, always in the same places.
- **C-66.** They mark a spot on any picture, write what should change, and Send. The note says *sent*, *being worked on*, *changed, have a look*, then shows before and after of the same spot side by side. Only the owner closes it.

Read first: `atelier/TASTE.md`, rulings R-27 to R-30, `atelier/design/board/README.md` (version **A** only), `atelier/design/board/a.js`, `core.js`, `a.css`. For the map: `atelier/briefs/r8-map-build.md`, the headers of `lib/project-map.mjs` and `dashboard/map/map.js`.

This is a port of a design the owner accepted, not a redesign.

## Decided by the lead
- **An area is a subject of the map** (`kind: 'part'`), not a second list. Every picture, task, idea and decision already says its subject in `sub`. No new tab.
- The map stays exactly as it is. A picked subject gets one new way in: "Open". Going back brings the map back at the same view.
- The replay stays out.
- Fixed places: each kind of thing has a set number of places. A new picture changes in its own frame; when the places are full, the newest takes the oldest one's place and that one folds into "Older". Nothing on screen moves by itself.
- Red only for what waits for the owner; lilac only where somebody works now.

## Rules for every piece
- "Rules for every piece" and the **Safety** paragraph (piece 3) in `r8-map-build.md` hold here word for word. In short: made-up projects in a temporary ATELIER_HOME with ATELIER_NO_TICK=1; nothing that decides is ever pressed on a copy of real data; no real project data in git; one headless browser at a time, never a window on the owner's screen; close everything you start.
- The owner's words and all project text go in as text only, never as HTML.
- No dependencies, no build step. Nothing is worked out inside a request the owner waits for.
- Don't run the full suite yourself; the runner does.

## The contract
`readMap()` gains `areas`, in a fixed order (the order subjects have today, never re-sorted):

    areas: [{ id, line, current, pics: [nodeId], older: [nodeId], tasks: [nodeId], waiting: [nodeId] }]

- `id`: the subject's node id. `line`: what is happening there, seven words at most; the lead's words when set, else made from the newest open task or idea; never invented.
- `current`: the picture that is the design now. The lead's choice when set, else the newest picture of that subject; null when there is none.
- `pics`: up to 8, newest first, without `current`. `older`: the rest, newest first.
- `tasks`: open tasks there, those being worked on first. `waiting`: things there that need the owner now.
- A subject with nothing in it is still listed, with empty lists.
- What the lead sets lives in `~/.atelier/projects/<alias>/map/areas.json`: `{ "<subjectId>": { line, current } }`. Unknown ids are ignored, and counted in `counts`.

Added by piece 1 as built (mkbj, 28 Dec; its PROGRESS.md under C:/Users/oiyew/.atelier/runs/mkbj has the rest):
- `readMap()` also returns `areaPics: [{ id, kind: 'pic', name, sub, t, pic: 1, small, large }]`: the older pictures the map itself doesn't draw. An id in `current`, `pics` or `older` is found in `nodes` first, else in `areaPics`.
- `counts.unknownAreas`: how many ids in areas.json were ignored.
- `pics` is newest first, so fixed places are the screen's job: a picture keeps its frame while it stays in `pics`, and a newcomer takes the frame of the one that left. Never place by list position.
- `older` can hold hundreds: load pictures as they come into view. `small` may be the full file until its copy is made.

A note, stored by `lib/picture-notes.mjs` in `~/.atelier/projects/<alias>/picture-notes.json`, with its kept pictures in a folder beside it:

    { id: 'N-3', area, picture, spot: { x, y, w, h }, text, state, at, before, after?, task?, thread: [{ from, at, text }], version }

- `spot`: fractions of the picture, 0 to 1. A tap is a small box around the point.
- `state`: sent, working, changed, closed. `before`: a kept copy of the picture as it was when marked, so later cleaning can't lose it. `after`: a kept copy of the new one.
- Functions: `list(alias)`, `add(alias, {...})` (the signed-in owner only), `working(alias, id, task)`, `changed(alias, id, { file, text })` (lead), `again(alias, id, text)` and `close(alias, id)` (owner only, version checked as other decisions are).
- HTTP, wired by piece 4: `GET /api/picture-notes/<alias>`; actions `picture-note`, `picture-note-again`, `picture-note-close` on `/api/action`. Its pictures are served by signed address, and only files the note itself names.

Added by piece 2 as built (jtvf, 28 Dec; exact functions in C:/Users/oiyew/.atelier/runs/jtvf/PROGRESS.md):
- `pictureSeen(alias, pictureId)` gives a string (or null) for the picture as it is now. The page takes it **when the picture is put on screen** and sends it as `seen` with `picture-note`. Without the current value `add` refuses (409, code `changed`), so a retaken picture can't get a note meant for the old one.
- `picture` is a map node id listed in that area, never a path.
- A note's `version` is a string. `again` and `close` need it: wrong or missing is 409 `changed`, a closed or unknown note is `gone`.
- `add`, `again` and `close` are synchronous and are called inside `owner.asOwner`. `close` also works before anything changed (the owner takes a note back). Closed is final.
- `before` and `after` are file names; only `noteFile(alias, id, 'before'|'after'|'closeUp')` turns them into a path, and only those may be served.
- `working` and `changed` don't check who calls. The commands in piece 5 must: only this project's lead (`chat.isLead`).
- A note and an "again" reach the lead as the event `owner-note`; closing writes `picture-note-closed`, a new event that needs its plain sentence in Activity (piece 4).

Added by piece 3 as built (zdy4, 28 Dec; its PROGRESS.md under C:/Users/oiyew/.atelier/runs/zdy4 has the rest):
- It also changed `dashboard/map/story.js` and `dashboard/map/sheet.js`. On a picked subject, "Open" now goes into the area; the old "Open" (all its words and links) is called "Details".
- `area.js` writes the address `#/p/<project>/map/<subject>` itself: nothing is needed for it in `dashboard/app.js`.
- Piece 4 adds one line in `MapTab`'s `ask()` in `dashboard/app.js`, so the pictures in `areaPics` get full addresses as those in `nodes` do (written out in that PROGRESS.md, "For the next task"). Without it, a project whose map draws no picture can't show an area's pictures. With a test.
- In a slot, `pic` is the picture's node id and `frame` its frame. The large picture is shown whole, the small ones are cropped, so a spot lands differently in each.
- Everything in an area has a fixed height so that nothing moves: a note's state needs a place that is always there.
- The only red is `.pm-ar-red`, drawn by `waits()` from `waiting`.

Added by piece 4 as built (rdss, 28 Dec; its PROGRESS.md under C:/Users/oiyew/.atelier/runs/rdss has the rest):
- `GET /api/picture-notes/<alias>?picture=<id>` gives `{ id, area, seen, src }`. Map pictures take `?seen=`, which answers 404 once the file is another version, so the screen is sure it shows what the note names.

Added by piece 5 as built (tkfk, 28 Dec; its PROGRESS.md under C:/Users/oiyew/.atelier/runs/tkfk has the commands, one example each):
- The agents' read-only view holds `picture-notes.json`, the pictures of open notes, and `area-list.json` (each area's names, line and picture ids). It does not hold the map itself.
- A changed picture from a task's agent clone is accepted: `sendChanged` in `lib/ingest.mjs` checks and copies it. `lib/picture-notes.mjs` is unchanged.
- `auto` clears an area's line or current picture.

If a piece has to differ, it writes the difference here first, in the same commit.

## Piece 1: areas data (backend)
Files: `lib/project-map.mjs`, `lib/project-map-place.mjs`, `lib/project-areas.mjs`, `test/project-areas.test.mjs`, `test/project-map.test.mjs`.
- `areas` as above, worked out in `refreshMap`, so reading stays instant. Bump the map's version so stored maps are remade; no thing on the map may change place because of it.
- **Small copies.** Today a picture's `small` is often the full file. Make copies about 480 px wide in the refresh's child process, a few per refresh, kept under the project's map folder, remade only when the source changes, removed when the picture leaves the map. Windows can do this with what it has (PowerShell and System.Drawing); no dependency. If a copy can't be made, the full file is used and the map still works.
- All pictures of an area must be reachable: today the map takes a limited number of recent ones. Raise it only for `older`, not for what the map itself draws.
- Done means: tests on made-up projects for order kept, current chosen and defaulted, new picture replaces the oldest place, untrusted text left as text, copies made once and cleaned up; and a log of real refreshes of the visual, voice and atelier-ui projects with times, counts, and the bytes the first screen of an area needs before and after.

## Piece 2: notes, behind the scenes (backend)
Files: `lib/picture-notes.mjs`, `test/picture-notes.test.mjs`, `lib/events.mjs`, `test/events.test.mjs`.
- The functions above. No HTTP and no command here. `add`, `again` and `close` are owner decisions: use `assertOwner` in `lib/owner.mjs` as its other callers do.
- A new note and an "again" reach the lead's watch as an event in the owner's name, with the area, the words and the note's id. The lead can then read the picture, a close-up of the spot and the words.
- Two notes written at the same moment both survive. A picture deleted at its source doesn't break its note.
- Done means: tests for every state and every refusal: an agent's shell can't add, reopen or close; an old version changes nothing; a path outside the project's own pictures is refused.

## Piece 3: the area on screen (frontend)
Files: `dashboard/map/area.js`, `dashboard/map/area.css`, `dashboard/map/map.js`, `dashboard/map/map.css`, `dashboard/index.html`, `test/ui-area.test.mjs`.
- Version A inside a room, on the dashboard's own tokens, dark and light, at 1440, 820 and 390, and a phone held sideways. It fills the tab: no scroll inside a scroll.
- In: "Open" on a picked subject, and pinching or zooming in on it. Out: Back, Escape, pinching out. Swipe or arrow keys go to the next area. The address remembers the area, so back and reload work.
- Live: `update` changes a picture inside its own frame with a short fade, and nothing else moves. Older pictures open in the same place.
- Pictures open in the app's full-screen viewer through `onOpen`, never a second viewer. Small copies first.
- Empty, one picture, forty pictures, nothing being built, offline: each in plain words.
- Done means: a browser run on made-up projects at all sizes with real touch, showing nothing moves when 12 pictures arrive one by one; first paint of an area under about 100 ms on the PC; screenshots and a recording.

## Piece 4: marking a spot, before and after (frontend, after 2 and 3 and the tidy pages)
Files: `dashboard/map/**`, `dashboard/app.js`, `lib/dashboard.mjs`, `test/ui-picture-notes.test.mjs`.
- The endpoint and actions above, then on any opened picture: tap or drag to mark, write, Send. A half-written note keeps its words and spot when the phone turns, the window changes size or the page redraws.
- Before and after side by side, cropped to the same spot; hold a button to flip them in one place. "Not yet" with words sends it again; "Close" ends it.
- The note's state shows on the picture and in its area. A changed note waits for the owner: red words, and nothing else red.
- The keyboard on a phone must not cover the box being written in.
- Send `seen` with every new note and the note's `version` with again and close. When the server says the picture changed, show the new one in plain words and keep what was written.
- Activity says `picture-note-closed` in a plain sentence.
- `mapSources()` in `lib/dashboard.mjs` also lists `map/areas.json`, so a line or current picture the lead sets shows at once instead of after about a minute. With a test.

## Piece 5: what the lead does (backend, after 1, 2 and the no-dates task)
Files: `bin/atelier.mjs`, `lib/ingest.mjs`, `lib/view.mjs`, `roles/lead.md`, `test/area-commands.test.mjs`, `test/ingest.test.mjs`.
- `lib/view.mjs`: a lead under the agents' own Windows account can read its project's notes and their kept pictures, copied into the read-only view the way `publishChat` copies the conversation. Only that project's notes, and removed from the view when gone. Test it in `test/area-commands.test.mjs`.
- Commands to set an area's line and its current picture, to list notes, mark one as being worked on for a task, and send back the changed picture. They work for a lead running under the agents' own Windows account too (`lib/ingest.mjs`).
- `roles/lead.md`: a few lines, no more. When a note arrives: hand it to the right specialist with the picture, the close-up and the owner's words; send back the changed picture; a point that will last goes in TASTE.md.
- Check that `changed` accepts a picture from a task's worktree when the agents run under their own account: `ownPicture` in `lib/picture-notes.mjs` may refuse those folders. If that file has to change, ask the lead first.
- Facts only the lead needs go inside the `(details: ...)` tail of an event: the dashboard cuts it for the owner.
- Commands an agent may never have: adding a note as the owner, "again", close.
