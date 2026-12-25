# Round 8 brief: three working versions of the project board (designer)

## Objective
Three clearly different, highly polished, working versions of one live board for the project Tuesday visual (`tuesday-opt-visual`), made with its real pictures, that the owner can move around in on PC and phone, so they can pick the feel. Nothing goes into the product yet.

## The owner's words (26 Dec 2026)
- "Get a grasp of what's going on and what's in the works at a glance."
- "A visual mind map or a network similar to a flowchart or UML diagram or just a collage", seen "in live time as it's being worked on", showing where each builder is working.
- Like Obsidian's network of documents, but "a bit more visual, a bit more like a collage, so I can actually navigate through it and point at things as they change live".
- "Pinpoint very specific details that the AI agents aren't able to pick up on because it's very fine-tuned and visual", such as emotiveness.
- Clutter "could get quite messy", so it is managed by the lead or the board, never by the owner.
- "I'm happy with the pinching. I'll leave the ideas open to you and not set specific ground rules for you to explore and make the highest quality thing possible first. And then we'll review and iterate from there."

## Read first
atelier/research/project-board.md (its lead's note first), atelier/TASTE.md, atelier/DESIGN.md, atelier/CHARTER.md, atelier/RULINGS.md (R-1, R-2, R-3, R-5 to R-7, R-15 to R-17).

## The three versions
They must differ in how you move and how things relate, not only in looks.
- **A. Rooms:** the report's fixed frames. Step from project to area to picture; everything has a set place.
- **B. One surface:** the whole project on one collage you pan and zoom (pinch on the phone, wheel or trackpad on the PC). More detail appears as you get closer. Things keep their places as new work arrives.
- **C. Constellation:** closest to Obsidian. Pictures are the nodes, linked to the decisions, references and work they came from, so choosing one shows what it belongs to. The positions hold still; it never reshuffles itself.
If you find something better than one of these, replace it and say why. Keep them three.

## Every version shows
1. The areas of Tuesday visual (such as face, hair, clothes, light, movement), taken from its real work.
2. In each area: the current design, work happening now and by whom, other directions, references, and what the owner decided, in their words.
3. **Change over time:** a short replay of a real stretch of that project's history, so the owner sees agents start, new pictures arrive and work finish, without anything they were looking at jumping away.
4. **Pointing:** mark a spot on a picture, write a note, then see it come back as before and after of the same spot, with only the owner able to close it.
5. How it stays tidy: how older things fold away and come back.

## Process (R-1, R-3: never skipped)
References first, from public pages only (R-2), including Obsidian's graph, Excalidraw and the best picture-collage tools. Then wireframes of all three, then high fidelity in our own look (N1, K1, dark first, light checked), then two critique rounds with the design-critique and accessibility-review skills. Original design, resembling no existing product. Log each decision and its reason.

## Rules for the demos
- One self-contained HTML page per version, opened from the owner's Inbox: no network requests, no libraries, plain HTML, CSS and JavaScript.
- Use small copies of the pictures (about 480 px wide, larger only for the picture being looked at). 60 originals froze the zoom on this PC.
- **The owner's pictures must never be committed.** Task branches are pushed to GitHub. Keep the pictures, and every page with pictures built in, only in this task's evidence folder, outside the repository. Commit only the code without pictures and the design notes. Check `git status` and the commit's file list before each commit.
- Source, read only: `C:\Users\oiyew\.atelier\runs\<task>\evidence\` for tasks whose project is `tuesday-opt-visual`. If you can't read them, stop and say so at once; don't use placeholder pictures.
- Send nothing of the owner's to an outside service.
- The PC is short of memory: one headless browser at a time, closed afterwards. Never open a window on the owner's screen.

## Done means
- Pinch, pan and tap work at phone width **inside an embedded frame like the Inbox preview**, not only as a page of its own; on PC, mouse, trackpad and keyboard work. The dashboard blocks zooming on the iPhone, so prove the board handles the gesture itself. State plainly what could not be tested without a real iPhone.
- At 390 and 1440, dark: each version passes an honest "can I say in five seconds what is going on here?" check, written down with the result.
- First paint and smoothness measured for each and written down.
- Evidence: the three pages, one screenshot of each zoomed out and zoomed in (PC and phone), and one short recording of each being used, all captioned.
- atelier/design/board/README.md: what each version is best and worst at, your recommendation, and what the chosen one would need from the product.

## Out of scope
Changing dashboard or lib code, the design of any other screen, choosing the winner.
