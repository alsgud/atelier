# Two critique rounds and a last look

Each round asked: is it free-form, does it invite wandering, would the owner recognise their idea, or is it boxes again? Judged from real pictures of the page on both projects, PC and phone. Round 2 used the design-critique and accessibility-review skills and was done by a reader who had not seen the design before.

## Round 1
| Seen | Changed |
|---|---|
| The vault read as separate dandelions, not one web | Smaller subject dots, uneven link lengths, subjects with much in common closer together |
| Everything in the montage was equally loud and far apart | The newest wishes and words are written large; key pictures are large; piles slide together |
| Subjects' ovals covered the pictures and words they name | Ovals get their own room when places are worked out, with letters tall enough to read when seen whole |
| Some subjects had no name in the vault | A subject is always named: under it, over it or beside it, wherever it covers least |
| Groups in the montage stood apart | One loose arrow per subject, along its strongest real link to another |
| Passing over things made the whole map flash | It dims less and slower while you only pass |
| Agents' marks hid what was under them | Seen whole they shrink to one word, on a phone to the window sign |

## Round 2
| Seen | Changed |
|---|---|
| A search for "memory" found 16 things and showed no picture | Things without a picture bring your own words on a scrap of paper |
| The vault hid its pictures behind signs | Come closer and the sign turns into the picture |
| Scattered answers were shown as specks | The view goes where answers are thickest and says how many are further out |
| Pop-ups covered the names and links they had just lit | Smaller, and they look for a place that covers neither |
| Unreadable small text looked like loading bars | Handwriting becomes a scribble from afar; finished work and papers step back |
| Dimmed things nearly vanished | Dimmed to a quarter, subjects to a half |
| In light, bright paper meant nothing | Darker board, an edge round the paper |
| Nothing said what the vault's shapes mean | A key under the vault on wide screens (choose a kind to light it up); in the list on a phone |
| An agent's mark lay over a subject's name | It moves to another side of its card |

**Not taken:** showing the subject's picture for a thing that has none. It would suggest that the picture shows that thing. **Still true:** a project with few pictures looks plainer as a montage, because ideas and small tags have to carry it.

## Found by using it, not by looking
- One tap on a phone opened the thing at once, skipping the picture. The tap that brings a picture can no longer open it.
- The zoom and whole-map buttons broke the page. Fixed, and now part of the check.
- Zooming the montage took 84 ms a frame. Words are now shown from ready-made images while the size changes: 16 ms.
- Pop-ups flew in from the corner. They now grow out of their thing.

## Last look, with fresh eyes
| Seen | Changed |
|---|---|
| Agents' marks covered the owner's own words | A mark looks round its card for the place that hides least; subjects' names and your words count most |
| The vault opened a third empty on a phone | It opens on the fullest view that still shows what is stuck |
| The stuck mark was cut by the phone's edge | The view leaves room for marks beside the last card |
| The phone's bottom bar ran past its margin | Tighter spacing inside it |
| On a busy PC the map could think its frame had no size | It watches its own size |
| The first phone checks ran in a frame that was not 390 wide | The check now proves the frame's size first; everything was run again |

## After the review
| Seen | Changed |
|---|---|
| In the vault, subjects' names hopped to another side of their dot when an agent came or went, or when you only pointed (up to 84 times in a replay) | A side is chosen once per step of zoom, from the places alone |
| Agents' marks dropped back when another left | A mark keeps its place for as long as it shows |
| The old check said nothing moved, but it compared places that can't change | `checks/still.mjs` measures where names and marks really are on the screen |
| A paper's pop-up was often a task id or a file name | One hand-written plain line for each paper |
| Search notes covered the subject's name and the pictures they were about | They keep off names first, then what was found |
| On a phone the pop-up touched the search box | It stays below it |

## Accessibility
| Check | Result |
|---|---|
| Text contrast on its own ground, both themes | Lowest 4.76 to 1 (needs 4.5). Things stepped back during a search are fainter on purpose; the list always shows them at full strength |
| Finger targets | 44 px or more, except agents' marks: 32 px high with 6 px of extra touch room on each side |
| Keyboard | Arrows walk the map, Enter opens, Escape goes back one step, `/` searches, `+ - 0` zoom, `l` opens the list. Tab stays inside an opened thing |
| Said aloud | Each step says what it is, what it's about and how many links it has; so does each search |
| Everything without the map | The list holds every single thing, with the same search |
| Reduced motion | No flying, no pulse; pictures only fade |
| **Not tested** | A real screen reader, a real iPhone |
