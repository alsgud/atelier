# Round 8 brief: the project map (C-50) and tidier project pages (C-51)

## The owner's words (26 Dec 2026, answer to the talk design)
"A good idea overall but I also want that mind map of the broad view of the project and which parts of it each of the agents are actually working on. For example some of my projects, like voice assistant, are really big so they've got a pretty big architecture and stack. I want to see all of them as items and/or elements, kind of like UML diagrams, and see what's being worked on in which part of it.

I want a visualization of the projects I'm working on, not just for design demos. For design demos this is good and I like the chat interface. Make sure we don't lose some of the interface that we do have right now, such as tasks, outcomes, docs, settings, and overview.

Also I want you to look at cleaning up all of those pages as well so it only has what I need and everything that I do need."

## What was agreed before
One board per project, not two things (atelier/briefs/idea-project-board.md). It places things itself; the owner never arranges it. Things hold still while work arrives. Quality first, then review and iterate.

---

## Task 1: the map (designer, C-50)

**Objective:** a working sample, filled with the real voice project (`voice-assistant`), where the owner sees the whole system as parts and connections, and which agent is working in which part right now.

**How it fits:** this is the broad view of the board, for every project. Zoomed out: the parts of the system. Going into a part shows its work and, where there are any, its pictures and directions, as in the board versions (atelier/design/board/). The owner has chosen (26 Dec, R-27): sections as in version A, told in words only when seen whole (C's clean text, no thumbnails), and A's pictures once you go in. Build on A's rooms, camera and touch handling, and keep the connections few and calm: C's web read as messy.

**It shows**
1. Every main part of the system as an element, grouped by layer or area, with plain names the owner would use ("Hearing you", with the technical name one click away), and what it is built with (its stack).
2. How the parts connect: what passes from one to the next, as in a UML component or a C4 diagram. Few lines, readable, never a web of crossings.
3. **Who is working where, live:** agents on the part they are changing, with what they are doing in one plain sentence. Also work that is waiting, blocked, in review or just finished there. One agent across several parts, and a part with several agents, must both read clearly.
4. At a glance: where the activity is, what is stuck, what has been quiet, what changed since the owner last looked.
5. Going into a part: its smaller parts, its tasks, recent changes, the documents and decisions about it, and "Talk about this" (atelier/design/talk/README.md).
6. A replay of a real day, so the owner sees agents arrive, move and finish without the map shifting.
7. A small project too (`atelier-ui`), so it isn't only right for a big one.
8. PC and phone. On the phone it must still answer "what is being worked on, and where" in five seconds; a different shape there is fine.

**True data:** read the voice project's own folders and architecture documents for the parts and connections, and Atelier's task cards for the work: each card lists the files it may change (`files:`), which places it on a part. Write down in the README how each thing on the map was worked out, what could be automatic, and what a lead would have to name or group. Never invent a part or a link: mark what you are unsure of.

**Privacy:** the built page with the real voice data stays in this task's evidence folder and is never committed. Commit the code with made-up sample data only. Read that project, never write to it; never open its keys, credentials, memories (`.tuesday`, `.mem0`) or the owner's own data. If you can't read what you need, stop and say so.

**Process:** R-1 and R-3 in full: references from public pages (C4, UML component diagrams, service maps, transit maps, Obsidian's graph, Excalidraw), wireframes of at least three different layouts, the best one or two taken to high fidelity, two critique rounds, and an honest five-second check. TASTE.md applies: no sea of boxes, colour means something, nothing shifts by itself, fast.

**Done means:** a self-contained page the owner can use from the Inbox (pan, pinch, tap, keyboard; proven inside an embedded frame at phone width), captioned screenshots at 390 and 1440 dark plus a light check, one recording, speed measured, and atelier/design/map/README.md as the hand-off, including what the server must provide.

**Out of scope:** product code, choosing between board versions A, B and C, DESIGN.md.

---

## Task 2: tidier project pages (designer, C-51), after the map

**Objective:** every project page holds only what the owner needs, and everything the owner needs. Nothing they use is lost: Overview, Tasks, Outcomes, Docs, Settings (and Activity, Audits, Messages, Checklist, Rulings) all still have a home.

**Do**
1. **List what is there today**, from the real pages and code (dashboard/, atelier/design/inventory.md is older): every item and action on each project page, what decision or question of the owner's it serves, and where it is repeated.
2. **Give each one a verdict with a reason:** keep, move, fold away (one click), merge, or drop. "Drop" is a proposal to the owner, never done silently. Use evidence: what the owner has asked for, corrected or complained about (`atelier asks atelier-ui --all`, RULINGS.md, TASTE.md).
3. **Say where the new pieces live:** the map and board, and the conversation. Fewer tabs is good only if everything is still easy to find.
4. **Draw the tidied pages** as one working sample with realistic made-up data: Overview, Tasks, Outcomes, Docs, Settings and whatever else remains, PC and phone, dark first and light checked, with empty, busy and "something is wrong" states. Before and after beside each other for each page.
5. Two critique rounds (R-1), judged by: what is the first thing I see, can I find everything I had, is anything there that I never need.

**Done means:** the sample page and before/after pictures in evidence, a one-page plain list of what moves, folds or would be dropped, and atelier/design/pages/README.md as the hand-off with every item of today's pages accounted for.

**Out of scope:** product code; the Inbox, the Office and the global pages; DESIGN.md.

---

## Rules for both
One headless browser at a time, closed afterwards; never a window on the owner's screen. Nothing of the owner's goes to an outside service. Original design in our own look (N1, K1, dark first).
