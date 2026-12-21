// Who's on each team right now and what each is doing: the one count the sidebar badge, the Office, the project
// page and Tuesday (the phone connector, lib/mcp.mjs) all read, so they can't disagree (F-26: Tuesday counted
// "what is running" her own way and said a different number from the dashboard).
// It lived in lib/dashboard.mjs, but the connector may not load that (it holds the access token and act()), nor
// the runner, the auditor or idle.mjs. So this module is read-only and small on purpose: it imports only home,
// project, card, events and lead-activity, never makes a folder (no project.dir(), no runDir()), and never tidies
// anything it finds (a stale audit lock is the auditor's to remove, not a reader's).
import fs from 'node:fs';
import path from 'node:path';
import { paths, alive } from './home.mjs';
import * as project from './project.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as leadNow from './lead-activity.mjs';

// A task closed as done because it was cancelled, replaced or a duplicate isn't finished work: its reason says so.
export const NOT_DONE = /\b(?:cancelled|superseded|duplicate of|folded into)\b/i;
export const closedNotDone = c => !!c && /^(?:done|failed)$/.test(c.status || '') && NOT_DONE.test(c.reason || '');

// A task the lead is bringing in right now (atelier land runs the full tests on the latest build).
export const landing = tasks => tasks.find(t => t.landing && alive(Number(t.landing_pid))) || null;

// The states that count as working. A paced task (held for the plan window) is running but not working.
export const BUSY = new Set(['working', 'reviewing', 'auditing']);

// The one place that decides who's on the team right now and what each is doing. `s` is the project's summary
// (alias, tasks, roster, reviewer, lastAudit), `lead` is leadState(alias).
export function team(s, lead) {
  const a = s.alias;
  const out = [];
  const now = lead.running ? leadNow.forProject(a) : null;
  // Bringing finished work in (atelier land) runs the full tests for minutes after the lead's turn has ended.
  const bringing = landing(s.tasks);
  const leadBusy = lead.running && (!!bringing || (now ? now.busy : leadActive(a)));
  out.push({ kind: 'lead', who: 'Lead', state: lead.running ? (leadBusy ? 'working' : 'duty') : 'away', href: bringing ? `#/t/${bringing.id}` : `#/p/${a}/overview`,
    what: lead.running ? (bringing ? `Bringing in “${bringing.title}”: full tests on the latest build, started ${new Date(bringing.landing).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : leadBusy ? now?.doing || 'Planning and delegating' : 'Watching for your decisions') : 'Off',
    meta: lead.running ? `"${a} lead" in the Claude app` : 'start it from the project page' });
  const active = s.tasks.filter(t => ['running', 'needs-you', 'stalled'].includes(t.status));
  for (const t of active) {
    const reviewing = /in review/.test(t.reason || '');
    // A task the runner holds for the plan window stays running but is not working: no quiet flag, no ETA (owner ruling).
    const paced = t.status === 'running' && /^paced:/.test(t.reason || '');
    const state0 = t.status === 'needs-you' ? 'needs' : t.status === 'stalled' ? 'stuck' : paced ? 'paced' : reviewing ? 'reviewing' : 'working';
    const n = t.live?.current?.n || t.iteration || 0;
    const doing = t.status === 'running' ? nowDoing(t.id) : {};
    // No word for a long while, with no plan hold and no long check to explain it: maybe stuck (F-33). It stays a
    // running task, but is not counted as working and promises no time left.
    const quiet = state0 === 'working' || state0 === 'reviewing' ? !t.gate && (doing.quietMin || 0) >= STUCK_MIN : false;
    const state = quiet ? 'quiet' : state0;
    out.push({ kind: reviewing ? 'reviewer' : 'task', id: t.id, role: t.role || 'builder', who: reviewing ? 'reviewer' : (t.role || 'builder'), state, href: `#/t/${t.id}`,
      what: t.title, reviewingFor: reviewing ? (t.role || 'builder') : null,
      iteration: t.iteration || 0, iterations: t.iterations, eta: paced || quiet ? null : t.eta, resumesAt: paced ? resumesAt(t.reason) : null, live: t.live, budget: t.budget, cost: (t.cost || 0) + (t.liveCost || 0), spend: Number(((t.cost || 0) + (t.liveCost || 0)).toFixed(2)), now: t.now,
      prog: n && t.iterations ? [n, Number(t.iterations), 'try'] : null, ...doing, ...(quiet ? { quietWhy: `No word from it for ${doing.quietMin} min; it may be stuck` } : {}), ...(paced ? { quietMin: 0 } : {}),
      // A finished task sitting through a long check isn't quiet: it says which check, and since when.
      ...(t.status === 'running' && t.gate ? { step: `Checking ${t.gate}, since ${new Date(t.gate_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`, quietMin: 0, lastAt: t.gate_at } : {}) });
  }
  // A task that finished in the last few minutes: its role's desk says so for a moment (the green window).
  const finished = new Map();
  for (const t of s.tasks) if (t.status === 'done' && !closedNotDone(t) && Date.now() - Date.parse(t.updated || 0) < FINISHED_MS && !finished.has(t.role || 'builder')) finished.set(t.role || 'builder', { id: t.id, title: t.title, at: t.updated });
  if (!active.some(t => /in review/.test(t.reason || '')) && s.roster.some(r => r.role === 'reviewer')) {
    out.push({ kind: 'reviewer', who: 'reviewer', state: 'idle', what: 'Waiting for finished work', meta: `${s.reviewer?.model || 'opus'} · checks every task` });
  }
  const audit = auditProgress(a);
  out.push({ kind: 'auditor', who: 'auditor', state: audit ? 'auditing' : 'idle', href: `#/p/${a}/audits`,
    what: audit ? 'Checking the product against your words' : 'Between audits',
    meta: audit ? `started ${audit.startedMin}m ago · ${audit.stage}` : (s.lastAudit ? `last audit ${Math.round((Date.now() - Date.parse(s.lastAudit.at)) / 60000)}m ago` : 'reports only to you'),
    prog: audit?.checkers ? [audit.finished, audit.checkers, 'checkers'] : null,
    audit });
  const busyRoles = new Set(active.map(t => t.role || 'builder'));
  // An idle role with a paused task, or one held waiting on something, says so at its desk (F-11); it is still not working.
  const held = role => s.tasks.find(t => (t.role || 'builder') === role && (t.status === 'paused' || (t.status === 'queued' && /^waiting\b/i.test(t.reason || ''))));
  for (const r of s.roster.filter(r => r.role !== 'reviewer' && !busyRoles.has(r.role))) {
    const h = held(r.role);
    out.push({ kind: 'role', who: r.role, state: 'idle', what: h ? h.title : 'No task right now', finished: finished.get(r.role) || null,
      held: h ? { id: h.id, status: h.status, reason: h.reason || '' } : null, ...(h ? { href: `#/t/${h.id}` } : {}) });
  }
  return { agents: out, working: out.filter(x => BUSY.has(x.state)).length, paced: out.filter(x => x.state === 'paced').length, quiet: out.filter(x => x.state === 'quiet').length, needs: out.filter(x => x.state === 'needs').length, duty: out.filter(x => x.state === 'duty').length };
}

const FINISHED_MS = 3 * 60_000;
// When a paced task carries on, as HH:MM: the runner writes "paced: <why>, resumes <local time>".
function resumesAt(reason) {
  const m = String(reason || '').match(/resumes\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?\s*m?/i);
  if (!m) return null;
  let h = Number(m[1]) % (m[3] ? 12 : 24);
  if (m[3] && /p/i.test(m[3])) h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
// A working agent counts as quiet once its log hasn't moved for this long (the Office's and task page's stuck signal).
const QUIET_MIN = 15;
// Past this long with no word, a running task is shown as maybe stuck instead of working (F-33).
export const STUCK_MIN = 45;
// What a running agent is doing, in its own plain words, and when it last did anything: the newest thing it said,
// or the description it gave its newest command (never the command itself). Reads only the tail of its log: the
// newest written of the builder's (iter-N) and the reviewer's (review-N), so a task in review shows the reviewer.
// The run folder is joined, not runDir(): that makes the folder, and a read must not.
function nowDoing(id) {
  const dir = path.join(paths.runs, id);
  let file, size = 0, mtimeMs = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^(iter|review)-\d+\.jsonl$/.test(f)) continue;
      const st = fs.statSync(path.join(dir, f));
      if (st.mtimeMs > mtimeMs) ({ size, mtimeMs } = st), file = path.join(dir, f);
    }
  } catch { return {}; }
  if (!file) return {};
  // A screenshot the agent just looked at can be a single line of several hundred KB, so the window grows (to 4 MB)
  // until it reaches something the agent said.
  // With nothing said or described, the newest tool call in plain words from its kind (F-17): "Getting started" is
  // left for an agent that hasn't called a tool yet.
  let step = '', tool = '';
  const fd = fs.openSync(file, 'r');
  try {
    for (let want = 256 * 1024; !step; want *= 4) {
      const len = Math.min(size, want), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0 && !step; i--) {
        if (!lines[i].includes('"type":"assistant"')) continue;
        let e; try { e = JSON.parse(lines[i]); } catch { continue; }
        for (const b of [...(e.message?.content || [])].reverse()) {
          if (b.type === 'text' && b.text.trim()) { step = sentence(b.text); break; }
          if (b.type === 'tool_use' && b.input?.description) { step = sentence(b.input.description); break; }
          if (b.type === 'tool_use' && !tool) tool = toolWords(b);
        }
      }
      if (len === size || want >= 4 * 1024 * 1024) break;
    }
  } finally { fs.closeSync(fd); }
  const quiet = Math.floor((Date.now() - mtimeMs) / 60000);
  return { step: step || tool, lastAt: new Date(mtimeMs).toISOString(), quietMin: quiet >= QUIET_MIN ? quiet : 0 };
}
// A tool call in plain words from its kind alone: never its file paths or commands.
function toolWords(b) {
  const n = String(b.name || ''), f = String(b.input?.file_path || b.input?.notebook_path || '');
  if (/^mcp__.*(playwright|browser|chrome)/i.test(n) || /browser|screenshot/i.test(n)) return 'Looking at the screen in a browser';
  if (/^(Read|NotebookRead)$/.test(n)) return 'Reading files';
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)) return /\.(md|txt)$/i.test(f) ? 'Writing notes' : 'Editing code';
  if (/^TodoWrite$/.test(n)) return 'Writing notes';
  if (/^(Grep|Glob|LS|ToolSearch)$/.test(n)) return 'Searching the code';
  if (/^(Bash|PowerShell|BashOutput|Monitor)$/.test(n)) return 'Running a check';
  if (/^(WebSearch|WebFetch)$/.test(n)) return 'Reading on the web';
  if (/^(Task|Agent)$/.test(n)) return 'Handing part of the work to a helper';
  return 'Working';
}
// The first sentence of an agent's message, without markdown, at most about a line.
function sentence(text) {
  const s = String(text).replace(/ATELIER_STATUS:.*$/m, '').replace(/[`*_#>|]/g, '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^.{8,}?[.!?](?=\s|$)/);
  const one = m ? m[0] : s;
  return one.length <= 160 ? one : `${one.slice(0, 157).replace(/\s+\S*$/, '')}…`;
}

// What a running audit is doing: how long it's been going and how many independent checkers have finished.
// Read-only, unlike auditor.auditRunning() and auditDir(): the lock's pid is tested with alive() and a stale lock is
// left for the auditor to clear; the audits folder is listed only if it exists.
function auditProgress(alias) {
  const home = path.join(project.PROJECTS, alias);
  const lock = path.join(home, 'audit.lock');
  let pid, lockMs;
  try { pid = Number(fs.readFileSync(lock, 'utf8').trim()); lockMs = fs.statSync(lock).mtimeMs; } catch { return null; }
  if (!alive(pid)) return null;
  const startedMin = Math.max(0, Math.round((Date.now() - lockMs) / 60000));
  const dir = path.join(home, 'audits');
  const latest = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d{4}-/.test(f)).sort().pop() : null;
  if (!latest) return { startedMin, stage: 'getting ready' };
  const files = fs.readdirSync(path.join(dir, latest));
  const done = f => { try { return fs.readFileSync(path.join(dir, latest, f), 'utf8').includes('"type":"result"'); } catch { return false; } };
  const checkers = files.filter(f => /^checker-\d+\.jsonl$/.test(f));
  const finished = checkers.filter(done).length;
  // When the checkers are done the auditor still works: it cross-checks what they found, then writes the report.
  // That step says so, and like a task the audit is quiet only when none of its logs has moved for a while.
  let lastMs = 0;
  for (const f of files) try { lastMs = Math.max(lastMs, fs.statSync(path.join(dir, latest, f)).mtimeMs); } catch { /* gone */ }
  const quiet = lastMs ? Math.floor((Date.now() - lastMs) / 60000) : 0;
  const all = checkers.length > 0 && finished === checkers.length;
  // Quiet because the plan limit is holding it, not because anything's wrong: its last sign of life is that hold.
  const held = quiet >= QUIET_MIN && events.read({ sinceMin: 7 * 24 * 60 }).filter(e => e.id === `audit-${alias}` && e.type === 'paced').some(e => Date.parse(e.ts) >= lastMs - 5000);
  if (held) return { startedMin, stage: `${finished} of ${checkers.length} checkers done, waiting for your plan window`, checkers: checkers.length, finished, held: true, lastAt: new Date(lastMs).toISOString(), quietMin: 0 };
  const cross = files.includes('crosscheck.jsonl');
  const stage = !checkers.length ? 'getting ready'
    : cross ? (done('crosscheck.jsonl') ? `all ${checkers.length} checkers done, writing the report` : `all ${checkers.length} checkers done, cross-checking what they found`)
    : all ? `all ${checkers.length} checkers done, summarising what they found` : `${finished} of ${checkers.length} checkers done`;
  return { startedMin, stage, checkers: checkers.length, finished, summarising: all, lastAt: lastMs ? new Date(lastMs).toISOString() : null, quietMin: quiet >= QUIET_MIN ? quiet : 0 };
}

// The lead counts as working when it has done something in the last few minutes; otherwise it's on duty.
function leadActive(alias) {
  const since = Date.now() - 4 * 60_000;
  const mine = new Set(cards.all().filter(c => c.meta.project === alias).map(c => c.meta.id));
  const LEAD = /^(criterion-|ruling|gate-request|gate|overrule|requested|criteria-request|lead|queued|added|extended)/;
  return events.read({ sinceMin: 5 }).some(e => Date.parse(e.ts) > since && (e.id === alias || mine.has(e.id)) && LEAD.test(e.type) && !/by owner/.test(e.msg));
}

// Whether the project's lead is on: its pid file, joined rather than project.dir() so a read makes no folder.
export function leadState(alias) {
  const pidFile = path.join(project.PROJECTS, alias, 'lead.pid');
  const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0;
  return { running: alive(pid), pid };
}
