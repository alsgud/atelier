# Talking with a project's lead: design hand-off

For the frontend task of round 8 (`atelier/briefs/r8-talk.md`, Task 3). The working sample is `index.html`; it draws every state from its own menu, or by address: `index.html?state=working&bar=0&theme=light`. Everything in it is made up.

| File | What it is |
|---|---|
| `talk.css` part 1 | **Lift this.** Classes `tk-*` (the conversation) and `vw-*` (looking at something), built from `tokens.css` and `components.css` |
| `talk.css` parts 2 and 3 | The sample app and its demo bar. Don't lift |
| `talk.js` | How it behaves, with made-up data. Read `draw`, `patch`, `fly`, `fit` and `deliver` before writing yours |
| `wireframes.html` | The three places it could live on the PC and the three ways in on the phone |
| `build.mjs` | Folds the sample into one page for the Inbox |

## The idea

**The thing and the talk are read together.** On the PC the conversation is a second sheet beside the page. On the phone it is a full screen, and pictures open over it and go back to where they were.

One thing carries the character: **the lead's window**. It is the N1 arch, small, and its light says what the lead is doing: dark when off, plain when ready, lit when reading, slowly breathing when working. It is the same sign in the head, the list of leads and the foot of the thread. Everything else is quiet.

Who is speaking is told by shape, not colour: your words sit in a neutral bubble on the right; the lead's words are plain text on the left, because a lead writes longer and brings pictures.

## References (public pages, R-2)

| Reference | Taken | Avoided |
|---|---|---|
| [Slack, threads](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions) | A conversation beside the work, with one plain header and a close button | Faces and names on every line; there are only two of you |
| [Linear Agent](https://linear.app/docs/linear-agent) | One key opens it anywhere; what you're looking at goes with the question; a mark for unread and for working | Many chats per topic. The owner asked for one conversation per project |
| [Cursor, Agent](https://cursor.com/docs/agent/overview) | Messages written while the agent works wait their turn, and it says so | Tool calls and file names in the thread |
| [Figma, comments](https://help.figma.com/hc/en-us/articles/360041547593) | A comment belongs to a picture you can go back to | Pins over the picture (that is the board's job) |
| [Intercom, real-time messaging](https://www.intercom.com/help/en/articles/258-real-time-messaging-explained) | One receipt, under the latest message only | The floating window: it covers the picture and reads as customer support |
| [Telegram, drafts](https://telegram.org/blog/drafts) | "Draft:" shown in the list, so a half-written message is never lost | Decorated bubbles and wallpapers |

## Where it is

| Width | Layout |
|---|---|
| ≥ 1360 | Sidebar 240, page, sheet **400** (drag its edge or use the arrow keys on it: 340 to 560; double-click goes back to 400; remembered per device). Margins `--space-2`, radius `--radius-lg` |
| 1280–1359 | The same, and the sidebar becomes the 64 px rail while the sheet is open |
| 1024–1279 | Rail, page, sheet 380 at most |
| 768–1023 | The sheet lies over the right edge, 400 wide, `--shadow-3` |
| < 768 | Full screen over everything, tab bar hidden |
| Short touch screens (a phone held sideways, under 500 tall) | The full-screen conversation, not the sheet. The sample still draws the sheet here |

- **Fingers:** the phone's 44 px controls and 16 px text also apply at any width under `(pointer: coarse)`, for tablets and a phone held sideways.
- **Open it:** a Talk button at the end of every project screen's head and the Inbox's head, or the `T` key (not while typing). It replaces "Write to a lead". It stays open as you move between screens.
- **Phone:** a fifth tab, **Talk**, in the middle of the tab bar. It opens the lead of the project you're in, or the last one you talked with. No Talk button in the phone's page head: the tab is right there.
- **Inbox beside the sheet:** when the page is under 1040 wide, the waiting list moves under the item (a container query on the page, not the window).
- **Full view** (PC): leads on the left (280), the thread in the middle (760 at most, text `--text-md`). Opening a picture from the full view goes back to the sheet, so the picture gets the page.
- **From the Inbox to the right lead:** the sheet follows the item's project only when you press Talk or Talk about this. Moving to an item of another project doesn't swap the conversation under your hands.

**One scroll.** The page keeps its own single scroll. The sheet has one of its own, the thread, and nothing inside it scrolls except the box you write in once it is taller than 220 px. On the phone and in the full view the thread is the only scroll. A sheet beside a page can't work any other way; it is a sibling of the page, never a scroll inside it.

## Parts and sizes

| Part | Measure |
|---|---|
| Head | `--size-topbar`. Window 18×22, name `--text-base` semibold, state `--text-xs`. The name is a button that lists the other leads |
| Thread | Padding `--space-5` top, `--space-4` sides (full view `--space-8`). Text: sheet `--text-base`, phone and full view `--text-md` |
| Gaps | New speaker `--space-5`; same speaker `--space-1-5`; after a time `--space-3` |
| Time | One centred line when the day changes or 15 minutes pass. Not on every message |
| Your message | Up to 85 % wide, `--surface-selected`, `--radius-lg`, padding `--space-2` `--space-3`; the latest has a `--radius-xs` corner bottom right |
| Lead's message | No bubble, `--measure` at most. Over 420 characters it shows 9 lines and "Read the rest" |
| Pictures | One: full width, 16:10 crop. Two or more: two columns. Yours: 240 wide, tall ones 168 at 3:4. Caption `--text-sm` under each |
| Document, or what a message is about | A row 44 tall: thumbnail 52×34, name, one line under it. It opens the thing |
| Decision card | `--surface-sunken`, border `--border-strong`, `--radius-lg`, padding `--space-4`, 480 at most |
| Writing box | One row: add 36, text, mic 36, send 36 (all 44 on the phone). `--radius-lg` (18 on the phone), border `--border-field`. Grows to 220 px or 40 % of the height |
| Added files | 64×64 tiles in the box, above the text, each with a remove button; a thin bar while one is being added |

New icons, on the same 24 grid (in `talk.js`): `talk`, `send`, `down`, `mic`, `stop`, `pause`, `wide`, `side`.

## Every state

| State (`?state=`) | What shows | Words |
|---|---|---|
| Sending (`sending`) | Your message at once, at 78 % | Sending… |
| Received (`received`) | Full strength | Received |
| Received, lead busy (`queued`) | The lead's current step stays below it | Received. The lead reads it after this step. |
| Reading (`reading`) | Window lit | Read · Reading your message |
| Working (`working`) | Window breathing, the step, how long | Making the shelf lighter 3 min |
| Answered (`answered`) | The receipt and the step go; the answer rises into their place | |
| Lead off (`off`) | A notice above the box with its button. You can still write | The lead is off. Your messages are kept for when it starts. · Start the lead · Received. Waits here until the lead starts. |
| Connection lost (`lost`) | A notice; new messages wait and go by themselves, once, when it's back | No connection. Trying again. What you write is kept. · Not sent yet. Goes when you're back online. |
| Not sent (`failed`) | Red edge, two actions. Edit puts everything back in the box | Not sent · Send again · Edit |
| First conversation (`empty`) | One serif line, one sentence, three ways to begin. They fill the box; they don't send | This is where you and the birdsong lead talk |
| Long, scrolled up (`long`) | Nothing moves when an answer comes; a button counts them | 2 new, or Latest |
| New since last time (`new`) | A line above the first unseen message, gone when you close | New |
| You send a picture (`mypicture`) | Under your words, on your side | |
| Adding files (`adding`) | Tiles; Send is off until they're in | Ready when your files are added |
| File refused (`toobig`) | A notice that names the file | studio-tour.mov is too big. The limit is 40 MB. · song.mp3 can't be sent. Pictures, PDFs and short videos can. · 16 files is the most in one message. Send the rest in the next one. |
| Message too long (`toolong`) | A notice, and Send is off. It clears as soon as the text fits; nothing is cut | That's too long to send. Shorten it to 20,000 characters. |
| Video from the lead (`video`) | Its first frame with play and length. It never plays by itself. On the phone it opens edge to edge, its controls `--space-4` in from both sides. A message arriving underneath never restarts it | |
| Decision waiting (`decision`) | Red dot and words, and a button to the Inbox. You decide there, never here | Needs your decision · Open in Inbox |
| Decision made (`decided`) | The same card, green, with your answer | You chose Shelf at night · See the decision |
| Decision withdrawn (`withdrawn`) | The same card gone quiet: grey, no dot, no button colour | No longer needed · See it in the Inbox |
| An item with no title (`nameless`) | Only a link under the words | See it in the Inbox |
| Speaking (`listening`) | Lilac edge and mic, a ring that grows with your voice, words in the box as you say them | Listening. Your words appear below. |
| Other leads (`leads`) | Each lead's window, last line or your draft, an unread mark | Draft: Too dark for me. |
| Loading (`loading`) | Grey lines. The box already works | |
| Unread, talk closed (`unread`) | An ink dot on Talk, and a small speech mark by the project | |

**Unread is ink, never red.** Red means something needs you; a message doesn't.
**The mic is lilac here** because Atelier is listening, which is active, not wrong. Today `mic.css` turns it red; change it there so every box matches.
**Hover, focus, pressed, disabled** are in `talk.css` for every control. Focus is the 2 px `--focus-ring`; the writing box shows it on its own edge.

## Motion (Flow, existing tokens)

| Moment | What moves |
|---|---|
| Open the sheet | It slides in `--shift-lg` and fades, `--spring-glide`. The page takes its new width at once |
| Open on the phone | The screen slides in `--shift-lg` from the right, `--spring-glide` |
| Talk about this | The picture itself flies from the page into the box, 480 ms on `--spring-glide`. This is the moment that says "this is now what we're talking about" |
| Open a picture | It flies from the thread to its place on the page, or over the phone's screen. Closing flies it back; on the phone you can also pull it down |
| Send, and an answer arriving | The whole thread rises once by what was added, `--spring-glide`; the new message fades in over `--dur-slow` |
| Working | Only the light in the window, `--dur-pulse`, opacity |
| The step changes | The new sentence rises `--shift-sm`, `--dur-base` |
| Decision made | The card turns green over `--dur-slow`; its tick pops, `--spring-snappy` |

Only `transform` and `opacity` move (the card's colour fades). With reduced motion nothing travels or breathes.

## Rules the build must keep

1. **News never disturbs writing.** An answer arriving never touches the text, the cursor, the focus or, when you've scrolled up, the scroll. Update messages in place by id; don't redraw the thread.
2. **You are "at the bottom" within 60 px.** Only then does the thread follow. While it slides up, count yourself as at the bottom, or "Latest" flashes.
3. **Drafts are kept per project** on the device: words, files and what it's about. The sample's `keep()` saves only the words; don't copy it as it is.
4. **Phone keyboard:** size the screen from `visualViewport` (`height`, `offsetTop`), not from `vh`; iOS lays the keyboard over the page. Box text is 16 px so the page never zooms. Pressing Send must not close the keyboard.
5. **Enter sends** with a physical keyboard, Shift+Enter makes a new line. On a touch screen Enter is a new line and the button sends.
6. **Back on the phone** (the arrow or the edge swipe) closes the picture first, then the conversation. Give both an entry in the history.
7. **Read out answers** in a polite live region. On the phone only the top layer can be reached: the page is `inert` behind the talk, and the talk is `inert` behind an open picture. A picture opened on the phone keeps its own screen until you close it, even when the phone is turned or the window widened past 768; a playing video carries on. Held sideways (under 500 tall) the picture takes the full height, with its name, Close and Talk about this in a 220 px column on the right. Tie `inert` to what is showing, never to the width alone, so nothing visible is ever dead. Closing the picture puts the focus back on it in the thread. Esc on the PC moves from the box to the page and leaves the sheet open.
8. **Times and words are escaped plain text.** Keep line breaks. Files show only from the view port.

## What it needs from the server

All of this is agreed with the lead and being built by the server task (x82b), so no fallbacks are needed.

| What | How the design uses it |
|---|---|
| `clientId`, made by the page and sent with each message | A repeat is the same message. "Send again" and the automatic resend reuse the same id; match the owner's messages from GET by it, so the one on screen becomes the real one instead of appearing twice |
| `lead.state`, `lead.line` | The window, the word in the head and the step. When the lead is off, use the notice's words below, not both sentences |
| `lead.since` | When the lead's **latest step** began, not the whole turn. Show it after the step ("Making the shelf lighter 3 min"). It starts again with each step, so never write "working for 3 min". `null` means unknown: show no time. Under a minute, show none either |
| Read or not | `seenAt` only says you have seen a lead's message. The lead has yours once `lead.state` turns to reading or working after it was sent. Sent while a step was already running: "Received. The lead reads it after this step." |
| `about.title`, `about.state`, `about.answer` | The card: `waiting`, `answered` or `withdrawn` |
| `asks: { [id]: { title, state, answer } }` | The same for the latest messages' items. Redraw a card from here when it changes; no new message comes |
| An item without a title | A plain link, never an empty card |
| Limits | 40 MB a file, 16 files and 20,000 characters a message. PNG, JPEG, WebP, GIF, PDF, MP4, MOV, WebM. List these types in the file picker: iPhones should then hand over a JPEG instead of a HEIC (not tested on a real one) |

## Accessibility (measured on this page)

- 30 states at 360, 390, 800, 1100 and 1440, dark, plus light at 390 and 1440. 4,814 pieces of text: the lowest contrast is 5.20 to 1 (4.5 is the bar). The label on top of a video's first frame wasn't measured.
- Every control has a name, and is at least 44×44 on the phone.
- 124 Tab stops in four states all show the focus ring.
- Not tested: a real iPhone (keyboard, edge swipe, safe areas) and a real screen reader.

## Critique log

**Round 1** (design critique, accessibility review)
- The dot for "another lead has news" sat beside this lead's name and read as its state. It is now on the arrow that opens the list.
- The phone's Inbox head had a Talk button as well as the tab. Removed.
- Times floated between messages. They now sit closer to what follows.

**Round 2** (all states side by side, both themes, measured)
- A waiting message fell to 4.17 to 1 in light. Raised from 62 % to 78 %.
- "Edit" was 23 px wide on the phone. Now 44.
- A document next to a video was squeezed into half a column. Documents get their own row.
- Send looked ready while a file was still being added. It is now visibly off.
- Speaking had only colour and an icon to show it. It now says "Listening".

**Round 3** (using it, and the recording frame by frame)
- "Latest" flashed over the decision card while an answer slid in. Rule 2 above.
- Several buttons closed the conversation by mistake; fixed, and now covered by the run-through.
- At its brightest the window lost its panes. The light stops at 60 %.

**Round 4** (independent review)
- Play did nothing on the phone when the same video was also on the page behind: two players shared one id. Play now belongs to the player you press.
- The video's controls touched both screen edges. They now sit `--space-4` in.
- Tab reached the talk hidden behind an open picture. It is now `inert`.
- Touch sizes followed the screen's width, so a tablet got 36 px controls. They now follow the finger too.
- Three states were missing once the server's answers were known: withdrawn, no title, too long.

**Round 5** (independent review)
- Turning the phone with a picture open hid the picture but left everything under it switched off. The picture now stays up, larger than it was upright. Rule 7 above.

## For the lead and the owner

- **The fifth tab on the phone** changes the tab bar everywhere. The alternative is a button in the top bar, which is full at 360 px.
- **The sheet scrolls on its own beside the page.** Two scrolls side by side, never one inside the other. Worth the owner's eye, given "no nested scrolls".
- **On a tablet held upright (768 to 1023 wide)** the sheet covers about half of the picture being discussed. Closing it shows the whole picture; on a PC-sized window nothing is covered.
- **Pointing at a spot on a picture** is left to the project board; here a message is about the whole picture.
- `atelier/DESIGN.md` isn't touched (another task has it open). It needs one line pointing here.
