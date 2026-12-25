# Critique log

## Round 1 (26 Dec 2026)
Looked at A, B and C at 390, 768 and 1440, dark; at 1440 also light. Skills: design-critique, accessibility-review. Numbers from `tools/a11y.mjs`.

First two seconds: A is read at once (seven named pictures, two lit). B reads as a rich wall, names lead. C draws the eye to the middle, then the lit pictures.

| Found | Where | Weight | Done |
|---|---|---|---|
| Satellites sat under names, lit work clipped at the top, lines crossed everywhere | C | high | Seats fan over the top and outer side; only direct links are drawn |
| The replay bar covered the bottom areas | B, C | high | A board seen whole steps up above the bar once, before anything plays |
| Replay broke in its first minute, before Movement had a picture | A, B | high | Replay starts one minute later, at that first picture |
| Names ran into each other on a tablet | B | high | When there is no room, only the lit window or the red words stay |
| Words 8 px on a phone when near | B | high | Drawn larger on the phone |
| Zoom buttons covered pictures on the phone | B, C | medium | Only "See everything" stays, and only when closer |
| Pictures under 24 px when seen whole on a phone | B, C | medium | The first tap brings that part closer, the second opens |
| Tab passed through every old step | C | medium | Tab stops at what is current; arrows follow the lines |
| Work line cut off with dots | A phone | medium | Shorter lines |
| Time slider only 24 px high | all | medium | 44 px |
| Names cut a flat edge into the circles | C | low | Names moved down |

Contrast: lowest text on a plain ground 6.86 dark, 5.59 light (4.5 needed). Every control has a name; every focus stop has a visible ring.
Not measured by the script: words lying on pictures (own dark ground, checked by eye). Not tested: a real screen reader, a real iPhone.

## Round 2 (26 Dec 2026)
Looked at 390, 768 and 1440 in dark, at 390 and 1440 in light, and at 720 × 450 (a PC page zoomed to 200%) with reduced motion. Also WebKit, the recordings frame by frame, and three rounds of cold readers. Same two skills.

| Found | Where | Weight | Done |
|---|---|---|---|
| The "Closed, Undo" message lay on the Send button of the next note and took the tap (seen in the recording) | all, phone | high | While a picture is open the message sits at the top, clear of the close button. Now a check in `gestures` |
| Threads ran behind other areas and tangled round the middle | C, phone and tablet | high | One clear lane down the middle; each thread arrives on its area's inner side |
| Everything equally loud when seen whole; readers could "barely" say what is going on | B | high | Only the design now and the work now at full strength, the rest dimmed until you come closer. Still "barely" for the readers |
| Your words turned into empty boxes with a quote mark; readers took them for broken | B, phone | high | The words stay, quieter |
| "Have a look" was only small red words | all | medium | A red outline on the picture too |
| The first walk into a room stuttered for 300 ms | A | medium | The browser prepares its first zoom while idle. Longest frame now 13 to 25 ms |
| Zoom buttons lay on pictures | B, C on PC | medium | Moved up into the bar |
| The caption was written over your ring | B | medium | The words go to the top when a ring is low |
| Before and after were different heights when one caption was longer | phone | medium | Both keep one height |
| At 200% zoom rooms became thin strips, and before and after covered the words | A, notes | medium | Four across when the screen is low; the pair has a minimum height |
| Names cut a flat edge into the circles; the label of live work was cut off at the top; Hair's thread ran behind its name | C | medium | Names lower, more room on top, the thread goes round |
| Old pictures 9 px wide looked like noise | C, phone | medium | Plain beads until you come closer |
| No words for what is being worked on | C, phone | medium | Lit areas keep their sentence |
| Lilac light with hard edges looked like a drawing fault | all | low | Soft light |
| "Room for the next area" looked unfinished; rings with no words looked like stuck cursors | B | low | Box removed; rings show when closer |
| The keyboard ring showed after a tap | phone | low | Only for the keyboard |
| While "flip" was held, the old picture stood over the caption "After" | all, notes | low | The caption says "Before" while you hold |

Left as it is: the beads in C need explaining once; quotes are cut short at small sizes and shown whole when opened; on B seen whole, small pictures are under 24 px, so on phone and tablet the first tap comes closer instead of opening.

Contrast on plain grounds: measured again after these changes, numbers in `evidence/a11y.log`. Not tested: a real screen reader, a real iPhone.

## Round 3: after the review

The reviewer used the pages by hand and found what the checks had missed. Every row is now a check in `evidence/fixes.log`.

| Found | Where | Weight | Done |
|---|---|---|---|
| The replay's time slider did nothing | all | high | Dragging, tapping and keys move the time. It also changed width while dragged, when "Show me" appeared: that place is now kept |
| "Not yet, Send again" was never answered | all | high | It goes round like a new note, or says there is no newer picture |
| Turning the phone or resizing the window threw away a half-written note | all | high | Words, spot and closeness stay. On a phone on its side the words, the box and Send are all in sight |
| An answer arriving took over the screen while another note was being written | all | high | Only the note you are looking at redraws |
| Pictures became strips, or vanished, in the Inbox preview and on a phone on its side | A | high | The grid follows the shape of the window; no picture is lower than 90 px, and the front scrolls when it must |
| A sentence ran into the middle picture; the lowest sentences were cut off in a low window | C | medium | It leans further out; quiet areas drop their sentence in a low window |
| The top line said how many were working, not who | all, PC | low | "2 designers working"; on a phone there is only room for "2 working" |
