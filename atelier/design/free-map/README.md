# The free-form map: hand-off

A project as something to wander in: its ideas, decisions, your words, parts, work, papers and pictures, placed freely, searchable, with pictures that pop up where you point. Two takes in one page. Everything here runs on made-up projects; the page with real data is never committed.

    node build.mjs out.html                          made-up projects (sample.js)
    node collect.mjs names.json map.json             read one real project (only reads)
    node build.mjs out.html map.json [map2.json]     the page with real data; refuses to write in a git checkout

`?take=montage`, `?project=1` and `?theme=light` choose what you see first. Sketches: `wireframes.html`. What changed and why: `critique.md`.

## Which one: the montage
**Build the montage.** The owner wants to visualise their ideas, and it is the only take where the ideas themselves are what you see: their words in handwriting, their pictures, large where it matters. The vault shows signs for ideas until you come close.
- The vault is better at one thing: how everything hangs together in a large project with few pictures. If only one is built, that is the loss. The montage lights the same links when you point.
- The montage depends on chosen pictures and short names (see "What a lead must name"). With neither, it is a table of small tags.

## What both do
| | PC | Phone |
|---|---|---|
| Its picture pops up, with one line; its links light up | Point | Tap |
| It opens large: links with their reasons, Talk about this | Click | Tap again, or tap the picture |
| Move, zoom | Drag, wheel | Drag, pinch |
| Search | Type, or `/` | Type |

- **Search is answered on the map.** What matches comes forward, the view goes where most of it is, and pictures (or your own words) pop up beside it. Clearing restores the exact view. It looks for the start of words in names, words and lines; nothing leaves the page.
- **Work:** a small lit window marks each agent, readable at any distance. "1 stuck", "2 working" and "finished today" light their things. Replay plays the last 26 hours; the camera never moves by itself.
- **An agent's mark** stands on or beside its thing, where it hides least. In the vault a thin line ties it to its dot when it stands beside it.
- **Names and marks hold still.** Each picks its place once per step of zoom, from places that never change, and keeps it while you drag, point or watch a replay. Names never make way for marks; marks keep off names. Build it this way too: choosing afresh in every frame made names hop from one side of their dot to the other.
- **A phone opens** on the part that holds what is stuck, with as much of the map around it as fits. The map watches its own frame: the browser doesn't announce a frame's first size.
- **Talk about this** is a stand-in: it sends nothing.

**The vault:** shape says what a thing is (dot: subject, arch: idea, diamond: decision, bubble: your words, frame: picture, circle: work, page: paper). Names near the pointer appear as you move; on a phone, near the middle of the screen.
**The montage:** your side is handwritten, the team's side is printed. Bright paper is an idea still open. The newest things you said are written largest.

## How things are placed
`place.mjs`, once, when the map is made. Never in the page.
1. Subjects stand near those they share most links with, in a loose spread without rows.
2. **Vault:** links pull, things push apart, 520 rounds, then it stops for good.
3. **Montage:** the largest things are laid first, each as near as it fits to what it is most linked to. Words are never covered; pictures and paper may overlap a little. Then whole piles slide together.
4. Everything random comes from the thing's own id, so the same project gives the same map.

**Places are kept** in `<map>.places.json`. With those, old things never move; new ones look for room near what they belong to. Tested: 12 added and 1 removed, 0 moved. Over months the edges will get longer; tidying up should be something the owner asks for, never automatic.

## How links are worked out
Every link has a reason in words, which the opened thing shows. `collect.mjs` uses only what is written down:

| Link | From |
|---|---|
| Subject to subject | Import lines in the code, or a hand-written reason in the names file |
| Idea, decision, paper to subject | The names file |
| Work to idea or decision | The card's "why" line and the numbers it cites |
| Work to subject | Files it saved, otherwise the files its card allows |
| Decision to decision | "Replaces R-12" |
| Picture to its subject, idea, decision or words | The names file |

A guess is a dashed line and says "Not confirmed". Things that can't be placed are left off, and the list says how many.

## What the server must provide
One answer per project, in the shape `sample.js` shows:
- `nodes`: `id, kind, name, words, line, sub, t`; ideas also `open`, work `role, state, life` (time and state, for replay), pictures `big` (0 to 3).
- `links`: `a, b, why, n` (strength), `unsure`.
- `places`: kept by the server, worked out when something new appears, never in a request someone waits for (0.6 s for 196 things, about 3.6 s for 410).
- Pictures by address, small (about 420 px) and large; the page asks for a large one only when it is shown large. The sample carries them inside, which is why it is 4 MB.
- Live changes: a thing's state, or one new thing with its place. Both can be drawn without a reload.

All names and words are treated as untrusted text (`textContent` only).

## What a lead must name
In the names file, in plain words. The two real ones took an hour or two of reading; kept up as work goes on, it is one line per new thing.
1. **5 to 15 subjects**, as the owner would say them.
2. **For each idea, decision and paper: a short name (up to about 6 words) and its subject.** This matters most. `SUGGEST=1` proposes subjects from the text.
3. **For each paper: one plain line on what it says.** Reports open with their task, date and file names, so their first sentence rarely helps. Without a line, `collect.mjs` takes the first sentence that is plain, or the page says "A paper about ...". It warns about a line with an id or file name in it.
4. **Pictures:** which ones, a caption, what each one shows, and the few large ones. Up to about 60. Leave out anything personal.
5. **Your words** worth keeping as quotes.

## Speed (410 things, this PC, two full runs)
| | Vault | Montage |
|---|---|---|
| Map drawn after opening | 0.1 to 0.23 s | 0.12 to 0.13 s |
| Picture after pointing | about 0.1 s | about 0.1 s |
| Dragging, half the frames within | 4 ms | 8 to 12 ms |
| Zooming, half the frames within | 13 to 17 ms | 16 to 17 ms |

As a phone, with the processor slowed four times: drawn after 0.4 to 0.8 s, dragging 21 to 46 ms and zooming 38 to 67 ms a frame. That is above the 0.1 s aim of R-4. Most of it is reading the data and measuring words; places and line breaks sent by the server would save part of it.

## References (public pages)
| Page | Taken | Left out |
|---|---|---|
| Obsidian graph | Lit neighbours, size by links, watching it grow | Endless settling, look-alike dots |
| Obsidian Canvas, Heptabase | Notes, pictures and papers side by side with loose arrows | Cards all in one style |
| Excalidraw, tldraw | Lines gone over twice, hatching, handwriting | Tools: the owner never arranges it |
| Milanote, Are.na, Kinopio | Pictures of very different sizes, slightly askew | Columns, bright card colours |
| Kumu | Focus on one thing and what it touches | Coloured rings |

## Checks
Both run headless on any built page, also the made-up one. The second word is a folder that has `playwright-core`.

    node checks/still.mjs page.html <folder>                   does a name or mark jump while you point or replay? Measured on the screen
    node checks/use.mjs page.html <folder> [word] [word]       fingers, mouse, keys and search, in a sandboxed frame

## Not sure, not tested
- Opened large, a decision shows its full text as written, often with ids and file names in it. A plain sentence per decision would suit the owner better; that is more naming work for a lead.
- A real iPhone. Handwriting there will be Bradley Hand or Noteworthy; only Segoe Print was seen.
- A real screen reader.
- More than about 500 things. The drawing would hold; working out a first map grows with the square of the number.
