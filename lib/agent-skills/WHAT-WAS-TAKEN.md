# Addy Osmani's skills: what Atelier took

A "skill" is a written way of working that an agent reads when the job calls for it. The pack has 26. Atelier's agents got 7, cut to fit. You can have all 26 in your own Claude Code.

## What was taken, and for whom

| What it helps with | Who gets it |
|---|---|
| Finding the real cause of a bug | builder, backend, systems, frontend, gameplay, voice, cognition, ML |
| Writing the test before the code | builder, backend, systems, voice, cognition |
| Designing how parts talk to each other | backend |
| Keeping code secure | backend, systems, reviewer |
| What to look for in a review | reviewer |
| Making screens usable by everyone | designer, frontend |
| Making slow things fast, by measuring | frontend, gameplay |

Leads, auditors, researchers, game designers and personas get none.

## What was changed

- Nothing tells an agent to stop and ask a person, or to download or install anything. Agents use their usual way of asking.
- Your rulings, their job description and their task always win.
- The review one was rewritten much shorter, because most of it repeated or clashed with how our reviewer already judges work.
- The one about screens for everyone was rewritten: it relied on downloaded checking tools, so agents now check in their own hidden browser.

## What was left out, and why

| Left out | Why |
|---|---|
| Planning, specs, interviewing, refining ideas, small steps | Atelier's briefs and leads already do this; a second way would contradict it |
| Git habits, automatic builds, releasing, retiring old code | Atelier commits and ships its own way, and agents never release |
| Writing docs, simplifying code, second-guessing, quality gates | Already covered by the role descriptions and the review step |
| Managing what an agent reads, choosing which skill to use | Atelier decides this itself |
| Screen building, browser tools, checking sources, monitoring | Overlaps tools agents already have, or needs ones they don't. Can be added later if wanted |
| Its five ready-made reviewers and its commands | Atelier has its own reviewer and auditor |

## Cost

The size of what an agent carries on each turn did not measurably change. A skill costs extra only when an agent opens it: about 1,000 to 4,000 tokens, once in that round.

## On your own PC

One approval installs the whole pack for you. Atelier's agents and leads start with it switched off, even though it is on for you. Nothing in it runs by itself. Its publisher pins no version, so you get whatever is newest that day; the installer tells you if that differs from what was reviewed, and removes it again if it would run anything by itself.

A few of its skills do tell Claude to download and run small checking tools. In your own sessions Claude Code's usual permission questions still apply.
