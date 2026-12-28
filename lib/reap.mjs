// Closes leftover Atelier helper programs, so nothing Atelier started lingers and slows the PC.
// Owner, 21 Dec: leftover processes "should automatically always close". Before this, stray ones were cleared by
// hand with atelier/scripts/clear-stray-atelier.ps1: watches whose lead had gone, ticks stuck for hours, runners of a
// task the lead had stopped (still burning the plan), and agents (claude.exe, node) left behind by a runner that died.
//
// tick() calls tickPass() every minute; at most every few minutes that starts this file as its own process
// (`node lib/reap.mjs`, `--dry-run` to only report what it would end). The
// listing is one Get-CimInstance call that takes a second or two, and the dashboard runs tick() in-process, so it
// must not happen there (R-4: the dashboard never freezes).
//
// What is ended, each with its whole child tree (taskkill /T /F):
//   a) `atelier watch` whose parent is gone (its lead session ended)
//   b) `atelier tick` older than 10 minutes (a tick takes seconds)
//   c) `atelier run <id>` whose task is finished on the board (done, failed or cancelled, or stopped), and duplicate
//      runners for one id beyond the one holding runner.lock
//   d) orphans whose Atelier parent is gone: a claude started by a runner or the auditor (it carries the standing
//      orders or the agents' CLI copy as its prompt file), the agent-account bridge, and anything seen in an earlier
//      sweep as a runner's descendant (remembered by pid and start time in runs/reap.json, since once the parent is
//      gone Windows no longer says who started it). Agent-account processes may refuse; that is reported, not fatal.
//   e) `atelier statusline` whose parent is gone (three sat on this PC for over a day)
//   f) an MCP server (playwright and its browser) an agent's claude started, once that claude is gone. Known to be an
//      agent's by Atelier's own browser settings on its command line, or by having been seen under one (as in d).
// It also forgets process numbers that outlived their program (forgetReused below): this is the one place that already
// has the whole list, so noticing them costs nothing extra.
// Never ended: the dashboard, lead sessions, an MCP server whose claude is still there, the owner's own MCP servers,
// this sweep itself, and anything Atelier didn't start.
// A protected process inside a tree is spared: the tree is then ended one process at a time around it. So a claude
// being ended leaves its MCP server for the next sweep, when the claude is really gone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as spawnChild, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { paths, writeJson, readJson, renameRetry, alive, AGENT } from './home.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as project from './project.mjs';
import { runnerPid } from './runner.mjs';

export const PACE_MS = 3 * 60_000;
export const TICK_MAX_MS = 10 * 60_000;
// A runner writes its card's last status a moment before it exits: give it that moment.
const FINISH_GRACE_MS = 2 * 60_000;
const stampFile = () => path.join(paths.runs, 'reap.stamp');
const stateFile = () => path.join(paths.runs, 'reap.json');
const logFile = () => path.join(paths.runs, 'reap.log');

// ---------- what a process is ----------
// `node …atelier.mjs <sub> [arg]`, also the npm shim's copy and the agents' published copy.
const ATELIER_CLI = /atelier(?:\.mjs)?"?\s+([a-z][\w-]*)(?:\s+"?([^\s"]+))?/i;
const isNode = p => /^node(\.exe)?$/i.test(p.name || '');
export function atelierSub(p) {
  if (!isNode(p)) return null;
  const m = ATELIER_CLI.exec(p.cmd || '');
  return m ? { sub: m[1].toLowerCase(), arg: m[2] || '' } : null;
}
// claude -p started by a runner or the auditor: its prompt file is the standing orders, or lives in the agents' CLI copy.
const AGENT_CLAUDE = /--append-system-prompt-file\s+"?[^"]*?(?:prompts[\\/]standing-orders\.md|[\\/]tools[\\/]atelier[\\/][0-9a-f]{7,}[\\/])/i;
const isAgentClaude = p => /^claude(\.exe)?$/i.test(p.name || '') && /\s-p\b/.test(p.cmd || '') && AGENT_CLAUDE.test(p.cmd || '');
const isBridge = p => /^powershell(\.exe)?$/i.test(p.name || '') && /[\\/]lib[\\/]bridge\.ps1\b/i.test(p.cmd || '');

// Never ended, wherever they are found: the dashboard, leads, and Atelier's own connector (`atelier mcp`).
function isCore(p) {
  const c = p.cmd || '';
  if (/atelier(?:\.mjs|\.cmd)?"?\s+(dashboard|lead|mcp)\b/i.test(c)) return true;
  return /--remote-control\b|\.lead\.md\b/i.test(c); // a lead's claude session
}
// An agent's claude is never an MCP server, though toolkit gives it `--mcp-config=<run>/mcp.json` (an `mcp` token
// anywhere on the line once spared every reviewer's and designer's agent, and its tree, from rules c and d).
const isMcpServer = p => !isAgentClaude(p) && MCP_SERVER.test((p.cmd || '').replace(/--[\w-]*mcp[\w-]*(?:[=\s]+"?[^\s"]*"?)?/gi, ' '));
// Spared inside another process's tree. An MCP server is only ever ended by rule f.
export const isProtected = p => isCore(p) || isMcpServer(p);
const isClaude = p => /^claude(\.exe)?$/i.test(p.name || '');
// The browser settings file toolkit hands every agent's playwright: the checkout's, an install's, or the agent copy's.
const ATELIER_BROWSER = /[\\/]\.?atelier[\\/](?:[^"]*?[\\/])?lib[\\/]playwright-gpu\.json/i;
// The server process itself: npx's launcher and shell for @playwright/mcp, its bin `playwright-mcp`, and the usual
// `*-mcp` / `mcp-server-*` / @modelcontextprotocol packages the owner's own tools start.
const MCP_SERVER = /@playwright[\\/]mcp\b|\w-mcp(?![\w-])|\bmcp-server|@modelcontextprotocol[\\/]/i;

// Atelier processes whose descendants are theirs (for rule d). Leads and the dashboard are left out: what they
// start is the owner's own work and outlives them on purpose (a restarted dashboard, a preview server).
function isAtelierParent(p) {
  const a = atelierSub(p);
  if (a) return !['dashboard', 'lead', 'mcp', 'lead-context', 'statusline'].includes(a.sub);
  return isAgentClaude(p) || isBridge(p);
}

const FINISHED = m => m.status === 'done' || m.status === 'failed' || (m.status === 'paused' && /^stopped/i.test(m.reason || ''));

// ---------- deciding ----------
// procs: [{ pid, ppid, name, cmd, created (ms) }]. Returns the targets (top-most only; each takes its tree) and the
// runner descendants to remember for the next sweep.
export function classify(procs, { board = new Map(), lockHolder = () => 0, now = Date.now(), self = process.pid, known = {} } = {}) {
  const byPid = new Map(procs.map(p => [p.pid, p]));
  // A parent counts only if it started before the child: Windows reuses pids.
  const parentOf = p => { const q = byPid.get(p.ppid); return q && q.pid !== p.pid && !(q.created > p.created) ? q : null; };
  const kids = new Map();
  for (const p of procs) { const q = parentOf(p); if (q) { if (!kids.has(q.pid)) kids.set(q.pid, []); kids.get(q.pid).push(p); } }
  const ancestors = p => { const out = []; for (let q = parentOf(p), n = 0; q && n < 64; q = parentOf(q), n++) out.push(q); return out; };
  const mine = new Set([self, ...ancestors(byPid.get(self) || { ppid: -1 }).map(q => q.pid)]);

  const seen = p => known[p.pid] !== undefined && Number(known[p.pid]) === p.created;

  // Rule f: MCP servers Atelier's agents started whose starter is gone, with everything under them.
  const gone = new Set();
  const orphanedMcp = procs.filter(p => !parentOf(p) && !isClaude(p) && !isCore(p) && isMcpServer(p) && (ATELIER_BROWSER.test(p.cmd || '') || seen(p)));
  const mark = p => { if (isClaude(p) || isCore(p) || gone.has(p.pid)) return; gone.add(p.pid); for (const k of kids.get(p.pid) || []) mark(k); };
  orphanedMcp.forEach(mark);
  const spare = p => mine.has(p.pid) || (isProtected(p) && !gone.has(p.pid));

  const targets = new Map();
  const add = (p, why) => { if (!spare(p) && !targets.has(p.pid)) targets.set(p.pid, { pid: p.pid, name: p.name, why, created: p.created }); };
  for (const p of orphanedMcp) add(p, 'browser or other agent tool left running after its agent ended');

  const runners = new Map();
  for (const p of procs) {
    const a = atelierSub(p);
    if (!a) continue;
    if (a.sub === 'watch' && !parentOf(p)) add(p, `watch for ${a.arg || 'a lead'} left after its lead ended`);
    else if (a.sub === 'statusline' && !parentOf(p)) add(p, 'status line helper left after its session ended');
    else if (a.sub === 'tick' && now - p.created > TICK_MAX_MS) add(p, `scheduler pass stuck for ${Math.round((now - p.created) / 60_000)} minutes`);
    else if (a.sub === 'run' && a.arg) { if (!runners.has(a.arg)) runners.set(a.arg, []); runners.get(a.arg).push(p); }
  }
  for (const [id, list] of runners) {
    const m = board.get(id);
    if (!m) continue; // a task this board doesn't know is not ours to judge
    if (FINISHED(m) && now - Date.parse(m.updated || 0) > FINISH_GRACE_MS) { for (const p of list) add(p, `runner for ${id}, which is ${m.status === 'paused' ? 'stopped' : /^cancelled/i.test(m.reason || '') ? 'cancelled' : m.status}`); continue; }
    if (list.length < 2) continue;
    const holder = Number(lockHolder(id)) || 0, cardPid = Number(m.pid) || 0;
    const keep = list.find(p => p.pid === holder) || list.find(p => p.pid === cardPid) || [...list].sort((x, y) => x.created - y.created || x.pid - y.pid)[0];
    for (const p of list) if (p !== keep) add(p, `second runner for ${id}`);
  }

  // Rule d, and what to remember: every live descendant of an Atelier parent, plus remembered ones still alive.
  const remember = {};
  for (const p of procs) if (ancestors(p).some(isAtelierParent)) remember[p.pid] = p.created;
  for (const p of procs) {
    if (parentOf(p)) continue;
    if (seen(p)) remember[p.pid] = p.created;
    if (isAgentClaude(p) || isBridge(p)) add(p, 'agent left running after its runner ended');
    else if (seen(p) && !atelierSub(p)) add(p, `${p.name || 'program'} left running after its runner ended`);
  }

  // Top-most only: a target inside another's tree goes with it.
  const list = [...targets.values()].filter(t => !ancestors(byPid.get(t.pid)).some(q => targets.has(q.pid)));
  for (const t of list) {
    const tree = [], spared = [];
    const walk = p => { for (const k of kids.get(p.pid) || []) { if (spare(k)) { spared.push(k.pid); continue; } tree.push(k.pid); walk(k); } };
    walk(byPid.get(t.pid));
    t.tree = tree; t.spared = spared;
  }
  return { targets: list, remember };
}

// ---------- numbers that outlived their program ----------
// Windows gives a dead program's number to the next one. A runner.lock, a card or a lead.pid left by a crash then looks
// alive, so its task stays "running" with nobody on it and its lead is never restarted (C-73, 28 Dec 2026).
// The proof that a number has a new owner: that program started after the number was last vouched for (a runner
// touches its lock and card every minute, and `atelier lead` writes lead.pid as it starts the session), and its command line isn't the
// program we expect. Both are needed, and anything unreadable counts as ours: a second runner is the worse mistake.
const CLOCK_SLACK_MS = 2000;
const mayBe = (p, sub, arg) => { const a = atelierSub(p); return isNode(p) && (!p.cmd || (!!a && a.sub === sub && a.arg === arg)); };
export const reused = (p, vouchedAt, sub, arg) => !!p && vouchedAt > 0 && p.created > vouchedAt + CLOCK_SLACK_MS && !mayBe(p, sub, arg);

const readPid = file => { try { return { pid: Number(fs.readFileSync(file, 'utf8').trim()) || 0, at: fs.statSync(file).mtimeMs }; } catch { return { pid: 0, at: 0 }; } };
const leadFile = (alias, name) => path.join(project.PROJECTS, alias, name);

// Whether the number in lead.pid now belongs to a program that isn't this project's lead. Its claude session, and as
// the agent account the bridge, count as the lead whenever their command line can't be read.
function leadReused(alias, byPid) {
  const { pid, at } = readPid(leadFile(alias, 'lead.pid')), p = byPid.get(pid);
  if (!reused(p, at, 'lead', alias) || (p.cmd || '').includes(`${alias} lead`)) return false;
  if (!p.cmd && (isClaude(p) || /^powershell(\.exe)?$/i.test(p.name || ''))) return false;
  const loop = byPid.get(readPid(leadFile(alias, 'lead.loop')).pid);
  return !(loop && mayBe(loop, 'lead', alias));
}

// Who has the number in lead.pid: 'lead', 'other' (proven) or 'unknown' (Windows couldn't say). Windows is asked only
// when something looks wrong: `atelier lead` (lead.loop) lives as long as its session, and its number is dead.
export function leadIs(alias, list = listProcesses) {
  const loop = readPid(leadFile(alias, 'lead.loop')).pid;
  if (!loop || alive(loop)) return 'lead';
  try { return leadReused(alias, new Map(list().map(p => [p.pid, p]))) ? 'other' : 'lead'; } catch { return 'unknown'; }
}

// Clears those numbers, and nothing else: the scheduler's next pass then sees a dead runner or lead and does what it
// always does about one. Ends no process. Returns a line for each.
const QUIET_MS = 3 * 60_000; // as tick(): a runner's card is touched every minute
export function forgetReused(procs, { board = boardNow(), now = Date.now(), dryRun = false } = {}) {
  const byPid = new Map(procs.map(p => [p.pid, p])), out = [];
  const drop = file => { const was = readPid(file).pid; return () => { if (readPid(file).pid === was) fs.rmSync(file, { force: true }); }; };
  const say = (what, p, act) => { if (!dryRun) act(); out.push(`${what}: its number ${p.pid} now belongs to ${p.name || 'another program'}`); };
  for (const [id, m] of board) {
    const file = path.join(paths.runs, id, 'runner.lock'), lock = readPid(file), holder = byPid.get(lock.pid);
    const stale = reused(holder, lock.at, 'run', id);
    const pid = Number(m.pid) || 0, onCard = byPid.get(pid);
    // The scheduler may have copied the lock's number to the card with a fresh heartbeat, so the lock decides for both.
    // A card's own number is judged only when no real runner holds the lock (a long check stops the heartbeat).
    const gone = stale && pid === lock.pid
      || (stale || !holder) && now - Date.parse(m.heartbeat) > QUIET_MS && reused(onCard, Date.parse(m.heartbeat), 'run', id);
    // The card first: were this cut off between the two, the lock is still there to be judged next time.
    if (m.status === 'running' && gone) say(`runner of ${id} is gone`, onCard, () => cards.updateIf(id, c => c.status === 'running' && Number(c.pid) === pid && c.heartbeat === m.heartbeat, { pid: '' }));
    if (stale) say(`lock of ${id} was left behind`, holder, drop(file));
    // `atelier land` cut off part way: the task would show as being brought in for ever, and its lead never rotates.
    // Often the task has long been finished some other way, so its date stays.
    const lander = byPid.get(Number(m.landing_pid) || 0);
    if (m.landing && reused(lander, Date.parse(m.landing), 'land', id)) say(`landing of ${id} was cut off`, lander, () => cards.updateIf(id, c => c.landing === m.landing, { landing: '', landing_pid: '' }, { keepDate: true }));
  }
  for (const alias of project.list()) {
    if (leadReused(alias, byPid)) say(`lead of ${alias} is gone`, byPid.get(readPid(leadFile(alias, 'lead.pid')).pid), drop(leadFile(alias, 'lead.pid')));
  }
  return out;
}

// ---------- doing ----------
// One sweep. list() and kill(pid, { tree }) are injected in tests; the defaults list and end real processes.
// dryRun reports what it would end and changes nothing (no kill, no event, no memory).
export function sweep({ list = listProcesses, kill = killProcess, dryRun = false, now = Date.now(), board, lockHolder, emit, self = process.pid } = {}) {
  const procs = list();
  const known = readJson(stateFile(), {})?.known || {};
  const cardsNow = board || boardNow();
  let forgot = [];
  try { forgot = forgetReused(procs, { board: cardsNow, now, dryRun }); } catch { /* the next sweep looks again */ }
  const { targets, remember } = classify(procs, { board: cardsNow, lockHolder: lockHolder || defaultLockHolder, now, self, known });
  const ended = [], failed = [];
  for (const t of targets) {
    if (dryRun) continue;
    // A spared process inside the tree means no /T: end the rest one by one, deepest first.
    const steps = t.spared.length ? [...t.tree].reverse().map(pid => [pid, false]).concat([[t.pid, false]]) : [[t.pid, true]];
    let ok = true, error = '';
    for (const [pid, tree] of steps) { const r = kill(pid, { tree }) || {}; if (pid === t.pid && !r.ok) { ok = false; error = r.error || 'could not end it'; } }
    (ok ? ended : failed).push(error ? { ...t, error } : t);
  }
  if (!dryRun) {
    for (const t of ended) { delete remember[t.pid]; for (const pid of t.tree) delete remember[pid]; }
    writeJson(stateFile(), { at: new Date(now).toISOString(), known: remember });
    const lines = [...forgot, ...ended.map(t => `ended ${t.pid} ${t.name}: ${t.why}`), ...failed.map(t => `could not end ${t.pid} ${t.name} (${t.why}): ${t.error}`)];
    if (lines.length) writeLog(lines.map(l => `${new Date(now).toISOString()} ${l}`));
    if (ended.length) (emit || defaultEmit)(`closed ${ended.length} leftover helper${ended.length === 1 ? '' : 's'}`);
  }
  return { listed: procs.length, found: targets, ended, failed, forgot, dryRun };
}

// From tick: start a sweep in its own process, at most every PACE_MS. A throwaway ATELIER_HOME (tests, rehearsals)
// doesn't own this PC's processes, so it never sweeps unless the caller says so.
export function tickPass({ spawn = spawnSweep, now = Date.now(), force = false } = {}) {
  if (!force && !ownsMachine()) return false;
  const f = stampFile();
  let last = 0; try { last = fs.statSync(f).mtimeMs; } catch { /* never swept */ }
  if (now - last < PACE_MS) return false;
  fs.writeFileSync(f, String(now));
  spawn([]);
  return true;
}

export function ownsMachine() {
  const h = process.env.ATELIER_HOME;
  return !h || path.resolve(h).toLowerCase() === path.join(os.homedir(), '.atelier').toLowerCase();
}

// Plain lines for a sweep run by hand.
export function report(r) {
  const out = [`Looked at ${r.listed} programs.`];
  if (!r.found.length) out.push('Nothing left over.');
  for (const line of r.forgot) out.push(`${r.dryRun ? 'Would forget' : 'Forgot'}: ${line}`);
  for (const t of r.found) {
    const done = r.ended.includes(t) ? 'Ended' : r.failed.find(f => f.pid === t.pid) ? 'Could not end' : 'Would end';
    const fail = r.failed.find(f => f.pid === t.pid);
    out.push(`${done} ${t.name} ${t.pid}${t.tree.length ? ` and ${t.tree.length} under it` : ''}: ${t.why}${t.spared.length ? ` (sparing ${t.spared.length} protected)` : ''}${fail ? ` (${fail.error})` : ''}`);
  }
  return out;
}

// Start `node lib/reap.mjs` detached and hidden, through a short-lived hop like runner.spawnDetached, so ending
// whoever ran tick can't take the sweep down and no console window opens. args go to the script (['--dry-run']).
const SELF = fileURLToPath(import.meta.url);
export function spawnSweep(args = []) {
  if (AGENT) return 0;
  const out = fs.openSync(path.join(paths.runs, 'detached.log'), 'a');
  const hop = `const { spawn } = require('child_process'); const [exe, ...rest] = JSON.parse(process.argv[1]);
    spawn(exe, rest, { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref();`;
  const child = spawnChild(process.execPath, ['-e', hop, JSON.stringify([process.execPath, SELF, ...args])], { detached: true, windowsHide: true, stdio: ['ignore', out, out] });
  child.unref();
  fs.closeSync(out);
  return child.pid;
}

// ---------- the real lister and killer ----------
export function listProcesses() {
  if (process.platform !== 'win32') {
    const r = spawnSync('ps', ['-Ao', 'pid=,ppid=,etimes=,comm=,args='], { encoding: 'utf8' });
    const now = Date.now();
    return (r.stdout || '').split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
      .map(m => ({ pid: +m[1], ppid: +m[2], created: now - m[3] * 1000, name: path.basename(m[4]), cmd: m[5] }));
  }
  const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; @(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ p = [int]$_.ProcessId; pp = [int]$_.ParentProcessId; n = $_.Name; c = $_.CommandLine; t = $(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { '' }) } }) | ConvertTo-Json -Compress`;
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  if (r.status !== 0) throw new Error(`could not list programs: ${(r.stderr || r.error?.message || '').trim().split('\n')[0]}`);
  let rows = JSON.parse(r.stdout || '[]');
  if (!Array.isArray(rows)) rows = [rows];
  return rows.map(x => ({ pid: x.p, ppid: x.pp, name: x.n || '', cmd: x.c || '', created: Date.parse(x.t) || 0 }));
}

export function killProcess(pid, { tree = true } = {}) {
  if (process.platform !== 'win32') { try { process.kill(pid, 'SIGKILL'); return { ok: true }; } catch (e) { return { ok: false, error: e.code || e.message }; } }
  const r = spawnSync('taskkill', ['/PID', String(pid), ...(tree ? ['/T'] : []), '/F'], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  // Gone already counts as ended (128: not found).
  if (r.status === 0 || r.status === 128) return { ok: true };
  return { ok: false, error: /access is denied/i.test(r.stderr || '') ? 'Windows refused (another account\'s program)' : (r.stderr || r.stdout || '').trim().split(/\r?\n/)[0] || `taskkill exit ${r.status}` };
}

// ---------- defaults ----------
const boardNow = () => new Map(cards.all().map(c => [c.meta.id, c.meta]));
const defaultLockHolder = id => runnerPid(id);
const defaultEmit = msg => events.emit('atelier', 'reap', msg, { actor: 'atelier' });

function writeLog(lines) {
  const f = logFile();
  let old = [];
  try { old = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { /* first */ }
  const keep = old.concat(lines).slice(-300);
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, keep.join('\n') + '\n');
  renameRetry(tmp, f);
}

// Run as a script: `node lib/reap.mjs` sweeps now; `--dry-run` only lists what it would end.
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === SELF.toLowerCase()) {
  try { for (const line of report(sweep({ dryRun: process.argv.includes('--dry-run') }))) console.log(line); }
  catch (e) { console.error(`Leftover sweep failed: ${e.message}. It tries again in a few minutes.`); process.exitCode = 1; }
}
