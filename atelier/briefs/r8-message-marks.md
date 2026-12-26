# A lead's message stands out, and new things pulse briefly

## The owner's words (26 Dec 2026)
"also for notifications like in inbox the red stand outs good but maybe a message/text from the leads should stand out too. like just not red but maybe pulsing for that and the red notifs? or just notifications in general?"

## What to build
1. **An unread message from a lead has its own mark**, wherever the owner might be: the way into the conversation (sidebar, rail, phone bar or button), the project it is from, and the browser tab's title, as the red count has today. A small speech bubble with the number of unread messages, in the brightest neutral of the theme (light on dark, dark on light). Not red (needs you), not lilac (someone is working), not green (done).
2. **It goes away when the message has been seen** in the conversation, on any of the owner's devices. The store already keeps "seen" marks (lib/chat.mjs); use them, don't invent a second memory.
3. **A brief pulse when something new arrives:** the red Inbox mark and the message mark each send out a soft ring in their own colour, three times, then hold still and stay lit. Only when the number goes up while the app is open, or once on opening if something came since the last visit. Never on a refresh or when switching screens.
4. **Everything else stays quiet:** plain updates and news keep today's grey count and never pulse.

Lead's assumption, told to the owner: a pulse that never stops would nag, and the charter asks for calm, so it is three rings and then a steady mark.

## Rules
- Use the tokens in atelier/DESIGN.md (`--dur-pulse`, the live dot's ring) and the existing badge classes; no new colours. The mark never changes the size of what holds it, so nothing moves (C-56).
- Reduced motion: no pulse, only the mark. Screen readers hear "2 unread messages from your leads", once.
- If the red count and the message mark stand side by side, they must be told apart by shape too, not only by colour.
- Both come from the same summary the other numbers use (one source of numbers); lib/dashboard.mjs may add the unread count to it, read only.

## Done means
- A test in test/ui-chat.test.mjs: a lead's message raises the mark, seeing it clears it, a refresh doesn't pulse again, an update doesn't pulse.
- On a throwaway dashboard with made-up messages: screenshots at 1440 and 390, dark and light, with a message, with a red item, with both and with neither; one short recording of a message arriving and being read.
- One headless browser at a time; never a window on the owner's screen; never write to the real ~/.atelier.

## Out of scope
Phone push notifications, sounds, the Inbox items themselves, any other screen's look.
