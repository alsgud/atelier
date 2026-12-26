# The screen never moves by itself, anywhere

## The owner's words
- 26 Dec, 16:06: "There's a bug where, in Atelier, when I go to press the Docs tab, the whole screen moves up."
- 26 Dec, 20:18, after that was fixed (22zc): "Being in my inbox and scrolling all the way down on the main screen does it too. Can you just fix this across the whole app?"

Not known: PC or phone, and whether "does it" is the whole page (with the sidebar or the bars) shifting, or the content jumping back. Cover both.

## What to do
1. **Reproduce first**, on a throwaway dashboard on a spare port with made-up data: enough Inbox items to scroll well past one screen. In the Inbox, scroll all the way down on the main screen (wheel, trackpad-like small steps, End key, touch drag and fling at 390), and keep pushing at the bottom. Try it with the conversation open and closed, with an item long and short, and with a refresh and a new item arriving while at the bottom.
2. **Measure, don't judge by eye:** scrollY, the document's height against the window's, and the top of the sidebar, header, dock and phone bars, before, during and after.
3. **Find the cause, or causes, that are shared by the app**, not one per screen. Suspects, none proven: the document a little taller than the shell, so the shell itself scrolls away; pushing past the end of an inner part passing on to the page (no overscroll-behavior); holdY and the kept positions in dashboard/app.js (about lines 505 to 545) pulling the page back; content shrinking on a refresh while at the bottom; something focused off screen pulling the page to it; 100vh against 100dvh on the phone.
4. **Then sweep every screen the same way:** Inbox, Office, Projects, every project tab, a task page, Activity, New project, Settings, and the conversation panel. On each: scroll to the bottom and keep pushing, get a refresh there, press what is there, go away and come back.
5. Fix the shared cause. Keep what 22zc did (keepTabs, keepSide) unless the shared fix makes it unnecessary; if so, remove it and keep its tests passing.

## Rules
- The page scrolls as one page: no new scroll inside a scroll (owner, 23 Dec).
- Back and Forward return to where you were; links to one document still land on it; the phone's bottom bar keeps clear of the edge; typing never zooms.
- No change to how anything looks. Quick: no new wait or flicker when switching screens (R-4).
- Another task has just changed dashboard/talk.js, talk.css, app.js and phone.css (the full-screen viewer). Start from the latest main and don't undo it; check the viewer still leaves the page where it was when it closes.

## Done means
- A table in evidence: every screen, at 1440 and 390, before and after, how far the shell and the page moved by themselves. After: 0 everywhere.
- A short recording of the Inbox at the bottom, before and after, on both sizes.
- test/no-jumps.test.mjs, which fails before the fix, in the style of test/docs-tab.test.mjs. Those tests still pass.
- If the Inbox case can't be reproduced, say so in QUESTIONS.md with what you tried, and stop. Don't guess a fix.
- One headless browser at a time; never a window on the owner's screen; never write to the real ~/.atelier. Close everything you start.
