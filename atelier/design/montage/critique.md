# Why it looks like this

## Choosing how to handle the levels and the story
Three ways were sketched (`sketches.html`, made-up project).

| Way | For | Against | |
|---|---|---|---|
| **A. A story beside the map.** Things come out in kept room; a panel tells what happened | Read and point at the same time; any length of story; works for a subject, a thing, a search or everything | Takes a third of the screen | **Chosen** |
| B. A thread through the things, numbered in place | Time is on the map itself | With 40 steps it is a web of lines again, the very thing the owner rejected | Used only for the story of one thing, 2 to 9 steps |
| C. The subject unrolls from left to right by date | Order is obvious | Things have to move, and it ends as columns | Dropped; only a hint stays: older things look for room on the left |

## Round 1: on the voice project first
Asked of real pictures at 1440 x 900, 1000 x 648 and 390 x 844: what do I know after three seconds? Is anything drawn that I can't read? What happened here, in what order? Is it still a montage?

| Seen | Changed |
|---|---|
| All 14 subjects were equally quiet: you had to read to find the work | A lilac rim where someone is at work, a red one where something is stuck |
| None of the owner's own words stood on the voice map, though "I can see the messages I've sent" was a reason for the pick | A decision that quotes the owner becomes two things: what they said, and what was decided |
| "Her page" picked brought out mostly pictures | One of each kind before many of one, and more things |
| Its story began with "2 smaller steps" | The first and the last step are never folded, and a fold says what it holds |
| On a phone, an agent's window lay on a picture | Room is kept for it |
| A search put answers behind the bottom bar | Answers stay within the map's edge |
| A chosen quote was written out twice | Once, in full |
| Tab didn't always light the step's thing on a phone | It does |

## Round 2: a reader who had never seen it, from pictures only
They named every shape correctly except the difference between bright and dark notes, and found the stuck subject and the two at work at once.

| Seen | Changed |
|---|---|
| Still too many words for one glance | At most two keywords per subject, one beside pictures |
| Order exists only in the panel | The story of one thing is drawn on the map, step to step |
| Things that stepped back were hard to read | They stay about a third brighter |
| "3 happening now" was all red, with one stuck | "1 stuck, 2 being worked on" |
| On a phone, search results were cut at the edge | More room round what is found; what is further out is counted |
| The blue box round a chosen thing looked like an editing handle, and was a fourth colour | A thin chalk line |
| On a phone the window sign had no word beside it | The bar at the bottom uses the same signs, with words |
| "Your words" was said twice when opened | "About Her page" |

And two more, seen while fixing those. Pointing at a step pulled hidden papers out on top of their neighbours: pointing now only ties together what is already there. And "What happened" on a phone squeezed the whole map into half the screen, so names ran into each other. The map now keeps its size and slides to what you read.

## Round 3: the reviewer, on real data
The earlier checks looked at a few chosen things. The new one, `checks/read.mjs`, picks every subject and draws every one-thing story at three sizes. It found about 1,670 faults in the build before this round, and none now.

| Seen | Changed |
|---|---|
| A quote with a picture opened without the owner's words | The full words stand under "Your words", handwritten and larger than anything else there |
| At the Inbox size, things of a picked subject covered each other's words | Each comes out where it covers nobody: at its place, just beside it, or not at all, and then it is counted |
| Steps of one thing's story lay on each other, and lines between them were hidden or missing | Held-back steps get free room, and lines bow round the other steps |
| Lines crossed the subject's name | They go round it where they can; a few still cross, mostly at the Inbox size |
| On a phone a story of 7 to 9 steps fitted, but was a web of lines | On a phone up to 6 steps are drawn on the map; longer stories stay in the panel, which lights each step as it passes |

**Not taken**
- *Titles only, seen whole.* The owner picked the montage for its pictures, words and decisions. One or two keywords each is the least that keeps it one.
- *One fixed total under each subject.* The number says how much is held back, so it falls as things come out; the story gives the total.
- *Moving the pop-up off large pictures.* It avoids the thing you point at and its own words. Over a very large photo it can still cover part of that photo, only while you point.
- *A smaller window for a quote without a picture.* All opened things share one size, so nothing changes shape while you step through them.

**Still true:** bright and dark notes (open and settled ideas) don't explain themselves until you point at one. Settled words in light mode, beside a chosen step, fall under full contrast on purpose; at rest everything is at least 4.5 to 1.
