# Research brief: a live visual board for each project

## The question
What is the best way to give the owner one live, collage-like board per project, that they can grasp at a glance, navigate by zooming, and point at, inside Atelier's existing dashboard?

It decides what goes on the next checklist, so end with one recommendation, what a rough but complete first version contains, and what to leave out of it.

## What the owner wants (their words, 26 Dec 2026)
- Project knowledge sits in documents that are "hard for me to actually navigate through". Inbox items limit creativity and force context switching and remembering.
- "For each project to be able to get a grasp of what's going on and what's in the works at a glance."
- A "visual mind map or a network similar to a flowchart or UML diagram or just a collage", seen "in live time as it's being worked on", showing where each builder is working. Like Excalidraw.
- "Especially when it comes to design, so I can have a grasp of all the design directions", with a references section where they can "pinpoint very specific details that the AI agents aren't able to pick up on because it's very fine-tuned and visual", such as emotiveness.
- "The Obsidian visualization tool, network of all the documents ... a bit more visual, a bit more like a collage, so I can actually navigate through it and point at things as they change live."
- Clutter "could get quite messy", so it has to be managed, by the lead or the board itself.

Read also: atelier/briefs/idea-project-board.md (the picture agreed so far), atelier/CHARTER.md, atelier/TASTE.md, atelier/DESIGN.md.

## Agreed so far
One board per project, made of areas (for Tuesday visual: face, hair, clothes, light). Zoomed out: a handful of areas with progress, who is working and the latest picture. Zoomed in: the current design in the middle, with other directions, references, live work and past decisions around it. Click a spot on a picture to leave a note that reaches the team and shows when it is dealt with. The board places things; the lead groups, marks the current direction and retires; the owner arranges nothing.

## Open exploration, quality first (owner, 26 Dec, after this brief was first written)
"I'll leave the ideas open to you and not set specific ground rules for you to explore and make the highest quality thing possible first. And then we'll review and iterate from there."

So treat "Agreed so far" as a starting point, not a limit: if a different form serves the owner better, recommend it and say why. Aim the first version at the highest quality, with fewer parts done beautifully rather than everything done roughly. Where this brief says "rough but complete", this replaces it. The charter still holds (no framework, no build step, nothing to install, security); if one of those truly stands in the way of the best result, say so plainly, so the owner can decide.

## Answer these
1. **Precedents.** What do the best tools do, and what goes wrong with them? Cover at least: Obsidian graph view and Obsidian Canvas, Excalidraw, tldraw, FigJam or Miro, a reference-collage tool (PureRef, Milanote, Are.na or Cosmos), pinned comments on images (Figma or Frame.io), and any product that shows AI agents' work live on a canvas. Use public pages, docs and user reports; no paid Mobbin (R-2). Look for evidence on whether people keep using graph views to navigate, and why or why not.
2. **Layout that stays tidy by itself.** Compare the real options (force-directed, tree or radial, fixed areas with packed collages, zoom levels that show less from afar). Which keeps things where the owner last saw them while content changes live? What rules cap and fold away old items?
3. **How to build it here.** Plain HTML, CSS and JavaScript, no dependency, no build step, works offline. DOM with CSS transforms, SVG or canvas? It must paint in under 100 ms and fill in under 300 ms (R-4), stay smooth with a few hundred pictures, and work on an iPhone. The owner is happy with pinching to zoom on the board (26 Dec); the rest of the dashboard still never zooms on the iPhone (TASTE.md, 23 Dec).
4. **What Atelier already records.** Look at this repo and say which parts of the board can be drawn today from existing data (tasks, files, evidence pictures, checklist, rulings, asks, events) and what is missing: areas, which direction is current, references, pins. Give the smallest addition for each. Agent-written text stays escaped and agent-made pages never run on the dashboard's own origin.
5. **Pins that agents can act on.** What form of a note on a picture (whole image, marked spot, close crop, coordinates, words, a reference beside it) does a vision model act on most accurately? Use published evidence, and say plainly where there is none. How does a pin follow a picture when a new version replaces it?
6. **Cost to the teams.** What would leads have to do, how often, and roughly what would it cost in tokens? Aim for close to nothing.

## Rules
- About $15 at most. Sources with links and dates; separate what is proven from what is opinion.
- Do not build anything or change product code. Small throwaway timing checks are fine, a minute or less, with everything kept inside the worktree and cleaned up.
- Do not send any of the owner's project content, names or pictures to an outside service.
- The PC is short of memory: no large browsers or big test sets left running.
- Write atelier/research/project-board.md: a plain-language summary of under 150 words first, then the recommendation, then the detail. Add two or three simple sketches (SVG or ASCII) of the zoomed-out and zoomed-in board.
