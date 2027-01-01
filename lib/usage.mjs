// Usage, spend and ETAs read straight from each task's run logs, so they're accurate for every task,
// including ones started before live tracking existed.
//   - A finished run (its log has a `result` line) reports exact tokens and API-equivalent cost.
//   - A run in progress, or one cut off before its `result`, is summed from its streamed messages, and its cost
//     estimated at the rate the same task (or, failing that, the same model across all tasks) has actually been
//     charged so far. A cut-off run used to count as 0 once the task stopped, so a task could pass its limit unseen.
import fs from 'node:fs';
import path from 'node:path';
import { paths, HOME } from './home.mjs';
import * as cards from './card.mjs';

export const tokensOf = u => (u?.input_tokens || 0) + (u?.output_tokens || 0) + (u?.cache_read_input_tokens || 0) + (u?.cache_creation_input_tokens || 0);
// file -> { key, value }. Kept on disk too: the lead's hooks, the statusline and every CLI call are short-lived
// processes, and re-reading thousands of run logs (gigabytes) in each made a lead take minutes to start.
const CACHE_FILE = path.join(HOME, 'run-usage.json');
let cache = null, dirty = false;
function loadCache() {
  if (cache) return cache;
  try { cache = new Map(Object.entries(JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')))); } catch { cache = new Map(); }
  process.once('exit', saveCache);
  return cache;
}
export function saveCache() {
  if (!dirty || !cache) return;
  dirty = false;
  // Forget logs that no longer exist, so the file doesn't grow forever.
  for (const f of cache.keys()) if (!fs.existsSync(f)) cache.delete(f);
  const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(cache))); fs.renameSync(tmp, CACHE_FILE); } catch { fs.rmSync(tmp, { force: true }); }
}

// The lines of a log that hold a usage or a result, without decoding the rest: most of a log is tool output, and
// turning all of it into strings took 8 minutes for the 20 GB on this PC (1 Jan), which a new cache shape repeats.
function* spendLines(buf) {
  const marks = ['"usage"', '"type":"result"'];
  const at = marks.map(m => buf.indexOf(m));
  while (at.some(i => i >= 0)) {
    const hit = Math.min(...at.filter(i => i >= 0));
    const start = buf.lastIndexOf(10, hit) + 1, nl = buf.indexOf(10, hit), end = nl < 0 ? buf.length : nl;
    yield buf.toString('utf8', start, end);
    at.forEach((i, k) => { if (i >= 0 && i < end) at[k] = buf.indexOf(marks[k], end); });
  }
}

// One log can hold several tries: a round that is started again (a dropped connection, a stopped or restarted
// runner) appends to the same iter-NN.jsonl or review-N.jsonl. Only the last `result` used to be read, so earlier
// tries counted as 0, and so did a try cut off before its result. Each try is its own Claude session:
//   - finished: its `result`. Background work can give one session several, where total_cost_usd is a running
//     total (take the highest) and usage covers one turn (add them up). Logs of 31 Dec: 7,596 sessions, none fell.
//   - cut off (no result, or messages after the last one): the tokens streamed, priced later at the estimate.
// Sessions are told apart by id, not by line order: a few logs have two running at once.
function readRun(file) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  // The leading number is the shape of `value`: raise it and every log is read again.
  const key = `2:${st.size}:${st.mtimeMs}`;
  const hit = loadCache().get(file);
  if (hit && hit.key === key) return hit.value;
  const sessions = new Map();
  let model = '', current = null, minutes = null, n = 0;
  const sum = usages => [...usages.values()].reduce((a, u) => a + tokensOf(u), 0);
  for (const line of spendLines(fs.readFileSync(file))) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    const message = e.type === 'assistant' && e.message?.usage;
    if (!message && e.type !== 'result') continue;
    let s = sessions.get(e.session_id || '');
    if (!s) sessions.set(e.session_id || '', s = { cost: 0, tokens: 0, finished: false, model: '', end: null, pending: new Map(), counted: new Set() });
    current = s;
    if (e.timestamp) s.end = Date.parse(e.timestamp) || s.end;
    if (message) {
      const id = e.message.id || `line ${n++}`;
      if (!s.counted.has(id)) s.pending.set(id, e.message.usage);
      model = s.model = e.message.model || s.model;
    } else {
      s.finished = true;
      s.cost = Math.max(s.cost, e.total_cost_usd || 0);
      s.tokens += e.usage ? tokensOf(e.usage) : sum(s.pending);
      for (const id of s.pending.keys()) s.counted.add(id);
      s.pending.clear();
      minutes = e.duration_ms ? e.duration_ms / 60000 : null;
    }
  }
  const tries = [...sessions.values()].map(s => ({ cost: s.cost, tokens: s.tokens, finished: s.finished, open: sum(s.pending), model: s.model || model, end: s.end, last: s === current }));
  const value = {
    cost: tries.reduce((a, t) => a + t.cost, 0),
    tokens: tries.reduce((a, t) => a + t.tokens + t.open, 0),
    model,
    started: st.birthtimeMs || st.ctimeMs,
    ended: st.mtimeMs,
    minutes: current?.finished && !current.pending.size ? minutes : null,
    tries,
  };
  cache.set(file, { key, value });
  dirty = true;
  return value;
}

// A task's run folder, listed once per cards.hold(): runs() and live() both want it. [] when there's none.
function listing(id) {
  return cards.held(`ls:${id}`, () => {
    try { return fs.readdirSync(path.join(paths.runs, id)).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  });
}

// Each of a task's logs as read, which doesn't depend on whether the task is running.
export function logs(id) {
  return cards.held(`runs:${id}`, () => {
    const dir = path.join(paths.runs, id);
    return listing(id).filter(f => /^(iter|review)-.*\.jsonl$/.test(f)).map(f => ({ file: f, ...readRun(path.join(dir, f)) })).filter(r => r.tries);
  });
}

// What a cut-off or running try is priced at: the rate the task's finished tries were charged, else the model's.
function estimateRate(list, model) {
  let cost = 0, tokens = 0;
  for (const f of list) for (const t of f.tries) if (t.finished) { cost += t.cost; tokens += t.tokens; }
  return (tokens ? cost / tokens : 0) || modelRates()[model] || 0;
}

const statusOf = id => cards.held(`status:${id}`, () => { try { return cards.load(id).meta.status; } catch { return ''; } });

// A task's spend, as entries { file, done, cost, tokens, ended, model, minutes, estimated }:
//   done: finished and cut-off tries, one entry per log and day they ran on, so today's spend holds only today's.
//   not done: the try being written now, if the task is running. Its tokens only; forTask() prices them.
// Only the last try of the newest log can be the one being written. `meta` saves reading the card.
export function runs(id, meta) {
  const list = logs(id);
  const newest = list.reduce((a, f) => (!a || f.ended >= a.ended ? f : a), null);
  const out = [];
  for (const f of list) {
    const entry = (done, ended) => ({ file: f.file, done, cost: 0, tokens: 0, model: f.model, started: f.started, ended, minutes: null, estimated: false });
    const days = new Map();
    let writing = null;
    for (const t of f.tries) {
      const ended = t.end || f.ended;
      // A folder with no card (status unknown) is left as running: nothing says the try was cut off.
      const inProgress = t.open > 0 && t.last && f === newest && ['running', ''].includes(meta?.status ?? statusOf(id));
      const cut = t.open > 0 && !inProgress;
      if (inProgress) writing = { ...entry(false, ended), model: t.model, tokens: t.open };
      if (!t.finished && !cut) continue;
      const day = new Date(ended).toDateString();
      let d = days.get(day);
      if (!d) days.set(day, d = entry(true, ended));
      d.ended = Math.max(d.ended, ended);
      d.cost += t.cost;
      d.tokens += t.tokens;
      if (cut) { d.cost += t.open * estimateRate(list, t.model); d.tokens += t.open; d.estimated = true; }
      if (t.last) d.minutes = f.minutes;
    }
    out.push(...days.values());
    if (writing) out.push(writing);
    if (!days.size && !writing) out.push(entry(false, f.ended)); // a log with nothing to count yet
  }
  return out;
}

// Per-model $/token actually charged across every finished run, for estimating runs in progress.
let rateCache = { at: 0, rates: {} };
export function modelRates() {
  if (Date.now() - rateCache.at < 60_000) return rateCache.rates;
  const sums = {};
  for (const c of cards.all()) for (const f of logs(c.meta.id)) for (const t of f.tries) {
    if (!t.finished || !t.tokens || !t.cost) continue;
    const m = t.model || 'unknown';
    sums[m] = sums[m] || { cost: 0, tokens: 0 };
    sums[m].cost += t.cost; sums[m].tokens += t.tokens;
  }
  rateCache = { at: Date.now(), rates: Object.fromEntries(Object.entries(sums).map(([m, s]) => [m, s.cost / s.tokens])) };
  return rateCache.rates;
}

export function forTask(meta) {
  const list = runs(meta.id, meta);
  const done = list.filter(r => r.done);
  const live = list.filter(r => !r.done && meta.status === 'running');
  const cost = done.reduce((n, r) => n + r.cost, 0);
  const tokens = done.reduce((n, r) => n + r.tokens, 0);
  const liveTokens = live.reduce((n, r) => n + r.tokens, 0);
  const rate = liveTokens ? estimateRate(logs(meta.id), live[0].model) : 0;
  const minutes = done.filter(r => r.file.startsWith('iter')).map(r => r.minutes).filter(Boolean);
  return {
    cost: Number(cost.toFixed(2)),
    tokens,
    liveTokens,
    liveCost: Number((liveTokens * rate).toFixed(2)),
    estimated: !!liveTokens || done.some(r => r.estimated),
    iterMinutes: minutes,
    model: (done[0] || live[0])?.model || '',
  };
}

// A task's one figure, for whatever adds tasks up (a round, the work outside it): its run logs, as its own page and
// limit read them. The card's running totals miss cut-off tries, so they only stand in where there are no logs.
export function figure(meta) {
  if (!runs(meta.id, meta).length) return { spent: Number(meta.cost_usd || 0), tokens: Number(meta.tokens_total || 0) + Number(meta.live_tokens || 0) };
  const u = forTask(meta);
  return { spent: u.cost + u.liveCost, tokens: u.tokens + u.liveTokens };
}

// How many iterations tasks in a role usually take to finish, from this machine's own history.
let histCache = { at: 0, byRole: {}, all: [] };
function history() {
  if (Date.now() - histCache.at < 120_000) return histCache;
  const byRole = {}, all = [];
  for (const c of cards.all()) {
    const m = c.meta;
    if (m.status !== 'done' && m.status !== 'review') continue;
    const n = Number(m.iteration || 0);
    if (!n) continue;
    (byRole[m.role || 'builder'] = byRole[m.role || 'builder'] || []).push(n);
    all.push(n);
  }
  histCache = { at: Date.now(), byRole, all };
  return histCache;
}
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// A rough range, honest about being rough: "likely 20–40 min". Null when there's nothing to go on.
export function eta(meta, u) {
  if (meta.status !== 'running' && meta.status !== 'queued') return null;
  const h = history();
  const budget = Number(meta.iterations || 10);
  // Without history for this role, assume it uses a good part of its budget (the lead sizes budgets).
  const roleMedian = median(h.byRole[meta.role || 'builder'] || []);
  const expected = Math.max(1, roleMedian || Math.max(median(h.all) || 1, Math.ceil(budget * 0.4)));
  const perIter = median(u.iterMinutes) || 10;
  const at = Number(meta.iteration || 0);
  const started = Date.parse(meta.iter_started || 0) || null;
  const inCurrent = meta.status === 'running' && started ? Math.max(0, perIter - (Date.now() - started) / 60000) : perIter;
  const lowIters = Math.max(0, Math.min(budget, expected) - at - 1);
  const highIters = Math.max(0, Math.min(budget, expected + 2) - at - 1);
  const low = Math.round(inCurrent + lowIters * perIter);
  const high = Math.round(inCurrent + highIters * perIter + perIter * 0.5);
  return { low: Math.max(1, low), high: Math.max(low + 2, high), perIter: Math.round(perIter), expected, basis: (h.byRole[meta.role || 'builder'] || []).length };
}

// Atelier's own share of usage since local midnight, to set beside the whole-plan meters.
export function today() {
  const since = new Date(); since.setHours(0, 0, 0, 0);
  let tokens = 0, cost = 0, liveTokens = 0;
  const seen = new Set(); // logs, not entries: one being written again has a finished part and a live one
  for (const c of cards.all()) for (const r of runs(c.meta.id, c.meta)) {
    if (r.ended < since.getTime()) continue;
    seen.add(`${c.meta.id}/${r.file}`);
    if (r.done) { tokens += r.tokens; cost += r.cost; } else if (c.meta.status === 'running') liveTokens += r.tokens;
  }
  return { tokens, cost: Number(cost.toFixed(2)), runs: seen.size, liveTokens };
}

// Live progress for a task: which iteration is underway, how long it has run, what the agent is doing
// (from the streamed log), and each finished iteration's outcome. Shows work happening between the
// iteration counter's ticks.
export function live(meta, events = []) {
  const history = events.filter(e => e.id === meta.id && e.type === 'iteration').map(e => {
    const m = /^#(\d+) (\S+) · check (\S+)/.exec(e.msg) || [];
    return { n: Number(m[1]), outcome: m[2] || '', check: m[3] || '' };
  }).filter(h => h.n);
  const out = { history, current: null };
  if (meta.status !== 'running') return out; // before looking: a status asks about every task, nearly all finished
  const last = listing(meta.id).filter(f => /^iter-\d+\.jsonl$/.test(f)).at(-1);
  if (!last) return out;
  const file = path.join(paths.runs, meta.id, last);
  const n = Number(last.match(/\d+/)[0]);
  if (history.some(h => h.n === n)) return out; // that one already finished; the next hasn't logged yet
  const actions = [];
  const files = new Set();
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    for (const b of e.message?.content || []) {
      if (b.type !== 'tool_use') continue;
      const i = b.input || {};
      const f = i.file_path || i.notebook_path || '';
      if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(b.name) && f) files.add(f.replace(/\\/g, '/').split('/').slice(-2).join('/'));
      actions.push(describe(b.name, i));
    }
  }
  const started = Date.parse(meta.iter_started || 0) || fs.statSync(file).birthtimeMs;
  out.current = { n, minutes: Math.max(0, Math.round((Date.now() - started) / 60000)), actions: actions.length, edited: files.size, recent: actions.slice(-5).reverse() };
  return out;
}

function describe(name, i) {
  const base = p => String(p || '').replace(/\\/g, '/').split('/').pop();
  switch (name) {
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return `Editing ${base(i.file_path || i.notebook_path)}`;
    case 'Write': return `Writing ${base(i.file_path)}`;
    case 'Read': return `Reading ${base(i.file_path)}`;
    case 'Grep': case 'Glob': return `Searching for ${String(i.pattern || '').slice(0, 40)}`;
    case 'Bash': case 'PowerShell': return `Running ${String(i.command || '').split('\n')[0].slice(0, 60)}`;
    case 'TodoWrite': return 'Planning its next steps';
    case 'WebSearch': case 'WebFetch': return 'Looking something up online';
    default: return name;
  }
}
