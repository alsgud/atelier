// What would stop a project's tasks if agents ran under their own Windows account (task xg4m, C-38a).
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
import { PKG, config } from './home.mjs';
import * as project from './project.mjs';
import * as projenv from './projenv.mjs';
import * as cards from './card.mjs';
import * as decisions from './decisions.mjs';
import * as gitx from './git.mjs';
import * as toolkit from './toolkit.mjs';
import * as agentcli from './agentcli.mjs';
import { agentSetup, agentEnv, agentPath, quoteArg, resolveOn } from './bridge.mjs';
import { claudeArgs, runEnv } from './runner.mjs';

// The longest whole command line (program included) Windows starts as another account, measured on this PC: 1024
// characters start, 1025 is "The parameter is incorrect". A start as yourself has no such cap. The lead's own line is
// over it too, but isn't measured here: its settings are built inside the CLI (docs/agent-account-gaps.md, gap 1).
export const ACCOUNT_LINE_MAX = 1024;

// Programs that run Python. Its private folders (os.mkdir mode 0o700, behind every temp folder it makes) are refused
// wherever agent files carry the rule that keeps the owner from being locked out, and Python then retries for ever.
const PYTHON = /^(uvx?|python[\d.]*|py|pip[\d.]*|pytest|poetry)(\.exe)?$/i;

// cmd.exe's own commands: nothing to find on the Path.
const BUILTINS = new Set('assoc call cd chdir cls copy date del dir echo endlocal erase exit for goto if md mkdir mklink move path popd pushd rd rem ren rename rmdir set setlocal shift start time title type ver verify vol'.split(' '));

// The programs a command line starts, one per part of `a && b | c`. Quoted text is never split. A part that begins
// with a path names a file, not a program to look up, unless the path is absolute.
export function programsIn(command) {
  const parts = [''];
  let quote = '';
  for (const ch of String(command || '')) {
    if (quote) { if (ch === quote) quote = ''; } else if (ch === '"') quote = ch;
    if (!quote && /[&|\r\n]/.test(ch)) parts.push(''); else parts[parts.length - 1] += ch;
  }
  const names = parts.map(p => p.trim().match(/^\(*\s*(?:"([^"]+)"|([^\s"()]+))/)).filter(Boolean).map(m => m[1] || m[2]);
  return [...new Set(names)].filter(n => !BUILTINS.has(n.toLowerCase()) && !n.includes('=') && (path.isAbsolute(n) || !/[\\/]/.test(n)));
}

const inside = (p, dir) => { const r = path.relative(dir, path.resolve(p)); return !r.startsWith('..') && !path.isAbsolute(r); };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const listed = (names, max = 4) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');

// `opts` is for tests: { root, home, ownerPath, accountPath, temp }. The switch-over passes only the project's name.
export function agentNeeds(alias, opts = {}) {
  const cfg = config();
  const p = project.load(alias);
  const root = opts.root || agentSetup(cfg).root;
  const home = opts.home || os.homedir();
  const ownerPath = opts.ownerPath ?? (process.env.Path || process.env.PATH || '');
  const accountPath = opts.accountPath ?? agentPath(root);
  const temp = opts.temp ?? agentEnv({}, { root, account: 'agent' }).TEMP;
  const found = { alias, stops: [], limits: [], asks: [] };
  const add = (kind, id, text, fix) => { if (!found[kind].some(f => f.id === id)) found[kind].push({ id, text, fix }); };

  // A program the owner has and the account doesn't. One missing for both is the project's own problem, which it
  // has today too, so only a setup command or suite naming it is worth a word here.
  const missing = name => {
    if (path.isAbsolute(name)) return inside(name, home) ? name : '';
    return resolveOn(name, accountPath) ? '' : resolveOn(name, ownerPath) || 'nowhere';
  };
  // Said two ways, because the fixes differ: a tool in the owner's user folder needs a copy, one elsewhere a Path entry.
  const why = (name, where) => (inside(where, home) ? `which the agents' account can't open: it's in your user folder (${where})` : `which isn't on the agents' account's Path (it's at ${where})`);
  const fixFor = (name, where) => (inside(where, home) || where === 'nowhere' ? `Give the account its own copy of ${name} in ${path.join(root, 'tools', 'bin')}.` : `Add ${path.dirname(where)} to the account's Path (lib/bridge.mjs agentPath).`);
  const command = (what, cmd, must) => {
    for (const name of programsIn(cmd)) {
      if (PYTHON.test(path.basename(name)) && inside(temp, root)) {
        add('stops', 'python-temp', `${what} runs Python, which hangs as the agents' account: Windows refuses the private folders it makes in ${temp}.`,
          "Move the account's temp and cache folders into its own Windows profile (lib/bridge.mjs agentEnv). Loosening the folder's rights would let the account lock you out.");
      }
      const where = missing(name);
      if (!where || (where === 'nowhere' && !must)) continue;
      add('stops', `program:${name.toLowerCase()}`,
        where === 'nowhere' ? `${what} runs ${name}, which isn't installed anywhere Atelier can see.`
          : `${what} runs ${name}, ${why(name, where)}.`,
        fixFor(name, where));
    }
    lineLength(what, `"${process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe'}" /d /s /c "${cmd}"`);
  };
  const lineLength = (what, line) => {
    if (line.length > ACCOUNT_LINE_MAX) {
      add('stops', `line:${what}`, `${what} needs a command line of ${line.length} characters. Windows refuses to start anything longer than ${ACCOUNT_LINE_MAX} as another account.`,
        'Have the bridge hand long command lines over another way (lib/bridge.ps1).');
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

  // ---- starting claude: the longest line any of its roles gets ----
  const claudeExe = path.join(agentcli.claudeDir(root), '0'.repeat(9) + '-' + '0'.repeat(13), 'claude.exe');
  const line = args => `"${claudeExe}" ${args.map(quoteArg).join(' ')}`;
  const tools = [...new Set(['', ...open.map(m => m.tools || '')])];
  const published = path.join(agentcli.toolsDir(root), '0'.repeat(40));
  const lost = new Set();
  for (const { role } of p.roster || []) {
    for (const extra of tools) {
      const run = path.join(root, 'runs', 'xxxx');
      const kit = toolkit.kitFor(role, extra);
      // claudeArgs with no run folder writes no files. Its paths are then named as agentcli.forAgent names them.
      const args = claudeArgs({ id: 'xxxx', project: alias, role, tools: extra }, '', 'review 1', cfg);
      const out = [];
      for (let i = 0; i < args.length; i++) {
        const a = String(args[i]), next = String(args[i + 1] || '');
        if (a === '--plugin-dir' && !inside(next, PKG)) { i++; continue; }
        out.push(a === '' ? run : path.isAbsolute(a) && inside(a, PKG) ? path.join(published, path.relative(PKG, a)) : a);
      }
      if (kit.some(n => toolkit.TOOLS[n].mcp)) out.push(`--mcp-config=${path.join(run, 'mcp.agent.json')}`);
      lineLength(`Starting its ${role}`, line(out));
      for (const n of kit) if (toolkit.TOOLS[n].plugin) lost.add(n);
    }
  }
  if (lost.size) add('limits', 'plugins', `Its agents start without these add-ons, which are read from your user folder: ${[...lost].join(', ')}.`, "Point --plugin-dir at the account's own copy instead of dropping it (lib/agentcli.mjs forAgent).");

  // ---- settings and keys its runs are given ----
  const vars = { ...projenv.forRuns(alias), ...runEnv({ project: alias }) };
  for (const [k, v] of Object.entries(vars)) {
    if (path.isAbsolute(String(v)) && inside(String(v), home)) add('limits', `setting:${k}`, `Its setting ${k} points inside your user folder, which the account can't open.`, `Point ${k} at a folder under ${root} for agent runs.`);
  }
  const keys = Object.keys(vars).filter(k => /KEY|TOKEN|SECRET|PASSWORD/.test(k));
  if (keys.length) add('asks', 'keys', `Its runs are given ${plural(keys.length, 'key')} of yours (${listed(keys)}). Every agent on the account could read ${keys.length === 1 ? 'it' : 'them'}.`, 'Decide whether agents of this project should keep getting it, or run without.');

  // ---- what its committed code reaches for ----
  scanCode(p, alias, { home, missing, add, root, why, fixFor, stops: found.stops });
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
  if (!repo) return;
  const base = p.base || 'HEAD';
  const user = path.basename(home).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r = gitx.git(repo, '-c', 'core.quotePath=false', 'grep', '-nIE', `Users[\\\\/]+${user}[\\\\/]|${HOME_CALL}|${STARTS}|${MODELS}`, base, '--', ...CODE);
  const folders = new Map(), programs = new Map();
  let models = false;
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
  if (models && fs.existsSync(path.join(home, '.cache', 'huggingface')) && !fs.existsSync(path.join(root, 'home', '.cache', 'huggingface'))) {
    add('limits', 'models', 'Its code uses AI models already downloaded in your user folder. The account would have to download its own copies.', `Share one read-only copy of the models under ${path.join(root, 'tools')}.`);
  }
}

function projectRepo(alias) {
  try { const r = JSON.parse(fs.readFileSync(path.join(path.dirname(project.PROJECTS), 'repos.json'), 'utf8'))[alias]; return r && fs.existsSync(r) ? r : ''; } catch { return ''; }
}

// The switch-over's refusal for one project: '' when nothing stops it, else plain sentences the owner can read.
export function whyNot(alias, opts) {
  const { stops } = agentNeeds(alias, opts);
  return stops.length ? `${project.load(alias).name || alias} can't work under the agents' own account yet. ${stops.map(s => s.text).join(' ')}` : '';
}
