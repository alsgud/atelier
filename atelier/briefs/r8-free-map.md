# Round 8 brief: the free-form map

## The owner's words (26 Dec 2026, on the first map, atelier/design/map/)
"This is not turning out to be as intuitive as I expected. This is somewhat the kind of visual I was looking for although I wanted more of a free-form map instead of a boxy flowchart. I wanted something more like you would create a montage on Excalidraw or like an Obsidian vault visualization.

I should be able to search by things as well, and it visualizes everything relevant. Visualization and having some pictures pop up, especially after clicking or hovering, is the important part because the whole purpose of it is to be able to visualize my ideas."

Earlier the same day: "like Obsidian's network of documents, a bit more visual, a bit more like a collage, so I can actually navigate through it and point at things as they change live."

## What went wrong last time
The owner had already named Obsidian and a collage. The lead's brief asked for rooms and few lines, and the first map took "nothing" from Obsidian. This time those two references are the starting point, not a warning. A tidy grid of boxes joined by lines is a miss, however well made.

## Objective
A working sample, on real projects, that the owner opens and wants to wander around in: their whole project as a free-form picture of its ideas, parts, work, decisions and images, which they can search and point at.

## Two takes, in one page with a switch
Clearly different from each other, both finished to the same quality. Not three, and not one with a colour change.
1. **The vault.** Grown from Obsidian's graph: things as nodes of different sizes, joined by what truly relates them, loosely gathered by subject. Point at one and its neighbours light up while the rest fades.
2. **The montage.** Grown from an Excalidraw board or a mood board: pictures, notes, sketched shapes and short words placed freely, overlapping a little, of different sizes, with loose arrows and groups that read as someone's thinking.

These are starting points. If you find something better in the same spirit, draw that instead and say why.

## Both must do
- **Hold more than code parts.** The owner's ideas and wishes (outcomes, checklist lines), decisions (rulings), parts of the system, tasks and who is working on them now, documents, and pictures. The owner wants to see their ideas, not only the architecture.
- **Pictures on pointing and clicking.** Point at (PC) or tap (phone) a thing: its picture pops up beside it, quickly and beautifully, with one line on what it is. Click: it opens large, with what it is connected to, and Talk about this. This is the part the owner called important, so spend the most care here. Where a thing has no picture, show something true and useful (a line, a quote), never a stand-in image.
- **Search.** Type a word ("voice", "cardigan", "memory") and the map itself answers: everything relevant comes forward together, with its links and pictures, and the rest steps back. Not only a list of results. Clearing it returns the map exactly as it was. Search the words that are there; no outside service.
- **Work, live.** Which agent is on what, what is stuck, what just finished: readable in the picture without turning it into a status board. A short replay of real work arriving.

## Rules that still hold
- The owner never arranges it, and **nothing they are looking at jumps**. Work the places out once, from a fixed start, and keep them; new things find room near what they belong to. No layout that keeps wobbling, and the same places on every opening.
- R-27 and TASTE.md: a web of small look-alike drawings reads as messy and says too little. So, seen whole, words and shape carry it, and pictures come up when asked for. In the montage a few large, clearly different pictures may stand from the start; many small similar ones may not.
- Colour: lilac active, red stuck or needs you, green done, nothing else shouts. Differ by shape, size and type instead. Dark first, light checked, our own look (N1, K1).
- Fast (R-4), also with several hundred things on it. No library, no build step: plain JavaScript, canvas or SVG, your choice.
- Phone is first class: pinch and drag are fine here. Say what pointing becomes on touch.
- Keyboard and reduced motion work. Everything on the map can also be reached through search and a plain list.

## Data
- Two real projects, switchable: **voice-assistant** (big, mostly architecture and ideas) and **tuesday-opt-visual** (full of pictures). Pictures: real evidence images from ~/.atelier/runs of tasks in those projects, chosen by hand, at most about 60, made small for the page.
- Reuse atelier/design/map/collect.mjs, its data shape and atelier/research/project-map-data.md for parts, links and work; copy what you change into your own folder. Never invent a part, a link or an idea; every link has a reason that can be shown in words ("this decision is about this part").
- Privacy: the built page with real data stays in this task's evidence folder and is never committed. Commit code with made-up sample data only. Read those projects, never write to them; never open keys, credentials, memories (`.tuesday`, `.mem0`) or the owner's personal data, and leave out any picture that shows such things. If you can't read what you need, stop and say so.

## Process
R-1 and R-3: look first at public pictures of Obsidian graphs and canvases, Excalidraw boards, mood boards and other loose, beautiful maps, and note what makes them inviting. Quick sketches of each take, then high fidelity, two critique rounds. Ask at each: is it free-form, does it invite wandering, would the owner recognise their idea in it, or is it boxes again?

## Done means
- One self-contained page the owner can use from the Inbox, with a switch between the two takes and the two projects; pan, pinch, tap, point, search and keyboard proven inside a sandboxed frame at 390 wide and 1000 by 648.
- Captioned pictures: each take whole, a picture popping up, a search answered on the map, one phone view of each; one recording of wandering, pointing and searching.
- Proof that places are the same on every opening and that nothing moves during the replay; speed measured on the bigger project.
- atelier/design/free-map/README.md as the hand-off: how things are placed, how links are worked out, what the server must provide, what a lead must name, and what you would recommend of the two and why.

## Out of scope
Product code, atelier/design/map/ and atelier/design/pages/ (leave both as they are), DESIGN.md. One headless browser at a time, closed afterwards; never a window on the owner's screen. Nothing goes to an outside service.
