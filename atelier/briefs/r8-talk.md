# Round 8 brief: talk with a project's lead inside Atelier (C-49)

## The owner's words (26 Dec 2026)
"The constraint with using Atelier is actually communicating with you, Lead. I've been doing that through the Claude desktop app but I should be able to do it all through the Atelier app (on top of the interface, the images, and all the documents that are provided and that we're working on together). This is not limited to just the Tuesday app ... I want you to draft up what that's going to look like and start implementing it right away."

## What it must feel like
One continuous conversation per project, on PC and phone, that feels like talking to someone: your message appears at once, you can see it was received and that the lead is reading or working, and the answer arrives by itself. Pictures, documents and the thing being discussed can be open beside it. Nothing said in it has to be cleared from the Inbox.

## What exists (checked 26 Dec)
- The owner can write a note (`lead-note` action, `asks.note`), shown as separate threads in the Messages tab. No attachments from the owner.
- `atelier watch` picks a note up within about 2 seconds and wakes an idle lead. Mid-turn, it waits for the turn.
- The reminders at session start and stop cut the owner's words to 160 to 200 characters and miss follow-ups on a thread.
- A lead's reply to a note goes to the Inbox and needs "Got it".
- The page asks for news every 15 seconds and stops while a text field has focus, so a reply never appears while the owner types.
- The page can already say what a lead is doing (`lib/lead-activity.mjs`), show media safely from the view port, show documents, and take speech.

## The shape (this is the contract for all three tasks)
- **Store:** a new `lib/chat.mjs`, one append-only conversation per project beside its other records: `{ id, at, from: 'owner' | 'lead', text, files: [{ name, caption }], about?: { kind: 'ask' | 'task' | 'doc' | 'picture', id }, seenAt? }`. The full text is kept, never cut. Old threads stay where they are.
- **GET `/api/chat?project=<alias>&after=<id>`** returns `{ messages, lead: { state: 'reading' | 'working' | 'idle' | 'off', line }, more }`: only messages after that id, newest page first when there is no id. Cheap enough to ask every 2 seconds while the conversation is open, and answered from files directly, not from the 15-second overview.
- **POST `/api/action` `{ action: 'chat', project, text, files, about }`** sends a message as the owner, with the same session and header checks as `lead-note`. No Face ID.
- **POST `/api/chat-file?project=<alias>&name=<file>`** takes one picture, PDF or short video as raw bytes, with a size limit, a checked type and a safe name, and returns the stored name. Files are shown only from the view port, like every other attachment.
- **The lead answers with `atelier say <project> "<text>" [--attach "a.png=caption | ..."] [--about A-12]`.** It never makes an Inbox item. Decisions still go through `atelier ask`, and the conversation shows such an item as a card that opens it.
- **Unread:** the overview carries a count per project of lead messages the owner hasn't seen, for a quiet mark. It never counts as "needs you".

### Added to the contract, 26 Dec (request b4q4 from the designer; the lead said yes to all three)
1. **No message is ever posted twice.** The chat POST accepts an optional `clientId` made by the page (checked: short, plain characters). A repeat of the same `clientId` in the same project returns the message already stored: no second copy, no second wake. GET returns `clientId` on the owner's messages.
2. **`lead.since`** on GET `/api/chat`: when the lead's latest step began (`since` in `lib/lead-activity.mjs`), or null when unknown. It is the time of the latest step, not of the whole turn, so word it that way on screen.
3. **The decision card matches the Inbox.** A message with `about.kind: 'ask'` also returns `about.title`, `about.state` (`waiting` | `answered` | `withdrawn`) and `about.answer`, read from the item each time and never copied into the store. Only items of the same project; an unknown one returns no title and the page shows a plain link. An answered item can change without a new message, so the page refreshes the cards it shows: GET also returns `asks: { [id]: { title, state, answer } }` for the asks among the project's latest messages, whatever `after` is.

## Task 1: the server side (backend)
- Build the store, endpoints, `say` command and unread count above.
- A chat message wakes the lead as fast as an owner note does, with its **whole text**, the paths of any files it can open, and the exact command to answer with. Several messages sent quickly arrive together.
- The start and stop reminders list every owner message not yet answered, whole. A lead that is restarted or was off still gets them all. A dashboard message counts as the owner being in conversation, so the lead isn't restarted fresh in the middle of it (the guard for typing in the session, `lib/lead-activity.mjs`).
- If the lead isn't running, say so plainly in `lead.state`; the message is kept.
- Works for leads under the agents' own Windows account: `say` goes through `lib/ingest.mjs`, the conversation and the owner's files reach the agents' view, and a new message is published at once, not at the next minute's pass. A survey found no caller of `ingestRun` or `sweep` in lib or bin: check that first and report what you find.
- Security: only the dashboard acting for the owner can write a message `from: 'owner'`; an agent can never post as the owner, mark something seen, or read another project's conversation. Text is stored raw and escaped when shown.
- Tests for all of it, with a timing: message sent to watch woken, under 5 seconds.

## Task 2: how it looks (designer), at the same time
- Draw it on PC and phone, dark first, light checked, in our own look (DESIGN.md, TASTE.md), as a working page with sample messages:
  - **PC:** the conversation as a side panel that can stay open on any screen of a project, so the picture, document, Inbox item or (later) board stays visible beside it. Also a full view.
  - **Phone:** a full screen that is one tap from the project and the Inbox; the keyboard never covers the box and never zooms the page; the attached picture or document opens over it and closes back to the same spot.
  - Talking about something: a "Talk about this" action on a picture, document or Inbox item that puts it in the conversation.
  - Every state: sending, received, reading, working (what on), answered, lead off, connection lost, message not sent with a way to resend, an empty first conversation, a long one, pictures and video in both directions, a decision card, speech to text.
  - Moving between projects' leads without losing a half-written message.
- References first (public pages only), then two critique rounds (R-1). One headless browser at a time; the PC is short of memory.
- No product code. Hand-off in atelier/design/talk/README.md, with captioned screenshots and a short recording. The owner sees it as soon as it is ready, while the build goes on.

## Task 3: the screens (frontend), after tasks 1 and 2
- **The owner tried the design (26 Dec): "I like the chat interface."** Build it as drawn. "Make sure we don't lose some of the interface that we do have right now, such as tasks, outcomes, docs, settings, and overview": every project page and tab stays as it is and stays easy to reach; the conversation is added beside them. Tidying those pages is separate work.
- Build the design on the endpoints above, in `dashboard/`. It replaces the "Write to a lead" dialog and the compose box in Messages; earlier threads stay readable.
- While the conversation is open it asks for news every 2 seconds, also while the owner types, without moving the text box, losing the draft or jumping the scroll. It goes quiet when the page is hidden.
- Fast on a long conversation (R-4). Keyboard, screen reader and 44 px taps.
- Proof: the real dashboard on a spare port with a throwaway home, a scripted lead answering through `atelier say`, and a recording of a whole exchange with a picture each way, on PC and at phone size.

## Out of scope
Showing the lead's private working text, calls or voice replies, changing how decisions are made in the Inbox, phone push notifications, the project board.
