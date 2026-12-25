# How Atelier can draw each project's parts and links by itself (research, 26 Dec 2026)

Decides how the live project map (round 8 brief, Task 1) gets its data.

"Measured here" means I ran it on the real voice project, reading only. "Published" means someone else's result. "My inference" means judgement, not a measurement.

## Recommendation

**Let the code state the facts, let an AI name them once, and keep the names still.**

1. **Parts.** Atelier keeps a small list per project in its own folder (never in the project): each part's plain name and which folders and files belong to it. An AI drafts it from an outline of the code. After that it is fixed, so the map does not rearrange itself.
2. **Links.** Atelier reads the import lines itself (which file uses which), with no add-ons. The map draws only the strongest 15 to 18. A link the AI believes in but the code does not show is drawn differently, as "not confirmed".
3. **Who is working where.** Use each task's `files:` list. While the task runs, the files it has actually changed take over.
4. **Keeping it true.** Rescan when the team's branch moves (no AI, a few seconds). A new folder shows as "not placed yet" until one small AI call places it, without renaming anything else. A link whose code is gone disappears.
5. **The lead** has nothing to keep up. A name or grouping they or you correct once is never overwritten.

**Use rather than build:** the task cards, git, the folder layout, and the Claude access the teams already use. **Truly new work:** a small import reader (my test version is about 100 lines for Python and JavaScript), the stored part list, the placement rule and the "what's new" rule.

**Confidence:** high for placing tasks on parts and for keeping parts current in Python and JavaScript. Medium for the AI's grouping. **Low for the AI's sentences about what passes between parts**: I checked that the code links those parts, not that each sentence is true.

**Two things the design must handle** (both measured here):

- **Read the team's branch, not the folder on disk.** The voice project's checked-out folder is 3,706 commits behind the branch the agents build on: 107 Python files there, 833 on the team's branch. A map of the folder would be a map of an old project.
- **Raw import links are a web of crossings.** Between 12 parts, the code links 40 to 45 of the 66 possible pairs. The 15 to 18 strongest pairs carry 80% of the imports, so draw those and show the rest when a part is opened.

## The best that exists

No published system recovers a large project's architecture reliably and keeps it true unaided (my reading of the sources below). The strongest results:

| What | Who and when | Result | Limit |
|---|---|---|---|
| Grouping files into parts (classic methods) | [9-project comparison](https://arxiv.org/html/2311.04643), Nov 2023 | Similarity to an expert's grouping: 61 of 100 for the best, 25 to 47 for older methods | Java and C++ |
| Same, then tidied by an AI | [Refinement study](https://arxiv.org/html/2607.23774), Jul 2026 | Raised from 0.39 to 0.67 on average, 9 projects | Some answers may be in the AI's training data |
| Placing files into parts that are already named | [Mapping study](https://arxiv.org/abs/2610.41628), Oct 2026 | A plain folder rule: median 89 to 100% right on 10 systems | Placing, not discovering |
| AI-drawn architecture diagrams | [ArchAgent](https://arxiv.org/html/2601.13007), Jan 2026 | 30 engineers scored it 0.97, against 0.86 for DeepWiki | Authors judging their own tool |
| AI-written project wikis | [CodeWiki](https://arxiv.org/html/2510.24428), v6 Apr 2026 | 68.8% quality, DeepWiki 64.1% | Scores writing, not whether links are right; judged by AI |
| Python call links without running code | [PyCG](https://ar5iv.labs.arxiv.org/html/2103.00587), 2021 | 99% of links found are real, 70% of real ones found | Calls, which are harder than imports |
| AI tracing who calls what | [RepoReasoner](https://arxiv.org/html/2607.25996), Jul 2026 | Never found more than 56% of real call links | Precision ranged widely, 20% to 95% |
| Products that do this today | [Google Code Wiki](https://developers.googleblog.com/introducing-code-wiki-accelerating-your-code-understanding/) (Nov 2025), [DeepWiki](https://docs.devin.ai/work-with-devin/deepwiki) | Redraw diagrams from the code | Online services; your code leaves the PC. Google's was public projects only |

The pattern (my inference): trustworthy systems take links from the code and use AI for names and summaries. AI alone states mostly right links and misses many.

## Options compared

### What I tried

**A test reader for imports** (plain Node, no add-ons), on the voice project's team branch:

- **Right:** 11,799 import statements read from 846 Python files, identical to what Python's own parser reads. None missed, none invented. Under 5 seconds for 855 code files, including reading them from git.
- **Right:** on Atelier itself (JavaScript) it took 0.4 s and found 636 links against 635 import lines a text search sees. That is a sanity check, not an independent one.
- **Wrong or weak:** imports do not show what travels over the network. The voice project's cloud speech server has no import link to the app that calls it. Some real imports are test tooling, not product flow (the reply code loads a replay checker). Folders alone give about 20 folders plus 25 loose files as "parts", and on Atelier one folder, `lib/`, holds 54 of 56 files.

**An AI-written map**, three separate runs (two mid-size model, one small), each given only an outline: file paths, each file's first description line and the folder link counts.

| | Run 1 | Run 2 | Run 3 (small model) |
|---|---|---|---|
| Product files placed (of 335) | all, none twice | all, none twice | all, none twice |
| Links drawn | 17 | 18 | 18 |
| Code links them in the drawn direction | 13 | 14 | 18 |
| Only in the other direction | 3 | 2 | 0 |
| No import behind it | 1 | 2 | 0 |
| Of the 10 strongest code links, drawn | 7 | 6 | 7 |

- **Right:** 12 parts with names you would use ("Her ears (hearing you)", "Her voice"), in about 25 seconds and about 56,000 tokens a run, including the agent's own overhead. The links with no import were ones to the cloud servers and one to the tools, all marked unsure by the AI itself.
- **Wrong:** the runs disagree. On which files belong together they agree only 78 to 83% (a standard pair-matching score, 100% being identical). Regenerating from scratch would visibly move things. One run had a file rule that matched nothing. The small model copied import links into the map, including test tooling, as if they were product flow.

**Placing tasks**, from the cards:

- 627 of 706 non-lead voice tasks (89%) list `files:`.
- On 224 merged tasks where I could recover what changed: **99% of the folders edited had been listed**, 80% of listed folders were edited, and 78% matched exactly. The typical (median) task edited one product folder.
- The high first number is partly by design, since Atelier blocks writes outside the list. So the list is a safe "may touch", and the live changed files give "is touching".
- 48 more merged tasks changed only tests or documents. The map needs a place for them.

**How fast the voice project changes** (same reader on older commits; parts here are folders and loose top-level files):

| Since | Commits | New parts | New folder-to-folder links |
|---|---|---|---|
| 1 day | 77 | 0 | 2 |
| 1 week | 872 | 5 | 7 |
| 4 weeks | 3,034 | 9 | 11 |
| 8 weeks | 5,547 | 20 | 47 |

Of 127 source files added in 4 weeks, 68 (54%) landed in a folder that already existed, so the folder rule places them. The other 59 needed a new naming decision.

**The hand-kept documents.** The voice project's main architecture file was last changed on 28 Oct, 5,596 commits ago, and mentions 8 of 19 source folders by path. Its second one is fresher (23 Dec, 180 commits ago) and mentions 4. This is a rough text match, since a document can describe a folder without naming it.

### Side by side

| | Folders + task files only | Import analysis | Architecture file in the repo | AI map, redrawn on changes | **Mix (recommended)** |
|---|---|---|---|---|---|
| Accuracy on a big project | Placement very good; no links, poor grouping | Python imports exact; misses network and process links | Only as good as its last edit | Good names; links partly missing; varies run to run | Facts from code, names from AI |
| How it goes stale | It can't, but new folders are unnamed | It can't for imports | Silently | Between redraws | New things show as "not placed" |
| How you notice | Not needed | Not needed | A separate checker would have to be built | Compare with the code | Built in |
| AI cost per refresh | none | none | agent tokens on every change | about 56k tokens | none, plus one small call for new folders |
| Speed | instant | seconds | n/a | about 25 s | seconds |
| Languages | all | Python and JS tested; others need their own reader | all | all | all for parts and tasks; links where a reader exists |
| Works offline | yes | yes | yes | no | yes; only naming waits |
| Writes to the project | no | no | **yes** | no | no |
| Lead's work | group everything | group everything | keep the file up | check redraws | nothing required; may correct |

**Off-the-shelf import tools** ([dependency-cruiser](https://registry.npmjs.org/dependency-cruiser/latest) for JavaScript, needs Node 22 or later; [grimp](https://grimp.readthedocs.io/en/stable/usage.html) for Python) are mature, but each is an added dependency, which the constraints rule out. [stack-graphs](https://github.com/github/stack-graphs) was archived in Sep 2025.

**Architecture-as-code** ([LikeC4](https://likec4.dev/), Structurizr) draws well from a file people write. LikeC4's pages that I read describe no check of that file against source code. It would need installing and a file in each project.

**Other project types.** Your other projects include TypeScript (ordinary TypeScript import styles were **not** tested), and one in Rust and Dart, which would get parts and tasks but no links until a reader is written. I found no tracked 3D files to test. For Blender, [Blender Asset Tracer](https://pypi.org/pypi/blender-asset-tracer/json) can list which files a scene uses, but it is an added Python tool; start with folders and task files.

**What would change the recommendation**

- If even a code outline must not go to Claude: drop the AI call and let each lead name parts once. Everything else holds. (I treated Claude, which already writes these projects, as not an "outside service". The AI test sent it the outline described above.)
- If the owner finds the AI's "what passes" sentences often wrong: show links without sentences, or have the lead write the dozen or so once.
- If a project's parts talk mostly over the network (many small services): imports will look empty, and the AI or lead must declare links.

## What failed

- **Hand-kept documents drift and agents believe them.** In 40 built test projects, [agents followed the out-of-date instruction file over the code 90% of the time](https://arxiv.org/abs/2610.30571) (Oct 2026); one added sentence largely fixed it. Across 3,346 projects, [18% of dependency rules in agent instruction files were already broken the day they were written](https://arxiv.org/abs/2611.29916) (Nov 2026). This argues against "agents keep an architecture file updated".
- **Overview files do not help agents work.** [Context files generally did not raise task success and added over 20% cost](https://arxiv.org/abs/2602.11988) (rev. Sep 2026). The map is for you; don't feed it to every agent.
- **Redrawing from scratch.** An older clustering method [changed its answer after a one-letter comment edit](https://ar5iv.labs.arxiv.org/html/1901.07700) (2019), and my AI runs disagreed too. Pin the grouping.
- **Imports mistaken for data flow.** An import says "uses", not "sends". Arrows need care, and test tooling must be left out.
- **Traps I hit or nearly hit:** reading the stale checked-out folder; counting sync merges as task work (my first placement figure, 43%, was wrong for that reason); a running task's worktree shows files changed by test runs, so live placement must ignore data and generated files.

## What's still unknown

| Unknown | Cheapest way to settle it |
|---|---|
| Are the AI's link sentences true? | The voice lead or you read the 18 lines once (about 10 minutes) and mark wrong ones |
| Would you group the voice project this way? | Show the drafted 12 parts in the designer's sample and ask |
| Live "is touching" placement: not tested end to end | On the next running tasks, compare changed files (the task's own commits and uncommitted files) with its list |
| Whether adding one new folder keeps old names and groups steady | Give the AI the fixed list plus only the new folders, 10 times, and count changes |
| TypeScript, Rust, Dart and 3D links | Run the reader on the TypeScript project against its own compiler's list before promising links there |
| How well network and process links can be found by plain text rules | My narrow rules found none beyond imports; try matching server addresses to the code that serves them. A [2024 study on Java services](https://arxiv.org/html/2412.08352v1) found the best tool caught 83% of connections |
| Placement figure covers only tasks that merged the team branch before landing | Recompute if the runner records changed files on each card, which would also make this cheap forever |
| Speed on every change | Cache per file so only changed files are re-read, and run outside the dashboard's request path (R-4). Not built or timed |

The test scripts are in this task's run folder (`scan.mjs`, `eval.mjs`, `check.mjs`, `more.mjs`, `truth.py`); none of the project's code is copied into this report.

## Sources

Figures from web pages were read through a summarising fetcher; I had a second pass re-check the main paper figures. Primary sources first.

1. https://arxiv.org/html/2607.23774 (26 Jul 2026): AI refinement of recovered architectures, 0.39 to 0.67.
2. https://arxiv.org/abs/2610.41628 (30 Oct 2026): folder rule places files into known parts, median 89 to 100%.
3. https://arxiv.org/html/2311.04643 (Nov 2023): classic recovery methods score 25 to 61 of 100.
4. https://arxiv.org/html/2601.13007 (19 Jan 2026): AI diagrams, ArchAgent against DeepWiki.
5. https://arxiv.org/html/2510.24428 (v6, 4 Apr 2026): benchmark of AI-written wikis.
6. https://arxiv.org/html/2607.25996 (28 Jul 2026): AI finds at most 56% of call links.
7. https://arxiv.org/abs/2611.29916 (23 Nov 2026): context-file claims checked against code.
8. https://arxiv.org/abs/2610.30571 (22 Oct 2026): agents follow stale instruction files.
9. https://arxiv.org/abs/2602.11988 (Feb, rev. Sep 2026): context files did not raise success.
10. https://ar5iv.labs.arxiv.org/html/2103.00587 (ICSE 2021): PyCG precision and recall for Python.
11. https://arxiv.org/html/2412.08352v1 (2024): finding network connections in Java services.
12. https://ar5iv.labs.arxiv.org/html/1901.07700 (2019): unstable clustering results.
13. https://www.cs.ubc.ca/~murphy/papers/rm/fse95.html (1995): "reflexion models", a named model checked against code, the idea behind the recommended mix.
14. https://developers.googleblog.com/introducing-code-wiki-accelerating-your-code-understanding/ (13 Nov 2025): Google's self-updating code wiki.
15. https://docs.devin.ai/work-with-devin/deepwiki (read 26 Dec 2026): DeepWiki, steered by a file in the project.
16. https://likec4.dev/ (read 26 Dec 2026): architecture written as code.
17. https://registry.npmjs.org/dependency-cruiser/latest (8 Dec 2026): needs Node 22 or later.
18. https://grimp.readthedocs.io/en/stable/usage.html (read 26 Dec 2026): Python import graphs.
19. https://github.com/github/stack-graphs (archived 9 Sep 2025).
20. https://pypi.org/pypi/blender-asset-tracer/json (2026 releases): Blender file dependencies.

Not loaded or not verified: Blender's own project site refused the request; two Springer pages on stale documentation did not load; I found no independent check of DeepWiki's or Code Wiki's diagram links, and no study of how fast an AI-drawn map goes stale.
