// Projects: a registered repo plus its roster, trust level, gates, and overrule log.
import fs from 'node:fs';
import path from 'node:path';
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
// owns which files). The lead may still change these, but each change shows in the owner's Inbox as a plain "just so
// you know" line: what changed, old → new, and who (audit 2026-12-20, finding 3). Before this they changed silently,
// so an agent could widen its own powers (a role owning "**") or swap the suite that decides "done" unnoticed.
// Kept in projects/<alias>/run-changes.json, the last 50. The owner's own changes are kept too, already seen.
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
  const c = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), what, from: f, to: t, ...extra, by: by.role, byLabel: by.label, ...(by.role === 'owner' && { seen: true }) };
  dir(alias);
  writeJson(changesFile(alias), { changes: [...runChanges(alias), c].slice(-50) });
  const head = c.phrase ? `${by.label} ${c.phrase}` : `${RUN_CHANGE[what]} changed by ${by.label}`;
  events.emit(alias, 'run-change', `${head}: ${f || '(none)'} → ${t || '(none)'}`.slice(0, 300));
  return c;
}

// The changes the owner hasn't seen yet, from the last week.
export function runChangesForOwner(alias) {
  const since = Date.now() - 7 * 24 * 3600_000;
  return runChanges(alias).filter(c => !c.seen && Date.parse(c.at) >= since);
}

export function runChangeSeen(alias, id) {
  const list = runChanges(alias);
  const c = list.find(x => x.id === id);
  if (!c) throw new Error('That change is no longer listed, so there is nothing to mark.');
  c.seen = true;
  writeJson(changesFile(alias), { changes: list });
  return 'seen';
}

// One role's files as a short line: "src/**, test/**", "read-only", or "" when the role isn't on the team.
const roleFiles = r => !r ? '' : `${r.owns?.length ? r.owns.join(', ') : 'read-only'}${r.model ? ` [${r.model}]` : ''}`;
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
