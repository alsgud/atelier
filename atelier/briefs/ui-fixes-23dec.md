# UI fixes the owner asked for, 23 Dec 2026

Owner, chat: "On PC, in the inbox, there are nested scrolls, which is ugly. I need to clean that up. And since it's a
web app, it's really weird how you can drag and select and highlight a bunch of things. Also, the speech to text
doesn't really work, or it's very, very slow and delayed. On the phone, because I'm on iOS, everything seems a bit too
close to the bottom, so the navigation bar at the bottom is too close to the edge of the phone. And when I try to type
something on my phone, it zooms into the page. You shouldn't do that at all, and I don't think you really should be
able to zoom in and out."

The three tasks run side by side: keep to your own files. Read atelier/TASTE.md. Never touch port 4747 (the live
dashboard): use a spare port. Headless browsers only. Don't press a button that decides something on real data.
Causes below come from reading the code, not from measuring: confirm each one before you fix it.

## Task A: PC (frontend)
Files: dashboard/components.css, shell.css, feel.css, project.css, task.css, legacy.css, test/ui-desktop-fixes.test.mjs.
1. One scroll in the Inbox. On a PC the page scrolls and so does the queue column beside it (`.queue`: sticky, a max
   height and overflow-y auto, in components.css and again in shell.css). Command and output blocks (`.m-cmd`, `.t-out`)
   scroll inside the page too. List every scrolling area on the Inbox at 1440 and 1280 with a script first, on items
   of every kind, with a long queue and a long item. Aim: the page is the only vertical scroll. The decision buttons
   stay reachable while reading a long item. A live page or PDF shown inside an item can't lose its own scroll from
   CSS: report where that happens, don't work around it.
2. No accidental selecting. Dragging across the app must not highlight labels, buttons, rows, headings, counts or
   icons, and links and images must not lift off as drag ghosts. Still selectable: text boxes, commands, output, code,
   and the written body of an item or document, so the owner can copy from it. The toast must still drag.
Proof: before and after screenshots at 1440 and 1280, the scroll-area list before and after, and a real mouse drag
across the queue and header that leaves the selection empty. A test for both. Check 390 wide hasn't changed.

## Task B: iPhone (frontend)
Files: dashboard/index.html, dashboard/phone.css (new, linked last), test/ui-phone-fixes.test.mjs.
1. Bottom bar clear of the edge. index.html removes viewport-fit=cover in the installed app because of an iOS 27 blur
   over the top (WebKit bug 325807), so env(safe-area-inset-bottom) is likely 0 there and the bar loses its bottom
   space. Don't bring the blur back: the owner wants the top crisp (3 Nov). Give the bar a sensible minimum space at
   the bottom in the installed app, and the normal inset in Safari, without doubling it. The sticky decision dock, the
   page's bottom padding and scroll-padding must move with the bar (see .tabbar, .hf, .focus .dock, .focus min-height).
2. Typing never zooms. iOS zooms when a focused field's text is under 16px. Every input, textarea and select on touch
   screens computes to at least 16px, on every screen including sign-in, search and Settings.
3. No zooming in or out on the phone. iOS Safari ignores user-scalable=no for pinching, so cover pinch and double-tap
   too (viewport limits, touch-action, gesture events). Scrolling and dragging the toast must still work. This is the
   owner's explicit choice, so it outranks the usual accessibility advice; PC browser zoom stays.
Proof: at 390x844, installed-app and browser cases: before and after screenshots of the bar and the dock, and a list of
every field with its computed text size. Say plainly what only a real iPhone can confirm.

## Task C: speech to text (backend)
Files: lib/stt.mjs, lib/stt_worker.py, dashboard/app.js (the Mic block only), test/stt.test.mjs, test/speech-tidy.test.mjs.
Aim: words show up within about a second of being spoken, and the final text within about a second of pressing stop.
Likely causes: the model loads on the first press (~15 s); it runs unquantized on the CPU, which the agents also use;
while you talk, the whole piece so far (up to 25 s) is transcribed again about every 0.6 s; the final pieces queue
behind that in one worker; errors in partial results are swallowed, so a failure looks like silence.
1. Measure first, on this PC, with short real or synthesised speech clips (3, 10 and 25 s): load time, time per piece,
   and press-to-first-word and stop-to-final-text through the real page. Note how busy the PC was.
2. Fix what the numbers show. Options: a quantized model if it is already in the local cache, a sensible thread count,
   a final piece going ahead of partials and stale partials dropped, only sending recent audio for partials, loading
   earlier (for example when a text box with a mic gets focus). Check accuracy on the same clips: faster but wrong is
   not a fix. Speech stays on this PC. Don't download anything, add dependencies, or use the graphics card without
   asking: Tuesday's voice uses it.
3. When it fails or is still loading, the box says so in plain words.
Proof: a before and after table of the timings above, the transcripts, and a run in a browser with a fake microphone
fed from a clip. If the target can't be met on the CPU, stop and report the numbers and the best option.
