// Owner-only actions. Agents can request these but never perform them: the CLI allows them only from an
// interactive terminal (agents' shells aren't), and the dashboard calls these functions directly.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as project from './project.mjs';
import * as decisions from './decisions.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as gitx from './git.mjs';
import { resolveRepo, paths } from './home.mjs';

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

// ---------- what the owner saw ----------
// Every Inbox item carries a `version`: a short fingerprint of the fields the owner reads (audit 2026-12-20,
// finding 5). The dashboard sends it back with the decision; the server rebuilds it from the files as they are
// now and refuses a mismatch. Before this a gate merged whatever its branch tip was at click time, and an
// approved ask ran whatever command was stored then, so either could change between looking and tapping.
// Pure functions of the source records: the reads worker (queue) and the server (action) must agree exactly.
export const hashOf = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

// A decision that no longer matches what was on screen. gone: nothing waits there any more (decided elsewhere,
// withdrawn). The dashboard answers 409 with the code, and the Inbox shows the item as it is now.
export class Changed extends Error {
  constructor(gone) {
    super(gone ? 'Already decided, or changed since you opened it. Nothing was done.' : 'This changed since you opened it. Here’s the new version. Nothing was done.');
    this.status = 409;
    this.code = gone ? 'gone' : 'changed';
  }
}

export const versions = {
  // The command an approved ask runs, word for word, where and how.
  run: run => run ? hashOf('run', run.command, run.cwd || '', run.shell || '') : '',
  // Charter text as the owner reads it: no comments, one kind of line ending.
  charter: text => hashOf('charter', String(text || '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim()),
  // A gate: the branch tip commit it would merge, or (nothing to merge) the request itself.
  gate: (g, sha) => sha || hashOf('gate', g?.summary || '', g?.at || '', g?.status || ''),
  criterion: c => hashOf('criterion', c.id, c.statement || '', c.serves || '', c.status || ''),
  criteria: list => hashOf('criteria', list.map(c => versions.criterion(c))),
  finding: f => hashOf('finding', f.id, f.headline || '', f.claim || '', f.impact || '', f.expected || '', f.observed || '', f.evidence || '', f.severity || ''),
  screen: r => hashOf('screen', r.id, r.why || '', r.minutes || 0, r.task || ''),
  notice: n => hashOf('notice', n.id, n.app || '', n.title || '', n.count || 1, !!n.closed),
  plan: (meta, body) => hashOf('plan', meta.id, meta.title || '', meta.role || '', meta.criteria || '', String(meta.iterations ?? ''), String(meta.budget ?? ''), body || ''),
  question: q => hashOf('question', q.title || '', q.body || ''),
  dial: (name, current) => hashOf('dial', name, String(current ?? '')),
  round: r => hashOf('round', r.n, r.goal || '', r.status || '', (r.items || []).map(i => [i.id, i.text]), r.finish || '', r.cost ?? '', r.why || '', r.research || ''),
  line: it => hashOf('line', it.id, it.text || '', it.status || '', it.how || '', it.files || [], it.links || [], it.readyAt || ''),
  since: (what, at) => hashOf(what, at || ''),
  // Hidden tests to store: the folder, every file by its hash, and the command that runs them.
  holdout: r => hashOf('holdout', r.from || '', r.command || '', (r.files || []).map(f => [f.name, f.sha])),
  reopen: (phase, r) => hashOf('reopen', phase, r?.why || '', r?.at || ''),
  runChange: c => hashOf('run-change', c.id, c.what, c.from, c.to, c.by || ''),
  // A lead's item: everything shown, the command by its hash, the thread so a new reply counts as a change, and
  // the plans it carries (approving it approves them) as they read now.
  ask: a => hashOf('ask', a.id, a.kind, a.title || '', a.todo || '', a.body || '', a.options || [], a.recommend || '', a.files || [], a.captions || {},
    a.links || [], versions.run(a.run), (a.thread || []).map(t => [t.from, t.at, t.text || '']), !!a.reply,
    (a.plans || []).map(id => { try { const c = cards.load(id); return versions.plan(c.meta, c.body) + c.meta.status; } catch { return `${id}:gone`; } })),
};

const ownerTerminal = () => process.stdin.isTTY && process.stdout.isTTY && !process.env.ATELIER_TASK && process.env.ATELIER_ROLE !== 'lead';

export function assertOwner(action) {
  if (ownerContext) return;
  if (ownerTerminal()) return;
  throw new Error(`"${action}" is the owner's decision. Ask the owner to approve it in the Atelier dashboard (or run it in their own terminal). To ask, use: atelier gate|criteria ... request`);
}

// Who is running this, by the same test as assertOwner, for labelling what they write (audit 2026-12-20, finding 3):
// an answer or a change says who made it, and only the owner's context may say "owner". A shell with no terminal
// and no Atelier task is an agent Atelier can't name, never the owner.
export function caller() {
  if (ownerContext || ownerTerminal()) return { role: 'owner', label: 'owner' };
  const role = process.env.ATELIER_ROLE || '';
  if (role === 'lead') return { role: 'lead', label: 'the lead' };
  if (role) return { role, label: `the ${role}${process.env.ATELIER_TASK ? ` (task ${process.env.ATELIER_TASK})` : ''}` };
  if (process.env.ATELIER_TASK) return { role: 'agent', label: `an agent (task ${process.env.ATELIER_TASK})` };
  return { role: 'unknown', label: 'a shell that isn’t the owner’s' };
}

function baseOf(repo) {
  return gitx.git(repo, 'symbolic-ref', '--short', 'HEAD').out || 'main';
}

// sha: the branch tip the owner reviewed. That commit is merged, never whatever the tip is by now.
export function approveGate(alias, phase, quote, { skip = false, merge, sha } = {}) {
  assertOwner(`gate ${phase} ${skip ? 'skip' : 'approve'}`);
  const p = project.load(alias);
  const repo = resolveRepo(alias);
  const base = baseOf(repo);
  if (!skip) {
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
  if (!allowed[dial]?.includes(value)) throw new Error(`${dial} must be one of ${allowed[dial]?.join(', ')}`);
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
  fs.writeFileSync(f, JSON.stringify(cfg, null, 2));
  events.emit('atelier', 'pace', cfg.pace.enabled === false ? 'plan limits off: no team is held for the plan' : `plan limits: stop at ${cfg.pace.fiveHour > 0 ? `${cfg.pace.fiveHour}% (5h)` : 'no 5h line'} and ${cfg.pace.sevenDay}% (week)${cfg.pace.spread ? ', paced evenly' : ''}`);
  return cfg.pace;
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
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };

// The files under a folder, relative and sorted, with their hashes: what the owner approves.
function holdoutFiles(dir) {
  const out = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) out.push({ name: path.relative(dir, f).replace(/\\/g, '/'), sha: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16) }); } };
  walk(dir);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function checkHoldoutSource(alias, fromDir, command) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('say how the tests run: --command "<cmd; tests appear under .atelier-holdout/>"');
  project.load(alias);
  const src = path.resolve(String(fromDir || ''));
  const store = path.resolve(decisions.holdoutDir(alias));
  let st;
  try { st = fs.lstatSync(src); } catch { throw new Error(`${src} doesn't exist. Point at the folder that holds the tests.`); }
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${src} isn't a plain folder. Point at the folder that holds the tests.`);
  if (inside(src, store) || inside(store, src)) throw new Error('the tests must come from a folder outside Atelier’s holdout store');
  const files = holdoutFiles(src);
  if (!files.length) throw new Error(`${src} holds no files, so there are no tests to store`);
  return { src, store, files };
}

export function setHoldout(alias, fromDir, command, { version } = {}) {
  assertOwner('holdout set');
  const { src, store, files } = checkHoldoutSource(alias, fromDir, command);
  if (version !== undefined && version !== versions.holdout({ from: src, command, files })) throw new Changed(false);
  fs.rmSync(store, { recursive: true, force: true }); // the store only: never the folder the tests came from
  fs.mkdirSync(store, { recursive: true });
  fs.cpSync(src, store, { recursive: true });
  fs.writeFileSync(path.join(store, 'holdout.json'), JSON.stringify({ command }, null, 2));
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

// The request as it reads now: null if there is none, or its source can no longer be read.
export function holdoutNow(alias) {
  const r = project.tryLoad(alias)?.holdoutRequest;
  if (!r) return null;
  try { const { files } = checkHoldoutSource(alias, r.from, r.command); return { ...r, files, version: versions.holdout({ from: r.from, command: r.command, files }) }; } catch { return null; }
}
