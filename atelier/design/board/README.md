# Project board: three working versions to try

For the project Tuesday visual, with its real pictures and its real history (25 Dec 1:31 am to 26 Dec 3:18 am). Nothing here is in the product. The owner picks the feel; then it is built.

The pages with pictures are **not in this folder and must never be**: branches go to GitHub. They are in the task's evidence folder (`runs/r7wr/evidence/board-a.html`, `board-b.html`, `board-c.html`), with screenshots and recordings.

## The recommendation

**Build A, Rooms.** It is the only one that is read in five seconds on both the phone and the PC, it opens fastest on the phone, and nothing on it can ever get untidy. It already borrows the best of C: open any picture and it says what it came from and what it led to, in your words.

Choose **B** instead if wandering over everything at once matters more to you than reading it at a glance. Choose **C** if how one thing led to another is what you open the board for. Both also work as a second view inside A later: B's wall for one area, C's lines for one picture.

## The three

| | A. Rooms | B. One surface | C. Constellation |
|---|---|---|---|
| How you move | Step into an area, then a picture. Pinch out or tap to walk in, pinch in to walk out, swipe to the next room | One wall. Drag, pinch or scroll; words appear as you come closer | One sky. Drag, pinch or scroll; choose a picture and its lines light up |
| Best at | Knowing at a glance. Big pictures. The phone | The collage feeling: the whole project at once, and comparing neighbours | Why something looks the way it does: whose words and which picture it came from |
| Worst at | One area at a time: you can't see hair and light side by side up close | Many small pictures: seen whole on a phone, it asks for effort | Pictures are small and round, so edges are cropped. The threads of beads need explaining once |
| New work arrives | The picture changes in its own frame | Same | Same, and the old picture steps back onto its thread |
| Five seconds, PC | Yes | Barely | Barely to yes |
| Five seconds, phone | Yes | Barely | Barely |

## The five-second check

Fresh AI readers, who knew nothing about the project, looked at the six screens as pictures (three rounds, screens in mixed order from the second round on). It is a stand-in for a person, not proof. In every round, on every version, they found what was being worked on (Face and Hair) and what waited for you (Clothes). They called A "the best of the six" on the PC and "yes" on the phone each time. B stayed at "barely" even after its older pictures were dimmed and the waiting picture got a red outline: too many pictures at once. On C they knew what was going on, but asked what the beads mean.

They also found two things true of all three: the top line says that something changed, but not what; and "Resting on her hands" can be read two ways. Both are about words the lead writes, not about the board.

## The same in all three

- **Areas:** Face, Hair, Clothes, Light, Feelings, Movement, On your screen. Set once, never reordered.
- **Now:** a lit window (lilac light) where somebody is working, who, and their latest step.
- **Waiting for you:** red words, and a red outline on the picture. Nothing else is red.
- **Pointing:** tap the picture, write what should change, Send. The note goes from sent to being worked on to changed, then shows before and after of the same spot side by side; hold a button to flip them in one place. Only you can close it.
- **Replay:** 40 real moments in about a minute. Your view never moves by itself; "Show me" takes you to what just happened. Checked by script: over all 40 moments nothing already on the board changed place (in C, a replaced picture steps back onto its thread once, as designed).
- **Tidy without you:** each kind of thing has a set number of places. When they are full, the newest takes the oldest one's place, and that one folds into "older". Nothing is deleted.

In the demo, the words and pictures of the notes are real. The exact spots are mine, because Atelier can't record a spot yet. A note you write yourself, or send again with "Not yet", is answered in seconds with the picture that really came next, or it says there is none yet. A half-written note keeps its words and its spot when the phone is turned or the window changes size.

## In the Inbox preview

The preview is lower than a full page, so all three were checked at its sizes: about 1000 × 648 and 720 × 648 on the PC, 358 × 590 on the phone, and a phone on its side (844 × 390). A changes its grid to fit the shape: four across when wide, three on an upright tablet, two on a phone. Its pictures are never lower than 90 px; where they don't all fit, the front scrolls as one page (by 74 px in the phone preview, 66 px on its side). In a low window C drops the sentences of quiet areas. The PC preview widths are an estimate; they were not checked in the real dashboard.

## Speed, measured

On this PC, Chrome with no window, pages opened from disk. "Phone" is a phone-sized screen with the processor slowed four times: not a real iPhone. First paint is the middle of seven openings; other agents were using the PC, so runs vary. The table gives three full runs, lowest to highest; the newest run, made after the last fixes, is in `evidence/speed.log`.

| | A | B | C |
|---|---|---|---|
| First paint, PC | 76 to 128 ms | 88 to 184 ms | 140 to 144 ms |
| First paint, phone | 192 to 228 ms | 224 to 384 ms | 428 to 676 ms |
| Moving, PC: 95 of 100 frames within | 4.3 ms | 4.4 ms | 4.3 ms |
| Moving, phone: 95 of 100 frames within | 4 to 8 ms | 13 to 21 ms | 21 to 38 ms |
| Longest single hitch while moving, PC | 13 to 25 ms | 180 to 192 ms | 33 to 42 ms |

- 16.7 ms a frame is smooth on a 60 Hz screen. On a slow phone C drops frames when zooming, and B now and then.
- The very first opening after the browser itself starts took about 0.8 to 1.7 seconds in all three. Most of that is the browser starting up.
- The replay has one or two hitches of 0.1 to 0.4 seconds, in all three, when many pictures change at once.
- Against R-4 (under 100 ms to first paint): on the PC, A and B land on either side of the limit from run to run, and C is over it. None meets it on the slowed phone. The pages carry 5 MB of pictures inside them; the product would load pictures separately, which should help, but that is not measured.

## What was tested, and what needs your iPhone

Tested with real touch input inside a sandboxed frame 374 px wide, like the Inbox preview: pinch, drag, swipe, tap, mark, send and hold to flip, with the page around it never zooming or scrolling. On the PC: mouse, wheel, trackpad, keyboard. All checks pass (`evidence/gestures.log`). A first review found four faults these checks had not touched: the replay's slider did nothing, "Not yet" was a dead end, a resize threw away a half-written note, and A lost its pictures in the preview. They are fixed, and `evidence/fixes.log` checks each with real mouse, touch and keys. The pages also draw and react in WebKit, the engine Safari uses, and refuse its page zoom.

**Not tested without a real iPhone:** real fingers in Safari; the bounce at the edges; the keyboard covering the note box; how smooth it is; whether Safari runs short of memory; VoiceOver.

## What the chosen one needs from the product

1. **Areas for a project:** up to eight names in a fixed order. The lead sets them once.
2. **An area on each picture, checklist line and answer of yours,** and which picture is the design now.
3. **What came from what.** A needs this only inside a picture. C can't work without it, and somebody has to record it each time: C's running cost.
4. **Small copies of pictures** (about 480 px wide), made in the background.
5. **Notes on a spot:** picture, place, your words, state, and a kept copy of the picture as it was. Only you may close one, so it goes through the owner-only path.
6. **One short sentence per area,** written by the lead: seven words at most, and it should say what is happening, not only what it is about.
7. **For replay:** when each picture arrived. Atelier's records already hold the times.

Points 5 and 1 change how Atelier itself works, which the charter puts out of bounds, so the owner should approve them by name.

## Files

- `data.js` the real story, written down by hand. `core.js` clock, camera, replay, picture view, notes. `a|b|c.js` and `.css` the versions. `board.css` the shared look, on `../tokens.css`.
- `wireframes.html` all three before any styling. `critique.md` both critique rounds.
- `node build.mjs <pictures folder> <output folder>` packs the pages. It refuses to write inside a git checkout.

## References

Public pages only (R-2). Screenshots of them are in the evidence folder.

| Looked at | Taken | Left behind |
|---|---|---|
| [Obsidian graph](https://obsidian.md/help/plugins/graph) | Choosing one thing dims everything unrelated; its time-lapse, which became the replay | Dots without pictures, and a layout that shuffles itself |
| [Obsidian Canvas](https://obsidian.md/canvas), [Kinopio](https://kinopio.club/) | Pictures and words as equals; lines that mean something | You arrange everything yourself |
| [Excalidraw](https://excalidraw.com/), [FigJam](https://www.figma.com/figjam/) | Zoom towards the pointer, one key shows everything | An endless empty canvas, and toolbars |
| [PureRef](https://www.pureref.com/), [Milanote](https://milanote.com/product/moodboarding) | Tight packing on a dark ground, picture first | Repacking, which moves everything |
| [Cosmos](https://www.cosmos.so/), [Are.na](https://www.are.na/explore) | Few words, calm frames | Collections with no "now" |

## Why these choices

- **Places are fixed, not computed.** The research measured that packed layouts move 40 to 100% of the pictures when one arrives. Here it is none.
- **Seen whole, B shows only the design now and the work now at full strength.** Everything around them waits in half light until you come closer. Otherwise 60 pictures shout equally.
- **On a phone, C's old pictures are plain beads** until you come closer: at 9 px a picture is noise.
- **Zoom has limits and empty space can't be reached,** so nobody gets lost.
- **Reduced motion:** everything jumps straight to its place; the replay still steps.
