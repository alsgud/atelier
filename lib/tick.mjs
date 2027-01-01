// The scheduler: reconcile dead runners, notice merged PRs, start queued work up to the parallel limit.
import * as models from './models.mjs';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { paths, config, readJson, writeJson, agentRoot } from './home.mjs';
import * as ingest from './ingest.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as limits from './limits.mjs';
import * as gitx from './git.mjs';
import * as project from './project.mjs';
import path from 'node:path';
import { alive, spawnDetached, runnerPid, takeLock, dropLock, switchPass } from './runner.mjs';
import * as inbox from './inbox.mjs';
import { auditRunning } from './auditor.mjs';
import * as budget from './budget.mjs';
import * as screen from './screen.mjs';
import { matches } from './guard.mjs';
import * as claudeApp from './claudeapp.mjs';
import * as idle from './idle.mjs';
import { landing } from './team.mjs';
import * as journal from './journal.mjs';
import * as agentcli from './agentcli.mjs';
import * as view from './view.mjs';
import * as chat from './chat.mjs';
import { AGENT } from './home.mjs';
import * as reap from './reap.mjs';
import * as leadNow from './lead-activity.mjs';
import * as leadChats from './lead-chats.mjs';
import * as asks from './asks.mjs';

// Whether `pid` is the `atelier lead <alias>` that keeps that lead running. Windows hands a dead process's number to
// the next one, so after a crash or a reboot the number a lead left behind can be anything. When the programs can't
// be listed, or a node's command line can't be read, the answer is yes: two leads for one project is the worse error.
export function isLeadProcess(alias, pid, list = reap.listProcesses) {
  let p;
  try { p = list().find(x => x.pid === pid); } catch { return true; }
  if (!p || !/^node(\.exe)?$/i.test(p.name || '')) return false;
  if (!p.cmd) return true;
  const a = reap.atelierSub(p);
  return !!a && a.sub === 'lead' && a.arg === alias;
}

// `start` launches a task's runner; `afterRead` runs once the board has been read (tests land a cancel there) and
// `beforeStart` just before queued tasks are looked at (tests land a switch-over there).
export function tick({ quiet = false, start = id => spawnDetached(['run', id]), afterRead = () => {}, beforeStart = () => {} } = {}) {
  // Agent code never schedules (docs/agent-account-design.md, section 2): home.mjs already sets ATELIER_NO_TICK in
  // agent mode, and this holds even if something calls tick() directly. HOME is the read-only view there.
  if (AGENT) return { skipped: 'agent mode: the owner side schedules' };
  if (!lock()) return { skipped: 'another tick is running' };
  try {
    const cfg = config();
    const changes = [];
    const list = cards.all();
    afterRead();
    // The list is minutes old by the later passes on a busy PC: every write below goes through cards.updateIf, which
    // looks at the card as it is now, so a cancel, a close or a stop made meanwhile stands.
    const is = status => now => now.status === status;
    const dead = now => now.status === 'running' && !alive(now.pid);

    for (const c of list) {
      const m = c.meta;
      const holder = m.status === 'running' && !alive(m.pid) ? runnerPid(m.id) : 0;
      if (holder) cards.updateIf(m.id, is('running'), { pid: holder });
      else if (m.status === 'running' && !alive(m.pid)) {
        const quietMin = (Date.now() - Date.parse(m.heartbeat || m.updated)) / 60_000;
        if (quietMin > 3 && resumeDeadOnce(m, changes)) { /* back in the queue; started below */ }
        else if (quietMin > 3 && cards.updateIf(m.id, dead, { status: 'stalled', reason: `runner died (no heartbeat for ${Math.round(quietMin)}m)`, pid: '' })) {
          events.emit(m.id, 'stalled', 'runner process is gone');
          changes.push(`${m.id} stalled: runner died`);
          m.status = 'stalled';
        }
      }
      if (m.status === 'paused') extendOnce(m, changes);
      // No PR (local-only repo): the task is done once its branch has been merged into base.
      // (review is only reached with commits ahead of base, so "is an ancestor" means merged)
      if (m.status === 'review' && !m.pr && m.branch && gitx.git(m.repo, 'merge-base', '--is-ancestor', m.branch, m.base).ok
        && cards.updateIf(m.id, is('review'), { status: 'done', reason: `merged into ${m.base}` })) {
        events.emit(m.id, 'done', `merged into ${m.base}`);
        changes.push(`${m.id} done: merged into ${m.base}`);
        m.status = 'done';
      }
      if (m.status === 'review' && m.pr) {
        const r = spawnSync('gh', ['pr', 'view', m.pr, '--json', 'state', '-q', '.state'], { encoding: 'utf8', windowsHide: true });
        const state = (r.stdout || '').trim();
        const status = state === 'MERGED' ? 'done' : 'failed';
        if ((state === 'MERGED' || state === 'CLOSED') && cards.updateIf(m.id, is('review'), { status, reason: `PR ${state.toLowerCase()}` })) {
          events.emit(m.id, status, `PR ${state.toLowerCase()}`);
          changes.push(`${m.id} ${status}: PR ${state.toLowerCase()}`);
          m.status = status;
        }
      }
    }

    // A task blocked on request cards, or made to come after other tasks, resumes once every one of them is done.
    // One that was cancelled or failed never will be: it stays waiting, and the lead is told once.
    for (const c of list) {
      if (!c.meta.waits_on) continue;
      let m;
      try { m = cards.load(c.meta.id).meta; } catch { continue; }
      // Queued by a path that doesn't check (an approval, say) while something it comes after isn't done.
      if (m.status === 'queued' && cards.heldBy(m).length) m = cards.queue(m.id, {}, is('queued'))?.meta || m;
      c.meta.status = m.status;
      if (!['needs-you', 'paused'].includes(m.status) || !m.waits_on || cards.stopped(m)) continue;
      const waits = cards.waitsOn(m);
      const ids = waits.map(w => w.id).join(', ');
      const lost = waits.filter(w => w.status === 'failed');
      const failed = lost.map(w => w.id).join(',');
      if (waits.every(w => w.status === 'done')) {
        if (!cards.updateIf(m.id, is(m.status), { status: 'queued', reason: '', waits_on: '', waits_told: '' })) continue;
        events.emit(m.id, 'queued', `requests ${ids} are done`);
        changes.push(`${m.id} requeued: requests ${ids} are done`);
        c.meta.status = 'queued';
      } else if (failed !== (m.waits_told || '') && cards.updateIf(m.id, is(m.status), { waits_told: failed }) && failed) {
        // Its own request was most likely declined, and the task may be half built: retrying would reopen the request
        // and cancelling would throw the work away (R-24). The lead carries it on instead.
        const own = lost.every(w => w.request);
        const gone = lost.filter(w => own || !w.request).map(w => w.id).join(', ');
        const why = own
          ? `still waiting: its request ${gone} was cancelled or failed, so this won't restart by itself. To carry on without it: atelier resume ${m.id}`
          : `still waiting: ${gone} was cancelled or failed, so this can't start by itself. Retry it, or cancel this task and add it again`;
        events.emit(m.id, 'needs-lead', why);
        changes.push(`${m.id} ${why}`);
      }
    }

    // Audits are a fixed line in a milestone's budget: by default the lead runs one at each milestone's
    // end (`atelier audit <alias> run --bg`), never automatically. Projects set to auditMode 'auto' keep the
    // old behaviour: build phase only, once new work has been merged since the last audit.
    for (const alias of project.list()) {
      if (project.tryLoad(alias)?.auditMode !== 'auto') continue;
      const p = project.tryLoad(alias);
      if (!p || project.nextPhase(p) !== 'build' || auditRunning(alias)) continue;
      const last = Date.parse(p.lastAudit?.at || 0);
      const merged = list.filter(c => c.meta.project === alias && c.meta.status === 'done' && Date.parse(c.meta.updated || 0) > last).length;
      if (merged >= 3 || (merged && Date.now() - last > 24 * 3600_000)) {
        spawnDetached(['audit', alias, 'run']);
        changes.push(`${alias}: audit started (${merged} task(s) merged since the last one)`);
      }
    }

    // GitHub sync runs as its own process (network can be slow; the dashboard calls tick in-process).
    const syncStamp = path.join(paths.runs, 'sync.stamp');
    const lastSync = fs.existsSync(syncStamp) ? fs.statSync(syncStamp).mtimeMs : 0;
    if (Date.now() - lastSync > 90_000) { fs.writeFileSync(syncStamp, String(Date.now())); spawnDetached(['sync']); }
    // Effectiveness history: one save a day, in its own process (it reads every card and log).
    const effStamp = path.join(paths.runs, 'effectiveness.stamp');
    if (!fs.existsSync(effStamp) || new Date(fs.statSync(effStamp).mtimeMs).toDateString() !== new Date().toDateString()) { fs.writeFileSync(effStamp, String(Date.now())); spawnDetached(['effectiveness', 'save']); }
    // Leftover helpers (orphan watches, stuck ticks, finished tasks' runners, agents a dead runner left) are closed
    // by a sweep in its own process every few minutes (lib/reap.mjs): listing them takes too long for the dashboard.
    try { reap.tickPass(); } catch { /* next pass */ }

    // Daily budgets: hold a project's queued work once it has spent its day; when there's room again
    // (a new day, or the owner raised it) tasks paused by the day limit go back in the queue.
    const day = new Map();
    const dayOf = a => { if (!day.has(a)) day.set(a, budget.today(a)); return day.get(a); };
    for (const c of list.filter(c => c.meta.project && c.meta.status === 'paused' && /^daily budget/.test(c.meta.reason || ''))) {
      if (dayOf(c.meta.project).over) continue;
      const saved = cards.queue(c.meta.id, {}, now => now.status === 'paused' && /^daily budget/.test(now.reason || ''));
      if (!saved) continue;
      c.meta.status = saved.meta.status;
      if (saved.meta.status === 'queued') changes.push(`${c.meta.id} requeued: ${c.meta.project} has daily budget again`);
    }
    for (const alias of project.list()) {
      const d = dayOf(alias), p = project.tryLoad(alias);
      if (!p) continue;
      const stamp = d.over ? new Date().toISOString().slice(0, 10) : '';
      // Warn the lead at 50% and 80% of the day, once each per day.
      const pct = d.limit ? d.spent / d.limit : 0;
      const level = pct >= 0.8 ? 80 : pct >= 0.5 ? 50 : 0;
      const today = new Date().toISOString().slice(0, 10);
      if (level && !d.over && (p.budgetWarn || '') < `${today}:${level}`) {
        events.emit(alias, 'budget-warn', `${level}% of today's budget used ($${d.spent} of $${d.limit}); ${level === 80 ? 'only finish what matters today' : 'start only work that matters today'}`);
        p.budgetWarn = `${today}:${level}`; project.save(p);
      }
      if ((p.budgetHit || '') !== stamp) {
        if (stamp) events.emit(alias, 'budget-day', `spent $${d.spent} of today's $${d.limit}: holding new work until tomorrow or until you raise the limit`);
        p.budgetHit = stamp; project.save(p);
      }
    }

    try { screen.watch(); } catch { /* best effort */ }
    // A switch-over waiting for running tasks is finished first, if the last one's runner died and left nobody to do
    // it, so that the copy below is published in the same pass, before anything starts as the account.
    if (cfg.agentAccountPending) {
      try { switchPass(); if (!config().agentAccountPending) changes.push('agents now run as their own account'); } catch (e) { changes.push(`could not switch the agents' account: ${e.message}`); }
    }
    // Read again: this pass may be minutes old, and the switch may have gone through since it began.
    const agents = config();
    // Drops no parent took in (its runner died, or the agent left something running that wrote late), at most once a
    // minute, before the view below so it shows them. Off with no agent side (design section 2).
    try {
      const root = agentRoot(agents), stamp = path.join(paths.runs, 'ingest.stamp');
      if (root && !(fs.existsSync(stamp) && Date.now() - fs.statSync(stamp).mtimeMs < 60_000)) {
        fs.writeFileSync(stamp, String(Date.now()));
        const taken = ingest.sweep(root).length;
        if (taken) changes.push(`took in ${taken} item(s) agents had sent`);
      }
    } catch (e) { changes.push(`could not take in what agents sent: ${e.message}`); }
    // The agent account's CLI copy follows main within a minute (lib/agentcli.mjs). Off until agentAccount is set.
    // Old copies are pruned here too (the design put that in tidy; it is one readdir, and tidy is another role's).
    try { if (agentcli.tickPublish(agents, changes)?.published) changes.push('published the agents\' copy of the Atelier CLI'); } catch (e) { changes.push(`could not publish the agents' CLI copy: ${e.message}`); }
    try { const gone = agentcli.tickPrune(agents); if (gone.length) changes.push(`removed ${gone.length} old copy(ies) of the agents' CLI`); } catch { /* next pass */ }
    // The agents' read-only snapshot of the board (lib/view.mjs), refreshed each tick as well as after each ingest,
    // so a change the owner made in the dashboard reaches them within a minute. Off until agentAccount is set.
    if (agents.agentAccount) { try { view.publish(view.defaultDir(agents)); } catch (e) { changes.push(`could not refresh the agents' view: ${e.message}`); } }

    // While the plan is held (Atelier's own pacing line, the same one that holds queued tasks below), no lead is
    // reopened, ended or restarted: each of the three lead passes leaves it be until the hold lifts.
    const pacedUntil = limits.waitUntil();
    const planUntil = pacedUntil * 1000;
    // Listing Windows' programs is slow: the passes share one listing, made only if a lead looks wrong (reap.leadIs).
    let asked;
    const programs = () => {
      asked ||= (() => { try { return { procs: reap.listProcesses() }; } catch (error) { return { error }; } })();
      if (asked.error) throw asked.error;
      return asked.procs;
    };
    endUnopenedLeads(changes, { list: programs });
    superviseLeads(changes, { planUntil, list: programs });
    wakeIdleLeads(changes, { planUntil, list: programs });
    restartErroredLeads(changes, { planUntil, list: programs });
    rotateLeads(changes, { planUntil, list: programs });
    // An ended lead's chat must not stay in the Claude app twice (C-60). Its own loop does this as it ends.
    try { leadChats.sweep(); } catch { /* next pass */ }
    try { idle.pass(changes); } catch { /* next pass */ }
    try { journal.pass(); } catch { /* next pass */ }
    try { if (claudeApp.check()?.stuck) changes.push('the Claude app is stuck mid-update; the Inbox offers to restart it'); } catch { /* the owner's app, not ours to fail on */ }

    // Nothing new starts while the agents' sign-in is expired or a switch-over to their account waits (step 9). The
    // runner puts a held start back in the queue, so spawning here would only respawn it every minute.
    beforeStart();
    let running = list.filter(c => c.meta.status === 'running').length;
    const queued = list.filter(c => c.meta.status === 'queued' && (c.meta.where || 'local') === 'local');
    // Nor in a pass that saw the switch go through after its own publish (a runner finishing it): the agents' copy may
    // be older than the switch, and a copy from before the relay refuses every start. The next pass publishes first.
    const late = !agents.agentAccount && !!config().agentAccount;
    const held = !queued.length ? '' : inbox.agentHold() || (late ? 'agents have just moved to their own account; tasks start at the next pass' : '');
    if (held) {
      changes.push(held);
    } else if (pacedUntil && queued.length) {
      changes.push(`holding ${queued.length} queued: plan window nearly full until ${new Date(pacedUntil * 1000).toLocaleTimeString()}`);
    } else {
      // Each project has its own slots (perProject), so one project's long queue never holds up another's;
      // maxParallel is only the machine-wide cap. Projects take turns: one queued task from each in rotation.
      const busy = new Map();
      for (const c of list) if (c.meta.status === 'running') busy.set(c.meta.project || '', (busy.get(c.meta.project || '') || 0) + 1);
      const lanes = new Map();
      for (const c of queued) { const k = c.meta.project || ''; if (!lanes.has(k)) lanes.set(k, []); lanes.get(k).push(c); }
      const turns = [];
      for (let i = 0; turns.length < queued.length; i++) for (const lane of lanes.values()) if (lane[i]) turns.push(lane[i]);
      for (const c of turns) {
        if (running >= cfg.maxParallel) break;
        const k = c.meta.project || '';
        if ((busy.get(k) || 0) >= (k ? project.slots(k, cfg) : cfg.perProject || 2)) continue;
        if (c.meta.project && dayOf(c.meta.project).over) continue;
        if (c.meta.project && project.tryLoad(c.meta.project)?.closed) continue; // a closed project starts nothing
        // One writer per area: hold a task while another running task could touch the same files.
        const clash = list.find(o => o.meta.status === 'running' && o.meta.project && o.meta.project === c.meta.project && overlaps(o.meta, c.meta));
        if (clash) { changes.push(`${c.meta.id} held: its files overlap running task ${clash.meta.id}`); continue; }
        // This pass's list can be minutes old on a busy PC: go by the card as it is now.
        const fresh = cards.load(c.meta.id).meta;
        if (fresh.status !== 'queued' || cards.heldBy(fresh).length) continue;
        const holder = runnerPid(c.meta.id);
        const pid = holder || start(c.meta.id);
        // Mark it right away so a second tick can't start it twice. A runner finding its card cancelled meanwhile exits.
        if (!cards.updateIf(c.meta.id, is('queued'), { status: 'running', pid, heartbeat: new Date().toISOString(), reason: '', waits_on: '', waits_told: '' })) continue;
        changes.push(holder ? `${c.meta.id} is still running (runner ${holder}); not started again` : `${c.meta.id} started (${c.meta.title})`);
        c.meta.status = 'running'; // so the overlap check above sees it for the rest of this pass
        running++;
        busy.set(k, (busy.get(k) || 0) + 1);
      }
    }
    if (!quiet) for (const line of changes) console.log(line);
    return { changes, running };
  } finally {
    unlock();
  }
}

// Two stops that fix themselves, so the lead isn't woken to type the obvious command (round 6 efficiency, E3 #9).
// Why: in two weeks of December 2026 leads were woken for 85 stalls and 126 budget or iteration pauses, and
// extended 104 of those pauses (atelier/research/usage-waste-2026-12.md, row 9). Each wake is a full lead turn.
//  - A runner that died (the PC restarted, a crash): the task goes back in the queue once, with no `stalled` line.
//    If its runner dies again within 12 hours it stalls and the lead hears, as before.
//  - A task that used all its iterations while its check passes and its last iteration still committed work is
//    nearly there: it gets one more iteration, once in its life. If it pauses again the lead decides, as before.
// Both leave a line in the event log (`queued`, `extended`) that wakes nobody. The runner has already written
// `needs-lead` for the pause by the time this runs; the watch and wakeIdleLeads skip it once the task has moved on
// (lead-activity.mjs settled()).
// To turn both off: "selfHeal": false in ~/.atelier/config.json.
const RESUME_AGAIN_AFTER = 12 * 3600_000, FRESH_PAUSE = 10 * 60_000;
export function resumeDeadOnce(m, changes = []) {
  if (config().selfHeal === false) return false;
  if (Date.now() - Date.parse(m.auto_resumed || 0) < RESUME_AGAIN_AFTER) return false;
  // Only if nothing has happened to it since `m` was read (cards.updateIf).
  const saved = cards.queue(m.id, { pid: '', auto_resumed: new Date().toISOString() }, now => now.status === m.status);
  if (!saved) return false;
  if (saved.meta.status === 'queued') {
    events.emit(m.id, 'queued', 'its runner had died; started again by itself (once)');
    changes.push(`${m.id} requeued: its runner had died`);
  }
  m.status = saved.meta.status;
  return true;
}
export function extendOnce(m, changes = []) {
  if (config().selfHeal === false || m.auto_extended) return false;
  if (!/^for the lead: used all \d+ iterations; check pass\b/.test(m.reason || '')) return false;
  // Only a pause that has just happened. One the lead has already seen and left paused is its decision, and the
  // tasks that were sitting paused when this rule arrived must not all start up again.
  if (!(Date.now() - Date.parse(m.updated || 0) < FRESH_PAUSE)) return false;
  // Still committing: the branch's newest commit was made during its last iteration. No answer from git, no extension.
  const tip = m.repo && m.branch ? gitx.git(m.repo, 'log', '-1', '--format=%ct', m.branch, '--') : null;
  const started = Date.parse(m.iter_started || '');
  if (!tip?.ok || !started || !(Number(tip.out) * 1000 >= started - 1000)) return false;
  const iterations = Number(m.iterations) + 1;
  const saved = cards.queue(m.id, { iterations, auto_extended: new Date().toISOString() }, now => now.status === m.status && now.reason === m.reason);
  if (!saved) return false;
  events.emit(m.id, 'extended', `${iterations} iterations: one more by itself, since its check passes and its last iteration still committed work`);
  changes.push(`${m.id} extended by one iteration: check passes and it was still committing`);
  m.status = saved.meta.status;
  return true;
}

// Two tasks could collide if their file scopes overlap. Without explicit files, tasks in the same role
// share that role's whole ownership, so they're treated as overlapping.
// With files, they overlap when a file in the repo (on the branch they start from) matches both scopes, or a path
// one names outright falls in the other's. Comparing only the text before the first wildcard made nearly every
// pair clash ("tests/test_*tts*.py" against "tests/test_starter*.py"), so a project ran one task at a time (14 Nov).
export function overlaps(a, b) {
  const fa = String(a.files || '').split(',').map(s => s.trim()).filter(Boolean);
  const fb = String(b.files || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!fa.length || !fb.length) return (a.role || 'builder') === (b.role || 'builder') || a.role === 'builder' || b.role === 'builder';
  const plain = g => !/[*?[{]/.test(g);
  if (fa.some(x => fb.some(y => x === y || (plain(x) && matches(x, y)) || (plain(y) && matches(y, x))))) return true;
  const tree = repoFiles(a.repo || b.repo, a.base || b.base);
  if (!tree) return fa.some(x => fb.some(y => sameStart(x, y))); // no tree to look at: the cautious answer
  return tree.some(f => fa.some(x => matches(f, x)) && fb.some(y => matches(f, y)));
}

// Without the repo's files, two scopes may collide unless some path segment rules it out.
function sameStart(x, y) {
  const sx = x.split('/'), sy = y.split('/');
  for (let i = 0; i < Math.min(sx.length, sy.length); i++) {
    if (sx[i] === '**' || sy[i] === '**') return true;
    if (!segmentsMeet(sx[i], sy[i])) return false;
  }
  return true;
}
function segmentsMeet(p, q) {
  const head = s => s.split(/[*?[{]/)[0], tail = s => s.split(/[*?\]}]/).at(-1);
  const [hp, hq, tp, tq] = [head(p), head(q), tail(p), tail(q)];
  return (hp.startsWith(hq) || hq.startsWith(hp)) && (tp.endsWith(tq) || tq.endsWith(tp));
}

const trees = new Map(); // repo@base -> { at, files }
function repoFiles(repo, base) {
  if (!repo) return null;
  const key = `${repo}@${base || 'HEAD'}`, hit = trees.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.files;
  const r = spawnSync('git', ['-C', repo, 'ls-tree', '-r', '--name-only', base || 'HEAD'], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const files = r.status === 0 ? r.stdout.split('\n').filter(Boolean) : null;
  trees.set(key, { at: Date.now(), files });
  return files;
}

// A lead waits quietly while the owner's plan is out. 21 Dec: the voice-assistant lead stopped on "You've hit your
// weekly limit · resets 2am" and was restarted into the same error 21 times in six hours (three an hour, the cap),
// because none of the lead passes below looked at the plan. Two things hold a lead now:
//  - planUntil: Atelier's own pacing line (limits.waitUntil), worked out once per tick and passed in;
//  - lead.held-until in the project's folder: Claude's own "hit your limit" error with its reset time, written by
//    restartErroredLeads when it finds that error at the end of the lead's transcript.
// The file also remembers that the owner has been told, so a hold is one quiet event, not one a minute.
const holdFile = dir => path.join(dir, 'lead.held-until');
function holdOf(dir) {
  const h = readJson(holdFile(dir), null);
  if (h && !(h.until > Date.now())) fs.rmSync(holdFile(dir), { force: true });
  return h?.until > Date.now() ? h : null;
}
// Until when this project's lead is left alone (epoch ms), or 0.
function heldUntil(dir, planUntil = 0) {
  const h = holdOf(dir);
  return Math.max(planUntil > Date.now() ? planUntil : 0, h?.why === 'limit' ? h.until : 0);
}
// Records a hold and tells the owner once. A pacing hold is only a note that they've been told (the line moves,
// and the owner can switch pacing off, so it's read fresh each tick); a limit hold is what the passes go by.
function hold(alias, until, why) {
  const dir = project.dir(alias), had = holdOf(dir);
  if (had && (why === 'pace' || (had.why === 'limit' && had.until >= until))) return;
  writeJson(holdFile(dir), { until, why, at: new Date().toISOString() });
  if (had) return;
  const when = new Date(until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  events.emit(alias, 'lead', `lead paused until ${when}: ${why === 'limit' ? 'your plan is used up' : 'Atelier is holding work so your plan lasts'}. It starts again by itself`);
}

// Lead supervisor: a lead the owner started stays up. If its session ends for any other reason (the
// Claude app closing, a crash), start it fresh from its files, at most 3 times an hour.
export function superviseLeads(changes = [], { planUntil = 0, start = alias => spawnDetached(['lead', alias]), list } = {}) {
  for (const alias of project.list()) {
    const dir = project.dir(alias);
    if (!fs.existsSync(path.join(dir, 'lead.wanted')) || fs.existsSync(path.join(dir, 'lead.stop'))) continue;
    const pid = Number((fs.existsSync(path.join(dir, 'lead.pid')) && fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim()) || 0);
    if (pid && alive(pid) && reap.leadIs(alias, list) !== 'other') continue;
    if (leadGivenUp(alias)) continue; // it can't open as things are, and the owner has been told
    const until = heldUntil(dir, planUntil);
    if (until) { hold(alias, until, holdOf(dir)?.why === 'limit' ? 'limit' : 'pace'); continue; }
    const logFile = path.join(dir, 'lead-restarts.json');
    let log = []; try { log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch { /* none yet */ }
    log = log.filter(t => Date.now() - Date.parse(t) < 3600_000);
    if (log.length >= 3) { if (log.length === 3) { events.emit(alias, 'lead', 'lead keeps stopping (3 restarts this hour); waiting for the owner'); log.push(new Date().toISOString()); fs.writeFileSync(logFile, JSON.stringify(log)); } continue; }
    log.push(new Date().toISOString());
    fs.writeFileSync(logFile, JSON.stringify(log));
    fs.rmSync(holdFile(dir), { force: true }); // a pacing note left from a hold that lifted early
    start(alias);
    events.emit(alias, 'lead', 'lead session had stopped; started it again fresh from its files');
    changes.push(`${alias}: lead restarted`);
  }
}

// ---------- did the lead's session open? ----------
// If a project's lead never opens its Claude session, the owner hears so once, in the Inbox, and Atelier stops trying
// until something changes.
// Why: on 2 January 2027, under the agents' own Windows account, tuesday-opt-visual's lead sat on Claude's "Trust this
// repository?" question in a console nobody can see. Its process lived, so everything here took it for a working
// lead: the supervisor left it up, the wake-up pass skipped it (it had no transcript to judge by), a new start said
// "already running", and the owner's messages went unanswered for as long as it was left.
//
// Two small files in the project's folder:
//   lead-session.json   the session `atelier lead` started last: when, and whether as the agents' account
//   lead-unopened.json  that session was given up on, and under which account setting. The supervisor starts no new
//                       one while it stands. The next `atelier lead` (the owner's Start button) clears it, and so does
//                       switching the agents' account on or off, which may well be the cure.
const sessionFile = (alias, name) => path.join(project.PROJECTS, alias, name);
const accountNow = () => config().agentAccount || '';

// A start takes 20 s, and has passed a minute on a busy PC.
export const LEAD_OPENS_WITHIN = 5 * 60_000;
export const LEAD_NOT_OPENED = 'The lead didn’t open, so it can’t answer you';
export const LEAD_NOT_TRUSTED = 'The lead can’t start until you trust the project folder';
export const LEAD_WAITS_FOR_TRUST = 'The lead is waiting for you to trust the project folder'; // its own window shows the question

// Just before the session starts. Returns the time everything of this session is newer than.
export function leadBegan(alias, { agent = false, cwd = '', root = '' } = {}) {
  const at = Date.now();
  writeJson(sessionFile(alias, 'lead-session.json'), { at, agent, cwd, root });
  fs.rmSync(sessionFile(alias, 'lead-unopened.json'), { force: true });
  return at;
}

export const leadSession = alias => readJson(sessionFile(alias, 'lead-session.json'), null);

// A session writes its transcript as it opens, before its first answer. As the agents' account it is looked for where
// Claude keeps it; the owner's own lead has its path recorded by its SessionStart hook.
export function leadOpened(alias, s = leadSession(alias)) {
  if (!s) return true; // started by an older Atelier: nothing to judge by
  if (s.agent) return !!agentcli.leadTranscript(s.cwd, s.root, s.at);
  return (fs.statSync(sessionFile(alias, 'lead-transcript.txt'), { throwIfNoEntry: false })?.mtimeMs || 0) >= s.at;
}

// The Inbox item, unless the same one is still unread.
export function tellOwnerOfLead(alias, title, body) {
  if (asks.all(alias).some(a => a.title === title && a.status === 'unread')) return;
  asks.ask(alias, { kind: 'update', separate: true, title, body });
}

// The lead stays off: told once, and not started again by Atelier (leadGivenUp).
export function giveUpLead(alias, title, body) {
  writeJson(sessionFile(alias, 'lead-unopened.json'), { at: new Date().toISOString(), account: accountNow() });
  tellOwnerOfLead(alias, title, body);
}
export function leadGivenUp(alias) {
  const g = readJson(sessionFile(alias, 'lead-unopened.json'), null);
  return !!g && g.account === accountNow();
}

const clockOf = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const projectName = alias => project.tryLoad(alias)?.name || alias;
const TRY_AGAIN = 'Next step: open the project and press “Start the lead”. If you get this message again, choose “Run agents as you again” in Settings, and the lead starts as you.';

export const leadNeverOpened = (alias, s) => s.agent
  ? `Atelier started the ${projectName(alias)} lead at ${clockOf(s.at)} under the agents’ own Windows account, but its Claude session never opened. Atelier has closed it and won’t keep trying. Your messages to it are kept, and it reads them when it starts.\n\n${TRY_AGAIN}`
  : `Atelier started the ${projectName(alias)} lead at ${clockOf(s.at)}, but its Claude session hasn’t opened yet, so it isn’t reading your messages. They are kept.\n\nNext step: open the project and press “Restart the lead”.`;
export const leadCouldntStart = (alias, why) =>
  `The ${projectName(alias)} lead couldn’t start under the agents’ own Windows account, and Atelier won’t keep trying. Your messages to it are kept, and it reads them when it starts. What went wrong: ${String(why).slice(0, 600)}\n\n${TRY_AGAIN}`;
export const leadNotTrusted = (alias, repo) =>
  `Agents may only work in projects you trust yourself, and you haven’t told Claude yet that you trust ${projectName(alias)}. So its lead wasn’t started.\n\nNext step: on your PC, open a terminal in ${repo}, type claude, and choose “Yes, I trust this repository”. Then open the project here and press “Start the lead”. You only do this once per project.`;

// Whether the owner has told Claude they trust this folder. Whether to trust one is the owner's call, so Atelier only
// reads their answer. `unsure`: what to say when it can't be read.
export function folderTrusted(dir, unsure = true) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude.json'), 'utf8'));
    const want = path.resolve(dir).replace(/\\/g, '/').toLowerCase();
    return Object.entries(j.projects || {}).some(([k, v]) => k.replace(/\\/g, '/').toLowerCase() === want && v?.hasTrustDialogAccepted === true);
  } catch { return unsure; }
}

// A lead whose Claude session never opened. The owner is told once. As the agents' account it waits
// on something in a console nobody can see, so it is also ended: its slot is free for the next start, and the
// supervisor above leaves it be. The owner's own lead is left running: its window can be looked at, and it may be them
// who are still to answer.
export function endUnopenedLeads(changes = [], { list, now = Date.now() } = {}) {
  for (const alias of project.list()) {
    const dir = project.dir(alias);
    if (!fs.existsSync(path.join(dir, 'lead.wanted')) || fs.existsSync(path.join(dir, 'lead.stop'))) continue;
    const s = leadSession(alias);
    if (!s || s.told || now - s.at < LEAD_OPENS_WITHIN) continue;
    const pid = Number((fs.existsSync(path.join(dir, 'lead.pid')) && fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim()) || 0);
    if (!pid || !alive(pid) || leadOpened(alias, s)) continue;
    if (reap.leadIs(alias, list) !== 'lead') continue; // never end a program that may not be the lead
    writeJson(path.join(dir, 'lead-session.json'), { ...s, told: true });
    if (!s.agent) {
      // Its trust question has an Inbox item of its own.
      if (!asks.all(alias).some(a => a.title === LEAD_WAITS_FOR_TRUST && a.status === 'unread')) tellOwnerOfLead(alias, LEAD_NOT_OPENED, leadNeverOpened(alias, s));
      continue;
    }
    // Before it ends: its loop starts a session again on lead.restart, and the supervisor on the next pass.
    fs.rmSync(path.join(dir, 'lead.restart'), { force: true });
    giveUpLead(alias, LEAD_NOT_OPENED, leadNeverOpened(alias, s));
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    else try { process.kill(pid); } catch { /* already gone */ }
    events.emit(alias, 'lead', 'lead never opened its session; ended it and told the owner');
    changes.push(`${alias}: lead never opened, ended`);
  }
}

// Lead wake-up. A lead hears news only through its watch, and a watch can die while the lead sits idle between
// turns (its Monitor expired, or the shell around it closed). The news then waits forever. So when something the
// lead must act on has waited 10 minutes and the lead's session hasn't written a word since it arrived, end that
// session: the supervisor above starts it fresh on the next tick, and a fresh lead reads its board first.
const NEEDS_LEAD = new Set(['done', 'review', 'needs-you', 'stalled', 'failed', 'requested', 'finding-to-lead', 'needs-lead',
  'gate', 'charter', 'criterion-approve', 'criterion-accept', 'criterion-reject', 'approved', 'answered', 'finding-confirmed',
  'ruling', 'autonomy', 'ask-answered', 'owner-note', 'owner-chat', 'checklist-approved', 'checklist-declined', 'checklist-judged',
  'run-change-decided']);
const WAKE_AFTER = 10 * 60_000;

export function wakeIdleLeads(changes = [], { planUntil = 0, list } = {}) {
  let recent = null;
  for (const alias of project.list()) {
    const dir = project.dir(alias);
    if (!fs.existsSync(path.join(dir, 'lead.wanted')) || fs.existsSync(path.join(dir, 'lead.stop'))) continue;
    const pid = Number((fs.existsSync(path.join(dir, 'lead.pid')) && fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim()) || 0);
    if (!pid || !alive(pid)) continue;
    if (heldUntil(dir, planUntil)) continue; // a fresh session could do nothing with the news while the plan is out
    const spoke = lastWord(alias);
    if (!spoke) continue;
    recent ||= events.read({ sinceMin: 24 * 60 });
    const waiting = newsFor(alias, recent, spoke).filter(e => Date.now() - Date.parse(e.ts) > WAKE_AFTER);
    if (!waiting.length) continue;
    const logFile = path.join(dir, 'lead-restarts.json');
    let log = []; try { log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch { /* none yet */ }
    if (log.filter(t => Date.now() - Date.parse(t) < 3600_000).length >= 3) continue;
    if (reap.leadIs(alias, list) !== 'lead') continue; // never end a program that may not be the lead
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    else try { process.kill(pid); } catch { /* already gone */ }
    const e = waiting[0];
    events.emit(alias, 'lead', `lead had stopped listening (${e.id} ${e.type} waited ${Math.round((Date.now() - Date.parse(e.ts)) / 60000)} min); restarting it fresh`);
    changes.push(`${alias}: idle lead woken`);
  }
}

// What the lead must act on that arrived after it last wrote (epoch ms), from `recent` events. News its watch never
// wakes it for (the task has moved on, lead-activity.mjs settled()) doesn't count.
function newsFor(alias, recent, spoke) {
  const all = cards.all();
  const owner = new Map(all.map(c => [c.meta.id, c.meta.project]));
  const status = new Map(all.map(c => [c.meta.id, c.meta.status]));
  return recent.filter(e => NEEDS_LEAD.has(e.type) && (e.id === alias || owner.get(e.id) === alias)
    && Date.parse(e.ts) > spoke && !leadNow.settled(e, status.get(e.id)));
}

// Lead rotation: a lead lives in one long session that its watch wakes, and every turn re-reads all of it. In two
// weeks of December 2026, turns over 200k tokens cost $716 of the lead's spend, and 62 turns that rebuilt a cold
// cache (a big session resumed after over an hour quiet) about $190, while a fresh start reads about 53k
// (atelier/research/usage-waste-2026-12.md, row 5). So, between turns, the lead is restarted fresh from its files
// through the same path as the dashboard's "restart lead" (lead.restart, then end the session):
//  - when its session has passed leadRotateTokens (default 200,000), once it has been quiet a couple of minutes;
//  - when news is waiting after it has been quiet over leadRotateIdleMin (default 60) and its session is big enough
//    for the cold re-read to cost more than a fresh start (over half of leadRotateTokens). Team news is held a few
//    minutes by the watch, so the tick gets in first; an owner decision wakes the lead at once and isn't caught.
// A lead quiet for hours with no news is left alone: rotating it would only buy a start-up turn every hour.
// Not while it is busy, held for the plan, just woken by its watch (that news is in the session, not on file yet),
// or past the 3 restarts an hour all lead restarts share. News isn't lost: the dead watch's place in the events is
// kept before any news it held, and the fresh lead's first watch prints it.
// Work is another matter, since ending the session ends everything it started. So it also waits while one of the
// project's tasks is landing (no time limit: a landing cut off part way is never reported), and while a sub-agent or
// background command of the lead's is still open (lead-activity.mjs openWork). One open longer than
// leadRotateWaitMin (default 60) stops counting, so a helper that never ends can't switch rotation off for good.
// To turn it off: "leadRotateTokens": 0 and/or "leadRotateIdleMin": 0 in ~/.atelier/config.json.
// Nor within half an hour of the owner writing to it, in its session or in the dashboard (lib/chat.mjs): two quiet
// minutes there are the owner reading or typing, and ending the session would lose the conversation.
const ROTATE_QUIET = 2 * 60_000;
const OWNER_CHAT = 30 * 60_000;
export function rotateLeads(changes = [], { planUntil = 0, list } = {}) {
  const cfg = config();
  const tokens = typeof cfg.leadRotateTokens === 'number' && cfg.leadRotateTokens >= 0 ? cfg.leadRotateTokens : 200_000;
  const idleMin = typeof cfg.leadRotateIdleMin === 'number' && cfg.leadRotateIdleMin >= 0 ? cfg.leadRotateIdleMin : 60;
  if (!tokens) return;
  const waitMin = typeof cfg.leadRotateWaitMin === 'number' && cfg.leadRotateWaitMin >= 0 ? cfg.leadRotateWaitMin : 60;
  let recent = null;
  for (const alias of project.list()) {
    const dir = project.dir(alias);
    if (!fs.existsSync(path.join(dir, 'lead.wanted')) || fs.existsSync(path.join(dir, 'lead.stop')) || fs.existsSync(path.join(dir, 'lead.restart'))) continue;
    const pid = Number((fs.existsSync(path.join(dir, 'lead.pid')) && fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim()) || 0);
    if (!pid || !alive(pid)) continue;
    if (heldUntil(dir, planUntil)) continue;
    const spoke = lastWord(alias);
    if (!spoke || Date.now() - spoke < ROTATE_QUIET) continue;
    let file = '';
    try { file = fs.readFileSync(path.join(dir, 'lead-transcript.txt'), 'utf8').trim(); } catch { continue; }
    const now = leadNow.leadActivity(file);
    if (!now || now.busy) continue;
    if (readJson(path.join(dir, 'watch-woke.json'), {}).at >= spoke) continue; // its watch has just handed it news
    const size = leadNow.contextTokens(file);
    let why = '';
    if (size > tokens) why = `its session had grown to ${Math.round(size / 1000)}k tokens`;
    else if (idleMin && size > tokens / 2 && Date.now() - spoke > idleMin * 60_000) {
      recent ||= events.read({ sinceMin: 24 * 60 });
      const news = newsFor(alias, recent, spoke);
      if (news.length) why = `news (${news[0].id} ${news[0].type}) came after ${Math.round((Date.now() - spoke) / 60_000)} min quiet, and re-reading its ${Math.round(size / 1000)}k-token session cold costs more than a fresh start`;
    }
    if (!why) continue;
    // The owner is talking with it, in its session or in the dashboard's conversation.
    if (Date.now() - Math.max(leadNow.ownerSpokeAt(file), chat.ownerAt(alias)) < OWNER_CHAT) continue;
    if (landing(cards.all().map(c => c.meta).filter(m => m.project === alias))) continue;
    if (waitMin && leadNow.openWork(file, Date.now() - waitMin * 60_000).length) continue;
    const logFile = path.join(dir, 'lead-restarts.json');
    let log = []; try { log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch { /* none yet */ }
    log = log.filter(t => Date.now() - Date.parse(t) < 3600_000);
    if (log.length >= 3) continue;
    if (reap.leadIs(alias, list) !== 'lead') continue; // never end a program that may not be the lead
    log.push(new Date().toISOString());
    fs.writeFileSync(logFile, JSON.stringify(log));
    fs.writeFileSync(path.join(dir, 'lead.restart'), '1');
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    else try { process.kill(pid); } catch { /* already gone */ }
    events.emit(alias, 'lead', `lead restarted fresh between turns: ${why}`);
    changes.push(`${alias}: lead rotated to a fresh session`);
  }
}

// A lead whose session stopped on an API error (the PC lost its internet, Claude was down): the process lives on,
// but it does nothing and drops out of the Claude app. Once Claude can be reached again, restart it fresh in place.
// It's left alone for a few minutes first, since Claude Code retries on its own.
const ERROR_SETTLE = 3 * 60_000;
export function restartErroredLeads(changes = [], { reachable = claudeReachable, planUntil = 0, list } = {}) {
  let online = null;
  for (const alias of project.list()) {
    const dir = project.dir(alias);
    if (!fs.existsSync(path.join(dir, 'lead.wanted')) || fs.existsSync(path.join(dir, 'lead.stop'))) continue;
    const pid = Number((fs.existsSync(path.join(dir, 'lead.pid')) && fs.readFileSync(path.join(dir, 'lead.pid'), 'utf8').trim()) || 0);
    if (!pid || !alive(pid)) continue;
    if (heldUntil(dir, planUntil)) continue;
    const err = lastError(alias);
    if (!err) continue;
    // The error is Claude saying the plan is used up. A model with a stand-in ("hit your Fable limit") is restarted
    // onto it below; anything else (the week, the 5 hours, a model with no stand-in) can only wait for its reset,
    // counted from when the error was written, so once that has passed the lead gets its one ordinary restart.
    const outOfModel = models.noteLimit(err.text, { now: err.at });
    const resets = outOfModel ? 0 : limits.planLimit(err.text, { now: err.at });
    if (resets > Date.now()) { hold(alias, resets, 'limit'); continue; }
    if (Date.now() - err.at < ERROR_SETTLE) continue;
    if ((online ??= reachable()) === false) continue;
    const logFile = path.join(dir, 'lead-restarts.json');
    let log = []; try { log = JSON.parse(fs.readFileSync(logFile, 'utf8')); } catch { /* none yet */ }
    log = log.filter(t => Date.now() - Date.parse(t) < 3600_000);
    // Its model's own allowance ran out: a restart moves it to the stand-in, so the hourly cap doesn't apply,
    // unless the stand-in is used up as well and the restart would only meet the same error.
    if (log.length >= 3 && !(outOfModel && models.standInReady(outOfModel))) continue;
    if (reap.leadIs(alias, list) !== 'lead') continue; // never end a program that may not be the lead
    log.push(new Date().toISOString());
    fs.writeFileSync(logFile, JSON.stringify(log));
    // The restart flag makes the lead's own loop (atelier lead) start a fresh session straight away.
    fs.writeFileSync(path.join(dir, 'lead.restart'), '1');
    fs.rmSync(holdFile(dir), { force: true });
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    else try { process.kill(pid); } catch { /* already gone */ }
    events.emit(alias, 'lead', outOfModel ? `lead's model ran out (${err.text.slice(0, 80)}); restarting it on ${project.leadModel(alias)}` : `lead had stopped on an error (${err.text.slice(0, 120)}); restarting it fresh`);
    changes.push(`${alias}: lead restarted after an API error`);
  }
}

// The lead's session ended its last turn on an API error: the last message in its transcript is Claude Code's
// synthetic error message (isApiErrorMessage), with nothing after it but bookkeeping.
function lastError(alias) {
  try {
    const record = path.join(project.dir(alias), 'lead-transcript.txt');
    if (fs.statSync(record).mtimeMs < fs.statSync(path.join(project.dir(alias), 'lead.pid')).mtimeMs) return null;
    const file = fs.readFileSync(record, 'utf8').trim();
    const size = fs.statSync(file).size, fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(size, 256 * 1024));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    fs.closeSync(fd);
    const last = buf.toString('utf8').split('\n').reverse().map(l => { try { return JSON.parse(l); } catch { return null; } })
      .find(e => e && (e.type === 'assistant' || e.type === 'user'));
    if (!last?.isApiErrorMessage) return null;
    const c = last.message?.content;
    return { at: Date.parse(last.timestamp), text: Array.isArray(c) ? c.map(x => x.text || '').join(' ') : String(c || 'API error') };
  } catch { return null; }
}

// Whether Claude's API answers at all (any HTTP reply counts), so a restart isn't spent while the PC is still offline.
function claudeReachable() {
  const r = spawnSync(process.execPath, ['-e', "fetch('https://api.anthropic.com/',{method:'HEAD'}).then(()=>process.exit(0),()=>process.exit(1))"], { timeout: 10_000, windowsHide: true });
  return r.status === 0;
}

// When the lead's session last wrote anything, from the transcript its hooks recorded (at its start and each Stop). A lead that hasn't
// finished a turn yet (the record is from before this session started) is left alone.
function lastWord(alias) {
  try {
    const record = path.join(project.dir(alias), 'lead-transcript.txt');
    if (fs.statSync(record).mtimeMs < fs.statSync(path.join(project.dir(alias), 'lead.pid')).mtimeMs) return 0;
    return fs.statSync(fs.readFileSync(record, 'utf8').trim()).mtimeMs;
  } catch { return 0; }
}

// A tick can run for minutes on a busy PC, so its lock lasts as long as it lives. It used to expire after a
// minute: the next tick then ran alongside it, and both started the same queued task.
function lock() {
  try { return takeLock(paths.tickLock, 15 * 60_000); } catch { return false; }
}

function unlock() {
  dropLock(paths.tickLock);
}
