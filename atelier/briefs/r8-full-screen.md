# Pictures and videos in the chat open full screen, in place, and zoom

## The owner's words (26 Dec 2026)
"Can we have it such that in the chat, whenever a video or image is sent to me, I can open it up full screen (not like a player) and I can zoom in and out as well so I have flexibility? Going full size means opening up a separate window on my computer, which is just an extra step."

## What to build
One viewer, inside the dashboard page, for every picture and video in the conversation.
- **Opening:** from the picture or video in a message, and from "Full size" on the stage beside the conversation. It covers the whole window at once. No new tab or window, ever, for a picture or a video.
- **"Not like a player":** the picture or video is all there is. No framed box, no title block, no bar that stays. Only quiet controls that fade when the pointer rests and return on a move or tap: close, zoom out, the zoom level (tap it to fit again), zoom in, and next and previous when the message has several. A video plays in place with our own small play/pause, seek line and sound, on the same fading row, not the browser's player bar.
- **Zoom:** wheel and trackpad pinch on the PC, pinch on the phone, double-click or double-tap between fit and close-up, and the + - 0 keys. It zooms around the pointer or the fingers, from fit up to at least 4 times real size. Drag to move around; the picture can't be lost off screen. Videos zoom and move the same way, also while playing.
- **Closing:** Esc, the close button, a click on the empty part, a swipe down on the phone when not zoomed in, and the browser's Back button. It returns to the same place in the conversation, with keyboard focus where it was and nothing typed lost.
- **Full resolution:** pictures open from the original file (often 2560 wide), because the owner judges small details in them: skin, hair edges, sleeves.
- **Comparing:** next and previous keep the zoom and position when the two pictures have the same shape, so a before and an after can be compared on one detail.
- Inbox items get the same viewer for their pictures and videos (they already share the stage in dashboard/talk.js). Don't widen the job to other screens.

## Watch out for
- The phone blocks all pinching and double-tap zoom on purpose (owner, 23 Dec: dashboard/index.html, dashboard/phone.css). Keep that for the page. Only the viewer handles its own pinch; the page behind must never zoom or scroll.
- New messages and refreshes arrive while it is open: they must not close it, restart the video or reset the zoom.
- Look at what exists first: dashboard/talk.js (stage, fullSize, the click handler near line 785) and the task page viewer in dashboard/app.js (.t-lb). Reuse what fits. Don't leave a third way of showing a picture.
- Agent-made files stay on their own origin (view links), and names are always escaped. An HTML page, a PDF or a sound keeps today's behaviour.
- Reduced motion: it appears without movement. Controls at least 44 px on the phone, with names for screen readers. Focus stays inside while open. Dark and light.

## Done means
- A test in test/ui-chat.test.mjs, in that file's style, for what it can check without a browser.
- Proof on a throwaway dashboard on a spare port, with a made-up conversation holding a wide picture, a tall picture, a phone screenshot and a short video. Never write into the owner's real conversation. Screenshots at 1440 and 390 of fit, zoomed in and moved, and a video zoomed while playing; and one recording of the whole journey: open, zoom, move, next, close, back in the same place.
- A real touch pinch at 390 (through the browser's own touch events, not by calling your function), showing that the viewer zooms and the page does not.
- A message arriving while it is open and zoomed, showing nothing moved.
- One headless browser at a time; never open a window on the owner's screen. Close everything you start.

## Out of scope
The server, other screens, the board and map samples, drawing or notes on pictures (that is the next round).
