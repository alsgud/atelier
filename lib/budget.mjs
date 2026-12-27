// Spend limits, so the team can run unattended without the owner policing tokens by stopping tasks.
//   task limit: a task pauses when it reaches it, and the lead decides whether to extend it.
//   day limit:  once the project (every task plus the lead) has spent this today, nothing new starts;
//               only the owner raises it. Work resumes on its own the next day.
// Amounts are API-equivalent dollars, the same measure the dashboard shows.
import fs from 'node:fs';
import path from 'node:path';
import * as project from './project.mjs';
import * as cards from './card.mjs';
import * as usage from './usage.mjs';
import { writeJson } from './home.mjs';

const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const day = () => new Date(midnight()).toISOString().slice(0, 10);

// Asked once per task when a project's status is built, so inside cards.hold() the project file is read once: it was
// 1,176 reads (0.6 s) in Tuesday's first answer. The memo ends with the hold, so a new limit shows on the next read.
export function limits(alias) {
  return { ...cards.held(`limits:${alias}`, () => project.dials(project.tryLoad(alias)).budget) };
}

export function taskLimit(meta) {
  return Number(meta.budget) || limits(meta.project).task;
}

export function taskSpend(meta) {
  const u = usage.forTask(meta);
  return u.cost + (u.liveCost || 0);
}

// The lead runs as an interactive session, so its spend is recorded by its Stop hook from the session
// transcript (tokens × the rate this machine's runs are actually charged).
// The path only: project.dir() creates the folder, and reading a budget must never write (lib/inbox.mjs, Tuesday).
function leadFile(alias) { return path.join(project.PROJECTS, alias, 'lead-usage.json'); }

export function recordLead(alias, sessionId, transcript) {
  if (!transcript || !fs.existsSync(transcript)) return 0;
  const msgs = new Map();
  let model = '';
  for (const line of fs.readFileSync(transcript, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'assistant' || !e.message?.usage) continue;
    if (e.timestamp && Date.parse(e.timestamp) < midnight()) continue;
    msgs.set(e.message.id || msgs.size, e.message.usage);
    model = e.message.model || model;
  }
  const tokens = [...msgs.values()].reduce((n, u) => n + usage.tokensOf(u), 0);
  const rates = usage.modelRates();
  const rate = rates[model] || Math.max(0, ...Object.values(rates));
  const all = readLeadAll(alias);
  const today = all.days[day()] ||= { sessions: {} };
  today.sessions[sessionId] = { cost: Number((tokens * rate).toFixed(2)), tokens, model };
  project.dir(alias);
  writeJson(leadFile(alias), all); // whole: a half-written file would read as nothing spent, ever
  return today.sessions[sessionId].cost;
}

// { days: { 'YYYY-MM-DD': { sessions: { id: { cost, tokens, model } } } } }; older files held one day.
function readLeadAll(alias) {
  try {
    const d = JSON.parse(fs.readFileSync(leadFile(alias), 'utf8'));
    if (d.days) return d;
    if (d.day) return { days: { [d.day]: { sessions: d.sessions || {} } } };
  } catch { /* none yet */ }
  return { days: {} };
}
function readLead(alias) { return readLeadAll(alias).days[day()] || { sessions: {} }; }
const sumSessions = s => Object.values(s?.sessions || {}).reduce((n, x) => n + x.cost, 0);

// Audit runs: each checker and cross-check log ends with a result line carrying its cost. Logs run to megabytes,
// so each is read again only when it changes. One status call asks for them through total() and today(), several
// times over, so inside cards.hold() the folders are listed and checked once.
const auditCosts = new Map();
export const auditRuns = alias => cards.held(`audits:${alias}`, () => readAuditRuns(alias));
function readAuditRuns(alias) {
  const root = path.join(project.PROJECTS, alias, 'audits');
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const stamp of fs.readdirSync(root).filter(f => /^\d{4}-/.test(f))) {
    const dir = path.join(root, stamp);
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
      const file = path.join(dir, f);
      const st = fs.statSync(file), key = `${st.mtimeMs}:${st.size}`;
      let hit = auditCosts.get(file);
      if (!hit || hit.key !== key) {
        const text = fs.readFileSync(file, 'utf8');
        const i = text.lastIndexOf('"type":"result"');
        const m = i < 0 ? null : /"total_cost_usd":([\d.]+)/.exec(text.slice(text.lastIndexOf('\n', i)));
        auditCosts.set(file, hit = { key, cost: m ? Number(m[1]) : null });
      }
      if (hit.cost !== null) out.push({ cost: hit.cost, ended: st.mtimeMs });
    }
  }
  return out;
}

// The calls that name new things on the project's map (lib/project-map-names.mjs), one line each. They count as task
// work, so the split every screen shows still adds up to the total, and are also given by themselves as `names`.
// A missing or unreadable file counts as nothing: naming must never break the meter.
// Read once per status call, like auditRuns (cards.held): total() and today() both ask for it.
export const nameRuns = alias => cards.held(`names:${alias}`, () => readNameRuns(alias));
function readNameRuns(alias) {
  try { return JSON.parse(fs.readFileSync(path.join(project.PROJECTS, alias, 'map', 'name-usage.json'), 'utf8')).map(r => ({ cost: Number(r.cost) || 0, tokens: Number(r.tokens) || 0, ended: Number(r.at) || 0 })); } catch { return []; }
}

// The one meter: everything the project has spent, ever: every task run (builds and reviews), the lead, the auditor
// and the map's naming calls.
export function total(alias) {
  let tasks = 0;
  for (const c of cards.all().filter(c => c.meta.project === alias)) {
    for (const r of usage.runs(c.meta.id)) if (r.done) tasks += r.cost;
    if (c.meta.status === 'running') tasks += usage.forTask(c.meta).liveCost || 0;
  }
  const lead = Object.values(readLeadAll(alias).days).reduce((n, d) => n + sumSessions(d), 0);
  const audits = auditRuns(alias).reduce((n, r) => n + r.cost, 0);
  const names = nameRuns(alias).reduce((n, r) => n + r.cost, 0);
  tasks += names;
  const r2 = n => Number(n.toFixed(2));
  return { spent: r2(tasks + lead + audits), tasks: r2(tasks), lead: r2(lead), audits: r2(audits), names: r2(names) };
}

// Everything the project has spent today: task runs that ended today, live runs, the lead, and naming calls made today.
export function today(alias) {
  const since = midnight();
  let tasks = 0;
  for (const c of cards.all().filter(c => c.meta.project === alias)) {
    for (const r of usage.runs(c.meta.id)) if (r.ended >= since && r.done) tasks += r.cost;
    if (c.meta.status === 'running') tasks += usage.forTask(c.meta).liveCost || 0;
  }
  const lead = sumSessions(readLead(alias));
  const audits = auditRuns(alias).filter(r => r.ended >= since).reduce((n, r) => n + r.cost, 0);
  const names = nameRuns(alias).filter(r => r.ended >= since).reduce((n, r) => n + r.cost, 0);
  tasks += names;
  const limit = limits(alias).day;
  const spent = Number((tasks + lead + audits).toFixed(2));
  return { spent, tasks: Number(tasks.toFixed(2)), lead: Number(lead.toFixed(2)), audits: Number(audits.toFixed(2)), names: Number(names.toFixed(2)), limit, over: spent >= limit };
}
