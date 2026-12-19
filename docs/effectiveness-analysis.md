# How well Atelier works: what the data says, 19 Dec 2026

This covers every team task that finished from 24 Oct to 19 Dec: 1,442 tasks across 10 projects, worth $7,446 at API prices. It leaves out the lead's own bookkeeping tasks. The figures come from Atelier's own records: task cards, run logs, events, asks and lead spend. They are now saved every day (`~/.atelier/effectiveness-history.jsonl`), with one line per past week backfilled. They are read against the research in [reports/AI coding agent team workflows.md](../reports/AI%20coding%20agent%20team%20workflows.md).

The Effectiveness page shows the live figures. `atelier effectiveness` prints them, and `atelier effectiveness history` prints what has been saved.

## The headline: after about 3 tasks at once, more agents stop paying off

For each project-day, I measured how many of that team's tasks were running on average, and what came out of that day.

| Tasks running at once (average) | Project-days | Landed per day | Share that landed | Spent on work that never landed, per day |
|---|---|---|---|---|
| 1 to 1.5 | 27 | 2.5 | 86% | $4 |
| 1.5 to 2.5 | 43 | 7.0 | 86% | $6 |
| 2.5 to 3.5 | 40 | **9.5** | **84%** | $7 |
| 3.5 to 4.5 | 15 | 9.3 | 66% | $19 |
| 4.5 and up | 13 | 9.8 | 68% | $14 |

Looked at task by task, the same pattern appears. With no other teammate task running alongside, 89% landed and 11% were cancelled. With 5 or more alongside, 68% landed and 32% were cancelled.

This is what the research predicts. Teams of writers stop gaining throughput after a few agents, because errors spread and merges clash. Cursor found that flat teams collapsed to the throughput of 1 to 3 agents. Kim et al. measured errors growing 4.4 to 7.8 times faster in multi-agent setups than with a single agent.

The busiest days may also be the most rushed ones, so this is a correlation, not proof. But the throughput plateau is clear. **3 at once gets almost all of the output; 5 adds cancellations and merge fixes, not landed work.** On Ultra the tokens aren't the cost. Your review time and the merge clashes are.

## Where work is lost

- **The only way tasks failed was being cancelled.** 366 of 378 tasks that didn't land were cancelled, and nearly all by the lead. Only 12 ended with no commits. Loops almost never fail on their own: the lead stops them.
- **368 of 376 cancels gave no reason,** so replanning couldn't be told apart from work that had gone wrong. *Fixed:* leads must now say why (`atelier cancel <id> --why replanned|superseded|wrong|stale|owner|blocked`). The page has a new table, "Why work was cancelled", which also shows how many were cancelled before running a round.
- **157 cancels came before the task ran a single round,** and 92 task titles were queued two or more times. This is churn in the lead's plan: it splits work, then re-splits it. *Fixed in the lead's role:* a split you queue should be one you mean.
- **By project:**
  - voice-assistant: 584 tasks, 76% landed, $307 lost on work that never landed.
  - realmillion: 321 tasks, 61% landed, $338 lost.
  - replay: 71 tasks, 61% landed, $219 lost.
  - tuesday-visualiser: 89% landed at a typical 0.8 h per task. It is the model team.
  - coach-manager-ui: 20% landed.
- **Last week was the worst on record:** 52% landed, 124 cancels, 70 stalled loops and $398 lost on work that never landed. Most of it came from voice-assistant's big re-split and the parallel push.

## Loops, review and models

- **Rounds:** a task that ran 1 to 7 rounds landed 80 to 87% of the time. One that ran 8 or more landed 77% of the time, at about $14 each. Past about 7 rounds, extending a loop buys little. The research agrees: detect stalls early and cap restarts.
- **Review:** of landed tasks, 29% needed no review round, 47% needed one and 24% needed two or more. Review is doing real work, and the research supports keeping it. It also suggests matching review depth to risk, since validation took 37% of Factory's time.
- **Model by role:** Opus lands more, and Sonnet is cheaper per landed task.
  - builder: Opus 94% landed at $7.84 per landed task; Sonnet 66% at $3.00.
  - voice: Opus 86% at $8.71; Sonnet 67% at $3.86.
  - designer: Opus 88% at $12.09; Sonnet 80% at $3.38.
  - backend is the exception: Opus 52%, Sonnet 73%.
  - **On Ultra, with weekly room to spare, landing rate and your time matter more than API price.** That argues for Opus on builder, voice, persona and designer work. Keep Sonnet where it does as well: backend, and frontend, where both are near 65%.
- **Requests between teammates** landed 91% of the time at $1.91 each, against 73% at $5.27 for planned tasks. Small, specific asks work well. Peer messages are few (97 in all), and none caused a visible problem.

## You and the lead

- **Asks:** you get 1.3 to 1.8 asks per landed task, and answer in a typical 7 to 24 minutes. 137 "needs you" events were review calls and 56 were merge fixes the team asked you to sort out. Merge fixes are a symptom of too many writers at once.
- **The lead takes 28 to 42% of all spend.** The research's top recommendation still applies: keep the lead's memory in files and restart it fresh. Atelier already does this, and lead restarts (12 to 98 a week) are the visible cost.
- **The auditor has gone quiet.** It confirmed 33 drift findings in the week of 24 Oct and almost none since. It runs only when started by hand, and has run twice since 1 Nov. The research rates a plan-blind auditor as untested but promising, so as things stand it isn't being tested at all.
- **Flagged test changes rose from 32 to 168 a week.** That's the alarm the research warns about: agents editing tests in order to pass them. It's worth a look at which of these were real fixes.
- **Failed pushes:** 231 were caused by local and GitHub main both moving, and 229 by GitHub not answering. The first are mostly from parallel teams landing at once.

## Changes made today

1. Effectiveness figures are saved daily, with past weeks backfilled. The page says how many lines are saved and since when.
2. Leads must say why they cancel a task, and the page breaks cancels down by reason.
3. Plan pacing runs on the week alone: work is held only while the week is ahead of an even pace. There is no 5-hour line.

## Recommended next (your call)

1. **Set the busy teams to 3 tasks at once, not 5.** On this data, 3 keeps the output and cuts cancellations, merge fixes and test churn.
2. **Opus for builder, voice, persona and designer roles,** since the weekly limit has room. Expect landing to rise from about 70% to about 90% on those roles.
3. **Run the auditor weekly** on the projects that land the most work (voice-assistant, tuesday-visualiser, realmillion).
4. **Look into the flagged test changes** on voice-assistant and realmillion. Check whether tests are being changed to pass.
5. **Look again in two weeks,** once cancel reasons are recorded. "Why work was cancelled" will show whether the churn is replanning (lead behaviour) or work going wrong (task size and briefs).
