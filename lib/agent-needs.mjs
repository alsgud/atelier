// What would stop a project's tasks or lead if agents ran under their own Windows account (task xg4m, C-38a).
// Why: the owner turned the account on, on 21 Dec, and voice-assistant's tasks died at setup because uv lives in the
// owner's user folder, which the account can't open. The owner had to turn it off again to get the team moving. The
// switch-over asks this first, so it can refuse with a reason instead of breaking a project.
//
// It only reads: the project's settings, its cards and criteria, and its committed code (git grep in the owner's
// repo). Nothing runs as the account, so it can't promise a start; it names the causes seen in real starts
// (docs/agent-account-gaps.md). Each finding is { id, text, fix }, in plain words, sorted into
//   stops   tasks or the lead can't start, or can't pass their check
//   limits  tasks run, but some work in the project will fail or be poorer
//   asks    something only the owner can decide
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './home.mjs';
import * as project from './project.mjs';
import * as projenv from './projenv.mjs';
import * as cards from './card.mjs';
import * as decisions from './decisions.mjs';
import * as gitx from './git.mjs';
import * as toolkit from './toolkit.mjs';
import * as agentcli from './agentcli.mjs';
import { agentSetup, agentEnv, resolveOn, unshim, WITHHELD } from './bridge.mjs';
import { wouldShare } from './agent-shares.mjs';
import { runEnv } from './runner.mjs';

// Programs that run Python, and so may run pytest.
const PYTHON = /^(uvx?|python[\d.]*|py|pip[\d.]*|pytest|poetry)(\.exe)?$/i;
const baseName = n => n.split(/[\\/]/).pop();

// cmd.exe's own commands: nothing to find on the Path.
const BUILTINS = new Set('assoc call cd chdir cls copy date del dir echo endlocal erase exit for goto if md mkdir mklink move path popd pushd rd rem ren rename rmdir set setlocal shift start time title type ver verify vol'.split(' '));

// What only stands in front of the program: cmd's `call`, and `NAME=value` settings.
const LEAD_IN = /^(?:@?call\s+|[A-Za-z_]\w*=(?:"[^"]*"|[^\s"&|]*)\s+)/i;

// The programs a command line starts, one per part of `a && b | c`. Quoted text is never split. A part that begins
// with a relative path names one of the project's own files, not a program to look up; a Python there (a .venv's) is
// still listed, because it matters that the command runs Python.
export function programsIn(command) {
  const parts = [''];
  let quote = '';
  for (const ch of String(command || '')) {
    if (quote) { if (ch === quote) quote = ''; } else if (ch === '"') quote = ch;
    if (!quote && /[&|\r\n]/.test(ch)) parts.push(''); else parts[parts.length - 1] += ch;
  }
  const names = parts.map(part => {
    let s = part.trim().replace(/^\(*\s*/, '');
    for (let m; (m = s.match(LEAD_IN));) s = s.slice(m[0].length);
    const m = s.match(/^(?:"([^"]+)"|([^\s"()]+))/);
    return m ? m[1] || m[2] : '';
  });
  return [...new Set(names)].filter(n => n && !BUILTINS.has(n.toLowerCase()) && !n.includes('=') && (path.isAbsolute(n) || !/[\\/]/.test(n) || PYTHON.test(baseName(n))));
}

const inside = (p, dir) => { const r = path.relative(dir, path.resolve(p)); return !r.startsWith('..') && !path.isAbsolute(r); };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const listed = (names, max = 4) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');

// ---------- security-guidance's Python ----------
// The add-on's hooks are Python, and without one they quietly do nothing: agents would work on with no security
// warnings and no sign of it. So it is a warning shown before the switch, never a reason to refuse it (lead's ruling,
// request ryur). Looked for where the account would look: `python3` or `python` on its Path, or the `py` launcher
// with a Python installed for all users (the owner's own, in their user folder, is closed to the account).
function accountHasPython(accountPath, programFiles = process.env.ProgramFiles || 'C:\\Program Files') {
  if (['python3', 'python'].some(n => resolveOn(n, accountPath))) return true;
  if (!resolveOn('py', accountPath)) return false;
  try { return fs.readdirSync(programFiles).some(n => /^Python3\d+$/i.test(n) && fs.existsSync(path.join(programFiles, n, 'python.exe'))); } catch { return false; }
}
const usesSecurityHooks = (p, extras) => (p?.roster || []).some(({ role }) => extras.some(x => toolkit.kitFor(role, x).includes('security-guidance')));
const NO_WARNINGS = 'agents would lose their security warnings: the add-on that gives them needs a Python 3, and the agents\' account can\'t find one.';
const PYTHON_FIX = 'Install Python 3.10 or newer from python.org.';
// The switch publishes a copy of the owner's Python, a per-user one included (agentcli.ownerPython).
const willHavePython = (root, accountPath, opts) => accountHasPython(accountPath, opts.programFiles) || !!agentcli.ownerPython({ root });

// The owner's own data, which is never shared with agents (lib/agent-shares.mjs has the list of what is).
const OWN_DATA = /^\.(tuesday|mem0)$/i;
const KEY_NAMES = { OBSIDIAN_API_KEY: 'your Obsidian key' };

// What the owner should read before switching, across every project still open. Cheap (no code scan), so that
// Settings can ask it on each refresh.
export function switchWarnings(opts = {}) {
  const root = opts.root || agentSetup().root;
  const accountPath = opts.accountPath ?? agentEnv({}, { root, account: 'agent' }).Path;
  const wanted = project.list().some(a => { const p = project.tryLoad(a); return p && !p.closed && usesSecurityHooks(p, ['']); });
  return wanted && !willHavePython(root, accountPath, opts) ? [`If you switch now, ${NO_WARNINGS} ${PYTHON_FIX}`] : [];
}

// `opts` is for tests: { root, home, ownerPath, accountPath, env, programFiles }. The switch-over passes only the
// project's name.
export function agentNeeds(alias, opts = {}) {
  const cfg = config();
  const p = project.load(alias);
  const root = opts.root || agentSetup(cfg).root;
  const home = opts.home || os.homedir();
  const ownerPath = opts.ownerPath ?? (process.env.Path || process.env.PATH || '');
  const vars = { ...projenv.forRuns(alias), ...runEnv({ project: alias }) };
  // The environment a run of this project gets as the account.
  const env = opts.env || agentEnv(vars, { root, account: 'agent' });
  const accountPath = opts.accountPath ?? env.Path;
  const found = { alias, stops: [], limits: [], asks: [] };
  const add = (kind, id, text, fix) => { if (!found[kind].some(f => f.id === id)) found[kind].push({ id, text, fix }); };

  // A program the owner has and the account doesn't. One missing for both is the project's own problem, which it
  // has today too, so only a setup command or suite naming it is worth a word here. A relative path is a file of the
  // project's own, which its clone has too (or its setup makes).
  const missing = name => {
    if (path.isAbsolute(name)) return inside(name, home) ? name : '';
    if (/[\\/]/.test(name)) return '';
    return resolveOn(name, accountPath) ? '' : resolveOn(name, ownerPath) || 'nowhere';
  };
  // Said two ways, because the fixes differ: a tool in the owner's user folder needs a copy, one elsewhere a Path entry.
  const why = (name, where) => (inside(where, home) ? `which the agents' account can't open: it's in your user folder (${where})` : `which isn't on the agents' account's Path (it's at ${where})`);
  const fixFor = (name, where) => (inside(where, home) || where === 'nowhere' ? `Give the account its own copy of ${name} in ${path.join(root, 'tools', 'bin')}.` : `Add ${path.dirname(where)} to the account's Path (lib/bridge.mjs agentPath).`);
  const command = (what, cmd, must) => {
    for (const name of programsIn(cmd)) {
      if (PYTHON.test(baseName(name))) {
        // pytest makes its cache as a private folder Windows refuses the account, and then never ends a finished run.
        const own = String(cmd).match(/PYTEST_ADDOPTS=("[^"]*"|[^"&|\r\n]*)/i);
        if (!/no:cacheprovider/.test(env.PYTEST_ADDOPTS || '') || (own && !/no:cacheprovider/.test(own[1]))) {
          add('stops', 'pytest-cache', `${what} runs Python without the setting that keeps pytest's cache off (PYTEST_ADDOPTS), so a test run as the agents' account never ends.`,
            'Keep "-p no:cacheprovider" in PYTEST_ADDOPTS (lib/bridge.mjs agentEnv, or the command that sets its own).');
        }
      }
      const where = missing(name);
      if (!where || (where === 'nowhere' && !must)) continue;
      add('stops', `program:${name.toLowerCase()}`,
        where === 'nowhere' ? `${what} runs ${name}, which isn't installed anywhere Atelier can see.`
          : `${what} runs ${name}, ${why(name, where)}.`,
        fixFor(name, where));
    }
  };

  // ---- setup, suite and checks ----
  if (p.setup) command('Its setup command', p.setup, true);
  if (p.suite) command('Its full test suite', p.suite, true);
  const open = cards.all().map(c => c.meta).filter(m => m.project === alias && !['done', 'failed'].includes(m.status));
  for (const m of open) if (m.check) command(`The check on "${m.title || m.id}"`, m.check, false);
  for (const c of decisions.loadCriteria(alias).criteria) {
    if (c.verify && decisions.isApproved(c)) command(`The check for ${c.id}`, c.verify, false);
  }

  // ---- starting the lead and the agents ----
  // Both start the published claude, and their hooks call the published `atelier`. A copy from before the relay
  // (lib/agent-relay.mjs) refuses every start.
  let claude = '';
  try { claude = unshim(resolveOn('claude', accountPath), root) || ''; } catch { /* a shim that names nothing */ }
  if (!claude || !fs.existsSync(claude)) add('stops', 'lead:claude', 'Its lead and tasks can\'t start: there is no copy of Claude Code for the agents\' account.', 'Run atelier setup agent-account again.');
  const sha = agentcli.current(root);
  if (!sha || !fs.existsSync(path.join(agentcli.toolsDir(root), sha, 'lib', 'agent-relay.mjs'))) {
    add('stops', 'lead:atelier', 'Its lead and tasks can\'t start: the agents\' account has no up-to-date copy of Atelier.', 'Run atelier setup agent-account again.');
  }

  // ---- add-ons ----
  const extras = [...new Set(['', ...open.map(m => m.tools || '')])];
  const lost = new Set();
  for (const { role } of p.roster || []) {
    for (const extra of extras) {
      for (const n of toolkit.kitFor(role, extra)) if (toolkit.TOOLS[n].plugin && !agentcli.PLUGIN_NAMES.includes(n)) lost.add(n);
    }
  }
  if (lost.size) add('limits', 'plugins', `Its agents start without these add-ons, which are read from your user folder: ${[...lost].join(', ')}.`, "Publish them for the account too (lib/agentcli.mjs PLUGIN_NAMES).");
  if (usesSecurityHooks(p, extras) && !willHavePython(root, accountPath, opts)) add('limits', 'security-warnings', `Its ${NO_WARNINGS}`, PYTHON_FIX);

  // ---- settings and keys its runs are given ----
  for (const [k, v] of Object.entries(vars)) {
    if (path.isAbsolute(String(v)) && inside(String(v), home)) add('limits', `setting:${k}`, `Its setting ${k} points inside your user folder, which the account can't open.`, `Point ${k} at a folder under ${root} for agent runs.`);
  }
  const withheld = Object.keys(vars).filter(k => WITHHELD.includes(k.toUpperCase()));
  const keys = Object.keys(vars).filter(k => /KEY|TOKEN|SECRET|PASSWORD/.test(k) && !withheld.includes(k));
  if (keys.length) add('asks', 'keys', `Its runs are given ${plural(keys.length, 'key')} of yours (${listed(keys)}). Every agent on the account could read ${keys.length === 1 ? 'it' : 'them'}.`, 'Decide whether agents of this project should keep getting it, or run without.');

  // ---- what its committed code reaches for ----
  const ownData = scanCode(p, alias, { home, missing, add, root, why, fixFor, stops: found.stops });
  const without = [
    ...withheld.map(k => KEY_NAMES[k.toUpperCase()] || k),
    ...(ownData.length ? [`your own data (${ownData.join(', ')})`] : []),
  ];
  if (without.length) add('limits', 'left-out', `On purpose, its agents go without ${without.join(' and ')}.`, 'Nothing to do. Work that needs them stays with you.');
  return found;
}

const CODE = ['*.mjs', '*.cjs', '*.js', '*.ts', '*.tsx', '*.py', '*.ps1', '*.bat', '*.cmd', '*.sh'];
// Not the project's own running code: tests, and scripts the lead hands the owner to run.
const TESTS = /^atelier\/(asks|scripts)\/|(^|\/)(tests?|fixtures|vendor|node_modules|evidence)\/|\.test\.|(^|\/)test_/;
const HOME_CALL = String.raw`Path\.home\(\)|homedir\(\)|USERPROFILE`;
const STARTS = String.raw`(execFileSync|execFile|spawnSync|spawn|Popen|subprocess\.run|which)\(`;
const MODELS = 'huggingface_hub|from_pretrained\\(';

// Three patterns seen to break: folders of the owner's named in code, programs code starts itself, and AI models
// read from the owner's download cache. Tests are left out: they mostly fake a home
// folder on purpose.
function scanCode(p, alias, { home, missing, add, root, why, fixFor, stops }) {
  const repo = projectRepo(alias);
  if (!repo) return [];
  const base = p.base || 'HEAD';
  const user = path.basename(home).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r = gitx.git(repo, '-c', 'core.quotePath=false', 'grep', '-nIE', `Users[\\\\/]+${user}[\\\\/]|${HOME_CALL}|${STARTS}|${MODELS}`, base, '--', ...CODE);
  const folders = new Map(), programs = new Map();
  let models = false;
  // What the switch-over copies for this project is not missing (lib/agent-shares.mjs).
  const shared = { models: wouldShare(alias, 'models', home), artwork: wouldShare(alias, 'artwork', home) };
  const ownData = new Set();
  for (const l of r.out.split('\n')) {
    const m = l.slice(base.length + 1).match(/^(.*?):\d+:(.*)$/);
    if (!m || TESTS.test(m[1])) continue;
    const [, file, text] = m;
    const note = (map, k) => map.set(k, (map.get(k) || new Set()).add(file));
    const paths = [
      ...[...text.matchAll(new RegExp(`Users[\\\\/]+${user}[\\\\/]+([^'"\`<>|;,)\\s]+)`, 'gi'))].map(x => x[1]),
      ...[...text.matchAll(new RegExp(`(?:${HOME_CALL})[^'"\\w]*['"]?[\\\\/]*([.\\w-]+(?:(?:[\\\\/]+|["']\\s*[/,]\\s*["'])[.\\w-]+)?)`, 'g'))].map(x => x[1]),
    ];
    for (const raw of paths) {
      const seg = raw.split(/[\\/]+|["']\s*[/,]\s*["']/).filter(Boolean);
      const name = seg.slice(0, /^(Documents|AppData|Tools)$/i.test(seg[0]) ? 2 : 1).join('\\');
      const full = path.join(home, name);
      // Atelier's own state is off limits by design, and the project's own checkout is replaced by the clone.
      if (!name || /^\.atelier$/i.test(name) || inside(full, repo) || !fs.existsSync(full)) continue;
      if (OWN_DATA.test(name)) { ownData.add(name); continue; }
      if (shared.models && /^\.cache$/i.test(name)) continue;
      if (shared.artwork && /^Documents\\tuesday-assets$/i.test(name)) continue;
      note(folders, name);
    }
    for (const x of text.matchAll(new RegExp(`${STARTS}\\s*\\[?\\s*['"]([\\w.-]+)['"]`, 'g'))) {
      const where = missing(x[2]);
      if (where && where !== 'nowhere') note(programs, x[2]);
    }
    if (new RegExp(MODELS).test(text)) models = true;
  }
  for (const [name, files] of folders) add('limits', `folder:${name}`, `Its code looks in your ${name} folder, which the account can't open (${listed([...files], 2)}).`, `Work that needs it: give those tasks a copy under ${root}, or keep it for you to run.`);
  for (const [name, files] of programs) {
    const id = `program:${name.toLowerCase()}`, where = missing(name);
    if (!stops.some(s => s.id === id)) add('limits', id, `Its code starts ${name}, ${why(name, where)}. Used in ${listed([...files], 2)}.`, fixFor(name, where));
  }
  if (models && !shared.models && fs.existsSync(path.join(home, '.cache', 'huggingface')) && !fs.existsSync(path.join(root, 'home', '.cache', 'huggingface'))) {
    add('limits', 'models', 'Its code uses AI models already downloaded in your user folder. The account would have to download its own copies.', `Share one read-only copy of the models under ${path.join(root, 'tools')}.`);
  }
  return [...ownData].sort();
}

function projectRepo(alias) {
  try { const r = JSON.parse(fs.readFileSync(path.join(path.dirname(project.PROJECTS), 'repos.json'), 'utf8'))[alias]; return r && fs.existsSync(r) ? r : ''; } catch { return ''; }
}

// The switch-over's refusal for one project, from what agentNeeds found: plain sentences the owner can read, or ''.
export const refusal = (alias, { stops }) => (stops.length ? `${project.load(alias).name || alias} can't work under the agents' own account yet. ${stops.map(s => s.text).join(' ')}` : '');
// '' means no cause known from the project's files, not that nothing can stop it: only a real start proves that.
export const whyNot = (alias, opts) => refusal(alias, agentNeeds(alias, opts));
