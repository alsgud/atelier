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
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, config, renameRetry, resolveRepo, alive } from './home.mjs';
import * as cards from './card.mjs';
import * as project from './project.mjs';
import * as messages from './messages.mjs';
import * as asks from './asks.mjs';
import * as events from './events.mjs';
import * as gitx from './git.mjs';
import * as tidy from './tidy.mjs';
import { runnerPid, stopRunner } from './runner.mjs';

export const V = 1;
export const MAX_BYTES = 64 * 1024;
const MAX_ATTACH_BYTES = 40 * 1024 * 1024;
export const PER_HOUR = 30;
export const INGESTED = path.join(HOME, 'ingested');
// The lead's answers to a task, out of the agent's reach (section 2, "Answers move out of the agent's reach"). The
// runner's prompt reads them from here once step 3 lands; until then they're kept, with their true label.
export const ANSWERS = path.join(HOME, 'answers');
export const EVENT_TYPES = ['note', 'step', 'blocked'];
const IDENTITY = ['actor', 'by', 'from', 'author', 'owner'];
// Names an agent might try for an owner decision. They get a plain "that's the owner's" refusal instead of
// "unknown kind", but every other unknown kind is refused all the same.
const OWNER_KINDS = new Set(['approve', 'gate-approve', 'gate-skip', 'gate-reopen', 'merge', 'charter', 'charter-approve', 'criteria-approve', 'criteria-accept', 'ruling', 'holdout', 'holdout-set', 'run-change', 'dial', 'pace', 'owner-answer', 'decide']);
// Kinds of the design's drop format whose owner-side handling comes with the CLI's drop mode (build step 2).
const LATER = new Set(['gate-request', 'criteria-request', 'criteria', 'checklist', 'screen-request', 'audit-fixed', 'overrule', 'project-change']);

// ---------- field checks: each returns '' when fine, or what's wrong ----------
const text = max => v => typeof v === 'string' && v.trim() && v.length <= max ? '' : `must be text, under ${max} characters`;
const slug = v => typeof v === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(v) ? '' : 'must be a short name like contract-change';
const oneOf = list => v => list.includes(v) ? '' : `must be one of ${list.join(', ')}`;
const texts = (n, max) => v => Array.isArray(v) && v.length <= n && v.every(x => typeof x === 'string' && x.length <= max) ? '' : `must be a list of at most ${n} short texts`;
const bool = v => typeof v === 'boolean' ? '' : 'must be true or false';
// A card id, as the board names cards: no path separators, no dots, so it can't climb out of the board folder.
const taskId = v => typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v) ? '' : 'must be a task id like wm78';
const iso = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? '' : 'must be a time';

// Each kind: its fields ([required, check]), whether only the lead may send it, and what it becomes.
const KINDS = {
  request: { fields: { to: [true, text(60)], kind: [false, slug], text: [true, text(4000)] }, run: (d, who) => fileRequest(who, d) },
  msg: { fields: { to: [true, text(60)], type: [true, oneOf(messages.TYPES)], text: [true, text(1200)] }, run: (d, who) => sendMessage(who, d) },
  event: { fields: { type: [true, oneOf(EVENT_TYPES)], text: [true, text(500)] }, run: (d, who) => note(who, d) },
  ask: {
    lead: true,
    fields: {
      type: [true, oneOf(asks.KINDS)], title: [true, text(140)], body: [false, text(4000)], todo: [false, text(300)],
      options: [false, texts(8, 300)], recommend: [false, text(300)], links: [false, texts(8, 500)], plans: [false, texts(20, 20)],
      lines: [false, texts(20, 20)], separate: [false, bool], evidence: [false, texts(16, 400)],
    },
    run: (d, who, ctx) => ask(who, d, ctx),
  },
  answer: { lead: true, fields: { task: [true, taskId], text: [true, text(4000)] }, run: (d, who) => answer(who, d) },
  // Board changes. Adding, extending (budget), approving and retrying come with the CLI's drop mode (step 2).
  card: { fields: { action: [true, oneOf(['stop', 'cancel', 'close', 'resume'])], task: [false, taskId], why: [false, v => oneOf(Object.keys(CANCEL_WHY))(v)], note: [false, text(200)] }, run: (d, who) => card(who, d) },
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
// The run folder, out\ and receipts\ are all the agent's to delete and recreate, so any of them could be a junction
// to an owner folder (the board, or ~/.atelier itself). Listing and moving "drops" out of such a folder would empty
// the owner's board; writing receipts into one could overwrite config.json. So each must be a real directory, and
// out\ must stay the same directory across every move.
// It never throws: whatever the agent leaves in its folder, the pass logs what it could and the next run's pass goes
// on (review of wm78: one squatted receipt stopped the sweep for every later run).
export function ingestRun(runFolder, { now = Date.now() } = {}) {
  runFolder = path.resolve(runFolder);
  const store = path.join(INGESTED, safeName(path.basename(runFolder)));
  const done = [];
  try { pass(runFolder, store, now, done); } catch (e) {
    try {
      fs.mkdirSync(store, { recursive: true });
      fs.appendFileSync(path.join(store, 'log.jsonl'), JSON.stringify({ at: new Date().toISOString(), name: '', ok: false, reason: `The pass stopped early: ${e.message}`, ref: '' }) + '\n');
    } catch { /* nothing more to do owner-side */ }
  }
  return done;
}

function pass(runFolder, store, now, done) {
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
  let names;
  try { names = fs.readdirSync(out); } catch { return; }
  names = names.filter(n => !n.endsWith('.tmp')).sort();
  if (!names.length) return;
  const who = whoIs(runId);
  const receipts = path.join(runFolder, 'receipts');
  fs.mkdirSync(store, { recursive: true });
  try { fs.mkdirSync(receipts, { recursive: true }); } catch { /* checked before each write */ }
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
  return dirs.flatMap(d => ingestRun(path.join(runs, d)));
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
  const named = IDENTITY.find(k => k in d);
  if (named) return { ok: false, reason: `Refused: a drop can't say who wrote it ("${named}"); Atelier takes that from the folder it came from.` };
  if (typeof d.kind !== 'string') return { ok: false, reason: 'Refused: it has no "kind".' };
  if (OWNER_KINDS.has(d.kind)) return { ok: false, reason: 'Refused: that is the owner\'s decision. Ask for it from the Inbox (atelier ask, or atelier gate|criteria ... request).' };
  if (LATER.has(d.kind)) return { ok: false, reason: `Refused: a ${d.kind} isn't accepted from the drop folder yet.` };
  const spec = KINDS[d.kind];
  if (!spec) return { ok: false, reason: `Refused: unknown kind "${String(d.kind).slice(0, 40)}".` };
  for (const k of Object.keys(d)) {
    if (k === 'v' || k === 'kind') continue;
    if (k === 'wrote') { if (iso(d.wrote)) return { ok: false, reason: `Refused: "wrote" ${iso(d.wrote)}.` }; continue; }
    if (!spec.fields[k]) return { ok: false, reason: `Refused: "${k.slice(0, 40)}" isn't a field of a ${d.kind}.` };
    const bad = spec.fields[k][1](d[k]);
    if (bad) return { ok: false, reason: `Refused: "${k}" ${bad}.` };
  }
  const missing = Object.entries(spec.fields).find(([k, [req]]) => req && !(k in d));
  if (missing) return { ok: false, reason: `Refused: a ${d.kind} needs "${missing[0]}".` };
  if (spec.lead && !who.lead) return { ok: false, reason: `Refused: only the lead can send ${d.kind === 'ask' ? 'an ask' : `an ${d.kind}`}.` };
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
  const stage = path.join(INGESTED, safeName(who.run), `stage-${crypto.randomBytes(4).toString('hex')}`);
  try {
    const attach = [];
    for (const e of d.evidence || []) {
      const [rel, ...cap] = e.split('=');
      const got = readUnder(runFolder, rel.trim(), MAX_ATTACH_BYTES);
      if (!got.buf) throw new Error(`can't attach ${rel.trim()}: ${got.reason}.`);
      fs.mkdirSync(stage, { recursive: true });
      const at = path.join(stage, path.basename(rel.trim()));
      fs.writeFileSync(at, got.buf);
      attach.push(`${at}${cap.length ? `=${cap.join('=')}` : ''}`);
    }
    const a = asks.ask(who.project, {
      kind: d.type, title: d.title, body: d.body || '', todo: d.todo || '', options: d.options || [], recommend: d.recommend || '',
      links: d.links || [], plans: d.plans || [], lines: d.lines || [], separate: !!d.separate, attach, actor: who.actor,
    });
    return a.id;
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

// The lead's answer to one of its tasks, kept owner-side and labelled as the lead's. A drop can never make an answer
// read "from owner": the label isn't a field.
function answer(who, { task, text: said }) {
  let m;
  try { m = cards.load(task).meta; } catch { throw new Error(`no task ${task}.`); }
  if (m.id !== task) throw new Error(`no task ${task}.`);
  if (m.project !== who.project) throw new Error(`${task} isn't a task of ${who.project}.`);
  fs.mkdirSync(ANSWERS, { recursive: true });
  fs.appendFileSync(path.join(ANSWERS, `${task}.jsonl`), JSON.stringify({ at: new Date().toISOString(), from: 'lead', actor: who.actor, text: said }) + '\n');
  events.emit(task, 'answered', `Lead: ${said}`.slice(0, 120), { project: who.project, actor: 'lead', by: who.actor });
  // As `atelier answer` does: a task waiting on its question goes back in the queue. Raising its budget stays an
  // explicit card change, so an out-of-budget task is left for the lead to extend.
  if (m.status === 'needs-you' && !/Used all|budget/.test(m.reason || '')) cards.update(task, { status: 'queued', reason: '' });
  return `answer:${task}`;
}

// A board change, as `atelier stop|cancel|close|resume` makes it. The lead may change any card in its project; a
// specialist only stops or cancels its own. The reason names the real role, never "owner".
function card(who, { action, task = who.task, why = '', note: said = '' }) {
  if (!task) throw new Error('say which task ("task").');
  if (!who.lead && (task !== who.task || !['stop', 'cancel'].includes(action))) throw new Error('a specialist can only stop or cancel its own task; ask the lead for anything else.');
  let m;
  try { m = cards.load(task).meta; } catch { throw new Error(`no task ${task}.`); }
  if (m.id !== task) throw new Error(`no task ${task}.`);
  if (m.project !== who.project) throw new Error(`${task} isn't a task of ${who.project}.`);
  if (who.lead && action === 'cancel' && !why) throw new Error(`say why ("why": ${Object.keys(CANCEL_WHY).join(', ')}).`);
  const by = who.lead ? 'the lead' : `the ${who.role} itself`;
  const stamp = { project: who.project, actor: who.cls, by: who.actor };
  // The run's own runner may be the process ingesting this: it sees the new status when the iteration ends.
  const stop = () => { const pid = runnerPid(task) || m.pid; if (Number(pid) !== process.pid) stopRunner(m); };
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
    cards.update(task, { status: 'queued', reason: '' });
    events.emit(task, 'queued', 'resume', stamp);
  }
  return `card:${task}`;
}
