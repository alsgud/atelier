// Projects: a registered repo plus its roster, trust level, gates, and overrule log.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { HOME, PKG, readJson, writeJson, config } from './home.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as models from './models.mjs';

export const PROJECTS = path.join(HOME, 'projects');
export const PHASES = ['brief', 'spec', 'design', 'contracts'];
export const TRUST = ['strict', 'standard', 'loose'];

// Planning docs per gate: frozen once that gate is approved.
export const PHASE_DOCS = {
  brief: ['atelier/BRIEF.md'],
  spec: ['atelier/SPEC.md', 'atelier/acceptance/**'],
  design: ['atelier/DESIGN.md', 'atelier/design/**'],
  contracts: ['atelier/contracts/**'],
};

export const ROSTERS = {
  pair: ['builder', 'reviewer'],
  team: ['designer', 'frontend', 'backend', 'reviewer'],
  game: ['game-designer', 'gameplay', 'systems', 'reviewer'],
  // Back-end-heavy AI products, e.g. a real-time voice companion: no screens, a character instead.
  voice: ['voice', 'cognition', 'persona', 'reviewer'],
};

// The model a role runs on when neither the task nor the project's roster names one. Routine, well-specified work
// goes to Sonnet; roles that judge or design keep Opus. Unlisted roles get the pinned default (lib/models.mjs).
export const ROLE_MODELS = {
  builder: 'sonnet', backend: 'sonnet', systems: 'sonnet', gameplay: 'sonnet', voice: 'sonnet', cognition: 'sonnet',
  designer: 'opus', researcher: 'opus', ml: 'opus', frontend: 'opus', lead: 'opus', reviewer: 'opus', auditor: 'opus',
};

// The lead owns the planning docs and the repo's housekeeping files (ignore rules and the like), so it
// can unblock its team without asking the owner. Product code stays with the specialists.
export const HOUSEKEEPING = ['.gitignore', '**/.gitignore', '.gitattributes', '**/.gitattributes', '.editorconfig'];
const LEAD_OWNS = ['atelier/**', ...HOUSEKEEPING];

// No agent edits these with file tools, the lead included: the charter is the owner's, and rulings
// change only through the CLI, which records who changed what. (Criteria live in atelier's state.)
export const PROTECTED = ['atelier/CHARTER.md', 'atelier/RULINGS.md'];

// Defaults for the trust dials. The owner can change any of these per project.
export const DIAL_DEFAULTS = {
  reporting: 'everything',               // everything → daily → exceptions
  promote: { approvals: 10, maxOverrules: 1 },
  reviewer: { model: 'opus', effort: 'high' },
  messageCap: 3,
  // Phases the owner approves personally. The rest are approved by the lead and logged; the auditor
  // still checks the product after every phase. Brief and design are the ones an owner can judge by feel.
  ownerGates: ['brief', 'design'],
  // How the lead writes what the owner reads: 'plain' (short, non-technical) or 'technical'.
  summaryStyle: 'plain',
  // Spend limits in API-equivalent dollars (on a subscription this measures plan usage, not a bill).
  // A task pauses for the lead at its limit; the whole project (lead included) pauses for the owner at the day limit.
  budget: { task: 10, day: 60 },
};

export function file(alias) {
  return path.join(PROJECTS, `${alias}.json`);
}

export function exists(alias) {
  return fs.existsSync(file(alias));
}

export function load(alias) {
  const p = readJson(file(alias), null);
  if (!p) throw new Error(`"${alias}" isn't a project yet. Run: atelier project init ${alias}`);
  return p;
}

export function tryLoad(alias) {
  return alias ? readJson(file(alias), null) : null;
}

export function save(p) {
  fs.mkdirSync(PROJECTS, { recursive: true });
  writeJson(file(p.alias), p);
  return p;
}

export function init(alias, { roster = 'team', trust = 'strict' } = {}) {
  if (exists(alias)) throw new Error(`project ${alias} already exists`);
  if (!ROSTERS[roster]) throw new Error(`unknown roster "${roster}" (pair, team, game)`);
  if (!TRUST.includes(trust)) throw new Error(`unknown trust "${trust}" (${TRUST.join(', ')})`);
  return save({
    alias,
    roster: ROSTERS[roster].map(role => ({ role, owns: roleTemplate(role).owns })),
    trust,
    gates: Object.fromEntries(PHASES.map(ph => [ph, null])),
    overrules: [],
    ...DIAL_DEFAULTS,
    created: new Date().toISOString(),
  });
}

// One model for a whole team: builders, reviewer and auditor ({ id, effort, roundMin }), set by the owner with
// `atelier project model`. A task's own model, a role's roster model and a reviewer dial the owner set still win.
// roundMin replaces the global iteration timeout for the project (Fable-class models take long turns). The lead
// doesn't follow it (see leadModel), though it does take its effort.
export function teamModel(pOrAlias) {
  const p = typeof pOrAlias === 'string' ? tryLoad(pOrAlias) : pOrAlias;
  return p?.model?.id ? p.model : null;
}
// The model an agent runs on when its task names none: the role's roster entry, then the team model, then the role
// default above (a task with no role is the builder's), then the pinned default. Never empty, so no launch falls
// through to claude's own default. The one lookup: claudeArgs uses it, and so should anything that shows it.
export function roleModel(pOrAlias, role) {
  const p = typeof pOrAlias === 'string' ? tryLoad(pOrAlias) : pOrAlias;
  return p?.roster?.find(r => r.role === role)?.model || teamModel(p)?.id || ROLE_MODELS[role || 'builder'] || models.claudeDefault();
}
// The model a project's lead runs on: the project's own leadModel, else config.leadModel, else Opus 5.6, or its
// stand-in while that one is used up. Always named, because a lead launched without --model got the account's
// default (Fable). The owner, 22 Dec: "change all leads default to opus 5.6". A team model is deliberately not
// consulted: it put one project's lead on Fable with its team.
export function leadModel(pOrAlias, now = Date.now()) {
  const p = typeof pOrAlias === 'string' ? tryLoad(pOrAlias) : pOrAlias;
  return models.effective(p?.leadModel || config().leadModel || 'claude-opus-5-6', now);
}
// Puts one project's lead on its own model, or 'off' for the shared default. Callers check it's the owner. A typo
// would only show later, as a lead that can't start, so the name is checked here.
export function setLeadModel(alias, value) {
  const p = load(alias);
  if (value === 'off') delete p.leadModel;
  else {
    if (!/^(sonnet|opus|haiku|fable|claude-[a-z0-9.\-[\]]+)$/.test(value)) throw new Error(`"${value}" isn't a model name: use sonnet, opus, haiku, fable or a full claude-… id, or off`);
    p.leadModel = value;
  }
  save(p);
}
export function leadLine(alias) {
  const p = load(alias);
  return `lead on ${leadModel(p)} (${p.leadModel ? 'set for this project' : 'the default'})`;
}
// Tasks this project may run at once: its own number (p.parallel, the owner's call) or the shared default.
export function slots(pOrAlias, cfg = config()) {
  const p = typeof pOrAlias === 'string' ? tryLoad(pOrAlias) : pOrAlias;
  return Number(p?.parallel) || cfg.perProject || 2;
}

export function roundMs(alias, cfg) {
  return (Number(teamModel(alias)?.roundMin) || cfg.iterationTimeoutMin) * 60_000;
}

export function dials(p) {
  return {
    reporting: p?.reporting || DIAL_DEFAULTS.reporting,
    promote: { ...DIAL_DEFAULTS.promote, ...p?.promote },
    reviewer: { ...DIAL_DEFAULTS.reviewer, ...p?.reviewer },
    messageCap: p?.messageCap ?? DIAL_DEFAULTS.messageCap,
    ownerGates: Array.isArray(p?.ownerGates) ? p.ownerGates : DIAL_DEFAULTS.ownerGates,
    summaryStyle: p?.summaryStyle || DIAL_DEFAULTS.summaryStyle,
    budget: { ...DIAL_DEFAULTS.budget, ...p?.budget },
  };
}

export function dir(alias) {
  const d = path.join(PROJECTS, alias);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function roleTemplate(role) {
  const f = path.join(PKG, 'roles', `${role}.md`);
  if (!fs.existsSync(f)) throw new Error(`no role template "${role}" (see ${path.join(PKG, 'roles')})`);
  const text = fs.readFileSync(f, 'utf8');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const meta = {};
  for (const line of (m?.[1] || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return {
    role, title: meta.title || role,
    owns: (meta.owns || '').split(',').map(s => s.trim()).filter(Boolean),
    prompt: (m?.[2] || text).trim(),
    file: f,
  };
}

export function roles() {
  return fs.readdirSync(path.join(PKG, 'roles')).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, ''));
}

// Owned globs for a role in a project: the project's roster entry wins over the template default.
export function ownsFor(p, role) {
  if (!role) return ['**'];
  if (role === 'lead') return LEAD_OWNS;
  const entry = p?.roster.find(r => r.role === role);
  if (entry) return entry.owns;
  return roleTemplate(role).owns;
}

export function frozenGlobs(p) {
  if (!p) return [];
  return PHASES.filter(ph => p.gates[ph]?.status === 'approved').flatMap(ph => PHASE_DOCS[ph]);
}

export function hasReviewer(p) {
  return !!p?.roster.some(r => r.role === 'reviewer');
}

// Gates that must be approved (or skipped) before a task may be queued. A planning task
// (`phase` = design or contracts) needs the gates before its phase; a build task needs all
// of them, or only the brief at loose trust.
// Roles whose work depends on what the product looks like; everyone else can build as soon as the
// contracts they build against are settled, in parallel with design.
const UI_ROLES = new Set(['frontend', 'gameplay', 'builder', '']);

export function missingGates(p, { phase, role = '' } = {}) {
  if (!p) return [];
  let need;
  if (phase) {
    // Design and contracts both build on the spec, so they run side by side rather than in sequence.
    if (phase !== 'design' && phase !== 'contracts') throw new Error(`--phase must be design or contracts (brief and spec are written by the lead)`);
    need = ['brief', 'spec'];
  } else if (p.trust === 'loose') {
    need = ['brief'];
  } else {
    need = UI_ROLES.has(role) ? PHASES : ['brief', 'spec', 'contracts'];
  }
  return need.filter(ph => !['approved', 'skipped'].includes(p.gates[ph]?.status));
}

export function setGate(p, phase, status, quote) {
  if (!PHASES.includes(phase)) throw new Error(`unknown phase "${phase}" (${PHASES.join(', ')})`);
  p.gates[phase] = status === 'reopen' ? null : { status, quote, at: new Date().toISOString() };
  return save(p);
}

export function tasks(alias) {
  return cards.all().filter(c => c.meta.project === alias);
}

export function nextPhase(p) {
  return PHASES.find(ph => !['approved', 'skipped'].includes(p.gates[ph]?.status)) || 'build';
}

export function list() {
  if (!fs.existsSync(PROJECTS)) return [];
  return fs.readdirSync(PROJECTS).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, ''));
}

// ---------- changes to how tasks run ----------
// The project's full suite, the setup command new worktrees run, the settings every run gets, and the roster (who
// owns which files). An agent could widen its own powers (a role owning "**") or swap the suite that decides "done".
// These once changed silently, then applied at once with a "just so you know" line (audit 2026-12-20, finding 3).
// Now the owner's own changes apply at once, and anyone else's is only a request: it is kept pending, nothing about
// the project changes, and owner.decideRunChange applies or declines it (C-39a).
// Kept in projects/<alias>/run-changes.json: every request still waiting, and the last 50 of the rest.
export const RUN_CHANGE = {
  suite: 'the full test suite',
  setup: 'the setup command new worktrees run',
  runenv: 'the settings every run gets',
  role: 'who owns which files',
};
// Not dir(): the dashboard reads this for every project, and a read must not create folders. Writers call dir() first.
const changesFile = alias => path.join(PROJECTS, alias, 'run-changes.json');
export const runChanges = alias => readJson(changesFile(alias), { changes: [] }).changes || [];

// by: who made it, as owner.caller() names them ({ role, label }). Returns the change, or null if nothing changed.
// extra: more fields kept on the change (a role change adds { role, phrase }, see roleChange).
export function recordRunChange(alias, what, from, to, by, extra = {}) {
  if (!RUN_CHANGE[what]) throw new Error(`unknown run change "${what}"`);
  const f = String(from ?? ''), t = String(to ?? '');
  if (f === t) return null;
  const c = { id: newChangeId(), at: new Date().toISOString(), what, from: f, to: t, ...extra, by: by.role, byLabel: by.label, ...(by.role === 'owner' && { seen: true }) };
  saveChanges(alias, [...runChanges(alias), c]);
  announce(alias, c);
  return c;
}

const newChangeId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const isWaiting = c => !!c.pending && !c.seen;
// Only finished records are trimmed: a request still waiting on the owner must never fall off the end.
function saveChanges(alias, list) {
  const old = new Set(list.filter(c => !isWaiting(c)).slice(-50));
  dir(alias);
  writeJson(changesFile(alias), { changes: list.filter(c => isWaiting(c) || old.has(c)) });
}
function announce(alias, c) {
  const head = c.phrase ? `${c.byLabel} ${c.phrase}` : `${RUN_CHANGE[c.what]} changed by ${c.byLabel}`;
  events.emit(alias, 'run-change', `${head}: ${c.from || '(none)'} → ${c.to || '(none)'}`.slice(0, 300));
}

// What one request would do to the project as it is now. `change` is the request as a drop or the command line words
// it: { change: 'role-add'|'role-remove'|'setup'|'suite'|'runenv', role, owns, model, command, env }. Everything that
// shows, records or applies a change goes through this, so the old → new the owner reads is what Accept does.
// -> { what, from, to, role?, phrase?, next } (next: the project with it applied), or null when it changes nothing.
export function runChangeOf(p, change) {
  const { change: kind, role } = change;
  if (kind === 'role-add' || kind === 'role-remove') {
    const prev = p.roster.find(r => r.role === role);
    let next;
    if (kind === 'role-add') {
      const t = roleTemplate(role); // throws on an unknown role
      const model = change.model || prev?.model;
      // An empty list is a request for read-only; only no list at all keeps the files.
      next = { role, owns: change.owns || prev?.owns || t.owns, ...(model && { model }) };
    }
    const ch = roleChange(role, prev, next);
    return ch && { what: 'role', ...ch, next: { ...p, roster: p.roster.filter(r => r.role !== role).concat(next || []) } };
  }
  if (kind === 'runenv') {
    const env = { ...(p.runEnv || {}) };
    for (const [k, v] of Object.entries(change.env || {})) { if (v) env[k] = v; else delete env[k]; }
    const from = envLine(p.runEnv), to = envLine(env);
    return from === to ? null : { what: 'runenv', from, to, next: { ...p, runEnv: env } };
  }
  if (kind !== 'setup' && kind !== 'suite') throw new Error(`unknown change "${kind}"`);
  const from = p[kind] || '', to = change.command || '';
  return from === to ? null : { what: kind, from, to, next: { ...p, [kind]: to } };
}
// A value holding a space or a quote is quoted, so one setting can't be written to read as two.
const shown = v => /[\s"]/.test(v) ? JSON.stringify(v) : v;
const envLine = env => Object.entries(env || {}).map(([k, v]) => `${k}=${shown(String(v))}`).join(' ');

// Line breaks, control characters and invisible ones (right-to-left overrides, zero-width) would let a request read
// as something other than what Accept runs.
function checkShowable(change) {
  const texts = [change.command, change.model, ...(change.owns || []), ...Object.values(change.env || {})].filter(v => v !== undefined);
  if (texts.some(v => /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(v))) throw new Error('Write the change on one line, without tabs or invisible characters, so the owner can read exactly what they accept.');
  if (JSON.stringify(change).length > 4000) throw new Error('That change is too long for the owner to check. Put the long part in a script in the repo and name the script.');
}

const askPhrase = ch => `asks to ${ch.what !== 'role' ? `change ${RUN_CHANGE[ch.what]}`
  : !ch.to ? `remove the ${ch.role}`
  : ch.phrase.endsWith('change every file') ? ch.phrase // "let the frontend change every file", the one to notice
  : `change ${RUN_CHANGE.role} (the ${ch.role})`}; nothing changes until you accept it`;

// The same thing asked again about: the newer request replaces the older one, so the owner is never asked twice.
const replaces = (a, b) => a.change === 'runenv' ? b.change === 'runenv' && Object.keys(b.env).every(k => Object.hasOwn(a.env, k))
  : a.role ? a.role === b.role : a.change === b.change;
export const MAX_WAITING = 20;

// A request from anyone but the owner. Nothing about the project changes. by: { role, label } as owner.caller().
// -> the pending record (the one already waiting, if this is the same request again), or null if it changes nothing.
export function proposeRunChange(alias, change, by) {
  checkShowable(change);
  const p = load(alias);
  if (change.change === 'role-remove' && !p.roster.some(r => r.role === change.role)) throw new Error(`${change.role} isn't on ${alias}'s team.`);
  const ch = runChangeOf(p, change);
  if (!ch) return null;
  const list = runChanges(alias);
  const same = list.find(x => isWaiting(x) && isDeepStrictEqual(x.proposal, change));
  if (same) return same;
  const at = new Date().toISOString();
  for (const x of list.filter(isWaiting)) if (replaces(change, x.proposal)) Object.assign(x, { pending: false, seen: true, decided: { verdict: 'replaced', at } });
  if (list.filter(isWaiting).length >= MAX_WAITING) throw new Error(`${MAX_WAITING} changes to ${alias} already wait for the owner. Wait for their answers before asking for more.`);
  const c = { id: newChangeId(), at, what: ch.what, from: ch.from, to: ch.to, ...(ch.role && { role: ch.role }), phrase: askPhrase(ch), by: by.role, byLabel: by.label, pending: true, proposal: change };
  saveChanges(alias, [...list, c]);
  announce(alias, c);
  return c;
}

// The requests waiting on the owner, each with old → new as the project is now, not as it was when asked: if the
// project has moved on, the owner sees it afresh and an answer to the old picture is refused (the version differs).
// One that would no longer change anything (the owner made it themselves) isn't listed.
export function pendingRunChanges(alias) {
  const waiting = runChanges(alias).filter(isWaiting);
  if (!waiting.length) return [];
  const p = load(alias);
  return waiting.flatMap(c => {
    let ch = null;
    try { ch = runChangeOf(p, c.proposal); } catch { /* a role that no longer exists */ }
    return ch ? [{ ...c, from: ch.from, to: ch.to, phrase: askPhrase(ch) }] : [];
  });
}

// Keeps the record of the owner's answer. Only owner.decideRunChange calls this, after its checks.
export function settleRunChange(alias, id, { from, to, verdict, note = '' }) {
  const list = runChanges(alias);
  Object.assign(list.find(x => x.id === id), { from, to, pending: false, seen: true, decided: { verdict, note, at: new Date().toISOString() } });
  saveChanges(alias, list);
}

// What the Inbox lists: every request still waiting, then the last week's changes the owner hasn't seen (made
// before requests waited for them).
export function runChangesForOwner(alias) {
  const since = Date.now() - 7 * 24 * 3600_000;
  return [...pendingRunChanges(alias), ...runChanges(alias).filter(c => !c.pending && !c.seen && Date.parse(c.at) >= since)];
}

export function runChangeSeen(alias, id) {
  const list = runChanges(alias);
  const c = list.find(x => x.id === id);
  if (!c) throw new Error('That change is no longer listed, so there is nothing to mark.');
  if (isWaiting(c)) throw new Error('This change waits for your answer: Accept or Decline it.');
  c.seen = true;
  saveChanges(alias, list);
  return 'seen';
}

// One role's files as a short line: "src/**, test/**", "read-only", or "" when the role isn't on the team.
// A glob with a space or comma in it is quoted, so one can't be written to read as two.
const roleFiles = r => !r ? '' : `${r.owns?.length ? r.owns.map(g => /[\s,"]/.test(g) ? JSON.stringify(g) : g).join(', ') : 'read-only'}${r.model ? ` [${r.model}]` : ''}`;
const ownsAll = r => (r?.owns || []).some(g => /^(\*\*\/?)+\*?$/.test(String(g).trim()));

// What a roster change did to one role, so the owner reads one sentence about that role instead of the whole roster
// twice (r3sk review: the "frontend owns **" line was buried in two paragraphs of globs). phrase follows "The lead …".
// prev/next: the role's roster entry before and after (undefined when it isn't on the team). Null if nothing changed.
export function roleChange(role, prev, next) {
  const from = roleFiles(prev), to = roleFiles(next);
  if (from === to) return null;
  const owns = r => (r?.owns || []).join(', ');
  const phrase = !next ? `removed the ${role}`
    : ownsAll(next) && !ownsAll(prev) ? `let the ${role} change every file`
    : !prev ? (next.owns?.length ? `added the ${role}` : `added the ${role}, read-only`)
    : owns(prev) !== owns(next) ? (next.owns?.length ? `changed which files the ${role} may change` : `made the ${role} read-only`)
    : next.model ? `moved the ${role} to ${next.model}` : `put the ${role} back on the team’s model`;
  return { from, to, role, phrase };
}
