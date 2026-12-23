// spawnAgent: the one way the owner side starts agent code, so that once the agent account is set up
// (config.agentAccount), nothing an agent wrote ever runs as the owner (R-23 stage 2; docs/agent-account-design.md
// section 5). Today every agent runs as the owner with the owner's whole environment, which is how an agent could
// read the owner's secrets or act as them (the A-34 audit).
//
// With agentAccount set, the program starts through lib/bridge.ps1 as that account, inside a kill-on-close Job
// Object: killing the bridge (killTree(child.pid) as today, or the runner dying) ends the agent's whole tree. The
// bridge starts it by way of lib/agent-relay.mjs, because Windows caps the command line of such a start. With
// it unset, it is a plain spawn, so tests, other machines and the time before setup work as they do now.
// Either way the program gets the allowlisted environment below, never `...process.env`.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PKG, HOME, config } from './home.mjs';
import { sharedEnv } from './agent-shares.mjs';

export const AGENT_ROOT = 'C:\\atelier-agent';

// Atelier running from a temporary folder (every test, any trial dashboard) never writes to or prunes the real
// agents' folder, which belongs to the owner's live install. It did once (66uc): a test switched over with no
// agentRoot, and every run of it left the account's claude.cmd pointing at an 8-byte stand-in.
export function checkRoot(root, home = HOME) {
  const real = p => { try { return fs.realpathSync.native(p).toLowerCase(); } catch { return path.resolve(p).toLowerCase(); } };
  if (real(root) === real(AGENT_ROOT) && (real(home) + path.sep).startsWith(real(os.tmpdir()) + path.sep)) {
    throw new Error(`this Atelier runs from a temporary folder, so it leaves ${AGENT_ROOT} alone`);
  }
}

// Keys of the owner's that no agent gets under its own account, whatever a project's settings say (A-79).
export const WITHHELD = ['OBSIDIAN_API_KEY'];

// Harmless machine-wide variables programs expect (cmd needs ComSpec, node and git need SystemRoot, PATHEXT finds
// programs). Nothing from the owner's profile, and no USERNAME or COMPUTERNAME-style identity copied across.
const SYSTEM_VARS = [
  'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'OS',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION',
  'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData',
  'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432',
];

// The agent side's settings. account is '' until `atelier setup agent-account` has run and the owner turned it on.
export function agentSetup(cfg = config()) {
  const root = cfg.agentRoot || AGENT_ROOT;
  return { account: cfg.agentAccount || '', root, credFile: path.join(HOME, 'agent-account.xml') };
}

const norm = p => path.resolve(p).toLowerCase().replace(/\\+$/, '');
const under = (p, dir) => { const a = norm(p), b = norm(dir); return a === b || a.startsWith(b + path.sep); };

// The folder git.exe is in, from the owner's Path (Git for Windows' cmd folder), else its usual place.
function gitDir() {
  for (const d of (process.env.Path || process.env.PATH || '').split(path.delimiter)) {
    if (d && fs.existsSync(path.join(d, process.platform === 'win32' ? 'git.exe' : 'git'))) return d;
  }
  return path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd');
}

// Started from Git Bash, Atelier finds git in mingw64\bin, and the agents' Path gets that folder alone: there, git
// can't start the helper a clone needs and crashes (h8wz). Git's cmd\git.exe sets its own Path, so use that folder.
function gitCmdDir(d) {
  if (!/[\\/]mingw(32|64)[\\/]bin[\\/]?$/i.test(d)) return d;
  const cmd = path.resolve(d, '..', '..', 'cmd');
  return fs.existsSync(path.join(cmd, 'git.exe')) ? cmd : d;
}

// ImageMagick installs for the whole PC, so the account can run it where it is once it is on its Path (projects call
// `magick`). The owner's Path first, else Program Files, since a scheduled tick's Path can be older than the install.
// '' when it isn't installed.
export function magickDir(env = process.env) {
  const has = d => fs.existsSync(path.join(d, 'magick.exe'));
  const onPath = (env.Path || env.PATH || '').split(path.delimiter).find(d => d && !under(d, os.homedir()) && has(d));
  if (onPath) return onPath;
  const base = env.ProgramFiles || 'C:\\Program Files';
  let names = [];
  try { names = fs.readdirSync(base); } catch { return ''; }
  const found = names.filter(n => /^ImageMagick-/i.test(n) && has(path.join(base, n))).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return found.length ? path.join(base, found[0]) : '';
}

// The agents' copy of Python (lib/agentcli.mjs publishPython): tools\python\<id>\, with current.json naming the one
// in use. '' before the first copy.
export const pythonRoot = root => path.join(root, 'tools', 'python');
export function pythonDir(root) {
  try {
    const { id } = JSON.parse(fs.readFileSync(path.join(pythonRoot(root), 'current.json'), 'utf8'));
    const dir = path.join(pythonRoot(root), String(id));
    return fs.existsSync(path.join(dir, 'python.exe')) ? dir : '';
  } catch { return ''; }
}

// Rebuilt, never copied: the agent's own shim folder first (so `atelier` is the agent's CLI copy), then node's
// and git's folders and Windows' own, then ImageMagick's and the Python copy (last, so neither stands in for another
// program, and a project's own .venv, put in front of the Path, still wins).
// Anything under the owner's profile is dropped: the agent can't run it, and it is where an owner-only tool or a
// planted program would sit.
// cmdGit is off only for runs as the owner (no agentAccount), which keep the folder git was found in.
export function agentPath(root, { node = process.execPath, git = gitDir(), cmdGit = true, magick = magickDir(), python = '' } = {}) {
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const dirs = [
    path.join(root, 'tools', 'bin'), path.dirname(node), cmdGit ? gitCmdDir(git) : git,
    path.join(sys, 'System32'), sys, path.join(sys, 'System32', 'Wbem'), path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0'),
    magick, python,
  ];
  const seen = new Set();
  return dirs.filter(d => d && !under(d, os.homedir()) && !seen.has(norm(d)) && seen.add(norm(d))).join(path.delimiter);
}

// The whole environment an agent program gets. `vars` are the task's own (ATELIER_* and the project's run keys,
// from runner.taskVars); everything else is set here. ATELIER_ROLE and ATELIER_TASK are only hints: the drop
// folder, not a variable, says who an agent is (design section 2). `project` picks the read-only copies; a check
// passes it on its own, because ATELIER_PROJECT in a check's environment would change what the check sees
// (Atelier's own suite and lib/guard.mjs read it).
export function agentEnv(vars = {}, setup = agentSetup(), project = vars.ATELIER_PROJECT) {
  const { root, account } = setup;
  const home = path.join(root, 'home');
  const env = {};
  for (const k of SYSTEM_VARS) if (process.env[k] !== undefined) env[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) if (v !== undefined && !/^path$/i.test(k)) env[k] = String(v);
  // As the account, a program gets TEMP, TMP and UV_CACHE_DIR in the account's own Windows profile instead. The relay
  // sets those (lib/agent-relay.mjs accountFolders): only the account can make them, and only it can ask Windows
  // which folder its profile is.
  const temp = path.join(home, 'temp');
  const python = account ? pythonDir(root) : '';
  Object.assign(env, {
    Path: agentPath(root, { cmdGit: !!account, python }),
    TEMP: temp, TMP: temp,
    USERPROFILE: home, HOME: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
    ATELIER_AGENT: '1',
    ATELIER_HOME: root,
    ATELIER_VIEW: path.join(root, 'view'),
  });
  if (account) {
    env.USERNAME = account;
    // pytest makes its cache in the clone, as a private folder Windows refuses the account, and never ends a finished run.
    env.PYTEST_ADDOPTS = [env.PYTEST_ADDOPTS, '-p no:cacheprovider'].filter(Boolean).join(' ');
    // uv hard-links packages from its cache into a project's .venv, and a hard link keeps the rights of where the
    // cache is: the account's profile, which shuts the owner out. The owner then couldn't delete an agent's checkout.
    // A copy takes the rights of the folder it lands in.
    env.UV_LINK_MODE = 'copy';
    // The Python on the Path is there for add-on hooks. uv would otherwise build a project's .venv on it instead of
    // fetching the version the project asks for, as it did before there was one.
    if (python) env.UV_PYTHON_PREFERENCE ||= 'only-managed';
    // security-guidance keeps its state, and the packages its reviewer installs, in folders private to their user.
    // Python is refused those under the agent root (gap 2), where its default is, so they go in the account's own
    // profile, which is beside the owner's. Left alone if there is no such folder: nothing could make one there.
    const profile = path.join(path.dirname(os.homedir()), account);
    if (fs.existsSync(profile)) env.SECURITY_WARNINGS_STATE_DIR ||= path.join(profile, 'AppData', 'Local', 'atelier', 'security');
    for (const k of Object.keys(env)) if (WITHHELD.includes(k.toUpperCase())) delete env[k];
    // The one project that uses each of the owner's read-only copies is pointed at it (lib/agent-shares.mjs).
    Object.assign(env, sharedEnv(root, project));
  }
  return env;
}

// One argument as Windows programs parse it (the C runtime's rules, as node itself quotes for spawn).
export function quoteArg(a) {
  a = String(a);
  if (a === '') return '""';
  if (!/[\s"]/.test(a)) return a;
  let out = '"', slashes = 0;
  for (const ch of a) {
    if (ch === '\\') { slashes++; continue; }
    out += ch === '"' ? '\\'.repeat(slashes * 2 + 1) + '"' : '\\'.repeat(slashes) + ch;
    slashes = 0;
  }
  return out + '\\'.repeat(slashes * 2) + '"';
}

// Finds a program on the agent's Path, as the agent account would, so the owner's own copy is never picked.
export function resolveOn(exe, Path, pathext = process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD') {
  if (path.isAbsolute(exe)) return exe;
  const names = path.extname(exe) ? [exe] : pathext.split(';').filter(Boolean).map(e => exe + e.toLowerCase());
  for (const d of Path.split(path.delimiter)) {
    for (const n of names) { const f = path.join(d, n); if (fs.existsSync(f)) return f; }
  }
  return null;
}

export const claudeShimFile = root => path.join(root, 'tools', 'bin', 'claude.cmd');

// The exe behind claude's published shim (lib/agentcli.mjs publishClaude), so it is started directly: a .cmd runs
// through cmd.exe, which would split claude's JSON arguments at & | < > and expand %names% in them. Any other
// program is returned as found.
export function unshim(file, root) {
  if (!file || norm(file) !== norm(claudeShimFile(root))) return file;
  const target = fs.readFileSync(file, 'utf8').match(/^"([^"\r\n]+\.exe)" %\*/m)?.[1];
  if (!target) throw new Error(`${file} doesn't name a claude.exe. Delete it and run atelier setup agent-account again.`);
  return target;
}

const POWERSHELL =path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// Starts `exe args` for an agent and returns the ChildProcess. Write to its stdin, read its stdout and stderr,
// and kill it with killTree(child.pid) exactly as with spawn.
//   opts.cwd   the program's working folder
//   opts.vars  the task's own variables (see agentEnv)
//   opts.mode  'stream' (default: all three streams piped) or 'console' (its own hidden console and no pipes,
//              for claude --remote-control; through the bridge, stdout carries one line {"pid": n})
//   opts.self  tests only: go through the bridge but as the current user, to prove the bridge on any PC
export function spawnAgent(exe, args = [], opts = {}) {
  const { cwd, vars = {}, mode = 'stream', self = false } = opts;
  const setup = agentSetup();
  const env = agentEnv(vars, setup);
  if (!setup.account && !self) {
    return spawn(exe, args, { cwd, env, windowsHide: true, stdio: mode === 'console' ? ['ignore', 'ignore', 'ignore'] : 'pipe' });
  }
  if (process.platform !== 'win32') throw new Error('The agent account only works on Windows. Turn agentAccount off in config.json on this machine.');
  const file = unshim(resolveOn(exe, env.Path), setup.root);
  if (!file) throw new Error(`${exe} isn't on the agent account's Path (${env.Path}). Put it in ${path.join(setup.root, 'tools', 'bin')}.`);
  const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(PKG, 'lib', 'bridge.ps1')], {
    windowsHide: true, stdio: 'pipe',
  });
  const request = { exe: file, argline: args.map(quoteArg).join(' '), cwd: cwd || setup.root, env, mode };
  if (self) request.self = true; else request.credFile = setup.credFile;
  child.stdin.write(JSON.stringify(request) + '\n');
  if (mode === 'console') child.stdin.end();
  return child;
}
