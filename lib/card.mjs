// Task cards: one markdown file per task, flat `key: value` frontmatter plus a free-form body.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { paths, renameRetry, checkId } from './home.mjs';

// Board states, after Agent Office's bubbles: working / needs you / finished / stale.
// v2 adds `planned` (waiting for the owner to approve the task's plan) and `requested` (a
// specialist's request card, waiting for the lead to triage).
export const STATES = ['planned', 'requested', 'queued', 'running', 'needs-you', 'review', 'done', 'stalled', 'failed', 'paused'];

const KEY_ORDER = [
  'id', 'title', 'status', 'reason', 'project', 'role', 'phase', 'criteria', 'files', 'kind', 'waits_on', 'waits_told', 'requested_by', 'actor', 'review_rounds', 'test_touch', 'cost_usd', 'tokens_total', 'live_tokens', 'iter_started', 'iter_minutes', 'inbox_at',
  'repo', 'base', 'branch', 'where', 'autonomy', 'check',
  'iterations', 'hours', 'model', 'effort', 'priority', 'iteration', 'elapsed_min', 'last_check',
  'pid', 'heartbeat', 'worktree', 'pr', 'created', 'updated',
];

// Names and references stay text even when they happen to be all digits (a task id like 8988).
const TEXT_KEYS = new Set(['id', 'title', 'reason', 'project', 'role', 'phase', 'criteria', 'files', 'waits_on', 'waits_told', 'requested_by', 'actor', 'repo', 'base', 'branch', 'where', 'check', 'model', 'effort', 'worktree', 'pr', 'for']);

export function parse(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error('card has no frontmatter');
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    const raw = line.slice(i + 1).trim();
    meta[key] = !TEXT_KEYS.has(key) && /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
  }
  return { meta, body: m[2].trim() };
}

export function serialize({ meta, body }) {
  const keys = [...KEY_ORDER.filter(k => k in meta), ...Object.keys(meta).filter(k => !KEY_ORDER.includes(k))];
  const lines = keys
    .filter(k => meta[k] !== undefined && meta[k] !== null && meta[k] !== '')
    .map(k => `${k}: ${String(meta[k]).replace(/\r?\n/g, ' ')}`);
  return `---\n${lines.join('\n')}\n---\n\n${body.trim()}\n`;
}

export function cardPath(id) {
  return path.join(paths.board, `${checkId(id)}.md`);
}

export function load(id) {
  const file = cardPath(id);
  if (!fs.existsSync(file)) throw new Error(`No task "${id}"`);
  return parse(fs.readFileSync(file, 'utf8'));
}

// `updated` is also the date a finished task shows as finished, so a tidy-up that isn't news passes keepDate.
export function save(card, { keepDate = false } = {}) {
  if (!keepDate) card.meta.updated = new Date().toISOString();
  const file = cardPath(card.meta.id);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, serialize(card));
  renameRetry(tmp, file);
  return card;
}

// Read-modify-write so a runner's heartbeat doesn't clobber a status change made from the CLI.
export function update(id, patch) {
  const card = load(id);
  Object.assign(card.meta, typeof patch === 'function' ? patch(card.meta) : patch);
  return save(card);
}

// Cards whose fate someone has decided. The scheduler and runners act on lists and cards read minutes earlier, and
// wrote their status without looking again, so a cancelled task ran again (tebf, Dec 2026).
export const cancelled = m => m.status === 'failed' && /^cancelled\b/i.test(m.reason || '');
export const stopped = m => m.status === 'paused' && /^stopped by\b/.test(m.reason || '');
export const over = m => m.status === 'done' || cancelled(m) || stopped(m);
export const cancelledWords = (id, extra = '') => `${id} was cancelled, so it stays cancelled${extra}. To bring it back on purpose: atelier retry ${id}`;

// update(), only if the card as it is on disk now still passes `when`. Returns the saved card, or null when it was
// left alone (or is gone). opts as in save.
export function updateIf(id, when, patch, opts) {
  let card;
  try { card = load(id); } catch { return null; }
  if (!when(card.meta)) return null;
  Object.assign(card.meta, typeof patch === 'function' ? patch(card.meta) : patch);
  return save(card, opts);
}

// The tasks in waits_on as they are now. A missing card counts as failed: it will never be done.
export const waitsOn = m => String(m.waits_on || '').split(',').filter(Boolean).map(id => {
  try { const d = load(id).meta; return { id, status: d.status, request: d.requested_by === m.id }; } catch { return { id, status: 'failed', request: false }; }
});

// What still holds a task back from starting: the tasks it was made to come after (`--after`) that aren't done.
// Its own requests don't count: resuming past one of those is the lead's to decide, as when it declines one.
export const heldBy = m => waitsOn(m).filter(w => !w.request && w.status !== 'done').map(w => w.id);
export const waitingWords = ids => `waiting for ${ids.join(', ')} to be done`;

// Every way back into the queue goes through here (answer, extend, resume, retry, budget, dead runner): a task that
// still has something to wait for goes back to waiting instead (g6ex). `when` as in updateIf.
export function queue(id, patch = {}, when = () => true) {
  return updateIf(id, when, m => {
    const left = heldBy(m);
    return left.length ? { ...patch, status: 'paused', reason: waitingWords(left) } : { ...patch, status: 'queued', reason: '' };
  });
}

// A page build asks for every card many times over; only cards that changed on disk are read and parsed again.
// Each caller gets its own copy, since some change the meta they're given.
const parsed = new Map(); // file -> { key, card }
export function all() {
  return held('cards', () => {
    if (!fs.existsSync(paths.board)) return [];
    const names = fs.readdirSync(paths.board).filter(f => f.endsWith('.md'));
    if (parsed.size > names.length * 2) parsed.clear();
    return names
      .map(f => {
        const file = path.join(paths.board, f);
        try {
          const st = fs.statSync(file), key = `${st.mtimeMs}:${st.size}`;
          let hit = parsed.get(file);
          if (!hit || hit.key !== key) parsed.set(file, hit = { key, card: parse(fs.readFileSync(file, 'utf8')) });
          return hit.card;
        } catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => (a.meta.priority ?? 3) - (b.meta.priority ?? 3) || String(a.meta.created).localeCompare(String(b.meta.created)));
  }).map(c => ({ meta: { ...c.meta }, body: c.body }));
}

// One dashboard page build asks for every card (and every task's run logs) dozens of times: a project's status,
// its budget, its spend, the overview's counts. With a thousand cards each ask was a thousand file checks, and
// the overview took five seconds. Inside hold(), each read is done once and reused until the build ends.
let scope = null;
export function hold(fn) {
  if (scope) return fn();
  scope = new Map();
  try { return fn(); } finally { scope = null; }
}
export function held(key, read) {
  if (!scope) return read();
  if (!scope.has(key)) scope.set(key, read());
  return scope.get(key);
}

// Short ids so they're easy to type on a phone: four characters, no look-alikes.
export function newId() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  for (;;) {
    const id = Array.from(crypto.randomBytes(4), b => alphabet[b % alphabet.length]).join('');
    if (/^\d+$/.test(id)) continue; // an all-digit id reads like a number everywhere else
    if (!fs.existsSync(cardPath(id))) return id;
  }
}
