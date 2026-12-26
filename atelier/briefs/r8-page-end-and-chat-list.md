# Two fixes the owner asked for, 27 December

Read `atelier/TASTE.md` first. No predicted dates anywhere.

## Piece 1: the app never slides up over empty space (frontend, C-61)

The owner's picture: Inbox open on a wide PC window (about 1890 x 1040) with the tuesday-opt-visual conversation open beside it. The side bar, the main panel and the conversation have all moved up together by about 325 px, so their tops are cut off, all three end at about 710 px, and everything below is black. C-56 (nothing moves by itself) was already accepted, so this is a miss: its checks followed rows, not the end of the page.

**Likely cause, from reading the code, not reproduced.** The document is taller than `.hf`. In `dashboard/talk.js` (about line 725) every message starts with `<span class="sr-only">`. `.sr-only` is `position: absolute` (`components.css`), `.tk-scroll` is not positioned and `.tk` is. So the labels belong to `.tk`, aren't clipped by `.tk-scroll`, and a long conversation stretches the page. Reproduce first; if it is something else, follow the evidence.

- Fix it at the cause, so the labels stay readable by a screen reader (for example the scroller becomes their container). Do not hide it with `overflow: hidden` on the page.
- Then look for the same fault everywhere: any hidden or absolute element inside a scroller that isn't its container, on every screen, with the conversation closed, as a panel, full, and on the phone. Also the two live regions at the end of `index.html`.
- `dashboard/app.js` belongs to another task: don't edit it. If the cause is there, file a request.

**Done means:** a test that fails before the fix; a table over every screen at 1890 x 1040, 1440 x 900 and 390 x 844, conversation closed and open with 200 messages, showing the page never scrolls past the end of the app (0 px) before and after; the same check after a new message and after the dashboard is away and back ("Retrying"); one screenshot at 1890 x 1040 scrolled as far down as it goes. Made after the last code change.

## Piece 2: one entry per lead chat in the Claude desktop app (backend, C-60)

The owner likes the leads' own chats there ("voice-assistant lead") and uses them often: **keep them, and keep remote control on**. They archive old ones by hand, and that is fine. What must stop is the second entry each restart leaves, titled "Atelier PLAN.md and LEDGER.md restart", "Atelier shift restart" and the like.

**What is known.** They are the same session seen twice. A lead's transcript in `~/.claude/projects/<folder>/` has both a `bridge-session` line (the connected entry) and an `ai-title` line with that very title. In the owner's pictures nearly every ended "lead" entry has one beside it. Not known: what makes the desktop app list the PC's copy, and when.

1. Find out, on real evidence: the Claude Code documentation and changelog, and what the desktop app keeps on this PC (look only; it may be under `AppData/Local/Packages`). Never open credentials or tokens, and never the text of the owner's own chats.
2. Choose the smallest change that stops it for leads only. To weigh: moving an ended lead's transcript into Atelier's own folder once nothing needs it; a setting or variable; a different start. Leads start in `bin/atelier.mjs` (`launch`), and restarts are in `lib/tick.mjs`.
3. Rules: never delete a transcript, never touch a chat a lead didn't make, never use `claude purge` (it also deletes memory). A lead still running keeps its file. Spend figures (`lib/meter.mjs`, `lib/budget.mjs`) and lead restarts must read the same as before: test it.
4. Don't tidy the entries already in the list. Say how many there are and how it could be done; the lead asks the owner.

**Done means:** tests for the rules above; a run with a stand-in for `claude` over three restarts; and a plain note of what is proven and what only the owner's desktop app can show, with the shortest way for them to see it. If no change can be shown to work without the owner, stop and say what small trial would settle it.
