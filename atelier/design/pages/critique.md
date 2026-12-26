# Critique log

Judged each round by the brief's three questions: what is the first thing I see, can I find everything I had, is anything here I never need.

## Before drawing
Today's real pages, on the same made-up project (full-page heights in px):

| Page | PC today | PC tidied | Phone today | Phone tidied |
|---|---|---|---|---|
| Overview | 2437 | 1663 | 3079 | 2398 |
| Tasks | 4712 | 1393 | 7046 | 1828 |
| Outcomes (today: + Audits) | 977 + 901 | 1685 | 1227 + 1169 | 1906 |
| Docs, first view (today: + Messages) | 901 + 1250 | 900 | 955 + 1508 | 936 |
| Settings | 3107 | 1203 | 3697 | 1401 |
| Activity | 1287 | 1554 | 1663 | 1689 |

Activity did not get shorter: its rows are the same rows as everywhere else now, and a little taller.

What was wrong: the same decision stood in the Now sentence, its button and the list; the checklist sat under everything on Overview; the phone's tabs ran off the side; Activity and Settings made the project's tabs vanish.

Three arrangements were weighed (`wireframes.html`). A was chosen: what waits first, the map beside it.

## Round 1: hierarchy and finding things
| Found | Changed |
|---|---|
| The first sentence came out small and bold, so nothing led the page | It has the display size again |
| On the phone, map and money stood above what waits | What waits is first |
| "Finished" was written under each finished task, beneath the heading Finished | The row says who did it |
| Outcomes and questions ran together without lines | One thin line between rows, straight to the edge |
| "Close the project: Open" and "Its own number, 4" read as riddles | "When you're done with it", "Up to 4" |
| Document names broke over three lines beside their dates | Date under the name |
| A grey dot stood before every old question | Only a waiting one has a dot |
| No way to find an old question among many | A find box |
| The map's own dark ground was painted over, so quiet rooms sank | The map keeps its approved ground |

## Round 2: calm, states, access
| Found | Changed |
|---|---|
| On a bad day "Needs you now" stood in red on every row, under a sentence saying the same | Said once. The rest is under "When you have a minute" |
| On the phone the map came after about two screens of rows | Right after what waits |
| "2 accepted" was said twice, ten lines apart | The fold says "Show the 2 you accepted" |
| Two-line names were cut at the bottom of the small map | Taller row |
| "Not on GitHub", "Change the limit" and "Show older" were too small to tap | 44 px on the phone |
| The phone's back arrow had no name for a screen reader | "All projects" |
| There was no page for a lead that is off | Added, with one button |
| Arrows kept turning with reduced motion on | Still |

## Round 3: the states a tidy sample hides
The reviewer put real projects' states into the sample. Several were lost or said wrongly, so today's code was read again state by state and each one was drawn.

| Found | Changed |
|---|---|
| An agent silent for 40 minutes still said "Working", fully lit | "Gone quiet", a dark window with a lilac edge, higher up the list |
| A dropped line vanished but still counted | Shown as Dropped in the fold, and not counted |
| A task serving two lines showed on neither | It shows on both, once with its step and once as "Same task" |
| A withdrawn question read "Answered"; a note nobody had answered looked closed | Each message says how it stands. Open ones first |
| Built and waiting for judgement, and a failing check with no task, both read "Not started" | Each says so, and the first has a button |
| Open tasks had no time | Every row has one; a stuck one says since when |
| The lead's charter draft was not there | Read, edit, save and approve it in Docs |
| Tasks filed as done but really replaced stood in green | With the cancelled ones |
| "The team keeps building" with the lead off, or with nobody working | Said only when someone works |
| Drawn at last: a round to approve, a round to look at, a running audit, a plan window, requests, late questions | `?state=proposed`, `review`, `rare` |
| The approval box showed its error before anything was pressed | Only after an empty try |

## Round 4: big projects
On two real projects more than half of the open tasks would have been missing from Overview, because their checklist lines were already settled.

| Found | Changed |
|---|---|
| A stuck task on a dropped line showed nowhere, while the small map had a red edge | "Other open tasks" holds every open task without a row above, and says what became of its line |
| With no checklist, seven open tasks were hidden behind "Nothing is built until you approve it" | They are listed, and the sentence speaks only of new work |
| A ready line hid that a task was still working on it | "1 task still open on it", and the task has its row |
| A second task at work on one line was only a number | It has its row |
| With 30 open tasks the page would have grown long again | Five rows, then a count by state. Only stuck, asking, quiet or working tasks go past five |
| With one stuck task and nobody working, the first sentence said "All current work is finished" | It says "1 task is stuck" |
| "Approve contracts" had no line under it; "Built · In review" said two things | "Phase to approve"; "Built · Waits for the reviewer" |
| A wrong amount in Settings was explained in the grey of the help text | In red with its icon, and the help returns once it is right |

## Access, measured in the headless browser
Checked over ten views each, 260 in all. Dark, PC and phone: busy, quiet, wrong, off, draft, proposed, review, crowded, nolist, rare; just started on the PC only. Light: busy and wrong on both, rare on the phone. No text under 4.5:1 (3:1 for large text), no control without a name, no tap target under 44 px on the phone or 24 px on the PC, nothing off the side from 358 to 1920 px. Focus always shows and follows the reading order. Contrast is measured against flat colours, so text over the small map's glow was judged by eye. The map inside its frame was checked in its own task, not again here. No screen reader was run.
