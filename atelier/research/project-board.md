# One live visual board per project (research, 26 Dec 2026)

> **Lead's note, 26 Dec 2026: read this first.** This report was finished before the owner's later message reached it: "I'm happy with the pinching. I'll leave the ideas open to you ... make the highest quality thing possible first. And then we'll review and iterate from there." So:
> - Pinching **is** allowed on the board. Where the report rules it out, that no longer holds.
> - "Rough but complete" is replaced by highest quality first.
> - Fixed frames is one candidate, not the decision. The owner tries three working versions and picks: fixed frames, a pinchable board where things keep their places, and one closer to Obsidian's network and a collage.
>
> The measured findings still stand: things must stay where you last saw them, small copies of pictures, how a note on a picture is sent, and only the owner closes a note.

## In plain words

Build a board of **fixed picture frames** you step into by tapping, not an endless canvas and not an Obsidian-style web of dots.

- **Step back:** up to eight areas on one screen, each with its latest picture, progress and who is working.
- **Step in:** the current design large in the middle; live work, other directions, references and decisions around it, always in the same places.
- **Tap a picture:** mark a spot and say what you mean. The team gets the picture, a close-up and your words, and you see when it changes.

Frames never move when something arrives. Old items fold away. The lead names the areas once and does little else.

Atelier already keeps most of this. New work: areas, small copies of pictures, and notes on pictures. The weak spot: AI still misses subtle things like emotion, so you stay the judge.

## Recommendation

**Build a three-level board with fixed frames: project, area, picture.** You move between levels with a tap and a short zoom animation, and go back the usual way. Put it on the project page as its own tab, built with ordinary page elements (HTML and CSS), not a drawing canvas.

Why this shape:

- The best evidence on zooming screens favours a *few fixed views with things in stable places* over free panning and zooming. In the main research review, a design with only two views (everything tiled in stable positions, or one page at reading size) significantly outperformed the pan, zoom and overview designs it was tested against, especially for finding things again [1].
- Free canvases and graphs leave tidying to people. You ruled that out.
- It fits your phone rules. Nothing needs pinching, and each level is one page with one scroll.

**What to use rather than build:** the project page, the live "what each agent is doing" line, the pictures and captions leads already attach to Inbox items, the signed picture links, the full-screen picture viewer, screen transitions, and the notes you can already send a lead. No outside library is needed. tldraw, the obvious one, needs a paid or watermarked licence [5], and dependencies are ruled out anyway.

**What is truly new:** areas, a rule for choosing which pictures show, small copies of pictures, and notes on a spot that follow the work until you close them.

**One thing to approve.** Notes on pictures add a new way for your words to reach the team. The charter puts "how Atelier itself works" out of bounds for this project, so the checklist should ask you for that part explicitly.

### The first version: rough but complete

| In | Out, for now |
|---|---|
| Board tab: up to 8 areas on one screen, with latest picture, progress, who is working, open notes | Free canvas, pinch, scroll-wheel zoom, dragging things around |
| Area view: current design, live work, other directions, references, decisions; older items folded | Lines and arrows between items |
| Picture view: mark a spot, write or speak a note, put a reference beside it | Freehand drawing on pictures |
| Notes show *sent*, *being worked on*, *changed, have a look*, *closed by you* | Notes that move themselves to a new version |
| You can add a reference picture yourself | Collecting references from the web automatically |
| Films play; a note on a film carries the time you paused at | Marking a spot inside a film |
| Small copies of pictures, made in the background | Board history or replay |
| Lead commands: name areas, mark current, retire | AI sorting or summarising the board |

Try it first on **Tuesday visual** (`tuesday-opt-visual`): it is the most visual active project and has 367 proof pictures already. If it doesn't help there, stop.

**A sensible order:** (1) small copies and the read-only board from existing data, (2) areas and the current direction, (3) notes on pictures. You could try step 1 before anyone builds step 3.

**Confidence.** High on fixed frames, small copies and ordinary page elements. Medium on the exact groups inside an area; Tuesday visual will show. Medium on the note format for interface screens, and **low for fine points on character art**, where I found no published test.

## The best that exists

"Measured" means someone tested it. "Claimed" means the maker says so. "Opinion" means user reports.

| What | Best today | What it shows | Kind, date |
|---|---|---|---|
| Finding things in a big visual space | Fixed-place tiles with two views, in the Cockburn, Karlson and Bederson review [1] | Beat other zooming and overview designs, mainly on return visits | Measured, 2008 |
| Remembering where pictures are | Data Mountain [2] | Pages placed as thumbnails were found again faster than in a bookmarks list. People placed them *themselves*, so automatic placing may help less | Measured, 1998 |
| Smooth canvas at scale | tldraw [4] | Ordinary page elements, hides what is off screen, loads pictures at the size shown | Claimed, read 2026 |
| Agents working on a design canvas | Figma [7], Google Stitch [8], both March 2026 | Agents can now write straight onto a canvas | Claimed, 2026 |
| Pointing instead of describing | tldraw comments [6], Cursor design mode [9] | "Chat is bad at this, here, there." Cursor sends the clicked element's identity plus a screenshot | Claimed, Aug and Jun 2026 |
| AI acting on a marked-up screen | UI-Redline-bench [10] | Best scores near 90 of 100 on small web pages, as judged by another AI | Measured, Dec 2026 |

Nobody I found ships the thing you described: a board that arranges itself, stays put, and shows several agents' work live across a whole project. The nearest products are free canvases that people or agents fill, or lists of agents. I also found **no independent evidence that live agent canvases help people oversee the work**. That part is a sensible bet, not a proven one.

### Sketch 1: zoomed out (PC)

```
 Tuesday visual                      2 working · 1 note waiting for you to look
┌───────────────────────────┬───────────────────────────┬─────────────────────┐
│ FACE                      │ HAIR              ▣ lit   │ CLOTHES             │
│ ┌───────────────────────┐ │ ┌───────────────────────┐ │ ┌─────────────────┐ │
│ │                       │ │ │                       │ │ │                 │ │
│ │    latest picture     │ │ │    latest picture     │ │ │ latest picture  │ │
│ │                    ①  │ │ │                       │ │ │                 │ │
│ └───────────────────────┘ │ └───────────────────────┘ │ └─────────────────┘ │
│ 3 of 5 done               │ 1 of 4 done               │ 4 of 4 done  ✓      │
│ Choosing how eyes smile   │ Designer: resting on hands│ Cardigan finished   │
├───────────────────────────┼───────────────────────────┼─────────────────────┤
│ LIGHT             ▣ lit   │ MOVEMENT                  │ EVERYTHING ELSE     │
│ ┌───────────────────────┐ │ ┌───────────────────────┐ │  small, no big      │
│ │    latest picture     │ │ │    latest picture     │ │  picture            │
│ └───────────────────────┘ │ └───────────────────────┘ │                     │
│ Designer: filming         │ Paused                    │ 6 items             │
└───────────────────────────┴───────────────────────────┴─────────────────────┘
 ▣ the lit window you know from the Office (lilac)     ① one open note of yours
```

### Sketch 2: zoomed in to one area (PC)

```
 ‹ Tuesday visual / HAIR                                         1 of 4 done
┌──────────────────┬──────────────────────────────────────┬──────────────────┐
│ BEING WORKED ON  │              CURRENT                 │ REFERENCES       │
│ ┌──────────────┐ │ ┌──────────────────────────────────┐ │ ┌─────┐ ┌─────┐  │
│ │ newest shot ▣│ │ │                                  │ │ │     │ │     │  │
│ └──────────────┘ │ │                                  │ │ └─────┘ └─────┘  │
│ Designer:        │ │        the chosen design,        │ │ ┌─────┐ ┌─────┐  │
│ editing hair     │ │             large                │ │ │     │ │  +  │  │
│                  │ │                    ①             │ │ └─────┘ └─────┘  │
│                  │ │                                  │ │ DECIDED          │
│                  │ └──────────────────────────────────┘ │ "B, but softer"  │
│                  │  Version 6, today                    │ "No fringe"      │
├──────────────────┴──────────────────────────────────────┴──────────────────┤
│ OTHER DIRECTIONS   ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐         │
│                    │  A  │ │  C  │ │  D  │ │     │ │     │ │     │         │
│                    └─────┘ └─────┘ └─────┘ └─────┘ └─────┘ └─────┘         │
│ › 34 older pictures                                                        │
└────────────────────────────────────────────────────────────────────────────┘
```

### Sketch 3: the same on the phone

```
 PROJECT                AREA (tap Hair)          PICTURE (tap the picture)
┌───────────────┐      ┌───────────────┐        ┌───────────────┐
│ Tuesday visual│      │ ‹ Hair        │        │ ‹ Current     │
│ ┌────┐ ┌────┐ │      │ ┌───────────┐ │        │ ┌───────────┐ │
│ │Face│ │Hair│ │      │ │  CURRENT  │ │  tap   │ │ close-up  │ │
│ │ ①  │ │ ▣  │ │ ───► │ │     ①     │ │ ─────► │ │  of the   │ │
│ └────┘ └────┘ │      │ └───────────┘ │        │ │  spot ◯   │ │
│ ┌────┐ ┌────┐ │      │ Being worked  │        │ └───────────┘ │
│ │Clo.│ │Ligh│ │      │ ┌────┐        │        │ tap to adjust │
│ └────┘ └────┘ │      │ References    │        │ ┌───────────┐ │
│ ┌────┐        │      │ ┌──┐┌──┐┌──┐  │        │ │ your note │ │
│ │Move│        │      │ › 34 older    │        │ └───────────┘ │
└───────────────┘      └───────────────┘        └───────────────┘
   one scroll              one scroll               no scroll
```

## Options compared

### 1. What existing tools do, and what goes wrong

| Tool | Good at | What goes wrong | Take from it |
|---|---|---|---|
| **Obsidian graph** | Feeling the size and shape of your notes; the *local* graph around one note | Users disagree. Some call it "non-functional" because positions shift on each load, or "looking pretty"; others call it the most important part of their vault [11][12] | Show only what is near the thing you opened |
| **Obsidian Canvas** [13] | Mixing pictures, notes and pages on one surface, with groups | Entirely hand-arranged | Groups with names |
| **Excalidraw** | Quick, friendly sketching, live together | Users report heavy lag at a few thousand elements [14]; you draw everything yourself | Its lightness, not its method |
| **tldraw** | The best-documented web canvas [4] | Licence [5]; still hand-arranged | Its picture-loading approach |
| **Miro / FigJam** | Large group sessions | People get lost on big boards; the standard advice is named frames plus an overview [15] | Named frames *are* the board here |
| **Milanote** | A free board for mood and references, with tidy columns [29] | Hand-arranged; one reviewer says the phone app lacks the board view | Columns of references |
| **Are.na, Cosmos** | Calm picture collections. Are.na keeps your own order or newest first [30] | Collections, not a picture of a project; a Cosmos reviewer wants more ways to organise | Pictures first, few words |
| **Agent dashboards** (Conductor, Vibe Kanban) | Work grouped by stage: backlog, in progress, in review, done [31] | They show tasks, not the thing being made. Vibe Kanban's company closed in April 2026 for business reasons | You already have this in the task list |
| **PureRef** | Packs pictures neatly to fit the window on command [16] | Re-packing moves everything (my timing check below) | Dense, picture-first look |
| **Figma comments** | A comment sticks to its frame and moves with it [17] | It attaches to the top-level frame, not the small layer inside; cutting and pasting the frame disconnects it [32] | Keep the note with its picture |

**Do people keep using graph views to navigate?** I found no survey or controlled study, only forum posts from people who chose to write. The pattern in those posts: the whole-vault graph is mostly looked at, while the local graph and search are used to get around. Treat that as opinion. What *is* measured is that stable positions help people find things again [1], and a web that rearranges itself throws that away.

### 2. Which layout stays tidy by itself

I ran a small simulation: 40 pictures of mixed shapes, 200 tries, then one change. It shows how many of the *other* pictures moved.

| Layout | New picture arrives first | One picture replaced by a different shape |
|---|---|---|
| Neat rows, as in photo apps | 100% moved, 295 px on average | 53% moved |
| Packed columns (collage) | 100% moved, 389 px on average | 40% moved |
| Packed columns, new ones only at the end | 0% moved | 40% moved |
| **Fixed frames** | **0% moved** (by design) | **0% moved** (by design) |

| Option | Stays put? | Verdict |
|---|---|---|
| Web of dots that push and pull (force-directed) | Not when items are added: the layout is run again unless each position is pinned [33] | No. Little room for pictures either |
| Tree or radial map | Partly; a new branch pushes its neighbours | No. Good for structure, poor for pictures |
| Areas sized by amount of work (treemap) | Stable versions exist, but shapes get worse over time [18] | No. Areas shouldn't swell because a team was busy |
| **Fixed areas and fixed frames, three levels** | **Yes** | **Yes** |

Fair warning: whether steady positions help people *understand* a changing diagram is disputed. One 2011 experiment found "little influence" [3]. The benefit is in finding things again, which is what you asked for.

**Rules that keep it tidy.** No one has to remember them; the board applies them.

1. At most **8 areas**. A ninth is refused until one is merged or retired. Anything unassigned goes to "Everything else".
2. Areas keep their order. A new one goes at the end. A finished one stays where it is, dimmed; the lead retires it.
3. Each group has a set number of frames: 1 current, 3 being worked on, 6 other directions, 8 references, 5 decisions. That is **18 pictures at most** in an area.
4. A picture keeps its frame. A newer version takes over the *same* frame. When a group is full, a newcomer takes the oldest one's place, and that one folds into "older".
5. Frames have fixed shapes and pictures fit inside them, so an unusual shape never moves its neighbours.
6. Anything holding an open note of yours never folds away.
7. If something changed since you last looked, it gets a small neutral "new" mark. Nothing jumps, slides or re-sorts while you are looking.
8. Frame positions are saved on the PC, so phone and desktop agree.

### 3. How to build it here

| Way to draw it | For | Against |
|---|---|---|
| **Page elements (HTML) with CSS motion** | Taps, keyboard, screen readers, text and picture loading come free; the dashboard already works this way | Slows down with hundreds of pictures at once, which the rules above prevent |
| SVG | Good for lines | No gain without lines |
| Canvas | Fastest frame rate in bulk | Must rebuild taps, text and accessibility; iPhone memory limits |

**Timing check on this PC**, with headless Edge. "Phone-like" means phone screen size with the processor slowed four times. It is *not* a real iPhone, and files were local, so network time is not included.

| Board | First paint | All pictures in |
|---|---|---|
| 40 small copies, phone-like | 111–124 ms | 148–184 ms |
| 300 small copies, PC | 78–96 ms | 543–832 ms |
| 300 small copies, phone-like | 529–698 ms | 584–966 ms |
| 300 small copies on canvas, PC | 6–7 ms (an empty canvas) | 385–505 ms |
| 60 **original** pictures, PC | 141–309 ms | 908–1,115 ms, then freezes while zooming |

What follows from that:

- **Never show hundreds at once.** Even canvas missed your 300 ms with 300 pictures. With 18 in an area and 8 on the project view, the limits look reachable. Draw frames and words first, then let pictures drop in; that should bring first paint under 100 ms, which the 40-picture phone-like test just missed.
- **Small copies are essential.** Tuesday visual's 367 pictures average about 1.5 MB, the largest is 17 MB. Copies 480 px wide averaged 21 KB.
- **Small copies need nothing installed.** Windows' own picture code, called through PowerShell, made 300 in 11 seconds (typically 25 ms each). Atelier already ships PowerShell scripts. Make them in the background when a picture lands, never while a page waits. Name each by its content so the phone keeps it. WebP pictures may need another route (not tested).
- **Load pictures the ordinary way.** An iPhone page that decoded 20 pictures in parallel by script was shut down for memory, while plain image tags worked [19].
- **Zoom only as an animation.** Lay each level out at its real size and use the page transition the dashboard already has. Leaving things scaled can blur text in Safari [20].

**Exploring on the iPhone within your rules:**

- *No page zoom:* a tap goes in, back goes out. The present block on pinching stays.
- *No scroll in a scroll:* each level is a whole page. References wrap onto more rows; they never become a sideways strip.
- *Fine detail without pinching:* the first tap on a picture opens a close-up around that spot, and a second tap places the mark exactly. This also satisfies the accessibility rule that pinching must have a one-finger alternative [21].
- Every level has its own address, so back, reload and links from the Inbox work.

### 4. What Atelier already records

I read the code and the real records. **Most of the board can be drawn today.**

| Part of the board | Already there? | Where | Smallest addition |
|---|---|---|---|
| Who is working, latest step | Yes | Task cards; `usage.live()` reads each agent's last actions | None |
| Pictures of live work | Yes | `runs/<task>/evidence/`, through `inbox.evidenceFor()` | Small copies; show one per task |
| Pictures chosen for you, with captions | Yes, the best source | Inbox items (`asks.json`): 62 of Tuesday visual's 104 have files, all captioned | An optional `area` on an item |
| Progress | Yes | Checklist lines and their state | An optional `area` on a line |
| Decisions | Yes | Your Inbox answers; rulings | Same `area` |
| What changed | Yes | `events.jsonl` | Remember when you last looked |
| **Areas** | **No** | Folder names don't line up with "hair" or "light" | A `board.json` per project: name, order, folder patterns. Tasks then sort themselves by the files they own (all 42 Tuesday visual tasks with pictures list theirs) |
| **Current direction** | **No** | | One pointer per area. Until it is set, show the newest picture sent to you |
| **References** | **No** | Mixed in with other files | A small folder and list per project; the lead or you add to it |
| **Notes on pictures** | **No** | Notes to a lead exist (`asks.note()`), as text only | A `pins` list in the project's records, plus saved pictures |

**Choosing the picture matters more than drawing the board.** A task typically leaves 7 to 12 pictures, and one left 302. Use this order: the picture the lead marked, then the newest one sent to you with a caption, then the task's newest proof picture.

Things the builders must respect:

- **Safety.** Pictures already come from a separate address (the view port) with signed links; keep that. Agents' words are always escaped. Agent-made pages appear as pictures on the board, never live.
- **Your words stay yours.** Only the dashboard, acting for you, may create or close a note. An agent may only say "changed, have a look".
- **Close-ups are cut on the PC, not in the browser.** Because pictures come from another address, the browser won't let the page copy pixels out of them. The helper that makes small copies can do it.
- **The agents' own Windows account** sees only files on a list (`lib/view.mjs`) and sends requests through `lib/ingest.mjs`. `board.json`, the note pictures and the new commands need adding to both.
- **Reading speed.** Use the dashboard's background reader and its saved copy, as the project page does.

### 5. Notes that agents can act on

**Send a package, not one form:**

1. The whole picture, clean.
2. The same picture with a clear ring around the spot.
3. A close-up cut from the *original*, with some surroundings.
4. Where it is, in pixels *of the picture being sent*, and the element's name when it is an interface.
5. Your exact words.
6. Optionally one reference beside it, labelled "like this", with what to take from it.

| Form | Evidence | Strength |
|---|---|---|
| Mark on the picture | On marked-up web pages, enclosing marks went with 80.0 against 64.0 without [10] | Measured, but a link rather than proof of cause |
| Close-up | Cropped input beat full-screen input for all six models listed: Claude Sonnet 5 rose from 83.9 to 86.0, GPT-5.4 from 82.6 to 89.7 [10] | Measured. The gain is small for newer Claude models |
| Close-up, finding small things | Claude Opus 4.7 found a described item 41.0% of the time without cropping, 82.3% with [22] | Measured, on a 300-item sample |
| Coordinates | Anthropic says to use pixels of the resized picture, says Claude does poorly with 0-to-1 style fractions, and suggests crops for small targets [23] | The maker's own guidance |
| Saying in words what the mark is | One model rose from 81.3 to 88.0 [24] | Measured, not on Claude |
| Reference beside it | Labelling each picture is recommended [25] | Guidance. **No test found** of whether it improves art |

**Where there is no evidence:** nobody I found compares all these forms head to head, and nobody tests notes on a character's expression or feel. The nearby results are discouraging:

- Picking the best and worst picture of a set, the best AI was fully right 26.5% of the time; human experts 68.9% [26].
- Spotting real differences between two web screenshots, Claude Opus 4.7 caught 31.2% and the best model 40.7% [27].

So an agent saying "fixed" is not proof. **The board should show before and after of the same spot side by side, and only you close the note.** For emotion, words like "tired, not sad: lift the lower lid" plus a reference will probably beat a mark alone. That is my judgement, not a finding.

**When a new version replaces the picture:**

- The note stays with the version you marked, and a copy of that picture is saved with it. Agents overwrite proof files, so a link alone would break.
- On the new version, show a *faint* mark at the same relative place, labelled "from the last version", with old and new close-ups beside it. If the picture's shape changed, show no mark, only the old close-up.
- Never move a mark silently. Even text highlights on live web pages came loose about 22% of the time [28], and I found no test of this for pictures.
- Following interface elements by name can come later.

### 6. What it costs the teams

These are estimates from Atelier's measured averages: a lead's turn costs about $0.12 and a wake about $0.55 (`atelier/research/usage-waste-2026-12.md`, 8–21 Dec).

| Job | Who | How often | Roughly |
|---|---|---|---|
| Name the areas | Lead | Once per project, rare edits | One or two turns, about $0.25 |
| Mark current, retire | Lead | When a direction is chosen, in a turn it is taking anyway | About 100 tokens written; at most one extra turn, $0.12 |
| Tag an Inbox item with its area | Lead | With each item | A few tokens |
| Sorting, frames, folding, small copies | The board | Always | No AI, so $0 |
| Reading a note | The agent doing the work | Per note | About 4,000 tokens: two full pictures (up to 1,568 each on the standard size) and a close-up (about 800) |
| Waking a lead for notes | Lead | Per *batch* | About $0.55 |

Three rules keep it near zero:

- Never wake a lead to update the board.
- If a running task owns the area, put the note in its next try. That mechanism already exists for messages.
- Otherwise hold notes until you leave the board or press Send, then send them together. Ten notes become one wake, not ten.

On a quiet day the board costs nothing. On a busy design day, expect a dollar or two, some of it replacing Inbox messages you would have written anyway.

### What would change the recommendation

- You want to *arrange* things yourself, as a thinking space: then a free canvas is right, and a much bigger build.
- Projects routinely need far more than 8 areas: then add a level, not more tiles.
- You mostly care about how things *depend* on each other: then lines matter, and a small local map inside an area is the next step.

## What failed

- **Whole-project graphs as a way around.** Many users say they admire them and then use search [11][12]. (Opinion.)
- **Free zooming without landmarks.** People get lost in empty space ("desert fog"). One remedy in the research is to make empty places unreachable [1], which fixed frames do.
- **Adding an overview map on top.** When zooming already shows the right amount of detail, a separate mini-map slowed people down, even though they liked it [1]. So no mini-map.
- **Boards that grow without rules.** Miro users ask how anyone new can follow a big board [15].
- **Automatic tidying that re-sorts everything.** See the simulation above.
- **Original pictures on the board.** 60 of them froze the zoom on this PC.
- **Trusting an agent's own before-and-after check.** Subtle changes are missed more often than caught [27].
- **Building on a canvas library.** Licence cost and a dependency, for features you don't want.

## What's still unknown

| Unknown | Cheapest way to settle it |
|---|---|
| Does it really help you grasp a project faster? | Build the read-only step for Tuesday visual. After three days, ask: did you open it without being told to? |
| Speed on your actual iPhone, over mobile data | Open that step on the phone and time it. 18 small copies are about 380 KB, so a slow signal may miss 300 ms on a first visit; later visits use saved copies |
| Which note form works best on faces | Take five old notes of yours on Tuesday's face. Give an agent words only, then the full package, and pick the better result without knowing which is which |
| Are 8 areas and 18 pictures the right limits? | Watch how often you open "older" on Tuesday visual |
| Can Windows' picture code read every format agents save? | Try one WebP file. Today's pictures in the three projects I counted are PNG, JPG or GIF |
| How do note pictures reach agents under their own Windows account? | A design question for the lead: the shared view carries records today, not attachments |

**What I couldn't check.** Several pages refused to load, including Miro's performance help, the original paper on stable versus reflowing layouts, and Google Photos' engineering article, so I haven't relied on them. Page dates are missing on much product documentation. Helpers read most web pages for me; I had the figures from [10], [23], [26] and [27] checked a second time. For [24], a second reading confirmed the 88.0 but got 81.3 only from a page summary, and the two readings disagreed on which *shape* of mark works best, so I make no claim about shape.

**How the numbers here were made.** Project figures were counted from Atelier's own records on 26 Dec 2026. Timings came from short throwaway scripts, three rounds each (two for the originals), while other agents may have been using the PC. Nothing from your projects left this PC.

## Sources

1. https://www.microsoft.com/en-us/research/wp-content/uploads/2008/01/cockburn-ComputingSurveys09.pdf (2008): the main review of zooming and overview screens; stable tiles, desert fog, overview costs. Measured.
2. https://www.microsoft.com/en-us/research/publication/data-mountain-using-spatial-memory-for-document-management/ (1998): thumbnails placed in space beat a bookmarks list. Measured.
3. https://cronfa.swansea.ac.uk/Record/cronfa13909 (2011): counter-evidence; keeping positions had "little influence" on understanding a changing graph. Measured.
4. https://tldraw.dev/sdk-features/performance (undated, read 26 Dec 2026): page elements, hiding off-screen items, picture sizes by zoom. Maker's claim.
5. https://tldraw.dev/pricing (undated, read 26 Dec 2026): production use needs a licence. Maker's terms.
6. https://tldraw.dev/blog/agents-cant-point (11 Aug 2026): why chat is bad at pointing; comments on the canvas for agents. Maker's view.
7. https://www.figma.com/blog/the-figma-canvas-is-now-open-to-agents/ (24 Mar 2026): agents write to the Figma canvas. Maker's claim.
8. https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-ai-ui-design/ (18 Mar 2026): Stitch's AI canvas and agent manager. Maker's claim.
9. https://cursor.com/blog/design-mode (Jun 2026): what a click sends to the agent. Maker's claim.
10. https://arxiv.org/html/2612.03171 (2 Dec 2026): UI-Redline-bench, AI revising web pages from marked screenshots. Measured, small synthetic pages, scored by AI.
11. https://forum.obsidian.md/t/whats-the-point-of-the-graph-view-how-are-you-using-it/71316 (Nov 2023 to Sep 2025): users for and against the graph view. Opinion.
12. https://news.ycombinator.com/item?id=29362495 (Nov 2021): "looking pretty". Opinion.
13. https://obsidian.md/help/plugins/canvas (undated, read 26 Dec 2026): what Canvas holds. Maker's documentation.
14. https://github.com/excalidraw/excalidraw/issues/7237 (Nov 2023, still active Mar 2026): lag with thousands of elements. User reports.
15. https://community.miro.com/ask-the-community-45/how-do-you-organize-a-large-miro-board-so-new-teammates-can-follow-it-29614 (Nov 2026): getting lost on big boards. Opinion.
16. https://www.pureref.com/handbook/images/organize/ (undated, read 26 Dec 2026): packing pictures on command. Maker's documentation.
17. https://help.figma.com/hc/en-us/articles/360041068574-Add-comments-to-files (undated, read 26 Dec 2026): comments attach to the top-level frame. Maker's documentation.
18. https://webspace.science.uu.nl/~telea001/uploads/PAPERS/EuroVis20/paper2.pdf (2020): 14 treemap methods on over 2,000 data sets; stability against shape. Measured.
19. https://bugs.webkit.org/show_bug.cgi?id=302801 (Nov 2025 to Mar 2026): parallel picture decoding got an iPhone page shut down. Report, with a WebKit engineer's reply.
20. https://bugs.webkit.org/show_bug.cgi?id=278043 (Aug 2024, still open): blurry scaled text in Safari. Report.
21. https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html (read 26 Dec 2026): pinching needs a one-finger alternative. Standard.
22. https://arxiv.org/html/2608.03270v1 (Aug 2026): GUI-Lens; cropping doubled Claude Opus 4.7's success at finding items. Measured on 300 examples.
23. https://platform.claude.com/docs/en/build-with-claude/vision-coordinates (undated, read 26 Dec 2026): pixel coordinates, resizing, crops. Maker's guidance.
24. https://arxiv.org/html/2511.11438 (14 Nov 2025): VP-Bench; describing the mark in words helps. Measured, Claude not included.
25. https://platform.claude.com/docs/en/build-with-claude/vision (undated, read 26 Dec 2026): picture sizes, token cost, labelling pictures. Maker's guidance.
26. https://arxiv.org/abs/2605.12684 (12 May 2026): Visual Aesthetic Benchmark; AI 26.5%, experts 68.9%. Measured.
27. https://arxiv.org/html/2605.29615 (28 May 2026): DiffSpot; AI misses most small changes between screenshots. Measured.
28. https://arxiv.org/abs/1512.06195 (Dec 2015): about 22% of web text highlights had come loose. Measured, on text.
29. https://help.milanote.com/en/articles/10478526-columns (26 Mar 2025): columns on a free board. Maker's documentation; the phone complaint is from its Product Hunt reviews.
30. https://www.are.na/developers/explore/channel/contents (undated, read 26 Dec 2026): order by hand or by date. Maker's documentation.
31. https://www.conductor.build/changelog/0.35.0-workspace-status (11 Feb 2026): agents' workspaces grouped by stage. Maker's claim. Vibe Kanban's closing: https://vibekanban.com/blog/shutdown (10 Apr 2026).
32. https://help.figma.com/hc/en-us/articles/360041547853-Move-or-edit-comments (undated, read 26 Dec 2026): what disconnects a comment. Maker's documentation.
33. https://d3js.org/d3-force/simulation (undated, read 26 Dec 2026): how the common force layout restarts and how to pin items. Maker's documentation.
