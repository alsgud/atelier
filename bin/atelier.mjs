#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { HOME, PKG, paths, ensureHome, config, readJson, writeJson, renameRetry, assertNotCopy, copiedHome, resolveRepo, repoAlias, runDir, agentRunFolder, AGENT, AGENT_HOME, assertMayServe } from '../lib/home.mjs';
import * as cards from '../lib/card.mjs';
import * as events from '../lib/events.mjs';
import * as limits from '../lib/limits.mjs';
import * as gitx from '../lib/git.mjs';
import { tick, isLeadProcess, LEAD_NOT_OPENED, LEAD_NOT_TRUSTED, LEAD_WAITS_FOR_TRUST, folderTrusted, giveUpLead, leadBegan, leadCouldntStart, leadNotTrusted, tellOwnerOfLead } from '../lib/tick.mjs';
import { run, alive, atelierEnv, spawnDetached, runCheck, runEnv, runnerPid, stopRunner, recordAnswer } from '../lib/runner.mjs';
import * as budget from '../lib/budget.mjs';
import * as toolkit from '../lib/toolkit.mjs';
import * as projenv from '../lib/projenv.mjs';
import * as project from '../lib/project.mjs';
import * as guard from '../lib/guard.mjs';
import * as decisions from '../lib/decisions.mjs';
import * as owner from '../lib/owner.mjs';
import * as auditor from '../lib/auditor.mjs';
import * as messages from '../lib/messages.mjs';
import * as asks from '../lib/asks.mjs';
import * as chat from '../lib/chat.mjs';
import { ingestRun, readPlain, setArea, sendChanged } from '../lib/ingest.mjs';
import * as notes from '../lib/picture-notes.mjs';
import { areaList } from '../lib/view.mjs';
import { pictureFile } from '../lib/project-map.mjs';
import * as checklist from '../lib/checklist.mjs';
import * as passcache from '../lib/passcache.mjs';
import { failedLine, failedOr } from '../lib/failed-tests.mjs';
import * as journal from '../lib/journal.mjs';
import * as tidy from '../lib/tidy.mjs';
import * as ledger from '../lib/ledger.mjs';
import * as capacity from '../lib/capacity.mjs';
import * as models from '../lib/models.mjs';
import * as metrics from '../lib/metrics.mjs';
import * as inbox from '../lib/inbox.mjs';
import * as agentgit from '../lib/agentgit.mjs';
import * as agentcli from '../lib/agentcli.mjs';
import * as leadChats from '../lib/lead-chats.mjs';
import { spawnAgent, agentSetup } from '../lib/bridge.mjs';
import { settled } from '../lib/lead-activity.mjs';

const HELP = `atelier — task cards, Ralph loops and a phone-driven foreman for Claude Code

  atelier init                         create ~/.atelier and the foreman folder
  atelier repo add <alias> <path>      register a repo under a short name
  atelier repo list
  atelier add <repo> "<title>" --check "<cmd>" [--goal "..."] [--iterations N] [--hours H]
           [--role R] [--phase design|contracts] [--autonomy pr|branch] [--where local|cloud]
           [--model M] [--effort E] [--priority 1-5] [--base main] [--hold]
  atelier list [--all] [--json]        the board (done tasks hidden unless --all)
  atelier board [project]              tasks grouped by role

 projects and teams (v2)
  atelier project init <alias> [--roster team|pair|game] [--trust strict|standard|loose]
  atelier project status <alias>
  atelier project role add <alias> <role> [--owns "glob,glob"] | role remove <alias> <role>
  atelier project trust <alias> strict|standard|loose
  atelier project model <alias> [<model>|off] [--effort high] [--round-min 120]   one model for the team (not the lead)
  atelier project lead-model <alias> [<model>|off]   the lead's model for this project (off: the default)
  atelier project parallel <alias> [<n>|off]   how many of its tasks run at once
  atelier project autonomy <alias> pr|merge|branch   pr (default): draft PRs · merge: push reviewed work to main
  atelier roles                        list role templates
  atelier gate <alias> <brief|spec|design|contracts> approve|skip|reopen --quote "<owner's words>" [--merge <task> --commit <the commit you reviewed>]
  atelier approve <id> [--check "<cmd>"]   planned/requested → queued
  atelier close <id> "<note>"          mark a request for the lead handled (resumes tasks waiting on it)
  atelier request --to <role> "<what>" [--from <id>]   file a request card (agents: --from is automatic)
  atelier overrule <alias> "<proposal → what the owner wanted>"
  atelier verify research <report.md>  done-check for a researcher's report
  atelier verify design|contracts      done-checks for planning tasks (run in the repo/worktree)
  atelier watch <alias>             wait for owner decisions and task changes (the lead runs it with --once in the background)
  atelier ask <alias> approval|question|feedback|update "<title>" [--body ..] [--attach f,..] [--task id] [--plans id,id] [--lines C-n]   the lead writes to the owner's Inbox
  atelier say <alias> "<text>" | --text-file f [--attach "a.png=caption | ..."] [--about A-12]   the lead answers the owner in their conversation (never an Inbox item)
  atelier area <alias> [<area> [--line "seven words at most"] [--current <picture id>]]   the map's areas; the lead sets them ("auto": Atelier's own)
  atelier note <alias> [show N-n | working N-n <task> | changed N-n <picture> [--text "what changed"]]   the owner's notes on pictures
  atelier app [install|remove]         Atelier as its own app on this PC (Start menu and desktop)
  atelier checklist <alias> [propose|ready|add|move|drop|withdraw]   the current round: what's on it and how far along
  atelier asks <alias> [--all]         the lead's threads with the owner and their answers
  atelier idle hold|release|show <alias> [--until YYYY-MM-DD --ask A-n]   quiet the idle alarm for a wait the owner agreed to
  atelier lead <alias>                 start the project's lead session with Remote Control
  atelier guard                        (PreToolUse hook: enforces role ownership and frozen docs)

  atelier show <id>                    card, recent progress, open questions, last check
  atelier digest [--json]              phone-sized summary of everything (--json: what waits on you, as the Inbox has it)
  atelier mcp [--port N] [--url U]     read-only MCP server on stdio for Tuesday (docs/mcp.md)
  atelier tick                         reconcile and start queued tasks
  atelier answer <id> "<text>"         answer the agent's question and requeue it
  atelier extend <id> [--iterations N] [--hours H]   more budget, requeue
  atelier stop <id> | resume <id> | retry <id> | cancel <id>
  atelier clean <id>                   remove a finished task's worktree (branch stays)
  atelier setup agent-account [--dry-run] [--remove]   the agents' own Windows account, once, from an administrator PowerShell (docs/agent-account.md)
  atelier tidy [--all] [--dry-run]     remove landed tasks' worktrees and branches (here and on GitHub); --all includes the backlog
  atelier events [--unseen] [--mark] [--since MIN]
  atelier effectiveness [save|history] [--project a]   how well the system works, week by week (saved daily)
  atelier cancel <id> --why replanned|superseded|wrong|stale|owner|blocked [--note ".."]   (the lead must say why)
  atelier limits [on|off|weekly]       last known plan usage; on/off: whether Atelier holds work for the plan; weekly: pace on the week alone
  atelier cloud <id>                   print the prompt to start this task as a cloud session
  atelier open                         open the dashboard (starts it if needed)
  atelier new <name> [--roster team|pair|game] [--ship merge|pr] [--no-github]   create a project from scratch
  atelier dashboard [--lan] [--port N] run the dashboard server (also on Tailscale when connected; --lan: whole home Wi-Fi)
  atelier foreman                      start the foreman session with Remote Control
  atelier statusline                   (status line command; records plan limits)
  atelier stt [setup]                  speech for the dashboard's mic buttons (Parakeet, on this PC)
  atelier run <id>                     (internal) run the Ralph loop in the foreground
`;

const [cmd, ...rest] = process.argv.slice(2);
const { flags, args } = parseArgs(rest);

try {
  // `atelier mcp` only reads: it must not create ~/.atelier's folders or config either (lib/mcp.mjs).
  if (cmd !== 'mcp') ensureHome();
  await main();
} catch (err) {
  console.error(`atelier: ${err.message}`);
  if (process.env.ATELIER_DEBUG) console.error(err.stack);
  process.exit(1);
}

async function main() {
  if (AGENT) return agentMain();
  // Commands that work in a project's real repo or on running programs do nothing from a copy of the owner's data
  // (lib/home.mjs). The scheduler (schedule below) and a gate's merge refuse for themselves.
  if (['run', 'lead', 'sync', 'land', 'stop', 'cancel', 'tidy', 'clean', 'ruling', 'new', 'cloud', 'foreman'].includes(cmd) || (cmd === 'audit' && (!args[1] || args[1] === 'run'))) assertNotCopy();
  switch (cmd) {
    case 'init': return init();
    case 'repo': return repo();
    case 'add': return add();
    case 'list': case 'ls': return list();
    case 'board': return board(args[0]);
    case 'project': return projectCmd();
    case 'roles': return console.log(project.roles().map(r => `${r.padEnd(14)} ${project.roleTemplate(r).title} — owns ${project.roleTemplate(r).owns.join(', ') || 'nothing'}`).join('\n'));
    case 'gate': return gate();
    case 'approve': return approve(need(0, 'id'));
    case 'charter': return charterCmd();
    case 'watch': return watchCmd();
    case 'msg': return msgCmd();
    case 'messages': return messagesCmd();
    case 'ask': return askCmd();
    case 'say': return sayCmd();
    case 'area': return areaCmd();
    case 'note': return noteCmd();
    case 'checklist': return checklistCmd();
    case 'asks': return asksCmd();
    case 'idle': return idleCmd();
    case 'audit': return auditCmd();
    case 'sync': return syncCmd();
    case 'tools': return console.log(toolkit.describe());
    case 'costs': return costsCmd(args[0]);
    case 'journal': {
      // Every finished task's record: brief, timeline, the owner's answers, decisions, review and evidence.
      const wrote = journal.pass({ rebuild: !!flags.rebuild });
      const alias = args[0];
      console.log(`${wrote.length ? `Wrote ${wrote.length} entr${wrote.length === 1 ? 'y' : 'ies'}. ` : 'Up to date. '}${alias ? path.join(journal.dir(alias), 'README.md') : path.join(journal.ROOT, 'journal.md')}`);
      return;
    }
    case 'service': return serviceCmd(args[0] || 'status');
    case 'app': return appCmd(args[0] || 'install');
    case 'screen': return screenCmd();
    case 'criteria': return criteriaCmd();
    case 'ruling': return rulingCmd();
    case 'holdout': return holdoutCmd();
    case 'request': return request();
    case 'overrule': return overrule(need(0, 'project'), args.slice(1).join(' '));
    case 'verify': return verify(need(0, 'design|contracts'));
    case 'lead': return lead(need(0, 'project'));
    case 'lead-context': return leadContext(need(0, 'project'));
    case 'guard': return guardHook();
    case 'lead-stop': return leadStopHook(need(0, 'project'));
    case 'close': return close();
    case 'show': return show(need(0, 'id'));
    case 'digest': return digest();
    case 'mcp': return mcpCmd();
    case 'tick': { const r = schedule(); if (r.skipped) console.log(r.skipped); else if (!r.changes.length) console.log('no changes'); return; }
    case 'run': return run(need(0, 'id'));
    case 'answer': return answer(need(0, 'id'), args.slice(1).join(' ') || flags.text);
    case 'extend': return extend(need(0, 'id'));
    case 'stop': return stop(need(0, 'id'));
    case 'resume': case 'retry': return requeue(need(0, 'id'), cmd);
    case 'cancel': return cancel(need(0, 'id'));
    case 'land': return land(need(0, 'id'));
    case 'clean': return clean(need(0, 'id'));
    case 'tidy': return tidyCmd();
    case 'setup': return setupCmd();
    case 'events': return printEvents();
    case 'effectiveness': {
      const { save, history, report } = await import('../lib/effectiveness.mjs');
      if (args[0] === 'save') return console.log(`saved ${save()} line(s) of effectiveness history`);
      const only = typeof flags.project === 'string' ? flags.project : '';
      if (args[0] === 'history') return console.log(JSON.stringify(history({ project: only }), null, 1));
      const r = report({ project: only });
      for (const m of r.metrics) console.log(`${m.label.padEnd(40)} ${r.series[m.key].map(v => v ?? '–').join('  ')}`);
      return;
    }
    case 'limits': {
      const v = args[0];
      if (v === 'on' || v === 'off') owner.setPace(undefined, undefined, undefined, v === 'on');
      // weekly: pace on the week alone, spread evenly, with no 5-hour line
      else if (v === 'weekly') owner.setPace('off', undefined, true, true);
      else if (v) throw new Error('usage: atelier limits [on|off|weekly]');
      return console.log(limits.describe());
    }
    case 'cloud': return cloud(need(0, 'id'));
    case 'foreman': return foreman();
    case 'dashboard': return dashboardCmd();
    case 'open': return openCmd();
    case 'new': {
      const { create } = await import('../lib/newproject.mjs');
      const r = create({ name: args.join(' '), roster: flags.roster || 'team', ship: flags.ship || 'merge', github: !flags['no-github'], description: typeof flags.description === 'string' ? flags.description : '' });
      return console.log(`${r.alias}:\n  ${r.steps.join('\n  ')}\nnext: atelier open, then start the lead`);
    }
    case 'statusline': return statusline();
    case 'stt': return sttCmd(args[0] || 'status');
    case 'view': {
      // The agents' read-only snapshot (lib/view.mjs). The tick and ingest refresh it; this is the by-hand way.
      const { publish, defaultDir } = await import('../lib/view.mjs');
      const r = publish(typeof flags.dir === 'string' ? flags.dir : defaultDir());
      return console.log(`view at ${r.dir}: ${r.files} files (${r.wrote} written, ${r.removed} removed)`);
    }
    case undefined: case 'help': case '--help': case '-h': return console.log(HELP);
    default: throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  }
}

// ---------- agent mode (ATELIER_AGENT=1; docs/agent-account-design.md sections 1, 2 and 6, step 2) ----------
// Under the agent account, agent-run code can't write ~/.atelier, and must not try: what an agent wants to tell
// Atelier goes as one small file in its run's out\ folder, which the owner side checks, stamps with who really wrote
// it (from the folder, never the file) and only then records (lib/ingest.mjs). Reads come from the owner's snapshot
// in view\ (HOME is that folder in agent mode). Everything else, every owner decision and admin command, is
// refused. It is an allowlist: a command not named here is refused, so a new command is owner-only until someone
// decides how agents use it. The scheduler never runs here (lib/home.mjs sets ATELIER_NO_TICK).
async function agentMain() {
  const [a0, a1] = args;
  const read = {
    list: 1, ls: 1, board: 1, roles: 1, show: 1, digest: 1, messages: 1, asks: 1, tools: 1, guard: 1, verify: 1, mcp: 1, help: 1, '--help': 1, '-h': 1,
    events: !flags.mark, // the seen marks are owner state today; reading is fine
    criteria: !a1 || a1 === 'list', checklist: !a1, project: a0 === 'status', limits: !a0, charter: a1 === 'status',
    audit: a1 === 'findings', screen: !a0,
    // The lead's hooks and watch (design section 5, the Lead row): they read the view and write only into the
    // lead's own run folder; what they recorded owner side before, the wrapper records now.
    'lead-context': 1, 'lead-stop': 1, statusline: 1, watch: 1,
    area: flags.line === undefined && flags.current === undefined, note: !a1 || a1 === 'show',
  };
  if (cmd === undefined || read[cmd] === 1 || read[cmd] === true) {
    if (cmd === undefined || ['help', '--help', '-h'].includes(cmd)) return console.log(HELP);
    return agentRead();
  }
  // Each "drop" row of the design's section 1 table. A sub-command not listed (gate approve, criteria approve,
  // project trust, audit confirm, screen allow...) falls through to the refusal below.
  const drops = {
    request: agentRequest, msg: agentMsg, answer: agentAnswer, overrule: agentOverrule,
    stop: () => agentCard('stop'), cancel: () => agentCard('cancel'), close: () => agentCard('close'), resume: () => agentCard('resume'), retry: () => agentCard('resume', { retry: true }),
    add: agentAdd, extend: agentExtend, approve: agentApprove,
    ask: a1 === 'reply' || a1 === 'withdraw' ? agentAskReply : agentAsk,
    say: agentSay,
    gate: ['request', 'reopen'].includes(args[2]) && agentGate,
    criteria: ['add', 'retire', 'request'].includes(a1) && agentCriteria,
    checklist: ['propose', 'ready', 'add', 'move', 'drop', 'withdraw'].includes(a1) && agentChecklist,
    screen: a0 === 'request' && agentScreen,
    audit: a1 === 'fixed' && agentAuditFixed,
    area: agentArea,
    note: ['working', 'changed'].includes(a1) && agentNote,
    project: (['setup', 'runenv', 'suite'].includes(a0) || (a0 === 'role' && ['add', 'remove'].includes(a1))) && agentProjectChange,
  };
  if (Object.hasOwn(drops, cmd) && drops[cmd]) return drops[cmd]();
  throw new Error(`"atelier ${[cmd, ...args.slice(0, 2)].join(' ')}" needs the owner: ask from the Inbox (atelier ask, or atelier gate|criteria ... request), or ask the lead (atelier request --to lead "...").`);
}

// The read commands run as the owner's do, against the view.
async function agentRead() {
  switch (cmd) {
    case 'list': case 'ls': return list();
    case 'board': return board(args[0]);
    case 'roles': return console.log(project.roles().map(r => `${r.padEnd(14)} ${project.roleTemplate(r).title} — owns ${project.roleTemplate(r).owns.join(', ') || 'nothing'}`).join('\n'));
    case 'show': return show(need(0, 'id'));
    case 'digest': return digest();
    case 'messages': return messagesCmd();
    case 'asks': return asksCmd();
    case 'tools': return console.log(toolkit.describe());
    case 'guard': return guardHook();
    case 'verify': return verify(need(0, 'design|contracts'));
    case 'mcp': return mcpCmd();
    case 'events': return printEvents();
    case 'criteria': return criteriaCmd();
    case 'checklist': return checklistCmd();
    case 'project': return projectCmd();
    case 'limits': return console.log(limits.describe());
    case 'charter': return charterCmd();
    case 'audit': return auditCmd();
    case 'screen': return screenCmd();
    case 'lead-context': return leadContext(need(0, 'project'));
    case 'lead-stop': return leadStopHook(need(0, 'project'));
    case 'statusline': return statusline();
    case 'watch': return watchCmd();
    case 'area': return areaCmd();
    case 'note': return noteCmd();
  }
}

// Whose run folder this process writes into. A task's is its id; the lead's is lead-<project>. These variables
// only pick the folder: whoever writes into a folder is stamped as that folder's owner, so naming another changes
// nothing the agent could gain (design section 2, "Accepted risk").
function agentRun(alias = '') {
  const task = process.env.ATELIER_TASK || '';
  const lead = process.env.ATELIER_ROLE === 'lead' ? process.env.ATELIER_PROJECT || alias : '';
  const id = task || (lead ? `lead-${lead}` : '');
  if (!id) throw new Error('can\'t tell whose run this is. In agent mode Atelier needs ATELIER_TASK (a task) or ATELIER_ROLE=lead with ATELIER_PROJECT (a lead); the runner sets them.');
  if (!/^[A-Za-z0-9_]{1,40}$/.test(id) && !/^lead-[\w-]{1,60}$/.test(id)) throw new Error(`"${id}" isn't a task id or lead folder Atelier knows.`);
  return path.join(AGENT_HOME, 'runs', id);
}

// Write one drop (temp file, then rename, so ingest never reads half of one), then wait up to 10 seconds for its
// receipt. ok: print what happened. Refused: the reason, as an error. Nothing back: it is queued, not lost.
function sendDrop(body, said, { alias = '' } = {}) {
  const dir = agentRun(alias);
  const out = path.join(dir, 'out');
  fs.mkdirSync(out, { recursive: true });
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}.json`;
  const tmp = path.join(out, `${name}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, ...body, wrote: new Date().toISOString() }));
  renameRetry(tmp, path.join(out, name));
  const receipt = path.join(dir, 'receipts', name);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const until = Date.now() + 10_000; Date.now() < until; Atomics.wait(pause, 0, 0, 100)) {
    const r = readJson(receipt, null);
    if (!r) continue;
    if (!r.ok) throw new Error(r.reason || 'Refused.');
    return console.log(said(r.ref));
  }
  console.log('Queued; it reaches the board within a minute.');
}

// Only fields with something in them go in a drop: ingest refuses unknown fields, and an empty one says nothing.
function filled(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && v !== false));
}
// A function, not a const: the command runs while this file is still loading (see cancel()).
function flagText(k) { return typeof flags[k] === 'string' ? flags[k] : ''; }

function agentRequest() {
  const to = flags.to;
  const text = args.join(' ') || flagText('text');
  if (typeof to !== 'string' || !text) throw new Error('usage: atelier request --to <role> "<what you need, why, and what done looks like>"');
  const own = process.env.ATELIER_TASK || '';
  if (typeof flags.from === 'string' && flags.from !== own) throw new Error('--from can\'t name another task: Atelier knows who is asking from your run folder. Leave it out.');
  // The request's own kind (say, contract-change) travels as "type": "kind" is the drop's.
  sendDrop(filled({ kind: 'request', to, text, type: flagText('kind') }), ref => `Sent to ${to === 'lead' ? 'the lead' : `the ${to}`} (request ${ref}). Keep working on anything that doesn't depend on it.`, { alias: flagText('project') });
}

function agentMsg() {
  const text = args.join(' ');
  if (typeof flags.to !== 'string' || !text) throw new Error('usage: atelier msg --to <task-id|role> --type question|discovery|contract-change "<short message>"');
  const type = flagText('type') || 'question';
  sendDrop({ kind: 'msg', to: flags.to, type, text }, ref => `Sent ${ref} to ${flags.to}${type === 'contract-change' ? ', and to the lead as a contract-change request' : ''}. It's information for them, not an instruction; keep working.`, { alias: flagText('project') });
}

function agentAnswer() {
  const id = need(0, 'id');
  const text = args.slice(1).join(' ') || flagText('text');
  if (!text) throw new Error('usage: atelier answer <id> "<text>"');
  sendDrop({ kind: 'answer', task: id, text }, () => `Answer sent to ${id}, labelled as the lead's; the agent reads it next iteration.`);
}

function agentCard(action, extra = {}) {
  const id = need(0, 'id');
  const why = flagText('why');
  const note = action === 'close' ? args.slice(1).join(' ') : flagText('note');
  const done = { stop: 'Stopped', cancel: 'Cancelled', close: 'Closed', resume: 'Queued' }[action];
  sendDrop(filled({ kind: 'card', action, task: id, why, note, ...extra }), () => `${done} ${id}.`);
}

// The lead's ask. Never --run: only the owner adds a command. Attachments travel as names inside the lead's run
// folder (runFiles below), because the owner side reads them only from there (lib/ingest.mjs readUnder).
function agentAsk() {
  const [alias, type, ...words] = args;
  if (!alias || !type) throw new Error('usage: atelier ask <alias> approval|question|feedback|update "<title>" [--body "..." | --body-file f] --do "<what you need from the owner>" [--options "A | B"] [--recommend "A"] [--attach "a.png=What it shows | ..."] [--link url] [--plans id,id] [--lines C-n]');
  if (flags.run) throw new Error('only the owner can add a command to run. Describe what to run in --body, and the owner adds it from the Inbox.');
  ownProject(alias);
  const body = flagText('body-file') ? fs.readFileSync(flagText('body-file'), 'utf8') : flagText('body');
  sendDrop(filled({
    kind: 'ask', type, title: words.join(' ') || flagText('title'), body, todo: flagText('do'),
    options: flagText('options').split(/\s*\|\s*/).filter(Boolean), recommend: flagText('recommend'), links: commaList('link'),
    plans: commaList('plans'), lines: commaList('lines'), separate: !!flags.separate, evidence: runFiles(alias), task: flagText('task'),
  }), ref => `Sent ${ref} to the owner's Inbox. Their answer arrives on your watch as ask-answered; keep working on what doesn't depend on it.`, { alias });
}

function agentSay() {
  const alias = need(0, 'project');
  ownProject(alias);
  sendDrop(filled({ kind: 'say', text: sayText(), evidence: runFiles(alias), about: flagText('about'), upto: chat.handed(leadState(alias)).upto }),
    ref => `Sent ${ref} to the owner in the conversation.`, { alias });
}

// --attach "file=caption | ...". The owner side reads attachments only from the sender's run folder
// (lib/ingest.mjs readUnder), but a lead may only edit atelier/** and ignore files (lib/agentcli.mjs leadSettings),
// so it can never put a picture there. So a lead's file from its own checkout is copied into the run folder here
// and the copy is sent: ingest accepts no more than before, and the lead's permissions stay as they are. A name
// that is in the run folder wins. Tasks keep the run-folder rule: they can write there themselves. Anything else
// is refused before anything is sent or copied.
function runFiles(alias) {
  const dir = agentRun(alias);
  // Only the folder the runner started the lead in (ATELIER_ROOT), never just wherever the command was run from.
  const lead = process.env.ATELIER_ROLE === 'lead' && !process.env.ATELIER_TASK;
  const checkout = lead && process.env.ATELIER_ROOT ? path.resolve(process.env.ATELIER_ROOT) : '';
  const items = asks.attachList(flagText('attach')).map(e => {
    const [file, ...cap] = e.split('=');
    const name = file.trim(), inRun = path.resolve(dir, name), rel = path.relative(dir, inRun);
    const runRel = within(dir, inRun) ? rel : '';
    if (runRel && (!checkout || fs.existsSync(inRun))) return { rel: runRel, cap };
    const full = path.resolve(name); // a relative name means what it means where the lead typed it
    if (checkout && within(checkout, full) && fs.existsSync(full)) return { ...checkoutFile(checkout, full, name), cap };
    if (runRel) return { rel: runRel, cap }; // nowhere to be found: the owner side says it doesn't exist
    if (!checkout) throw new Error(`attach files from your run folder (${dir}): copy ${name} there first.`);
    throw new Error(`attach files from your run folder (${dir}) or your project checkout (${checkout}): put ${name} in your checkout first, then attach it from there.`);
  });
  // Copy only once every name has passed. The owner side files attachments by name alone, so a copy whose name
  // is already taken gets a number; each sits in a folder named for its contents, so a later command can't
  // overwrite one that is still waiting to be read.
  const taken = new Set(items.filter(i => i.rel).map(i => path.basename(i.rel).toLowerCase()));
  return items.map(({ rel, cap, buf, base }) => {
    if (!buf) return [rel, ...cap].join('=');
    // Only letters, digits, . _ - survive the owner side; anything else would cost the file its extension.
    const safe = base.replace(/[^\w.-]+/g, '-'), ext = path.extname(safe), stem = safe.slice(0, safe.length - ext.length).slice(0, 80) || 'file';
    let name = `${stem}${ext}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${ext}`;
    taken.add(name.toLowerCase());
    const copy = path.join('from-checkout', crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12), name);
    const to = path.join(dir, copy), tmp = `${to}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(tmp, buf);
    renameRetry(tmp, to);
    return [copy, ...cap].join('=');
  });
}
// Is full somewhere below root (not root itself)?
function within(root, full) {
  const rel = path.relative(root, full);
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
// A file of the lead's checkout, read for copying. The copy is a plain new file that the owner side can't tell from
// any other, so what ingest would refuse in the run folder has to be refused here: links and junctions on the way,
// hard links, folders. Git's own files (.git, also under its short name) never go out.
function checkoutFile(checkout, full, name) {
  const no = why => { throw new Error(`can't attach ${name}: ${why}. Attach a plain file from your project checkout (${checkout}) or your run folder.`); };
  const parts = path.relative(checkout, full).split(path.sep);
  if (parts.some(p => p.includes(':'))) no('that is not a plain file name');
  let at = checkout;
  for (const part of parts) {
    at = path.join(at, part);
    if (fs.lstatSync(at).isSymbolicLink()) no('it goes through a link or junction, which is not accepted');
  }
  const real = fs.realpathSync.native(full), top = fs.realpathSync.native(checkout);
  if (!within(top, real)) no('it leads outside your checkout');
  if (path.relative(top, real).split(path.sep).some(p => p.toLowerCase() === '.git')) no('files under .git are not sent');
  if (fs.statSync(full).isDirectory()) no('it is a folder');
  // 40 MB: the owner side's limit for one attachment (lib/ingest.mjs).
  const got = readPlain(full, 40 * 1024 * 1024);
  if (!got.buf) no(got.reason);
  return { buf: got.buf, base: path.basename(real) };
}
function commaList(k) { return flagText(k).split(',').map(s => s.trim()).filter(Boolean); }
// A number flag, or undefined when it wasn't given. Text where a number belongs is refused here, not sent.
function flagNum(k) {
  if (flags[k] === undefined) return undefined;
  const n = Number(flags[k]);
  if (flags[k] === true || !Number.isFinite(n)) throw new Error(`--${k} needs a number.`);
  return n;
}

// Commands that name a project can only name the agent's own: the folder it writes into says which that is, so a
// drop about another project would land on the wrong one (or be refused owner side). Better to say so here.
function ownProject(alias) {
  if (!alias) throw new Error('missing <alias>: name your project.');
  const mine = process.env.ATELIER_PROJECT || '';
  if (mine && alias !== mine) throw new Error(`you work on ${mine}, so you can't change ${alias}: ask its lead, or the owner.`);
  return alias;
}

// atelier gate <alias> <phase> request --summary | reopen --quote. The approval itself is never a drop.
function agentGate() {
  const [alias, phase, action] = args;
  ownProject(alias);
  if (action === 'request') {
    if (!flagText('summary').trim()) throw new Error('--summary is required: what the owner is approving, in a few plain lines');
    return sendDrop({ kind: 'gate-request', phase, action, summary: flagText('summary') }, () => `${alias}: ${phase} gate requested. The owner decides in the dashboard Inbox (a phase they delegated to you is approved at once); their answer arrives on your watch.`, { alias });
  }
  if (!flagText('quote').trim()) throw new Error('--quote is required: the owner\'s words asking for the reopen');
  sendDrop({ kind: 'gate-request', phase, action, quote: flagText('quote') }, () => `${alias}: asked the owner to reopen ${phase}. It stays approved (its documents stay frozen) until they agree in the dashboard Inbox.`, { alias });
}

// atelier criteria <alias> add | retire <AC-n> | request. A criterion's level is checked owner side, so a drop
// can't make one auto-approve; retiring an owner outcome is refused there too.
function agentCriteria() {
  const [alias, action, id] = args;
  ownProject(alias);
  if (action === 'request') return sendDrop({ kind: 'criteria-request' }, () => 'Asked the owner to review the draft criteria in their Inbox.', { alias });
  if (action === 'retire') {
    if (!id) throw new Error('usage: atelier criteria <alias> retire <AC-n> [--note "why"]');
    return sendDrop(filled({ kind: 'criteria', action, id, note: flagText('note') }), () => `${id} retired.`, { alias });
  }
  const statement = args.slice(2).join(' ') || flagText('statement');
  if (!statement) throw new Error('usage: atelier criteria <alias> add "<statement>" --kind test|property|review|owner [--level team|owner] --verify "<cmd>" --serves "<charter/R#/ruling>"');
  // The criterion's own kind travels as "type", as a request's does: "kind" is the drop's.
  sendDrop(filled({ kind: 'criteria', action, statement, type: flagText('kind') || 'test', verify: flagText('verify'), serves: flagText('serves'), level: flagText('level') }),
    ref => `Added ${ref || 'the criterion'}. A team check counts at once; an owner outcome is a draft until the owner approves it in the dashboard.`, { alias });
}

// atelier checklist <alias> propose | ready | add | move | drop | withdraw, the lead's. --owner is the lead's note of what
// the owner said; it is labelled that way owner side, never as the owner's own words.
function agentChecklist() {
  const [alias, action, ...words] = args;
  ownProject(alias);
  const said = {
    propose: () => `${datesGone()}Round sent to the owner's Inbox. Nothing on it can start until they approve; their answer arrives on your watch.`,
    ready: () => `${args[2]} is in the owner's Inbox to review now, with how to try it: don't also send them an ask to try it.`,
    add: ref => `Added ${ref || 'the line'}.`,
    move: () => `${args[2]} moves to the next round; it goes on your next checklist automatically.`,
    drop: () => `${args[2]} is dropped for good; it won't be carried to a new round.`,
    withdraw: () => 'Withdrew the round.',
  }[action];
  let body;
  if (action === 'propose') {
    body = { goal: words.join(' ') || flagText('goal'), items: flagText('items').split('|').map(s => s.trim()).filter(Boolean), cost: flagNum('cost'), why: flagText('why'), research: flagText('research'), noResearch: flagText('no-research') };
  } else if (action === 'ready') {
    body = { id: need(2, 'C-n'), how: flagText('how'), evidence: runFiles(alias), task: flagText('task'), links: commaList('link') };
  } else if (action === 'add') {
    if (!words.join(' ')) throw new Error('usage: atelier checklist <alias> add "<line>" --owner "<their words>"');
    body = { text: words.join(' '), owner: flagText('owner') };
  } else if (action === 'move' || action === 'drop') {
    body = { id: need(2, 'C-n'), owner: flagText('owner') };
  } else body = {};
  sendDrop(filled({ kind: 'checklist', action, ...body }), said, { alias });
}

// atelier screen request, from a task: the owner allows or declines it in the Inbox.
function agentScreen() {
  if (!process.env.ATELIER_TASK) throw new Error('only a task agent asks for the screen');
  sendDrop(filled({ kind: 'screen-request', why: flagText('why'), minutes: flagNum('minutes') }), ref => `Asked the owner${ref ? ` (${ref})` : ''}. Carry on with other work; once they allow it, launching works for a short while.`);
}

// atelier audit <alias> fixed <F-n> [--note]: the next audit checks it.
function agentAuditFixed() {
  const [alias, , id] = args;
  ownProject(alias);
  if (!id) throw new Error('usage: atelier audit <alias> fixed <F-n> [--note "what changed"]');
  sendDrop(filled({ kind: 'audit-fixed', id, note: flagText('note') }), () => `${id} marked fixed; the next audit checks it.`, { alias });
}

function agentOverrule() {
  const alias = need(0, 'project');
  const text = args.slice(1).join(' ');
  if (!text) throw new Error('usage: atelier overrule <alias> "<what you proposed> → <what the owner wanted>"');
  ownProject(alias);
  sendDrop({ kind: 'overrule', text }, () => `Logged the overrule for ${alias}.`, { alias });
}

// atelier project role add|remove, setup, runenv, suite. Each runs on the owner's PC or widens what agents may
// edit, so from anyone but the owner it is only a request: it applies when the owner accepts it in the Inbox.
function agentProjectChange() {
  const { alias, body } = readRunChange();
  ownProject(alias);
  sendDrop({ kind: 'project-change', ...body }, () => `Sent to the owner's Inbox: the ${args[0] === 'role' ? 'roster' : args[0]} change for ${alias} applies once they accept it.`, { alias });
}

// The command line's request, worded the same for both paths (project.runChangeOf).
function readRunChange() {
  const [sub, ...rest] = args;
  const role = sub === 'role';
  const alias = role ? rest[1] : rest[0];
  const more = role ? rest.slice(2) : rest.slice(1);
  let body;
  if (role) {
    if (!['add', 'remove'].includes(rest[0]) || !more[0]) throw new Error('usage: atelier project role add|remove <alias> <role> [--owns "glob,glob"] [--model id]');
    project.roleTemplate(more[0]); // throws on an unknown role, before anything is sent
    // --owns "" means read-only, so an empty list is sent; only a --owns left out keeps the role's files.
    const owns = typeof flags.owns === 'string' ? { owns: commaList('owns') } : {};
    body = rest[0] === 'add' ? { ...filled({ change: 'role-add', role: more[0], model: flagText('model') }), ...owns } : { change: 'role-remove', role: more[0] };
  } else if (sub === 'runenv') {
    const env = {};
    for (const kv of more) { const [k, ...v] = kv.split('='); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error(`not a setting: ${kv}`); env[k] = v.join('='); }
    if (!Object.keys(env).length) throw new Error('usage: atelier project runenv <alias> KEY=value [KEY= to remove one]');
    body = { change: 'runenv', env };
  } else body = { change: sub, command: more.join(' ') }; // an empty command clears it, as today
  return { alias, body };
}

// The same commands run outside the agent account. The owner's own apply at once; anyone else's (a lead's shell is
// never the owner's) waits for Accept or Decline, and nothing about the project changes until then.
function runChangeCmd() {
  const { alias, body } = readRunChange();
  const by = owner.caller();
  if (by.role !== 'owner') {
    const c = project.proposeRunChange(alias, body, by);
    return console.log(c ? `Sent to the owner's Inbox: the ${args[0] === 'role' ? 'roster' : args[0]} change for ${alias} applies once they accept it. Nothing has changed yet.` : `${alias}: that changes nothing, so there is nothing to ask.`);
  }
  const ch = project.runChangeOf(project.load(alias), body);
  const p = ch ? project.save(ch.next) : project.load(alias);
  if (ch) project.recordRunChange(alias, ch.what, ch.from, ch.to, by, ch.role ? { role: ch.role, phrase: ch.phrase } : {});
  if (body.change === 'suite') events.emit(alias, 'suite', p.suite);
  if (args[0] === 'role') return console.log(`${alias} roster: ${p.roster.map(r => `${r.role}${r.model ? ` [${r.model}]` : ''} (${r.owns.join(', ') || 'read-only'})`).join('; ')}`);
  if (body.change === 'runenv') return console.log(`${alias} runs get: ${Object.entries(p.runEnv || {}).map(([k, v]) => `${k}=${v}`).join(' ') || '(nothing extra)'}`);
  if (body.change === 'setup') return console.log(p.setup ? `${alias}: new worktrees run \`${p.setup}\` first` : `${alias}: no setup command`);
  console.log(`${alias} full suite: ${p.suite}`);
}

// atelier add <project> "<title>" --check ..., the lead's. The repo is the project's own (owner side), so the drop
// names neither; who may set what (autonomy, where it runs) stays the owner's, and those flags aren't sent.
function agentAdd() {
  const [repoArg, ...titleParts] = args;
  const title = titleParts.join(' ') || flagText('title');
  if (!repoArg || !title) throw new Error('usage: atelier add <project> "<title>" --check "<cmd>" [--goal "..."]');
  if (!flagText('check')) throw new Error('every task needs --check: a command that exits 0 only when the task is done');
  for (const k of ['autonomy', 'where']) if (flags[k] !== undefined) throw new Error(`--${k} is the owner's to set; leave it out and the task gets the project's.`);
  const repos = readJson(paths.repos, {});
  const alias = repos[repoArg] ? repoArg : repoAlias(path.resolve(repoArg));
  ownProject(alias);
  sendDrop(filled({
    kind: 'card', action: 'add', title, goal: flagText('goal-file') ? fs.readFileSync(flagText('goal-file'), 'utf8') : flagText('goal'),
    check: flagText('check'), role: flagText('role'), phase: flagText('phase'), criteria: flagText('criteria'), for: flagText('for'), outside: flagText('outside'),
    tools: flagText('tools'), evidence: flagText('evidence'), after: commaList('after'), paid: flagText('paid'), budget: flagNum('budget'), files: flagText('files'),
    base: flagText('base'), iterations: flagNum('iterations'), hours: flagNum('hours'), model: flagText('model'), effort: flagText('effort'), priority: flagNum('priority'), hold: !!flags.hold,
  }), ref => `added ${ref || 'the task'}: ${title} [${alias}${flagText('role') ? ` · ${flagText('role')}` : ''}]`, { alias });
}

function agentExtend() {
  const id = need(0, 'id');
  sendDrop(filled({ kind: 'card', action: 'extend', task: id, iterations: flagNum('iterations'), hours: flagNum('hours'), budget: flagNum('budget') }), () => `${id} extended.`);
}

// Approving a requested card (the lead's). A planned task is the owner's to approve; that is refused owner side.
function agentApprove() {
  const id = need(0, 'id');
  sendDrop(filled({ kind: 'card', action: 'approve', task: id, check: flagText('check'), criteria: flagText('criteria'), for: flagText('for'), outside: flagText('outside'), budget: flagNum('budget'), paid: flagText('paid') }), () => `${id} approved and queued.`);
}

// atelier ask <alias> reply <A-n> "<text>" [--tell] [--reopen] | withdraw <A-n>, the lead's.
function agentAskReply() {
  const [alias, action, id] = args;
  ownProject(alias);
  if (!id) throw new Error(`usage: atelier ask <alias> ${action} <A-n>${action === 'reply' ? ' "<text>" [--tell] [--reopen]' : ''}`);
  if (action === 'withdraw') return sendDrop({ kind: 'ask-withdraw', id }, () => `withdrew ${id}`, { alias });
  const text = args.slice(3).join(' ') || flagText('text');
  if (!text) throw new Error('usage: atelier ask <alias> reply <A-n> "<text>" [--tell] [--reopen]');
  sendDrop(filled({ kind: 'ask-reply', id, text, reopen: !!flags.reopen, tell: !!flags.tell }), () => `replied on ${id}.`, { alias });
}

function init() {
  installForeman();
  console.log(`atelier home: ${HOME}\nforeman:   ${paths.foreman}\nconfig:    ${paths.config}`);
}

function repo() {
  const repos = readJson(paths.repos, {});
  if (args[0] === 'add') {
    const [, alias, p] = args;
    if (!alias || !p) throw new Error('usage: atelier repo add <alias> <path>');
    const abs = path.resolve(p);
    gitx.must(abs, 'rev-parse', '--git-dir');
    repos[alias] = abs;
    writeJson(paths.repos, repos);
    return console.log(`${alias} → ${abs}`);
  }
  for (const [alias, p] of Object.entries(repos)) console.log(`${alias.padEnd(16)} ${p}`);
}

function add() {
  const cfg = config();
  const [repoArg, ...titleParts] = args;
  const title = titleParts.join(' ') || flags.title;
  if (!repoArg || !title) throw new Error('usage: atelier add <repo> "<title>" --check "<cmd>" [--goal "..."]');
  if (!flags.check) throw new Error('every task needs --check: a command that exits 0 only when the task is done');
  const repoPath = resolveRepo(repoArg);
  const d = cfg.defaults;
  // A project may name its integration branch (e.g. 'v2' while main runs live); otherwise the checkout's branch.
  const base = flags.base || project.tryLoad(repoAlias(repoPath))?.base || gitx.git(repoPath, 'symbolic-ref', '--short', 'HEAD').out || d.base;
  const alias = repoAlias(repoPath);
  const p = project.tryLoad(alias);
  const role = flags.role || '';
  if (role) project.roleTemplate(role); // throws on an unknown role
  // Research comes before planning, so it needs no gate or checklist; only a capped budget, set by the lead.
  const researching = !!p && role === 'researcher';
  if (researching && !(Number(flags.budget) > 0 && Number(flags.budget) <= checklist.RESEARCH_MAX)) throw new Error(`research needs --budget of at most $${checklist.RESEARCH_MAX}; ask one sharp question, and run another task for the next one`);
  if (p) {
    const missing = researching ? [] : project.missingGates(p, { phase: flags.phase, role });
    if (missing.length) throw new Error(`${alias} needs these gates approved first: ${missing.join(', ')} (see atelier project status ${alias})`);
    if (role && !p.roster.some(r => r.role === role) && role !== 'builder' && role !== 'researcher') throw new Error(`${role} isn't on ${alias}'s roster. Add it: atelier project role add ${alias} ${role}`);
    // Once a project has criteria, every build task must cite the approved criteria it satisfies.
    const known = decisions.loadCriteria(alias).criteria;
    if (known.length && !flags.phase && !researching) {
      const ids = decisions.criteriaIds(typeof flags.criteria === 'string' ? flags.criteria : '');
      if (!ids.length) throw new Error(`cite the acceptance criteria this task satisfies: --criteria AC-1,AC-2 (see atelier criteria ${alias} list)`);
      const bad = ids.filter(i => !known.some(c => c.id === i && decisions.isApproved(c)));
      if (bad.length) throw new Error(`${bad.join(', ')} ${bad.length > 1 ? "aren't" : "isn't"} an approved criterion (approved: ${known.filter(decisions.isApproved).map(c => c.id).join(', ') || 'none'}). Separate ids with commas or spaces.`);
    }
  }
  // Build work has to be for an open line of the approved checklist; phase documents come before any checklist.
  const forLines = checklist.forIds(flags.for);
  const outside = typeof flags.outside === 'string' ? flags.outside.trim() : '';
  if (p && !flags.phase && !researching) {
    if (outside) { if (!(Number(flags.budget) > 0 && Number(flags.budget) <= checklist.OUTSIDE_MAX)) throw new Error(`work outside the checklist is for small fixes only: give it --budget of at most $${checklist.OUTSIDE_MAX}, or put it on the next checklist`); }
    else checklist.checkFor(alias, forLines);
  }
  if (typeof flags.tools === 'string' && toolkit.unknown(flags.tools).length) throw new Error(`unknown tools: ${toolkit.unknown(flags.tools).join(', ')} (see atelier tools)`);
  // At strict trust every task waits for the owner to approve its plan.
  const after = typeof flags.after === 'string' ? flags.after.split(/[\s,]+/).filter(Boolean) : [];
  for (const a of after) if (!fs.existsSync(path.join(paths.board, `${a}.md`))) throw new Error(`--after: no task ${a}`);
  const initial = flags.hold ? 'paused' : (p?.trust === 'strict' ? 'planned' : after.length ? 'paused' : 'queued');
  const id = cards.newId();
  const goal = flags['goal-file'] ? fs.readFileSync(flags['goal-file'], 'utf8') : (flags.goal || title);
  cards.save({
    meta: {
      id, title, status: initial,
      project: p ? alias : '', role, phase: flags.phase || '',
      criteria: decisions.criteriaIds(typeof flags.criteria === 'string' ? flags.criteria : '').join(','),
      ...(forLines.length ? { for: forLines.join(',') } : {}), ...(outside ? { outside } : {}),
      ...(typeof flags.tools === 'string' ? { tools: flags.tools } : {}), ...(flags.evidence === 'none' ? { evidence: 'none' } : {}), ...(after.length ? { waits_on: after.join(','), reason: `waiting for ${after.join(', ')} to be done` } : {}), ...(typeof flags.paid === 'string' ? { paid: flags.paid } : {}), ...(flags.budget !== undefined ? { budget: num(flags.budget, 0) } : {}), files: typeof flags.files === 'string' ? flags.files : '',
      repo: repoPath, base, where: flags.where || d.where, autonomy: flags.autonomy || p?.autonomy || d.autonomy,
      check: flags.check, iterations: num(flags.iterations, d.iterations), hours: num(flags.hours, d.hours),
      model: flags.model || p?.roster.find(r => r.role === role)?.model, effort: flags.effort, priority: num(flags.priority, 3),
      iteration: 0, created: new Date().toISOString(),
    },
    body: `## Goal\n\n${goal.trim()}\n`,
  });
  events.emit(id, 'added', outside ? `${title} (outside the checklist: ${outside})` : title);
  console.log(`added ${id}: ${title} [${alias}${role ? ` · ${role}` : ''}]${initial === 'planned' ? ` — planned; start it with: atelier approve ${id}` : ''}`);
  if (initial === 'queued' && (flags.where || d.where) === 'local') schedule();
}

function list() {
  const rows = cards.all().filter(c => flags.all || c.meta.status !== 'done');
  if (flags.json) return console.log(JSON.stringify(rows.map(c => c.meta), null, 2));
  if (!rows.length) return console.log('board is empty');
  for (const { meta: m } of rows) {
    const prog = m.status === 'running' || m.iteration ? ` ${m.iteration || 0}/${m.iterations}` : '';
    const chk = m.last_check ? ` check:${m.last_check}` : '';
    console.log(`${m.id}  ${m.status.padEnd(9)} ${repoAlias(m.repo).padEnd(12)} ${(m.role || '-').padEnd(13)} ${m.title}${prog}${chk}${m.reason ? `  — ${m.reason}` : ''}`);
  }
}

function show(id) {
  const card = cards.load(id);
  const dir = runDir(id), work = agentRunFolder(id);
  console.log(cards.serialize(card));
  const tail = (f, n, d = work) => fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8').trim().split('\n').slice(-n).join('\n') : '(none)';
  console.log(`--- progress (latest) ---\n${tail('PROGRESS.md', 25)}\n`);
  console.log(`--- decisions ---\n${tail('DECISIONS.md', 15)}\n`);
  // The agent's questions without anything posing as an answer, then the real answers from the owner-side store.
  const asked = inbox.questionsText(id).trim().split('\n').slice(-20).join('\n');
  console.log(`--- questions ---\n${asked || '(none)'}\n`);
  const said = inbox.answers(id);
  if (said.length) console.log(`--- answers ---\n${said.slice(-5).map(a => `ANSWER from ${a.label} (${a.at.slice(0, 16).replace('T', ' ')}): ${a.text}`).join('\n')}\n`);
  console.log(`--- last check ---\n${tail('last-check.txt', 15, dir)}`);
}

// Tuesday's read-only connector. It runs lib/mcp.mjs in its own process: this file loads the runner, the scheduler
// and owner.mjs at the top, and the process that answers Tuesday must never load those (audit 2026-12-20).
function mcpCmd() {
  const argv = [path.join(PKG, 'lib', 'mcp.mjs'), ...(flags.port ? ['--port', String(flags.port)] : []), ...(typeof flags.url === 'string' ? ['--url', flags.url] : [])];
  // Under the agent account it runs as the agent from the published CLI copy, in agent mode, so it reads only the
  // view: even if its read-only rule broke, it couldn't act (design section 5, "Tuesday's connector").
  if (!AGENT && agentgit.enabled()) {
    const child = spawnAgent(process.execPath, agentcli.forAgent(argv), { vars: { ATELIER_NO_TICK: '1' } });
    process.stdin.pipe(child.stdin);
    child.stdout.pipe(process.stdout);
    child.stderr.pipe(process.stderr);
    child.on('close', code => process.exit(code ?? 1));
    return;
  }
  const r = spawnSync(process.execPath, argv, { stdio: 'inherit', windowsHide: true, env: { ...process.env, ATELIER_NO_TICK: '1' } });
  process.exit(r.status ?? 1);
}

// What's waiting on the owner is lib/inbox.mjs's queue, the dashboard Inbox's own (audit 2026-12-20, finding 9):
// before, this listed needs-you cards, which the Inbox doesn't (a question waits for the lead first) and which
// missed gates, asks and findings. --json prints the summary and the items, read only, for Tuesday and scripts.
function digest() {
  const q = inbox.queue();
  const waiting = inbox.summary({ queue: q });
  if (flags.json) return console.log(JSON.stringify({ summary: waiting, queue: q }, null, 2));
  const all = cards.all();
  const by = s => all.filter(c => c.meta.status === s);
  const line = (m, extra = '') => `• ${m.id} ${m.title} [${repoAlias(m.repo)}]${extra}`;
  const out = [];
  const counts = cards.STATES.map(s => [s, by(s).length]).filter(([s, n]) => n && s !== 'done');
  out.push(`${waiting.waiting ? `${waiting.waiting} waiting on you${waiting.needsNow ? ` (${waiting.needsNow} now)` : ''}` : 'Nothing waiting on you'} · ${waiting.decidedToday} decided today`);
  out.push(counts.length ? counts.map(([s, n]) => `${n} ${s}`).join(' · ') : 'Board is empty.');
  if (q.length) out.push('', 'Waiting on you (the dashboard Inbox):', ...q.map(x => `• ${x.title.split('\n')[0].slice(0, 120)} [${x.project}]${x.needs ? ' — now' : ''}`));
  const planned = by('planned');
  if (planned.length) out.push('', 'Plans awaiting approval:', ...planned.map(c => line(c.meta, ` — ${c.meta.role || 'builder'}, check \`${c.meta.check}\`, ${c.meta.iterations} it / ${c.meta.hours}h`)));
  const requested = by('requested');
  if (requested.length) out.push('', 'Requests for the lead:', ...requested.map(c => line(c.meta, ` — for ${c.meta.role}, from ${c.meta.requested_by || '?'}`)));
  const review = by('review');
  if (review.length) out.push('', 'Ready for review:', ...review.map(c => line(c.meta, c.meta.pr ? ` — ${c.meta.pr}` : ` — ${c.meta.reason}`)));
  const running = by('running');
  if (running.length) out.push('', 'Working:', ...running.map(c => line(c.meta, ` — ${c.meta.iteration || 0}/${c.meta.iterations}, check ${c.meta.last_check || 'not run'}${c.meta.reason ? `, ${c.meta.reason}` : ''}`)));
  const broken = [...by('stalled'), ...by('failed')];
  if (broken.length) out.push('', 'Stopped:', ...broken.map(c => line(c.meta, ` — ${c.meta.status}: ${c.meta.reason}`)));
  // Free slots and idle roles, per project, so the lead fills them on its check-in.
  for (const a of project.list()) { try { const t = capacity.describe(a); if (t) out.push('', `${a}:`, t); } catch { /* next project */ } }
  out.push('', limits.describe());
  console.log(out.join('\n'));
}

function answer(id, text) {
  if (!text) throw new Error('usage: atelier answer <id> "<text>"');
  // Labelled with who really answered (audit 2026-12-20, finding 3): only the owner's own context records "from owner",
  // and the standing orders tell specialists to trust only that as the owner's word. Kept in the owner-side answers
  // store, never in the agent-editable QUESTIONS.md (agent-account design, build step 3).
  const who = owner.caller();
  const m = cards.load(id).meta;
  if (cards.cancelled(m)) throw new Error(cards.cancelledWords(id, ', and takes no answer'));
  recordAnswer(id, { from: who.role === 'owner' ? 'owner' : who.role === 'lead' ? 'lead' : who.role, label: who.label, text });
  // The Activity feed reads "Lead: …" as the lead's answer; anyone else but the owner is named the same way.
  const said = who.role === 'owner' || /^Lead\b/.test(text) && who.role === 'lead' ? text : `${who.role === 'lead' ? 'Lead' : who.label.replace(/^./, c => c.toUpperCase())}: ${text}`;
  events.emit(id, 'answered', said.slice(0, 120), byLead());
  if (m.status === 'needs-you') {
    const outOfBudget = /Used all|budget/.test(m.reason || '');
    const saved = cards.queue(id, outOfBudget ? { iterations: Number(m.iterations) + 5, hours: Number(m.hours) + 1 } : {}, now => !cards.over(now));
    console.log(saved?.meta.status === 'queued' ? `answered and requeued ${id}${outOfBudget ? ' (+5 iterations, +1h)' : ''}`
      : `answer recorded; ${id} is ${saved ? saved.meta.reason : 'left as it is'}`);
    schedule();
  } else {
    console.log(`answer recorded; ${id} is ${m.status}, the agent reads it next iteration`);
  }
}

function extend(id) {
  const m = cards.load(id).meta;
  if (cards.cancelled(m)) throw new Error(cards.cancelledWords(id));
  const iterations = Number(m.iterations) + num(flags.iterations, 5);
  const hours = Number(m.hours) + num(flags.hours, 1);
  // --budget N raises the task's spend limit by N dollars (default: one more task-sized allowance if it's at its limit).
  const cap = budget.taskLimit(m), spent = m.project ? budget.taskSpend(m) : 0;
  const newCap = flags.budget !== undefined ? cap + num(flags.budget, 0) : (m.project && spent >= cap ? cap + budget.limits(m.project).task : cap);
  if (m.project && budget.today(m.project).over) throw new Error(`${m.project} has used today's budget; only the owner can raise it (dashboard settings). The task resumes tomorrow on its own.`);
  const requeue = ['needs-you', 'stalled', 'failed'].includes(m.status) || (m.status === 'paused' && /^for the lead:/.test(m.reason || ''));
  const patch = { iterations, hours, ...(m.project ? { budget: newCap } : {}) };
  const saved = requeue ? cards.queue(id, patch, now => !cards.over(now)) : cards.updateIf(id, now => !cards.cancelled(now), patch);
  if (!saved) throw new Error(`${id} changed while this ran, so nothing was extended. Look again: atelier show ${id}`);
  events.emit(id, 'extended', `${iterations} iterations, ${hours}h${m.project ? `, $${newCap} budget` : ''}`, byLead());
  console.log(`${id}: now ${iterations} iterations / ${hours}h${m.project ? ` / $${newCap} budget ($${spent.toFixed(2)} spent)` : ''}${!requeue ? '' : saved.meta.status === 'queued' ? ', requeued' : `, ${saved.meta.reason}`}`);
  if (requeue) schedule();
}

function stop(id) {
  const m = cards.load(id).meta;
  if (cards.cancelled(m)) throw new Error(cards.cancelledWords(id, ', and there is nothing to stop'));
  stopRunner(m);
  const by = process.env.ATELIER_ROLE === 'lead' ? 'the lead' : 'owner';
  cards.update(id, { status: 'paused', reason: `stopped by ${by}`, pid: '' });
  events.emit(id, 'paused', `stopped by ${by}`, byLead());
  console.log(`stopped ${id}; resume with: atelier resume ${id}`);
}

function requeue(id, verb) {
  const m = cards.load(id).meta;
  // `retry` is the one deliberate way back from a cancel.
  if (cards.cancelled(m) && verb !== 'retry') throw new Error(cards.cancelledWords(id));
  if (m.status === 'running' && (runnerPid(id) || alive(m.pid))) return console.log(`${id} is already running`);
  const saved = cards.queue(id, { cancel_why: '', waits_told: '' }, now => verb === 'retry' || !cards.cancelled(now));
  if (!saved) throw new Error(cards.cancelledWords(id));
  const waiting = saved.meta.status !== 'queued';
  events.emit(id, waiting ? 'paused' : 'queued', waiting ? saved.meta.reason : verb, byLead());
  console.log(waiting ? `${id} is ${saved.meta.reason}; it starts then` : `${id} queued`);
  schedule();
}

// The log's "who" for a line a lead writes: which project's lead, so a watch can tell its own from another's.
function byLead() {
  const p = process.env.ATELIER_ROLE === 'lead' && process.env.ATELIER_PROJECT;
  return p ? { by: `lead (${p})` } : {};
}

// The scheduler, run from a command. What it does is not the caller's doing: without this, its events, and those of
// every runner it starts (which inherits this environment), were logged as the lead's.
function schedule() {
  // From a copy of the owner's data it would start agents in their real repos and push them (27 Dec 2026,
  // lib/home.mjs). Every tick comes through here, the dashboard's and a runner's too: they start this command.
  if (copiedHome()) return { skipped: 'This is a copy of the owner’s Atelier data, so nothing is scheduled from it.', changes: [] };
  const kept = {};
  for (const k of ['ATELIER_ROLE', 'ATELIER_PROJECT', 'ATELIER_TASK']) { kept[k] = process.env[k]; delete process.env[k]; }
  try { return events.as('atelier', () => tick()); } finally {
    for (const [k, v] of Object.entries(kept)) if (v !== undefined) process.env[k] = v;
  }
}

// Whether the lead's turn has ended (its Stop hook ran) since `since`.
function turnEndedSince(since) {
  const alias = process.env.ATELIER_ROLE === 'lead' && process.env.ATELIER_PROJECT;
  return !!alias && readJson(path.join(leadState(alias), 'turn-ended.json'), {}).at >= since;
}

// Why work is cancelled, so the Effectiveness page can tell replanning from work that went wrong. 368 of 376 lead
// cancels up to 19 Dec said nothing, and cancels were the only way tasks failed.
function cancel(id) {
  // Declared in here: the command runs while this file is still loading, so a top-level const isn't set up yet
  // and every `cancel --why` (all of the lead's) crashed.
  const CANCEL_WHY = { replanned: 'the plan changed and this piece no longer fits', superseded: 'another task does it (a re-split, a redo or a duplicate)', wrong: 'it was going the wrong way or stuck', stale: 'its base moved on or it clashes with landed work', owner: 'the owner changed course', blocked: 'it waits on something outside the team' };
  const m = cards.load(id).meta;
  const why = typeof flags.why === 'string' ? flags.why : '';
  const isLead = process.env.ATELIER_ROLE === 'lead';
  if (why && !CANCEL_WHY[why]) throw new Error(`--why must be one of: ${Object.keys(CANCEL_WHY).join(', ')}`);
  if (isLead && !why) throw new Error(`say why: atelier cancel ${id} --why ${Object.keys(CANCEL_WHY).join('|')} [--note "..."]\n${Object.entries(CANCEL_WHY).map(([k, v]) => `  ${k}: ${v}`).join('\n')}`);
  stopRunner(m);
  const by = isLead ? 'the lead' : 'owner', note = typeof flags.note === 'string' ? flags.note.slice(0, 200) : '';
  const reason = `cancelled by ${by}${why ? ` (${why})` : ''}${note ? `: ${note}` : ''}`;
  // Before the card says cancelled, so tidying can't reach the folder first. Re-read: the runner may have just set it.
  const work = tidy.saveAtCancel(cards.load(id).meta, runDir(id));
  if (work.saved) events.emit(id, 'saved', `uncommitted work saved on ${m.branch} at cancel`, byLead());
  if (work.problem) {
    events.emit(id, 'save-failed', `uncommitted work couldn't be saved at cancel: ${work.problem}`, byLead());
    console.log(`warning: couldn't save the uncommitted work in ${cards.load(id).meta.worktree} (${work.problem}). The folder is kept while it has changes: commit them there.`);
  }
  cards.update(id, { status: 'failed', reason, pid: '', ...(why && { cancel_why: why }) });
  events.emit(id, 'failed', reason, byLead());
  stopRunner({ id }); // one the scheduler started while the work above was being saved
  console.log(`cancelled ${id}${m.branch ? `; within the hour its branch is kept as the tag archive/${id} and its worktree removed` : ''}`);
}

// The lead brings a finished (or good-enough) task branch into the base branch itself, instead of
// asking the owner to: latest base merged in, the check (or the project's full suite) re-run, then a
// fast-forward of base. The GitHub sync pushes it within a couple of minutes.
function land(id) {
  const started = Date.now();
  try { landNow(id, started); } catch (e) {
    // Nothing else records a landing that failed, and a lead that has already ended its turn never sees the error.
    if (turnEndedSince(started)) events.emit(id, 'land-failed', `landing failed after the lead's turn ended: ${e.message.split('\n')[0]}`);
    throw e;
  }
}

function landNow(id, started) {
  const m = cards.load(id).meta;
  if (cards.cancelled(m)) throw new Error(cards.cancelledWords(id, ', and is not brought in'));
  if (!m.branch) throw new Error(`${id} has no branch to land`);
  if (runnerPid(id) || alive(m.pid)) throw new Error(`${id} is still running; stop it first (atelier stop ${id}) or let it finish`);
  const p = m.project ? project.tryLoad(m.project) : null;
  if ((p?.autonomy || 'pr') === 'pr') throw new Error(`${m.project} ships through pull requests; finished tasks open their own`);
  // Local-branch projects: only the owner brings work into the base branch (it may be live, as with Atelier's own dashboard).
  if (p?.autonomy === 'branch') throw new Error(`${m.project} keeps finished work on branches for the owner to merge; prepare an integration branch and tell the owner how to try it`);
  // A task that ran in an agent's clone lands from a worktree of the owner repo on the branch the owner took from
  // it: the owner's git never runs inside that clone (git refuses it anyway, which land used to report as a
  // conflict: q83g, 21 Dec).
  if (agentgit.cloneRootOf(m.worktree)) {
    const own = gitx.ensureWorktree({ ...m, worktree: '' });
    cards.update(id, { worktree: own.worktree });
    m.worktree = own.worktree;
  }
  const { worktree } = gitx.ensureWorktree(m);
  try { gitx.mergeBases(worktree, m.base || 'main'); } catch (e) {
    if (!/conflicted/.test(e.message)) throw new Error(`couldn't merge the latest ${m.base || 'main'} into ${m.branch}: ${e.message}`);
    throw new Error(`${m.branch} conflicts with the latest ${m.base || 'main'}; extend the task so its specialist resolves it`);
  }
  const cmd = p?.suite || m.check;
  // The full tests take minutes after the lead's turn has ended: the board and the Office show it's being brought in.
  const was = m.reason || '';
  // A cancel can arrive during those minutes: every write and the merge itself look at the card again first.
  const calledOff = () => new Error(`${id} was cancelled while it was being landed, so nothing was brought in. To bring it back on purpose: atelier retry ${id}`);
  if (!cards.updateIf(id, now => !cards.cancelled(now), { landing: new Date().toISOString(), landing_pid: process.pid, reason: 'the lead is bringing it in: full tests on the latest build' })) throw calledOff();
  let check;
  try { check = passcache.once(cmd, worktree, () => runCheck(cmd, worktree, config().checkTimeoutMin, m)); } finally { cards.update(id, { landing: '', landing_pid: '' }); }
  if (cards.cancelled(cards.load(id).meta)) throw calledOff();
  if (!check.ok) {
    cards.update(id, { reason: `for the lead: bringing it in failed, the full tests fail on the latest build${was ? ` (before: ${was.replace(/^for the lead: /, '')})` : ''}` });
    throw new Error(`the check fails on ${m.branch} merged with the latest base (${cmd}):\n${failedLine(check.failed, 20) || failedOr(check.tail)}`);
  }
  const base = m.base || 'main';
  const tip = gitx.head(worktree);
  if (!gitx.git(m.repo, 'merge-base', '--is-ancestor', base, tip).ok) throw new Error(`${base} moved while landing; run land again`);
  const onBase = gitx.git(m.repo, 'symbolic-ref', '--short', 'HEAD').out === base;
  if (onBase) gitx.must(m.repo, 'merge', '--ff-only', tip);
  else gitx.must(m.repo, 'update-ref', `refs/heads/${base}`, tip);
  const sha = tip.slice(0, 7);
  cards.update(id, { status: 'done', reason: `landed on ${base} by the lead (${sha})`, pid: '' });
  // The tests take minutes. Once the lead's turn is over this is news to it, so it isn't marked as its own.
  events.emit(id, 'done', `landed on ${base} by the lead (${sha}); GitHub sync pushes it shortly`, turnEndedSince(started) ? {} : byLead());
  console.log(`landed ${id} on ${base} (${sha}); it reaches GitHub within a couple of minutes`);
}

function clean(id) {
  const m = cards.load(id).meta;
  if (!['done', 'failed', 'review'].includes(m.status)) throw new Error(`${id} is ${m.status}; only done/failed/review tasks can be cleaned`);
  if (m.worktree && fs.existsSync(m.worktree)) gitx.must(m.repo, 'worktree', 'remove', m.worktree);
  cards.update(id, { worktree: '' });
  console.log(`removed worktree for ${id}; branch ${m.branch} is kept`);
}

function printEvents() {
  const list = events.read({
    unseen: !!flags.unseen, mark: !!flags.mark, sinceMin: flags.since && Number(flags.since),
    project: typeof flags.project === 'string' ? flags.project : undefined, noProject: !!flags['no-project'],
  });
  const quietTypes = new Set(['iteration', 'paced']);
  const shown = flags.verbose ? list : list.filter(e => !quietTypes.has(e.type));
  if (!shown.length) return console.log('nothing new');
  for (const e of shown) console.log(`${new Date(e.ts).toLocaleTimeString()} ${e.id} ${e.type}${e.msg ? `: ${e.msg}` : ''}`);
}

function cloud(id) {
  const card = cards.load(id);
  const m = card.meta;
  const orders = fs.readFileSync(path.join(PKG, 'prompts', 'standing-orders.md'), 'utf8');
  console.log([
    `/goal \`${m.check}\` exits 0 and the work for "${m.title}" is committed on branch atelier/${m.id} with a draft PR open. Stop after ${m.iterations * 3} turns if not reached.`,
    '',
    card.body,
    '',
    orders,
  ].join('\n'));
}

// Lead and foreman are interactive sessions: without a real terminal (launched in the background,
// or from another tool) claude answers its first prompt and exits. Reopen in a console window.
function needsTerminal(args, title, { show = false } = {}) {
  if (process.stdin.isTTY) return false;
  if (process.platform !== 'win32') throw new Error(`atelier ${args.join(' ')} needs an interactive terminal; run it in a terminal window`);
  if (!args.every(a => /^[\w-]+$/.test(a))) throw new Error('unexpected characters in arguments');
  if (show) {
    spawn('cmd.exe', ['/c', `start "${title}" cmd /k atelier ${args.join(' ')}`], {
      detached: true, stdio: 'ignore', windowsVerbatimArguments: true,
    }).unref();
    console.log(`opened "${title}" in a new terminal window. Keep it open while you use it from the Claude app.`);
    return true;
  }
  // The owner, 19 Dec: no terminal windows in the way, "only background". The session still gets a real console
  // (claude needs one), but it's hidden: it never shows on screen or the taskbar. Use it from the Claude app.
  // PowerShell returns as soon as the console is started; waiting for it is what keeps the start from being lost.
  const r = spawnSync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
    `Start-Process -WindowStyle Hidden -FilePath cmd.exe -ArgumentList '/k title ${title} && atelier ${args.join(' ')}'`], {
    stdio: 'ignore', windowsHide: true, timeout: 30_000, env: { ...process.env, ATELIER_LEAD_OPENED: args[0] === 'lead' ? args[1] : '' },
  });
  if (r.status !== 0) throw new Error(`couldn't start "${title}" in the background`);
  console.log(`started "${title}" in the background (no window). Use it from the Claude app.`);
  return true;
}

function foreman() {
  if (needsTerminal(['foreman'], 'Foreman')) return;
  installForeman();
  const args = ['--remote-control', 'Foreman', '--permission-mode', 'auto', '--settings', JSON.stringify({ enabledPlugins: guard.OWNER_PLUGINS_OFF }), 'Start your shift.'];
  const child = spawn('claude', args, { cwd: paths.foreman, stdio: 'inherit' });
  child.on('exit', code => process.exit(code ?? 0));
}

function installForeman() {
  const src = path.join(PKG, 'foreman');
  fs.cpSync(src, paths.foreman, { recursive: true });
}

// Speech for the dashboard's mic buttons: a small Python env in ~/.atelier/stt with onnx-asr. The Parakeet
// weights come from the Hugging Face cache (the voice-assistant project already fetched them).
async function sttCmd(sub) {
  const stt = await import('../lib/stt.mjs');
  if (sub === 'setup') {
    const win = process.platform === 'win32';
    if (!stt.python()) {
      const r = spawnSync('uv', ['venv', '--python', '3.12', stt.VENV], { stdio: 'inherit', shell: win });
      if (r.status !== 0) return console.error('Could not make the Python env. Is uv installed? https://docs.astral.sh/uv/');
    }
    const i = spawnSync('uv', ['pip', 'install', '--python', stt.python(), 'onnx-asr[cpu,hub]==0.12.0'], { stdio: 'inherit', shell: win });
    if (i.status !== 0) return console.error('Installing onnx-asr failed.');
    console.log('Checking Parakeet loads (about 15 s)…');
    try { const w = await stt.warm(); console.log(`Ready: ${w.model}. The dashboard's mic buttons will use it.`); } catch (e) { console.error(e.message); }
    stt.stop();
    return;
  }
  console.log(JSON.stringify(stt.status()));
}

async function statusline() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input = null;
  try { input = JSON.parse(raw); } catch { /* not JSON */ }
  if (!AGENT) limits.saveFromStatusline(input); // owner state; as the agent, the owner's limits.json is in the view
  const all = cards.all();
  const n = s => all.filter(c => c.meta.status === s).length;
  const parts = [`${n('running')} running`];
  if (n('needs-you')) parts.push(`${n('needs-you')} need you`);
  if (n('review')) parts.push(`${n('review')} to review`);
  if (n('queued')) parts.push(`${n('queued')} queued`);
  const five = input?.rate_limits?.five_hour;
  if (five) parts.push(`5h ${Math.round(five.used_percentage)}%`);
  console.log(`atelier · ${parts.join(' · ')}`);
}

// ---------- v2: projects, gates, roles ----------

function board(alias) {
  const rows = cards.all().filter(c => (flags.all || c.meta.status !== 'done') && (!alias || c.meta.project === alias));
  if (!rows.length) return console.log(alias ? `no open tasks in ${alias}` : 'board is empty');
  const groups = new Map();
  for (const c of rows) {
    const key = `${c.meta.project || repoAlias(c.meta.repo)} · ${c.meta.role || 'builder'}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c.meta);
  }
  for (const [key, list] of [...groups].sort()) {
    console.log(`\n${key}`);
    for (const m of list) console.log(`  ${m.id}  ${m.status.padEnd(9)} ${m.title}${m.iteration ? ` ${m.iteration}/${m.iterations}` : ''}${m.reason ? `  — ${m.reason}` : ''}`);
  }
}

function projectCmd() {
  const [sub, alias, ...more] = args;
  switch (sub) {
    case 'init': {
      if (!alias) throw new Error('usage: atelier project init <alias> [--roster team|pair|game] [--trust strict]');
      const repoPath = resolveRepo(alias);
      const p = project.init(alias, { roster: flags.roster || 'team', trust: flags.trust || 'strict' });
      const planDir = path.join(repoPath, 'atelier');
      fs.mkdirSync(path.join(planDir, 'acceptance'), { recursive: true });
      for (const t of ['CHARTER.md', 'BRIEF.md', 'SPEC.md', 'PLAN.md', 'LEDGER.md']) {
        const dest = path.join(planDir, t);
        if (!fs.existsSync(dest)) fs.copyFileSync(path.join(PKG, 'templates', t), dest);
      }
      ledger.ensureExcluded(repoPath); // the lead's ledger is local notes, never committed
      console.log(`project ${alias}: roster ${p.roster.map(r => r.role).join(', ')} · trust ${p.trust}`);
      console.log(`scaffolded ${planDir} (BRIEF.md, SPEC.md, acceptance/)`);
      console.log(`next: atelier lead ${alias}   (then talk to "${alias} lead" in the Claude app)`);
      return;
    }
    case 'status': return projectStatus(alias || need(1, 'alias'));
    // Who owns which files, the setup command new worktrees run, the settings every run gets and the full suite
    // decide what runs on the owner's PC, what agents may edit and what counts as done.
    case 'role': case 'setup': case 'runenv': case 'suite': return runChangeCmd();
    case 'autonomy': case 'trust': case 'reporting': {
      // The owner's dials: settable only by the owner (dashboard or their own terminal).
      owner.setDial(alias, sub, more[0]);
      return console.log(`${alias} ${sub} → ${more[0]}`);
    }
    case 'model': {
      // One model for the team (builders, reviewer, auditor; the lead has its own, project.leadModel). The owner's
      // call: it sets what the project costs.
      const p = project.load(alias);
      if (!more[0]) return console.log(p.model?.id ? `${alias}: team on ${p.model.id}${p.model.effort ? ` at ${p.model.effort} effort` : ''}, rounds up to ${p.model.roundMin || config().iterationTimeoutMin} min; lead on ${project.leadModel(p)}` : `${alias}: each role on its default model; lead on ${project.leadModel(p)}`);
      owner.assertOwner('choose the project model');
      if (more[0] === 'off') delete p.model;
      else p.model = { id: more[0], ...(typeof flags.effort === 'string' && { effort: flags.effort }), ...(flags['round-min'] && { roundMin: Number(flags['round-min']) }) };
      project.save(p);
      events.emit(alias, 'model', p.model ? `team on ${p.model.id}` : 'each role on its default model');
      return console.log(p.model ? `${alias}: team on ${p.model.id}${p.model.effort ? ` at ${p.model.effort} effort` : ''}, rounds up to ${p.model.roundMin || config().iterationTimeoutMin} min. The lead stays on ${project.leadModel(p)}; a running lead picks up the effort when it restarts.` : `${alias}: each role back on its default model`);
    }
    case 'lead-model': {
      // The owner's call: leads stay on the smart model unless the owner says otherwise (R-24, the Sonnet trial).
      if (more[0]) {
        owner.assertOwner('choose the lead model');
        project.setLeadModel(alias, more[0]);
        events.emit(alias, 'model', more[0] === 'off' ? 'lead back on the default model' : `lead on ${more[0]} from its next fresh start`);
      }
      return console.log(`${alias}: ${project.leadLine(alias)}${more[0] ? '; a running lead changes at its next fresh start' : ''}`);
    }
    case 'parallel': {
      // How many of this project's tasks may run at once. The owner's call: more slots spend the plan faster.
      const p = project.load(alias);
      if (!more[0]) return console.log(`${alias}: up to ${project.slots(p)} tasks at once${p.parallel ? '' : ' (the shared default)'}; ${config().maxParallel} across all projects`);
      return console.log(`${alias}: up to ${owner.setProjectAgents(alias, more[0])} tasks at once`);
    }
    case 'base': {
      owner.assertOwner('set the project base branch');
      const p = project.load(alias);
      p.base = more[0] || '';
      project.save(p);
      return console.log(p.base ? `${alias}: tasks branch from and land on ${p.base}` : `${alias}: tasks use the checkout's branch`);
    }
    case 'data': {
      // Files the code needs that git doesn't hold, copied into each new worktree (never the live folder).
      owner.assertOwner('choose project data copies');
      const p = project.load(alias);
      p.dataCopy = more.join(' ').split(/[\s,]+/).filter(Boolean);
      project.save(p);
      return console.log(p.dataCopy.length ? `${alias}: new worktrees get a copy of ${p.dataCopy.join(', ')}` : `${alias}: worktrees get no data copies`);
    }
    case 'guard': {
      // Project-specific commands: 'live' ones need the owner's OK (speakers, mic, live accounts);
      // 'paid' ones need the lead's approval on the task. Patterns are regular expressions.
      owner.assertOwner('change project guards');
      const [kind, pattern, ...label] = more;
      if (!['live', 'paid'].includes(kind) || !pattern) throw new Error('usage: atelier project guard <alias> live|paid "<regex>" <label>');
      const p = project.load(alias);
      const key = kind === 'live' ? 'liveCommands' : 'paidCommands';
      p[key] = [...(p[key] || []).filter(x => x.pattern !== pattern), { pattern, label: label.join(' ') || pattern }];
      project.save(p);
      return console.log(`${alias} ${kind} commands: ${p[key].map(x => x.label).join(', ')}`);
    }
    case 'env': {
      // The project's keys: imported once by the owner, kept in Atelier's state, given to its runs.
      const [action, from] = more;
      if (action === 'import') {
        owner.assertOwner('import project keys');
        if (!from || !fs.existsSync(from)) throw new Error('usage: atelier project env <alias> import <path to .env> [--drop KEY,KEY] [--keep-live]');
        const r = projenv.importFile(alias, from, { drop: typeof flags.drop === 'string' ? flags.drop.split(',').map(s => s.trim()) : [], keepLive: !!flags['keep-live'] });
        return console.log(`${alias}: ${r.kept.length} keys stored for its runs (values not shown)${r.dropped.length ? `; left out: ${r.dropped.join(', ')}` : ''}`);
      }
      const e = projenv.load(alias);
      return console.log(e ? `${alias}: ${Object.keys(e.env).length} keys from ${e.from} (${e.importedAt.slice(0, 10)}): ${Object.keys(e.env).join(', ')}${e.dropped.length ? `\nleft out: ${e.dropped.join(', ')}` : ''}` : `${alias}: no keys imported`);
    }
    default: throw new Error('usage: atelier project init|status|role|trust|reporting|autonomy|suite ...');
  }
}

function projectStatus(alias) {
  if (flags.json) return console.log(JSON.stringify(metrics.status(alias), null, 2));
  console.log(metrics.render(metrics.status(alias)));
  console.log(`Model: ${project.leadLine(alias)}`);
}

function gate() {
  const [alias, phase, action] = args;
  const actions = ['request', 'approve', 'skip', 'reopen'];
  if (!alias || !phase || !actions.includes(action)) throw new Error("usage: atelier gate <alias> <phase> request --summary '...' (lead) | approve|skip --quote '<your words>' (owner) | reopen --quote '<owner words>'");
  const p = project.load(alias);
  if (action === 'request') {
    // The lead asks; the owner decides (dashboard or their own terminal).
    if (typeof flags.summary !== 'string' || !flags.summary.trim()) throw new Error('--summary is required: what the owner is approving, in a few plain lines');
    // Phases the owner delegated are approved by the lead at once, on the record; the auditor still runs.
    if (!project.dials(p).ownerGates.includes(phase)) {
      const next = owner.approveGateDelegated(alias, phase, flags.summary);
      return console.log(`${alias}: ${phase} approved by you as lead (the owner delegated this phase). Next: ${next}. Carry on.`);
    }
    p.gates[phase] = { status: 'requested', summary: flags.summary, at: new Date().toISOString() };
    project.save(p);
    events.emit(alias, 'gate-request', `${phase}: ${flags.summary.slice(0, 160)}`);
    return console.log(`${alias}: ${phase} gate requested; waiting for the owner's approval in the dashboard`);
  }
  if (typeof flags.quote !== 'string' || !flags.quote.trim()) throw new Error('--quote is required');
  if (action === 'reopen') {
    // Only the owner reopens a gate (audit 2026-12-20, finding 3); anyone else's reopen waits in their Inbox.
    if (owner.caller().role === 'owner') { owner.reopenGate(alias, phase, flags.quote); return console.log(`${alias}: ${phase} reopened`); }
    owner.requestReopen(alias, phase, flags.quote);
    return console.log(`${alias}: asked the owner to reopen ${phase}. It stays approved (its documents stay frozen) until they agree in the dashboard Inbox.`);
  }
  const next = owner.approveGate(alias, phase, flags.quote, { skip: action === 'skip', merge: typeof flags.merge === 'string' ? flags.merge : undefined, sha: typeof flags.commit === 'string' ? flags.commit : undefined });
  console.log(`${alias}: ${phase} ${action === 'skip' ? 'skipped' : 'approved'} · next: ${next}`);
}

function approve(id) {
  const m = cards.load(id).meta;
  if (m.status === 'planned') { owner.approveTask(id); console.log(`${id} approved and queued`); return schedule(); }
  if (m.status !== 'requested') throw new Error(`${id} is ${m.status}; only planned or requested tasks need approval`);
  if (m.role === 'lead') throw new Error(`${id} is a request for the lead: handle it yourself, then close it with: atelier close ${id} "<what you did>"`);
  const patch = { status: 'queued', reason: '' };
  if (m.project && !m.phase) {
    if (typeof flags.outside === 'string') { if (!(Number(flags.budget) > 0 && Number(flags.budget) <= checklist.OUTSIDE_MAX)) throw new Error(`work outside the checklist is for small fixes only: give it --budget of at most $${checklist.OUTSIDE_MAX}, or put it on the next checklist`); patch.outside = flags.outside; patch.budget = Number(flags.budget); }
    else { const ids = checklist.forIds(flags.for); checklist.checkFor(m.project, ids); patch.for = ids.join(','); }
  }
  if (typeof flags.check === 'string') patch.check = flags.check;
  if (typeof flags.criteria === 'string') patch.criteria = decisions.criteriaIds(flags.criteria).join(',');
  if (typeof flags.paid === 'string') patch.paid = flags.paid;
  if (!m.check && !patch.check) throw new Error(`${id} has no done-check yet; approve it with --check "<cmd>"`);
  cards.update(id, patch);
  events.emit(id, 'approved', `request approved by lead: ${m.title}`, byLead());
  console.log(`${id} approved and queued`);
  schedule();
}

// Pushes what should be on GitHub (see lib/sync.mjs). The tick runs this every couple of minutes.
// Agents ask before anything appears on the owner's screen; the owner allows or declines in the dashboard.
async function screenCmd() {
  const screen = await import('../lib/screen.mjs');
  const [action, id] = args;
  const alias = process.env.ATELIER_PROJECT || flags.project;
  if (!alias) throw new Error('run this from a task, or pass --project <alias>');
  if (action === 'request') {
    const task = process.env.ATELIER_TASK || flags.task;
    if (!task) throw new Error('only a task agent asks for the screen');
    if (screen.granted(alias, task)) return console.log('You already have the owner\'s OK for now: go ahead, keep it short, and close the window when done.');
    const r = screen.request(alias, task, typeof flags.why === 'string' ? flags.why : '', flags.minutes);
    return console.log(r.already ? 'Already asked; the owner will answer in their inbox. Carry on with other work.' : `Asked the owner (${r.id}). Carry on with other work; once they allow it, launching works for ${r.minutes} min.`);
  }
  if (action === 'allow' || action === 'decline') {
    owner.assertOwner(`screen ${action}`);
    const r = screen.decide(alias, id, action === 'allow', flags.minutes);
    return console.log(`${r.id} ${r.status}`);
  }
  const s = screen.load(alias);
  console.log(JSON.stringify({ pending: s.requests.filter(r => r.status === 'pending'), grants: s.grants.filter(g => Date.parse(g.until) > Date.now()) }, null, 2));
}

// Atelier as a background service: a Windows scheduled task starts the dashboard (which is also the
// scheduler, GitHub sync, screen watcher and lead supervisor) at logon and every 5 minutes if it isn't
// running. Nothing then depends on the Claude app or a terminal staying open.
// Atelier as its own window on this PC: a Start menu and desktop shortcut that opens the dashboard as an app.
// The browser Atelier opens in: Chrome wherever it's installed (the owner's choice, 15 Nov), else Edge.
function browserPath() {
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  return [...pf.map(d => path.join(d, 'Google/Chrome/Application/chrome.exe')), ...pf.map(d => path.join(d, 'Microsoft/Edge/Application/msedge.exe'))].find(f => fs.existsSync(f)) || '';
}

// Nothing opens until the owner clicks it.
function appCmd(action) {
  if (process.platform !== 'win32') throw new Error('the PC app is Windows-only for now');
  const ps = cmd => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', windowsHide: true });
  const places = "[Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop')";
  if (action === 'remove') {
    ps(`foreach ($d in ${places}) { Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $d 'Atelier.lnk') }`);
    return console.log('removed the Atelier shortcuts');
  }
  if (action !== 'install') throw new Error('usage: atelier app [install|remove]');
  const browser = browserPath();
  if (!browser) throw new Error('needs Google Chrome or Microsoft Edge');
  // A .ico may simply wrap a PNG.
  const png = fs.readFileSync(path.join(PKG, 'dashboard', 'icon-192.png'));
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = 192; head[7] = 192; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  const dir = path.join(HOME, 'service');
  fs.mkdirSync(dir, { recursive: true });
  const ico = path.join(dir, 'atelier.ico');
  fs.writeFileSync(ico, Buffer.concat([head, png]));
  const r = ps(`$w = New-Object -ComObject WScript.Shell; foreach ($d in ${places}) { $l = $w.CreateShortcut((Join-Path $d 'Atelier.lnk')); $l.TargetPath = '${browser}'; $l.Arguments = '--app=http://localhost:4747/#/inbox'; $l.IconLocation = '${ico}'; $l.Description = 'Atelier'; $l.Save() }`);
  if (r.status !== 0) throw new Error(r.stderr.trim() || 'could not create the shortcuts');
  console.log('Atelier is in your Start menu and on your desktop. It opens in its own window when you click it.');
}

function serviceCmd(action) {
  if (process.platform !== 'win32') throw new Error('the background service is Windows-only for now; run atelier dashboard under your init system');
  const dir = path.join(HOME, 'service');
  const vbs = path.join(dir, 'run-dashboard.vbs');
  const name = 'Atelier';
  const ps = cmd => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', windowsHide: true });
  if (action === 'install') {
    fs.mkdirSync(dir, { recursive: true });
    const q = s => s.replace(/"/g, '""');
    fs.writeFileSync(vbs, [
      "' Starts the Atelier dashboard with no window. Exits at once if it's already running (port in use).",
      'Set sh = CreateObject("WScript.Shell")',
      `sh.Run """${q(process.execPath)}"" ""${q(path.join(PKG, 'bin', 'atelier.mjs'))}"" dashboard --port 4747", 0, False`,
    ].join('\r\n'));
    const r = ps(`$a = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument '"${vbs}"';
      $t1 = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;
      $t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5);
      $t1.Repetition = $t2.Repetition;
      $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1);
      Register-ScheduledTask -TaskName '${name}' -Action $a -Trigger $t1,$t2 -Settings $s -Description 'Keeps the Atelier dashboard (scheduler, GitHub sync, screen watcher, lead supervisor) running.' -Force | Out-Null;
      Start-ScheduledTask -TaskName '${name}'; 'ok'`);
    if (!/ok/.test(r.stdout)) throw new Error(`couldn't register the task: ${r.stderr || r.stdout}`);
    return console.log('Atelier now runs in the background: started now, at every logon, and again within 5 minutes if it ever stops.');
  }
  if (action === 'uninstall') {
    ps(`Unregister-ScheduledTask -TaskName '${name}' -Confirm:$false`);
    return console.log('background service removed (a running dashboard keeps running until you stop it)');
  }
  const r = ps(`$t = Get-ScheduledTask -TaskName '${name}' -ErrorAction SilentlyContinue; if ($t) { $i = Get-ScheduledTaskInfo -TaskName '${name}'; "installed, last run $($i.LastRunTime)" } else { 'not installed' }`);
  console.log(`service: ${r.stdout.trim()}`);
}

// What work actually costs here, by role, from finished runs: the lead sizes briefs and budgets from this.
async function costsCmd(alias) {
  const usage = await import('../lib/usage.mjs');
  const rows = {};
  for (const c of cards.all().filter(c => !alias || c.meta.project === alias)) {
    const role = c.meta.role || 'builder';
    const r = rows[role] ||= { tasks: 0, iters: 0, cost: 0, finished: 0, finishedCost: 0, finishedIters: 0 };
    const runs = usage.runs(c.meta.id).filter(x => x.done && x.file.startsWith('iter'));
    if (!runs.length) continue;
    const cost = runs.reduce((n, x) => n + x.cost, 0);
    r.tasks++; r.iters += runs.length; r.cost += cost;
    if (c.meta.status === 'done') { r.finished++; r.finishedCost += cost; r.finishedIters += runs.length; }
  }
  const f = n => `$${n.toFixed(2)}`;
  console.log('role          per iteration   per finished task   iterations to finish   (from this PC\'s history' + (alias ? `, ${alias}` : '') + ')');
  for (const [role, r] of Object.entries(rows).filter(([, r]) => r.iters)) {
    console.log(`${role.padEnd(14)}${f(r.cost / r.iters).padEnd(16)}${(r.finished ? f(r.finishedCost / r.finished) : 'n/a').padEnd(20)}${r.finished ? (r.finishedIters / r.finished).toFixed(1) : 'n/a'}`);
  }
  if (alias) {
    const d = budget.today(alias), t = budget.total(alias);
    console.log(`\ntoday: $${d.spent} of $${d.limit} (tasks $${d.tasks}, lead $${d.lead}, audits $${d.audits})`);
    console.log(`project total: $${t.spent} (tasks and reviews $${t.tasks}, lead $${t.lead}, audits $${t.audits}). This is the one meter: report from it, never from estimates.`);
  }
  if (alias) {
    const root = path.join(project.dir(alias), 'audits');
    const runs = fs.existsSync(root) ? fs.readdirSync(root).filter(f => /^\d{4}-/.test(f)).length : 0;
    if (runs) console.log(`one audit costs about $${(budget.total(alias).audits / runs).toFixed(2)} here (${runs} run so far): budget it as a fixed line at each milestone's end`);
  }
  console.log(limits.describe());
}

async function syncCmd() {
  const { syncProject } = await import('../lib/sync.mjs');
  const all = cards.all();
  for (const alias of args[0] ? [args[0]] : project.list()) {
    // The lead's ledger stays on this PC (and in Atelier's daily copy), never in the project's git history.
    try { const r = ledger.keepLocal(alias); if (r?.untracked.length) console.log(`${alias}: the ledger is no longer committed`); } catch (e) { console.log(`${alias}: ledger: ${e.message}`); }
    for (const line of syncProject(alias, all)) console.log(line);
  }
  // Right after the fetch: GitHub's branch list is fresh, so a landed task's GitHub branch can go too.
  if (!args[0]) { const r = tidy.pass({ log: console.log }); if (r.tidied.length) console.log(`tidied ${r.tidied.length} finished task(s): ${r.tidied.join(', ')}`); }
}

// Cleanup after finished tasks. The tick tidies tasks as they land; --all takes in the backlog from before.
function tidyCmd() {
  const r = tidy.pass({ all: !!flags.all, dryRun: !!flags['dry-run'], log: console.log });
  const count = (k) => r.work.filter(p => p.steps.some(s => s[0] === k)).length;
  const skipped = r.plans.filter(p => p.skip);
  console.log(`${flags['dry-run'] ? 'would tidy' : 'tidied'} ${flags['dry-run'] ? r.work.length : r.tidied.length} task(s): ${count('worktree')} worktree(s), ${count('branch')} local branch(es), ${count('remote')} GitHub branch(es), ${count('tag')} archive tag(s)`);
  const byRepo = new Map();
  for (const p of r.work) byRepo.set(p.m.repo, (byRepo.get(p.m.repo) || 0) + 1);
  for (const [repo, n] of byRepo) console.log(`  ${repo}: ${n}`);
  if (skipped.length) console.log(`left alone: ${skipped.length}`), skipped.slice(0, 15).forEach(p => console.log(`  ${p.m.id}: ${p.skip}`));
}

// The agents' own Windows account (docs/agent-account.md): the one-time setup runs atelier/scripts/agent-account-setup.ps1
// in this window. A real run (or --remove) is the owner's, from an administrator PowerShell; --dry-run only prints.
// `publish` is the script's own step: it puts the agents' copy of this CLI under the agent root and prints JSON.
async function setupCmd() {
  if (args[0] !== 'agent-account') throw new Error('usage: atelier setup agent-account [--dry-run] [--remove]');
  const { agentSetup, agentPath } = await import('../lib/bridge.mjs');
  const agentcli = await import('../lib/agentcli.mjs');
  const root = typeof flags.root === 'string' ? path.resolve(flags.root) : agentSetup().root;
  if (args[1] === 'publish') {
    const r = agentcli.publish({ root });
    return console.log(JSON.stringify({ ...r, shim: agentcli.shimFile(root), path: agentPath(root) }));
  }
  if (args[1]) throw new Error('usage: atelier setup agent-account [--dry-run] [--remove]');
  if (process.platform !== 'win32') throw new Error('The agent account is a Windows account: this only runs on Windows.');
  const dry = !!flags['dry-run'];
  if (!dry) owner.assertOwner(flags.remove ? 'setup agent-account --remove' : 'setup agent-account');
  if (flags.remove && !dry && config().agentAccount) throw new Error('Agents still run as the agent account. Turn it off first (remove agentAccount from config.json), let running tasks finish, then run this again.');
  const script = path.join(PKG, 'atelier', 'scripts', 'agent-account-setup.ps1');
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...(dry ? ['-DryRun'] : []), ...(flags.remove ? ['-Remove'] : []),
    '-Root', root, '-AtelierHome', HOME, '-Atelier', PKG], { stdio: 'inherit', windowsHide: true });
  if (r.error) throw new Error(`PowerShell could not start: ${r.error.message}`);
  process.exitCode = r.status ?? 1;
}

// ---------- v3 decision layer ----------

async function auditCmd() {
  const [alias, action, id] = args;
  project.load(alias);
  if (!action || action === 'run') {
    if (flags.bg) { spawnDetached(['audit', alias, 'run']); return console.log(`audit of ${alias} started in the background; results go to the dashboard`); }
    const lockFile = path.join(project.dir(alias), 'audit.lock');
    if (auditor.auditRunning(alias)) return console.log('an audit is already running');
    fs.writeFileSync(lockFile, String(process.pid));
    try {
      const r = await auditor.audit(alias, { log: () => {} });
      console.log(`audit of ${r.product}: ${r.findings.length} finding(s) from ${r.candidates} candidates across ${r.checkers} checkers`);
      for (const f of r.findings) console.log(`  ${f.id} [${f.severity}/${f.reversibility}] ${f.claim}`);
    } finally { fs.rmSync(lockFile, { force: true }); }
    return;
  }
  if (action === 'findings') {
    // --lead: what the lead has to fix (the owner confirmed it, or the auditor sent it straight to the lead).
    const pick = f => flags.all || (flags.lead ? ['confirmed', 'sent-to-lead'].includes(f.status) : f.status === 'open');
    const list = auditor.loadFindings(alias).filter(pick);
    if (!list.length) return console.log(flags.lead ? 'nothing from the auditor to fix' : 'no open findings');
    for (const f of list) console.log(`${f.id} ${f.status.padEnd(12)} [${f.severity}/${f.reversibility}] ${f.headline || f.claim}\n    claim: ${f.claim}\n    expected: ${f.expected}\n    observed: ${f.observed}\n    evidence: ${f.evidence}${f.ownerNote ? `\n    owner's note: ${f.ownerNote}` : ''}`);
    const h = auditor.hitRate(alias);
    return console.log(`hit rate: ${h.confirmed}/${h.judged} confirmed`);
  }
  if (action === 'confirm' || action === 'dismiss') {
    owner.assertOwner(`audit ${action}`);
    const f = auditor.judge(alias, id, action, typeof flags.note === 'string' ? flags.note : '');
    return console.log(`${f.id} ${f.status}`);
  }
  if (action === 'fixed') {
    const f = auditor.judge(alias, id, 'fixed', typeof flags.note === 'string' ? flags.note : '');
    return console.log(`${f.id} marked fixed; the next audit checks it`);
  }
  throw new Error('usage: atelier audit <alias> [run] [--bg] | findings [--all|--lead] | confirm|dismiss <F-n> (owner) | fixed <F-n> [--note]');
}

function msgCmd() {
  const text = args.join(' ');
  const fromId = process.env.ATELIER_TASK || '';
  const from = fromId ? cards.load(fromId).meta : null;
  const alias = from?.project || (typeof flags.project === 'string' ? flags.project : '');
  if (!alias || typeof flags.to !== 'string') throw new Error('usage: atelier msg --to <task-id|role> --type question|discovery|contract-change "<short message>"');
  const type = typeof flags.type === 'string' ? flags.type : 'question';
  const m = messages.send(alias, { from: fromId, fromRole: from?.role || '', to: flags.to, type, text, iter: process.env.ATELIER_ITER || '' });
  // A contract change is a decision, so it also becomes a request card on the lead's desk.
  if (type === 'contract-change') {
    flags.kind = 'contract-change';
    flags.to = 'lead';
    args.splice(0, args.length, `[${m.id}] ${text}`);
    request();
  }
  console.log(`sent ${m.id} to ${flags.to === 'lead' && type === 'contract-change' ? 'the lead (contract-change request)' : m.to}. It's information for them, not an instruction; keep working.`);
}

function messagesCmd() {
  const [alias] = args;
  const list = messages.all(alias).slice(-(Number(flags.last) || 30));
  if (!list.length) return console.log('no messages yet');
  for (const m of list) console.log(`${m.id} ${m.at.slice(5, 16).replace('T', ' ')} [${m.type}] ${m.fromRole || m.from} → ${m.to}: ${m.text}`);
}

// The lead's line to the owner: it lands in the dashboard's Inbox, and the owner's answer comes back on the watch.
function askCmd() {
  const [alias, kind, ...words] = args;
  if (!alias || !kind) throw new Error('usage: atelier ask <alias> approval|question|feedback|update "<title>" [--body "..." | --body-file f] --do "<what you need from the owner>" [--options "A | B"] [--recommend "A"] [--attach "a.png=What it shows | b.png=..."] [--task <id>] [--link url] [--lines C-n,C-n]\n       atelier ask <alias> approval "<title>" --plans <id>,<id> --body "..."   (the owner approves those plans with it)\n       atelier ask <alias> approval "<title>" --run "<command>" [--cwd dir] [--shell powershell|cmd|bash]   (runs on the owner\'s PC when they approve)\n       atelier ask <alias> reply <A-n> "<text>" [--tell] [--reopen] | withdraw <A-n>');
  project.load(alias);
  if (kind === 'reply') {
    const a = asks.reply(alias, need(2, 'A-n'), args.slice(3).join(' ') || flags.text, { reopen: !!flags.reopen, tell: !!flags.tell });
    return console.log(`replied on ${a.id}${a.status === 'open' ? ' and reopened it for the owner' : a.thread.at(-1).quiet ? '. It stays on the thread, out of their Inbox: they had only answered. If they must read it (something to try, or a change from what they chose), reply with --tell' : '. It is in their Inbox'}`);
  }
  if (kind === 'withdraw') return console.log(`withdrew ${asks.withdraw(alias, need(2, 'A-n')).id}`);
  const str = k => typeof flags[k] === 'string' ? flags[k] : '';
  const body = str('body-file') ? fs.readFileSync(str('body-file'), 'utf8') : str('body');
  const a = asks.ask(alias, { kind, title: words.join(' ') || str('title'), body, todo: str('do'), options: str('options').split(/\s*\|\s*/), recommend: str('recommend'),
    attach: asks.attachList(str('attach')), task: str('task'), links: str('link').split(',').map(s => s.trim()),
    run: str('run') ? { command: str('run'), cwd: str('cwd'), shell: str('shell') } : null, plans: str('plans').split(','), lines: str('lines').split(','), separate: !!flags.separate });
  if (a.plans) console.log(`${a.plans.join(', ')} ${a.plans.length > 1 ? 'are' : 'is'} inside ${a.id} now, not listed on ${a.plans.length > 1 ? 'their own' : 'its own'}: when the owner approves ${a.id}, ${a.plans.length > 1 ? 'they start' : 'it starts'}.`);
  console.log(`sent ${a.id} to the owner's Inbox${a.files.length ? ` with ${a.files.length} attachment(s)` : ''}. ${a.run ? `When they approve, the dashboard runs it on their PC (${a.run.shell}, in ${a.run.cwd || 'their home folder'}) and the result arrives on your watch as ask-answered.` : a.kind === 'update' ? 'Nothing waits on it.' : 'Their answer arrives on your watch as ask-answered; keep working on what doesn\'t depend on it.'}`);
}

// The line a lead on old instructions reads when it still passes --by or --finish: said once, and the round goes on.
function datesGone() {
  return flags.by !== undefined || flags.finish !== undefined ? `${checklist.DATES_GONE}\n` : '';
}

function checklistCmd() {
  const [alias, verb, ...words] = args;
  if (!alias) throw new Error('usage: atelier checklist <alias>   (what is on the current round)\n       atelier checklist <alias> propose "<goal>" --items "a | b | c" --cost <dollars> --research atelier/research/x.md | --no-research "<why>" [--why "..."]\n       atelier checklist <alias> ready <C-n> --how "<how the owner tries it>" [--attach "a.png=What it shows | ..."] [--task <id>] [--link url]\n       atelier checklist <alias> add "<line>" --owner "<their words>"\n       atelier checklist <alias> move <C-n> --owner "<their words>"   (to the next round)\n       atelier checklist <alias> drop <C-n> --owner "<their words>"   (for good: never carried to a new round)\n       atelier checklist <alias> withdraw');
  project.load(alias);
  const str = k => typeof flags[k] === 'string' ? flags[k] : '';
  if (verb === 'propose') {
    const r = checklist.propose(alias, { goal: words.join(' ') || str('goal'), items: str('items').split('|'), cost: flags.cost, why: str('why'), research: str('research'), noResearch: str('no-research') });
    return console.log(`${datesGone()}round ${r.n} sent to the owner's Inbox: ${r.items.map(i => i.id).join(', ')}. Nothing on it can start until they approve; their answer arrives on your watch.`);
  }
  if (verb === 'ready') {
    const { item, left } = checklist.ready(alias, need(2, 'C-n'), { how: str('how'), attach: asks.attachList(str('attach')), task: str('task'), links: str('link').split(',').map(s => s.trim()) });
    return console.log(`${item.id} is in the owner's Inbox to review now, with how to try it: don't also send them an ask to try it. ${left ? `${left} line(s) still to build.` : 'Nothing is left to build in this round.'}`);
  }
  if (verb === 'add') { const it = checklist.addLine(alias, words.join(' '), str('owner')); return console.log(`added ${it.id}`); }
  if (verb === 'move') {
    const { round: r, item, left } = checklist.move(alias, need(2, 'C-n'), str('owner'));
    return console.log(`${item.id} moves to the next round; it goes on your next checklist automatically. ${left ? `${left} line(s) still to build.` : r.status === 'review' ? 'The rest is ready and in the owner\'s Inbox to review.' : `Round ${r.n} is done: propose the next one.`}`);
  }
  if (verb === 'drop') {
    const { round: r, item, left } = checklist.drop(alias, need(2, 'C-n'), str('owner'));
    const next = left ? `${left} line(s) still to build.` : r.status === 'review' ? 'The rest is ready and in the owner\'s Inbox to review.' : r.status === 'done' ? `Round ${r.n} is done.` : '';
    return console.log(`${item.id} is dropped for good; it won't be carried to a new round. ${next}`);
  }
  if (verb === 'withdraw') return console.log(`withdrew round ${checklist.withdraw(alias).n}`);
  if (verb) throw new Error('propose, ready, add, move, drop or withdraw');
  const list = checklist.rounds(alias);
  const r = checklist.current(alias) || list.at(-1);
  if (!r) return console.log(`no checklist yet. Propose the first: atelier checklist ${alias} propose ...`);
  const far = checklist.progress(alias, r);
  console.log(`round ${r.n} (${r.status}): ${r.goal}\n${far.say.replace('lines done', `lines done (${far.accepted} accepted)`)} · ${checklist.used(alias, r).tokens.toLocaleString('en-US')} tokens`);
  const mine = cards.all().map(c => c.meta).filter(m => m.project === alias);
  for (const i of r.items) {
    const t = mine.filter(m => String(m.for || '').split(',').includes(i.id));
    console.log(`  ${i.id} ${i.status.padEnd(9)} ${i.text}${t.length ? `  [tasks: ${t.map(m => `${m.id} ${m.status}`).join(', ')}]` : ''}${i.feedback ? `\n       owner: ${i.feedback}` : ''}`);
  }
}

// atelier idle hold|release|show: the lead records a wait the owner agreed to, so the idle alarm stays quiet.
async function idleCmd() {
  const [verb, alias] = args;
  const usage = 'usage: atelier idle hold <project> --until YYYY-MM-DD --ask A-n   (a wait the owner agreed to: the idle alarm stays quiet until that date)\n       atelier idle release <project>\n       atelier idle show <project>';
  if (!['hold', 'release', 'show'].includes(verb) || !alias) throw new Error(usage);
  const idle = await import('../lib/idle.mjs');
  if (verb === 'show') return console.log(idle.describe(alias));
  if (verb === 'release') return console.log(idle.release(alias) ? `released: ${alias}'s idle alarm works as usual again.` : `nothing was held for ${alias}.`);
  const str = k => typeof flags[k] === 'string' ? flags[k] : '';
  idle.hold(alias, { until: str('until'), ask: str('ask') });
  console.log(idle.describe(alias));
}

// What the lead says: the words on the command line, or a file's whole text with --text-file. The file is the way for
// more than one line: agents run a .cmd (lib/agentcli.mjs shimText), and Windows ends a .cmd's arguments at the first
// line break, so a longer answer lost its other lines, its attachments and --about, and still said "Sent".
function sayText() {
  const words = args.slice(1).join(' '), file = flagText('text-file');
  if (flags['text-file'] === undefined) return words;
  if (!file) throw new Error('Name the file that holds your answer: --text-file <path>. Nothing was sent.');
  if (words) throw new Error('Give the answer as words or with --text-file, not both. Nothing was sent.');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new Error(`${path.resolve(file)} can't be read, so nothing was sent. Write your answer there first, or check the path.`); }
  return text.replace(/^\uFEFF/, '').trimEnd(); // PowerShell marks the start of a file, and most editors end it with a line break
}

// The lead's side of its conversation with the owner (lib/chat.mjs). It never makes an Inbox item.
function sayCmd() {
  const alias = need(0, 'project');
  project.load(alias);
  if (!chat.isLead(alias)) throw new Error(`only the ${alias} lead writes in its conversation with the owner. To reach the lead: atelier request --to lead "...".`);
  const m = chat.say(alias, { text: sayText(), attach: asks.attachList(flagText('attach')), about: chat.parseAbout(flagText('about')), upto: chat.handed(leadState(alias)).upto });
  console.log(`Sent ${m.id} to the owner in the conversation${m.files.length ? ` with ${m.files.length} file(s)` : ''}.`);
}

// The map's areas (C-65): anyone on the team may read them, only the project's lead says what one shows.
function areaCmd() {
  const alias = need(0, 'project');
  project.load(alias);
  const id = args[1], change = areaChange();
  if (change) {
    if (!id) throw new Error(`say which area: atelier area ${alias} <area> --line "..." (list them with: atelier area ${alias})`);
    if (!chat.isLead(alias)) throw new Error(`only the ${alias} lead sets what an area shows. To reach the lead: atelier request --to lead "...".`);
    setArea(alias, id, change);
    return console.log(`Saved for the area ${id}. The map shows it at its next refresh.`);
  }
  const all = areaList(alias);
  if (!all.length) return console.log(`${alias} has no areas yet: its map is made when the owner first opens it.`);
  if (!id) return console.log(all.map(a => `${a.id}  ${a.name}: ${a.line || '(nothing going on)'}  [now: ${a.current ? a.current.id : 'no picture'}]`).join('\n'));
  const a = all.find(x => x.id === id);
  if (!a) throw new Error(`There is no area "${id.slice(0, 60)}" in ${alias}. List them with: atelier area ${alias}`);
  const shown = p => { const file = !AGENT && pictureFile(alias, p.id, 'large'); return `  ${p.id}  ${p.name}${file ? `  (${file})` : ''}`; };
  console.log([`${a.id}  ${a.name}: ${a.line || '(nothing going on)'}`, 'The design now:', a.current ? shown(a.current) : '  no picture', ...(a.pics.length ? [`Other pictures, newest first${a.pics.length > 20 ? ` (20 of ${a.pics.length})` : ''}:`, ...a.pics.slice(0, 20).map(shown)] : [])].join('\n'));
}
// --line and --current, or null when neither was given. PowerShell drops an empty "", so "auto" also goes back.
function areaChange() {
  const change = {};
  for (const k of ['line', 'current']) {
    if (flags[k] === undefined) continue;
    if (typeof flags[k] !== 'string') throw new Error(`--${k} needs a value ("auto" goes back to Atelier's own).`);
    change[k] = flags[k] || 'auto';
  }
  return Object.keys(change).length ? change : null;
}
function agentArea() {
  const [alias, id] = args;
  ownProject(alias);
  if (!id) throw new Error(`say which area: atelier area ${alias} <area> --line "..." (list them with: atelier area ${alias})`);
  sendDrop({ kind: 'area', area: id, ...areaChange() }, () => `Saved for the area ${id}. The map shows it at its next refresh.`, { alias });
}

// The owner's notes on pictures (C-66). The lead reads them, takes them up and sends the changed picture; writing,
// "again" and closing are the owner's, in the dashboard, and have no command.
async function noteCmd() {
  const [alias, action] = args;
  project.load(need(0, 'project'));
  if (action && !['show', 'working', 'changed'].includes(action)) throw new Error(noteUsage());
  if (!action || action === 'show') {
    const ids = action ? [need(2, 'N-n')] : notes.list(alias).filter(n => n.state !== 'closed').map(n => n.id);
    if (!ids.length) return console.log(`no open picture notes in ${alias}`);
    for (const id of ids) console.log(`${await notes.forLead(alias, id)}\n`);
    return;
  }
  const change = noteChange(alias);
  if (!chat.isLead(alias)) throw new Error(`only the ${alias} lead answers the owner's picture notes. To reach the lead: atelier request --to lead "...".`);
  if (change.action === 'working') notes.working(alias, change.id, change.task);
  else sendChanged(alias, change.id, change);
  console.log(noteSaid(change));
}
function noteSaid({ action, id, task }) {
  return action === 'working' ? `${id} is marked as being worked on by ${task}.` : `${id}: the changed picture is with the owner, who decides whether it is right.`;
}
// working N-n <task> | changed N-n <file>, with the file as a full path: the owner side doesn't know where this runs.
function noteChange(alias) {
  const [, action, id, what] = args;
  if (!['working', 'changed'].includes(action) || !id || !what) throw new Error(noteUsage());
  if (action === 'working') return { action, id, task: what };
  let text = flagText('text');
  const file = flagText('text-file');
  if (flags['text-file'] !== undefined) {
    if (!file || text) throw new Error('Give what changed with --text or with --text-file <path>, one of them. Nothing was sent.');
    try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trimEnd(); } catch { throw new Error(`${path.resolve(file)} can't be read, so nothing was sent.`); }
  }
  // A bare name the lead put in its run folder is meant there when it isn't where the command runs.
  let full = path.resolve(what);
  if (!fs.existsSync(full)) {
    const inRun = path.resolve(agentRunFolder(`lead-${alias}`), what);
    if (!fs.existsSync(inRun)) throw new Error(`${full} isn't there, so nothing was sent.`);
    full = inRun;
  }
  return { action, id, file: full, text };
}
function noteUsage() { return 'usage: atelier note <alias> [show N-n | working N-n <task> | changed N-n <picture file> [--text "what changed"]]. Writing, reopening and closing a note are the owner\'s, in the dashboard.'; }
function agentNote() {
  const alias = need(0, 'project');
  ownProject(alias);
  const change = noteChange(alias);
  sendDrop(filled({ kind: 'note', ...change }), () => noteSaid(change), { alias });
}

function asksCmd() {
  const [alias] = args;
  project.load(alias);
  const list = asks.all(alias).filter(a => flags.all || ['open', 'unread', 'for-lead'].includes(a.status) || Date.now() - Date.parse(a.answer?.at || a.at) < 3 * 24 * 3600_000);
  if (!list.length) return console.log('nothing between you and the owner in the last 3 days');
  for (const a of list.slice(-30)) {
    console.log(`${a.id} ${a.at.slice(5, 16).replace('T', ' ')} [${a.kind}] ${a.status.toUpperCase()} · ${a.title}`);
    if (a.from === 'owner' && a.body !== a.title) console.log(`   owner: ${a.body}`);
    if (a.run) console.log(`   command (${a.run.shell}, ${a.run.state}): ${a.run.command}`);
    for (const t of a.thread) console.log(`   ${t.from}${t.verdict && t.verdict !== 'answer' ? ` (${t.verdict})` : ''}: ${t.text || '—'}`);
    if (a.run?.output || a.run?.error) console.log(`   output:\n${[a.run.error, ...(a.run.output || '').trim().split('\n').slice(-40)].filter(Boolean).map(l => `     ${l}`).join('\n')}`);
  }
}

async function dashboardCmd() {
  assertMayServe(); // before the crash log below, which is the owner's
  // The background service starts the dashboard with no window and nowhere for its output to go, so a crash left no
  // trace (29 Nov). Write down why it stopped; the scheduled task starts it again within 5 minutes.
  const crashLog = path.join(HOME, 'dashboard-errors.log');
  const died = (kind) => (err) => {
    // Another copy already serves the port: the scheduled task's every-5-minute start, nothing wrong.
    if (err?.code === 'EADDRINUSE') process.exit(0);
    try { fs.appendFileSync(crashLog, `${new Date().toISOString()} pid ${process.pid} ${kind}: ${err?.stack || err}\n`); } catch { /* nowhere to write */ }
    process.exit(1);
  };
  process.on('uncaughtException', died('crash'));
  process.on('unhandledRejection', died('unhandled rejection'));
  process.on('exit', code => { if (code) try { fs.appendFileSync(crashLog, `${new Date().toISOString()} pid ${process.pid} exited with code ${code}\n`); } catch { /* nowhere to write */ } });
  const { serve } = await import('../lib/dashboard.mjs');
  serve({ port: Number(flags.port) || 4747, lan: !!flags.lan, tailscale: !flags['no-tailscale'] });
}

// Starts the dashboard in the background if it isn't running, then opens it in the browser.
async function openCmd() {
  const port = Number(flags.port) || 4747;
  const up = await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false);
  if (!up) {
    assertMayServe(); // said here: the background copy's refusal would only reach its log
    const args = ['dashboard', '--port', String(port), ...(flags.lan ? ['--lan'] : []), ...(flags['no-tailscale'] ? ['--no-tailscale'] : [])];
    const out = fs.openSync(path.join(HOME, 'dashboard.log'), 'a');
    spawn(process.execPath, [path.join(PKG, 'bin', 'atelier.mjs'), ...args], { detached: true, stdio: ['ignore', out, out], windowsHide: true }).unref();
    for (let i = 0; i < 30 && !(await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)); i++) await new Promise(r => setTimeout(r, 200));
  }
  const { token, phoneAddress } = await import('../lib/dashboard.mjs');
  console.log(`Atelier dashboard: http://localhost:${port}`);
  // The sign-in key only to the owner's own terminal (audit 2026-12-20, finding 1): an agent's shell, or a log this
  // output is piped to, never sees it.
  if (process.stdout.isTTY && process.stdin.isTTY) console.log(`sign-in key (enter it once on this PC's browser): ${token()}`);
  else console.log('The sign-in key is shown only when you run `atelier open` in your own terminal (PowerShell or Windows Terminal: Git Bash\'s window doesn\'t count as one). A signed-in device can add another from Settings > Devices.');
  const ts = !flags.lan && !flags['no-tailscale'] && phoneAddress(port);
  if (ts) console.log(`on your phone, anywhere (Tailscale on): ${ts}`);
  // ATELIER_NO_BROWSER=1: a test's `atelier open`, so nothing opens on the owner's screen.
  if (process.platform === 'win32' && process.env.ATELIER_NO_BROWSER !== '1') {
    const browser = browserPath();
    if (browser) spawn(browser, [`http://localhost:${port}`], { detached: true, stdio: 'ignore' }).unref();
    else spawn('cmd', ['/c', 'start', '', `http://localhost:${port}`], { detached: true, stdio: 'ignore' }).unref();
  }
}

// Streams one line per event the lead should act on now: the owner's decisions in the dashboard and
// tasks that changed state. With --once (the lead runs it as a background command) it prints what arrived and
// exits, which wakes the lead; it costs nothing while it waits and never expires. Without it, it streams forever
// (under the Monitor tool, which ends it every 30 minutes, so leads let it lapse and missed the owner's answers).
// Where it got to is kept, so nothing that lands between one watch and the next is lost. The place is a global
// offset (events.mjs), so a rotation between two reads moves nothing: it used to be an offset into events.jsonl,
// and the fresh, short file after a rotation made the watch skip the owner's decisions. A mark kept before
// rotation existed is the same number, since there were no archives then.
async function watchCmd() {
  const [alias] = args;
  project.load(alias);
  const OWNER = new Set(['gate', 'charter', 'criterion-approve', 'criterion-accept', 'criterion-reject', 'criterion-retire', 'approved', 'answered', 'finding-confirmed', 'finding-dismissed', 'ruling', 'trust', 'reporting', 'autonomy', 'demoted', 'ask-answered', 'owner-note', 'checklist-approved', 'checklist-declined', 'checklist-judged', 'run-change-decided']);
  const TEAM = new Set(['done', 'review', 'needs-you', 'stalled', 'failed', 'requested', 'audit', 'finding-to-lead', 'push-failed', 'land-failed', 'needs-lead', 'budget-day', 'budget-warn', 'paced']);
  // The event names its project; an older line doesn't, so its own card is asked. Never the whole board: that is
  // thousands of files, and the owner's message would wait behind them.
  const mine = e => {
    if (e.id === alias || e.project) return e.id === alias || e.project === alias;
    try { return cards.load(e.id).meta.project === alias; } catch { return false; }
  };
  const once = !!flags.once;
  const mark = path.join(leadState(alias), 'watch.offset');
  const size0 = events.end();
  const kept = Number(fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : NaN);
  const toldFile = path.join(leadState(alias), 'watch-told.json');
  const told = readJson(toldFile, {});
  // A kept place more than a day of events back is from an old session; start from now rather than replay it all.
  // Not when the last watch was sitting on news for a plan hold: that can last days, and the news is still unread.
  let offset = once && kept >= 0 && kept <= size0 && (told.planHeld || size0 - kept < 2_000_000) ? kept : size0;
  // Written as it starts, not only at the first print: a first watch that died while holding team news for its
  // batch left no place, and the next one started from "now", past that news.
  if (once && kept !== offset) fs.writeFileSync(mark, String(offset));
  if (!once) console.log(`watching ${alias}: owner decisions and task changes will appear here`);
  // One watch per project, and the newest wins. A re-arm ends only the shell around the old copy, so that copy
  // can't tell it's orphaned and nobody reads its output: it must not be able to keep the new one out.
  const lock = path.join(leadState(alias), 'watch.lock');
  fs.writeFileSync(lock, String(process.pid));
  const lockHolder = () => { try { return Number(fs.readFileSync(lock, 'utf8').trim()) || 0; } catch { return 0; } };
  // An older copy's exit handler can delete the lock just after we wrote our number, and then no copy had it: this one
  // printed nothing the owner said. Only a lock that isn't there is taken ('wx' fails if another copy wrote first), so
  // one that merely can't be read this moment stays its holder's.
  const takeMissing = () => { try { fs.statSync(lock); } catch (e) { if (e.code === 'ENOENT') try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { /* another copy has it */ } } };
  process.on('exit', () => { if (lockHolder() === process.pid) fs.rmSync(lock, { force: true }); });
  process.stdout.on('error', () => process.exit(0));
  const swept = endOlderWatches(alias);
  const leadPidFile = path.join(project.dir(alias), 'lead.pid');
  // As the agent there is no lead.pid to read (owner state), and none is needed: the watch is in the lead's job
  // object, which Windows ends with the session.
  const myLead = !AGENT && fs.existsSync(leadPidFile) ? fs.readFileSync(leadPidFile, 'utf8').trim() : '';
  // Team news is held a few minutes so several lines make one wake (siftNews below). Only with --once: the
  // streaming form wakes nobody by exiting.
  const windowMs = once ? watchBatchMs() : 0;
  const planHolds = limits.watchGate({ everyMs: Math.min(windowMs || 60_000, 60_000) });
  let held = [], waiting = false;
  // The owner's messages in the conversation come from the conversation itself, whole, not from the event log. A lead
  // is handed each once, so what one watch printed the next doesn't repeat; without --once (somebody looking on)
  // nothing is marked as handed.
  const state = leadState(alias), readable = chat.mayRead(alias);
  let shown = 0;
  const talkNow = () => {
    if (!readable) return [];
    try { return chat.toHand(alias, state).filter(m => once || Date.parse(m.at) > shown); } catch { return []; }
  };
  if (!once) shown = Date.now();
  const printTalk = talk => {
    console.log(chat.forLead(alias, talk));
    if (once) chat.markHanded(state, talk); else shown = Date.parse(talk.at(-1).at);
  };
  const leaveAwake = () => {
    // For the Stop hook: this exit is about to wake the lead by itself (wakeOnItsWay).
    writeJson(path.join(state, 'watch-woke.json'), { at: Date.now() });
    console.log(`Act on this, then start the watch again: atelier watch ${alias} --once (in the background).`);
    process.exit(0);
  };
  const leadGone = () => {
    if (!myLead) return false;
    const now = fs.existsSync(leadPidFile) ? fs.readFileSync(leadPidFile, 'utf8').trim() : '';
    return now !== myLead || !alive(Number(myLead));
  };
  // The owner is waiting for the answer, so their message goes out by itself, before the start-up sweep, any other
  // news or anything that reads the board: on the owner's board (3,000 cards) those took it past 5 seconds, and the
  // lead wakes only when this process ends. News read but not printed is left for the next watch: the kept place (mark)
  // isn't past news still waiting, and goes back (behind) for lines that were to ride along with the next wake. Only
  // while the lock is ours: a copy that has been replaced, or whose lead has gone, would hand the message to nobody.
  let place = offset, behind = null;
  const talkFirst = () => {
    const talk = talkNow();
    if (!talk.length || lockHolder() !== process.pid || leadGone()) return;
    printTalk(talk);
    if (once && behind !== null) fs.writeFileSync(mark, String(behind));
    if (once) leaveAwake();
  };
  let sweeping = true;
  swept.then(() => { sweeping = false; });
  for (let n = 0; ; n++) {
    talkFirst();
    // The conversation is looked at more often than the log.
    if (n || !once || offset === size0) for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 400)); talkFirst(); }
    while (sweeping) { await Promise.race([swept, new Promise(r => setTimeout(r, 400))]); talkFirst(); }
    // The sweep can end the lock's last writer (start order and write order differ), so only a live holder
    // wins. Yielding to a dead one left no watch at all, and the lead stopped hearing the owner. Our own sweep must
    // have finished first: it takes about 3 s, longer than the first wait, so a newer copy yielded to the older
    // holder while its sweep was still ending that holder, and when the two landed together none was left.
    takeMissing();
    const holder = lockHolder();
    if (holder && holder !== process.pid) {
      if (alive(holder)) { if (once) console.log('a newer watch took over; nothing to do, and don\'t start another'); process.exit(0); }
      fs.writeFileSync(lock, String(process.pid));
    }
    if (n % 15 === 0 && leadGone()) { console.log('the lead session this watch belongs to has ended; stopping'); process.exit(0); }
    // The log was cleared by hand: start again from its end, as before.
    offset = Math.min(offset, events.end());
    const got = events.read({ afterOffset: offset });
    if (got.next <= offset && !waiting) continue;
    offset = Math.max(offset, got.next);
    for (const e of got.events) {
      if (!mine(e)) continue;
      // What this project's own lead did is no news to it. Only a line that names it is skipped: the runner, the
      // scheduler, another project's lead or an author nobody recorded all wake it.
      if (e.actor === 'lead' && e.by === `lead (${alias})`) continue;
      if (OWNER.has(e.type) || TEAM.has(e.type) || e.type === 'pushed') held.push(e);
    }
    const news = siftNews(held, { windowMs, pushTold: told.pushTold || 0, owner: t => OWNER.has(t),
      settled: e => { try { return settled(e, cards.load(e.id).meta.status); } catch { return false; } } });
    // News being held for more must be read again by the next watch if this one dies first, so the place stays
    // before it until it's printed.
    if ((waiting = news.waiting)) continue;
    // The same goes for news waiting out a plan hold (limits.watchGate).
    if (planHolds(news.lines, t => OWNER.has(t))) {
      if (!told.planHeld) { told.planHeld = true; writeJson(toldFile, told); }
      waiting = true;
      continue;
    }
    held = news.keep;
    // OWNER DECIDED only for a line that says the owner did it, or Atelier's own report that a command they approved has
    // run (asks.ran, before it recorded the owner). One that names nobody was taken for the owner's too, so any shell that could add a line to the
    // log could speak for them (audit finding 2). It still arrives, as team news.
    const owners = e => OWNER.has(e.type) && (e.actor === 'owner' || (e.actor === 'atelier' && e.type === 'ask-answered' && /^A-\d+ "[^\n]*" APPROVED and ran: /.test(e.msg || '')));
    const out = news.lines.map(e => `${owners(e) ? 'OWNER DECIDED' : 'TEAM'} · ${e.type} · ${e.id} · ${e.msg}`);
    // Say why old news is arriving only now, or the lead reads it as fresh. Not when an owner decision released it.
    if (told.planHeld && out.length && !news.lines.some(e => OWNER.has(e.type))) out.unshift('PLAN PACE · Atelier was holding work to stay on an even share of the week; it has caught up, so this news waited until now.');
    if (out.length) console.log(out.join('\n'));
    if (news.pushTold !== (told.pushTold || 0) || told.planHeld) { told.pushTold = news.pushTold; delete told.planHeld; writeJson(toldFile, told); }
    behind = held.length ? behind ?? place : null;
    fs.writeFileSync(mark, String(place = offset));
    if (once && out.length) {
      const team = (() => { try { return capacity.describe(alias); } catch { return ''; } })();
      if (team) console.log(team);
      // That read the whole board, which can take seconds: a message that came meanwhile goes along.
      const talk = talkNow();
      if (talk.length) printTalk(talk);
      leaveAwake();
    }
  }
}

// What the watch does with the news it has read: wake the lead now, hold it a little so more can arrive in the
// same wake, or not wake for it at all.
// Why: in two weeks of December 2026 the watch woke leads about 1,700 times at a cost of $1,045, one wake per event,
// and $367 of that went on wakes with nothing to decide (atelier/research/usage-waste-2026-12.md, row 6). A lead's
// turn re-reads its whole session, so five task changes a minute apart cost five turns where one would do. Now:
//  - the owner's decisions wake the lead at once, as before, and take everything held with them;
//  - team news waits up to 3 minutes from its first line for more, then prints as one batch;
//  - `paced` never wakes by itself (the lead should be idle too), nor does another `push-failed` in one outage; both
//    ride along with the next real wake. News about a task that has since moved on is dropped: a request the lead
//    has already ruled on, a pause or stall already resumed (lead-activity.mjs settled()).
// To turn it off: "watchBatchMin": 0 in ~/.atelier/config.json makes every line wake the lead, as it used to.
// ATELIER_WATCH_BATCH_MS is the tests' shorter wait.
function watchBatchMs() {
  const env = process.env.ATELIER_WATCH_BATCH_MS;
  if (env && Number(env) >= 0) return Number(env);
  const min = config().watchBatchMin;
  return (typeof min === 'number' && min >= 0 ? min : 3) * 60_000;
}
// items: this project's events since the last wake, oldest first (`pushed` among them only because it ends an
// outage; it's never shown). pushTold: when the lead was last woken for a push-failed (ms; 0 once a push worked).
// Returns { lines: the events to print, waiting: news is being held for more, keep: lines to carry to the next
// read when nothing is waiting, pushTold }.
function siftNews(items, { now = Date.now(), windowMs, pushTold = 0, owner, settled }) {
  if (!windowMs) return { lines: items.filter(e => e.type !== 'pushed'), waiting: false, keep: [], pushTold };
  // A push that fails again this long after the one the lead was told about is news again, even with no `pushed`
  // between: an outage that ends with nothing to push leaves no such line.
  const OUTAGE_MS = 6 * 3600_000;
  // A line that only rides along is dropped once it's this old: "the team is holding" from this morning would mislead.
  const RIDER_MS = 30 * 60_000;
  const wakers = [], shown = [];
  for (const e of items) {
    const at = Date.parse(e.ts) || now;
    if (e.type === 'pushed') { pushTold = 0; continue; }
    if (settled(e)) continue;
    let rider = e.type === 'paced';
    if (e.type === 'push-failed') {
      if (pushTold && at - pushTold < OUTAGE_MS) rider = true;
      else pushTold = at;
    }
    if (rider && now - at >= RIDER_MS) continue;
    shown.push(e);
    if (!rider) wakers.push(e);
  }
  if (!wakers.length) return { lines: [], waiting: false, keep: shown, pushTold };
  const first = Math.min(...wakers.map(e => Date.parse(e.ts) || now));
  if (!wakers.some(e => owner(e.type)) && now - first < windowMs) return { lines: [], waiting: true, keep: [], pushTold };
  return { lines: shown, waiting: false, keep: [], pushTold };
}

// The watch has just exited with news, and that exit is about to wake the lead by itself, so the Stop hook has
// nothing to add. Why: in a week of December 2026, 256 of the 278 "Your watch isn't running" blocks in lead sessions
// came a median 3.6 s (at most 9.8 s) after the watch had printed news and exited while the lead was finishing its
// message. Each sent the lead off to start a watch that the news, arriving next, made it start again. (The brief blamed
// watches started from PowerShell; the transcripts show the check was right, just early: only 2 blocks followed a
// fresh start.) It must be certain, since a lead let go with no watch and no wake coming hears nothing: the exit was
// seconds ago, the session's own record shows a finished background command still queued for the lead and not yet
// handed to it, and each exit excuses one stop only. Anything else, including a record that can't be read, sends the
// lead back as before.
// To turn it off: "watchWakeGraceSec": 0 in ~/.atelier/config.json.
function wakeOnItsWay(alias, transcript) {
  const sec = config().watchWakeGraceSec;
  const graceMs = (typeof sec === 'number' && sec >= 0 ? sec : 20) * 1000;
  const file = path.join(leadState(alias), 'watch-woke.json');
  const woke = readJson(file, {});
  if (woke.excused || !(Date.now() - woke.at < graceMs) || !transcript) return false;
  // The end of the record is enough, and a lead's can be tens of MB.
  let queued = 0;
  try {
    const size = fs.statSync(transcript).size, len = Math.min(size, 256 * 1024), buf = Buffer.alloc(len);
    const fd = fs.openSync(transcript, 'r');
    try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
    for (const line of buf.toString('utf8').split('\n')) {
      if (!line.includes('"queue-operation"')) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e.type !== 'queue-operation' || !(Date.parse(e.timestamp) >= woke.at - 5000)) continue;
      // enqueue: waiting for the lead. dequeue or remove: handed to it.
      if (e.operation === 'enqueue' && /<task-notification>[\s\S]*<status>completed/.test(e.content || '')) queued++;
      else if (e.operation === 'dequeue' || e.operation === 'remove') queued--;
    }
  } catch { return false; }
  if (queued <= 0) return false;
  writeJson(file, { ...woke, excused: true });
  return true;
}

// A watch is running for this project: the lock's holder is alive.
function watching(alias) {
  try { return alive(Number(fs.readFileSync(path.join(leadState(alias), 'watch.lock'), 'utf8').trim())); } catch { return false; }
}

// Where the lead's own bookkeeping (its watch's lock and place, the Stop hook's memory) lives: the project's folder
// owner side; as the agent, the lead's run folder, since the view is read-only and these aren't owner state.
function leadState(alias) {
  if (!AGENT) return project.dir(alias);
  const dir = agentRun(alias);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Copies from before the lock never look at it, so they're ended from here. Only older ones: two copies starting
// together can't end each other. That needs both ages read from Windows (ties go to the pid): a start worked out
// from process.uptime() runs late, so copies born milliseconds apart each took the other for older and both died.
// The match is on node's whole command line, so a shell or prompt that merely mentions the watch is left alone.
// Resolves when the sweep is over (or after 30 s, so a hung PowerShell can't stall the watch for good).
function endOlderWatches(alias) {
  if (process.platform !== 'win32') return Promise.resolve();
  // ATELIER_WATCH_SWEEP_DELAY_MS: a test's stand-in for a listing slowed by load (test/one-watch.test.mjs).
  const script = `$a = [regex]::Escape($env:ATELIER_WATCH_ALIAS);
    $me = Get-CimInstance Win32_Process -Filter "ProcessId=${process.pid}"; if (-not $me) { exit }
    if ($env:ATELIER_WATCH_SWEEP_DELAY_MS) { Start-Sleep -Milliseconds ([int]$env:ATELIER_WATCH_SWEEP_DELAY_MS) }
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
      Where-Object { ($_.CreationDate -lt $me.CreationDate -or ($_.CreationDate -eq $me.CreationDate -and $_.ProcessId -lt $me.ProcessId)) -and
        $_.CommandLine -match ('^"?[^"]*node(\\.exe)?"?\\s+"?[^"]*atelier\\.mjs"?\\s+watch\\s+' + $a + '\\s*$') } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  const env = { ...process.env, ATELIER_WATCH_ALIAS: alias };
  return new Promise(done => {
    const timer = setTimeout(done, 30_000);
    timer.unref();
    const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { env, stdio: 'ignore', windowsHide: true });
    ps.on('error', () => { clearTimeout(timer); done(); });
    ps.on('exit', () => { clearTimeout(timer); done(); });
  });
}

function charterCmd() {
  const [alias, action] = args;
  if (action === 'approve') {
    if (typeof flags.quote !== 'string') throw new Error('usage: atelier charter <alias> approve --quote "<your words>"');
    return console.log(`charter approved (${owner.approveCharter(alias, flags.quote)})`);
  }
  if (action === 'status') {
    const p = project.load(alias);
    const tampered = decisions.charterTampered(alias, resolveRepo(alias));
    return console.log(p.charter ? `approved ${p.charter.approvedAt.slice(0, 10)} (${p.charter.hash})${tampered ? ' — CHANGED SINCE APPROVAL' : ''}` : 'not approved yet');
  }
  throw new Error('usage: atelier charter <alias> approve|status');
}

function criteriaCmd() {
  const [alias, action, id] = args;
  project.load(alias);
  if (action === 'list' || !action) {
    const data = decisions.loadCriteria(alias);
    if (flags.json) return console.log(JSON.stringify(data, null, 2));
    if (!data.criteria.length) return console.log('no criteria yet');
    for (const lvl of decisions.LEVELS) {
      const list = data.criteria.filter(c => decisions.levelOf(c) === lvl);
      if (!list.length) continue;
      console.log(lvl === 'owner' ? "Owner outcomes (the owner's to approve):" : 'Team checks (the lead approves these):');
      for (const c of list) console.log(`  ${c.id.padEnd(6)} ${c.status.padEnd(14)} ${c.kind.padEnd(8)} ${c.statement}  [serves ${c.serves}]`);
    }
    return;
  }
  if (action === 'add') {
    const c = decisions.addCriterion(alias, { statement: args.slice(2).join(' ') || flags.statement, kind: flags.kind || 'test', verify: typeof flags.verify === 'string' ? flags.verify : '', serves: typeof flags.serves === 'string' ? flags.serves : '', level: typeof flags.level === 'string' ? flags.level : undefined });
    events.emit(alias, c.level === 'team' ? 'criterion-team' : 'criterion-draft', `${c.id}: ${c.statement}`);
    return console.log(c.level === 'team' ? `added team check ${c.id} (approved by you as lead; no owner approval needed)` : `added owner outcome ${c.id} (draft; the owner approves it in the dashboard)`);
  }
  if (action === 'request') {
    events.emit(alias, 'criteria-request', `please review drafts: ${decisions.loadCriteria(alias).criteria.filter(c => c.status === 'draft').map(c => c.id).join(', ')}`);
    return console.log('asked the owner to review draft criteria');
  }
  // Team checks are the lead's own: it may retire one (say, superseded by a newer check) without the owner.
  if (action === 'retire' && decisions.levelOf(decisions.findCriterion(decisions.loadCriteria(alias), id)) === 'team') {
    decisions.setStatus(alias, id, 'retired', 'lead', typeof flags.note === 'string' ? flags.note : '');
    events.emit(alias, 'criterion-retire', `${id} (team check, retired by the lead)`, byLead());
    return console.log(`${id} retired`);
  }
  if (['approve', 'retire', 'accept', 'reject'].includes(action)) {
    owner.criterion(alias, id, action, typeof flags.note === 'string' ? flags.note : '');
    return console.log(`${id} ${action}d`);
  }
  throw new Error('usage: atelier criteria <alias> list | add "<statement>" --kind test|property|review|owner [--level team|owner] --verify "<cmd>" --serves "<charter/R#/ruling>" | request | approve|retire|accept|reject <AC-n> (owner)');
}

function rulingCmd() {
  const [alias, action] = args;
  if (action !== 'add') throw new Error("usage: atelier ruling <alias> add '<the owner ruling>' [--source '<what prompted it>']");
  const text = args.slice(2).join(' ');
  if (!text) throw new Error('missing ruling text');
  const id = decisions.addRuling(resolveRepo(alias), text, typeof flags.source === 'string' ? flags.source : '');
  events.emit(alias, 'ruling', `${id}: ${text}`, byLead());
  console.log(`recorded ${id} in atelier/RULINGS.md. Commit it, and add a criterion if it can be checked mechanically.`);
}

function holdoutCmd() {
  const [alias, action, from] = args;
  if (action !== 'set' || !from || typeof flags.command !== 'string') throw new Error('usage: atelier holdout <alias> set <folder-with-tests> --command "<cmd; tests appear under .atelier-holdout/>"');
  // Replacing the hidden tests is the owner's call (audit 2026-12-20, finding 3): anyone else's set waits in their Inbox.
  if (owner.caller().role !== 'owner') {
    const r = owner.requestHoldout(alias, path.resolve(from), flags.command);
    return console.log(`asked the owner to store ${r.files.length} hidden test file${r.files.length === 1 ? '' : 's'} from ${r.from} (runs as: ${r.command}). Nothing changes until they approve it in the dashboard Inbox; if a file changes before then, they're asked again.`);
  }
  const r = owner.setHoldout(alias, path.resolve(from), flags.command);
  console.log(`holdout tests stored outside the repo (${r.files} file${r.files === 1 ? '' : 's'}); specialists won't see them. Runs as: ${flags.command}\nThe originals are still in ${r.from}: delete that folder from the repo so specialists can't read them.`);
}

function request() {
  const to = flags.to;
  const text = args.join(' ') || flags.text;
  if (typeof to !== 'string' || !text) throw new Error('usage: atelier request --to <role> "<what you need, why, and what done looks like>"');
  const fromId = typeof flags.from === 'string' ? flags.from : process.env.ATELIER_TASK;
  const from = fromId ? cards.load(fromId).meta : null;
  const alias = from?.project || (typeof flags.project === 'string' ? flags.project : '');
  if (!alias) throw new Error('can\'t tell which project this is for; pass --from <task> or --project <alias>');
  const p = project.load(alias);
  if (to !== 'lead' && !p.roster.some(r => r.role === to)) throw new Error(`${to} isn't on ${alias}'s roster (${p.roster.map(r => r.role).join(', ')}, or lead)`);
  const repoPath = resolveRepo(alias);
  const d = config().defaults;
  const id = cards.newId();
  cards.save({
    meta: {
      id, title: `Request: ${text.slice(0, 70)}${text.length > 70 ? '…' : ''}`, status: 'requested',
      project: alias, role: to, requested_by: fromId || '', kind: typeof flags.kind === 'string' ? flags.kind : '', repo: repoPath,
      base: from?.base || p.base || gitx.git(repoPath, 'symbolic-ref', '--short', 'HEAD').out || d.base,
      where: 'local', autonomy: d.autonomy, check: '', iterations: 6, hours: 2, priority: 2, iteration: 0,
      created: new Date().toISOString(),
    },
    body: `## Goal\n\n${text}\n\nRequested by ${fromId ? `task ${fromId} (${from.role || 'builder'}: ${from.title})` : 'the owner'}.\n`,
  });
  events.emit(id, 'requested', `${flags.kind ? `[${flags.kind}] ` : ''}${from?.role || 'owner'} → ${to}: ${text.slice(0, 100)}`, byLead());
  console.log(`filed request ${id} for ${to}. Keep working on anything that doesn't depend on it.`);
}

function close() {
  const id = need(0, 'id');
  const note = args.slice(1).join(' ');
  cards.update(id, { status: 'done', reason: note || 'closed by lead' });
  events.emit(id, 'done', note || 'closed by lead', byLead());
  console.log(`${id} closed`);
  schedule();
}

function overrule(alias, text) {
  if (!text) throw new Error('usage: atelier overrule <alias> "<what you proposed> → <what the owner wanted>"');
  const p = project.load(alias);
  p.overrules.push({ at: new Date().toISOString(), text });
  project.save(p);
  events.emit(alias, 'overrule', text);
  console.log(`logged overrule #${p.overrules.length} for ${alias}`);
}

function verify(kind) {
  const root = typeof flags.dir === 'string' ? flags.dir : process.cwd();
  const problems = [];
  if (kind === 'design') {
    const doc = path.join(root, 'atelier', 'DESIGN.md');
    if (!fs.existsSync(doc)) problems.push('atelier/DESIGN.md is missing');
    else {
      const text = fs.readFileSync(doc, 'utf8');
      for (const s of ['Flows', 'Visual system', 'Screens', 'States', 'Responsive', 'Accessibility', 'Copy']) {
        if (!new RegExp(`^##\\s+${s}\\b`, 'im').test(text)) problems.push(`atelier/DESIGN.md has no "## ${s}" section`);
      }
    }
    const screens = listFiles(path.join(root, 'atelier', 'design')).filter(f => f.endsWith('.html'));
    if (!screens.length) problems.push('atelier/design/ has no HTML screens or wireframes');
  } else if (kind === 'contracts') {
    if (!fs.existsSync(path.join(root, 'atelier', 'contracts', 'README.md'))) problems.push('atelier/contracts/README.md (the index) is missing');
    if (listFiles(path.join(root, 'atelier', 'contracts')).length < 2) problems.push('atelier/contracts/ needs at least one contract file besides README.md');
  } else if (kind === 'research') {
    const rel = args[1];
    if (!rel) throw new Error('usage: atelier verify research <report.md>');
    const file = path.resolve(root, rel);
    if (!fs.existsSync(file)) problems.push(`${rel} is missing`);
    else problems.push(...checklist.researchProblems(fs.readFileSync(file, 'utf8')));
  } else throw new Error('usage: atelier verify design|contracts|research <report.md>');
  if (problems.length) { console.log(problems.map(p => `✗ ${p}`).join('\n')); process.exit(1); }
  console.log(`✓ ${kind} looks complete`);
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath ?? e.path, e.name));
}

// Claude asks "Do you trust the files in this folder?" the first time it runs in a folder, and a lead in a minimised
// window waits on that question unseen. Realmillion's first lead (4 Dec) sat on it for 20 minutes and looked like it
// had vanished. Whether to trust a folder is the owner's call, so Atelier never answers it for them: their own lead
// asks them, and one under the agents' account only starts where they have said yes already (lib/tick.mjs).
function lead(alias) {
  const p0 = project.load(alias);
  const repoPath = resolveRepo(alias);
  // ATELIER_LEAD_CLAUDE: a test's stand-in .mjs for claude, run with node. It needs no terminal of its own, and asks
  // nothing about trust unless the test wants that step too (ATELIER_LEAD_TRUST=1).
  const stub = process.env.ATELIER_LEAD_CLAUDE;
  const asksTrust = !stub || process.env.ATELIER_LEAD_TRUST === '1';
  // Under the agent account (or ATELIER_AGENT_CLONES in tests) claude runs as the agent in its own checkout,
  // started by the bridge with its own hidden console, so this wrapper needs no terminal (design section 5).
  // Read at every launch: the owner may have switched the account on or off since this loop began.
  let asAgent = agentgit.enabled();
  // One lead per project: a second start (the supervisor and the owner at once, or two quick passes) does nothing.
  const loopFile = path.join(project.dir(alias), 'lead.loop');
  const held = (fs.existsSync(loopFile) && fs.readFileSync(loopFile, 'utf8').trim()) || '';
  const starting = /^starting (\d+)$/.exec(held);
  const opener = process.env.ATELIER_LEAD_OPENED === alias; // the hidden console this process's opener started
  if (starting && !opener && Date.now() - Number(starting[1]) < 30_000) return console.log(`the ${alias} lead is already starting`);
  // The number is only believed when that process still is this project's lead (tick.isLeadProcess).
  if (!starting && Number(held) && Number(held) !== process.pid && alive(Number(held)) && isLeadProcess(alias, Number(held))) return console.log(`the ${alias} lead is already running (pid ${held})`);
  // The owner's own lead. Untrusted: the window opens normal-sized so the question can be seen, and the owner is told
  // in the Inbox. True when it goes on in a console of its own, which takes a few seconds to start its loop; the slot
  // is held meanwhile so nothing else opens one.
  const opensElsewhere = () => {
    const trusted = folderTrusted(repoPath);
    if (!trusted) {
      tellOwnerOfLead(alias, LEAD_WAITS_FOR_TRUST, `The first time Claude works in a folder it asks whether you trust it, and the lead can't start until you answer. Find the window called "${alias} lead" on your taskbar and choose "Yes, proceed". You only do this once per project.`);
    }
    if (!stub && needsTerminal(['lead', alias], `${alias} lead`, { show: !trusted })) {
      fs.writeFileSync(loopFile, `starting ${Date.now()}`);
      return true;
    }
    if (!trusted) console.log(`\nClaude is about to ask whether you trust ${repoPath}. Choose "Yes, proceed" so the ${alias} lead can start.\n`);
    return false;
  };
  if (!asAgent && opensElsewhere()) return;
  fs.writeFileSync(loopFile, String(process.pid));
  let promptFile, cwd, runFolder;
  const base = p0.base || gitx.git(repoPath, 'symbolic-ref', '--short', 'HEAD').out || 'main';
  // Rewritten at every (re)launch, so a restart always picks up the latest lead instructions. As the agent it goes
  // in the lead's run folder (the account can't read ~/.atelier), with the checkout refreshed and receipts\ sealed.
  const writePrompt = () => {
    const tpl = fs.readFileSync(path.join(PKG, 'roles', 'lead.md'), 'utf8').replace(/^---[\s\S]*?---\r?\n/, '');
    const text = tpl.replaceAll('{{alias}}', alias);
    cwd = repoPath; runFolder = ''; promptFile = path.join(project.PROJECTS, `${alias}.lead.md`);
    if (!asAgent) return fs.writeFileSync(promptFile, text);
    ({ cwd, promptFile, run: runFolder } = agentcli.prepareLead(alias, repoPath, { base, prompt: text }));
  };
  const settings = agentcli.leadSettings(alias);
  fs.writeFileSync(path.join(project.dir(alias), 'lead.wanted'), new Date().toISOString());
  const stopFlag = path.join(project.dir(alias), 'lead.stop');
  const restartFlag = path.join(project.dir(alias), 'lead.restart');
  fs.rmSync(stopFlag, { force: true });
  // A stronger model the lead can consult when it chooses (Claude Code's advisor). config.leadAdvisor: a model, or
  // 'off'. Left out while that model is blocked, or its allowance is used up (lib/models.mjs); back at the next launch.
  const advisor = () => { const a = config().leadAdvisor === 'off' ? '' : config().leadAdvisor || 'claude-fable-5-2'; return a && !models.blocked(a) && !models.outUntil(a) ? a : ''; };
  // The session before this one has ended: its chat must not stay in the Claude app twice (lib/lead-chats.mjs).
  const setAside = () => { try { leadChats.setAside(alias); } catch { /* the scheduler's next pass */ } };
  const off = (title, body, why) => {
    giveUpLead(alias, title, body);
    console.error(`the ${alias} lead wasn't started: ${why}`);
    process.exit(1);
  };
  const launch = first => {
    fs.rmSync(restartFlag, { force: true });
    setAside();
    asAgent = agentgit.enabled();
    if (!asAgent && !first && opensElsewhere()) process.exit(0);
    if (asAgent && asksTrust && !folderTrusted(repoPath, false)) return off(LEAD_NOT_TRUSTED, leadNotTrusted(alias, repoPath), `you haven't told Claude you trust ${repoPath}`);
    if (asAgent) {
      try {
        writePrompt();
        if (asksTrust) agentcli.trustLead(alias);
      } catch (e) { return off(LEAD_NOT_OPENED, leadCouldntStart(alias, e.message), e.message); }
    } else writePrompt();
    const team = project.teamModel(alias);
    const claudeArgs = ['--remote-control', `${alias} lead`, '--permission-mode', 'dontAsk',
      '--model', project.leadModel(alias), ...(team?.effort ? ['--effort', team.effort] : []),
      '--append-system-prompt-file', promptFile, '--settings', JSON.stringify({ ...settings, ...(advisor() && { advisorModel: advisor() }) }),
      first ? 'Start your shift.' : 'Fresh restart: start your shift. Read atelier/PLAN.md and atelier/LEDGER.md first; nothing from before the restart is in your memory.'];
    const since = leadBegan(alias, { agent: asAgent, cwd, root: asAgent ? agentSetup().root : '' });
    const child = asAgent
      ? spawnAgent(stub ? process.execPath : 'claude', [...(stub ? [stub] : []), ...agentcli.forAgent(claudeArgs)], { mode: 'console', cwd, vars: { ATELIER_ROLE: 'lead', ATELIER_PROJECT: alias, ATELIER_ROOT: cwd } })
      : spawn(stub ? process.execPath : 'claude', [...(stub ? [stub] : []), ...claudeArgs], { cwd: repoPath, stdio: 'inherit', env: atelierEnv({ role: 'lead', project: alias }, '', repoPath) });
    fs.writeFileSync(path.join(project.dir(alias), 'lead.pid'), String(child.pid));
    events.emit(alias, 'lead', first ? 'lead started' : 'lead restarted fresh');
    const keeper = asAgent && leadKeeper(alias, repoPath, base, cwd, runFolder, since);
    let said = ''; // the bridge's own words, when it can't start anything
    child.stderr?.on('data', d => { said = (said + d).slice(-2000); });
    child.stdout?.resume(); // unread, it would hold 'close' back
    child.on('close', code => {
      if (keeper) keeper.stop();
      setAside();
      // The dashboard's "restart lead" ends the session with a restart flag; anything else ends the loop.
      if (fs.existsSync(restartFlag) && !fs.existsSync(stopFlag)) return launch(false);
      const why = code === 70 && /^atelier bridge: (.+)/m.exec(said)?.[1];
      if (why && !fs.existsSync(stopFlag)) return off(LEAD_NOT_OPENED, leadCouldntStart(alias, why), why);
      process.exit(code ?? 0);
    });
  };
  launch(true);
}

// What the wrapper does owner side while the lead runs as the agent: every minute (and once more at the end) it
// takes the lead's planning commits onto the owner's base if they touch only what the lead owns, telling the lead
// on its watch when they don't, and records the trusted files the lead's hooks wrote before (lead-transcript.txt,
// its spend) from the transcript in the account's home\claude. ATELIER_LEAD_KEEP_MS: tests' shorter interval.
// Twice a second it also takes in what the lead's commands dropped in its out\ folder: until C-49 nothing in Atelier
// called ingestRun, so as the agent a lead's answer (and every other drop) would have waited for ever.
function leadKeeper(alias, repo, base, cwd, runFolder, since) {
  const told = new Set();
  const pass = () => {
    agentcli.landLeadPass(alias, repo, base, { told, emit: events.emit });
    const t = agentcli.leadTranscript(cwd, undefined, since);
    if (t) {
      fs.writeFileSync(path.join(project.dir(alias), 'lead-transcript.txt'), t.file);
      try { budget.recordLead(alias, t.session, t.file); } catch { /* a transcript mid-write: the next pass */ }
    }
  };
  const timer = setInterval(pass, Number(process.env.ATELIER_LEAD_KEEP_MS) || 60_000);
  const drops = setInterval(() => ingestRun(runFolder), 500);
  return { stop() { clearInterval(timer); clearInterval(drops); ingestRun(runFolder); pass(); } };
}

// Claude Code may put only the start of a long hook text in front of the lead (about 10,000 characters, as far as we
// know). So when the owner's messages are in a text near that, they are also kept whole in a plain file, and the text
// opens by naming it.
function wholeTalk(alias, talk, text) {
  if (!talk.length || text.length <= 8000) return text;
  const file = path.join(leadState(alias), 'chat-waiting.txt'), tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, chat.forLead(alias, talk)); renameRetry(tmp, file); } catch { return text; } // the hook must still speak
  return `THE OWNER WROTE TO YOU, and this text may be cut short before you see all of it. Every word of theirs is in ${file}: read that file first.\n${text}`;
}

// SessionStart hook for the lead: hands it the decision layer and ledger as fresh context.
function leadContext(alias) {
  // Record this session's transcript from its start, not only once it finishes a turn: a lead whose first turn
  // dies on an API error never reaches its Stop hook (lib/tick.mjs restartErroredLeads reads this).
  // As the agent, the owner-side wrapper records it instead (leadKeeper), and the lead's files are its own checkout.
  if (!process.stdin.isTTY && !AGENT) try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    if (input.transcript_path) fs.writeFileSync(path.join(project.dir(alias), 'lead-transcript.txt'), input.transcript_path);
    leadChats.note(alias, input.session_id, input.transcript_path);
  } catch { /* still give the context */ }
  const repo = AGENT ? process.env.ATELIER_ROOT || process.cwd() : resolveRepo(alias);
  const p = project.load(alias);
  const crit = decisions.loadCriteria(alias).criteria;
  const talk = chat.mayRead(alias) ? chat.unanswered(alias) : [];
  const parts = [
    `You are the lead for ${alias}. Your memory may have just been reset. The files are the source of truth; re-read them before acting.`,
    `Phase: ${project.nextPhase(p)} · trust ${p.trust} · reporting ${project.dials(p).reporting} · autonomy ${p.autonomy || 'pr'}`,
    (d => `Spend today: $${d.spent} of the $${d.limit} daily budget (tasks $${d.tasks}, you $${d.lead}); default task budget $${budget.limits(alias).task}. Plan usage: ${limits.describe()}. Run \`atelier costs ${alias}\` before sizing tasks.`)(budget.today(alias)),
    `The owner approves these phases personally: ${project.dials(p).ownerGates.join(', ') || 'none'}; the others you approve via \`atelier gate ... request\`. Write everything the owner reads in a ${project.dials(p).summaryStyle} style.`,
    'Start your watch now: run `atelier watch ' + alias + ' --once` as a background command (Bash or PowerShell, with run_in_background; not the Monitor tool). It exits, and so wakes you, the moment the owner decides something, and within a few minutes of news from your team (several changes arrive as one batch); start it again each time it says so. It costs nothing while it waits and never expires.',
    p.github?.problem ? `WARNING: work is not reaching GitHub: ${p.github.problem}. Fix what you can (for example merge origin into the base branch); tell the owner if it needs their GitHub sign-in.` : '',
    decisions.charterTampered(alias, repo) ? 'WARNING: atelier/CHARTER.md changed since the owner approved it. Tell the owner immediately.' : '',
    p.charter ? 'The charter is approved: atelier/CHARTER.md.' : 'The charter is not approved yet: drafting it with the owner comes first.',
    (n => n ? `The auditor has ${n} item(s) for you to fix: \`atelier audit ${alias} findings --lead\`. Fix or delegate them, then \`atelier audit ${alias} fixed F-n --note "what changed"\`.` : '')(auditor.loadFindings(alias).filter(f => ['confirmed', 'sent-to-lead'].includes(f.status)).length),
    (o => o.length ? `In the owner's Inbox from you, unanswered: ${o.map(x => `${x.id} ${x.title}`).join('; ')}. Their answers arrive on your watch as ask-answered.` : '')(asks.forOwner(alias).filter(x => x.status === 'open')),
    (n => n.length ? `The owner wrote to you and is waiting for a reply: ${n.map(x => `${x.id} "${x.body.slice(0, 200)}"`).join('; ')}. Reply with atelier ask ${alias} reply <A-n> "...".` : '')(asks.forLead(alias)),
    talk.length ? chat.forLead(alias, talk) : '',
    (r => r ? `Current checklist: round ${r.n} (${r.status}), ${checklist.progress(alias, r).say}: ${r.goal}. Lines: ${r.items.map(i => `${i.id} ${i.status}`).join(', ')} (atelier checklist ${alias}). Build only these; no new checklist until the owner has reviewed this one.` : `No checklist is open, so no new work can start. Propose the next small round now: atelier checklist ${alias} propose (see Small rounds in your instructions).`)(checklist.current(alias)),
    `Criteria: ${crit.length ? crit.map(c => `${c.id} ${c.status}`).join(', ') : 'none yet'} (atelier criteria ${alias} list)`,
    'Read now: atelier/CHARTER.md, atelier/RULINGS.md, atelier/PLAN.md, atelier/LEDGER.md. Then run `atelier digest` and `atelier board ' + alias + '`.',
  ].filter(Boolean);
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: wholeTalk(alias, talk, parts.join('\n')) } }));
  chat.markHanded(leadState(alias), talk);
}

// Stop hook for the lead. It may go idle when nothing is waiting on it; its live watch wakes it for
// anything new. It's sent back only for concrete items, only within today's budget, and never more than
// twice for the same list (or six times an hour), so it can't loop or burn tokens spinning.
async function leadStopHook(alias) {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input = {};
  try { input = JSON.parse(raw); } catch { /* still decide */ }
  // A landing that ends after this is news to the lead (turnEndedSince).
  writeJson(path.join(leadState(alias), 'turn-ended.json'), { at: Date.now() });
  // As the agent these are the wrapper's to record (leadKeeper): they are owner state.
  if (input.session_id && !AGENT) budget.recordLead(alias, input.session_id, input.transcript_path);
  if (!AGENT) try { leadChats.note(alias, input.session_id, input.transcript_path); } catch { /* still decide */ }
  // The tick's wake-up reads this to tell an idle lead from a busy one (lib/tick.mjs wakeIdleLeads).
  if (input.transcript_path && !AGENT) fs.writeFileSync(path.join(project.dir(alias), 'lead-transcript.txt'), input.transcript_path);
  // Going idle with no watch running means the owner's answers reach nobody until a restart. The watch costs
  // nothing while it waits, so this holds even when the day's budget is spent.
  const talk = chat.mayRead(alias) ? chat.unanswered(alias) : [];
  if (!input.stop_hook_active && !watching(alias)) {
    if (wakeOnItsWay(alias, input.transcript_path)) return;
    chat.markHanded(leadState(alias), talk);
    return console.log(JSON.stringify({ decision: 'block', reason: wholeTalk(alias, talk, `Your watch isn't running, so the owner's answers and your team's news would not reach you. Start it now as a background command (Bash or PowerShell, with run_in_background): atelier watch ${alias} --once. It costs nothing while it waits and wakes you when something arrives. ${talk.length ? `Then answer the owner:\n${chat.forLead(alias, talk)}` : 'Then stop.'}`) }));
  }
  const day = budget.today(alias);
  // An owner waiting for an answer is worth a turn even then; the rest of the list isn't.
  const hold = day.over || !!limits.waitUntil();
  if (hold && !talk.length) return;
  const asked = !hold && !input.stop_hook_active && chatAsk(alias, input);
  if (asked) return console.log(JSON.stringify({ decision: 'block', reason: `You asked the owner something in the chat ("${asked}"). The owner decides in the dashboard, not the chat: send it with atelier ask ${alias} approval|question|feedback "<title>" --body "..." (attach screenshots or recordings with --attach or --task), then say in one line that it's in their Inbox. If the owner has to run something on their PC (copy files, write a ticket, start a paid run), don't ask them to paste it: add --run "<command>" to the approval and the dashboard runs it when they approve, with the result coming back to you. If it was only a rhetorical line and nothing waits on the owner, just stop.` }));
  const p = project.load(alias);
  const mine = cards.all().map(c => c.meta).filter(m => m.project === alias);
  // [key, line]: each waiting item is raised once, and again only if it still waits 12 hours later, so the lead
  // isn't made to re-explain the same items (and spend on it) every time it goes idle.
  let items = [
    ...mine.filter(m => m.status === 'requested').map(m => [`req:${m.id}`, `request ${m.id} (${m.title}) is waiting for your ruling`]),
    ...mine.filter(m => m.status === 'paused' && /^for the lead:/.test(m.reason || '')).map(m => [`paused:${m.id}`, `task ${m.id} ${m.reason.replace(/^for the lead: /, '').split(';')[0]}: extend, land or cancel it`]),
    ...mine.filter(m => m.status === 'stalled').map(m => [`stalled:${m.id}`, `task ${m.id} stalled: resume or replan it`]),
    ...mine.filter(m => m.status === 'review').map(m => [`review:${m.id}`, `task ${m.id} is ready for review: ${(m.reason || '').slice(0, 80)}`]),
  ];
  const fixes = auditor.loadFindings(alias).filter(f => ['confirmed', 'sent-to-lead'].includes(f.status));
  if (fixes.length) items.push([`fix:${fixes.map(f => f.id).join(',')}`, `${fixes.length} auditor item(s) to fix or delegate (atelier audit ${alias} findings --lead)`]);
  if (p.github?.problem) items.push([`gh:${p.github.problem}`, `work isn't reaching GitHub: ${p.github.problem}`]);
  const round = checklist.current(alias);
  if (!round && p.gates?.spec?.status === 'approved') items.push([`no-round:${checklist.rounds(alias).length}`, `no checklist is open, so the project isn't moving: propose the next small round (atelier checklist ${alias} propose ...)`]);
  for (const i of round?.status === 'active' ? round.items.filter(i => i.status === 'sent-back') : []) items.push([`back:${i.id}:${i.judgedAt}`, `the owner sent back ${i.id} ("${i.text}"): ${i.feedback}`]);
  const idle = checklist.idleLines(round, mine);
  if (idle.length) items.push([`idle:${idle.map(i => i.id).join(',')}`, `your team is idle: round ${round.n} still has ${idle.map(i => `${i.id} ("${i.text}")`).join(', ')} with no task working on it. Start the work now. If it can't be built yet (it waits on another team, or on something only the owner can do), tell the owner in the Inbox now with options: wait, a cheaper partial step, or move it to the next round so they can review the rest (with their agreement: atelier checklist ${alias} move <C-n> --owner "<their words>"). Never wait silently. If they already have that question in their Inbox, just stop.`]);
  for (const n of asks.forLead(alias)) items.push([`note:${n.id}:${n.thread.length}`, `the owner wrote to you (${n.id}): "${n.body.slice(0, 160)}". Act on it, then answer with atelier ask ${alias} reply ${n.id} "..."`]);
  if (hold) items = [];
  if (talk.length) items.unshift([`chat:${talk.at(-1).id}`, chat.forLead(alias, talk)]);
  if (!items.length) return;
  const stateFile = path.join(leadState(alias), 'lead-continue.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* first time */ }
  const told = st.told || {}, now = Date.now();
  const fresh = items.filter(([k]) => !(now - (told[k] || 0) < 12 * 3600_000));
  if (!fresh.length) return;
  for (const [k] of fresh) told[k] = now;
  for (const k of Object.keys(told)) if (now - told[k] > 24 * 3600_000) delete told[k];
  fs.writeFileSync(stateFile, JSON.stringify({ told }));
  const withTalk = fresh.some(([k]) => k.startsWith('chat:'));
  if (withTalk) chat.markHanded(leadState(alias), talk);
  console.log(JSON.stringify({ decision: 'block', reason: wholeTalk(alias, withTalk ? talk : [], `Before going idle, these are waiting on you (today's spend $${day.spent} of $${day.limit}):\n- ${fresh.map(([, t]) => t).join('\n- ')}\nHandle each, or note in LEDGER.md why it waits, then stop. You won't be asked about these again for 12 hours; your watch wakes you for anything new.`) }));
}

// The lead's last chat message, when it asks the owner to approve or choose something and no Inbox message
// (atelier ask, gate or criteria request) went out this turn. Returns the asking sentence, or ''.
function chatAsk(alias, input) {
  const ASKING = /\b(approve|approval|sign[- ]?off|go[- ]ahead|should I|shall I|want me to|do you want|would you like|which (one|option|do you|would you)|your call|ok to|okay to|let me know|prefer)\b/i;
  let lines = [];
  try { lines = fs.readFileSync(input.transcript_path, 'utf8').trim().split('\n').slice(-400).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { /* no transcript */ }
  // This turn starts at the owner's (or a hook's) last real message, not at a tool result.
  const isPrompt = e => e.type === 'user' && (typeof e.message?.content === 'string' || e.message?.content?.some?.(c => c.type === 'text'));
  let start = lines.length - 1;
  while (start > 0 && !isPrompt(lines[start])) start--;
  const turn = lines.slice(start);
  const said = input.last_assistant_message || [...turn].reverse().find(e => e.type === 'assistant' && e.message?.content?.some?.(c => c.type === 'text'))?.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n') || '';
  const parts = said.split(/(?<=[.?!:])\s+|\n+/).map(s => s.trim());
  // A question to the owner, or a request to run something by hand ("paste this in a terminal").
  const sentence = parts.find(s => s.endsWith('?') && ASKING.test(s)) || parts.find(s => /\b(paste|in (your|a) terminal|run (this|it|that|one) (line|command))\b/i.test(s));
  if (!sentence) return '';
  const sent = turn.some(e => e.type === 'assistant' && e.message?.content?.some?.(c => c.type === 'tool_use' && /\batelier\s+(ask\s|(gate|criteria)\s.*?\brequest\b)/.test(JSON.stringify(c.input || {}))));
  return sent ? '' : sentence.slice(0, 160);
}

async function guardHook() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  const reason = guard.check(input);
  if (reason) { process.stderr.write(reason + '\n'); process.exit(2); }
}

function parseArgs(list) {
  const flags = {}, args = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = list[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i++; }
    } else args.push(a);
  }
  return { flags, args };
}

function need(i, name) {
  if (!args[i]) throw new Error(`missing <${name}>`);
  return args[i];
}

function num(v, fallback) {
  return v === undefined || v === true ? fallback : Number(v);
}
