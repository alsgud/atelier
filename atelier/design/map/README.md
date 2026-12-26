# Project map: hand-off

One screen that shows a big project's parts as rooms in a plan, how they connect, and who works where right now. It is version A of the board (Rooms, the owner's choice), told in words, without thumbnails. The page with the owner's real data is never committed; what is here runs on made-up projects.

    node build.mjs out.html                          made-up projects (sample.js)
    node collect.mjs names.json map.json             read one real project (only reads)
    node build.mjs out.html map.json [map2.json]     the page with real data; refuses to write in a git checkout

`?state=quiet`, `empty`, `offline` and `new` show the other states.

## The idea
- **A part never moves.** You learn where things are once. Only light and words change, also during a replay.
- **A room says one thing:** its name and one line. Lit lilac: an agent is here. Red frame: stuck. Green tick: finished since you last looked. Dim name: quiet.
- **Lines are quiet until you ask.** Point at a room (or reach it with the arrows): its lines come forward, and every connected room says what passes between them. All of a room's lines share one trunk that branches, so they never cross, however many there are.
- **Going in** looks like the board's rooms: who is on it and for which of your wishes, what waits, what finished, what is inside, connections, pictures if there are any, your decisions, papers. "Talk about this" is in sight at every size.
- **Dotted means not confirmed,** for a line and for a task's place, also when it is waiting. Lilac dots: an agent is working. Grey: waiting. Red: stuck.
- **Two parts can be linked in several ways, but the map says one thing about them, and that one thing decides.** If it is a guess, the link stays a guess, even when an unrelated import joins the same two parts.
- **Parts behind the scenes get no lines,** because nearly everything uses them. Choose a part and they say "Linked in the code, in 32 places. No line drawn"; inside a part they are listed. The page never says "no links" when some were left out.

## Layouts tried
`wireframes.html`, PC and phone each, before any styling.
1. **Plan (chosen).** Areas side by side, lines in the gaps. All parts fit both screens without scrolling.
2. **The line,** a transit map. Lovely on a phone, but it needs one main path, and the voice project is a loop.
3. **Layers,** as in C4 or UML. Boxes in boxes, slanted crossing lines, and "layer" is a builder's word.

## References (public pages only)
| Page | Taken | Left out |
|---|---|---|
| [C4 model](https://c4model.com/diagrams/container) | One level at a time; every link says what passes | Type labels and technology in every box |
| [LikeC4](https://likec4.dev/) | Step into a part from the same picture | A grey box round every group |
| [Datadog service map](https://docs.datadoghq.com/tracing/services/services_map/) | Choosing one part dims what it isn't connected to | Circles that arrange themselves |
| [Kiali](https://kiali.io/docs/features/topology/) | Trouble shows on the part itself; replay of the past | Numbers on lines, a wall of filters |
| [Obsidian graph](https://obsidian.md/help/plugins/graph) | Nothing | A free graph: it moves, and reads as a ball of wool |
| [UML component diagrams](https://www.uml-diagrams.org/component-diagrams.html) | A different line for a different certainty | Its notation |
| [Excalidraw](https://excalidraw.com/) | Pinch and drag that need no teaching | An empty endless canvas |
| [TfL tube map](https://tfl.gov.uk/maps/track/tube) | Fixed places, straight runs, soft corners | One colour per line. (Our capture shows only its cookie box; this row is from general knowledge) |

## Sizes
| Width | What happens |
|---|---|
| 1200 and up, 880 high | Rooms also say what the part is; wide gaps |
| 900 to 1199, or wider but lower than 880 | The Inbox frame on the PC (1000×648). Name, line, count |
| 768 to 899 | Four narrow columns, names wrap |
| under 768 | The plan folds in half: area 1 beside 2, 3 beside 4. No lines; connections are listed inside a part. 358×590 fits 14 parts without scrolling |

**What a room says depends on its own height**, not on the page's: the replay bar alone takes a fifth of it. In order: name, what is happening (one to five lines), "Place not confirmed" or the count, then what the part is. The steps are container queries at the end of `map.css`, each the sum of the lines it shows. If they are ever wrong, a line that doesn't fit goes to a hidden second column, so it is missing whole and never sliced. The dotted frame doesn't depend on height. Checked at 18 sizes from 320×568 to 1920×1080: at rest, in every replay moment, and with every part chosen.

More than about 16 parts needs a decision: group first, as `project-map-data.md` advises (about 12).

## Touch, mouse, keys
| | |
|---|---|
| Tap, click, Enter, pinch out, ctrl + wheel in | Go into a part |
| Back, Escape, pinch in, ctrl + wheel out | Come out |
| Swipe, left and right | Previous and next part |
| Point, or arrows on the map | See a part's connections |
| T | Talk about this |

Touch handling is the board's (`../board/core.js`), kept inside `map.js`. The page around the frame never zooms or scrolls. **Nothing may use a form submit:** the Inbox's sandboxed frame blocks it.

## Motion
Going in: the plan zooms at the room, 420 ms on the board's curve; walking to the next part takes 480 ms. In a replay an agent's window glides from room to room, the time runs 320 ms to the next moment and rests 950 ms on it; 26 hours of about 54 moments take about 70 seconds. Reduced motion: no zoom, no glide.

## Words
| Case | Words |
|---|---|
| Working | **Builder** *short task line* |
| Several agents | **2 agents** *first line*, and one more thing |
| The same agent's other part | **Builder** Also here, from *part* |
| Listed, nothing saved there | **Builder** May work here too, from *part* |
| No saved work found, whether working, waiting or stuck | Place not confirmed. Inside: No saved work found yet, so its place is not confirmed |
| Some of a part's agents have saved, some not | 1 of 2 not confirmed here |
| In the top line, a part that is only a guess | 3 working: *part* and maybe *part* |
| A guess, where the code does link the two parts | Not confirmed: the code links them in 2 places, but doesn't show this |
| A part without links | Nothing in the code links it to another part. / No links found, but 103 of its code files weren't read for links. / It holds no code, so there are no links to show. |
| Finished, being checked | **Being checked** *line* |
| Queued, or waiting for a task | **Next** *line* |
| Held by the lead, or at its limit | **Paused** *line* |
| Nothing | Quiet for 6 hours. Quiet since 17 Dec |
| No map | This project isn't mapped yet. [Ask the lead to map it] |
| Offline | Can't reach your PC. This is how it stood at 7:36 am. |

## Where each thing comes from
| On the map | Worked out from | Who |
|---|---|---|
| Parts, areas, places, names, "what it is", stack | A names file: which folders belong to which part | **An AI drafts it once, the lead or owner corrects it.** Here written by hand after reading the project's docs and code |
| Which files a part has, last change | Git, on the team's branch | Automatic |
| Lines and their strength | Import lines between parts' files | Automatic. Shared files (settings and such) and the code in test folders are not read; each part carries how many of its files were not |
| What passes along a line | A sentence in the names file | **Lead.** Without one: "Linked in the code, in 4 places" |
| Links code can't show (over the network) | The names file, marked not confirmed | **Lead** |
| Working, waiting, stuck, being checked, finished | Atelier's event log | Automatic |
| Where an agent is | The files in its saved commits. Before the first one, the card's `files:` | Automatic |
| The short task line | A line on the card | **Lead.** Without one, the card's title |
| Your wish | The card's `why:` and the charter's line | Automatic |
| Your decisions, papers | Ruling numbers and files in the names file | **Lead** picks, words are the real ones |
| "Since you last looked" | Your last answer in the Inbox | Automatic, and too narrow: see below |

### What is unsure
- **An agent sits where its files are, not where the effect is.** A test that protects one part may show in another.
- **Place lags.** It moves when work is saved, so it can be some minutes behind.
- A commit is matched to the task running at that time whose file list covers at least half of it. Two tasks with overlapping lists at the same moment can be mixed up.
- Waiting work shows only on its main part. If its card names a second part, that room doesn't say so until the work starts.
- Commits with only tests or docs don't move an agent, unless its card is about those.
- A finished task whose saved work could not be matched stands where its card put it, and that is not marked.
- Import counts say "uses", never "sends data".
- Half of the voice project's links have a written sentence, checked by sampling against the code. The rest say only that they are linked.
- Research and docs tasks sit in "Research and plans", whatever they are about.

## What the server must provide
`GET /api/map/<project>`, the shape `collect.mjs` writes:

```
name, now, looked            looked: when the owner last had this project open. Atelier doesn't record it yet
areas    [id, name]
parts    id, name, area, at [column, row, height], is, stack, folders, files, read, unread, changed, pieces, docs [name, file], decided [id, words, t]
         read, unread: code files read and not read for links
tooling  [part id]           parts behind the scenes: their links are sent, but drawn without a line
links    a, b, n, say?, unsure?
unplaced [folder, files]     code in no part: "1 not placed yet", never a guess, and nothing placed moves
wants    { C-id: the owner's words }
works    id, role, title, short, why, states [t, state, reason], may [part, pieces], at [t, [[part, pieces]]], last
pictures { part: [src, caption] }
```

- **Live:** send changed `works` over the existing live channel; the page redraws only rooms that changed. Read code and git again when the branch moves, not on a timer (a full collection takes about 12 seconds, mostly git history, so keep the result).
- **Replay** needs nothing more: every state has its time.
- **New on the card:** `short:`, at most about 40 characters, written by the lead.
- **New per project:** the names file, with the lead as owner and "wrong name or place?" through Talk.
- Send a relative path or a title, never file contents. Task text is untrusted: the page escapes all of it, keep that.

## Speed
On this PC, headless Chrome with the graphics card, real data (3 MB, almost all of it two sample pictures and the fonts). First paint is the middle of nine openings.

| | PC 1440 | Phone 390, processor slowed 4 times |
|---|---|---|
| First paint | 72 to 120 ms | 312 to 520 ms |
| Going into a part, ready | 17 to 35 ms | 189 to 292 ms |
| Frames while walking, 95 of 100 | 4.3 ms | 4.3 ms |
| Frames during replay, 95 of 100 | 4.3 ms | 12.4 ms |

A range is over several full runs on a PC that was busy with other agents. R-4 asks for about 100 ms to first paint: the PC is at that line, a slow phone is not when it opens the page cold. In the dashboard, draw the map from what is already loaded. The first replay in a just started browser pauses for 0.2 to 0.3 s at its start (the page's own work there is 20 ms, the rest looks like graphics warming up); later replays don't. The first page in a just started browser paints after 0.5 to 0.8 s.

## Tested, and not
Real touch, mouse, wheel and keys in a sandboxed frame at 358×590 and 1000×648, and on their own at 390 and 1440: every button on every part of both projects, the time slider, resizing, turning the phone; no room moves in any replay moment; contrast, sizes, names and focus: see `critique.md`. **Not tested:** a real iPhone (Safari's own back swipe, the home bar), a real screen reader, a project with more than 14 parts.

**Stand-ins:** Talk shows that the part comes along, the conversation itself is `../talk`; papers say they would open in Docs; "Ask the lead to map it" sends nothing.

## Files
`map.js` behaviour, `map.css` looks (on `../tokens.css` and `../board/board.css`), `sample.js` made-up projects, `collect.mjs` reads a real one, `build.mjs` makes one page, `wireframes.html`, `critique.md`.

DESIGN.md is not changed (out of scope). Worth adding there: dotted means not confirmed; Next and Paused instead of Waiting.
