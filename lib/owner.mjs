// Owner-only actions. Agents can request these but never perform them: the CLI allows them only from an
// interactive terminal (agents' shells aren't), and the dashboard calls these functions directly.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { hashOf, Changed, versions, checkHoldoutSource, holdoutFiles, holdoutNow } from './versions.mjs';
import { agentSigninExpired, agentCredentials } from './inbox.mjs';
import * as project from './project.mjs';
import * as decisions from './decisions.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as gitx from './git.mjs';
import { assertNotCopy, resolveRepo, paths, agentProcess, config, readJson, writeJson, renameRetry, HOME, PKG } from './home.mjs';
import { agentSetup } from './bridge.mjs';
import { switchPass, killTree } from './runner.mjs';
import * as agentcli from './agentcli.mjs';
import { agentNeeds, refusal } from './agent-needs.mjs';
import { startShares } from './agent-shares.mjs';

// Set only inside the dashboard server process while it handles the owner's click. It's in-memory, so
// an agent can't fake it from a shell the way it could an environment variable.
// It holds only while fn runs synchronously: anything fn left to finish after an await would run once the flag
// is back to false (refused, at best) or, worse, inside some other request's click. So fn must not be async
// (audit 2026-12-20, finding 16): a promise back from it is refused, and the dashboard's act() stays synchronous.
let ownerContext = false;
export function asOwner(fn) {
  ownerContext = true;
  let r;
  try { r = fn(); } finally { ownerContext = false; }
  if (r && typeof r.then === 'function') throw new Error('an owner action must finish before asOwner returns (no async work inside it)');
  return r;
}

// The fingerprints of what the owner saw live in versions.mjs, so reading them doesn't load these actions
// (audit 2026-12-20, finding 9). Re-exported here for the callers that already go through this module.
export { hashOf, Changed, versions, checkHoldoutSource, holdoutFiles, holdoutNow };

const ownerTerminal = () => process.stdin.isTTY && process.stdout.isTTY && !process.env.ATELIER_TASK && process.env.ATELIER_ROLE !== 'lead' && !agentProcess();

// Agent code is refused outright, even inside asOwner: the dashboard never runs in agent mode, so an agent
// process that imports this module and calls asOwner itself is still the agent (design section 5).
export function assertOwner(action) {
  if (agentProcess()) throw new Error(`"${action}" needs the owner: ask from the Inbox (atelier ask, or atelier gate|criteria ... request).`);
  if (ownerContext) return;
  if (ownerTerminal()) return;
  throw new Error(`"${action}" is the owner's decision. Ask the owner to approve it in the Atelier dashboard (or run it in their own terminal). To ask, use: atelier gate|criteria ... request`);
}

// Who is running this, by the same test as assertOwner, for labelling what they write (audit 2026-12-20, finding 3):
// an answer or a change says who made it, and only the owner's context may say "owner". A shell with no terminal
// and no Atelier task is an agent Atelier can't name, never the owner.
export function caller() {
  if ((ownerContext && !agentProcess()) || ownerTerminal()) return { role: 'owner', label: 'owner' };
  const role = process.env.ATELIER_ROLE || '';
  if (role === 'lead') return { role: 'lead', label: 'the lead' };
  if (role) return { role, label: `the ${role}${process.env.ATELIER_TASK ? ` (task ${process.env.ATELIER_TASK})` : ''}` };
  if (process.env.ATELIER_TASK) return { role: 'agent', label: `an agent (task ${process.env.ATELIER_TASK})` };
  return { role: 'unknown', label: 'a shell that isn’t the owner’s' };
}

function baseOf(repo) {
  return gitx.git(repo, 'symbolic-ref', '--short', 'HEAD').out || 'main';
}

// sha: the branch tip the owner reviewed. That commit is merged, never whatever the tip is by now. A merge without one
// is refused, naming the commit: the terminal used to take the tip at that moment, unseen (audit finding 5).
export function approveGate(alias, phase, quote, { skip = false, merge, sha } = {}) {
  assertOwner(`gate ${phase} ${skip ? 'skip' : 'approve'}`);
  const p = project.load(alias);
  const repo = resolveRepo(alias);
  const base = baseOf(repo);
  if (!skip) {
    if (merge && !sha) {
      const tip = gitx.must(repo, 'rev-parse', '--verify', `refs/heads/${cards.load(merge).meta.branch}`);
      throw new Error(`Nothing was merged yet: say which commit you looked at. ${merge} is now at ${tip.slice(0, 10)}, "${gitx.git(repo, 'log', '-1', '--format=%s', tip).out}". If that is what you reviewed, run it again with --commit ${tip}`);
    }
    if (merge) mergeTaskBranch(repo, base, merge, phase, sha);
    const must = { brief: ['atelier/BRIEF.md'], spec: ['atelier/SPEC.md'], design: ['atelier/DESIGN.md'], contracts: ['atelier/contracts/README.md'] }[phase] || [];
    const missing = must.filter(f => !gitx.git(repo, 'cat-file', '-e', `${base}:${f}`).ok && !gitx.git(repo, 'cat-file', '-e', `origin/${base}:${f}`).ok);
    if (missing.length) throw new Error(`can't approve ${phase}: ${missing.join(', ')} isn't committed yet`);
    p.approvals = (p.approvals || 0) + 1;
  }
  project.setGate(p, phase, skip ? 'skipped' : 'approved', quote);
  events.emit(alias, 'gate', `${phase} ${skip ? 'skipped' : 'approved'} by owner: "${quote}"`);
  return project.nextPhase(project.load(alias));
}

// A phase the owner delegated: the lead's request approves it straight away, on the record.
export function approveGateDelegated(alias, phase, summary) {
  const p = project.load(alias);
  if (project.dials(p).ownerGates.includes(phase)) throw new Error(`${phase} needs the owner's approval`);
  const repo = resolveRepo(alias);
  const base = baseOf(repo);
  const must = { brief: ['atelier/BRIEF.md'], spec: ['atelier/SPEC.md'], design: ['atelier/DESIGN.md'], contracts: ['atelier/contracts/README.md'] }[phase] || [];
  const missing = must.filter(f => !gitx.git(repo, 'cat-file', '-e', `${base}:${f}`).ok && !gitx.git(repo, 'cat-file', '-e', `origin/${base}:${f}`).ok);
  if (missing.length) throw new Error(`can't approve ${phase}: ${missing.join(', ')} isn't committed yet`);
  project.setGate(p, phase, 'approved', `delegated to the lead: ${summary}`);
  events.emit(alias, 'gate', `${phase} approved by the lead (the owner delegated this phase): ${summary.slice(0, 160)}`);
  return project.nextPhase(project.load(alias));
}

function mergeTaskBranch(repo, base, id, phase, sha) {
  assertNotCopy(); // the repo is the owner's real one, wherever this board came from
  const m = cards.load(id).meta;
  if (sha && !(/^[0-9a-f]{40}$/.test(sha) && gitx.git(repo, 'merge-base', '--is-ancestor', sha, m.branch).ok)) throw new Changed(false);
  const on = gitx.git(repo, 'symbolic-ref', '--short', 'HEAD').out;
  if (on !== base) throw new Error(`can't add ${id} to ${base}: the project folder is switched to "${on}". Switch it back to ${base}, then approve again.`);
  // Rulings, the ledger and the lead's notes are written straight into the project folder; they're Atelier's own
  // records, so they're saved as a commit here instead of blocking the merge.
  const dirty = gitx.git(repo, 'diff', '--name-only', 'HEAD').out.split('\n').map(s => s.trim()).filter(Boolean);
  const records = dirty.filter(f => f.startsWith('atelier/'));
  if (records.length) {
    gitx.must(repo, 'add', '--', ...records);
    gitx.must(repo, 'commit', '--no-verify', '-m', `atelier: save the lead's records before merging ${id}`, '--', ...records);
  }
  const other = dirty.filter(f => !f.startsWith('atelier/'));
  if (other.length) throw new Error(`can't add ${id} to ${base} yet: ${other.length === 1 ? 'a file in the project folder has' : `${other.length} files in the project folder have`} unsaved edits (${other.slice(0, 4).join(', ')}${other.length > 4 ? ', …' : ''}). Commit or undo them, then approve again.`);
  const r = gitx.git(repo, 'merge', '--no-ff', sha || m.branch, '-m', `atelier: merge ${id} (${phase} approved)`);
  if (!r.ok) {
    gitx.git(repo, 'merge', '--abort');
    throw new Error(`can't add ${id} to ${base}: its changes clash with what's there now. Nothing was changed; ask the lead to bring ${id} up to date.`);
  }
}

export function approveCharter(alias, quote) {
  assertOwner('charter approve');
  const hash = decisions.approveCharter(alias, resolveRepo(alias), quote);
  events.emit(alias, 'charter', `approved by owner (${hash})`);
  return hash;
}

export function criterion(alias, id, action, note = '') {
  assertOwner(`criteria ${action}`);
  const map = { approve: 'approved', retire: 'retired', accept: 'accepted', reject: 'rejected' };
  if (!map[action]) throw new Error('action must be approve, retire, accept or reject');
  const c = decisions.setStatus(alias, id, map[action], 'owner', note);
  if (action === 'approve' || action === 'accept') { const p = project.load(alias); p.approvals = (p.approvals || 0) + 1; project.save(p); }
  if (action === 'reject') {
    // A rejection is a ruling in the making: the lead must sharpen the criterion and record the ruling before rework.
    const p = project.load(alias);
    p.overrules.push({ at: new Date().toISOString(), text: `${id} rejected: ${note}` });
    project.save(p);
  }
  events.emit(alias, `criterion-${action}`, `${id}${note ? `: ${note}` : ''}`);
  return c;
}

export function approveTask(id) {
  assertOwner('approve task plan');
  const m = cards.load(id).meta;
  if (m.status !== 'planned') throw new Error(`${id} is ${m.status}, not planned`);
  cards.update(id, { status: 'queued', reason: '' });
  if (m.project) { const p = project.load(m.project); p.approvals = (p.approvals || 0) + 1; project.save(p); }
  events.emit(id, 'approved', `plan approved by owner: ${m.title}`);
}

export function setDial(alias, dial, value) {
  assertOwner(`set ${dial}`);
  // ["trust"] works as the key "trust" below but equals no name it is checked against.
  if (typeof dial !== 'string') throw new Error('there is no setting by that name, so nothing was changed');
  const p = project.load(alias);
  if (dial === 'ownerGates') {
    const list = (Array.isArray(value) ? value : String(value).split(',')).map(s => s.trim()).filter(Boolean);
    if (list.some(ph => !project.PHASES.includes(ph))) throw new Error(`phases must be among ${project.PHASES.join(', ')}`);
    p.ownerGates = list;
    project.save(p);
    events.emit(alias, 'ownerGates', list.length ? `you approve: ${list.join(', ')}` : 'all phases delegated to the lead');
    return;
  }
  if (dial === 'budgetTask' || dial === 'budgetDay') {
    const n = Number(value);
    if (!(n > 0 && n <= 10000)) throw new Error('budget must be a dollar amount above 0');
    p.budget = { ...project.dials(p).budget, [dial === 'budgetTask' ? 'task' : 'day']: Math.round(n * 100) / 100 };
    project.save(p);
    events.emit(alias, 'budget', `${dial === 'budgetTask' ? 'per-task' : 'daily'} budget set to $${p.budget[dial === 'budgetTask' ? 'task' : 'day']}`);
    return;
  }
  const allowed = { trust: project.TRUST, reporting: ['everything', 'daily', 'exceptions'], autonomy: ['pr', 'merge', 'branch'], summaryStyle: ['plain', 'technical'] };
  if (!Object.hasOwn(allowed, dial)) throw new Error(`there is no setting called “${String(dial).slice(0, 40)}”, so nothing was changed`);
  if (!allowed[dial].includes(value)) throw new Error(`${dial} must be one of ${allowed[dial].join(', ')}`);
  if (dial === 'autonomy' && value === 'merge' && !project.hasReviewer(p)) throw new Error('merge mode needs a reviewer on the roster');
  p[dial] = value;
  if (dial === 'trust' || dial === 'reporting') { p.dialChangedAt = new Date().toISOString(); p.approvalsAtDialChange = p.approvals || 0; }
  project.save(p);
  events.emit(alias, dial, value);
}

// Plan-limit headroom for the owner's own use (global, all projects).
export function setPace(fiveHour, sevenDay, spread, enabled) {
  assertOwner('set plan limits');
  const f = paths.config;
  const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
  const n = (v, lo, hi) => { const x = Number(v); if (!(x >= lo && x <= hi)) throw new Error(`limit must be between ${lo} and ${hi}`); return x; };
  cfg.pace = { ...cfg.pace, ...(fiveHour !== undefined ? { fiveHour: fiveHour === 'off' || Number(fiveHour) === 0 ? 0 : n(fiveHour, 10, 100) } : {}), ...(sevenDay !== undefined ? { sevenDay: n(sevenDay, 10, 100) } : {}), ...(spread !== undefined ? { spread: !!spread } : {}), ...(enabled !== undefined ? { enabled: !!enabled } : {}) };
  writeJson(f, cfg);
  events.emit('atelier', 'pace', cfg.pace.enabled === false ? 'plan limits off: no team is held for the plan' : `plan limits: stop at ${cfg.pace.fiveHour > 0 ? `${cfg.pace.fiveHour}% (5h)` : 'no 5h line'} and ${cfg.pace.sevenDay}% (week)${cfg.pace.spread ? ', paced evenly' : ''}`);
  return cfg.pace;
}

// ---------- how many agents work at once (Settings › Agents at once, task 377t) ----------
// Three numbers the scheduler already obeys (lib/tick.mjs): config.maxParallel for the whole PC, config.perProject for
// each project, and a project's own `parallel` (lib/project.mjs, slots). The owner, 25 Dec 2026: "Maybe I can set all
// of these limits in settings". Lowering one never stops a running task: the scheduler only reads it before a start.
function atOnce(value) {
  // Whole numbers only, as a number or its digits: Number() alone would take 2.5, true, "1e1" and " ".
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 12) throw new Error('Agents at once must be a whole number from 1 to 12, so nothing was changed.');
  return n;
}

// The shared numbers. pc: most at once on this PC; each: for a project with no number of its own. Only the keys given
// are written, and a config that can't be read stops the save rather than being replaced by an empty one.
export function setAgentLimits({ pc, each } = {}) {
  assertOwner('set how many agents work at once');
  const next = { ...(pc !== undefined && { maxParallel: atOnce(pc) }), ...(each !== undefined && { perProject: atOnce(each) }) };
  if (!Object.keys(next).length) throw new Error('Give a number from 1 to 12. Nothing was changed.');
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(paths.config, 'utf8')); } catch { /* said below */ }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`Atelier couldn’t read its settings file (${paths.config}), so nothing was changed. Fix or restore that file, then try again.`);
  writeJson(paths.config, { ...cfg, ...next });
  if (next.maxParallel) events.emit('atelier', 'parallel', `most at once on this PC: ${next.maxParallel}`);
  if (next.perProject) events.emit('atelier', 'parallel', `each project, unless set on its own: ${next.perProject} at once`);
  return next;
}

// One project's own number, or 'off' to go back to the shared one.
export function setProjectAgents(alias, value) {
  assertOwner('set how many tasks a project runs at once');
  const n = value === 'off' ? null : atOnce(value);
  // By name from the list, so a name with a path in it never reaches the file system.
  if (!project.list().includes(alias)) throw new Error(`"${alias}" isn't a project, so nothing was changed.`);
  const p = project.load(alias);
  if (n === null) delete p.parallel;
  else p.parallel = n;
  project.save(p);
  events.emit(alias, 'parallel', `up to ${project.slots(p)} tasks at once${n === null ? ' (the shared number)' : ''}`);
  return project.slots(p);
}

// ---------- a lead's request to change how tasks run (C-39a) ----------
// The suite, setup command, run settings and roster decide what runs on the owner's PC and what agents may edit, so
// a change asked for by anyone else waits (project.proposeRunChange) until this. version: what the owner was shown
// (versions.runChange). Accept needs it, so it can only ever apply the change that was on screen.
// verdict: 'accept' | 'decline'. The lead hears either on its watch as the owner's decision.
export function decideRunChange(alias, id, verdict, { note = '', version } = {}) {
  assertOwner('answer a change to how tasks run');
  if (!['accept', 'decline'].includes(verdict)) throw new Error('Choose Accept or Decline.');
  const c = project.pendingRunChanges(alias).find(x => x.id === id);
  if (!c) throw new Changed(true);
  if (version === undefined ? verdict === 'accept' : version !== versions.runChange(c)) throw new Changed(false);
  if (verdict === 'accept') project.save(project.runChangeOf(project.load(alias), c.proposal).next);
  const said = String(note).replace(/\s+/g, ' ').trim().slice(0, 500);
  project.settleRunChange(alias, id, { verdict, note: said, from: c.from, to: c.to });
  const what = c.role ? `the ${c.role}’s files` : project.RUN_CHANGE[c.what];
  events.emit(alias, 'run-change-decided', `${verdict === 'accept' ? 'Accepted' : 'Declined'}: your change to ${what}${said ? `. Owner's note: ${said}` : ''} (${c.from || '(none)'} → ${c.to || '(none)'})`.slice(0, 800));
  return verdict === 'accept' ? 'accepted' : 'declined';
}

// ---------- who agents run as (agent-account design, step 9; request hnnw) ----------
// The switch-over. On: a task started as the owner can't carry on as the agent account halfway, so new tasks are
// held (config.agentAccountPending, read by inbox.agentHold) until the running ones finish, then agentAccount is set
// (runner.switchPass, at once when nothing runs). Off: agents run as the owner again at once, as before the account.
// Returns 'on', 'switching' or 'off'; Settings says its own words, and a refusal is a thrown plain sentence. It refuses
// to switch on while any open project would break (readyForSwitch); switching off always works.
// `root` is for tests: where the copy is made, when it must not be the configured (or default) agents' folder.
export function setAgentAccount(on, { root } = {}) {
  assertOwner(on ? 'run agents as their own account' : 'run agents as you again');
  const raw = readJson(paths.config, {});
  if (!on) {
    const was = !!(raw.agentAccount || raw.agentAccountPending);
    delete raw.agentAccount; delete raw.agentAccountPending;
    writeJson(paths.config, raw);
    if (was) events.emit('atelier', 'agent-account', 'agents run as you again');
    return 'off';
  }
  if (raw.agentAccount) return 'on';
  if (process.platform !== 'win32') throw new Error('The agent account only works on Windows, so nothing was changed.');
  if (!fs.existsSync(agentSetup(config()).credFile)) throw new Error('The agent account isn’t set up on this PC yet, so nothing was changed. Run atelier setup agent-account from an administrator PowerShell first.');
  readyForSwitch(root);
  // The owner's yes is what allows their test models and artwork to be copied. It goes on in its own process.
  startShares({ root: root || agentSetup(config()).root, force: true });
  // Read again: publishing takes a while, and something else may have written config meanwhile.
  const now = readJson(paths.config, {});
  if (!now.agentAccountPending) {
    now.agentAccountPending = new Date().toISOString();
    writeJson(paths.config, now);
    events.emit('atelier', 'agent-account', 'switching agents to their own account: new tasks wait until running ones finish');
  }
  switchPass();
  return readJson(paths.config, {}).agentAccount ? 'on' : 'switching';
}

// Publishes what agents run from, then asks what would still stop each open project (lib/agent-needs.mjs), and
// refuses with its sentences. Publishing comes first, and before anything can start as the account: the scheduler
// only publishes once the account is on, so without it the check would refuse over tools never copied, and a copy of
// Atelier left from before the relay refuses every start.
function readyForSwitch(root = agentSetup(config()).root) {
  let copies;
  try {
    const cli = agentcli.publish({ root });
    copies = [cli.claudeError, ...agentcli.publishExtras({ root }).errors].filter(Boolean);
  } catch (e) {
    throw new Error(`Atelier couldn’t make the agents’ copy of itself (${e.message}), so nothing was changed. Try again in a minute.`);
  }
  const reasons = [], warnings = new Set();
  for (const alias of project.list()) {
    const p = project.tryLoad(alias);
    if (!p || p.closed) continue;
    let found;
    try { found = agentNeeds(alias, { root }); } catch (e) {
      throw new Error(`Atelier couldn’t check whether ${p.name || alias} would still work (${e.message}), so nothing was changed.`);
    }
    if (found.stops.length) reasons.push(refusal(alias, found));
    for (const f of found.limits) if (f.id === 'security-warnings' || f.id === 'left-out') warnings.add(`${p.name || alias}: ${f.text}`);
  }
  if (reasons.length) {
    // A switch that was already waiting is given up too, or it would go through by itself.
    const raw = readJson(paths.config, {});
    const waiting = !!raw.agentAccountPending;
    if (waiting) { delete raw.agentAccountPending; writeJson(paths.config, raw); }
    throw new Error(`Nothing was changed. ${reasons.join(' ')}${copies.length ? ` (${copies.join(' ')})` : ''}${waiting ? ' The switch that was waiting has been cancelled.' : ''}`);
  }
  for (const w of [...warnings, ...copies]) events.emit('atelier', 'agent-account', w);
}

// ---------- signing the agents in again (request cgtb) ----------
// The Inbox item for an expired sign-in promised a window from Settings, and there was no button. This runs the
// sign-in script like an approved --run command (no window of its own, in the background, stopped after 15
// minutes) and keeps its RESULT line owner-side, where the overview's worker thread can read it.
export const SIGNIN_RUN = path.join(HOME, 'agent-signin-run.json'); // { startedAt, finishedAt?, ok?, result? }
const SIGNIN_LIMIT_MS = 15 * 60_000;

// The last run, or null. One still unfinished after the limit was lost (the dashboard restarted under it).
export function signInRun() {
  const r = readJson(SIGNIN_RUN, null);
  return !r || (!r.finishedAt && Date.now() - Date.parse(r.startedAt) > SIGNIN_LIMIT_MS) ? null : r;
}

// `script` is for the tests; the dashboard passes only `done`, so nothing from a request reaches the command.
export function signInAgents({ script = path.join(PKG, 'atelier', 'scripts', 'agent-signin-launch.ps1'), done = () => {} } = {}) {
  assertOwner('sign the agents in again');
  if (!agentSigninExpired()) throw new Error('The agents’ sign-in hasn’t expired, so nothing was done.');
  if (process.platform !== 'win32') throw new Error('The agent account only works on Windows, so nothing was done.');
  const last = signInRun();
  if (last && !last.finishedAt) throw new Error('A sign-in window is already on its way. Look on your PC’s taskbar and finish there.');
  // The script opens no window while a sign-in file exists, and the expired one still does. So it goes aside (never
  // read), and comes back if no new one is written: the Inbox and the held tasks then stay as they were.
  const saved = agentCredentials(), aside = `${saved}.expired`;
  let moved = false;
  if (fs.existsSync(saved)) {
    try { renameRetry(saved, aside); moved = true; } catch (e) {
      throw new Error(`The expired sign-in file couldn’t be moved aside (${e.code || e.message}), so no window was opened. Close any window already running as the agent account, then try again.`);
    }
  }
  const startedAt = new Date().toISOString();
  writeJson(SIGNIN_RUN, { startedAt });
  let out = '', over = false, timer;
  const finish = (code, why) => {
    if (over) return;
    over = true; clearTimeout(timer);
    // Exit 3: the window is still open, and putting the old file back would make it look signed in.
    try {
      if (fs.existsSync(saved)) fs.rmSync(aside, { force: true });
      else if (moved && code !== 3) renameRetry(aside, saved);
    } catch { /* the old file stays aside; the sign-in still reads as expired */ }
    const line = out.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('RESULT:')).pop();
    // The script's words are for the one-time setup from the Inbox: drop what isn't true or possible from Settings.
    const result = why || line?.slice('RESULT:'.length).trim()
      .replace(' Nothing runs as the agent account yet.', '').replace('approve this again', 'try again').replace('Approve this again', 'Try again')
      .replace('; the lead can check the result afterwards with -Report.', '.')
      || `the sign-in script stopped without saying why (exit ${code}). It is safe to try again.`;
    writeJson(SIGNIN_RUN, { startedAt, finishedAt: new Date().toISOString(), ok: code === 0 && !why, result });
    events.emit('atelier', 'agent-account', `sign-in: ${result}`);
    done();
  };
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { cwd: os.homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const keep = d => { out = (out + d).slice(-20000); };
  child.stdout.on('data', keep); child.stderr.on('data', keep);
  child.on('error', e => finish(-1, `couldn’t start the sign-in script: ${e.message}`));
  child.on('close', code => finish(code));
  timer = setTimeout(() => { killTree(child.pid); finish(-1, 'the sign-in was still not finished after 15 minutes, so it was stopped. It is safe to try again.'); }, SIGNIN_LIMIT_MS);
  timer.unref?.();
  return 'opening';
}

// ---------- gates the owner reopens ----------
// Reopening an approved gate unfreezes its documents, so it's the owner's call (audit 2026-12-20, finding 3): before,
// `gate reopen --quote` took any words as the owner's. An agent's reopen is now a request on the gate that waits in
// the owner's Inbox; the gate stays approved until the owner says so.
export function reopenGate(alias, phase, quote) {
  assertOwner(`gate ${phase} reopen`);
  const p = project.load(alias);
  if (!p.gates?.[phase]) throw new Error(`${phase} isn't approved, so there is nothing to reopen`);
  project.setGate(p, phase, 'reopen', quote);
  events.emit(alias, 'gate', `${phase} reopened by owner: "${quote}"`);
  return 'reopened';
}

export function requestReopen(alias, phase, why) {
  const p = project.load(alias);
  const g = p.gates?.[phase];
  if (!g || !['approved', 'skipped'].includes(g.status)) throw new Error(`${phase} isn't approved, so there is nothing to reopen`);
  g.reopen = { why, at: new Date().toISOString(), by: caller().label };
  project.save(p);
  events.emit(alias, 'gate-reopen-request', `${phase}, asked by ${g.reopen.by}: ${why.slice(0, 160)}`);
  return g.reopen;
}

export function keepGate(alias, phase, note = '') {
  assertOwner(`keep ${phase} approved`);
  const p = project.load(alias);
  if (!p.gates?.[phase]?.reopen) throw new Changed(true);
  delete p.gates[phase].reopen;
  project.save(p);
  events.emit(alias, 'gate', `${phase} kept approved by owner${note ? `: "${note}"` : ''}`);
  return 'kept';
}

// ---------- hidden tests ----------
// Holdout tests live in Atelier's state, outside the repo, so no specialist can read them, and they decide "done".
// Replacing them is the owner's call (audit 2026-12-20, finding 3): before, any shell could, and the command also
// ran rmSync on whatever folder it was given. Now only the holdout store itself is ever removed; the source folder
// is copied, checked first, and left for the owner to delete. An agent files a request instead (requestHoldout),
// and the owner approves exactly the files and command it read in the Inbox (versions.holdout).
export function setHoldout(alias, fromDir, command, { version } = {}) {
  assertOwner('holdout set');
  const { src, store, files } = checkHoldoutSource(alias, fromDir, command);
  if (version !== undefined && version !== versions.holdout({ from: src, command, files })) throw new Changed(false);
  fs.rmSync(store, { recursive: true, force: true }); // the store only: never the folder the tests came from
  fs.mkdirSync(store, { recursive: true });
  fs.cpSync(src, store, { recursive: true });
  writeJson(path.join(store, 'holdout.json'), { command });
  const p = project.load(alias);
  if (p.holdoutRequest) { delete p.holdoutRequest; project.save(p); }
  events.emit(alias, 'holdout', `holdout tests set by owner: ${files.length} file${files.length === 1 ? '' : 's'} (${command})`);
  return { files: files.length, from: src };
}

export function requestHoldout(alias, fromDir, command) {
  const { src, files } = checkHoldoutSource(alias, fromDir, command);
  const p = project.load(alias);
  p.holdoutRequest = { from: src, command, files, at: new Date().toISOString(), by: caller().label };
  project.save(p);
  events.emit(alias, 'holdout-request', `asked by ${p.holdoutRequest.by}: ${files.length} hidden test file${files.length === 1 ? '' : 's'} to store (${command})`);
  return p.holdoutRequest;
}

// The owner approves the request as they read it: the same files, byte for byte, and the same command.
export function approveHoldout(alias, version) {
  assertOwner('holdout set');
  const r = project.load(alias).holdoutRequest;
  if (!r) throw new Changed(true);
  if (typeof version !== 'string' || !version) throw new Error('Approve the hidden tests from their item in the Inbox, so what is stored is what you read.');
  return setHoldout(alias, r.from, r.command, { version });
}

export function declineHoldout(alias, note = '') {
  assertOwner('holdout decline');
  const p = project.load(alias);
  if (!p.holdoutRequest) throw new Changed(true);
  delete p.holdoutRequest;
  project.save(p);
  events.emit(alias, 'holdout', `hidden tests kept as they are by owner${note ? `: "${note}"` : ''}`);
  return 'declined';
}
