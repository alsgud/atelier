// How well the system works, week by week: outcomes, loops, cost, speed, the owner's involvement, quality and the
// team. Read from what Atelier already keeps (task cards, run logs, events, asks, peer messages, lead spend), so it
// costs no tokens. `report({ project, weeks, now })` returns plain numbers for the dashboard's Effectiveness page.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './home.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as project from './project.mjs';
import * as usage from './usage.mjs';
import * as asks from './asks.mjs';
import * as messages from './messages.mjs';
import * as budget from './budget.mjs';

const DAY = 86_400_000, WEEK = 7 * DAY;

// Each metric: what group it sits in, its plain name, its unit, and which way is better.
export const METRICS = [
  ['outcomes', 'finished', 'Tasks finished', 'n', 'up'],
  ['outcomes', 'landRate', 'Landed', '%', 'up'],
  ['outcomes', 'firstPass', 'Landed with no review changes', '%', 'up'],
  ['outcomes', 'cancelled', 'Cancelled', 'n', 'down'],
  ['loops', 'roundsUsed', 'Rounds used of each task’s limit', '%', 'down'],
  ['loops', 'reviewRounds', 'Review rounds per landed task', 'x', 'down'],
  ['loops', 'stalled', 'Loops that stalled', 'n', 'down'],
  ['loops', 'extended', 'Tasks given more rounds or time', 'n', 'down'],
  ['cost', 'spend', 'Spent on tasks', '$', 'down'],
  ['cost', 'perLanded', 'Cost per landed task', '$', 'down'],
  ['cost', 'wasted', 'Spent on work that never landed', '$', 'down'],
  ['cost', 'leadShare', 'Lead’s share of all spend', '%', 'down'],
  ['speed', 'hoursToLand', 'Typical time from task to landed', 'h', 'down'],
  ['you', 'asks', 'Questions and approvals for you', 'n', 'down'],
  ['you', 'asksPerLanded', 'Asks per landed task', 'x', 'down'],
  ['you', 'answerMin', 'Typical wait for your answer', 'min', 'down'],
  ['you', 'withdrawn', 'Asks the lead withdrew itself', '%', 'down'],
  ['you', 'overrules', 'Times you overruled the team', 'n', 'down'],
  ['quality', 'findings', 'Drift the auditor confirmed', 'n', 'down'],
  ['quality', 'fixed', 'Findings fixed', 'n', 'up'],
  ['quality', 'testTouch', 'Existing tests changed (flagged)', 'n', 'down'],
  ['quality', 'pushFailed', 'Pushes that failed', 'n', 'down'],
  ['team', 'messages', 'Messages between teammates', 'n', 'up'],
  ['team', 'restarts', 'Lead restarts', 'n', 'down'],
].map(([group, key, label, unit, better]) => ({ group, key, label, unit, better }));

export const GROUPS = { outcomes: 'Outcomes', loops: 'Loops', cost: 'Cost', speed: 'Speed', you: 'Your involvement', quality: 'Quality', team: 'Team and leads' };

const median = xs => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = xs => { const s = xs.filter(Number.isFinite); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null; };
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
const r1 = x => (x == null ? null : Math.round(x * 10) / 10);
const r2 = x => (x == null ? null : Math.round(x * 100) / 100);
const ms = t => Date.parse(t) || 0;

// "claude-opus-5-5", "opus", "sonnet[1m]" → a family name the owner recognises.
export function family(model) {
  const m = String(model || '').toLowerCase();
  for (const [k, v] of [['fable', 'Fable'], ['mythos', 'Mythos'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']]) if (m.includes(k)) {
    const ver = m.match(/(\d+)[-.](\d+)/);
    return ver ? `${v} ${ver[1]}.${ver[2]}` : v;
  }
  return m ? 'Other' : 'Not recorded';
}

// One task as the report needs it: outcome, cost, model, rounds, timings.
export function taskFacts(meta, runs = usage.runs(meta.id)) {
  const done = meta.status === 'done', failed = meta.status === 'failed';
  const cost = Number(meta.cost_usd) || runs.reduce((n, r) => n + (r.cost || 0), 0);
  const model = meta.model || runs.find(r => r.model)?.model || '';
  return {
    id: meta.id, project: meta.project || '', role: meta.role || '', model: family(model),
    finished: done || failed, landed: done, cancelled: failed && /cancel/i.test(String(meta.reason || '')),
    at: ms(meta.updated), created: ms(meta.created), cost,
    reviewRounds: Number(meta.review_rounds) || 0, cancelWhy: meta.cancel_why || '', rounds: Number(meta.iteration) || 0,
    roundsUsed: Number(meta.iterations) ? Math.min(1, (Number(meta.iteration) || 0) / Number(meta.iterations)) : null,
  };
}

// From offset 0 is every archive and the current log: reading paths.events alone forgets all before a rotation.
const eventsSince = since => events.read({ afterOffset: 0 }).events.filter(e => ms(e.ts) >= since);

function leadSpend(alias) {
  const out = [];
  try {
    const u = JSON.parse(fs.readFileSync(path.join(project.dir(alias), 'lead-usage.json'), 'utf8'));
    for (const [day, d] of Object.entries(u.days || {})) {
      const cost = Object.values(d.sessions || {}).reduce((n, s) => n + (Number(s.cost) || 0), 0);
      out.push({ at: ms(`${day}T12:00:00Z`), cost });
    }
  } catch { /* no lead spend yet */ }
  return out;
}

function summarise(tasks) {
  const landed = tasks.filter(t => t.landed), fin = tasks.filter(t => t.finished);
  const spend = fin.reduce((n, t) => n + t.cost, 0);
  return {
    finished: fin.length,
    landed: landed.length,
    landRate: pct(landed.length, fin.length),
    firstPass: pct(landed.filter(t => t.reviewRounds <= 1).length, landed.length),
    cancelled: fin.filter(t => t.cancelled).length,
    roundsUsed: fin.length ? pct(mean(fin.map(t => t.roundsUsed)) * 100, 100) : null,
    reviewRounds: r1(mean(landed.map(t => t.reviewRounds))),
    spend: r2(spend),
    perLanded: landed.length ? r2(spend / landed.length) : null,
    wasted: r2(fin.filter(t => !t.landed).reduce((n, t) => n + t.cost, 0)),
    hoursToLand: r1(median(landed.map(t => (t.at - t.created) / 3_600_000))),
  };
}

let memo = { key: '', at: 0, value: null };

export function report({ project: only = '', weeks = 8, now = Date.now() } = {}) {
  const key = `${only}|${weeks}|${Math.floor(now / 60_000)}`;
  if (memo.key === key && now - memo.at < 60_000) return memo.value;
  const since = now - weeks * WEEK;
  const weekOf = t => Math.floor((now - t) / WEEK); // 0 = the last 7 days
  const slot = t => (t >= since && t <= now ? weeks - 1 - weekOf(t) : -1); // oldest first
  const aliases = (only ? [only] : project.list()).filter(a => project.exists(a));
  const inScope = new Set(aliases);

  // Tasks finished in the window. The lead's own request tasks are its bookkeeping (no runs, no cost), not team work.
  const all = cards.all().filter(c => inScope.has(c.meta.project) && c.meta.role !== 'lead' && ['done', 'failed'].includes(c.meta.status) && ms(c.meta.updated) >= since);
  const facts = all.map(c => taskFacts(c.meta));
  const taskWeek = Array.from({ length: weeks }, () => []);
  for (const t of facts) { const i = slot(t.at); if (i >= 0) taskWeek[i].push(t); }

  // Events, by week; a task's events belong to its project.
  const projOf = new Map(cards.all().map(c => [c.meta.id, c.meta.project]));
  const ev = Array.from({ length: weeks }, () => ({}));
  for (const e of eventsSince(since)) {
    const p = inScope.has(e.id) ? e.id : projOf.get(e.id);
    if (!inScope.has(p)) continue;
    const i = slot(ms(e.ts)); if (i < 0) continue;
    const k = e.type === 'lead' && /restart|started it again/i.test(e.msg || '') ? 'restart' : e.type;
    ev[i][k] = (ev[i][k] || 0) + 1;
  }

  // Asks, team messages and lead spend.
  const askWeek = Array.from({ length: weeks }, () => []), msgWeek = Array(weeks).fill(0), leadWeek = Array(weeks).fill(0);
  for (const a of aliases) {
    for (const x of asks.all(a)) { const i = slot(ms(x.at)); if (i >= 0 && x.from !== 'owner') askWeek[i].push(x); }
    for (const m of messages.all(a)) { const i = slot(ms(m.at)); if (i >= 0) msgWeek[i]++; }
    for (const d of leadSpend(a)) { const i = slot(d.at); if (i >= 0) leadWeek[i] += d.cost; }
  }

  // The lead's share is of all spend, as budget.total counts it (audit 2026-12-20, finding 11): finished tasks as
  // above, plus the runs of tasks not finished yet and the audits, which the share used to leave out.
  const otherWeek = Array(weeks).fill(0);
  const other = (at, cost) => { const i = slot(at); if (i >= 0) otherWeek[i] += cost; };
  for (const a of aliases) for (const r of [...budget.auditRuns(a), ...budget.nameRuns(a)]) other(r.ended, r.cost);
  for (const { meta } of cards.all()) {
    if (!inScope.has(meta.project) || ['done', 'failed'].includes(meta.status)) continue;
    for (const r of usage.runs(meta.id)) if (r.done) other(r.ended, r.cost);
    if (meta.status === 'running') other(now, usage.forTask(meta).liveCost || 0);
  }

  const series = Object.fromEntries(METRICS.map(m => [m.key, []]));
  const starts = [];
  for (let i = 0; i < weeks; i++) {
    starts.push(new Date(now - (weeks - i) * WEEK).toISOString());
    const s = summarise(taskWeek[i]), e = ev[i], A = askWeek[i];
    const answered = A.filter(x => x.answer?.at && x.status === 'answered');
    const lead = leadWeek[i], total = lead + (s.spend || 0) + otherWeek[i];
    Object.assign(s, {
      stalled: e.stalled || 0, extended: e.extended || 0,
      leadShare: total ? pct(lead, total) : null,
      asks: A.length, asksPerLanded: s.landed ? r1(A.length / s.landed) : null,
      answerMin: answered.length ? Math.round(median(answered.map(x => (ms(x.answer.at) - ms(x.at)) / 60_000))) : null,
      withdrawn: pct(A.filter(x => x.status === 'withdrawn').length, A.length),
      overrules: e.overrule || 0,
      findings: e['finding-confirmed'] || 0, fixed: e['finding-fixed'] || 0,
      testTouch: e['test-touch'] || 0, pushFailed: e['push-failed'] || 0,
      messages: msgWeek[i], restarts: e.restart || 0,
    });
    for (const m of METRICS) series[m.key].push(s[m.key] ?? null);
  }

  // The same outcome and cost figures split by model and by role, over the whole window.
  const split = by => Object.entries(facts.reduce((g, t) => ((g[t[by]] ||= []).push(t), g), {}))
    .map(([name, ts]) => ({ name: name || 'Not recorded', ...summarise(ts) }))
    .filter(x => x.finished).sort((a, b) => b.finished - a.finished);

  // What moved most: last week against the average of the three before it, for metrics with enough to go on.
  const moves = [];
  for (const m of METRICS) {
    const v = series[m.key], last = v[weeks - 1], prev = mean(v.slice(-4, -1).filter(x => x != null));
    // Nothing before to compare with (a new project, a quiet spell) says nothing about better or worse.
    if (last == null || !prev || (m.unit === 'n' && Math.max(last, prev) < 3)) continue;
    const change = (last - prev) / Math.abs(prev);
    if (Math.abs(change) < 0.2) continue;
    moves.push({ key: m.key, label: m.label, unit: m.unit, last, prev: r1(prev), change: Math.round(change * 100), good: (change > 0) === (m.better === 'up') });
  }
  moves.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  const value = {
    project: only, weeks, starts, generated: new Date(now).toISOString(),
    metrics: METRICS, groups: GROUPS, series,
    byModel: split('model'), byRole: split('role'),
    // Why work was cancelled (from 19 Dec the lead says why), and how much of it never ran a round.
    cancels: (() => { const c = facts.filter(t => t.cancelled), g = {}; for (const t of c) { const k = t.cancelWhy || 'not said'; (g[k] ||= { why: k, n: 0, cost: 0, unstarted: 0 }); g[k].n++; g[k].cost = r2(g[k].cost + t.cost); if (!t.rounds) g[k].unstarted++; } return Object.values(g).sort((a, b) => b.n - a.n); })(),
    saved: (() => { const h = history({ project: only }); return h.length ? { lines: h.length, since: h[0].date } : null; })(),
    better: moves.filter(m => m.good).slice(0, 4), worse: moves.filter(m => !m.good).slice(0, 4),
    projects: aliases,
  };
  memo = { key, at: now, value };
  return value;
}

// ---------- saved history ----------
// Old cards and logs get tidied away, so the figures are saved as they stand: one line per day for all projects and
// for each one, the trailing 7 days. The first save also backfills one line per past week from what is still on disk.
// The owner, 19 Dec: "we ofc need saved history and data analysis on our effectiveness to improve our workflow".
export const historyFile = () => path.join(HOME_DIR(), 'effectiveness-history.jsonl');
const HOME_DIR = () => path.dirname(paths.events);
const day = t => new Date(t).toISOString().slice(0, 10);

export function history({ project: only = '' } = {}) {
  let text = '';
  try { text = fs.readFileSync(historyFile(), 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(x => x && (x.project || '') === only).sort((a, b) => a.date.localeCompare(b.date));
}

function row(r, i, date, kind) {
  const values = Object.fromEntries(METRICS.map(m => [m.key, r.series[m.key][i]]));
  return { date, kind, project: r.project || '', values };
}

// Saves today's line (once a day). Returns how many lines it wrote.
export function save({ now = Date.now(), backfill = 26 } = {}) {
  const have = new Set(), f = historyFile();
  try { for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l) { const x = JSON.parse(l); have.add(`${x.kind}|${x.project}|${x.date}`); } } catch { /* first save */ }
  const lines = [];
  const first = !have.size;
  for (const only of ['', ...project.list().filter(a => project.exists(a))]) {
    if (!have.has(`day|${only}|${day(now)}`)) {
      const r = report({ project: only, weeks: 1, now });
      const x = row(r, 0, day(now), 'day');
      if (!only) { x.byModel = r.byModel; x.byRole = r.byRole; }
      lines.push(x);
    }
    if (first && backfill > 1) {
      const r = report({ project: only, weeks: backfill, now });
      for (let i = 0; i < backfill - 1; i++) if (r.series.finished[i] || r.series.spend[i] || r.series.asks[i]) lines.push(row(r, i, day(new Date(r.starts[i]).getTime() + WEEK), 'week'));
    }
  }
  if (lines.length) fs.appendFileSync(f, lines.map(x => JSON.stringify(x)).join('\n') + '\n');
  return lines.length;
}
