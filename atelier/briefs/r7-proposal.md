# Round 7 proposal (ready to send, 23 Dec)

Waits for the "drop a line" fix: `checklist propose` brings back C-27, C-29, C-31, C-35, which the owner dropped for
good (A-70). Once it lands, drop those four with the owner's words "Drop them for good" and send this.

Goal: No agent on my PC can act as me, in any project, and Atelier stops doing work I didn't ask for

Items:
1. All my agents run under their own Windows account, in every project, and their work still starts and finishes
2. When an agent wants to change a project's team or settings, it waits for my Accept or Decline in the Inbox
3. A task I cancel stays cancelled, and a waiting task starts only when what it needs is finished
4. My saved devices list shows only my own devices, and ones nobody uses drop off by themselves
5. A lead no longer wakes up for its own messages, so less of my plan goes on nothing

By 2026-12-29, finish 2026-12-30, cost $60, research atelier/research/owner-action-protection.md

Why:
Your first rule is that no agent can act as you, and today that isn't true. The agents' own account was built, but you
switched it off on 21 Dec because Tuesday's tasks couldn't start with it on. An earlier finding about this was marked
fixed; it isn't fixed today. One cause has been repaired since. I don't yet know if it was the only one, so the first
step is finding out, on a copy, without touching your live projects. You then switch it on once, in Settings, after
full speed ends, and I show you real tasks working in each active project. The other lines come from faults seen this
week: a task you cancelled ran again; 34 of your 38 saved devices were our own test runs; and leads kept waking for
their own replies. No new research: last round's report still answers how to protect your decisions. Price: about $25
for the first line, $20 for the other four, $15 for my own time. Round 6 was priced at $80 and planned at about $120
in the end, because fixes were added on the way. Left for later: wording fixes and tests that sometimes fail by chance.
An independent check at the end is about $12 more; just say so.

## What I know for line 1
- config.json has no agentAccount, so agents run as the owner (AC-24 not met; F-25 was marked fixed on 20 Dec 18:04Z).
- Switched off by the owner 20 Dec 17:34Z and 17:47Z, after voice-assistant A-747 and tuesday-opt-visual A-35.
- A-35's cause (MCP settings copy) was fixed in 0a95e06, notes and lessons in ec6b08f, landing from clones in 4a622fb,
  f8996cf and 71ccc15. Voice-assistant's own cause is not on record: read its A-747 and its tasks' run logs first.
- 8tzk also hit "detected dubious ownership" when its leftover work was saved at cancel. Design: docs/agent-account-design.md.
- Line 2 is az8t (accept or decline in run-changes.json, with assertOwner and Face ID).
