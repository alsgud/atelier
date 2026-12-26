# The montage map: hand-off

One picture of a project: calm seen whole, and what happened, in order, for the thing you pick. The page with real data is never committed.

> **Lead's note, 26 Dec 2026 (R-30): this is the second view, not the map itself.** The owner tried it and felt a lot was missing. The map is the fuller montage in `../free-map/` (its montage take, not the vault). This version is the "Simple" choice beside it. The story in time order (`story.js`), opened by picking something, serves both views; so do the keywords' data and the checks.

    node build.mjs out.html                          made-up projects (sample.js)
    node collect.mjs names.json map.json             read one real project (only reads)
    node build.mjs out.html map.json [map2.json]     the page with real data; refuses to write in a git checkout
    node checks/still.mjs out.html <folder>          does anything jump? how much is drawn?
    node checks/read.mjs out.html <folder>           can everything lit be read, and every line be followed?
    node checks/use.mjs out.html <folder> [words]    does it work in a sandboxed frame, by finger, mouse and keys?

`<folder>` is one that has playwright-core. `?project=1` and `?theme=light` choose what you see first. Sketches: `sketches.html`. What changed and why: `critique.md`.

## The levels
The one rule behind all of them: **a thing is drawn only when it can be read.** No scribbles, no scraps. What isn't drawn is counted under its subject ("34 more").

| Level | What is there | What isn't |
|---|---|---|
| Whole | Every subject's name; one line on who is at work, what finished in the last day and how much is held back; one or two pictures and one or two keywords each. A lilac rim: someone is at work here. A red rim: something is stuck. | Lines, tasks, papers |
| A subject picked | Up to 14 more things (3 on a phone), one of each kind before many of one, in room that was kept for them. Its story opens. The rest steps back. | The other things come out one at a time, when the story or a search asks for them |
| A thing opened | Everything about it: every word, its pictures, what it is tied to and why, Talk about this | |

- A smaller frame shows fewer things, never smaller ones: letters are never under 10 px.
- **Nothing covers another thing's words.** Letters stop shrinking before the map does, so in a small frame the kept room can be too little. `room.js` then lets a thing come out just beside its place, or not at all; it is counted under the name. In the Inbox frame 221 of 240 come out in the two real projects.
- Pointing at a thing shows its full words, its picture and its own strongest links. On a phone, a first tap picks the subject and the next goes to the thing's step.
- Leaving a subject, a story or a search brings back exactly the view you had.

## Shape says what it is
| Shape | Kind | Hand |
|---|---|---|
| Sticky note with a folded corner; bright while open, dark once settled | Idea | Written |
| Sign with two points | Decision | Written |
| Speech bubble | Your own words | Written |
| Luggage tag; with a lit window while someone works on it | Work | Printed |
| Sheet with a folded corner | Paper | Printed |
| Taped photo | Picture | |

The same shapes stand in the story, the list and the opened thing, beside a word for the kind. So nobody needs a legend.

## The story
`story.js`. One panel, four ways in: a subject, one thing ("Its own story"), a search ("In order"), the whole project ("What happened").
- **Each step** has its day, its kind in plain words ("You said", "Decided", "Designer: finished"), one plain sentence, and its picture if it is one. "Now" comes last.
- **The main steps show; the rest is folded**, and the fold says what it holds ("4 more: 1 decision, 3 ideas"). How it began and where it stands are never folded.
- **Tied to the map both ways.** Point at a step and its thing lights up where it stands. Pick a thing and the story goes to its step. On a phone, the step passing the top of the list is the one lit.
- **The story of one thing is drawn on the map:** its steps lit, with a line from each to the next in time (2 to 9 steps, on a phone 2 to 6; longer ones only in the panel, because they turn into a web). It follows written links: what led to it, what came of it. A step that was held back gets free room near its place, what stands doesn't move, and a line bows round the other steps, so every step and every line can be seen.
- **A decision changed later says so** ("Later replaced by: …").

**Only known times.** A wish has the day it was asked and the day it was settled. A decision has the moment it was written into the rulings, a paper the day it was first written, work its own log. A decision with a day but no hour says that its place within the day isn't known. A thing without a day is left out, and the panel says how many.

**Two stand-ins the build should settle.** `collect.mjs` gives a picture without a time of its own the time its task card last changed, and an accepted wish without a settled day the day it was asked. The panel doesn't say so. In the build, store when a picture is made and when a wish is settled; where that is missing, leave the thing out of the story. No wish in the 26 Dec sample is dated this way.

**Your words inside a decision** stand on their own: what you said, then what was decided because of it. The quote has no time of its own; it stands just before its decision, because the decision quotes it. This is the only order that is reasoned rather than read.

## How things are placed
`place.mjs`, once, when the map is made. Never in the page. A PC and a phone each get their own arrangement.
1. Each subject is a mat: its name, what stands round it, and in the gaps the room for what comes later. Older things look for a place on the left, newer ones on the right, where there is room.
2. The mats are laid down askew, 150 tries, keeping the largest that has no rows or columns and keeps related subjects near.
3. Everything random comes from the thing's own id: the same project gives the same map.
4. Places are kept in `<map>.places.json`. Old things never move; new ones find room on their subject's mat. Over months a mat gets full: tidying up should be something the owner asks for, never automatic.

## What the server must provide
One answer per project, in the shape of `sample.js`. No answer needs more than reading files.
- `nodes`: `id, kind, name, key, words, line, sub, t`. Ideas: `open, status, asked`. Decisions: `plain`, and `dayOnly` when only the day is known. Work: `role, state, life` (times and states). Pictures: `big` (0 to 3).
- `links`: `a, b, why, n` (strength), `unsure`. Every link has a reason in words.
- `top`: the keywords that stand first. `heard`: for a decision that quotes the owner, the keyword cut from that quote.
- Pictures in two sizes, the large one fetched only when shown large. This page packs them inside itself, which is why it weighs 4 MB; the dashboard should serve them.
- The kept places, stored beside the board, written only when something new is placed.
- While the map is open: changed states and new things. They fade in; the camera never moves by itself.

## What a lead must name
All in the names file, checked when the map is built. Files can't say these.

| What | How much | If missing |
|---|---|---|
| Subjects: a plain name, one line on each | 9 to 14 | No map |
| Which subject a thing is about | Every idea, decision and paper | Left off, and counted in the list |
| Keyword, two to four words | Every thing | Its name is cut to four words, with a warning |
| One plain sentence | Every decision | The ruling's own wording |
| Keyword from the owner's own words | Every quote | The build stops if the words aren't in the quote |
| Pictures: which, and which stand | About 20 to 40, one or two standing per subject | Fewer pictures |

**How long:** the 530 keywords and the plain sentences for both projects took an agent a few minutes, from a list of what lacked one. After that it is one keyword per new card or ruling, best asked for when the lead writes it.

## For the build
- **Port the checks first.** `still.mjs` and `read.mjs` read where things are really drawn; stored places prove nothing about the screen.
- The page keeps nothing and sends nothing. Task and owner text goes in only as text, never as HTML. "Talk about this" is a stand-in.
- Keys: arrows walk, Enter picks, `/` searches, Escape goes back one level, `0` shows the whole map. The list reaches everything in words.
- Reduced motion: the camera and the lights switch at once.
- **Handwriting comes from the device** (Segoe Print, Bradley Hand, Noteworthy), so it differs between the PC and the iPhone. One bundled font would settle that; it needs a licence check.

## Open questions
- Should a stuck subject's rim open the stuck thing at once, rather than the subject's story? Today it opens the story, with the stuck line on top.
- A subject with over about 60 things folds most of its story. Splitting it is the lead's job; the map could suggest it.
