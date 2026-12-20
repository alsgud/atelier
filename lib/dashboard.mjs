// The owner's dashboard: a small local web server (no dependencies) for the desktop and phone browser.
// Every write goes through owner.asOwner, so only clicks here (or the owner's own terminal) can approve
// gates, criteria, plans and the charter. It also runs the scheduler every minute.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { HOME, PKG, paths, readJson, writeJson, runDir, agentRunFolder, resolveRepo, config } from './home.mjs';
import * as project from './project.mjs';
import * as decisions from './decisions.mjs';
import * as owner from './owner.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as limits from './limits.mjs';
import * as metrics from './metrics.mjs';
import * as messages from './messages.mjs';
import * as asks from './asks.mjs';
import * as checklist from './checklist.mjs';
import * as auditor from './auditor.mjs';
import * as usage from './usage.mjs';
import * as budget from './budget.mjs';
import * as screen from './screen.mjs';
import * as newproject from './newproject.mjs';
import * as claudeApp from './claudeapp.mjs';
import * as leadNow from './lead-activity.mjs';
import * as idle from './idle.mjs';
import * as stt from './stt.mjs';
import * as effectiveness from './effectiveness.mjs';
import * as inbox from './inbox.mjs';
import * as passkeys from './passkeys.mjs';
import * as sigs from './owner-signatures.mjs';
import { r2, reviewFor, gateNow, phaseRef, gitShow, evidenceFor, askView, roundView, openQuestion, questionParts, REVIEW } from './inbox.mjs';
export { leadActivity } from './lead-activity.mjs';
import { killTree, alive, spawnDetached, stopRunner, recordAnswer } from './runner.mjs';
import { agentSetup } from './bridge.mjs';

const STATIC = path.join(PKG, 'dashboard');
const TOKEN_FILE = path.join(HOME, 'dashboard-token');
const COOKIE = 'atelier_session';

export function token() {
  if (!fs.existsSync(TOKEN_FILE)) fs.writeFileSync(TOKEN_FILE, crypto.randomBytes(18).toString('base64url'));
  return fs.readFileSync(TOKEN_FILE, 'utf8').trim();
}

// serveStatus: what `tailscale serve status --json` would say, for tests only (the https address passkeys use).
export function serve({ port = 4747, lan = false, tailscale = true, serveStatus } = {}) {
  const secret = token();
  if (serveStatus !== undefined) httpsSeen = { at: Infinity, origin: tailscaleHttps(port, serveStatus) };
  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/login' && req.method === 'POST') return login(req, res, secret);
      // Passkeys before the sign-in check: signing in with Face ID is how a device without a session gets one.
      if (url.pathname.startsWith('/api/passkey/')) return await passkeyRoute(req, res, url);
      if (url.pathname.startsWith('/api/')) {
        const s = authed(req, res);
        if (!s) return json(res, 401, { error: 'not signed in' });
        if (req.method === 'POST' && req.headers['x-atelier'] !== '1') return json(res, 403, { error: 'missing header' });
        return await api(req, res, url, s);
      }
      // The owner is opening the dashboard after a while: start rebuilding now, before app.js asks.
      if (url.pathname === '/') {
        if (!authed(req, res)) return serveSignedOut(res);
        if (!watching()) { reads.askedAt = Date.now(); readAhead(); }
      }
      return serveStatic(res, url.pathname);
    } catch (err) {
      json(res, 500, { error: err.message });
    }
  };
  // Agent-written pages (design mockups) get their own origin on the next port, so their scripts can't
  // use the dashboard's session. Access is by the signed path alone.
  const viewHandler = (req, res) => {
    try { const p = new URL(req.url, 'http://x').pathname; if (p.startsWith('/evidence/')) serveEvidence(res, p); else if (p.startsWith('/ask/')) serveAsk(res, p); else if (p.startsWith('/round/')) serveRound(res, p); else serveView(res, p); } catch { res.writeHead(500); res.end(); }
  };
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  VIEW_PORT = port + 1;
  SERVE_PORT = port;
  const viewServer = http.createServer(viewHandler).listen(VIEW_PORT, host).on('error', () => { VIEW_PORT = null; });
  const server = http.createServer(handler).listen(port, host, () => {
    console.log(`Atelier dashboard: http://localhost:${port}`);
    if (lan) for (const ip of lanAddresses()) console.log(`  on your phone (same Wi-Fi): http://${ip}:${port}`);
    // Never the token itself (audit 2026-12-20, finding 1): this output lands in dashboard.log and agents' shells.
    console.log('  to sign in a new device: on a signed-in one, Settings > Add a device; or run `atelier open` in your own terminal');
  });
  // Closing the dashboard closes its view port too (a test's server, or a spare-port check, then exits cleanly).
  server.on('close', () => viewServer.close());
  // Away from home the phone comes in over Tailscale: listen on the PC's Tailscale address too (and on
  // nothing else), so only the owner's own devices can reach it. Tailscale may connect after the
  // dashboard starts, so keep checking.
  if (!lan && tailscale) {
    let bound = null;
    const bindTailscale = () => {
      const ip = tailscaleAddress();
      if (!ip || ip === bound) return;
      bound = ip;
      const forget = () => { if (bound === ip) bound = null; };
      if (VIEW_PORT) http.createServer(viewHandler).listen(VIEW_PORT, ip).on('error', forget);
      http.createServer(handler).listen(port, ip, () => console.log(`  on your phone (Tailscale, anywhere): http://${ip}:${port}`)).on('error', forget);
    };
    bindTailscale();
    setInterval(bindTailscale, 30_000).unref?.();
  }
  // The dashboard doubles as the scheduler, so work keeps moving even when no lead session is open.
  // The tick runs in its own process: in here it blocked every request for seconds each minute.
  // ATELIER_NO_TICK=1 opts a test dashboard on a spare port out, so it never starts agents.
  if (process.env.ATELIER_NO_TICK !== '1') setInterval(() => { try { spawnDetached(['tick']); } catch { /* next minute */ } }, 60_000).unref?.();
  // Keep the pages the owner is looking at fresh in the background, so a read never waits.
  readAhead();
  setInterval(readAhead, READ_FRESH_MS * 3).unref?.();
  warmTasks();
  // Keep agents' windows off the owner's screen (see lib/screen.mjs).
  setInterval(() => { try { screen.watch(); } catch { /* next round */ } }, 15_000).unref?.();
  return server;
}

async function api(req, res, url, session) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  // Signed-in devices, for Settings. Per request, never from the reads cache: "this device" differs per caller.
  if (parts[0] === 'sessions') {
    if (req.method === 'GET' && parts.length === 1) return json(res, 200, { sessions: sessions.list(session.cookie), ...passkeyFields(req) });
    if (req.method === 'POST' && parts[1] === 'end' && parts.length === 2) {
      let id = '';
      try { id = JSON.parse(await readBody(req) || '{}').id; } catch { /* checked below */ }
      if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return json(res, 400, { error: 'Say which device to sign out.' });
      const ended = sessions.end(id);
      sigs.endGrace(id);
      // Signing out this device: the browser forgets the cookie too, and shows sign in on its next read.
      if (id === session.id) res.setHeader('Set-Cookie', cookieHeader(req, '', 0));
      return json(res, 200, { ok: true, ended, current: id === session.id });
    }
    if (req.method === 'POST' && parts[1] === 'end-others' && parts.length === 2) {
      sigs.endAllGrace(session.id);
      return json(res, 200, { ok: true, ended: sessions.endOthers(session.cookie) });
    }
    return json(res, 404, { error: 'unknown' });
  }
  if (req.method === 'GET') {
    const wait = url.searchParams.has('wait');
    // The passkey fields depend on the address this device came in by, so they're added per request, not cached.
    if (parts[0] === 'overview') return jsonText(res, withFields(await cachedRead('overview', wait), { ...passkeyFields(req), graceUntil: sigs.graceIso(session), graceMinutes: sigs.graceMinutes() }));
    // An id that names nothing is a 404, not a failed build (a mistyped or old link).
    const known = parts[0] === 'task' ? /^[\w-]+$/.test(parts[1] || '') && fs.existsSync(cards.cardPath(parts[1])) : /^[\w.-]+$/.test(parts[1] || '') && project.exists(parts[1]);
    if (['project', 'task'].includes(parts[0]) && !known) return json(res, 404, { error: 'not found' });
    if (['activity', 'effectiveness'].includes(parts[0]) && parts[1] && !known) return json(res, 404, { error: 'not found' });
    // How well the system works, week by week (lib/effectiveness.mjs); a few seconds to build, on its own lane.
    if (parts[0] === 'effectiveness') return jsonText(res, await cachedRead(parts[1] ? `effect:${parts[1]}` : 'effect', wait));
    if (parts[0] === 'project') return jsonText(res, await cachedRead(`project:${parts[1]}`, wait));
    if (parts[0] === 'task') return jsonText(res, await cachedRead(`task:${parts[1]}`, wait));
    if (parts[0] === 'activity') return jsonText(res, await cachedRead(parts[1] ? `activity:${parts[1]}` : 'activity', wait));
    return json(res, 404, { error: 'unknown' });
  }
  // The mic buttons: 16 kHz mono int16 in, Parakeet's words out (lib/stt.mjs). ?warm loads the model.
  if (req.method === 'POST' && parts[0] === 'stt') {
    try {
      if (url.searchParams.has('warm')) return json(res, 200, await stt.warm());
      const pcm = await readRaw(req, 16000 * 2 * 60);
      return json(res, 200, await stt.transcribe(pcm, { final: url.searchParams.has('final') }));
    } catch (e) { return json(res, 503, { error: e.message }); }
  }
  if (req.method === 'POST' && parts[0] === 'action') {
    const body = JSON.parse(await readBody(req) || '{}');
    let result;
    // Everything the click logs says the owner did it (audit 2026-12-20, finding 8), and names the item when it has one.
    const key = typeof body.key === 'string' && /^[\w:.,-]+$/.test(body.key) ? body.key : undefined;
    const faceId = body.faceId;
    // The page asks for the grace window by name (useGrace: true), only when it sends a decision it has already held
    // for Undo. Today's page sends risky decisions unsigned first, as a probe it expects refused, and treats a 200 as
    // done at the tap with no Undo; so an unsigned action without this flag is still refused, window or not.
    const useGrace = body.useGrace === true;
    delete body.faceId; delete body.useGrace;
    let item, needsPasskey = false, verified = null;
    // Every reply says whether this device's Face ID grace window is open, so the page can skip asking.
    const reply = (code, b) => json(res, code, { ...b, graceUntil: sigs.graceIso(session) });
    try {
      // A risky decision needs the owner's Face ID over this exact item (lib/owner-signatures.mjs), checked and
      // recorded before anything is done. Without a passkey yet it rides on the session, and the reply says so.
      // A window length that can't be set is refused before the owner is asked to sign it.
      if (body.action === 'owner-grace' && !sigs.graceValid(Number(body.minutes))) {
        return reply(400, { error: `Face ID can last from 0 (ask every time) to ${sigs.GRACE_MAX} minutes, so nothing was changed. Pick a number in that range.`, code: 'bad-value' });
      }
      item = signedItem(body);
      if (item) {
        stillAsSeen(body);
        const rp = passkeyRp(req);
        // Inside this device's grace window no new Face ID is needed, but only for an item whose version the page
        // names (stillAsSeen has just checked it), so what goes through is still what the owner saw. Changing the
        // window itself always needs a fresh Face ID.
        const covered = sigs.enrolled() && useGrace && !faceId && item.action !== 'owner-grace' && (item.version === null || body.version !== undefined)
          ? sigs.cover({ item, rp, session }) : null;
        if (!sigs.enrolled()) needsPasskey = true;
        else if (covered) {
          // Repeats stillAsSeen for most actions, but ask-answer and criterion have no versionNow, so this is their check.
          if (item.version !== null && String(body.version) !== String(item.version)) {
            return reply(409, { error: 'This item changed after you looked at it, so nothing was done. Look at it again and confirm the new version.', code: 'changed', signWith: item });
          }
          try { sigs.append(covered.record); } catch { return reply(500, { error: 'Your approval could not be recorded, so nothing was done. Try again.' }); }
        } else {
          const v = sigs.verify({ item, assertion: faceId, rp, session });
          if (!v.ok) return reply(v.status, { ...v.body, signWith: item });
          // The signature proves which version the owner saw, so it stands in for a missing one. Without this, rules
          // that need the version (an ask that runs a command, a merge) refused after the record was written.
          if (body.version === undefined && item.version !== null) body.version = item.version;
          try { sigs.append(v.record); } catch { return reply(500, { error: 'Your Face ID could not be recorded, so nothing was done. Try again.' }); }
          verified = v.record;
        }
      }
      result = owner.asOwner(() => events.as('owner', () => act(body), { key }));
      // The window opens once the signed action is done, so a refused one (a bad value, a failed merge) opens none.
      if (verified) sigs.opened(verified);
    }
    catch (e) { if (e instanceof owner.Changed) return reply(e.status, { error: e.message, code: e.code }); throw e; }
    finally { reads.gen++; } // the next read shows what the action changed (or, refused, the item as it is now)
    if (needsPasskey) {
      return reply(200, { ok: true, result: result ?? null, needsPasskey: true,
        notice: 'Done with this device\'s sign-in only. Add Face ID in Settings > Devices, so decisions like this need your phone and no one else on your PC can make them.' });
    }
    return reply(200, { ok: true, result: result ?? null });
  }
  json(res, 404, { error: 'unknown' });
}

// ---------- reads ----------

// Building the overview or a project page reads hundreds of files synchronously: a second or more on real
// data. So they're built in a worker thread and the server answers from the last result: a read older than
// READ_FRESH_MS is rebuilt in the background, and one from before the owner's last action is waited for.
// One older than READ_STALE_MS (only after nobody watched for a while) is answered with stale: true, and the
// client asks again for the rebuild. A task page is built there too: its spend can need every run's model rates.
const READ_FRESH_MS = 5_000;
const READ_STALE_MS = 30_000;
// Two workers, each building one page at a time from its own queue: task pages have their own, so a first look at
// a task never waits behind an overview or project build, and a page someone is waiting for (urgent) goes ahead of
// the background rebuilds.
const reads = { next: 1, inflight: new Map(), cache: new Map(), askedAt: 0, gen: 0, lanes: { pages: lane(), tasks: lane(), reports: lane() } };
function lane() { return { worker: null, pending: new Map(), queue: [], busy: false }; }
const laneOf = key => reads.lanes[/^(task|warm):/.test(key) ? 'tasks' : /^effect/.test(key) ? 'reports' : 'pages'];

// A first look at a task mostly reads its run logs for spend (tens of MB for a long task). Once at start, the tasks
// worker reads every task's logs into its cache in the background, newest first, one task per message so a page
// someone waits for never queues behind more than one; after that only logs that changed are read again.
function warmTasks() {
  let ids = [];
  try {
    ids = fs.readdirSync(paths.runs, { withFileTypes: true }).filter(d => d.isDirectory())
      .map(d => ({ id: d.name, at: fs.statSync(path.join(paths.runs, d.name)).mtimeMs })).sort((a, b) => b.at - a.at).map(d => d.id);
  } catch { return; }
  for (const id of ids) build(`warm:${id}`).catch(() => {});
}

function readWorker(l) {
  if (l.worker) return l.worker;
  const w = new Worker(new URL(import.meta.url), { workerData: { reads: true } });
  w.on('message', ({ id, text, error }) => {
    const p = l.pending.get(id);
    l.pending.delete(id);
    l.busy = false;
    if (p) error ? p.reject(new Error(error)) : p.resolve(text);
    pump(l);
  });
  const fail = err => {
    if (l.worker !== w) return;
    l.worker = null;
    for (const p of l.pending.values()) p.reject(err);
    l.pending.clear();
    l.queue = [];
    l.busy = false;
  };
  w.on('error', fail);
  w.on('exit', code => fail(new Error(`reads stopped (${code})`)));
  w.unref();
  return (l.worker = w);
}

function pump(l) {
  if (l.busy || !l.queue.length) return;
  l.busy = true;
  readWorker(l).postMessage({ ...l.queue.shift(), viewPort: VIEW_PORT });
}

function build(key, urgent = false) {
  const gen = reads.gen, l = laneOf(key);
  const running = reads.inflight.get(key);
  if (running && running.gen === gen) {
    const i = urgent ? l.queue.findIndex(m => m.id === running.id) : -1;
    if (i > 0) l.queue.unshift(...l.queue.splice(i, 1));
    return running.promise;
  }
  const at = Date.now(), id = reads.next++;
  const promise = new Promise((resolve, reject) => {
    l.pending.set(id, { resolve, reject });
    l.queue[urgent ? 'unshift' : 'push']({ id, key, gen });
    pump(l);
  }).then(text => {
    const c = reads.cache.get(key);
    if (!c || c.at <= at) reads.cache.set(key, { at, gen, text });
    return text;
  }).finally(() => { if (reads.inflight.get(key)?.promise === promise) reads.inflight.delete(key); });
  reads.inflight.set(key, { gen, promise, id });
  return promise;
}

// wait: the client already shows an old build and asks for the rebuild, so wait for it (a few seconds at most).
async function cachedRead(key, wait) {
  const returning = !watching();
  reads.askedAt = Date.now();
  const c = reads.cache.get(key);
  if (!c || c.gen !== reads.gen) return build(key, true);
  if (returning) readAhead(); // back after a while: rebuild every page now, queued behind this one
  const age = Date.now() - c.at;
  if (age <= READ_FRESH_MS) return c.text;
  const rebuilt = build(key, wait);
  rebuilt.catch(() => {});
  if (age <= READ_STALE_MS) return c.text;
  if (wait) {
    const text = await Promise.race([rebuilt, new Promise(r => setTimeout(r, 4_000).unref?.())]).catch(() => null);
    if (text) return text;
  }
  // Old build: say so, and the client asks again for the rebuilt one.
  return c.text.startsWith('{') && c.text !== '{}' ? `{"stale":true,${c.text.slice(1)}` : c.text;
}

const watching = () => Date.now() - reads.askedAt < 120_000;

// While the owner has the dashboard open, keep the overview, every project page and Activity (all, and each
// project's tab) built, so switching to
// one never waits. Nothing is rebuilt when nobody has looked for a couple of minutes.
function readAhead() {
  const watch = watching();
  const aliases = project.list();
  for (const key of ['overview', ...aliases.map(a => `project:${a}`), 'activity', ...aliases.map(a => `activity:${a}`)]) {
    const c = reads.cache.get(key);
    if (!c || (watch && Date.now() - c.at > READ_FRESH_MS)) build(key).catch(() => {});
  }
}

if (!isMainThread && workerData?.reads) {
  let seenGen = 0;
  parentPort.on('message', ({ id, key, viewPort, gen }) => {
    VIEW_PORT = viewPort;
    // The owner acted since the last build: its status reads are from before the action, so read again.
    if (gen !== seenGen) { seenGen = gen; statusMemo.clear(); }
    try {
      const text = cards.hold(() => JSON.stringify(key === 'overview' ? overview() : key.startsWith('project:') ? projectDetail(key.slice(8)) : key.startsWith('task:') ? taskDetail(key.slice(5)) : key.startsWith('warm:') ? usage.runs(key.slice(5)).length : key === 'activity' || key.startsWith('activity:') ? activity(key.slice(9)) : key === 'effect' || key.startsWith('effect:') ? effectiveness.report({ project: key.slice(7) }) : null));
      parentPort.postMessage({ id, text });
    } catch (e) {
      parentPort.postMessage({ id, error: e.message });
    }
  });
}

// The overview and a project page built back to back share one status read.
const statusMemo = new Map();
function statusOf(alias) {
  const m = statusMemo.get(alias);
  if (m && Date.now() - m.at < 2_000) return m.value;
  const value = metrics.status(alias);
  statusMemo.set(alias, { at: Date.now(), value });
  return value;
}

function overview() {
  const aliases = project.list();
  const projects = aliases.map(a => { try { return statusOf(a); } catch (e) { return { alias: a, error: e.message }; } });
  const loose = cards.all().filter(c => !c.meta.project && !['done', 'failed'].includes(c.meta.status)).map(c => c.meta);
  const withTeam = projects.map(p => { if (p.error) return p; const lead = leadState(p.alias); return { ...p, lead, team: team(p, lead) }; });
  // The Inbox is lib/inbox.mjs's, the same queue the digest and Tuesday read, built from the statuses read here.
  const queue = inbox.queue({ statuses: projects });
  const lim = limits.snapshot();
  const decided = inbox.decidedToday();
  const recent = events.read({ sinceMin: 60 * 24 * 3 });
  return {
    projects: withTeam,
    summary: summarize(withTeam, queue, lim, decided),
    atelierToday: usage.today(),
    queue,
    decidedToday: decided,
    looseTasks: loose,
    limits: lim,
    pace: (() => { const pace = config().pace, until = limits.waitUntil() || null; return { ...pace, holdingUntil: until, holdingWhy: until ? holdingWhy(lim, pace) : [] }; })(),
    limitsText: limits.describe(),
    agentAccount: agentAccountState(),
    events: recent.slice(-80).reverse(),
    version: version(),
  };
}

// The one summary (SPEC R2): every count and money figure any screen shows, computed here once. Screens read
// these; they never add up or recount the lists themselves, so the same figure reads the same everywhere.
// The queue's own counts come from inbox.summary(), so the digest and Tuesday count exactly what this does.
function summarize(projects, queue, lim, decided) {
  const per = {};
  const counts = inbox.summary({ queue, decided });
  for (const p of projects) {
    const q = counts.projects[p.alias] || { waiting: 0, needsNow: 0, asksOpen: 0 };
    const t = p.budget?.today || {}, tot = p.budget?.total || {};
    // Outcomes are the owner-level criteria (the charter's words), team checks the rest; drafts and retired ones don't count.
    const live = (p.criteria || []).filter(c => decisions.isApproved(c));
    const owner = live.filter(c => decisions.levelOf(c) === 'owner'), checks = live.filter(c => decisions.levelOf(c) !== 'owner');
    const met = c => c.status === 'pass' || c.status === 'accepted';
    // A running task held for the plan window counts as paced, not running, so "working" never counts it (owner ruling).
    const paced = new Set((p.team?.agents || []).filter(x => x.state === 'paced').map(x => x.id));
    const tasks = {};
    for (const x of p.tasks || []) { const s = x.status === 'failed' && /cancelled/.test(x.reason || '') ? 'cancelled' : paced.has(x.id) ? 'paced' : x.status; tasks[s] = (tasks[s] || 0) + 1; }
    per[p.alias] = p.error ? { waiting: 0, needsNow: 0, working: 0, paced: 0, onDuty: 0, agentsNeed: 0, spentToday: 0, dayLimit: 0, atLimit: false, spentTotal: 0, lead: false } : {
      waiting: q.waiting, needsNow: q.needsNow,
      working: p.team.working, paced: p.team.paced, onDuty: p.team.duty, agentsNeed: p.team.needs,
      spentToday: r2(t.spent), dayLimit: p.budget?.day || 0, atLimit: !!t.over, spentTotal: r2(tot.spent),
      split: { tasks: r2(tot.tasks), lead: r2(tot.lead), audits: r2(tot.audits) },
      outcomes: { met: owner.filter(met).length, of: owner.length }, checks: { passing: checks.filter(met).length, of: checks.length },
      tasks, tasksOpen: (p.tasks || []).filter(x => !['done', 'failed'].includes(x.status)).length,
      findingsOpen: (p.findings || []).filter(f => f.status === 'open').length,
      asksOpen: q.asksOpen,
      lead: !!p.lead?.running,
    };
  }
  const all = Object.values(per);
  const add = k => all.reduce((n, x) => n + x[k], 0);
  const w = k => lim?.[k] ? { used: Math.round(lim[k].used_percentage), resetsAt: lim[k].resets_at, ...(lim[k].measured && { measured: true, spent: lim[k].spent, window: lim[k].window }) } : null;
  return {
    waiting: counts.waiting, needsNow: counts.needsNow,
    working: add('working'), paced: add('paced'), onDuty: add('onDuty'), agentsNeed: add('agentsNeed'),
    spentToday: r2(add('spentToday')), atLimit: Object.keys(per).filter(a => per[a].atLimit),
    decidedToday: counts.decidedToday,
    plan: { fiveHour: w('five_hour'), sevenDay: w('seven_day'), savedAt: lim?.saved_at || null },
    projects: per,
  };
}

// Why the plan pacing holds new work (Settings › Claude plan words it): a window past its line, or the week ahead of an
// even pace. The same tests as limits.waitUntil(), without the times.
function holdingWhy(s, pace) {
  const now = Date.now() / 1000, why = [];
  if (pace.enabled === false) return why;
  if (pace.fiveHour > 0 && s?.five_hour?.resets_at > now && s.five_hour.used_percentage >= pace.fiveHour) why.push('fiveHour');
  if (s?.seven_day?.resets_at > now && s.seven_day.used_percentage >= pace.sevenDay) why.push('sevenDay');
  else if (pace.spread && s?.seven_day?.resets_at > now) why.push('spread');
  return why;
}

// The agents' own Windows account and its Claude sign-in, for Settings (agent-account design, step 9). One state:
//   none        the account isn't set up on this PC (no saved password from `atelier setup agent-account`)
//   ready       set up, but agents still run as the owner (config.agentAccount unset)
//   signed-out  agents run as the account, and it has never signed in to Claude
//   expired     a run found it signed out after the account's last sign-in (inbox.agentSigninExpired)
//   signed-in   agents run as the account, signed in
// The sign-in file in the account's CLAUDE_CONFIG_DIR is only stat'ed, never opened: it holds the plan's token.
// `running` is how many tasks are mid-run, because a switch-over waits for them to finish; `switching` is when the
// owner asked for one that is still waiting (absent otherwise).
export function agentAccountState() {
  const cfg = config(), setup = agentSetup(cfg);
  const running = cards.all().filter(c => c.meta.status === 'running').length;
  const was = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  // canSwitch: this server can do the switch-over (owner.setAgentAccount, request hnnw), so Settings offers the button.
  const canSwitch = typeof owner.setAgentAccount === 'function';
  const switching = inbox.agentSwitching(cfg);
  if (!cfg.agentAccount) return { state: was(setup.credFile) ? 'ready' : 'none', running, canSwitch, ...(switching && { switching }) };
  const signedAt = was(path.join(setup.root, 'home', 'claude', '.credentials.json'));
  const expired = inbox.agentSigninExpired(cfg);
  const state = expired ? 'expired' : signedAt ? 'signed-in' : 'signed-out';
  // The sign-in button's run (owner.signInAgents): under way, or what it said in the last hour. A result from before
  // this expiry is about an earlier one.
  const run = owner.signInRun();
  const recent = run?.finishedAt && Date.now() - Date.parse(run.finishedAt) < 3600_000 && !(expired && run.finishedAt < expired.since);
  const signin = run && !run.finishedAt ? { running: true } : recent ? { ok: run.ok, result: run.result } : null;
  return { state, account: String(cfg.agentAccount), running, canSwitch, ...(signedAt && { signedAt: new Date(signedAt).toISOString() }), ...(expired && { since: expired.since }), ...(signin && { signin }) };
}

// Changes whenever the dashboard's own files change, so open pages can reload themselves.
function version() {
  return Math.max(...fs.readdirSync(STATIC).map(f => fs.statSync(path.join(STATIC, f)).mtimeMs)).toString(36);
}

// The Activity screen: the last 3 days of events, each with its project, its task's title and whether it is a problem
// ('needs'), good news ('done') or neither (''). For one project, at least its last 100 events even when they go back
// further than 3 days (the old project tab showed 100); `since` says how far the list reaches.
// The colour comes from the event's kind, and only a check's or decision's own result field is read: never the free
// words of a ruling, a note or a request. Good: done, the owner's approvals, a check that passed. A task closed as
// done because it was cancelled, replaced or a duplicate isn't good news: its own reason (the event's or its card's) says so.
const NOT_DONE = /\b(?:cancelled|superseded|duplicate of|folded into)\b/i;
const closedNotDone = c => !!c && /^(?:done|failed)$/.test(c.status || '') && NOT_DONE.test(c.reason || '');
function eventTone(e, card) {
  const isRequest = !!card?.requested_by;
  const m = e.msg || '';
  switch (e.type) {
    case 'stalled': case 'demoted': case 'push-failed': case 'ownership': return 'needs';
    case 'failed': return /^cancelled by\b/.test(m) ? '' : 'needs';
    case 'suite': return /\bFAILS?\b/.test(m) ? 'needs' : /\bpass/.test(m) ? 'done' : '';
    case 'criteria': {
      if (/holdout FAIL/.test(m)) return 'needs';
      const x = m.match(/^(\d+)\/(\d+) criteria/);
      return x && x[1] === x[2] && (+x[2] > 0 || /holdout pass/.test(m)) ? 'done' : '';
    }
    case 'iteration': return /\bcheck pass\b/.test(m) ? 'done' : '';
    case 'reviewed': return /^round \d+: approve/.test(m) ? 'done' : '';
    case 'ask-answered': return /\bran: FAILED/.test(m) ? 'needs' : /"\s+APPROVED\b/.test(m) ? 'done' : '';
    case 'gate': case 'charter': return /\bapproved by owner\b/.test(m) ? 'done' : '';
    case 'approved': return /^request approved\b/.test(m) ? '' : 'done';
    case 'done': return isRequest || NOT_DONE.test(m) || closedNotDone(card) ? '' : 'done';
    case 'criterion-approve': case 'criterion-accept': case 'finding-fixed': return 'done';
    default: return '';
  }
}
function activity(alias) {
  const meta = new Map(cards.all().map(c => [c.meta.id, c.meta]));
  const aliases = new Set(project.list()); // project-level events use the alias as their id
  const projectOf = e => meta.get(e.id)?.project || (aliases.has(e.id) ? e.id : '');
  const cutoff = Date.now() - 3 * 24 * 3_600_000;
  let list = events.read().map(e => ({ ...e, project: projectOf(e) }));
  if (alias) { list = list.filter(e => e.project === alias); list = list.filter((e, i) => Date.parse(e.ts) >= cutoff || i >= list.length - 100); }
  else list = list.filter(e => Date.parse(e.ts) >= cutoff);
  const out = list.reverse().map(e => ({ ts: e.ts, id: e.id, type: e.type, msg: e.msg || '', project: e.project, task: meta.get(e.id)?.title || null,
    k: eventTone(e, meta.get(e.id)) }));
  return { project: alias || null, since: out.length ? Math.min(cutoff, Date.parse(out[out.length - 1].ts)) : cutoff, events: out };
}

function projectDetail(alias) {
  const s = statusOf(alias);
  const read = f => fs.existsSync(path.join(s.repo, 'atelier', f)) ? fs.readFileSync(path.join(s.repo, 'atelier', f), 'utf8') : '';
  const lead = leadState(alias);
  return {
    ...s,
    lead,
    team: team(s, lead),
    docs: { charter: read('CHARTER.md'), rulings: read('RULINGS.md'), plan: read('PLAN.md'), ledger: read('LEDGER.md'), brief: read('BRIEF.md'), spec: read('SPEC.md') },
    // The rulings as a list ("## R-n: text" then "_when · where_"), so the page numbers them without parsing markdown.
    rulings: read('RULINGS.md').split(/^## /m).slice(1).map(b => { const [h, ...rest] = b.split('\n'); const m = h.match(/^(R-\d+):\s*(.*)$/); const note = rest.find(l => /^_.*_\s*$/.test(l.trim())); return m && { n: m[1], text: m[2].trim(), note: note ? note.trim().replace(/^_|_$/g, '') : '' }; }).filter(Boolean),
    auditMode: project.tryLoad(alias)?.auditMode === 'auto' ? 'auto' : 'lead',
    reviews: Object.fromEntries(['design', 'contracts'].map(ph => [ph, reviewFor(alias, ph)])),
    messages: messages.all(alias).slice(-100).reverse(),
    checklist: (r => r ? roundView(alias, r) : null)(checklist.current(alias) || checklist.rounds(alias).filter(x => x.status === 'done').at(-1)),
    asks: asks.all(alias).slice(-60).reverse().map(a => askView(alias, a)),
    events: (meta => events.read({ project: alias }).slice(-100).reverse().map(e => ({ ...e, k: eventTone(e, meta.get(e.id)) })))(new Map(cards.all().map(c => [c.meta.id, c.meta]))),
  };
}

// ---------- reviewing a phase's work ----------
let VIEW_PORT = null;
let SERVE_PORT = 4747;
// A view-port signature is `<expiry>.<mac>` (audit finding 12: they used to be permanent per project, so a link
// copied once worked forever). The expiry is the end of the next 12-hour window, so a link lasts 12 to 24 hours,
// and the signature stays the same within a window: images don't reload on every Inbox refresh.
const SIG_WINDOW_MS = 12 * 3600_000;
const sigMac = (scope, exp) => crypto.createHmac('sha256', token()).update(`view:${scope}|${exp}`).digest('base64url').slice(0, 22);
export function viewSig(scope, now = Date.now()) {
  const exp = ((Math.floor(now / SIG_WINDOW_MS) + 2) * SIG_WINDOW_MS).toString(36);
  return `${exp}.${sigMac(scope, exp)}`;
}
export function viewSigOk(sig, scope, now = Date.now()) {
  const m = /^([0-9a-z]{1,12})\.([\w-]{22})$/.exec(String(sig || ''));
  if (!m || parseInt(m[1], 36) <= now) return false;
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(sigMac(scope, m[1])));
}
// Inbox items link to files on the view port, signed with the token: only this server signs, lib/inbox.mjs never reads it.
inbox.setViews({ port: () => VIEW_PORT, sign: scope => viewSig(scope) });
// Serves a phase's files for viewing on the separate view port. The signed path is what grants access, so
// relative links between mockups keep working.
function serveView(res, pathname) {
  const [, , sig, aliasEnc, phase, ...rest] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || '');
  const file = rest.map(decodeURIComponent).join('/');
  const ok = alias && project.list().includes(alias) && REVIEW[phase] && viewSigOk(sig, alias)
    && file && !file.split('/').some(s => s === '..' || s === '') && project.PHASE_DOCS[phase].some(g => file.startsWith(g.replace(/\*\*$/, '')) || file === g);
  if (!ok) { res.writeHead(404); return res.end('not found'); }
  const { repo, ref } = phaseRef(alias, phase);
  const body = gitShow(repo, ref, file);
  if (body === null) { res.writeHead(404); return res.end('not found'); }
  const type = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' }[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}

function serveEvidence(res, pathname) {
  const [, , sig, idEnc, fileEnc] = pathname.split('/');
  const id = decodeURIComponent(idEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = /^[\w-]+$/.test(id) && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `task:${id}`);
  const f = ok && path.join(agentRunFolder(id), 'evidence', file);
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.json': 'application/json' }[path.extname(f).toLowerCase()] || 'text/plain; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  fs.createReadStream(f).pipe(res);
}

// The command in an approval the owner just approved: run on this PC with no window, in the background so the
// dashboard stays responsive; the result goes to the lead (asks.ran) when it finishes, or after 15 minutes.
const RUN_SHELL = { powershell: c => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', c]], cmd: c => ['cmd.exe', ['/d', '/s', '/c', c]], bash: c => ['bash', ['-lc', c]] };
// Something to try (a local address in its links or its output) reaches the owner only once that page answers;
// a dead page goes back to the lead instead (review, 10 Nov: pages that didn't open were the commonest complaint).
// A command that serves the page in the foreground is left running for up to 3 hours once the page answers.
const LOCAL_URLS = /https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?[^\s'"<>)]*/gi;
async function answers(url) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: 'manual' }); return r.status < 500; } catch { return false; }
}
async function firstAnswering(urls, ms) {
  for (const end = Date.now() + ms; ;) {
    for (const u of urls) if (await answers(u)) return u;
    if (Date.now() > end) return null;
    await new Promise(r => setTimeout(r, 2000));
  }
}
function runApproved(alias, a) {
  let out = '', done = false, serving = false;
  const local = () => [...new Set([...(a.links || []).filter(l => /^https?:\/\//.test(l)), ...(out.match(LOCAL_URLS) || [])].filter(u => new RegExp(LOCAL_URLS.source, 'i').test(u)))];
  const report = r => { try { asks.ran(alias, a.id, { output: out, ...r }); } catch { /* the message was removed */ } reads.gen++; };
  const finish = async r => {
    if (done) return; done = true; clearTimeout(timer); clearInterval(poll);
    const urls = local();
    if (r.code === 0 && !r.error && urls.length && !(await firstAnswering(urls, 60_000))) r = { code: -1, error: `it finished, but the page to try (${urls[0]}) didn't answer within a minute, so the owner wasn't shown it` };
    report(r);
  };
  // Only the command the owner approved, word for word (asks.answer recorded its hash): anything else isn't run.
  if (!a.run.approved || owner.versions.run(a.run) !== a.run.approved) return report({ code: -1, error: 'the command changed after you approved it, so it wasn\'t run' });
  const [exe, argv] = RUN_SHELL[a.run.shell](a.run.command);
  let child;
  try { child = spawn(exe, argv, { cwd: a.run.cwd && fs.existsSync(a.run.cwd) ? a.run.cwd : os.homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return finish({ code: -1, error: `couldn't start ${exe}: ${e.message}` }); }
  const keep = d => { out = (out + d).slice(-20000); };
  child.stdout.on('data', keep); child.stderr.on('data', keep);
  child.on('error', e => finish({ code: -1, error: `couldn't start ${exe}: ${e.message}` }));
  child.on('close', code => { if (serving) return; finish({ code }); });
  // Still running and its page answers: it's a server. Tell the owner it's ready, and stop it after 3 hours.
  const poll = setInterval(async () => {
    if (done || serving) return;
    const urls = local();
    if (urls.length && await firstAnswering(urls, 0)) { serving = true; done = true; clearTimeout(timer); clearInterval(poll); report({ code: 0 }); setTimeout(() => killTree(child.pid), 3 * 3600_000).unref?.(); }
  }, 5000);
  const timer = setTimeout(() => { killTree(child.pid); finish({ code: -1, error: 'still running after 15 minutes with no page answering, so it was stopped' }); }, 15 * 60_000);
}

function serveAsk(res, pathname) {
  const [, , sig, aliasEnc, id, fileEnc] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = alias && project.list().includes(alias) && /^A-\d+$/.test(id || '') && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `ask:${alias}`);
  const f = ok && path.join(asks.filesDir(alias, id), file);
  sendAttachment(res, f);
}

function serveRound(res, pathname) {
  const [, , sig, aliasEnc, id, fileEnc] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = alias && project.list().includes(alias) && /^C-\d+$/.test(id || '') && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `round:${alias}`);
  sendAttachment(res, ok && path.join(checklist.filesDir(alias, id), file));
}

function sendAttachment(res, f) {
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.pdf': 'application/pdf' }[path.extname(f).toLowerCase()] || 'text/plain; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  fs.createReadStream(f).pipe(res);
}

function taskDetail(id) {
  const card = cards.load(id);
  // The agent's notes and the runner's last check can live in different folders (lib/home.mjs, agentRoot).
  const dir = runDir(id), work = agentRunFolder(id);
  const read = (f, d = work) => fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '';
  const ids = decisions.criteriaIds(card.meta.criteria);
  const criteria = card.meta.project ? decisions.loadCriteria(card.meta.project).criteria.filter(c => ids.includes(c.id)) : [];
  const timeline = events.read().filter(e => e.id === id);
  return { meta: card.meta, body: card.body, progress: read('PROGRESS.md'), decisions: read('DECISIONS.md'), questions: inbox.questionsText(id), answers: inbox.answers(id).map(a => ({ at: a.at, from: a.label, text: a.text, question: a.question || '' })), review: read('REVIEW.md'), lastCheck: read('last-check.txt', dir), criteria, timeline,
    evidence: evidenceFor(id),
    // The question it is waiting on, split like the Inbox's (title, context, suggested answers), so the task page asks it the same way.
    ask: card.meta.status === 'needs-you' ? (q => ({ title: q.title, ...questionParts(q.body || '') }))(openQuestion(id)) : null,
    live: usage.live(card.meta, timeline), spend: card.meta.project ? { spent: Number(taskSpent(card.meta).toFixed(2)), limit: budget.taskLimit(card.meta) } : null };
}
// Only a running task has a live run to estimate at the machine's model rates (a walk over every run, seconds cold);
// any other task's spend is its finished runs' cost.
const taskSpent = meta => meta.status === 'running' ? budget.taskSpend(meta) : usage.runs(meta.id).filter(r => r.done).reduce((n, r) => n + r.cost, 0);

// The one place that decides who's on the team right now and what each is doing. The sidebar badge,
// the Office, and the project page all read this, so they can't disagree.
const BUSY = new Set(['working', 'reviewing', 'auditing']);
function team(s, lead) {
  const a = s.alias;
  const out = [];
  const now = lead.running ? leadNow.forProject(a) : null;
  // Bringing finished work in (atelier land) runs the full tests for minutes after the lead's turn has ended.
  const landing = idle.landing(s.tasks);
  const leadBusy = lead.running && (!!landing || (now ? now.busy : leadActive(a)));
  out.push({ kind: 'lead', who: 'Lead', state: lead.running ? (leadBusy ? 'working' : 'duty') : 'away', href: landing ? `#/t/${landing.id}` : `#/p/${a}/overview`,
    what: lead.running ? (landing ? `Bringing in “${landing.title}”: full tests on the latest build, started ${new Date(landing.landing).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : leadBusy ? now?.doing || 'Planning and delegating' : 'Watching for your decisions') : 'Off',
    meta: lead.running ? `"${a} lead" in the Claude app` : 'start it from the project page' });
  const active = s.tasks.filter(t => ['running', 'needs-you', 'stalled'].includes(t.status));
  for (const t of active) {
    const reviewing = /in review/.test(t.reason || '');
    // A task the runner holds for the plan window stays running but is not working: no quiet flag, no ETA (owner ruling).
    const paced = t.status === 'running' && /^paced:/.test(t.reason || '');
    const state = t.status === 'needs-you' ? 'needs' : t.status === 'stalled' ? 'stuck' : paced ? 'paced' : reviewing ? 'reviewing' : 'working';
    const n = t.live?.current?.n || t.iteration || 0;
    out.push({ kind: reviewing ? 'reviewer' : 'task', id: t.id, role: t.role || 'builder', who: reviewing ? 'reviewer' : (t.role || 'builder'), state, href: `#/t/${t.id}`,
      what: t.title, reviewingFor: reviewing ? (t.role || 'builder') : null,
      iteration: t.iteration || 0, iterations: t.iterations, eta: paced ? null : t.eta, resumesAt: paced ? resumesAt(t.reason) : null, live: t.live, budget: t.budget, cost: (t.cost || 0) + (t.liveCost || 0), spend: Number(((t.cost || 0) + (t.liveCost || 0)).toFixed(2)), now: t.now,
      prog: n && t.iterations ? [n, Number(t.iterations), 'try'] : null, ...(t.status === 'running' ? nowDoing(t.id) : {}), ...(paced ? { quietMin: 0 } : {}),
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
  return { agents: out, working: out.filter(x => BUSY.has(x.state)).length, paced: out.filter(x => x.state === 'paced').length, needs: out.filter(x => x.state === 'needs').length, duty: out.filter(x => x.state === 'duty').length };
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
// What a running agent is doing, in its own plain words, and when it last did anything: the newest thing it said,
// or the description it gave its newest command (never the command itself). Reads only the tail of its log: the
// newest written of the builder's (iter-N) and the reviewer's (review-N), so a task in review shows the reviewer.
function nowDoing(id) {
  const dir = runDir(id);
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
function auditProgress(alias) {
  if (!auditor.auditRunning(alias)) return null;
  const lock = path.join(project.dir(alias), 'audit.lock');
  const startedMin = Math.max(0, Math.round((Date.now() - fs.statSync(lock).mtimeMs) / 60000));
  const dir = auditor.auditDir(alias);
  const latest = fs.readdirSync(dir).filter(f => /^\d{4}-/.test(f)).sort().pop();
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


function leadState(alias) {
  const pidFile = path.join(project.dir(alias), 'lead.pid');
  const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0;
  return { running: alive(pid), pid };
}

// ---------- writes (owner context) ----------

// The Inbox item a decision is about, as it is now: its version (owner.versions, as queueFor builds it), null when
// nothing waits there any more, undefined for actions that aren't about one item. Synchronous, like act().
function versionNow(b) {
  const V = owner.versions, a = b.project;
  const criterion = id => { try { return decisions.findCriterion(decisions.loadCriteria(a), String(id).trim()); } catch { return null; } };
  const card = id => { try { return cards.load(id); } catch { return null; } };
  switch (b.action) {
    case 'gate-approve': case 'gate-skip': return gateNow(a, b.phase)?.version ?? null;
    case 'charter-approve': { const f = path.join(resolveRepo(a), 'atelier', 'CHARTER.md'); return fs.existsSync(f) ? V.charter(fs.readFileSync(f, 'utf8')) : null; }
    case 'criterion': { const c = criterion(b.id); return c && ['draft', 'awaiting-owner'].includes(c.status) ? V.criterion(c) : null; }
    case 'criteria-approve-all': { const cs = String(b.ids).split(',').map(criterion); return cs.every(c => c?.status === 'draft') ? V.criteria(cs) : null; }
    case 'plan-approve': { const c = card(b.id); return c?.meta.status === 'planned' ? V.plan(c.meta, c.body) : null; }
    case 'answer': { const c = card(b.id); return c?.meta.status === 'needs-you' ? V.question(openQuestion(b.id)) : null; }
    case 'finding': { const f = auditor.loadFindings(a).find(x => x.id === b.id); return f?.status === 'open' ? V.finding(f) : null; }
    case 'screen': { const r = screen.load(a).requests.find(x => x.id === b.id); return r?.status === 'pending' ? V.screen(r) : null; }
    case 'screen-seen': { const n = screen.load(a).notices.find(x => x.id === b.id); return n && !n.seen ? V.notice(n) : null; }
    case 'dial': { const p = project.tryLoad(a); return p ? V.dial(b.dial, dialNow(p, b.dial)) : null; }
    case 'round-decide': { const r = checklist.forOwner(a).proposed; return r && String(r.n) === String(b.n) ? V.round(r) : null; }
    case 'line-judge': { const it = checklist.forOwner(a).review.find(x => x.item.id === b.id)?.item; return it ? V.line(it) : null; }
    case 'lead-wake': { const st = idle.forOwner(a); return st ? V.since('idle', st.since) : null; }
    case 'claude-app-fix': { const st = claudeApp.stuck(); return st ? V.since('claude-app', st.since) : null; }
    case 'gate-reopen': { const r = project.tryLoad(a)?.gates?.[b.phase]?.reopen; return r ? V.reopen(b.phase, r) : null; }
    case 'holdout': return owner.holdoutNow(a)?.version ?? null;
    case 'owner-grace': return String(sigs.graceMinutes());
    case 'agent-account': return String(!!config().agentAccount);
    case 'agent-signin': return inbox.agentSigninExpired()?.since ?? null;
    case 'run-change-seen': { const c = project.tryLoad(a) && project.runChanges(a).find(x => x.id === b.id); return c && !c.seen ? V.runChange(c) : null; }
    default: return undefined; // ask-answer checks its own (asks.answer); the rest aren't Inbox items
  }
}
// Sent from an Inbox item with the version the owner saw: refuse, changing nothing, if it isn't that any more.
function stillAsSeen(b) {
  if (b.version === undefined) return;
  const now = versionNow(b);
  if (now !== undefined && now !== b.version) throw new owner.Changed(now === null);
}

// The risky decisions (R-23 stage 3): { action, alias, key, version } of the item as the server sees it now, which is
// what the owner's Face ID must have signed; null for low-risk actions (plain answers, pace, dials), which ride on the
// session. Built from the action's own target fields, never from the page's `key`, so a signature can't be pointed at
// one item and used on another. The page gets these fields back as `signWith` when it sends a risky action unsigned.
function signedItem(b) {
  const a = typeof b.project === 'string' ? b.project : '';
  const it = (key, version, alias = a) => ({ action: b.action, alias, key, version: version ?? null });
  switch (b.action) {
    case 'gate-approve': case 'gate-skip': return it(`gate:${b.phase}`, versionNow(b));
    case 'gate-reopen': return b.verdict === 'keep' ? null : it(`gate:${b.phase}:reopen`, versionNow(b));
    case 'charter-approve': return it('charter', versionNow(b));
    // How long one Face ID covers this device: never covered by a window, so one can't be stretched from inside it.
    case 'owner-grace': return it(`config:ownerGraceMinutes:${b.minutes}`, versionNow(b), '');
    // Who the agents run as: off hands them the owner's own account again, so either way it is the owner's Face ID.
    case 'agent-account': return it(`config:agentAccount:${b.on === true || b.on === 'true'}`, versionNow(b), '');
    // Opens a window as the agent account on the owner's PC, from any signed-in device.
    case 'agent-signin': return it('config:agentSignin', versionNow(b), '');
    case 'criterion': {
      // Retiring an approved criterion is a change too, so sign whatever the criterion is now, not only drafts.
      let c = null;
      try { c = decisions.findCriterion(decisions.loadCriteria(a), String(b.id).trim()); } catch { /* gone */ }
      return it(`criterion:${b.id}:${b.verb}`, c ? owner.versions.criterion(c) : null);
    }
    case 'criteria-approve-all': return it(`criteria:${String(b.ids).split(',').map(s => s.trim()).join(',')}`, versionNow(b));
    case 'plan-approve': {
      let m = null;
      try { m = cards.load(b.id).meta; } catch { /* gone */ }
      return it(`plan:${b.id}`, versionNow(b), m?.project || a);
    }
    case 'ask-answer': {
      // An ask that runs a command on the PC, or approves plans along with it; a lead's reply in a thread does neither.
      let q = null;
      try { q = asks.all(a).find(x => x.id === b.id); } catch { /* gone */ }
      if (!q || q.reply || !(q.run || (b.verdict === 'approve' && q.plans?.length))) return null;
      return it(`ask:${b.id}:${b.verdict}`, owner.versions.ask(q));
    }
    default: return null;
  }
}

// A dial as the Inbox shows its current value (the budget item, a suggested looser dial).
function dialNow(p, dial) {
  const d = project.dials(p);
  return { budgetDay: d.budget.day, budgetTask: d.budget.task, trust: p.trust, reporting: d.reporting }[dial] ?? p[dial];
}

function act(b) {
  const need = (...keys) => { for (const k of keys) if (b[k] === undefined || b[k] === '') throw new Error(`missing ${k}`); };
  stillAsSeen(b);
  switch (b.action) {
    case 'gate-approve': {
      need('project', 'phase', 'quote');
      // A merge needs the commit the owner reviewed (the item's version), and merges exactly that commit.
      const g = gateNow(b.project, b.phase), merge = b.merge || g?.task;
      if (merge && !/^[0-9a-f]{40}$/.test(b.version || '')) throw new Error(`Approve the ${b.phase} from its item in the Inbox, so what merges is what you looked at.`);
      return owner.approveGate(b.project, b.phase, b.quote, { merge, sha: merge ? b.version : undefined });
    }
    case 'gate-skip': need('project', 'phase', 'quote'); return owner.approveGate(b.project, b.phase, b.quote, { skip: true });
    case 'gate-reopen': {
      need('project', 'phase', 'verdict');
      if (b.verdict === 'keep') return owner.keepGate(b.project, b.phase, b.note || '');
      need('quote');
      return owner.reopenGate(b.project, b.phase, b.quote);
    }
    case 'holdout': need('project', 'verdict'); return b.verdict === 'decline' ? owner.declineHoldout(b.project, b.note || '') : owner.approveHoldout(b.project, b.version);
    case 'run-change-seen': need('project', 'id'); return project.runChangeSeen(b.project, b.id);
    case 'charter-save': {
      need('project', 'text');
      const f = path.join(resolveRepo(b.project), 'atelier', 'CHARTER.md');
      fs.writeFileSync(f, b.text.replace(/\r\n/g, '\n'));
      events.emit(b.project, 'charter', 'edited by owner in the dashboard');
      return 'saved';
    }
    case 'charter-approve': need('project', 'quote'); return owner.approveCharter(b.project, b.quote);
    case 'criterion': need('project', 'id', 'verb'); return owner.criterion(b.project, b.id, b.verb, b.note || '');
    case 'criteria-approve-all': need('project', 'ids'); return String(b.ids).split(',').map(id => owner.criterion(b.project, id.trim(), 'approve')).length;
    case 'plan-approve': need('id'); owner.approveTask(b.id); spawnDetached(['tick']); return 'queued';
    case 'answer': {
      need('id', 'text');
      // The signed-in owner's answer, kept owner-side where no agent can forge one (agent-account design, step 3).
      const m = cards.load(b.id).meta;
      recordAnswer(b.id, { from: 'owner', text: b.text });
      if (m.status === 'needs-you') cards.update(b.id, { status: 'queued', reason: '', ...( /Used all|budget/.test(m.reason || '') ? { iterations: Number(m.iterations) + 5, hours: Number(m.hours) + 1 } : {}) });
      events.emit(b.id, 'answered', b.text.slice(0, 120));
      spawnDetached(['tick']);
      return 'answered';
    }
    case 'ask-answer': {
      need('project', 'id', 'verdict');
      const a = asks.answer(b.project, b.id, { verdict: b.verdict, text: b.text || '', version: b.version });
      if (a.run?.state === 'running') runApproved(b.project, a);
      // Approving an item that carries plans approves those plans: one decision, not one per task as well.
      if (b.verdict === 'approve' && a.plans?.length) {
        for (const id of a.plans) { try { if (cards.load(id).meta.status === 'planned') owner.approveTask(id); } catch { /* gone or already started */ } }
        spawnDetached(['tick']);
      }
      return a.run?.state === 'running' ? 'running' : a.status;
    }
    case 'round-decide': need('project', 'n', 'verdict'); return checklist.decide(b.project, b.n, b.verdict === 'approve', b.note || '').status;
    case 'line-judge': need('project', 'id', 'verdict'); return checklist.judge(b.project, b.id, b.verdict === 'accept', b.note || '').status;
    case 'pair-new': return newPairing();
    case 'owner-grace': need('minutes'); return sigs.setGraceMinutes(b.minutes);
    // The switch-over (agent-account design, step 9): owner.setAgentAccount holds new tasks until running ones
    // finish, then turns agentAccount on; off is at once. Settings only offers it once that exists (canSwitch).
    case 'agent-account': {
      need('on');
      if (typeof owner.setAgentAccount !== 'function') throw new Error('This version of Atelier can’t switch who agents run as yet, so nothing was changed.');
      return owner.setAgentAccount(b.on === true || b.on === 'true');
    }
    case 'agent-signin': return owner.signInAgents({ done: () => { reads.gen++; } });
    case 'lead-note': need('project', 'text'); return asks.note(b.project, b.text, { re: b.re || '' }).id;
    case 'finding': need('project', 'id', 'verdict'); return auditor.judge(b.project, b.id, b.verdict, b.note || '');
    case 'ruling': {
      need('project', 'text');
      const id = decisions.addRuling(resolveRepo(b.project), b.text, 'owner, in the dashboard');
      events.emit(b.project, 'ruling', `${id}: ${b.text}`);
      return id;
    }
    case 'screen': need('project', 'id'); return screen.decide(b.project, b.id, b.verdict === 'allow', b.minutes);
    case 'claude-app-fix': return claudeApp.fix();
    case 'lead-wake': need('project'); return idle.wake(b.project);
    case 'screen-seen': need('project', 'id'); return screen.dismissNotice(b.project, b.id);
    case 'pace': { const yes = v => v === undefined ? undefined : v === true || v === 'true'; return owner.setPace(b.fiveHour, b.sevenDay, yes(b.spread), yes(b.enabled)); }
    case 'dial': need('project', 'dial'); if (b.dial !== 'ownerGates') need('value'); return owner.setDial(b.project, b.dial, b.value ?? '');
    case 'project-create': {
      need('name');
      const r = newproject.create({ name: b.name, roster: b.roster, ship: b.ship, github: !!b.github, description: b.description || '' });
      if (b.startLead) startLead(r.alias);
      return r;
    }
    case 'audit': need('project'); spawnDetached(['audit', b.project, 'run']); return 'started';
    case 'lead-start': need('project'); return startLead(b.project);
    // Closing a project: its lead stops, nothing more is pushed, and it leaves the Inbox, sidebar and Office.
    case 'project-close': {
      need('project');
      const p = project.load(b.project);
      if (b.reopen) delete p.closed; else p.closed = new Date().toISOString();
      delete p.github;
      project.save(p);
      if (!b.reopen) {
        fs.writeFileSync(path.join(project.dir(b.project), 'lead.stop'), '1');
        fs.rmSync(path.join(project.dir(b.project), 'lead.wanted'), { force: true });
        const st = leadState(b.project);
        if (st.running) killTree(st.pid);
      }
      events.emit(b.project, 'project', b.reopen ? 'project reopened' : 'project closed by the owner: lead off, nothing pushed, off the Inbox');
      return b.reopen ? 'reopened' : 'closed';
    }
    case 'lead-restart': {
      need('project');
      const st = leadState(b.project);
      if (!st.running) return startLead(b.project);
      fs.writeFileSync(path.join(project.dir(b.project), 'lead.restart'), '1');
      killTree(st.pid);
      return 'restarting fresh';
    }
    case 'lead-stop': {
      need('project');
      fs.writeFileSync(path.join(project.dir(b.project), 'lead.stop'), '1');
      fs.rmSync(path.join(project.dir(b.project), 'lead.wanted'), { force: true });
      const st = leadState(b.project);
      if (st.running) killTree(st.pid);
      return 'stopped';
    }
    case 'task-stop': {
      need('id');
      const m = cards.load(b.id).meta;
      stopRunner(m);
      cards.update(b.id, { status: 'paused', reason: 'stopped by owner', pid: '' });
      events.emit(b.id, 'paused', 'stopped by owner');
      return 'stopped';
    }
    default: throw new Error(`unknown action ${b.action}`);
  }
}

function startLead(alias) {
  // Opens the lead in its own console window (atelier lead re-launches itself in one when it has no terminal).
  const child = spawn(process.execPath, [path.join(PKG, 'bin', 'atelier.mjs'), 'lead', alias], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return 'starting';
}

// ---------- plumbing ----------

// ---------- signed-in devices (audit 2026-12-20, findings 1 and 12) ----------
// The cookie used to be HMAC(token, 'session'): one value for every device, accepted forever, and computable by any
// process that could read the token file. Now signing in creates a random session per device. The cookie is
// `<id>.<secret>`; only the id and a SHA-256 of the secret are kept (sessions.json), so reading that file never
// yields a working cookie. A session ends after 30 days unused, or when the owner signs it out in Settings.
// Not covered: a process that can write sessions.json can add its own entry. That is finding 2 (agents can write
// owner state), fixed by running agents under their own Windows account (R-23 stage 2).
const SESSIONS_FILE = path.join(HOME, 'sessions.json');
const SESSION_IDLE_MS = 30 * 24 * 3600_000;
const SESSION_TOUCH_MS = 3600_000; // last use is written at most hourly, so every read isn't a disk write
const sha = s => crypto.createHash('sha256').update(s).digest('base64url');
const liveSession = (s, now) => !!s && typeof s.hash === 'string' && Number(s.seen) + SESSION_IDLE_MS > now;
const loadSessions = () => { const all = readJson(SESSIONS_FILE, {}); return all && typeof all === 'object' && !Array.isArray(all) ? all : {}; };
// Ended and expired sessions are dropped on every write, so the file never grows.
const saveSessions = (all, now) => writeJson(SESSIONS_FILE, Object.fromEntries(Object.entries(all).filter(([, s]) => liveSession(s, now))));

// A plain name for the device, from its User-Agent: "iPhone, home screen app", "Windows, Edge".
export function deviceLabel(ua = '') {
  const sys = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  // On iOS a home-screen app's User-Agent has no "Safari/" token: that is how it differs from Safari itself.
  const app = /iPhone|iPad/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua) ? 'home screen app'
    : /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [sys, app].filter(Boolean).join(', ') || 'A browser';
}

export const sessions = {
  // Signs a device in. The cookie value exists only in this return value and the browser, never on disk.
  create({ userAgent = '' } = {}, now = Date.now()) {
    const id = crypto.randomBytes(8).toString('hex'), secret = crypto.randomBytes(32).toString('base64url');
    const all = loadSessions();
    all[id] = { hash: sha(secret), label: deviceLabel(userAgent), created: now, seen: now };
    saveSessions(all, now);
    return { id, cookie: `${id}.${secret}` };
  },
  // The session a cookie belongs to, or null: unknown, ended, expired, or an old token-derived cookie.
  // `renewed` says its last use moved forward, so the caller re-sends the cookie with a fresh lifetime.
  check(cookie, now = Date.now()) {
    const m = /^([0-9a-f]{16})\.([\w-]{43})$/.exec(String(cookie || ''));
    if (!m) return null;
    const all = loadSessions(), s = all[m[1]];
    if (!liveSession(s, now)) return null;
    const a = Buffer.from(sha(m[2])), b = Buffer.from(s.hash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const renewed = now - s.seen > SESSION_TOUCH_MS;
    if (renewed) { s.seen = now; saveSessions(all, now); }
    return { id: m[1], cookie: m[0], label: s.label, created: s.created, renewed };
  },
  // Every signed-in device, this one first, then the most recently used. Never the hashes.
  list(cookie, now = Date.now()) {
    const me = sessions.check(cookie, now)?.id;
    return Object.entries(loadSessions()).filter(([, s]) => liveSession(s, now))
      .map(([id, s]) => ({ id, label: s.label, created: new Date(s.created).toISOString(), lastUsed: new Date(s.seen).toISOString(), expires: new Date(s.seen + SESSION_IDLE_MS).toISOString(), current: id === me }))
      .sort((x, y) => (y.current - x.current) || y.lastUsed.localeCompare(x.lastUsed));
  },
  // Signs one device out; true when it was signed in.
  end(id, now = Date.now()) {
    const all = loadSessions();
    if (!liveSession(all[id], now)) return false;
    delete all[id];
    saveSessions(all, now);
    return true;
  },
  // Signs out every device but this cookie's; how many were signed out.
  endOthers(cookie, now = Date.now()) {
    const me = sessions.check(cookie, now)?.id;
    if (!me) return 0;
    const all = loadSessions();
    const n = Object.keys(all).filter(id => id !== me && liveSession(all[id], now)).length;
    saveSessions({ [me]: all[me] }, now);
    return n;
  },
};

// Secure only when the browser reached us over https (through `tailscale serve`), or the cookie would never come back.
// `tailscale serve` proxies from 127.0.0.1 and says so in X-Forwarded-Proto; nobody else can reach us on loopback.
function cookieHeader(req, value, maxAge) {
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' || /\.ts\.net(:\d+)?$/i.test(String(req.headers['x-forwarded-host'] || req.headers.host || '')) ? '; Secure' : '';
  return `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

// The signed-in session for this request, or null. A session in use keeps its cookie alive (re-sent when renewed).
function authed(req, res) {
  const c = Object.fromEntries((req.headers.cookie || '').split(';').map(s => { const i = s.indexOf('='); return [s.slice(0, i).trim(), s.slice(i + 1).trim()]; }));
  const s = sessions.check(c[COOKIE]);
  if (s?.renewed && res && !res.headersSent) res.setHeader('Set-Cookie', cookieHeader(req, s.cookie, SESSION_IDLE_MS / 1000));
  return s;
}

// Adding a device: a short code the signed-in owner asks for, so nobody types the long token on a phone.
// It works once, for 10 minutes, and is cancelled after 5 wrong tries (anything on the owner's Tailscale can reach sign-in).
let pairing = null;
function newPairing() {
  pairing = { code: String(crypto.randomInt(100000, 1000000)), until: Date.now() + 10 * 60_000, wrong: 0 };
  return { code: pairing.code, until: pairing.until, phoneUrl: phoneAddress(SERVE_PORT) || '' };
}

// Where the phone opens the dashboard: the https address when `tailscale serve` proxies this port
// (atelier/scripts/tailscale-serve.ps1 sets that up; it is what lets iOS keep a Secure cookie and, later, use
// passkeys and Web Push, audit finding 7), else the plain Tailscale IP, else null.
export function phoneAddress(port) {
  const https = tailscaleHttps(port);
  if (https) return https;
  const ip = tailscaleAddress();
  return ip ? `http://${ip}:${port}` : null;
}
// The https address `tailscale serve` gives this port, read from its own status; null when it isn't set up.
export function tailscaleHttps(port, status) {
  if (status === undefined) {
    const r = spawnSync('tailscale', ['serve', 'status', '--json'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    if (r.status !== 0) return null;
    try { status = JSON.parse(r.stdout || '{}'); } catch { return null; }
  }
  for (const [hostPort, web] of Object.entries(status?.Web || {})) {
    const proxies = Object.values(web?.Handlers || {}).map(h => String(h?.Proxy || ''));
    if (!proxies.some(p => new RegExp(`^(https?://)?(127\\.0\\.0\\.1|localhost):${port}/?$`).test(p))) continue;
    const [host, p] = hostPort.split(/:(?=\d+$)/);
    return `https://${host}${p && p !== '443' ? `:${p}` : ''}`;
  }
  return null;
}
function usePairing(given) {
  if (!pairing || !given || Date.now() > pairing.until) return false;
  if (given.trim() === pairing.code) { pairing = null; return true; }
  if (/^\d{6}$/.test(given.trim()) && ++pairing.wrong >= 5) pairing = null;
  return false;
}

// Signing in with the key or a pairing code creates this device's own session.
async function login(req, res, secret) {
  const body = await readBody(req);
  const given = new URLSearchParams(body).get('token') || (() => { try { return JSON.parse(body).token; } catch { return ''; } })();
  const ok = (given && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) || usePairing(given);
  if (!ok) { res.writeHead(303, { Location: '/?login=failed' }); return res.end(); }
  res.writeHead(303, { 'Set-Cookie': signIn(req), Location: '/' });
  res.end();
}
// A new session for this device; returns its Set-Cookie value.
function signIn(req) {
  const s = sessions.create({ userAgent: String(req.headers['user-agent'] || '') });
  return cookieHeader(req, s.cookie, SESSION_IDLE_MS / 1000);
}

// ---------- passkeys (Face ID sign-in, lib/passkeys.mjs) ----------
// The passkey's site is the https address `tailscale serve` gives this port (the one the phone pairing shows), and a
// passkey is offered only to a request that came in by it. On plain http or 127.0.0.1 there is none: the browser
// would refuse anyway, and a passkey made for one address doesn't work at another.
// Read from tailscale at most once a minute, in the background after the first time, so no request waits on it again.
let httpsSeen = null;
function httpsOrigin() {
  if (!httpsSeen) httpsSeen = { at: Date.now(), origin: tailscaleHttps(SERVE_PORT) };
  else if (Date.now() - httpsSeen.at > 60_000) {
    const seen = httpsSeen;
    seen.at = Date.now();
    let out = '';
    const p = spawn('tailscale', ['serve', 'status', '--json'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    p.stdout.on('data', d => { out += d; });
    p.on('error', () => { seen.origin = null; });
    p.on('close', code => {
      let st = null;
      try { st = code === 0 ? JSON.parse(out || '{}') : null; } catch { /* not set up */ }
      seen.origin = st ? tailscaleHttps(SERVE_PORT, st) : null;
    });
  }
  return httpsSeen.origin;
}
// { rpId, origin } when this request reached us at the dashboard's https address, else null. Only `tailscale serve`
// (on loopback) says X-Forwarded-Proto: https, and the host it passes on is the one the browser used.
function passkeyRp(req) {
  const loop = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
  if (!req.socket.encrypted && !(loop && req.headers['x-forwarded-proto'] === 'https')) return null;
  const origin = httpsOrigin();
  if (!origin) return null;
  let host;
  try { host = new URL(`https://${String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()}`).host; } catch { return null; }
  const want = new URL(origin);
  return host === want.host ? { rpId: want.hostname, origin: want.origin } : null;
}
function passkeyFields(req) { return { passkeys: passkeys.list(), passkeyAvailable: !!passkeyRp(req) }; }
// Fields added to an object's JSON text without parsing it again (the overview is large).
function withFields(text, fields) {
  const extra = JSON.stringify(fields).slice(1, -1);
  return /^\s*\{\s*\}\s*$/.test(text) ? `{${extra}}` : text.replace(/^\s*\{/, `{${extra},`);
}
async function passkeyRoute(req, res, url) {
  if (req.method !== 'POST') return json(res, 404, { error: 'unknown' });
  if (req.headers['x-atelier'] !== '1') return json(res, 403, { error: 'missing header' });
  const step = url.pathname.slice('/api/passkey/'.length);
  if (!['options', 'register', 'signin', 'remove'].includes(step)) return json(res, 404, { error: 'unknown' });
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, 400, { error: 'The dashboard could not read that request. Reload the page and try again.' }); }
  const session = authed(req, res), rp = passkeyRp(req);
  let r;
  // kind 'action': a one-use challenge over one decision (lib/owner-signatures.mjs), for the owner's Face ID.
  if (step === 'options' && body?.kind === 'action') r = sigs.options({ item: body, rp, session });
  else if (step === 'options') r = passkeys.options({ kind: body?.kind, rp, session });
  else if (step === 'register') r = passkeys.register({ body, rp, session });
  else if (step === 'signin') {
    r = passkeys.signin({ body, rp });
    if (r.status === 200) res.setHeader('Set-Cookie', signIn(req));
  } else {
    if (!session) return json(res, 401, { error: 'not signed in' });
    r = passkeys.remove({ body });
    if (r.status === 200) sigs.endAllGrace(); // a passkey taken away ends every window it may have opened
  }
  return json(res, r.status, r.body);
}

function serveStatic(res, p) {
  const file = path.join(STATIC, p === '/' ? 'index.html' : path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(STATIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[path.extname(file)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

// The same page, marked so app.js shows sign in straight away instead of asking the API and getting a 401.
function serveSignedOut(res) {
  const html = fs.readFileSync(path.join(STATIC, 'index.html'), 'utf8').replace('<body>', '<body data-signed-out>');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(html);
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// A 200 whose body is already JSON text (built by the reads worker).
function jsonText(res, text) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

// A binary body of at most max bytes (a minute of 16 kHz speech for the mic).
function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { req.destroy(); reject(new Error('Too much audio at once.')); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(d));
    req.on('error', reject);
  });
}

// The PC's Tailscale IPv4 (in 100.64.0.0/10), or null when Tailscale isn't installed or connected.
export function tailscaleAddress() {
  const cgnat = a => { const [x, y] = a.split('.').map(Number); return x === 100 && y >= 64 && y < 128; };
  const v4 = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).map(i => ({ name, ...i })))
    .filter(i => i.family === 'IPv4' && !i.internal && cgnat(i.address));
  return (v4.find(i => /tailscale/i.test(i.name)) || v4[0])?.address || null;
}

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
}
