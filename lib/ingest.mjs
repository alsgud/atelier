// The drop folder: the only way agent-run code tells Atelier something once agents run under their own Windows
// account (docs/agent-account-design.md, sections 2 and 6, step 1).
//
// Why it exists: today an agent's CLI call writes owner state directly, and who wrote it is guessed from environment
// variables, so a stop, a request or a message could read "owner" when an agent wrote it (audit 2026-12-20). Under the
// agent account the agent can't write ~/.atelier at all. It writes one small JSON file per item into its run's out\
// folder, and this module, running owner-side, checks the file, stamps who really wrote it from the folder it came
// from (never from the file), writes the real record through the usual writer, and leaves a receipt.
//
// First the folders: the run folder, out\ and receipts\ must be real directories, not links or junctions, or an
// agent could point the owner-side pass at the owner's own board or secrets (review of wm78: out\ as a junction to
// the board emptied it). out\ must stay the same directory across every move.
// Checks, in order, for each file (oldest name first):
//   1. claim it: move it into the owner-only ~/.atelier/ingested/<run>/ first, so the agent can't swap it mid-check;
//      then it must be a plain file (lstat: no link or junction; fstat on the open handle: a regular file, one name,
//      the same file lstat saw, at most 64 KB), read from that same handle. A refused file is never read.
//   2. it must parse, with v 1, a known kind, and only that kind's fields. Unknown fields are refused, not ignored,
//      and so is anything that names who wrote it (actor, by, from, author, owner).
//   3. identity comes from the folder name: a task id on the owner's board, or lead-<project>.
//   4. scope: a run reaches only its own project; lead-only kinds from a specialist are refused.
//   5. limits: 30 items per run per hour (messages keep their per-iteration cap in messages.send).
//   6. write through the existing writer, then record: a line in the owner-side log first (what the limit counts),
//      then, best-effort, a receipt { name, ok, reason, ref } in <run>\receipts\.
// Owner decisions are never accepted from a drop, whatever the file says: there is no kind for them.
// Every kind's handler mirrors the owner's own CLI command (bin/atelier.mjs), with who did it taken from the folder:
// events inside a shared writer are emitted under events.as(<the run's class>), so none reads as the owner's even when
// the pass runs in the owner's own terminal (`atelier tick`).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, paths, config, readJson, writeJson, renameRetry, resolveRepo, alive, agentRoot, agentRunFolder } from './home.mjs';
import * as cards from './card.mjs';
import * as project from './project.mjs';
import * as messages from './messages.mjs';
import * as asks from './asks.mjs';
import * as events from './events.mjs';
import * as gitx from './git.mjs';
import * as tidy from './tidy.mjs';
import * as decisions from './decisions.mjs';
import * as checklist from './checklist.mjs';
import * as budget from './budget.mjs';
import * as toolkit from './toolkit.mjs';
import * as screen from './screen.mjs';
import * as auditor from './auditor.mjs';
import * as owner from './owner.mjs';
import * as view from './view.mjs';
import * as inbox from './inbox.mjs';
import * as chat from './chat.mjs';
import * as notes from './picture-notes.mjs';
import { mapDir, readMap } from './project-map.mjs';
import { runnerPid, stopRunner, takeLock, dropLock } from './runner.mjs';

export const V = 1;
export const MAX_BYTES = 64 * 1024;
const MAX_ATTACH_BYTES = 40 * 1024 * 1024;
export const PER_HOUR = 30;
export const INGESTED = path.join(HOME, 'ingested');
// The lead's answers to a task, out of the agent's reach (section 2, "Answers move out of the agent's reach"): the
// same store lib/inbox.mjs reads for the Inbox and the runner's prompt.
export const ANSWERS = inbox.ANSWERS;
export const EVENT_TYPES = ['note', 'step', 'blocked'];
const IDENTITY = ['actor', 'by', 'from', 'author', 'owner'];
// Names an agent might try for an owner decision. They get a plain "that's the owner's" refusal instead of
// "unknown kind", but every other unknown kind is refused all the same.
const OWNER_KINDS = new Set(['approve', 'gate-approve', 'gate-skip', 'gate-reopen', 'merge', 'charter', 'charter-approve', 'criteria-approve', 'criteria-accept', 'ruling', 'holdout', 'holdout-set', 'run-change', 'dial', 'pace', 'owner-answer', 'decide', 'picture-note', 'picture-note-again', 'picture-note-close']);

// ---------- field checks: each returns '' when fine, or what's wrong ----------
const text = max => v => typeof v === 'string' && v.trim() && v.length <= max ? '' : `must be text, under ${max} characters`;
// Text that may be empty: a setup or suite command of '' clears it, as `atelier project setup <alias>` does today.
const textOrNone = max => v => typeof v === 'string' && v.length <= max ? '' : `must be text, under ${max} characters`;
const number = (min, max) => v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? '' : `must be a number from ${min} to ${max}`;
// A round's old "by" and "finish" days: rounds have none any more (R-31), so whatever a lead on old instructions
// puts there is let through and dropped, rather than refusing its round.
const ignored = () => '';
const numbered = prefix => v => typeof v === 'string' && new RegExp(`^${prefix}-\\d{1,5}$`).test(v) ? '' : `must be an id like ${prefix}-3`;
const taskIds = n => v => Array.isArray(v) && v.length <= n && v.every(x => !taskId(x)) ? '' : `must be a list of at most ${n} task ids`;
// A branch name: no "..", no leading "-", so it can't be read as a git option or climb anywhere.
const branch = v => typeof v === 'string' && /^[\w][\w./-]{0,99}$/.test(v) && !v.includes('..') ? '' : 'must be a branch name like main';
// runenv's settings: KEY: value, or KEY: '' to remove one, as `atelier project runenv <alias> KEY=value KEY=` takes.
const envMap = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= 20
  && Object.entries(v).every(([k, x]) => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) && typeof x === 'string' && x.length <= 500) ? '' : 'must be at most 20 settings like { "KEY": "value" }';
const slug = v => typeof v === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(v) ? '' : 'must be a short name like contract-change';
const oneOf = list => v => list.includes(v) ? '' : `must be one of ${list.join(', ')}`;
const texts = (n, max) => v => Array.isArray(v) && v.length <= n && v.every(x => typeof x === 'string' && x.length <= max) ? '' : `must be a list of at most ${n} short texts`;
const bool = v => typeof v === 'boolean' ? '' : 'must be true or false';
// A card id, as the board names cards: no path separators, no dots, so it can't climb out of the board folder.
const taskId = v => typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v) ? '' : 'must be a task id like wm78';
const iso = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? '' : 'must be a time';

// Each kind: its fields ([required, check]), whether only the lead may send it, and what it becomes. A kind with
// `actions` takes only the fields its action (or `change`) names, on top of the action field itself: a "stop" that
// carries an add's budget is refused, not half-read.
const KINDS = {
  // The request's own sub-kind (contract-change, say) is "type": "kind" is the drop's.
  request: { fields: { to: [true, text(60)], type: [false, slug], text: [true, text(4000)] }, run: (d, who) => fileRequest(who, { to: d.to, kind: d.type || '', text: d.text }) },
  msg: { fields: { to: [true, text(60)], type: [true, oneOf(messages.TYPES)], text: [true, text(1200)] }, run: (d, who) => sendMessage(who, d) },
  event: { fields: { type: [true, oneOf(EVENT_TYPES)], text: [true, text(500)] }, run: (d, who) => note(who, d) },
  ask: {
    lead: true,
    fields: {
      type: [true, oneOf(asks.KINDS)], title: [true, text(140)], body: [false, text(4000)], todo: [false, text(300)],
      options: [false, texts(8, 300)], recommend: [false, text(300)], links: [false, texts(8, 500)], plans: [false, texts(20, 20)],
      lines: [false, texts(20, 20)], separate: [false, bool], evidence: [false, texts(16, 400)], task: [false, taskId],
    },
    run: (d, who, ctx) => ask(who, d, ctx),
  },
  answer: { lead: true, fields: { task: [true, taskId], text: [true, text(4000)] }, run: (d, who) => answer(who, d) },
  // Board changes, as `atelier stop|cancel|close|resume|retry|add|extend|approve`.
  card: {
    fields: {
      action: [true, oneOf(['stop', 'cancel', 'close', 'resume', 'add', 'extend', 'approve'])], retry: [false, bool], task: [false, taskId], why: [false, v => oneOf(Object.keys(CANCEL_WHY))(v)], note: [false, text(200)],
      title: [false, text(200)], goal: [false, text(8000)], check: [false, text(1000)], role: [false, slug], phase: [false, oneOf(project.PHASES)], criteria: [false, text(200)],
      for: [false, text(200)], outside: [false, text(300)], tools: [false, text(300)], evidence: [false, oneOf(['none'])], after: [false, taskIds(10)], paid: [false, text(300)],
      budget: [false, number(0, 1000)], files: [false, text(2000)], base: [false, branch], iterations: [false, number(1, 100)], hours: [false, number(0.1, 100)],
      model: [false, text(80)], effort: [false, oneOf(['low', 'medium', 'high', 'xhigh', 'max'])], priority: [false, number(0, 9)], hold: [false, bool],
    },
    actions: {
      stop: ['task', 'why', 'note'], cancel: ['task', 'why', 'note'], close: ['task', 'why', 'note'], resume: ['task', 'why', 'note', 'retry'],
      add: ['title', 'goal', 'check', 'role', 'phase', 'criteria', 'for', 'outside', 'tools', 'evidence', 'after', 'paid', 'budget', 'files', 'base', 'iterations', 'hours', 'model', 'effort', 'priority', 'hold'],
      extend: ['task', 'iterations', 'hours', 'budget'], approve: ['task', 'check', 'criteria', 'for', 'outside', 'budget', 'paid'],
    },
    run: (d, who) => card(who, d),
  },
  'gate-request': {
    lead: true,
    fields: { phase: [true, oneOf(project.PHASES)], action: [true, oneOf(['request', 'reopen'])], summary: [false, text(4000)], quote: [false, text(2000)] },
    actions: { request: ['phase', 'summary'], reopen: ['phase', 'quote'] },
    run: (d, who) => gateRequest(who, d),
  },
  'criteria-request': { lead: true, fields: {}, run: (d, who) => criteriaRequest(who) },
  // "type" is the criterion's kind (test, property, review, owner), as on a request: "kind" is the drop's.
  criteria: {
    lead: true,
    fields: {
      action: [true, oneOf(['add', 'retire'])], statement: [false, text(1000)], type: [false, oneOf(decisions.KINDS)], verify: [false, text(1000)],
      serves: [false, text(300)], level: [false, oneOf(decisions.LEVELS)], id: [false, numbered('AC')], note: [false, text(500)],
    },
    actions: { add: ['statement', 'type', 'verify', 'serves', 'level'], retire: ['id', 'note'] },
    run: (d, who) => criterion(who, d),
  },
  // "owner" here is the lead's note of what the owner said, which addLine and move keep as the reason a line joined
  // or left a round. It is not who wrote the drop, so it is the one place that field name is allowed (see check()).
  checklist: {
    lead: true,
    fields: {
      action: [true, oneOf(['propose', 'ready', 'add', 'move', 'drop', 'withdraw'])], goal: [false, text(300)], items: [false, texts(12, 160)], by: [false, ignored], finish: [false, ignored],
      cost: [false, number(0.01, 10000)], why: [false, text(2000)], research: [false, text(200)], noResearch: [false, text(1000)], id: [false, numbered('C')],
      how: [false, text(2000)], evidence: [false, texts(16, 400)], task: [false, taskId], links: [false, texts(8, 500)], text: [false, text(160)], owner: [false, text(1000)],
    },
    actions: {
      propose: ['goal', 'items', 'by', 'finish', 'cost', 'why', 'research', 'noResearch'], ready: ['id', 'how', 'evidence', 'task', 'links'],
      add: ['text', 'owner'], move: ['id', 'owner'], drop: ['id', 'owner'], withdraw: [],
    },
    run: (d, who, ctx) => checklistChange(who, d, ctx),
  },
  'screen-request': { fields: { why: [false, text(400)], minutes: [false, number(1, 60)] }, run: (d, who) => screenRequest(who, d) },
  'audit-fixed': { lead: true, fields: { id: [true, numbered('F')], note: [false, text(500)] }, run: (d, who) => auditFixed(who, d) },
  overrule: { lead: true, fields: { text: [true, text(1000)] }, run: (d, who) => overruled(who, d) },
  // Proposals only: under the agent account a change to how runs work waits in the owner's Inbox (design section 2).
  'project-change': {
    lead: true, by: 'change',
    fields: {
      change: [true, oneOf(['role-add', 'role-remove', 'setup', 'suite', 'runenv'])], role: [false, slug], owns: [false, texts(20, 200)], model: [false, text(80)],
      command: [false, textOrNone(1000)], env: [false, envMap],
    },
    actions: { 'role-add': ['role', 'owns', 'model'], 'role-remove': ['role'], setup: ['command'], suite: ['command'], runenv: ['env'] },
    run: (d, who) => projectChange(who, d),
  },
  'ask-reply': { lead: true, fields: { id: [true, numbered('A')], text: [true, text(4000)], reopen: [false, bool], tell: [false, bool] }, run: (d, who) => askReply(who, d) },
  // The lead's side of its conversation with the owner (lib/chat.mjs). It is always the lead's word: nothing in a drop
  // can write as the owner or mark a message read. upto: the newest owner message the lead had been shown.
  say: { lead: true, fields: { text: [false, text(chat.MAX_TEXT)], evidence: [false, texts(16, 400)], about: [false, text(300)], upto: [false, v => typeof v === 'string' && /^t\d{1,9}$/.test(v) ? '' : 'must be a message id like t3'] }, run: (d, who, ctx) => talk(who, d, ctx) },
  'ask-withdraw': { lead: true, fields: { id: [true, numbered('A')] }, run: (d, who) => askWithdraw(who, d) },
  // An area of the project map and a note on a picture (round 9). "auto" goes back to what Atelier works out itself.
  // A note can only be taken up or answered: writing, reopening and closing one have no kind.
  area: { lead: true, fields: { area: [true, text(200)], line: [false, text(120)], current: [false, text(400)] }, run: (d, who) => `area:${setArea(who.project, d.area, d).id}` },
  note: {
    lead: true,
    fields: { action: [true, oneOf(['working', 'changed'])], id: [true, numbered('N')], task: [false, taskId], file: [false, text(1000)], text: [false, text(notes.MAX_TEXT)] },
    actions: { working: ['id', 'task'], changed: ['id', 'file', 'text'] },
    run: (d, who) => d.action === 'working' ? notes.working(who.project, d.id, d.task).id : sendChanged(who.project, d.id, d).id,
  },
};

// Why work is cancelled, so the Effectiveness page can tell replanning from work that went wrong (as `atelier cancel`).
export const CANCEL_WHY = { replanned: 'the plan changed and this piece no longer fits', superseded: 'another task does it (a re-split, a redo or a duplicate)', wrong: 'it was going the wrong way or stuck', stale: 'its base moved on or it clashes with landed work', owner: 'the owner changed course', blocked: 'it waits on something outside the team' };

// ---------- who a run folder belongs to ----------
// lead-<project> is that project's lead; anything else must be a task on the owner's board. Card ids never hold a
// hyphen, so the two can't be confused. Nothing in the drop itself can change the answer.
export function whoIs(runId) {
  const lead = /^lead-([\w-]+)$/.exec(runId);
  if (lead) return project.exists(lead[1]) ? { run: runId, lead: true, role: 'lead', project: lead[1], task: '', actor: `lead (${lead[1]})`, cls: 'lead' } : null;
  if (!/^[A-Za-z0-9_]{1,40}$/.test(runId)) return null;
  let meta;
  try { meta = cards.load(runId).meta; } catch { return null; }
  if (!meta.project || !project.exists(meta.project)) return null;
  const role = meta.role || 'builder';
  return { run: runId, lead: false, role, project: meta.project, task: runId, meta, actor: `${role} (task ${runId})`, cls: role === 'auditor' ? 'auditor' : 'specialist' };
}

// ---------- reading a file the agent can write ----------
// A plain file only, read from the handle that was checked. Pointing the owner-side reader at a link to the owner's
// own secret would copy it into a record the agent can read, so a link, junction, folder or second name is refused
// before a byte is read.
export function readPlain(file, max = MAX_BYTES) {
  let st;
  try { st = fs.lstatSync(file, { bigint: true }); } catch { return { reason: 'it was gone before it could be read' }; }
  if (st.isSymbolicLink() || !st.isFile()) return { reason: 'only a plain file is accepted, not a link, junction or folder' };
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)); } catch { return { reason: 'it could not be opened' }; }
  try {
    const f = fs.fstatSync(fd, { bigint: true });
    if (!f.isFile()) return { reason: 'only a plain file is accepted, not a link, junction or folder' };
    if (f.nlink !== 1n) return { reason: 'a file with more than one name (a hard link) is not accepted' };
    if (f.ino !== st.ino || f.dev !== st.dev) return { reason: 'the file changed while it was being checked' };
    if (f.size > BigInt(max)) return { reason: `it is over ${Math.round(max / 1024)} KB` };
    const buf = Buffer.alloc(Number(f.size) + 1);
    let got = 0, n;
    while (got < buf.length && (n = fs.readSync(fd, buf, got, buf.length - got, got)) > 0) got += n;
    if (got > max) return { reason: `it is over ${Math.round(max / 1024)} KB` };
    return { buf: buf.subarray(0, got), ino: f.ino, dev: f.dev };
  } finally { fs.closeSync(fd); }
}

// A file named relative to the run folder (an ask's evidence): no way out of the folder, and no link anywhere on the
// way down. The agent can swap a folder on the way for a junction at any moment, and readPlain alone can't tell
// (its lstat and open both follow the junction to the same file), so the walk is done before and after the read and
// the file read must be the very one lstat saw at the clean path, still under the run folder's real path. What's
// left is a swap and swap back between those checks, which Node can't close without handle-relative opens; it is
// recorded in DECISIONS.md as a known gap.
function walkClean(root, parts) {
  let at = root;
  for (const part of parts) {
    at = path.join(at, part);
    let st;
    try { st = fs.lstatSync(at); } catch { return 'missing'; }
    if (st.isSymbolicLink() || !st.isDirectory()) return 'link';
  }
  return '';
}
function readUnder(root, rel, max) {
  const parts = rel.split(/[\\/]+/);
  if (path.isAbsolute(rel) || parts.some(s => s === '..' || s === '.' || s === '' || /[:]/.test(s))) return { reason: `${rel} must be a path inside your run folder` };
  const dirs = parts.slice(0, -1), full = path.join(root, ...parts);
  const linked = { reason: `${rel} goes through a link or junction, which is not accepted` };
  const w = walkClean(root, dirs);
  if (w) return w === 'missing' ? { reason: `${rel} doesn't exist` } : linked;
  let before;
  try { before = fs.lstatSync(full, { bigint: true }); } catch { return { reason: `${rel} doesn't exist` }; }
  if (walkClean(root, dirs)) return linked;
  const got = readPlain(full, max);
  if (!got.buf) return got;
  if (got.ino !== before.ino || got.dev !== before.dev || walkClean(root, dirs)) return linked;
  let real, top;
  try { real = fs.realpathSync.native(full); top = fs.realpathSync.native(root); } catch { return linked; }
  if (!real.toLowerCase().startsWith(top.toLowerCase() + path.sep)) return linked;
  return { buf: got.buf };
}

// ---------- the pass ----------
const safeName = n => /^[\w.-]{1,120}$/.test(n) && !/^\.+$/.test(n) ? n : `drop-${crypto.createHash('sha256').update(n).digest('hex').slice(0, 16)}`;
const receiptName = n => { const s = safeName(n); return s.endsWith('.json') ? s : `${s}.json`; };

function freeName(dir, name) {
  let n = safeName(name);
  while (fs.existsSync(path.join(dir, n))) n = `${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}-${safeName(name)}`;
  return n;
}

function recentCount(log, now) {
  let lines = [];
  try { lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean); } catch { return 0; }
  return lines.reduce((n, l) => { try { const r = JSON.parse(l); return n + (!r.limited && !r.receiptFailed && now - Date.parse(r.at) < 3600_000 ? 1 : 0); } catch { return n; } }, 0);
}

// Ingest every waiting file in one run folder (<agent root>\runs\<id>). Returns the receipts written, oldest first.
// Called by whichever owner-side process is the run's parent, and by the tick's sweep for stragglers.
// One pass at a time per folder, across processes: a lock in the owner-only store. The claiming move alone isn't
// enough, since on Windows two processes renaming one file at the same moment can both be told they succeeded, and
// the item would be recorded twice. A pass finding the folder taken leaves it to the holder; with `wait` (ms) it
// waits that long for its turn instead, for a caller that needs the folder dealt with before it goes on.
// The run folder, out\ and receipts\ are all the agent's to delete and recreate, so any of them could be a junction
// to an owner folder (the board, or ~/.atelier itself). Listing and moving "drops" out of such a folder would empty
// the owner's board; writing receipts into one could overwrite config.json. So each must be a real directory, and
// out\ must stay the same directory across every move.
// It never throws: whatever the agent leaves in its folder, the pass logs what it could and the next run's pass goes
// on (review of wm78: one squatted receipt stopped the sweep for every later run).
export function ingestRun(runFolder, { now = Date.now(), publish = true, wait = 0 } = {}) {
  runFolder = path.resolve(runFolder);
  const store = path.join(INGESTED, safeName(path.basename(runFolder)));
  const done = [];
  try { pass(runFolder, store, now, done, wait); } catch (e) {
    try {
      fs.mkdirSync(store, { recursive: true });
      fs.appendFileSync(path.join(store, 'log.jsonl'), JSON.stringify({ at: new Date().toISOString(), name: '', ok: false, reason: `The pass stopped early: ${e.message}`, ref: '' }) + '\n');
    } catch { /* nothing more to do owner-side */ }
  }
  // Agents read the board through the view (design section 2, "Reads"), so what was just recorded reaches them now,
  // not at the next tick. Only once the agent account is set up: before that, agents read ~/.atelier directly.
  if (publish && done.length) publishView();
  return done;
}

export function publishView(cfg = config()) {
  if (!cfg.agentAccount) return false;
  try { view.publish(view.defaultDir(cfg)); return true; } catch { return false; } // the next ingest or tick publishes again
}

// The pass lock sits beside the run's store, not in it, where a drop's own name could land on it. A holder that died
// is cleared by takeLock; the age limit only covers Windows reusing its pid.
const PASS_LOCK_MAX_MS = 10 * 60_000;
function takeTurn(lock, wait) {
  fs.mkdirSync(INGESTED, { recursive: true });
  for (const until = Date.now() + wait; ; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)) {
    if (takeLock(lock, PASS_LOCK_MAX_MS)) return true;
    if (Date.now() >= until) return false;
  }
}

function pass(runFolder, store, now, done, wait) {
  const runId = path.basename(runFolder);
  const out = path.join(runFolder, 'out');
  const log = path.join(store, 'log.jsonl');
  const refuseFolder = reason => {
    fs.mkdirSync(store, { recursive: true });
    const r = { name: '', ok: false, reason, ref: '' };
    fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...r }) + '\n');
    done.push(r);
  };
  const top = realDir(runFolder);
  if (top === undefined) return;
  if (!top) return void refuseFolder('Refused: the run folder is a link or junction, so nothing in it was read or moved.');
  const outSt = realDir(out);
  if (outSt === undefined) return;
  if (!outSt) return void refuseFolder('Refused: out\\ is a link or junction, so nothing in it was read or moved.');
  const waiting = () => { try { return fs.readdirSync(out).filter(n => !n.endsWith('.tmp')).sort(); } catch { return []; } };
  // Nothing there, so no lock to take every two seconds. A caller that waits takes its turn anyway: the holder may
  // have moved the last file out and not yet recorded it.
  if (!wait && !waiting().length) return;
  const lock = `${store}.lock`;
  if (!takeTurn(lock, wait)) return;
  try { take(runFolder, store, now, done, { runId, out, outSt, log, refuseFolder, names: waiting() }); }
  finally { dropLock(lock); }
}

// The files of one pass, with the folder's lock held.
function take(runFolder, store, now, done, { runId, out, outSt, log, refuseFolder, names }) {
  if (!names.length) return;
  const who = whoIs(runId);
  const receipts = path.join(runFolder, 'receipts');
  // Under the agent account, receipts\ is the runner's (sealed before the agent's first iteration, request qmer).
  // Made here instead, it would be the agent's own folder to fill with forged receipts, so a missing one is refused.
  if (config().agentAccount) {
    if (!realDir(receipts)) return void refuseFolder('Refused: receipts\\ is missing or is a link, so nothing in out\\ was read. The runner makes it before the first iteration: ask the lead to restart this task.');
  } else {
    try { fs.mkdirSync(receipts, { recursive: true }); } catch { /* checked before each write */ }
  }
  fs.mkdirSync(store, { recursive: true });
  for (const name of names) {
    if (!sameDir(out, outSt)) { refuseFolder('Refused: out\\ was replaced while it was being read, so the rest was left alone.'); break; }
    const from = path.join(out, name);
    const held = path.join(store, freeName(store, name));
    try { renameRetry(from, held); } catch (e) {
      if (e.code === 'ENOENT') continue; // another owner-side pass took it first
      done.push(record(receipts, log, { name, ok: false, reason: 'Refused: it couldn\'t be moved out of your folder to be checked. Send it again.', ref: '' }));
      continue;
    }
    // Swapped between the check and the move: what was moved isn't the agent's, so it goes back where it came from.
    if (!sameDir(out, outSt)) {
      try { renameRetry(held, from); } catch { /* left in the owner-only store, never read */ }
      refuseFolder('Refused: out\\ was replaced while it was being read, so the rest was left alone.');
      break;
    }
    let r;
    if (!who) r = { ok: false, reason: 'Refused: this folder doesn\'t belong to a task or a lead Atelier knows.' };
    else if (recentCount(log, now) >= PER_HOUR) r = { ok: false, reason: `Refused: more than ${PER_HOUR} items from this run in an hour. Send what matters most a little later.`, limited: true };
    else {
      try { r = check(held, who, runFolder); } catch (e) { r = { ok: false, reason: `Refused: it couldn't be checked (${e.message}).` }; }
    }
    done.push(record(receipts, log, { name, ok: r.ok, reason: r.reason || '', ref: r.ref || '', ...(r.limited && { limited: true }) }));
  }
}

// Every run folder under an agent root, for the tick's once-a-minute sweep. ingestRun doesn't throw, so one run's
// folder can't hold up the rest.
export function sweep(agentRoot) {
  const runs = path.join(agentRoot, 'runs');
  let dirs = [];
  try { dirs = fs.readdirSync(runs, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch { return []; }
  const done = dirs.flatMap(d => ingestRun(path.join(runs, d), { publish: false }));
  if (done.length) publishView(); // once for the whole sweep, not once per run
  return done;
}

// lstat of a folder: the stats when it's a real directory, null when it's a link, junction or file, undefined when
// it isn't there.
function realDir(p) {
  let st;
  try { st = fs.lstatSync(p, { bigint: true }); } catch { return undefined; }
  return st.isDirectory() && !st.isSymbolicLink() ? st : null;
}
const sameDir = (p, was) => { const st = realDir(p); return !!st && st.ino === was.ino && st.dev === was.dev; };

// The owner-side log line comes first, and the receipt is only a courtesy to the agent. The agent controls
// receipts\, so it can make the receipt impossible to write (a folder squatting the name, say). When the receipt
// came first and threw, the log line was never written, so the item never counted toward the hourly limit (40 got
// through in the wm78 review's probe 3), and the throw stopped the sweep for every later run.
function record(receipts, log, r) {
  const receipt = { name: r.name, ok: r.ok, reason: r.reason, ref: r.ref };
  fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...receipt, ...(r.limited && { limited: true }) }) + '\n');
  const failed = writeReceipt(receipts, receiptName(r.name), receipt);
  // Its own line, marked so recentCount doesn't count the item twice.
  if (failed) { try { fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), name: r.name, receiptFailed: failed }) + '\n'); } catch { /* the item's own line is written */ } }
  return receipt;
}

// Writes one receipt, returning '' or why it couldn't. Not writeJson: its temp name is predictable and its write
// follows a link planted there, so the temp file here has a random name and is opened exclusively (wx), which fails
// on anything already at that name. A name already taken by a folder or link is refused up front. The rename is
// tried once, on purpose not through renameRetry: a read-only file squatting the name (or one the agent holds open)
// fails with EPERM or EBUSY every time, and renameRetry's ~2.7 s of retries per item let one agent stall the
// synchronous sweep, and every other agent's drops behind it, for as long as it kept dropping (z9ad review).
function writeReceipt(dir, name, value) {
  if (!realDir(dir)) return 'receipts\\ is missing or is a link or junction';
  const file = path.join(dir, name);
  let st = null;
  try { st = fs.lstatSync(file); } catch { /* not there yet */ }
  if (st && (st.isSymbolicLink() || !st.isFile())) return `${name} in receipts\\ is a folder or link`;
  const tmp = path.join(dir, `.${name}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx');
    fs.writeSync(fd, JSON.stringify(value, null, 2) + '\n');
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file); // once; see above
    return '';
  } catch (e) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* already closed */ } }
    try { fs.rmSync(tmp, { force: true }); } catch { /* the agent's folder; leave it */ }
    return `it couldn't be written (${e.code || e.message})`;
  }
}

// Checks 1 to 4 on one claimed file, then the write. Any error from a writer becomes the refusal's reason.
function check(file, who, runFolder) {
  const got = readPlain(file);
  if (!got.buf) return { ok: false, reason: `Refused: ${got.reason}.` };
  let d;
  try { d = JSON.parse(got.buf.toString('utf8').replace(/^\uFEFF/, '')); } catch { return { ok: false, reason: 'Refused: it isn\'t valid JSON.' }; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, reason: 'Refused: it must be one JSON object.' };
  if (d.v !== V) return { ok: false, reason: `Refused: unknown format version (expected "v": ${V}).` };
  // A checklist's "by" was the round's target day (still sent by a lead on old instructions, and ignored) and its
  // "owner" is the lead's note of the owner's words (see KINDS). Everywhere else these names are refused outright.
  const named = IDENTITY.find(k => k in d && !(d.kind === 'checklist' && (k === 'by' || k === 'owner')));
  if (named) return { ok: false, reason: `Refused: a drop can't say who wrote it ("${named}"); Atelier takes that from the folder it came from.` };
  if (typeof d.kind !== 'string') return { ok: false, reason: 'Refused: it has no "kind".' };
  if (OWNER_KINDS.has(d.kind)) return { ok: false, reason: 'Refused: that is the owner\'s decision. Ask for it from the Inbox (atelier ask, or atelier gate|criteria ... request).' };
  const spec = Object.hasOwn(KINDS, d.kind) ? KINDS[d.kind] : null;
  if (!spec) return { ok: false, reason: `Refused: unknown kind "${String(d.kind).slice(0, 40)}".` };
  for (const k of Object.keys(d)) {
    if (k === 'v' || k === 'kind') continue;
    if (k === 'wrote') { if (iso(d.wrote)) return { ok: false, reason: `Refused: "wrote" ${iso(d.wrote)}.` }; continue; }
    if (!Object.hasOwn(spec.fields, k)) return { ok: false, reason: `Refused: "${k.slice(0, 40)}" isn't a field of a ${d.kind}.` };
    const bad = spec.fields[k][1](d[k]);
    if (bad) return { ok: false, reason: `Refused: "${k}" ${bad}.` };
  }
  const missing = Object.entries(spec.fields).find(([k, [req]]) => req && !(k in d));
  if (missing) return { ok: false, reason: `Refused: a ${d.kind} needs "${missing[0]}".` };
  if (spec.actions) {
    const on = spec.by || 'action', allowed = spec.actions[d[on]];
    const stray = Object.keys(d).find(k => !['v', 'kind', 'wrote', on].includes(k) && !allowed.includes(k));
    if (stray) return { ok: false, reason: `Refused: "${stray.slice(0, 40)}" isn't a field of a ${d.kind} ${d[on]}.` };
  }
  if (spec.lead && !who.lead) return { ok: false, reason: `Refused: only the lead can send ${/^[aeiou]/.test(d.kind) ? 'an' : 'a'} ${d.kind}.` };
  try { return { ok: true, ref: spec.run(d, who, { runFolder }) }; } catch (e) { return { ok: false, reason: `Refused: ${e.message}` }; }
}

// ---------- what each kind becomes ----------
// A request card, as `atelier request` makes it, but requested_by and actor come from the folder. Exported so the
// CLI's own path can share it.
export function fileRequest(who, { to, kind = '', text: said }) {
  const alias = who.project;
  const p = project.load(alias);
  if (to !== 'lead' && !p.roster.some(r => r.role === to)) throw new Error(`${to} isn't on ${alias}'s roster (${p.roster.map(r => r.role).join(', ')}, or lead).`);
  const repoPath = resolveRepo(alias);
  const d = config().defaults;
  const from = who.meta || null;
  const id = cards.newId();
  cards.save({
    meta: {
      id, title: `Request: ${said.slice(0, 70)}${said.length > 70 ? '…' : ''}`, status: 'requested',
      project: alias, role: to, requested_by: who.task || 'lead', actor: who.actor, kind, repo: repoPath,
      base: from?.base || p.base || gitx.git(repoPath, 'symbolic-ref', '--short', 'HEAD').out || d.base,
      where: 'local', autonomy: d.autonomy, check: '', iterations: 6, hours: 2, priority: 2, iteration: 0,
      created: new Date().toISOString(),
    },
    body: `## Goal\n\n${said}\n\nRequested by ${from ? `task ${who.task} (${who.role}: ${from.title})` : 'the lead'}.\n`,
  });
  events.emit(id, 'requested', `${kind ? `[${kind}] ` : ''}${who.role} → ${to}: ${said.slice(0, 100)}`, { project: alias, actor: who.cls, by: who.actor });
  return id;
}

// A message to someone in the same project (messages.send resolves `to` only among this project's tasks). A
// contract change also lands on the lead's desk as a request card, as `atelier msg` does today.
function sendMessage(who, { to, type, text: said }) {
  const m = messages.send(who.project, { from: who.task || 'lead', fromRole: who.role, to, type, text: said, iter: who.task ? String(who.meta.iteration ?? '') : '', actor: who.actor });
  if (type !== 'contract-change') return m.id;
  return `${m.id}, request ${fileRequest(who, { to: 'lead', kind: 'contract-change', text: `[${m.id}] ${said}` })}`;
}

// A progress note. Only these three types: every type the Inbox or the lead reads as an owner decision is refused.
function note(who, { type, text: said }) {
  events.emit(who.task || who.project, type, said, { project: who.project, actor: who.cls, by: who.actor });
  return 'event';
}

// An Inbox item from the lead. Never `run` (only the owner adds a command), and its pictures are read like a drop:
// plain files inside the lead's run folder, copied by the owner side from the checked handle.
function ask(who, d, { runFolder }) {
  return withFiles(who, runFolder, d, attach => {
    const a = asks.ask(who.project, {
      kind: d.type, title: d.title, body: d.body || '', todo: d.todo || '', options: d.options || [], recommend: d.recommend || '',
      links: d.links || [], plans: d.plans || [], lines: d.lines || [], separate: !!d.separate, attach, actor: who.actor,
    });
    return a.id;
  });
}

// The pictures an ask or a ready checklist line shows: files named relative to the sender's run folder ("evidence"),
// and a task's proof ("task", a task of the same project). Each is read like a drop, from a checked plain file with
// no link on the way, and copied into an owner-only stage that fn gets as attach entries ("<file>=<caption>").
// asks.collect's own --task path is never used here: it follows links, and the task's folder is the agent's.
function withFiles(who, runFolder, { evidence = [], task = '' }, fn) {
  const stage = path.join(INGESTED, safeName(who.run), `stage-${crypto.randomBytes(4).toString('hex')}`);
  const put = (name, buf, cap = '') => {
    fs.mkdirSync(stage, { recursive: true });
    const at = path.join(stage, safeName(name));
    if (fs.existsSync(at)) throw new Error(`two attachments are named ${name}; rename one.`);
    fs.writeFileSync(at, buf);
    return `${at}${cap ? `=${cap}` : ''}`;
  };
  try {
    const attach = [];
    for (const e of evidence) {
      const [rel, ...cap] = e.split('=');
      const got = readUnder(runFolder, rel.trim(), MAX_ATTACH_BYTES);
      if (!got.buf) throw new Error(`can't attach ${rel.trim()}: ${got.reason}.`);
      attach.push(put(path.basename(rel.trim()), got.buf, cap.join('=')));
    }
    if (task) {
      sameProject(who, task);
      const dir = agentRunFolder(task);
      let names = [];
      if (realDir(path.join(dir, 'evidence'))) { try { names = fs.readdirSync(path.join(dir, 'evidence')); } catch { /* none */ } }
      // As asks.collect picks them: what the owner can look at, not the run's logs and data.
      names = names.filter(f => MEDIA.test(f) && f !== 'EVIDENCE.md').sort();
      if (!names.length && !attach.length) throw new Error(`task ${task} has no proof to attach yet.`);
      for (const f of names) {
        const got = readUnder(dir, `evidence/${f}`, MAX_ATTACH_BYTES);
        if (!got.buf) throw new Error(`can't attach ${task}'s ${f}: ${got.reason}.`);
        attach.push(put(`${task}-${f}`, got.buf));
      }
    }
    return fn(attach);
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

// A card of the sender's own project, or a plain refusal.
function sameProject(who, task) {
  let m;
  try { m = cards.load(task).meta; } catch { throw new Error(`no task ${task}.`); }
  if (m.id !== task) throw new Error(`no task ${task}.`);
  if (m.project !== who.project) throw new Error(`${task} isn't a task of ${who.project}.`);
  return m;
}

// The file types asks.collect attaches (its list isn't exported).
const MEDIA = /\.(png|jpe?g|webp|gif|svg|mp4|webm|wav|mp3|ogg|flac|m4a|html?|pdf|md|txt)$/i;

// How owner.caller() would name the sender, for records that keep a label ("asked by the lead").
const label = who => who.lead ? 'the lead' : `the ${who.role} (task ${who.task})`;
// Run a shared writer with its events stamped as the sender's class, never the shell's guess.
const as = (who, fn) => events.as(who.cls, fn);
const stampOf = who => ({ project: who.project, actor: who.cls, by: who.actor });

// The lead's answer to one of its tasks, kept owner-side and labelled as the lead's. A drop can never make an answer
// read "from owner": the label isn't a field.
function answer(who, { task, text: said }) {
  let m;
  try { m = cards.load(task).meta; } catch { throw new Error(`no task ${task}.`); }
  if (m.id !== task) throw new Error(`no task ${task}.`);
  if (m.project !== who.project) throw new Error(`${task} isn't a task of ${who.project}.`);
  if (cards.cancelled(m)) throw new Error(`${cards.cancelledWords(task, ', and takes no answer')}.`);
  fs.mkdirSync(ANSWERS, { recursive: true });
  // question: the one it closes, so the Inbox and the runner stop treating it as open (runner.recordAnswer does the same).
  const entry = { at: new Date().toISOString(), from: 'lead', label: inbox.answerLabel('lead'), actor: who.actor, text: said, question: inbox.unanswered(task)?.title || '' };
  fs.appendFileSync(inbox.answerFile(task), JSON.stringify(entry) + '\n');
  events.emit(task, 'answered', `Lead: ${said}`.slice(0, 120), { project: who.project, actor: 'lead', by: who.actor });
  // As `atelier answer` does: a task waiting on its question goes back in the queue. Raising its budget stays an
  // explicit card change, so an out-of-budget task is left for the lead to extend.
  if (m.status === 'needs-you' && !/Used all|budget/.test(m.reason || '')) cards.queue(task, {}, now => now.status === 'needs-you');
  return `answer:${task}`;
}

// A board change, as `atelier stop|cancel|close|resume` makes it. The lead may change any card in its project; a
// specialist only stops or cancels its own. The reason names the real role, never "owner".
function card(who, d) {
  const { action, task = who.task, why = '', note: said = '' } = d;
  if (!who.lead && (action === 'add' || task !== who.task || !['stop', 'cancel'].includes(action))) throw new Error('a specialist can only stop or cancel its own task; ask the lead for anything else.');
  if (action === 'add') return `${addCard(who, d)}`;
  if (!task) throw new Error('say which task ("task").');
  const m = sameProject(who, task);
  if (action === 'extend') return extendCard(who, m, d);
  if (action === 'approve') return approveCard(who, m, d);
  if (who.lead && action === 'cancel' && !why) throw new Error(`say why ("why": ${Object.keys(CANCEL_WHY).join(', ')}).`);
  const by = who.lead ? 'the lead' : `the ${who.role} itself`;
  const stamp = { project: who.project, actor: who.cls, by: who.actor };
  // The run's own runner may be the process ingesting this: it sees the new status when the iteration ends.
  const stop = () => { const pid = runnerPid(task) || m.pid; if (Number(pid) !== process.pid) stopRunner(m); };
  // `atelier retry` is the one deliberate way back from a cancel.
  if (cards.cancelled(m) && (action === 'stop' || action === 'resume' && !d.retry)) throw new Error(`${cards.cancelledWords(task)}.`);
  if (action === 'stop') {
    stop();
    cards.update(task, { status: 'paused', reason: `stopped by ${by}`, pid: '' });
    events.emit(task, 'paused', `stopped by ${by}`, stamp);
  } else if (action === 'cancel') {
    stop();
    const reason = `cancelled by ${by}${why ? ` (${why})` : ''}${said ? `: ${said}` : ''}`;
    const work = tidy.saveAtCancel(cards.load(task).meta, path.join(HOME, 'runs', task));
    if (work.saved) events.emit(task, 'saved', `uncommitted work saved on ${m.branch} at cancel`, stamp);
    if (work.problem) events.emit(task, 'save-failed', `uncommitted work couldn't be saved at cancel: ${work.problem}`, stamp);
    cards.update(task, { status: 'failed', reason, pid: '', ...(why && { cancel_why: why }) });
    events.emit(task, 'failed', reason, stamp);
  } else if (action === 'close') {
    const reason = said || `closed by ${by}`;
    cards.update(task, { status: 'done', reason });
    events.emit(task, 'done', reason, stamp);
  } else {
    if (m.status === 'running' && (runnerPid(task) || alive(m.pid))) throw new Error(`${task} is already running.`);
    const saved = cards.queue(task, { cancel_why: '', waits_told: '' }, now => d.retry || !cards.cancelled(now));
    if (!saved) throw new Error(`${cards.cancelledWords(task)}.`);
    const waiting = saved.meta.status !== 'queued';
    events.emit(task, waiting ? 'paused' : 'queued', waiting ? saved.meta.reason : d.retry ? 'retry' : 'resume', stamp);
  }
  return `card:${task}`;
}

// The lead's new task, with every check `atelier add` makes (gates, roster, cited criteria, an open checklist line,
// research and outside-the-checklist budgets, known tools). The repo is the project's own; autonomy and where it runs
// are the project's and the owner's defaults, never the drop's. Every task it waits on must be of the same project.
function addCard(who, o) {
  const alias = who.project, d = config().defaults;
  if (!o.title) throw new Error('a new task needs a "title".');
  if (!o.check) throw new Error('every task needs a "check": a command that exits 0 only when the task is done.');
  const p = project.load(alias);
  const repoPath = resolveRepo(alias);
  const base = o.base || p.base || gitx.git(repoPath, 'symbolic-ref', '--short', 'HEAD').out || d.base;
  const role = o.role || '', phase = o.phase || '';
  if (role) project.roleTemplate(role); // throws on an unknown role
  const researching = role === 'researcher';
  if (researching && !(o.budget > 0 && o.budget <= checklist.RESEARCH_MAX)) throw new Error(`research needs a "budget" of at most $${checklist.RESEARCH_MAX}; ask one sharp question, and run another task for the next one.`);
  const missing = researching ? [] : project.missingGates(p, { phase: phase || undefined, role });
  if (missing.length) throw new Error(`${alias} needs these gates approved first: ${missing.join(', ')}.`);
  if (role && !p.roster.some(r => r.role === role) && role !== 'builder' && role !== 'researcher') throw new Error(`${role} isn't on ${alias}'s roster. Ask the owner to add it (atelier project role add ${alias} ${role}).`);
  const known = decisions.loadCriteria(alias).criteria;
  const cited = decisions.criteriaIds(o.criteria || '');
  if (known.length && !phase && !researching) {
    if (!cited.length) throw new Error(`cite the acceptance criteria this task satisfies ("criteria": "AC-1,AC-2").`);
    const bad = cited.filter(i => !known.some(c => c.id === i && decisions.isApproved(c)));
    if (bad.length) throw new Error(`${bad.join(', ')} ${bad.length > 1 ? "aren't" : "isn't"} an approved criterion (approved: ${known.filter(decisions.isApproved).map(c => c.id).join(', ') || 'none'}).`);
  }
  const forLines = checklist.forIds(o.for);
  const outside = (o.outside || '').trim();
  if (!phase && !researching) {
    if (outside) { if (!(o.budget > 0 && o.budget <= checklist.OUTSIDE_MAX)) throw new Error(`work outside the checklist is for small fixes only: give it a "budget" of at most $${checklist.OUTSIDE_MAX}, or put it on the next checklist.`); }
    else checklist.checkFor(alias, forLines);
  }
  if (o.tools && toolkit.unknown(o.tools).length) throw new Error(`unknown tools: ${toolkit.unknown(o.tools).join(', ')} (see atelier tools).`);
  const after = o.after || [];
  for (const a of after) sameProject(who, a);
  // At strict trust every task waits for the owner to approve its plan.
  const initial = o.hold ? 'paused' : p.trust === 'strict' ? 'planned' : after.length ? 'paused' : 'queued';
  const id = cards.newId();
  cards.save({
    meta: {
      id, title: o.title, status: initial, project: alias, role, phase, criteria: cited.join(','),
      ...(forLines.length ? { for: forLines.join(',') } : {}), ...(outside ? { outside } : {}),
      ...(o.tools ? { tools: o.tools } : {}), ...(o.evidence === 'none' ? { evidence: 'none' } : {}), ...(after.length ? { waits_on: after.join(','), reason: `waiting for ${after.join(', ')} to be done` } : {}),
      ...(o.paid ? { paid: o.paid } : {}), ...(o.budget !== undefined ? { budget: o.budget } : {}), files: o.files || '',
      repo: repoPath, base, where: d.where, autonomy: p.autonomy || d.autonomy, check: o.check,
      iterations: o.iterations ?? d.iterations, hours: o.hours ?? d.hours, model: o.model || p.roster.find(r => r.role === role)?.model, effort: o.effort,
      priority: o.priority ?? 3, iteration: 0, actor: who.actor, created: new Date().toISOString(),
    },
    body: `## Goal\n\n${(o.goal || o.title).trim()}\n`,
  });
  events.emit(id, 'added', outside ? `${o.title} (outside the checklist: ${outside})` : o.title, stampOf(who));
  return id;
}

// More iterations, hours and budget, as `atelier extend`; a task stopped for budget or a question goes back in the
// queue. Today's budget for the whole project stays the owner's to raise.
function extendCard(who, m, o) {
  if (cards.cancelled(m)) throw new Error(`${cards.cancelledWords(m.id)}.`);
  const iterations = Number(m.iterations) + (o.iterations ?? 5);
  const hours = Number(m.hours) + (o.hours ?? 1);
  const cap = budget.taskLimit(m), spent = budget.taskSpend(m);
  const newCap = o.budget !== undefined ? cap + o.budget : spent >= cap ? cap + budget.limits(m.project).task : cap;
  if (budget.today(m.project).over) throw new Error(`${m.project} has used today's budget; only the owner can raise it. The task resumes tomorrow on its own.`);
  const requeue = ['needs-you', 'stalled', 'failed'].includes(m.status) || (m.status === 'paused' && /^for the lead:/.test(m.reason || ''));
  const patch = { iterations, hours, budget: newCap };
  if (requeue) cards.queue(m.id, patch, now => !cards.over(now));
  else cards.update(m.id, patch);
  events.emit(m.id, 'extended', `${iterations} iterations, ${hours}h, $${newCap} budget`, stampOf(who));
  return `card:${m.id}`;
}

// Approving a requested card, as `atelier approve`. A planned task is the owner's to approve.
function approveCard(who, m, o) {
  if (m.status === 'planned') throw new Error(`${m.id} is a planned task: approving its plan is the owner's decision, in the Inbox.`);
  if (m.status !== 'requested') throw new Error(`${m.id} is ${m.status}; only requested tasks need the lead's approval.`);
  if (m.role === 'lead') throw new Error(`${m.id} is a request for the lead: handle it yourself, then close it.`);
  const patch = { status: 'queued', reason: '' };
  if (!m.phase) {
    if (o.outside) { if (!(o.budget > 0 && o.budget <= checklist.OUTSIDE_MAX)) throw new Error(`work outside the checklist is for small fixes only: give it a "budget" of at most $${checklist.OUTSIDE_MAX}, or put it on the next checklist.`); patch.outside = o.outside; patch.budget = o.budget; }
    else { const ids = checklist.forIds(o.for); checklist.checkFor(m.project, ids); patch.for = ids.join(','); }
  }
  if (o.check) patch.check = o.check;
  if (o.criteria) patch.criteria = decisions.criteriaIds(o.criteria).join(',');
  if (o.paid) patch.paid = o.paid;
  if (!m.check && !patch.check) throw new Error(`${m.id} has no done-check yet; approve it with a "check".`);
  cards.update(m.id, patch);
  events.emit(m.id, 'approved', `request approved by lead: ${m.title}`, stampOf(who));
  return `card:${m.id}`;
}

// `atelier gate <alias> <phase> request | reopen`. A phase the owner delegated is approved by the lead at once, on
// the record, as today; any other request waits for the owner. An approved gate is never turned back into a request
// (that would undo the owner's approval), and a reopen is only a request on the gate: it stays approved until the
// owner agrees. The approval itself has no kind.
function gateRequest(who, { phase, action, summary = '', quote = '' }) {
  const alias = who.project, p = project.load(alias);
  const g = p.gates?.[phase];
  const settled = !!g && ['approved', 'skipped'].includes(g.status);
  if (action === 'request') {
    if (!summary.trim()) throw new Error('"summary" is required: what the owner is approving, in a few plain lines.');
    if (settled) throw new Error(`${phase} is already ${g.status}. To change it, ask the owner to reopen it.`);
    if (!project.dials(p).ownerGates.includes(phase)) { as(who, () => owner.approveGateDelegated(alias, phase, summary)); return `gate:${phase}:approved`; }
    p.gates[phase] = { status: 'requested', summary, at: new Date().toISOString() };
    project.save(p);
    events.emit(alias, 'gate-request', `${phase}: ${summary.slice(0, 160)}`, stampOf(who));
    return `gate:${phase}`;
  }
  if (!quote.trim()) throw new Error('"quote" is required: the owner\'s words asking for the reopen.');
  if (!settled) throw new Error(`${phase} isn't approved, so there is nothing to reopen.`);
  g.reopen = { why: quote, at: new Date().toISOString(), by: label(who) };
  project.save(p);
  events.emit(alias, 'gate-reopen-request', `${phase}, asked by ${label(who)}: ${quote.slice(0, 160)}`, stampOf(who));
  return `gate:${phase}:reopen`;
}

function criteriaRequest(who) {
  const drafts = decisions.loadCriteria(who.project).criteria.filter(c => c.status === 'draft').map(c => c.id);
  events.emit(who.project, 'criteria-request', `please review drafts: ${drafts.join(', ')}`, stampOf(who));
  return 'criteria-request';
}

// `atelier criteria <alias> add | retire`. The level is decided here, as decisions.addCriterion always does: an
// owner outcome is a draft until the owner approves it. Only a team check is the lead's to retire.
function criterion(who, { action, statement = '', type = 'test', verify = '', serves = '', level, id, note: said = '' }) {
  const alias = who.project;
  if (action === 'add') {
    if (!statement) throw new Error('a criterion needs a "statement".');
    const c = decisions.addCriterion(alias, { statement, kind: type, verify, serves, level });
    events.emit(alias, c.level === 'team' ? 'criterion-team' : 'criterion-draft', `${c.id}: ${c.statement}`, stampOf(who));
    return c.id;
  }
  if (!id) throw new Error('say which criterion ("id").');
  const c = decisions.findCriterion(decisions.loadCriteria(alias), id);
  if (decisions.levelOf(c) !== 'team') throw new Error(`${id} is an owner outcome: retiring it is the owner's decision. Ask in the Inbox (atelier ask).`);
  decisions.setStatus(alias, id, 'retired', 'lead', said);
  events.emit(alias, 'criterion-retire', `${id} (team check, retired by the lead)`, stampOf(who));
  return id;
}

// `atelier checklist <alias> propose | ready | add | move | drop | withdraw`. A research report is read from the project's
// own repo, only from atelier/research/, through no link; a ready line's pictures are read like an ask's.
function checklistChange(who, d, { runFolder }) {
  const alias = who.project;
  if (d.action === 'propose') {
    let research = '';
    if (d.research) {
      const rel = d.research.replace(/\\/g, '/');
      if (!/^atelier\/research\/[\w.-]+\.md$/.test(rel)) throw new Error('"research" must be a report under atelier/research/ in your project, like atelier/research/inbox.md.');
      const repo = resolveRepo(alias);
      const got = readUnder(repo, rel, MAX_BYTES * 4);
      if (!got.buf) throw new Error(`can't read ${rel}: ${got.reason}.`);
      research = path.join(repo, ...rel.split('/'));
    }
    const r = as(who, () => checklist.propose(alias, { goal: d.goal || '', items: d.items || [], cost: d.cost, why: d.why || '', research, noResearch: d.noResearch || '' }));
    return `round ${r.n}`;
  }
  if (d.action === 'ready') {
    if (!d.id) throw new Error('say which line ("id").');
    return withFiles(who, runFolder, d, attach => as(who, () => checklist.ready(alias, d.id, { how: d.how || '', attach, links: d.links || [] })).item.id);
  }
  if (d.action === 'add') return as(who, () => checklist.addLine(alias, d.text || '', d.owner || '')).id;
  if (d.action === 'move' || d.action === 'drop') {
    if (!d.id) throw new Error('say which line ("id").');
    return as(who, () => checklist[d.action](alias, d.id, d.owner || '')).item.id;
  }
  return `round ${as(who, () => checklist.withdraw(alias)).n}`;
}

// `atelier screen request`, from a task (never the lead): the owner allows or declines it in the Inbox.
function screenRequest(who, { why = '', minutes }) {
  if (!who.task) throw new Error('only a task agent asks for the screen.');
  if (screen.granted(who.project, who.task)) return 'already allowed';
  const r = as(who, () => screen.request(who.project, who.task, why, minutes));
  return r.already ? 'already asked' : r.id;
}

function auditFixed(who, { id, note: said = '' }) {
  return as(who, () => auditor.judge(who.project, id, 'fixed', said)).id;
}

function overruled(who, { text: said }) {
  const p = project.load(who.project);
  p.overrules.push({ at: new Date().toISOString(), text: said, by: label(who) });
  project.save(p);
  events.emit(who.project, 'overrule', said, stampOf(who));
  return `overrule ${p.overrules.length}`;
}

// `atelier project role add|remove | setup | suite | runenv`. Each runs on the owner's PC or widens what agents may
// edit, so from a drop it is never applied: it waits in the owner's Inbox (project.proposeRunChange).
function projectChange(who, d) {
  const { kind: _k, v: _v, wrote: _w, ...change } = d;
  if (/^role-/.test(d.change) && !d.role) throw new Error('say which role ("role").');
  if (d.change === 'runenv' && !d.env) throw new Error('say which settings ("env").');
  if (/^(setup|suite)$/.test(d.change) && typeof d.command !== 'string') throw new Error('say which command ("command"; "" clears it).');
  const c = as(who, () => project.proposeRunChange(who.project, change, { role: 'lead', label: label(who) }));
  return c ? `run-change:${c.id}` : 'no change';
}

function askReply(who, { id, text: said, reopen = false, tell = false }) {
  return as(who, () => asks.reply(who.project, id, said, { reopen, tell })).id;
}

function talk(who, d, { runFolder }) {
  return withFiles(who, runFolder, { evidence: d.evidence }, attach => chat.say(who.project, { text: d.text || '', attach, about: chat.parseAbout(d.about), upto: d.upto })).id;
}

function askWithdraw(who, { id }) {
  return as(who, () => asks.withdraw(who.project, id)).id;
}

// ---------- areas and notes on pictures (C-65, C-66) ----------
// Both are exported for `atelier area` and `atelier note`, so a lead gets the same checks with or without the
// agents' account. Neither asks who calls: the drop folder and the command do that first.

// What the lead says about one area: its line, and which picture is the design now. Stored for the map to read.
export function setArea(alias, id, { line, current } = {}) {
  const areas = readMap(alias).areas;
  if (!areas.length) throw new Error(`${alias} has no map yet, so there is no area to change. It is made when the owner first opens the project's Map.`);
  const area = areas.find(a => a.id === id);
  if (!area) throw new Error(`There is no area "${String(id).slice(0, 60)}" in ${alias}. List them with: atelier area ${alias}`);
  const clear = v => v === '' || v === 'auto';
  const said = line === undefined || clear(line) ? '' : String(line).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (said.split(' ').length > 7 || said.length > 120) throw new Error('An area’s line is seven words at most, so nothing was changed. Say it shorter.');
  if (current !== undefined && !clear(current) && ![area.current, ...area.pics, ...area.older].includes(current)) throw new Error(`That picture isn't one of this area's, so nothing was changed. List them with: atelier area ${alias} ${id}`);
  const file = path.join(mapDir(alias), 'areas.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`${file} can't be read, so nothing was changed. Fix or delete it, then try again.`);
  }
  if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
  const mine = { ...all[id] };
  if (line !== undefined) mine.line = said;
  if (current !== undefined) mine.current = clear(current) ? '' : current;
  for (const k of ['line', 'current']) if (!mine[k]) delete mine[k];
  if (Object.keys(mine).length) all[id] = mine; else delete all[id];
  writeJson(file, all);
  return { id, ...mine };
}

// A changed picture for a note, read from one of this project's own places: its repository, its map folder, or the
// run folder or checkout of the lead or one of its tasks. That includes the agents' own clones, which
// lib/picture-notes.mjs doesn't know, so the file is read here, link by link as a drop's attachment is, and handed to
// it as a copy in the map folder, which it does allow.
export function sendChanged(alias, noteId, { file, text: said } = {}) {
  notes.get(alias, noteId); // an unknown project or note is refused before anything is read
  const got = ownFile(alias, file);
  const stage = path.join(mapDir(alias), `incoming-${crypto.randomBytes(6).toString('hex')}`);
  try {
    fs.mkdirSync(stage, { recursive: true });
    const copy = path.join(stage, 'picture');
    fs.writeFileSync(copy, got.buf);
    return notes.changed(alias, noteId, { file: copy, text: said });
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

function ownFile(alias, file) {
  const no = () => new Error('That file isn’t one of this project’s own pictures, so nothing was done. Use one from its repository or from the proof of one of its tasks.');
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file)) throw no();
  const mine = id => {
    if (id === `lead-${alias}` || id === `audit-${alias}`) return true;
    try { return /^\w+$/.test(id) && cards.load(id).meta.project === alias; } catch { return false; }
  };
  // Atelier's own folders first: in them only the folder's name says whose a file is. The walk starts at a folder
  // the agent can't replace, so none of the folders on the way down can be a junction to somewhere else.
  const places = [
    [paths.runs, p => mine(p[0])],
    [paths.worktrees, p => mine(p[0])],
    [agentRoot(), p => (p[0] === 'runs' && mine(p[1])) || (p[0] === 'clones' && p[1] === alias && (p[2] === 'lead' || mine(p[2])))],
    [mapDir(alias), () => true],
    [readJson(paths.repos, {})[alias], () => true],
  ];
  for (const [root, ok] of places) {
    if (!root) continue;
    const rel = path.relative(root, file);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
    if (!ok(rel.split(path.sep))) throw no();
    const got = readUnder(root, rel, notes.MAX_PICTURE);
    if (!got.buf) throw new Error(`That picture can't be used, so nothing was done: ${got.reason}.`);
    return got;
  }
  throw no();
}
