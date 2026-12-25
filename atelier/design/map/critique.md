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
| Choosing a busy part brought back the web: 21 crossings for "Her page", 95 over both projects at 1440 | high | A chosen part's lines share one trunk that branches. All of them end at that part, so sharing hides nothing |
| Two lines at rest crossed for no reason | medium | Lines sharing a gap stand in the order that crosses least |
| Lines to the far side ran right above the bottom rooms, through the area's name | low | They run just under the upper rooms |

After: no crossings at rest, no near-doubled lines, none over a room, at all three widths.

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
