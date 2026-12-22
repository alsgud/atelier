// Append-only event log that heartbeats read. Each reader (a project's lead, or the foreman)
// keeps its own "seen" offset, so one reader marking events doesn't hide them from another.
//
// A stable feed (audit 2026-12-20, finding 8): the log had grown to 35k lines with ids that mixed tasks, projects and
// `atelier`, and who did something lived only in regexes over the message. So every line now says, as fields:
//   v        the line format (1). Older lines have none and still read the same.
//   project  the project it belongs to ('' for Atelier itself)
//   actor    who did it: owner | lead | specialist | auditor | atelier. Only the owner's own context says owner
//            (the dashboard's click handler, or the owner's terminal), by the same test as owner.caller().
//   key      what it is about: the Inbox item key when an owner decision names one, else task:<id> / project:<alias>.
// Offsets are global byte positions across rotation: when the log passes ROTATE_BYTES it moves to
// events-<offset of its first byte>.jsonl and a fresh log starts there, so a cursor or a "seen" mark taken before a
// rotation still points at the same event after it.
import fs from 'node:fs';
import path from 'node:path';
import { paths, HOME } from './home.mjs';
import * as cards from './card.mjs';

export const V = 1;
export const ACTORS = ['owner', 'lead', 'specialist', 'auditor', 'atelier'];
const ROTATE_BYTES = Number(process.env.ATELIER_EVENTS_ROTATE_BYTES) || 4 * 1024 * 1024;

// Who emits right now. `as` sets it for one synchronous call: the dashboard wraps the owner's click in as('owner'),
// and like owner.asOwner it holds only while fn runs synchronously, so nothing after an await can borrow it.
let context = null;
export function as(actor, fn, { key } = {}) {
  if (!ACTORS.includes(actor)) throw new Error(`unknown actor ${actor}`);
  const was = context;
  context = { actor, key };
  try { return fn(); } finally { context = was; }
}

// Without a context: by the shell it runs in, as owner.caller() decides (agents' shells are never terminals).
function actorNow() {
  if (context) return context.actor;
  const role = process.env.ATELIER_ROLE || '', task = process.env.ATELIER_TASK || '';
  if (process.stdin.isTTY && process.stdout.isTTY && !task && role !== 'lead') return 'owner';
  if (role === 'lead') return 'lead';
  if (role === 'auditor') return 'auditor';
  if (role || task) return 'specialist';
  return 'atelier';
}

// The project an id belongs to: a task's project, a project alias itself, or '' (Atelier, a loose task).
function projectOf(id) {
  if (!id || id === 'atelier') return '';
  if (/^[\w-]+$/.test(id) && fs.existsSync(path.join(HOME, 'projects', `${id}.json`))) return id;
  try { return cards.load(id).meta.project || ''; } catch { return ''; }
}

// by: the full label of who wrote it ("backend (task wm78)", "lead (atelier-ui)"), when it is known for sure rather
// than guessed from the environment: lib/ingest.mjs takes it from the drop folder. actor stays one of ACTORS.

// A delegated phase approval (lib/owner.mjs approveGateDelegated) doesn't say which lead asked, so it woke that
// lead's own watch. A drop folder's request runs under as('lead') and a lead's folder only reaches its own project;
// a command line says whose lead it is, which may be another project's.
function gateApprover(type, actor, project) {
  if (type !== 'gate' || actor !== 'lead') return undefined;
  const alias = context ? project : process.env.ATELIER_PROJECT;
  return alias ? `lead (${alias})` : undefined;
}

export function emit(id, type, msg = '', { project, key, actor, by = gateApprover(type, actor || actorNow(), project ?? projectOf(id)) } = {}) {
  const p = project ?? projectOf(id);
  const k = key || context?.key || (p && id === p ? `project:${id}` : id && id !== 'atelier' ? `task:${id}` : 'atelier');
  const a = actor || actorNow();
  if (!ACTORS.includes(a)) throw new Error(`unknown actor ${a}`);
  const line = JSON.stringify({ v: V, ts: new Date().toISOString(), id, type, msg, project: p, actor: a, key: k, ...(by && { by }) }) + '\n';
  fs.appendFileSync(paths.events, line);
  rotate();
}

// ---------- files and offsets ----------
const dirOf = () => path.dirname(paths.events);
const ARCHIVE = /^events-(\d+)\.jsonl$/;
// Rotated files, oldest first, each with the global offset of its first byte.
function archives() {
  let names = [];
  try { names = fs.readdirSync(dirOf()); } catch { return []; }
  return names.map(f => ARCHIVE.exec(f)).filter(Boolean).map(m => ({ file: path.join(dirOf(), m[0]), base: Number(m[1]) })).sort((a, b) => a.base - b.base);
}
const sizeOf = f => { try { return fs.statSync(f).size; } catch { return 0; } };
// The current log's first byte, as a global offset: where the newest archive ends.
function baseNow(list = archives()) {
  const last = list.at(-1);
  return last ? last.base + sizeOf(last.file) : 0;
}

function rotate() {
  let size;
  try { size = fs.statSync(paths.events).size; } catch { return; }
  if (size < ROTATE_BYTES) return;
  const to = path.join(dirOf(), `events-${baseNow()}.jsonl`);
  // Another process may have rotated it a moment ago: then the name is taken, or the log is short again.
  if (fs.existsSync(to) || sizeOf(paths.events) < ROTATE_BYTES) return;
  // One plain try, not renameRetry: that one deletes its source when it gives up (right for a temp file), and here the
  // source is the log itself. A reader or virus scan holding it on a busy PC lost every event since the last
  // rotation that way, and the retries blocked the emit for seconds. Busy: the log stays put and the next emit tries.
  try { fs.renameSync(paths.events, to); } catch { return; /* busy: the next emit tries again */ }
  // Start the fresh log at once, so it is never missing between emits. 'a' leaves another process's first line be.
  // Two fresh logs can still look the same on disk (empty, same mtime): a reader that caches on the log keys on end().
  try { fs.appendFileSync(paths.events, ''); } catch { /* the next emit creates it */ }
}

// Bytes of a file from a local offset to its end.
function bytesFrom(file, from) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return Buffer.alloc(0); }
  try {
    const size = fs.fstatSync(fd).size;
    if (from >= size) return Buffer.alloc(0);
    const buf = Buffer.alloc(size - from);
    fs.readSync(fd, buf, 0, buf.length, from);
    return buf;
  } finally { fs.closeSync(fd); }
}

// A torn or hand-edited line is skipped, not fatal: one bad line used to break every reader of the log.
const parse = text => text.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });

// Complete lines after a global offset, across files, and the offset after the last one. A line still being written
// (no newline yet) is left for the next read.
function after(offset) {
  const list = archives();
  const files = [...list, { file: paths.events, base: baseNow(list) }];
  const out = [];
  let next = Math.max(0, Number(offset) || 0);
  for (let i = 0; i < files.length; i++) {
    const { file, base } = files[i];
    const end = i + 1 < files.length ? files[i + 1].base : Infinity;
    if (next >= end) continue;
    const buf = bytesFrom(file, Math.max(0, next - base));
    const cut = buf.lastIndexOf(0x0a) + 1;
    if (!cut) { if (i + 1 < files.length) next = end; continue; }
    out.push(...parse(buf.subarray(0, cut).toString('utf8')));
    next = Math.max(next, base) + cut;
    if (i + 1 < files.length && next < end) next = end; // an archive's torn last line is never finished
  }
  return { events: out, next };
}

// Where the log ends now, as a global offset: "from now" for a reader that keeps its own place (atelier watch).
export function end() { const list = archives(); return baseNow(list) + sizeOf(paths.events); }

// Every event ever, archives included, oldest first: for readers that look back over all history (the journal,
// the effectiveness page). Reading only events.jsonl would lose everything before the last rotation.
export function history() { return after(0).events; }

// project: only events for that project's tasks. noProject: only tasks outside any project.
// afterOffset: a cursor, read only. Returns { events, next }; pass `next` back for what came after.
export function read({ unseen = false, mark = false, sinceMin, project, noProject = false, afterOffset } = {}) {
  if (afterOffset !== undefined) return after(afterOffset);
  if (!fs.existsSync(paths.events) && !archives().length) return [];
  const seenFile = `${paths.eventsSeen}${project ? `.${project}` : noProject ? '.foreman' : ''}`;
  let events;
  if (!unseen && !mark) {
    // The whole log, read once per dashboard page build (cards.hold) however many times the build asks. Right
    // after a rotation the current file is short, so the newest archive is read with it: history never drops to nothing.
    // Held only while the log is unchanged. The owner can click while a page is being built (it builds in a worker),
    // and inbox.memoOn then counted "Decided today" from the build's older snapshot and kept that under the new
    // file's signature: one short until something else was logged. Keyed on end(), which grows with every line and
    // stays put across a rotation, so no two states of the log share a key. And read again if the log moved while it
    // was read: a rotation between listing the archives and reading events.jsonl dropped the just-rotated file.
    const recent = cards.held(`events@${end()}`, () => {
      for (let i = 0; ; i++) {
        const at = end(), list = archives(), last = list.at(-1);
        const snap = { older: list.slice(0, -1), events: parse((last ? bytesFrom(last.file, 0).toString('utf8') : '') + bytesFrom(paths.events, 0).toString('utf8')) };
        if (end() === at || i >= 3) return snap;
      }
    });
    events = recent.events;
    // A busy day rotates more than once, and "Decided today" then lost the decisions in the older files. So a
    // windowed read goes further back for as long as the oldest event it has is still inside the window.
    if (sinceMin) {
      const cutoff = Date.now() - sinceMin * 60_000;
      for (let i = recent.older.length - 1; i >= 0 && Date.parse(events[0]?.ts) >= cutoff; i--) {
        const { file } = recent.older[i];
        events = cards.held(`events:${file}`, () => parse(bytesFrom(file, 0).toString('utf8'))).concat(events);
      }
    }
    events = events.map(e => ({ ...e }));
  } else {
    // Seen marks are global offsets. Before rotation existed they were offsets into the one file, which is the same.
    const r = after(unseen ? Number(safeRead(seenFile) || 0) : 0);
    if (mark) fs.writeFileSync(seenFile, String(r.next));
    events = r.events;
  }
  if (sinceMin) {
    const cutoff = Date.now() - sinceMin * 60_000;
    events = events.filter(e => Date.parse(e.ts) >= cutoff);
  }
  if (project || noProject) {
    const owner = new Map(cards.all().map(c => [c.meta.id, c.meta.project || '']));
    // Project-level events (gates, trust, overrules) use the project alias as their id.
    events = events.filter(e => project ? (owner.get(e.id) === project || e.id === project) : (owner.has(e.id) && !owner.get(e.id)));
  }
  return events;
}

function safeRead(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}
