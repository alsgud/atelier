# Critique log

Skills used: design-critique and accessibility-review. Sizes looked at: 1440×900, 1000×648 (the Inbox frame on the PC), 768×1024, 390×844, 358×590 (the Inbox frame on the phone), dark and light.

## Round 1 (26 Dec 2026)

| Found | Weight | Done |
|---|---|---|
| Lines crossed each other and ran under rooms | high | Lines run only in the gaps. At rest at most 12, strongest neighbours first; one that would cross is left out until its part is chosen |
| Words cut off in the bottom rooms at 1000×648 | high | Rows share the height; the room drops its smallest words before it cuts them |
| The phone hid which agent it was | high | A class name clashed with the board's; renamed |
| Large rooms stood empty at 1440 | medium | A room with space also says what the part is |
| Quiet rooms too faint to read | medium | Names one step brighter, still behind the active ones |
| "Quiet. Last changed 20 December" is long for nothing | medium | "Quiet since 20 Dec" |

## Round 2 (26 Dec 2026)

First two seconds: the lilac rooms and the one red frame. That is right. Then names, then lines.

| Found | Weight | Done |
|---|---|---|
| **Send did nothing inside the Inbox.** Browsers block form submits in a sandboxed frame | high | The button sends directly. Found by real touch in a real frame, not by looking |
| Stuck work stood under "Waiting" inside its part | high | Its own red-framed block, first |
| An agent that has saved nothing yet looked as certain as one that has | high | Dotted frame and "Place not confirmed", like an unconfirmed line |
| "Waiting" read as "waiting for you" (both cold readers) | medium | "Next" when it is queued, "Paused" when the lead holds it |
| "1 waiting": one what? (cold reader) | medium | "1 task waiting" |
| A name cut with dots on a tablet, with space below it | medium | Names wrap there |
| Counts touched the lower edge during the replay | medium | A short room drops the count |
| Plan numbers and "Docs:" in front of task names | low | Taken off |
| "Not mapped yet" sat against the top on a phone | low | In the middle |

## Round 3 (26 Dec 2026)

Lines counted by a script: at rest and with every part chosen, both real projects, 1440, 1000 and 768 wide.

| Found | Weight | Done |
|---|---|---|
| Choosing a busy part brought back the web: 21 crossings for one part, 95 over both projects at 1440 | high | A chosen part's lines share one trunk that branches. All of them end at that part, so sharing hides nothing |
| Two lines at rest crossed for no reason | medium | Lines sharing a gap stand in the order that crosses least |
| Lines to the far side ran right above the bottom rooms, through the area's name | low | They run just under the upper rooms |

After: no crossings at rest, no near-doubled lines, none over a room, at all three widths.

## Round 4 (26 Dec 2026)

An independent review found the first two. The rest came from pressing every control with real input at 1000×648, 358×590, 1440 and 390, then resizing and turning the page.

| Found | Weight | Done |
|---|---|---|
| A guessed link was drawn as fact: an unrelated import between the same two parts cleared its doubt | high | What the link says decides, not what else joins the parts |
| Inside two parts it said "Nothing in the code links it to another part", which was false: links to parts behind the scenes had been dropped | high | They are kept, listed inside, and named on the map with "No line drawn" |
| Work without a saved change looked certain when only one part was possible, or when it was waiting | high | Dotted frame and "Place not confirmed", on the map and inside |
| A part chosen by keyboard, then a window made narrow: the map stayed dimmed | medium | Choosing ends where there are no lines, and comes back when the window is wide again |
| After a window got lower, the map kept an empty stretch to scroll | medium | Old lines no longer count towards its height |
| A short message at the bottom took clicks meant for the parts under it, for 4 seconds | medium | It lets them through |
| With reduced motion, lines missed their rooms after a resize | medium | The plan's gaps change at once |
| After coming out of a part, lines were drawn too large: they were measured while the map still zoomed back. Seen only in the recording | medium | Measured at the map's own size |
| "Place not confirmed" stood next to a link's words, as if the link were in doubt | medium | Gone while a link's words show |
| In a replay, a part reached by keyboard could stay behind the time bar | medium | The plan scrolls it clear |
| White dots on every paused part shouted as loud as the working ones | medium | Grey and fainter; lilac and red stay strong |

## Round 5 (26 Dec 2026)

A second independent review found the first one. Round 2 said it was fixed; that was only true at the sizes looked at then. A script now measures every line of every room, in every replay moment and with every part chosen, at 18 sizes.

| Found | Weight | Done |
|---|---|---|
| In a replay in the Inbox frame, "Place not confirmed" and counts were sliced by the room's edge, in every moment. At 1440×760 and 1366×768 task lines too, even at rest | high | A room says only what its own height holds; what doesn't fit is left out whole. In the Inbox frame the replay leaves the rooms 7 px more, so "Place not confirmed" stays in words |
| The same on a phone 700 px high; at 358×590 the last line stood 1 px from the edge | high | Same rule, and even space above and below |
| A long link sentence could be sliced in a chosen part's neighbours | medium | It gets as many lines as fit; "Not confirmed" is never what drops |
| Wide but low windows got the large text and had no height for it | medium | Large text starts at 880 px high, not 760 |

### Accessibility, measured
Dark and light at 390, 768 and 1440, in six views (map, part, stuck part, Talk, replay, small project).

- **Contrast:** lowest 4.72 to 1 (needs 4.5), counting the lilac light at each word's own place. Text in a lit room went to full strength for this.
- **Size:** every control is at least 44 px, the time slider too.
- **Names and focus:** every control has a name and a visible ring. Tab follows the reading order; arrows walk the plan.
- **Not colour alone:** working, stuck, finished, next and paused are words as well.
- **Motion:** with reduced motion, nothing glides or zooms.
- **Not done:** a real screen reader, or 200% text size on a real iPhone.

## Five-second check
Two fresh AI readers, each given one screenshot and no context. They are not people, and they can look for longer than five seconds; read this as "can it be misread", not as proof.

| | Phone, 390 | PC, 1440 |
|---|---|---|
| What is being worked on, and where | All three, right parts, right agents | All three, right parts, right agents |
| Needs attention | The stuck one, seen first | The stuck one, seen second |
| Misread | "Waiting" might need you | one task line, worded as a promise ("X can never reach Y"), sounded like a fault; guessed the dotted line meant "weaker" |

After it: "Next" and "Paused", "1 task waiting", and that task line reworded. The dotted line still explains itself only when its part is chosen ("Not confirmed"). They were not asked again after the changes.
