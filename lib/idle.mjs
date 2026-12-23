// A team is never left sitting with nothing running and nothing in the owner's Inbox (owner, 15 Nov: "work is
// paused and I have no idea why at a glance"). Idle means: the lead is on but between turns, no task is running,
// queued or being brought in, nothing waits on the owner, and yet work is unfinished (paused tasks, unanswered
// requests, open checklist lines). After a while the lead is told why, with the list; if the team is still idle
// after that, the owner gets an Inbox item saying why, with a button to wake the lead.
// A wait the owner agreed to can be held until a date. Without that the lead was woken about every 13 minutes
// (owner answered "wait until 25 December", 23 Dec): its own turn answering a nudge made it busy, which cleared
// the idle clock, so the next idle stretch nudged again.
import fs from 'node:fs';
import path from 'node:path';
import * as project from './project.mjs';
import * as asks from './asks.mjs';
import * as checklist from './checklist.mjs';
import * as events from './events.mjs';
import * as leadNow from './lead-activity.mjs';
import { alive, writeJson } from './home.mjs';

export const NUDGE_MIN = 10, OWNER_MIN = 30;
// Not project.dir(): the Inbox reads this, and a read must not create the project's folder. Both writers
// below only run once the folder exists (lead.wanted or idle.json is already in it).
const file = alias => path.join(project.PROJECTS, alias, 'idle.json');
const read = alias => { try { return JSON.parse(fs.readFileSync(file(alias), 'utf8')); } catch { return null; } };

// A task the lead is bringing in right now: it lives in team.mjs, which the phone connector may load and this may not.
import { landing } from './team.mjs';
export { landing };

const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 90 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };

export const HOLD_DAYS = 7;
const holdFile = alias => path.join(project.PROJECTS, alias, 'idle-hold.json');
const unbuilt = round => round?.status === 'active' ? round.items.filter(i => ['open', 'sent-back'].includes(i.status)) : [];
// A line's state when held. judgedAt as well as status: built and sent back again reads "sent-back" both times.
const stamp = i => `${i.status} ${i.judgedAt || ''}`;
// Local time: "until the 25th" means the owner's 25th, and the hold is over the moment it starts.
const startOf = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };

// The hold in force, or null. A missing or damaged file, a past date or another round all mean no hold, so the
// alarm comes back by itself.
export function held(alias) {
  let h; try { h = JSON.parse(fs.readFileSync(holdFile(alias), 'utf8')); } catch { return null; }
  if (!h?.lines || typeof h.until !== 'string' || !(Date.now() < startOf(h.until))) return null;
  const round = checklist.current(alias);
  return round?.status === 'active' && round.n === h.round ? h : null;
}

// Every unbuilt line is one the hold saw, as it saw it.
const covers = (h, open) => !!h && open.every(i => h.lines[i.id] === stamp(i));

// Only on the owner's word: the ask has to be one they answered.
export function hold(alias, { until = '', ask = '' } = {}) {
  project.load(alias);
  const id = String(ask).toUpperCase();
  const a = asks.all(alias).find(x => x.id === id);
  const next = `Ask the owner first (atelier ask ${alias} question ...), then hold on their answer.`;
  if (!a) throw new Error(`there's no message ${id || '(none given)'} in ${alias}. Name the owner's answer with --ask A-n (atelier asks ${alias} --all lists them).`);
  if (!['question', 'approval'].includes(a.kind)) throw new Error(`${a.id} isn't a question or an approval (it's ${a.kind === 'note' ? 'a note' : `of kind "${a.kind}"`}). ${next}`);
  if (a.status === 'withdrawn') throw new Error(`${a.id} was withdrawn, so it can't hold anything. ${next}`);
  // Go by the answer, not the status: a later reply in the thread moves an answered ask to unread, then seen, and
  // keeps the answer. Reopening deletes it. "seen" alone is the owner closing the item without saying anything.
  if (!a.answer || a.answer.verdict === 'seen') throw new Error(`the owner hasn't answered ${a.id}. ${['open', 'unread'].includes(a.status) ? 'Wait for their answer in the Inbox, then hold.' : next}`);
  if (a.answer.verdict === 'decline') throw new Error(`the owner said no to ${a.id}, so it can't hold anything. ${next}`);
  const day = String(until);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(day) ? startOf(day) : null;
  // A date that doesn't exist rolls over (month 13 becomes January), so both parts have to survive.
  if (!start || start.getDate() !== Number(day.slice(8)) || start.getMonth() + 1 !== Number(day.slice(5, 7))) throw new Error('give the date the wait ends as --until YYYY-MM-DD.');
  const now = new Date();
  if (start <= now) throw new Error(`${day} has already started, so there's nothing to hold. Give a later date.`);
  if (start > new Date(now.getFullYear(), now.getMonth(), now.getDate() + HOLD_DAYS)) throw new Error(`${day} is more than ${HOLD_DAYS} days away. Hold up to ${HOLD_DAYS} days, and hold again then if the wait goes on.`);
  const round = checklist.current(alias);
  if (round?.status !== 'active') throw new Error(`no round is active, so there are no lines to hold. ${round ? `Round ${round.n} is ${round.status === 'proposed' ? 'waiting for the owner to approve it' : 'waiting for the owner to review it'}.` : `Propose the next one: atelier checklist ${alias} propose ...`}`);
  const h = { ask: a.id, until: day, round: round.n, lines: Object.fromEntries(unbuilt(round).map(i => [i.id, stamp(i)])), at: now.toISOString() };
  project.dir(alias);
  writeJson(holdFile(alias), h);
  return h;
}

export function release(alias) {
  project.load(alias);
  const had = fs.existsSync(holdFile(alias));
  fs.rmSync(holdFile(alias), { force: true });
  return had;
}

// What is held, in plain words.
export function describe(alias) {
  project.load(alias);
  const h = held(alias);
  if (!h) return `nothing is held for ${alias}: the idle alarm works as usual.`;
  const open = unbuilt(checklist.current(alias));
  const covered = open.filter(i => h.lines[i.id] === stamp(i)).map(i => i.id);
  const back = open.filter(i => !covered.includes(i.id)).map(i => i.id);
  return `held until the start of ${h.until} by the owner's answer on ${h.ask}: ${covered.join(', ') || 'no lines'} of round ${h.round}.${back.length ? ` Not covered, so the alarm counts the whole round again: ${back.join(', ')}.` : ''}`;
}

// Why the team is idle, in plain words, or null when it isn't.
export function reasons(alias) {
  const p = project.tryLoad(alias);
  if (!p || p.closed) return null;
  const dir = path.join(project.PROJECTS, alias);
  if (!fs.existsSync(path.join(dir, 'lead.wanted'))) return null;
  const pid = Number((() => { try { return fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim(); } catch { return 0; } })());
  if (!alive(pid)) return null; // a lead that's off is the supervisor's to restart
  const tasks = project.tasks(alias).map(c => c.meta);
  if (tasks.some(t => ['running', 'queued'].includes(t.status)) || landing(tasks)) return null;
  if (leadNow.forProject(alias)?.busy) return null;
  // Waiting on the owner is fine, as long as the owner can see it.
  const round = checklist.forOwner(alias);
  if (asks.forOwner(alias).length || round.proposed || round.review.length) return null;
  if (tasks.some(t => ['planned', 'needs-you'].includes(t.status))) return null;
  if (Object.values(p.gates || {}).some(g => g?.status === 'requested')) return null;

  const why = [];
  for (const t of tasks.filter(t => ['paused', 'stalled'].includes(t.status))) why.push({ id: t.id, text: `${t.title}: ${t.status === 'stalled' ? 'stalled' : 'paused'}, ${String(t.reason || 'no reason given').replace(/^for the lead: /, '').replace(/\. Extend with:.*$/, '')} (${ago(t.updated)} ago)` });
  for (const t of tasks.filter(t => t.status === 'requested')) why.push({ id: t.id, text: `${t.title.replace(/^Request: /, 'A request to the lead: ')} (unanswered for ${ago(t.created || t.updated)})` });
  const r = checklist.current(alias);
  const open = unbuilt(r);
  // A hold hides only this reason: paused tasks, unanswered requests and a missing checklist still show.
  if (open.length && !covers(held(alias), open)) why.push({ id: `round-${r.n}`, text: `${open.length} line${open.length > 1 ? 's' : ''} of round ${r.n} with nobody building ${open.length > 1 ? 'them' : 'it'} (${open.slice(0, 3).map(i => i.id).join(', ')}${open.length > 3 ? ', …' : ''})` });
  if (!r) why.push({ id: 'no-round', text: 'No checklist is open, so nothing can start until the lead proposes the next one' });
  return why.length ? why : null;
}

// Each scheduler pass: start, keep or clear the idle clock, and tell the lead once per idle stretch.
export function pass(changes = []) {
  for (const alias of project.list()) {
    let why = null;
    try { why = reasons(alias); } catch { continue; }
    const s = read(alias);
    if (!why) { if (s) fs.rmSync(file(alias), { force: true }); continue; }
    const now = new Date().toISOString();
    const state = s || { since: now };
    state.why = why;
    if (!state.nudged && Date.now() - Date.parse(state.since) >= NUDGE_MIN * 60_000) {
      state.nudged = now;
      events.emit(alias, 'needs-lead', `your team has had nothing running for ${ago(state.since)} and nothing is waiting on the owner. Act on these now, or tell the owner in the Inbox why the team waits (once they agree, record the wait: atelier idle hold ${alias} --until YYYY-MM-DD --ask A-n): ${why.map(w => w.text).join('; ')}`);
      changes.push(`${alias}: team idle; told the lead why`);
    }
    fs.writeFileSync(file(alias), JSON.stringify(state));
  }
  return changes;
}

// For the owner's Inbox: the team stayed idle after the lead was told.
export function forOwner(alias) {
  const s = read(alias);
  if (!s?.nudged || Date.now() - Date.parse(s.since) < OWNER_MIN * 60_000) return null;
  return { since: s.since, nudged: s.nudged, why: s.why || [] };
}

// The owner's button: wake the lead with their words. The supervisor restarts a lead that doesn't answer.
export function wake(alias) {
  const s = read(alias);
  events.emit(alias, 'needs-lead', `the owner sees your team idle and wants it moving: act on these now, or ask them in the Inbox what you need: ${(s?.why || []).map(w => w.text).join('; ') || 'nothing is running'}`);
  if (s) { s.since = new Date().toISOString(); s.nudged = s.since; fs.writeFileSync(file(alias), JSON.stringify(s)); }
  return 'woken';
}
