// The owner's dashboard: a small local web server (no dependencies) for the desktop and phone browser.
// Every write goes through owner.asOwner, so only clicks here (or the owner's own terminal) can approve
// gates, criteria, plans and the charter. It also runs the scheduler every minute.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import childProcess, { spawn, spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { HOME, PKG, paths, readJson, writeJson, writeText, plainId, agentRunFolder, resolveRepo, config, copiedHome, assertNotCopy, assertMayServe } from './home.mjs';
import * as project from './project.mjs';
import * as decisions from './decisions.mjs';
import * as owner from './owner.mjs';
import { switchWarnings } from './agent-needs.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as limits from './limits.mjs';
import * as metrics from './metrics.mjs';
import * as messages from './messages.mjs';
import * as asks from './asks.mjs';
import * as chat from './chat.mjs';
import * as view from './view.mjs';
import * as checklist from './checklist.mjs';
import * as auditor from './auditor.mjs';
import * as usage from './usage.mjs';
import * as budget from './budget.mjs';
import * as screen from './screen.mjs';
import * as newproject from './newproject.mjs';
import * as claudeApp from './claudeapp.mjs';
import * as idle from './idle.mjs';
// Who's working, shared with the phone connector (lib/mcp.mjs) so both count the same way.
import { team, leadState, NOT_DONE, closedNotDone } from './team.mjs';
import * as stt from './stt.mjs';
import * as effectiveness from './effectiveness.mjs';
import * as inbox from './inbox.mjs';
import * as passkeys from './passkeys.mjs';
import * as sigs from './owner-signatures.mjs';
import { recover } from './passkey-recover.mjs';
import { proofShown, budgetRaise } from './versions.mjs';
import { r2, reviewFor, gateNow, phaseRef, gitShow, evidenceFor, askView, roundView, openQuestion, questionParts, REVIEW } from './inbox.mjs';
export { leadActivity } from './lead-activity.mjs';
import { killTree, spawnDetached, stopRunner, recordAnswer, alive } from './runner.mjs';
import { leadIs, listProcesses } from './reap.mjs';
import { agentSetup } from './bridge.mjs';
import * as projectMap from './project-map.mjs';
import * as pictureNotes from './picture-notes.mjs';

const STATIC = path.join(PKG, 'dashboard');
const TOKEN_FILE = path.join(HOME, 'dashboard-token');
const COOKIE = 'atelier_session';

export function token() {
  if (!fs.existsSync(TOKEN_FILE)) writeText(TOKEN_FILE, crypto.randomBytes(18).toString('base64url'));
  return fs.readFileSync(TOKEN_FILE, 'utf8').trim();
}

// serveStatus: what `tailscale serve status --json` would say, for tests only (the https address passkeys use).
export function serve({ port = 4747, lan = false, tailscale = true, serveStatus } = {}) {
  assertMayServe();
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
        if (comeBack()) readAhead();
      }
      return serveStatic(res, url.pathname);
    } catch (err) {
      json(res, 500, { error: err.message });
    }
  };
  // Agent-written pages (design mockups) get their own origin on the next port, so their scripts can't
  // use the dashboard's session. Access is by the signed path alone.
  const viewHandler = (req, res) => {
    try { const { pathname: p, searchParams } = new URL(req.url, 'http://x'); if (p.startsWith('/evidence/')) serveEvidence(req, res, p); else if (p.startsWith('/ask/')) serveAsk(req, res, p); else if (p.startsWith('/chat/')) serveChat(req, res, p); else if (p.startsWith('/round/')) serveRound(req, res, p); else if (p.startsWith('/map/')) serveMapPicture(req, res, p, searchParams.get('seen')); else if (p.startsWith('/note/')) serveNotePicture(req, res, p); else serveView(res, p); } catch { res.writeHead(500); res.end(); }
  };
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  VIEW_PORT = port + 1;
  SERVE_PORT = port;
  // The failure arrives after readAhead() below has sent the first build off with this port in it: count it like an
  // owner action (reads.gen), so that build's links to another program's port are never served.
  const viewServer = http.createServer(viewHandler).listen(VIEW_PORT, host).on('error', () => { VIEW_PORT = null; reads.gen++; });
  const server = http.createServer(handler).listen(port, host, () => {
    console.log(`Atelier dashboard: http://localhost:${port}`);
    if (lan) for (const ip of lanAddresses()) console.log(`  on your phone (same Wi-Fi): http://${ip}:${port}`);
    // Never the token itself (audit 2026-12-20, finding 1): this output lands in dashboard.log and agents' shells.
    console.log('  to sign in a new device: on a signed-in one, Settings > Add a device; or run `atelier open` in your own terminal');
    // Only once the port is ours, so the dashboard this one replaces has ended.
    try { if (asks.interrupted(dashboardGone).length) reads.gen++; } catch { /* the next start looks again */ }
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
  setInterval(keepWarm, READ_STALE_MS).unref?.();
  warmTasks();
  seedMapNames();
  setInterval(() => { sweepMaps().catch(() => { /* next round */ }); }, MAP_LOOK_MS).unref?.();
  // Keep agents' windows off the owner's screen (see lib/screen.mjs).
  // Not from a copy of the owner's data: its running tasks are the real ones, with windows the owner may have allowed.
  setInterval(() => { if (!copiedHome()) screen.watch().catch(() => { /* next round */ }); }, 15_000).unref?.();
  return server;
}

// Lead messages not read yet, per project: how many, and the newest one's id, so the page can tell a new arrival from
// a count that only came back. Read per request (small files, cached), so a mark clears at once.
function unreadChats() {
  const chats = project.list().map(a => [a, chat.all(a).filter(m => m.from === 'lead' && !m.seenAt)]).filter(([, l]) => l.length);
  return { chatUnread: Object.fromEntries(chats.map(([a, l]) => [a, l.length])), chatNewest: Object.fromEntries(chats.map(([a, l]) => [a, l.at(-1).id])) };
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
    if (parts[0] === 'overview') return jsonText(res, withFields(await cachedRead('overview', wait), { ...passkeyFields(req), graceUntil: sigs.graceIso(session), graceMinutes: sigs.graceMinutes(),
      ...unreadChats() }));
    if (parts[0] === 'chat' && parts.length === 1) return chatRead(res, url);
    if (parts[0] === 'map' && parts.length === 2) return mapRead(res, parts[1], url.searchParams.get('v'));
    if (parts[0] === 'picture-notes' && parts.length === 2) return notesRead(res, parts[1], url.searchParams);
    // Settings' Agents' account section, with the warnings the overview leaves out. Not cached: a switch changes it.
    if (parts[0] === 'agent-account') return json(res, 200, agentAccountState());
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
  if (req.method === 'POST' && parts[0] === 'chat-file' && parts.length === 1) return chatFile(req, res, url);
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
      // Ids end up in file paths, so a bad one stops here (audit finding 15). A project's name may hold a dot.
      const bad = (v, ok) => v !== undefined && v !== '' && !(['string', 'number'].includes(typeof v) && ok(String(v)));
      if (bad(body.id, plainId) || bad(body.project, a => /^[\w.-]+$/.test(a) && !/^\.+$/.test(a))) {
        return reply(400, { error: 'That request named an item or project that can’t exist, so nothing was done. Reload the page and try again.', code: 'bad-id' });
      }
      // The fields signedItem and act() choose by must be plain text. As a list, a power dial's name missed the check for
      // Face ID, then turned back into the name as an object key, and the dial changed unsigned.
      if (['action', 'phase', 'verdict', 'verb', 'dial'].some(k => body[k] !== undefined && typeof body[k] !== 'string')) {
        return reply(400, { error: 'That request wasn’t written the way this page writes them, so nothing was done. Reload the page and try again.', code: 'bad-value' });
      }
      // Before anything is signed, recorded or done: a copy of the owner's data only changes itself.
      if (OUTSIDE.has(body.action)) assertNotCopy();
      if (body.action === 'ask-answer') {
        // asks.answer finds "a-1" as A-1, but signedItem looked for it exactly, found nothing risky, and the command ran
        // with no Face ID. One spelling from here on.
        body.id = String(body.id ?? '').toUpperCase();
        const q = body.verdict === 'approve' && asks.all(body.project).find(x => x.id === body.id);
        const elsewhere = q && q.run && !q.reply && asks.runElsewhere(q.run);
        if (elsewhere) throw new Error(elsewhere);
        // A note stops the command (C-68): twice on 25 Dec the owner approved a command with a note beginning "no ..."
        // and it ran. The page asks first; this holds for a page opened before it did. Before Face ID, which would
        // otherwise be asked for something that may not run. An item that changed or is decided is refused as ever.
        const starts = q && !q.reply && ['open', 'unread'].includes(q.status) && (q.run || q.plans?.length);
        if (starts && String(body.text ?? '').trim() && body.confirmed !== true && (body.version === undefined || body.version === owner.versions.ask(q, body.project))) {
          return reply(409, { error: 'You approved this with a note, so nothing has started. Choose Run it if you still want it, or Don’t run it to send your note to the lead. If you don’t see those two choices, reload the page.', code: 'note-first' });
        }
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
      // After the signature, which names the version when the page didn't.
      // A cancelled task takes no answer whatever the page saw (versionNow says so with undefined): let act refuse it,
      // which says why, instead of asking the owner to reload for a question that's gone.
      const moot = body.action === 'answer' && versionNow(body) === undefined;
      if (NEEDS_VERSION.has(body.action) && !moot && !(typeof body.version === 'string' && body.version)) {
        return reply(409, { error: 'This decision didn’t say which version of the item you were looking at, so nothing was done. Reload the page, look at it again, then decide.', code: 'no-version' });
      }
      result = owner.asOwner(() => events.as('owner', () => act(body), { key }));
      // The window opens once the signed action is done, so a refused one (a bad value, a failed merge) opens none.
      if (verified) sigs.opened(verified);
    }
    catch (e) { if (e instanceof owner.Changed) return reply(e.status, { error: e.message, code: e.code }); throw e; }
    finally { reads.gen++; } // the next read shows what the action changed (or, refused, the item as it is now)
    // A setting or charter just saved has a new version: the page needs it for Undo, or to approve what it saved.
    const saved = body.action === 'charter-save' ? charterVersion(body.project) : ['dial', 'owner-grace'].includes(body.action) ? versionNow(body) : undefined;
    const done = { ok: true, result: result ?? null, ...(saved && { version: saved }) };
    if (needsPasskey) {
      return reply(200, { ...done, needsPasskey: true,
        notice: 'Done with this device\'s sign-in only. Add Face ID in Settings > Devices, so decisions like this need your phone and no one else on your PC can make them.' });
    }
    return reply(200, done);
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
const reads = { next: 1, inflight: new Map(), cache: new Map(), askedAt: 0, backAt: 0, gen: 0, lanes: { pages: lane(), tasks: lane(), reports: lane() } };
function lane() { return { worker: null, pending: new Map(), queue: [], busy: false }; }
const laneOf = key => reads.lanes[/^(task|warm):/.test(key) ? 'tasks' : /^effect/.test(key) ? 'reports' : 'pages'];

// A first look at a task mostly reads its run logs for spend (tens of MB for a long task). Once at start, the tasks
// worker reads every task's logs into its cache in the background, newest first, one task per message so a page
// someone waits for never queues behind more than one; after that only logs that changed are read again.
// Listing and dating 2,900 run folders in one go held the first requests back for 0.4 s (jcqw), so in batches.
async function warmTasks() {
  let dirs = [];
  try { dirs = (await fs.promises.readdir(paths.runs, { withFileTypes: true })).filter(d => d.isDirectory()); } catch { return; }
  const dated = await screen.inBatches(dirs, async d => ({ id: d.name, at: (await fs.promises.stat(path.join(paths.runs, d.name)).catch(() => null))?.mtimeMs || 0 }));
  await screen.inBatches(dated.sort((a, b) => b.at - a.at), d => { build(`warm:${d.id}`).catch(() => {}); });
}

function readWorker(l) {
  if (l.worker) return l.worker;
  const w = new Worker(new URL(import.meta.url), { workerData: { reads: true, limits: PROGRAM_LIMITS } });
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

// A build still going after PROGRAM_LIMITS.build is named in the log, with how many wait behind it: old copies are all a
// page can be given meanwhile, and on 1 Jan nothing said which build it was. Nothing is cut short: a cold one has taken 10 s.
function pump(l) {
  if (l.busy || !l.queue.length) return;
  l.busy = true;
  const job = l.queue.shift();
  readWorker(l).postMessage({ ...job, viewPort: VIEW_PORT });
  setTimeout(() => {
    if (l.pending.has(job.id)) console.error(`${new Date().toISOString()} building ${job.key} has taken ${PROGRAM_LIMITS.build / 1000} s so far; ${l.queue.length} more wait behind it`);
  }, PROGRAM_LIMITS.build).unref?.();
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

// How a read is answered from its cached copy (F-31). age: ms since the copy was built, or null when there is none or
// it is from before the owner's last action. fromBreak: the copy was built before the owner came back after a quiet
// spell (reads.backAt). wait: the client was told its copy was stale and asks for the rebuild.
//   build   nothing usable: build now and answer with that
//   cached  answer with the copy
//   stale   answer with the copy at once, marked stale: the page paints it and asks again with wait
//   wait    answer with the rebuild when it lands (a few seconds at most), else the copy marked stale
// A copy from the break is answered stale even when it is young: the phone used to paint it as current and catch up
// only on its next 15 s refresh, so figures looked out of date after a break.
export function readPolicy({ age, fromBreak, wait }) {
  if (age === null) return { answer: 'build', rebuild: false };
  if (age <= READ_FRESH_MS) return { answer: 'cached', rebuild: false };
  if (wait) return { answer: 'wait', rebuild: true };
  return { answer: fromBreak || age > READ_STALE_MS ? 'stale' : 'cached', rebuild: true };
}

// The owner is back after nobody read a page for a while (the first read, or the page itself loading).
function comeBack() {
  if (watching()) return false;
  reads.askedAt = reads.backAt = Date.now();
  return true;
}

async function cachedRead(key, wait) {
  const returning = comeBack();
  reads.askedAt = Date.now();
  const c = reads.cache.get(key);
  const plan = readPolicy({ age: c && c.gen === reads.gen ? Date.now() - c.at : null, fromBreak: !!c && c.at < reads.backAt, wait });
  if (plan.answer === 'build') return build(key, true);
  if (returning) readAhead(); // back after a while: rebuild every page now, queued behind this one
  if (plan.answer === 'cached' && !plan.rebuild) return c.text;
  // Urgent when someone is waiting for it, or just came back: ahead of the other pages readAhead queued.
  const rebuilt = build(key, wait || returning);
  rebuilt.catch(() => {});
  if (plan.answer === 'cached') return c.text;
  if (plan.answer === 'wait') {
    const text = await Promise.race([rebuilt, new Promise(r => setTimeout(r, 4_000).unref?.())]).catch(() => null);
    if (text) return text;
  }
  // Old build: say so, and the client asks again for the rebuilt one.
  return c.text.startsWith('{') && c.text !== '{}' ? `{"stale":true,${c.text.slice(1)}` : c.text;
}

// While nobody watches, the overview is still rebuilt every READ_STALE_MS, so the phone's first read after a break
// finds a copy at most about half a minute old (painted at once) and the rebuild it asks for runs on warm file caches
// (F-31: a rebuild after a break took 3 to 5 s, cold). Only the overview: it is what every screen's figures come from,
// and one build every 30 s is a small cost; project pages are built when asked for.
function keepWarm() {
  if (!watching()) build('overview').catch(() => {});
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

// A build waits for the programs it runs (dozens of git calls), and had no limit. On Windows a program the dashboard, or
// a test, starts at the very moment a build starts its git can inherit that git's output; git then ends, but the build
// went on waiting until the other program closed. That was shown to happen; on 1 Jan, when every page got old copies for
// 85 s, the other program was most likely the test's own browser (2jxz). So each wait in a reads worker has an end:
//   first   past this, a program that has ended is believed: its answer is whole, only its output is held open by
//           another. One still running is merely slow, so it is run again (they only read) with
//   last    which a healthy one never needs. Past it the build fails, naming the program, and the next read tries again;
//           an empty answer instead would tell the owner that something is gone.
export const PROGRAM_LIMITS = { first: 5_000, last: 30_000, build: 20_000 };
export function runEnding(real, { limits: l = PROGRAM_LIMITS, say = m => console.error(m) } = {}) {
  return (command, args, options) => {
    if (!Array.isArray(args)) [args, options] = [[], args];
    if (options?.timeout) return real(command, args, options); // has its own
    const name = [command, ...args].join(' ').slice(0, 200);
    for (const timeout of [l.first, l.last]) {
      const r = real(command, args, { ...options, timeout });
      if (r.error?.code !== 'ETIMEDOUT') return r;
      if (r.status !== null) {
        say(`${new Date().toISOString()} ${name}: it ended, but another program held its output open; went on after ${timeout / 1000} s`);
        delete r.error;
        return r;
      }
      say(`${new Date().toISOString()} ${name}: still running after ${timeout / 1000} s`);
    }
    throw new Error(`${name} didn’t finish in ${l.last / 1000} s`);
  };
}

if (!isMainThread && workerData?.reads) {
  // For this thread only, and for every module it uses: the builds run git from lib/inbox.mjs and others.
  // unfinished: why this build can't be believed. Some callers turn an error into a project left out, and a page that
  // takes such an overview for a fresh one would say a waiting item is gone; so the whole build fails.
  let unfinished = null;
  const run = runEnding(childProcess.spawnSync, { limits: workerData.limits });
  childProcess.spawnSync = (...a) => { try { return run(...a); } catch (e) { unfinished = e; throw e; } };
  syncBuiltinESMExports();
  let seenGen = 0;
  parentPort.on('message', ({ id, key, viewPort, gen }) => {
    VIEW_PORT = viewPort;
    unfinished = null;
    // The owner acted since the last build: its status reads are from before the action, so read again.
    if (gen !== seenGen) { seenGen = gen; statusMemo.clear(); }
    try {
      const text = withSettledRuns(() => JSON.stringify(key === 'overview' ? overview() : key.startsWith('project:') ? projectDetail(key.slice(8)) : key.startsWith('task:') ? taskDetail(key.slice(5)) : key.startsWith('warm:') ? usage.logs(key.slice(5)).length : key === 'activity' || key.startsWith('activity:') ? activity(key.slice(9)) : key === 'mapsources' ? mapSources() : key === 'effect' || key.startsWith('effect:') ? effectiveness.report({ project: key.slice(7) }) : null));
      if (unfinished) throw unfinished;
      parentPort.postMessage({ id, text });
    } catch (e) {
      parentPort.postMessage({ id, error: e.message });
    }
  });
}

// A build in a reads worker, with the run lists of settled tasks remembered from the worker's last build (F-31). Every
// status, budget and spend figure asks usage.logs() for each task, which lists the task's run folder and checks every
// log in it: for 2,000 finished tasks that was half of a warm overview build, so the phone waited well over a second
// for fresh figures after a break. A task is settled when it is done or failed and its card hasn't been saved for
// SETTLED_MS: its folder has what it had (a cancel can land before the run's last log line, hence the wait), and any
// change to the card (reopened, resumed, landed) changes its key, so its folder is read again. The remembered lists
// are put into this build's cards.hold() scope under usage.logs()'s own key; should that key ever change, nothing is
// found there and the folders are simply read as before.
const settledRuns = new Map(); // task id -> { key, list }
const SETTLED_MS = 10 * 60_000;
export function withSettledRuns(fn) {
  return cards.hold(() => {
    const now = Date.now(), keys = new Map();
    for (const { meta: m } of cards.all()) {
      const at = Date.parse(m.updated || '');
      if (['done', 'failed'].includes(m.status) && at && now - at >= SETTLED_MS) keys.set(m.id, `${m.status}|${m.updated}|${m.iteration ?? ''}`);
    }
    for (const [id, key] of keys) { const s = settledRuns.get(id); if (s?.key === key) cards.held(`runs:${id}`, () => s.list); }
    const out = fn();
    for (const id of settledRuns.keys()) if (!keys.has(id)) settledRuns.delete(id);
    for (const [id, key] of keys) { const list = cards.held(`runs:${id}`, () => null); if (list) settledRuns.set(id, { key, list }); }
    return out;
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
  // leadModel and parallel are the project's own choices ('' and null for the default), for Settings; read fresh, not
  // from the status memo, so a dropdown never shows the old choice right after a save.
  const withTeam = projects.map(p => { if (p.error) return p; const lead = leadState(p.alias), own = project.tryLoad(p.alias); return { ...p, versions: dialVersions(p, own?.leadModel || ''), leadModel: own?.leadModel || '', parallel: Number(own?.parallel) || null, lead, team: team(p, lead) }; });
  // The Inbox is lib/inbox.mjs's, the same queue the digest and Tuesday read, built from the statuses read here.
  const queue = inbox.queue({ statuses: projects });
  const lim = limits.snapshot();
  const decided = inbox.decidedToday();
  const recent = events.read({ sinceMin: 60 * 24 * 3 });
  return {
    projects: withTeam.map(forOverview),
    summary: summarize(withTeam, queue, lim, decided),
    atelierToday: usage.today(),
    queue,
    decidedToday: decided,
    looseTasks: loose,
    limits: lim,
    // The shared numbers as the scheduler reads them (Settings › Agents at once).
    agentsAtOnce: (() => { const c = config(); return { pc: c.maxParallel, each: c.perProject || 2 }; })(),
    pace: (() => { const pace = config().pace, until = limits.waitUntil() || null; return { ...pace, holdingUntil: until, holdingWhy: until ? holdingWhy(lim, pace) : [] }; })(),
    limitsText: limits.describe(),
    agentAccount: agentAccountState({ warnings: false }),
    events: recent.slice(-80).reverse(),
    version: version(),
  };
}

// A project as the overview sends it: only what the screens read from the overview (F-31). Every task ever, with every
// criterion's whole history and every audit finding, made the phone's overview 2.2 MB. The project page's own read
// (projectDetail) still has all of it, and every count and sum is taken from the whole status in summarize() first.
//   - findings, gates, github and overrules: only the project page shows them, from its own read.
//   - a finished task (done or failed) keeps what the task list, the search and the task page's fallbacks read: id,
//     title, role, status, updated and cost. Its reason goes only when it marks the task cancelled (taskStatus in
//     app.js tests it); otherwise the task page reads the same reason from the task's own card. Tasks still open
//     are sent whole: there are few, and their live progress and estimate show on the Office and the task page.
//   - a criterion keeps its id, words, status and its newest history entry (when it was last met).
// Builds new objects: the status is memoised and shared with projectDetail, so nothing here may change it.
function forOverview(p) {
  if (p.error) return p;
  const { findings, gates, github, overrules, ...keep } = p;
  void findings; void gates; void github; void overrules;
  return {
    ...keep,
    tasks: (p.tasks || []).map(t => !['done', 'failed'].includes(t.status) ? t
      : { id: t.id, title: t.title, role: t.role, status: t.status, updated: t.updated, cost: t.cost, ...(NOT_DONE.test(t.reason || '') && { reason: t.reason }) }),
    criteria: (p.criteria || []).map(c => ({ id: c.id, statement: c.statement, status: c.status, history: (c.history || []).slice(-1) })),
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
    per[p.alias] = p.error ? { waiting: 0, needsNow: 0, working: 0, paced: 0, quiet: 0, onDuty: 0, agentsNeed: 0, spentToday: 0, dayLimit: 0, atLimit: false, spentTotal: 0, lead: false } : {
      waiting: q.waiting, needsNow: q.needsNow,
      working: p.team.working, paced: p.team.paced, quiet: p.team.quiet, onDuty: p.team.duty, agentsNeed: p.team.needs,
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
    working: add('working'), paced: add('paced'), quiet: add('quiet'), onDuty: add('onDuty'), agentsNeed: add('agentsNeed'),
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
// `running` is how many tasks are mid-run, because a switch-over waits for them to finish; `tasks` names the first
// three of them (title and project), only while agents still run as the owner, so Settings can say what a switch
// waits for; `switching` is when the owner asked for one that is still waiting (absent otherwise).
// `warnings` is what the owner would lose by switching (agent-needs switchWarnings), while ready and not switching.
// It looks through every project and the PC's Python, so the overview, read on every screen, leaves it out: only
// Settings' own read (GET /api/agent-account) asks.
export function agentAccountState({ warnings = true } = {}) {
  const cfg = config(), setup = agentSetup(cfg);
  const busy = cards.all().filter(c => c.meta.status === 'running');
  const running = busy.length;
  const was = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  // canSwitch: this server can do the switch-over (owner.setAgentAccount, request hnnw), so Settings offers the button.
  const canSwitch = typeof owner.setAgentAccount === 'function';
  const switching = inbox.agentSwitching(cfg);
  if (!cfg.agentAccount) {
    const state = was(setup.credFile) ? 'ready' : 'none';
    const lost = warnings && state === 'ready' && !switching ? switchWarnings() : [];
    const tasks = busy.slice(0, 3).map(c => ({ title: String(c.meta.title || 'Untitled task'), project: String(c.meta.project || '') }));
    return { state, running, canSwitch, ...(running && { tasks }), ...(switching && { switching }), ...(lost.length && { warnings: lost }) };
  }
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

// Changes whenever the dashboard's own files change, so open pages can reload themselves. The map's files are in a
// folder of their own, and saving a file inside a folder leaves the folder's own time alone: so look in there too.
export function version(root = STATIC) {
  return Math.max(...[root, path.join(root, 'map')].flatMap(dir => fs.readdirSync(dir).map(f => fs.statSync(path.join(dir, f)).mtimeMs))).toString(36);
}

// The Activity screen: the last 3 days of events, each with its project, its task's title and whether it is a problem
// ('needs'), good news ('done') or neither (''). For one project, at least its last 100 events even when they go back
// further than 3 days (the old project tab showed 100); `since` says how far the list reaches.
// The colour comes from the event's kind, and only a check's or decision's own result field is read: never the free
// words of a ruling, a note or a request. Good: done, the owner's approvals, a check that passed. A task closed as
// done because it was cancelled, replaced or a duplicate isn't good news: its own reason (the event's or its card's) says so.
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
    case 'ask-answered': return /\bran: FAILED/.test(m) ? 'needs' : /" APPROVED, but how its command went isn't known/.test(m) ? '' : /"\s+APPROVED\b/.test(m) ? 'done' : '';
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

// What the project page says about a task that the status leaves out: the checklist lines it is for (its card's list,
// as it is), and the subject it stands under on the map, as [id, name]. The small map beside Overview is `parts`, the
// map's subjects in its own order: none while the project has no map. Read from the stored map without asking for its
// pictures, so looking at Overview never counts as opening the map.
function withPlaces(alias, tasks) {
  let nodes = [];
  try { nodes = projectMap.readMap(alias).nodes; } catch { /* a map that can't be read is no map */ }
  const parts = nodes.filter(n => n.kind === 'part' && n.main).map(({ id, name }) => ({ id, name }));
  const named = new Map(parts.map(p => [p.id, p.name])), under = new Map(nodes.filter(n => n.kind === 'task').map(n => [n.id, n.sub]));
  const lines = new Map(cards.all().map(c => [c.meta.id, String(c.meta.for || '')]));
  return { map: { parts }, tasks: tasks.map(t => { const at = under.get(t.id); return { ...t, for: lines.get(t.id) || '', ...(named.has(at) && { place: [at, named.get(at)] }) }; }) };
}

// The whole of a project's page, as GET /api/project/<alias> sends it.
export const projectPage = alias => projectDetail(alias);
function projectDetail(alias) {
  const s = statusOf(alias);
  const read = f => fs.existsSync(path.join(s.repo, 'atelier', f)) ? fs.readFileSync(path.join(s.repo, 'atelier', f), 'utf8') : '';
  const lead = leadState(alias);
  const charter = read('CHARTER.md');
  return {
    ...s,
    ...withPlaces(alias, s.tasks),
    // What the owner decides on this page, each with the version of what is drawn (audit finding 5).
    versions: { charter: owner.versions.charter(charter) },
    findings: (s.findings || []).map(f => ({ ...f, version: owner.versions.finding(f) })),
    lead,
    team: team(s, lead),
    docs: { charter, rulings: read('RULINGS.md'), plan: read('PLAN.md'), ledger: read('LEDGER.md'), brief: read('BRIEF.md'), spec: read('SPEC.md') },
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

// The bytes a Range header asks for: {from, to}, 'bad' (answer 416), or null (send the whole file). Another unit, or
// several ranges at once, may be ignored (RFC 9110), and players don't ask for several.
function rangeOf(header, size) {
  const set = /^bytes=(.*)$/i.exec(header || '')?.[1];
  if (set === undefined || set.includes(',')) return null;
  const m = /^\s*(\d*)-(\d*)\s*$/.exec(set);
  if (!m || (!m[1] && !m[2])) return 'bad';
  // "-n" is the last n bytes; "a-" is from a to the end.
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to ? { from, to } : 'bad';
}

// Sends a file the way media players ask for it: byte ranges (206), HEAD and Content-Length. Videos in the Inbox
// didn't play on the owner's iPhone (C-43): iOS only fetches video and sound in ranges, and an mp4 with its index
// at the end can't be played without them. Every route that serves an agent's files as they are on disk goes
// through here; who may read the file and what type it is stay with the route.
function sendFile(req, res, file, headers) {
  let st = null;
  try { st = file ? fs.statSync(file) : null; } catch { /* not there */ }
  if (!st?.isFile()) { res.writeHead(404); return res.end('not found'); }
  const out = { ...headers, 'Accept-Ranges': 'bytes' };
  // Ranges are for GET only. If-Range names a version we never hand out, so it can't match: send it all again.
  const range = req.method === 'GET' && !req.headers['if-range'] ? rangeOf(req.headers.range, st.size) : null;
  if (range === 'bad') { res.writeHead(416, { ...out, 'Content-Range': `bytes */${st.size}`, 'Content-Length': 0 }); return res.end(); }
  const { from, to } = range || { from: 0, to: st.size - 1 };
  if (range) out['Content-Range'] = `bytes ${from}-${to}/${st.size}`;
  res.writeHead(range ? 206 : 200, { ...out, 'Content-Length': to - from + 1 });
  if (req.method === 'HEAD' || !st.size) return res.end();
  // pipeline, not pipe: it closes the file when the player drops the connection, which it does on every seek. A
  // file still being written is cut at the length promised above.
  pipeline(fs.createReadStream(file, { start: from, end: to }), res, () => { /* the headers are sent: nothing to add */ });
}

function serveEvidence(req, res, pathname) {
  const [, , sig, idEnc, fileEnc] = pathname.split('/');
  const id = decodeURIComponent(idEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = /^[\w-]+$/.test(id) && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `task:${id}`);
  const f = ok && path.join(agentRunFolder(id), 'evidence', file);
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.json': 'application/json' }[path.extname(f || '').toLowerCase()] || 'text/plain; charset=utf-8';
  sendFile(req, res, f, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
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
// Whether the dashboard that ran an approved command has ended. Its number may be another program's by now, or even this
// dashboard's own; when Windows can't say, it counts as still there.
function dashboardGone(pid, at) {
  if (pid === process.pid) return at < performance.timeOrigin;
  if (!alive(pid)) return true;
  try { return listProcesses().some(p => p.pid === pid && p.created > at); } catch { return false; }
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
  // Refused before the answer was even kept (api); again here, where it would start.
  const elsewhere = asks.runElsewhere(a.run);
  if (elsewhere) return report({ code: -1, error: elsewhere });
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

function serveAsk(req, res, pathname) {
  const [, , sig, aliasEnc, id, fileEnc] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = alias && project.list().includes(alias) && /^A-\d+$/.test(id || '') && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `ask:${alias}`);
  const f = ok && path.join(asks.filesDir(alias, id), file);
  sendAttachment(req, res, f);
}

// ---------- the conversation with a lead (lib/chat.mjs) ----------
const knownProject = a => typeof a === 'string' && /^[\w-]+$/.test(a) && project.exists(a);

// The view-port address of a picture a message is about, or null. The page only knew where such a picture was while it
// had it open, so after a reload or on another device the message had no thumbnail (jcqw). id is as the page and the
// lead write it: "shot.png" (a file of this conversation), "A-12/shot.png" (an Inbox item), "C-3/shot.png" (a
// checklist line) or "x82b/shot.png" (a task's proof). Only this project's own, and only what a picture can be.
// once keeps what one answer has already read: a page of 50 pictures, every 2 seconds, must not read a list 50 times.
function pictureUrl(alias, id, once) {
  const parts = id.split('/'), name = parts.at(-1), of = parts.length === 2 ? parts[0] : '';
  if (!VIEW_PORT || parts.length > 2 || name.includes('\\') || !/\.(png|jpe?g|webp|gif|svg|mp4|webm|mov)$/i.test(name)) return null;
  const read = (key, fn) => once.has(key) ? once.get(key) : once.set(key, fn()).get(key);
  const at = (route, scope, ...rest) => `/${route}/${read(scope, () => viewSig(scope))}/${rest.map(encodeURIComponent).join('/')}`;
  if (parts.length === 1) {
    // The lead may name a file as it knows it (shot.png); it was stored as shot-3f9a1c2b.png.
    const files = read('files', () => chat.all(alias).flatMap(m => m.files));
    const f = files.findLast(x => x.name === id) || files.findLast(x => x.name.replace(/-[0-9a-f]{8}(?=\.\w+$)/, '') === id);
    return f ? at('chat', `chat:${alias}`, alias, f.name) : null;
  }
  if (/^A-\d+$/.test(of)) return read('asks', () => asks.all(alias)).find(a => a.id === of)?.files?.includes(name) ? at('ask', `ask:${alias}`, alias, of, name) : null;
  if (/^C-\d+$/.test(of)) return read('rounds', () => checklist.rounds(alias)).some(r => r.items.some(i => i.id === of && i.files?.includes(name))) ? at('round', `round:${alias}`, alias, of, name) : null;
  if (!/^\w+$/.test(of)) return null;
  try { if (cards.load(of).meta.project !== alias) return null; } catch { return null; }
  const file = path.join(agentRunFolder(of), 'evidence', name);
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? at('evidence', `task:${of}`, of, name) : null;
}

// GET /api/chat: answered here from the conversation's own files, never the reads worker, so it is cheap to ask every
// 2 seconds. Reading a page is what marks its lead messages as read: only an open conversation asks for one.
function chatRead(res, url) {
  const alias = url.searchParams.get('project') || '', at = k => url.searchParams.get(k) || undefined;
  if (!knownProject(alias)) return json(res, 404, { error: 'There is no such project.' });
  let r;
  try { r = chat.page(alias, { after: at('after'), before: at('before') }); } catch (e) { return json(res, 400, { error: e.message }); }
  const last = r.messages.findLast(m => m.from === 'lead');
  // Best effort: a mark that can't be written now is written by the next ask, and the messages still arrive.
  if (last && !at('before')) { try { owner.asOwner(() => chat.markSeen(alias, last.id)); } catch { /* the next ask */ } }
  const sig = VIEW_PORT ? viewSig(`chat:${alias}`) : '';
  // asks: the Inbox items the latest messages are about, whatever was asked for. One answered in the Inbox makes no new
  // message, so this is how a card already on the page hears of it.
  const latest = chat.all(alias).slice(-chat.PAGE), cards = chat.askCards(alias, [...new Set([...latest, ...r.messages])]);
  const asked = Object.fromEntries(latest.filter(m => m.about?.kind === 'ask' && cards[m.about.id]).map(m => [m.about.id, cards[m.about.id]]));
  const once = new Map();
  const messages = r.messages.map(({ id, at, from, text, files, about, seenAt, clientId }) => ({ id, at, from, text, seenAt, clientId,
    about: about?.kind === 'ask' ? { ...about, ...cards[about.id] } : about?.kind === 'picture' ? { ...about, url: pictureUrl(alias, about.id, once) } : about,
    files: files.map(f => ({ ...f, url: VIEW_PORT ? `/chat/${sig}/${encodeURIComponent(alias)}/${encodeURIComponent(f.name)}` : null })) }));
  return json(res, 200, { messages, lead: chat.lead(alias), asks: asked, more: r.more, viewPort: VIEW_PORT });
}

// POST /api/chat-file: one file as raw bytes. It joins the conversation when a message is sent with its stored name.
async function chatFile(req, res, url) {
  const alias = url.searchParams.get('project') || '';
  if (!knownProject(alias)) { req.resume(); return json(res, 404, { error: 'There is no such project.' }); }
  const bytes = await new Promise((resolve, reject) => {
    let parts = [], n = 0;
    // Over the limit it is read to the end but not kept, so the page gets the answer rather than a cut connection.
    req.on('data', c => { n += c.length; if (n > chat.MAX_FILE) parts = null; else parts.push(c); });
    req.on('end', () => resolve(parts && Buffer.concat(parts)));
    req.on('error', reject);
    req.on('close', () => reject(new Error('The upload stopped part way.')));
  });
  if (!bytes) return json(res, 413, { error: 'That file is over 40 MB, so it wasn’t added. Send a shorter clip or a smaller picture.' });
  try { return json(res, 200, { name: owner.asOwner(() => chat.keepFile(alias, url.searchParams.get('name') || '', bytes)) }); } catch (e) { return json(res, 400, { error: e.message }); }
}

function serveChat(req, res, pathname) {
  const [, , sig, aliasEnc, fileEnc] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = knownProject(alias) && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `chat:${alias}`);
  sendAttachment(req, res, ok && path.join(chat.filesDir(alias), file));
}

function serveRound(req, res, pathname) {
  const [, , sig, aliasEnc, id, fileEnc] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), file = decodeURIComponent(fileEnc || '');
  const ok = alias && project.list().includes(alias) && /^C-\d+$/.test(id || '') && file && !/[\\/]|^\.\.?$/.test(file) && viewSigOk(sig, `round:${alias}`);
  sendAttachment(req, res, ok && path.join(checklist.filesDir(alias, id), file));
}

// ---------- the project map (lib/project-map.mjs, C-58) ----------
// Every answer is the stored copy, so the owner never waits for a map to be worked out (R-4). It is brought up to date
// in a child process, and only for someone: while a Map tab is open its project's sources are looked at every few
// seconds; while the owner is anywhere else in the dashboard, every project's about once a minute; with nobody there, never.
const MAP_LOOK_MS = 4_000, MAP_SWEEP_MS = 60_000, MAP_GAP_MS = 5 * 60_000, MAP_RETRY_MS = 20_000;
const maps = { asked: new Map(), tried: new Map(), running: new Map(), seen: {}, sweptAt: 0, sweeping: false, since: Date.now() };

// GET /api/map/<alias>?v=: the map, or { v, same: true }. viewPort: where its signed pictures are served.
function mapRead(res, alias, v) {
  if (!knownProject(alias)) return json(res, 404, { error: 'There is no such project.' });
  const now = Date.now(), sig = VIEW_PORT ? viewSig(`map:${alias}`) : '';
  maps.asked.set(alias, now);
  const state = projectMap.mapState(alias);
  // The sweep sees most changes; this also catches the rest (a new day, a decision named inside a card).
  if (now - (maps.tried.get(alias) || 0) > (state.v && !state.problem ? MAP_SWEEP_MS : MAP_RETRY_MS)) refreshMap(alias);
  const picture = (id, size) => (sig ? `/map/${sig}/${encodeURIComponent(alias)}/${size}/${encodeURIComponent(id)}` : null);
  return jsonText(res, JSON.stringify({ ...projectMap.readMap(alias, { v, picture }), viewPort: VIEW_PORT }));
}
function refreshMap(alias, opts) {
  maps.tried.set(alias, Date.now());
  const run = projectMap.refreshMap(alias, opts).catch(() => false).finally(() => { if (maps.running.get(alias) === run) maps.running.delete(alias); });
  maps.running.set(alias, run);
  return run;
}

// Only what the map itself shows (pictureFile() knows no other files), unless seen is given: then only while the file is
// still that version.
function serveMapPicture(req, res, pathname, seen = null) {
  const [, , sig, aliasEnc, size, idEnc, more] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), id = decodeURIComponent(idEnc || '');
  const ok = knownProject(alias) && id && more === undefined && ['small', 'large'].includes(size) && viewSigOk(sig, `map:${alias}`);
  // With seen, also a task's own picture, which the map may not list (C-71): the picture a note is being written on.
  const f = !ok ? null : seen === null ? projectMap.pictureFile(alias, id, size) : pictureNotes.pictureSeen(alias, id) === seen ? pictureNotes.markableFile(alias, id, size) : null;
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[path.extname(f || '').toLowerCase()];
  // Kept a while: a map has up to a hundred, and leaving the tab and coming back must not fetch them all again.
  sendFile(req, res, type ? f : null, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
}

// ---------- notes on a spot of a picture (lib/picture-notes.mjs, C-66) ----------
// GET /api/picture-notes/<alias>?v=: { v, notes, viewPort }, or { v, same: true }. A note's before and after are the
// signed addresses of its kept pictures, never file names. With ?picture=<map id> it is { picture: { id, area, seen, src } }
// instead, or null for one that is in no area: src shows only the version seen names, so a picture retaken under the same
// name (or an older one the browser kept) can't be on screen while the note says the owner saw another.
function notesRead(res, alias, query) {
  if (!knownProject(alias)) return json(res, 404, { error: 'There is no such project.' });
  const id = query.get('picture'), v = query.get('v'), at = (...rest) => rest.map(encodeURIComponent).join('/');
  if (id !== null) {
    const as = pictureNotes.markable(alias, id);
    const seen = as && VIEW_PORT ? pictureNotes.pictureSeen(alias, id) : null;
    return json(res, 200, { viewPort: VIEW_PORT, picture: seen ? { id, area: as.area, seen, src: `/map/${viewSig(`map:${alias}`)}/${at(alias, 'large', id)}?seen=${encodeURIComponent(seen)}` } : null });
  }
  const picture = (n, which) => inbox.noteSrc(alias, n, which);
  const notes = pictureNotes.list(alias).map(n => ({ ...n, before: picture(n, 'before'), after: picture(n, 'after') }));
  const now = crypto.createHash('sha1').update(JSON.stringify(notes)).digest('base64url').slice(0, 12);
  return json(res, 200, v === now ? { v, same: true } : { v: now, notes, viewPort: VIEW_PORT });
}
// Only a file the note itself names, under the name it has now: each version has its own name, so it may be kept for long.
function serveNotePicture(req, res, pathname) {
  const [, , sig, aliasEnc, id, which, nameEnc, more] = pathname.split('/');
  const alias = decodeURIComponent(aliasEnc || ''), name = decodeURIComponent(nameEnc || '');
  const ok = knownProject(alias) && more === undefined && ['before', 'after'].includes(which) && viewSigOk(sig, `note:${alias}`);
  const f = ok ? pictureNotes.noteFile(alias, id, which) : null, right = f && path.basename(f) === name;
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[path.extname(f || '')];
  sendFile(req, res, right && type ? f : null, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=43200', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
}

// What each project's map is made from, as one short word per project: when it changes, the map may have. Built by the
// reads worker, which has the cards in hand. Cheap and rough: the child checks properly before it does any work.
function mapSources() {
  const time = f => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs || 0, day = Date.now() - 864e5, repos = readJson(paths.repos, {}), mine = new Map();
  for (const { meta: m } of cards.all()) if (m.project && m.role !== 'lead') mine.set(m.project, [...(mine.get(m.project) || []), m]);
  return Object.fromEntries(project.list().map(alias => [alias, project.tryLoad(alias) || {}]).filter(([, p]) => !p.closed).map(([alias, p]) => {
    const dir = path.join(project.PROJECTS, alias), git = path.join(repos[alias] || dir, '.git'), base = p.base || 'main';
    const files = ['map/names.json', 'map/areas.json', 'criteria.json', 'checklist.json', 'chat.jsonl', 'asks.json'].map(f => time(path.join(dir, f)));
    const refs = ['packed-refs', `refs/heads/${base}`, `refs/remotes/origin/${base}`].map(f => time(path.join(git, f)));
    const work = (mine.get(alias) || []).map(m => [m.id, m.title, m.role, m.status, /review|fail/.exec(String(m.reason || ''))?.[0], m.files, m.for, m.criteria,
      !['done', 'failed'].includes(m.status) || Date.parse(m.updated) > day ? time(path.join(agentRunFolder(String(m.id)), 'evidence')) : 0].join('|')).sort();
    return [alias, crypto.createHash('sha1').update(JSON.stringify([files, refs, work])).digest('base64url').slice(0, 12)];
  }));
}
async function sweepMaps() {
  const now = Date.now(), open = [...maps.asked].filter(([, at]) => now - at < 15_000).map(([a]) => a);
  // A test or trial dashboard (ATELIER_NO_TICK) makes only the maps someone opens in it.
  const all = watching() && now - maps.sweptAt > MAP_SWEEP_MS && process.env.ATELIER_NO_TICK !== '1';
  if (maps.sweeping || (!open.length && !all)) return;
  maps.sweeping = true;
  try {
    if (all) maps.sweptAt = now;
    const found = JSON.parse(await build('mapsources', open.length > 0));
    const due = Object.keys(found).filter(a => found[a] !== maps.seen[a] && (open.includes(a) || (all && now - (maps.tried.get(a) || 0) > MAP_GAP_MS)));
    // One at a time, the ones being looked at first: a round of every project must not slow the PC.
    for (const a of due.sort((x, y) => open.includes(y) - open.includes(x))) {
      await maps.running.get(a); // one that began before this change may have missed it
      // Its own check whether anything changed is taken when a refresh ends, so what changed while that one ran would
      // look done already: a task finishing seconds after it started stayed "working". This sweep knows it changed.
      // On its first look it can't know, so a map worked out since this dashboard started is worked out once more.
      const force = maps.seen[a] !== undefined || (readJson(path.join(projectMap.mapDir(a), 'state.json'), {}).at || 0) > maps.since;
      maps.seen[a] = found[a];
      await refreshMap(a, { force });
    }
  } finally { maps.sweeping = false; }
}

// Names already given to two real projects' things (task 927u), put in place once. A names file that is there is never
// touched. They hold the owner's project data, so they live beside the runs and not in this repo.
const MAP_NAMES = { 'voice-assistant': 'voice.names.json', 'tuesday-opt-visual': 'visual.names.json' };
function seedMapNames() {
  for (const [alias, file] of Object.entries(MAP_NAMES)) {
    try {
      const from = path.join(agentRunFolder('927u'), 'seed', file), to = path.join(projectMap.mapDir(alias), 'names.json');
      if (!project.exists(alias) || fs.existsSync(to) || !readJson(from, null)?.subjects) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    } catch { /* the map works without names */ }
  }
}

function sendAttachment(req, res, f) {
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.pdf': 'application/pdf' }[path.extname(f || '').toLowerCase()] || 'text/plain; charset=utf-8';
  sendFile(req, res, f, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
}

function taskDetail(id) {
  const card = cards.load(id);
  // The agent's notes and the runner's last check can live in different folders (lib/home.mjs, agentRoot).
  const dir = path.join(paths.runs, id), work = agentRunFolder(id); // never runDir(): that makes the folder, and a read must not
  const read = (f, d = work) => fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '';
  const ids = decisions.criteriaIds(card.meta.criteria);
  const criteria = card.meta.project ? decisions.loadCriteria(card.meta.project).criteria.filter(c => ids.includes(c.id)) : [];
  const timeline = events.read().filter(e => e.id === id);
  const asked = card.meta.status === 'needs-you' ? openQuestion(id) : null;
  return { meta: card.meta, body: card.body, progress: read('PROGRESS.md'), decisions: read('DECISIONS.md'), questions: inbox.questionsText(id), answers: inbox.answers(id).map(a => ({ at: a.at, from: a.label, text: a.text, question: a.question || '' })), review: read('REVIEW.md'), lastCheck: read('last-check.txt', dir), criteria, timeline,
    evidence: evidenceFor(id),
    // The question it is waiting on, split like the Inbox's (title, context, suggested answers), so the task page asks it the same way.
    ask: asked && { title: asked.title, ...questionParts(asked.body || ''), version: owner.versions.question(asked) },
    planVersion: card.meta.status === 'planned' ? owner.versions.plan(card.meta, card.body) : '',
    live: usage.live(card.meta, timeline), spend: card.meta.project ? { spent: Number(taskSpent(card.meta).toFixed(2)), limit: budget.taskLimit(card.meta) } : null };
}
// Only a running task has a live run to estimate at the machine's model rates (a walk over every run, seconds cold);
// any other task's spend is its finished and cut-off tries' cost.
const taskSpent = meta => meta.status === 'running' ? budget.taskSpend(meta) : usage.runs(meta.id, meta).filter(r => r.done).reduce((n, r) => n + r.cost, 0);

// ---------- writes (owner context) ----------

// The charter as it reads now, '' where there is none yet (the project page draws the same).
function charterVersion(alias) {
  const f = path.join(resolveRepo(alias), 'atelier', 'CHARTER.md');
  return owner.versions.charter(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
}

// The Inbox item a decision is about, as it is now: its version (owner.versions, as queueFor builds it), null when
// nothing waits there any more, undefined for actions that aren't about one item. Synchronous, like act().
function versionNow(b) {
  const V = owner.versions, a = b.project;
  const criterion = id => { try { return decisions.findCriterion(decisions.loadCriteria(a), String(id).trim()); } catch { return null; } };
  const card = id => { try { return cards.load(id); } catch { return null; } };
  switch (b.action) {
    case 'gate-approve': case 'gate-skip': return gateNow(a, b.phase)?.version ?? null;
    case 'charter-approve': { const f = path.join(resolveRepo(a), 'atelier', 'CHARTER.md'); return fs.existsSync(f) ? V.charter(fs.readFileSync(f, 'utf8')) : null; }
    case 'criterion': { const c = criterion(b.id); return c && ['draft', 'awaiting-owner'].includes(c.status) ? criterionSeen(a, c) : null; }
    case 'criteria-approve-all': { const cs = String(b.ids).split(',').map(criterion); return cs.every(c => c?.status === 'draft') ? V.criteria(cs) : null; }
    case 'plan-approve': { const c = card(b.id); return c?.meta.status === 'planned' ? V.plan(c.meta, c.body) : null; }
    // A cancelled task is left to act(), which says that rather than "already decided".
    case 'answer': { const c = card(b.id); return c?.meta.status === 'needs-you' ? V.question(openQuestion(b.id)) : c && cards.cancelled(c.meta) ? undefined : null; }
    case 'finding': { const f = auditor.loadFindings(a).find(x => x.id === b.id); return f?.status === 'open' ? V.finding(f) : null; }
    case 'screen': { const r = screen.load(a).requests.find(x => x.id === b.id); return r?.status === 'pending' ? V.screen(r) : null; }
    case 'screen-seen': { const n = screen.load(a).notices.find(x => x.id === b.id); return n && !n.seen ? V.notice(n) : null; }
    case 'dial': {
      const p = project.tryLoad(a);
      if (!p) return null;
      const now = dialNow(p, b.dial), plain = V.dial(b.dial, now);
      if (b.version === plain) return plain; // Settings draws the current value only
      // An Inbox item also draws the value it offers: the page's version holds only while that is still the offer, and
      // only for that value.
      const offer = dialOffer(a, b.dial, now);
      return offer !== undefined && String(b.value) === String(offer) && b.version === V.dial(b.dial, now, offer) ? b.version : plain;
    }
    case 'round-decide': { const r = checklist.forOwner(a).proposed; return r && String(r.n) === String(b.n) ? V.round(r) : null; }
    case 'line-judge': { const it = checklist.forOwner(a).review.find(x => x.item.id === b.id)?.item; return it ? V.line(it, a) : null; }
    case 'lead-wake': { const st = idle.forOwner(a); return st ? V.since('idle', st.since) : null; }
    case 'claude-app-fix': { const st = claudeApp.stuck(); return st ? V.since('claude-app', st.since) : null; }
    case 'gate-reopen': { const r = project.tryLoad(a)?.gates?.[b.phase]?.reopen; return r ? V.reopen(b.phase, r) : null; }
    case 'holdout': return owner.holdoutNow(a)?.version ?? null;
    case 'owner-grace': return String(sigs.graceMinutes());
    case 'agent-account': return String(!!config().agentAccount);
    case 'agent-signin': return inbox.agentSigninExpired()?.since ?? null;
    case 'run-change-seen': { const c = project.tryLoad(a) && project.runChanges(a).find(x => x.id === b.id); return c && !c.seen ? V.runChange(c) : null; }
    // As the project is now, so an answer to an older old → new is refused and the item read afresh.
    case 'run-change-decide': { const c = project.tryLoad(a) && project.pendingRunChanges(a).find(x => x.id === b.id); return c ? V.runChange(c) : null; }
    default: return undefined; // ask-answer checks its own (asks.answer); the rest aren't Inbox items
  }
}
// The decisions refused without that version (audit finding 5): otherwise leaving it out skipped the check altogether.
const NEEDS_VERSION = new Set(['answer', 'plan-approve', 'charter-approve', 'finding', 'dial', 'owner-grace',
  'gate-approve', 'gate-skip', 'gate-reopen', 'criterion', 'criteria-approve-all', 'screen', 'screen-seen', 'round-decide', 'line-judge',
  'lead-wake', 'claude-app-fix', 'holdout', 'agent-account', 'agent-signin', 'run-change-seen', 'run-change-decide']);

// Sent from an Inbox item with the version the owner saw: refuse, changing nothing, if it isn't that any more.
function stillAsSeen(b) {
  if (b.version === undefined) return;
  const now = versionNow(b);
  if (now !== undefined && now !== b.version) throw new owner.Changed(now === null);
}

// The risky decisions (R-23 stage 3): { action, alias, key, version } of the item as the server sees it now, which is
// what the owner's Face ID must have signed; null for low-risk actions (plain answers, pace, budgets), which ride on the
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
      return it(`criterion:${b.id}:${b.verb}`, c ? criterionSeen(a, c) : null);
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
      return it(`ask:${b.id}:${b.verdict}`, owner.versions.ask(q, a));
    }
    // The hidden tests decide what counts as done; keeping the old ones changes nothing.
    case 'holdout': return b.verdict === 'decline' ? null : it('holdout', versionNow(b));
    // The dials that hand the owner's own say to agents. The value is signed too. Budgets, reporting, the summary style
    // and the lead's model stay everyday settings: Face ID mustn't nag.
    case 'dial': return POWER_DIALS.has(b.dial) ? it(`dial:${b.dial}:${b.value ?? ''}`, versionNow(b)) : null;
    // Accepting changes what runs or who may edit what. Declining changes nothing.
    case 'run-change-decide': return b.verdict === 'accept' ? it(`run-change:${b.id}:accept`, versionNow(b)) : null;
    default: return null;
  }
}

const POWER_DIALS = new Set(['ownerGates', 'trust', 'autonomy']);

// An outcome waiting on the owner's judgement is drawn with its proof; a draft is only its own words.
const criterionSeen = (alias, c) => owner.versions.criterion(c, c.status === 'awaiting-owner' ? proofShown(alias, c.id) : null);

// The value an Inbox item offers to change a dial to, as it stands now, or undefined.
function dialOffer(alias, dial, now) {
  if (dial === 'budgetDay') return budgetRaise(now);
  const s = metrics.status(alias).suggestion;
  return s?.ready && s.dial === dial ? s.to : undefined;
}

// A dial as the Inbox and Settings show its current value, defaults filled in as metrics.status does: the version of
// a setting nobody has ever changed must be the same from both sides.
function dialNow(p, dial) {
  const d = project.dials(p);
  return { budgetDay: d.budget.day, budgetTask: d.budget.task, trust: p.trust, reporting: d.reporting, autonomy: p.autonomy || 'pr',
    summaryStyle: d.summaryStyle, ownerGates: d.ownerGates, leadModel: p.leadModel || '' }[dial] ?? p[dial];
}
// The versions of the values Settings draws, made from those values and not from a second read of the files.
function dialVersions(s, leadModel) {
  const drawn = { budgetDay: s.budget?.day, budgetTask: s.budget?.task, trust: s.trust, reporting: s.reporting, autonomy: s.autonomy,
    summaryStyle: s.summaryStyle, ownerGates: s.ownerGates, leadModel };
  return Object.fromEntries(Object.entries(drawn).map(([k, v]) => [k, owner.versions.dial(k, v)]));
}

// The lead's model (Settings › Lead), saved by lib/project.mjs as `atelier project lead-model` does. Only what the
// dropdown offers gets in: setLeadModel also takes any claude-… id, and a wrong one shows only later, as a lead that
// can't start.
const LEAD_MODELS = ['off', 'sonnet', 'fable'];
function setLead(alias, value) {
  owner.assertOwner('choose the lead model');
  if (!LEAD_MODELS.includes(value)) throw new Error('The lead’s model can be Opus 5.6, Sonnet or Fable, so nothing was changed. Pick one from the list.');
  project.setLeadModel(alias, value);
  events.emit(alias, 'model', value === 'off' ? 'lead back on the default model' : `lead on ${value} from its next fresh start`);
  return value;
}

// The actions that reach outside Atelier's own folder: into a project's repo, a running program, the agents' account or
// a new project. Refused from a copy of the owner's data, whose repos and process numbers are the real ones
// (lib/home.mjs, copiedHome). An ask's command is refused by its own record (asks.runElsewhere), and the scheduler,
// which other actions wake, does nothing there.
const OUTSIDE = new Set(['gate-approve', 'charter-save', 'ruling', 'project-create', 'project-close', 'audit', 'lead-start', 'lead-restart', 'lead-stop', 'task-stop', 'agent-account', 'agent-signin', 'claude-app-fix']);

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
    case 'run-change-decide': need('project', 'id', 'verdict'); return owner.decideRunChange(b.project, b.id, b.verdict, { note: b.note || '', version: b.version });
    case 'charter-save': {
      need('project', 'text');
      // `base` is the charter the owner's editor started from (or, adopting the lead's draft from the Inbox, the one
      // beside that draft): saving over a newer one would lose it, so a save without it is refused too. (Not
      // `version`: adopting the draft sends the draft's.)
      if (b.base !== charterVersion(b.project)) throw new owner.Changed(false);
      const f = path.join(resolveRepo(b.project), 'atelier', 'CHARTER.md');
      writeText(f, b.text.replace(/\r\n/g, '\n'));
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
      // A page opened before the cancel can still send an answer (C-40): refuse before anything is recorded.
      if (cards.cancelled(m)) throw new Error('That task was cancelled, so it takes no answer. Nothing was sent.');
      recordAnswer(b.id, { from: 'owner', text: b.text });
      // cards.queue, not update: a task still waiting on another goes back to waiting and says so.
      if (m.status === 'needs-you') cards.queue(b.id, /Used all|budget/.test(m.reason || '') ? { iterations: Number(m.iterations) + 5, hours: Number(m.hours) + 1 } : {}, now => now.status === 'needs-you');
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
    // The conversation with a lead (lib/chat.mjs). Not a decision, so no Face ID, like lead-note.
    case 'chat': {
      need('project');
      if (!knownProject(b.project)) throw new Error('There is no such project, so nothing was sent. Reload the page.');
      const m = chat.send(b.project, { text: b.text, files: b.files, about: b.about, clientId: b.clientId });
      // Under the agents' account the lead reads the view: put it there now, not at the next minute's pass.
      if (config().agentAccount && !copiedHome()) { try { view.publishChat(b.project); } catch { /* the message is kept; the next pass publishes it */ } }
      return m.id;
    }
    // Notes on a spot of a picture (lib/picture-notes.mjs). Each checks for itself what the owner was looking at: a new note
    // by `seen`, the others by `version`, wrong or missing being 409 'changed'. No Face ID: they are words to the lead.
    case 'picture-note': need('project', 'picture'); return pictureNotes.add(b.project, { area: b.area, picture: b.picture, spot: b.spot, text: b.text, seen: b.seen }).id;
    case 'picture-note-again': need('project', 'id'); return pictureNotes.again(b.project, b.id, b.text, { version: b.version }).state;
    case 'picture-note-close': need('project', 'id'); return pictureNotes.close(b.project, b.id, { version: b.version }).state;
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
    // How many agents work at once: one project's own number (or 'off' for the shared one), else the shared numbers.
    case 'agents': {
      if (b.project !== undefined) { need('project', 'slots'); return owner.setProjectAgents(b.project, b.slots); }
      return owner.setAgentLimits({ pc: b.pc, each: b.each });
    }
    case 'dial': need('project', 'dial'); if (b.dial !== 'ownerGates') need('value'); return b.dial === 'leadModel' ? setLead(b.project, b.value) : owner.setDial(b.project, b.dial, b.value ?? '');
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
        writeText(path.join(project.dir(b.project), 'lead.stop'), '1');
        fs.rmSync(path.join(project.dir(b.project), 'lead.wanted'), { force: true });
        const st = leadState(b.project);
        if (st.running && leadIs(b.project) !== 'other') killTree(st.pid);
      }
      events.emit(b.project, 'project', b.reopen ? 'project reopened' : 'project closed by the owner: lead off, nothing pushed, off the Inbox');
      return b.reopen ? 'reopened' : 'closed';
    }
    case 'lead-restart': {
      need('project');
      const st = leadState(b.project);
      if (!st.running || leadIs(b.project) === 'other') return startLead(b.project);
      writeText(path.join(project.dir(b.project), 'lead.restart'), '1');
      killTree(st.pid);
      return 'restarting fresh';
    }
    case 'lead-stop': {
      need('project');
      writeText(path.join(project.dir(b.project), 'lead.stop'), '1');
      fs.rmSync(path.join(project.dir(b.project), 'lead.wanted'), { force: true });
      const st = leadState(b.project);
      if (st.running && leadIs(b.project) !== 'other') killTree(st.pid);
      return 'stopped';
    }
    case 'task-stop': {
      need('id');
      const m = cards.load(b.id).meta;
      // A stop would turn the cancel into "stopped by owner", which resume restarts (C-40).
      if (cards.cancelled(m)) throw new Error('That task is already cancelled, so there is nothing to stop.');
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
// A sign-in not used again after its first day ends after 3 days instead: on 23 Dec 34 of the owner's 38 saved
// devices were test and screenshot runs that had signed in once. The device making a request is never dropped by
// it: coming back is using it again. So the short rule only removes devices that stayed away, at the next request
// from any other device.
// Not covered: a process that can write sessions.json can add its own entry. That is finding 2 (agents can write
// owner state), fixed by running agents under their own Windows account (R-23 stage 2).
const SESSIONS_FILE = path.join(HOME, 'sessions.json');
const SESSION_IDLE_MS = 30 * 24 * 3600_000;
const SESSION_UNUSED_MS = 3 * 24 * 3600_000;
const SESSION_FIRST_DAY_MS = 24 * 3600_000;
const SESSION_TOUCH_MS = 3600_000; // last use is written at most hourly, so every read isn't a disk write
// A headless browser is a test or screenshot run, never a device of the owner's: it goes after two quiet hours
// (longer than the hourly write above, so one still at work stays).
const SESSION_HEADLESS_MS = 2 * 3600_000;
const sha = s => crypto.createHash('sha256').update(s).digest('base64url');
// Used after its first day. `kept` is written on the first such request, whatever the hourly throttle says: `seen`
// alone can lag the real last use by an hour. Entries from before the mark are judged by `seen`.
const keptSession = s => s.kept === true || s.seen - s.created >= SESSION_FIRST_DAY_MS;
const idleLimit = s => s.headless ? SESSION_HEADLESS_MS : keptSession(s) ? SESSION_IDLE_MS : SESSION_UNUSED_MS;
const liveSession = (s, now) => !!s && typeof s.hash === 'string' && Number(s.seen) + idleLimit(s) > now;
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
    all[id] = { hash: sha(secret), label: deviceLabel(userAgent), created: now, seen: now, ...(/Headless/i.test(userAgent) ? { headless: true } : {}) };
    saveSessions(all, now);
    return { id, cookie: `${id}.${secret}` };
  },
  // The session a cookie belongs to, or null: unknown, ended, expired, or an old token-derived cookie.
  // `renewed` says its last use moved forward, so the caller re-sends the cookie with a fresh lifetime.
  check(cookie, now = Date.now()) {
    const m = /^([0-9a-f]{16})\.([\w-]{43})$/.exec(String(cookie || ''));
    if (!m) return null;
    const all = loadSessions(), s = all[m[1]];
    // Only the 30 days apply to the caller: this request is it being used again. Not so for a headless one.
    if (typeof s?.hash !== 'string' || !(Number(s.seen) + (s.headless ? SESSION_HEADLESS_MS : SESSION_IDLE_MS) > now)) return null;
    const a = Buffer.from(sha(m[2])), b = Buffer.from(s.hash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const firstLaterUse = !keptSession(s) && now - s.created >= SESSION_FIRST_DAY_MS;
    if (firstLaterUse) s.kept = true;
    const renewed = firstLaterUse || now - s.seen > SESSION_TOUCH_MS;
    if (renewed) s.seen = now;
    // Also written when another device has run out, so it is gone before its own cookie can come back.
    if (renewed || Object.values(all).some(other => !liveSession(other, now))) saveSessions(all, now);
    return { id: m[1], cookie: m[0], label: s.label, created: s.created, renewed };
  },
  // Every signed-in device, this one first, then the most recently used. Never the hashes.
  list(cookie, now = Date.now()) {
    const me = sessions.check(cookie, now)?.id;
    return Object.entries(loadSessions()).filter(([, s]) => liveSession(s, now))
      .map(([id, s]) => ({ id, label: s.label, created: new Date(s.created).toISOString(), lastUsed: new Date(s.seen).toISOString(), expires: new Date(s.seen + idleLimit(s)).toISOString(), current: id === me }))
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
const onLoopback = req => /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
function passkeyRp(req) {
  const loop = onLoopback(req);
  if (!req.socket.encrypted && !(loop && req.headers['x-forwarded-proto'] === 'https')) return null;
  const origin = httpsOrigin();
  if (!origin) return null;
  let host;
  try { host = new URL(`https://${String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()}`).host; } catch { return null; }
  const want = new URL(origin);
  return host === want.host ? { rpId: want.hostname, origin: want.origin } : null;
}
// A browser on this PC, at localhost. The phone comes in through `tailscale serve`, which also connects from loopback
// but adds its forwarding headers and keeps the https name; another device on the network isn't loopback at all.
function onThisPc(req) {
  if (!onLoopback(req) || Object.keys(req.headers).some(h => /^(x-forwarded-|x-real-ip$|forwarded$|via$|tailscale-)/.test(h))) return false;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(req.headers.host || ''));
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
  if (!['options', 'register', 'signin', 'remove', 'recover'].includes(step)) return json(res, 404, { error: 'unknown' });
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, 400, { error: 'The dashboard could not read that request. Reload the page and try again.' }); }
  const session = authed(req, res), rp = passkeyRp(req);
  let r;
  // kind 'action': a one-use challenge over one decision (lib/owner-signatures.mjs), for the owner's Face ID.
  if (step === 'options' && body?.kind === 'action') r = sigs.options({ item: body, rp, session });
  else if (step === 'options') r = passkeys.options({ kind: body?.kind, rp, session });
  else if (step === 'register') {
    // With a passkey stored, another one needs its Face ID: the https address is only headers here, so a local program
    // holding a session could otherwise enrol a key made in software and sign as the owner from then on. The first one
    // has nothing to sign with. This device's window covers it, when the page asks (useGrace).
    let opened = null;
    r = passkeys.register({ body, rp, session, confirm: () => {
      const c = passkeyConfirm({ action: 'passkey-add', key: 'passkey:add', body, rp, session, coverable: true });
      opened = c?.record || null;
      return c?.refused;
    } });
    if (r.status === 200 && opened) sigs.opened(opened);
  }
  else if (step === 'signin') {
    r = passkeys.signin({ body, rp });
    if (r.status === 200) res.setHeader('Set-Cookie', signIn(req));
  } else if (step === 'recover') {
    // A lost phone can't give its Face ID: the owner's Yes to Windows stands in for it. It may take two minutes, during
    // which everything else is still answered.
    if (!session) return json(res, 401, { error: 'not signed in' });
    if (!onThisPc(req)) return json(res, 403, { code: 'this-pc-only', error: `This only works on the PC that runs Atelier, because Windows asks there. On that PC, open http://localhost:${SERVE_PORT} and try again.` });
    r = await recover({ body, known: id => passkeys.stored().some(p => p.id === id), confirmed: id => lostPhone(id, session) });
  } else {
    if (!session) return json(res, 401, { error: 'not signed in' });
    // Never covered by the window: taking away the owner's key is how someone else would start over with their own.
    r = passkeys.remove({ body, confirm: id => passkeyConfirm({ action: 'passkey-remove', key: `passkey:${id}`, body, rp, session })?.refused });
    if (r.status === 200) sigs.endAllGrace(); // a passkey taken away ends every window it may have opened
  }
  return json(res, r.status, r.body);
}

// The owner said Yes to Windows: the lost phone's passkey goes, and so does every way in that phone still holds: its
// sign-in, the Face ID windows, and a code for adding a device it may have asked for. The sign-ins go first, so a
// failure part way leaves less open, not more.
function lostPhone(id, session) {
  // Two minutes may have passed: a device signed out meanwhile no longer decides anything.
  if (!sessions.check(session.cookie)) return { status: 401, body: { error: 'not signed in' } };
  let signedOut, label;
  try {
    signedOut = sessions.endOthers(session.cookie);
    sigs.endAllGrace();
    pairing = null;
    label = passkeys.dropLost(id);
  } catch {
    return { status: 500, body: { code: 'not-finished', error: 'You said Yes, but the change couldn’t be saved: other devices may be signed out, and the Face ID may still be there. Reload the page to see, then try again.' } };
  }
  const left = passkeys.stored().length;
  // Done by now: a log or an Inbox that can't be written mustn't say otherwise. The label is the phone's own word, so
  // only its letters go on.
  const name = (label || 'Passkey').replace(/[^\p{L}\p{N} .,'’()-]/gu, '');
  const what = `Face ID “${name}” was removed on this PC after a Yes to Windows, and ${signedOut} other device${signedOut === 1 ? ' was' : 's were'} signed out`;
  try { events.as('owner', () => events.emit('atelier', 'passkey-recover', what)); } catch { /* removed all the same */ }
  try { events.as('atelier', () => asks.lostPhoneNotice(what, left)); } catch { /* removed all the same */ }
  reads.gen++; // the next read of the Inbox and Activity shows it
  return { status: 200, body: { ok: true, id, signedOut, left } };
}

// The owner's Face ID over a change to the passkeys themselves, answered like /api/action (lib/owner-signatures.mjs):
// { refused: { status, body } } when it may not go ahead, body.signWith naming what to sign; else { record }, already
// written down, or null when the window covers it.
function passkeyConfirm({ action, key, body, rp, session, coverable = false }) {
  const item = { action, alias: '', key, version: null };
  const covered = coverable && body.useGrace === true && !body.faceId ? sigs.cover({ item, rp, session }) : null;
  const v = covered ? null : sigs.verify({ item, assertion: body.faceId, rp, session });
  if (v && !v.ok) return { refused: { status: v.status, body: { ...v.body, signWith: item, graceUntil: sigs.graceIso(session) } } };
  try { sigs.append((covered || v).record); } catch { return { refused: { status: 500, body: { error: 'Your Face ID could not be recorded, so nothing was done. Try again.' } } }; }
  return covered ? null : { record: v.record };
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

// A 200 whose body is already JSON text (built by the reads worker). Gzipped when the browser takes it (F-31: the
// overview was 2.2 MB over the phone's connection; gzip is about a quarter of that). Compressed on libuv's thread pool,
// at the fastest level, so a big page never holds up other requests; if compressing fails it goes as plain text.
function jsonText(res, text) {
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  if (text.length < 2048 || !/\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) { res.writeHead(200, head); return res.end(text); }
  return new Promise(done => zlib.gzip(text, { level: 1 }, (err, gz) => {
    if (err) { res.writeHead(200, head); res.end(text); } else { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip' }); res.end(gz); }
    done();
  }));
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
    req.setEncoding('utf8'); // or an accent or emoji split between two chunks of a long message is lost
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
