// The agent account's own copy of the Atelier CLI (R-23 stage 2; docs/agent-account-design.md section 3, step 6).
// Why: today `atelier` resolves through %APPDATA%\npm into the main checkout, both inside the owner's profile, and
// the agent account can't even traverse there (trial check 4: node and git examine every folder above them). So the
// owner side publishes the committed CLI into C:\atelier-agent\tools\atelier\<sha>\ and points one shim,
// tools\bin\atelier.cmd (first on the agent's Path, lib/bridge.mjs agentPath), at it.
//   publish(): if the checkout's HEAD has no folder yet, export that commit (git archive, so an uncommitted edit in
//              the live checkout never reaches agents) into a temp folder, rename it to <sha>\, then repoint the shim.
//              An unchanged HEAD does nothing. The tick calls it once the agent account is turned on.
//   prune():   the tick removes old versions, keeping the newest two and any that may still have a run on them.
// A process already running keeps the folder it started from: a version is never changed after it is published.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { PKG, config, writeJson, readJson, renameRetry } from './home.mjs';
import * as gitx from './git.mjs';
import * as agentgit from './agentgit.mjs';
import * as project from './project.mjs';
import * as guard from './guard.mjs';
import { advanceBase } from './sync.mjs';
import { agentSetup, checkRoot, claudeShimFile, pythonDir, pythonRoot } from './bridge.mjs';
import { startShares, stateFile as sharesState } from './agent-shares.mjs';
export { checkRoot, claudeShimFile };

// What agents run: the CLI and what it reads at run time. No .git, no tests, no dashboard.
export const PARTS = ['bin', 'lib', 'roles', 'prompts', 'templates', 'kits', 'package.json'];
const STAMP = 'published.json';

export const toolsDir = root => path.join(root, 'tools', 'atelier');
export const shimFile = root => path.join(root, 'tools', 'bin', 'atelier.cmd');

// The shim's whole text. node by its full path, so the agent's Path order can't swap in another node.
export function shimText(root, sha, node = process.execPath) {
  return `@echo off\r\n"${node}" "${path.join(toolsDir(root), sha, 'bin', 'atelier.mjs')}" %*\r\n`;
}

// The same for Git Bash, which never looks for a .cmd (npm puts such a pair beside each other too). Claude runs its
// hooks and its Bash tool there, so without this every `atelier` in them was "command not found" under the account:
// the guard never looked at a command, and a lead never got its orders, the owner's messages or its watch.
export const bashShimFile = root => path.join(root, 'tools', 'bin', 'atelier');
export function bashShimText(root, sha, node = process.execPath) {
  const q = f => `'${f.replace(/\\/g, '/').replaceAll("'", `'\\''`)}'`;
  return `#!/bin/sh\nexec ${q(node)} ${q(path.join(toolsDir(root), sha, 'bin', 'atelier.mjs'))} "$@"\n`;
}

// Windows' own tar (bsdtar). Git for Windows' GNU tar may come first on Path, and it reads "C:\..." as a remote host.
const SYS = exe => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe);
const TAR = process.platform === 'win32' ? SYS('tar.exe') : 'tar';

// Publishes the CLI, then claude (publishClaude below). Returns { sha, published: bool, shim: bool, claude,
// claudeError }: published and shim are true when either of the two changed. Throws with a plain reason when the CLI
// export fails. A claude that can't be published only sets claudeError, so the CLI still follows main.
export function publish({ repo = PKG, root = agentSetup().root, node = process.execPath, source } = {}) {
  checkRoot(root);
  const cli = publishCli({ repo, root, node });
  let claude = null, claudeError = '';
  try { claude = publishClaude({ root, ...(source === undefined ? {} : { source }) }); } catch (e) { claudeError = e.message; }
  return { sha: cli.sha, published: cli.published || !!claude?.published, shim: cli.shim || !!claude?.shim, claude, claudeError };
}

function publishCli({ repo, root, node }) {
  const sha = gitx.must(repo, 'rev-parse', 'HEAD');
  const base = toolsDir(root);
  const dir = path.join(base, sha);
  let published = false;
  if (!fs.existsSync(path.join(dir, STAMP))) {
    fs.mkdirSync(base, { recursive: true });
    const tmp = path.join(base, `.${sha}.${process.pid}.tmp`);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    const tar = `${tmp}.tar`;
    try {
      const parts = PARTS.filter(p => gitx.git(repo, 'cat-file', '-e', `${sha}:${p}`).ok);
      gitx.must(repo, 'archive', '--format=tar', '-o', tar, sha, '--', ...parts);
      const x = spawnSync(TAR, ['-xf', tar, '-C', tmp], { encoding: 'utf8', windowsHide: true });
      if (x.status !== 0) throw new Error(`unpacking the agent's CLI copy failed: ${(x.stderr || x.error?.message || '').trim()}`);
      writeJson(path.join(tmp, STAMP), { sha, at: new Date().toISOString() });
      // A half-made folder from a crashed publish has no stamp: clear it, then move the finished one in.
      fs.rmSync(dir, { recursive: true, force: true });
      renameRetry(tmp, dir);
      published = true;
    } finally {
      fs.rmSync(tar, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const cmd = writeShim(shimFile(root), shimText(root, sha, node));
  return { sha, published, shim: writeShim(bashShimFile(root), bashShimText(root, sha, node)) || cmd };
}

// Repoints a shim in tools\bin. Returns whether it changed.
function writeShim(file, text) {
  if (readText(file) === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  renameRetry(tmp, file);
  return true;
}

// ---- claude on the agent's Path ----
// Why: the owner's claude is installed in their profile (~\.local\bin), which the agent account can't traverse, so
// spawnAgent found no `claude` at all. It is published like the CLI: copied to tools\claude\<size-mtime>\claude.exe
// (a new id after every claude update; hashing 300 MB each tick would be too slow), with tools\bin\claude.cmd
// pointing at it. The shim is for the agents' own shells; spawnAgent starts the exe it names (lib/bridge.mjs).
export const claudeDir = root => path.join(root, 'tools', 'claude');
export const claudeShimText = (root, id) => `@echo off\r\n"${path.join(claudeDir(root), id, 'claude.exe')}" %*\r\n`;

// The owner's claude.exe: ATELIER_CLAUDE if it names one, else the first on Path (the native install, or the exe
// inside npm's global package), else the two usual places (the scheduled tick's Path can be older than the install).
// '' when there is none.
export function ownerClaude({ env = process.env, home = os.homedir(), root = agentSetup().root } = {}) {
  const npm = d => path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const isExe = f => /\.exe$/i.test(f) && fs.statSync(f, { throwIfNoEntry: false })?.isFile();
  if (env.ATELIER_CLAUDE) return isExe(env.ATELIER_CLAUDE) ? env.ATELIER_CLAUDE : '';
  const ours = path.resolve(root).toLowerCase() + path.sep;
  const dirs = (env.Path || env.PATH || '').split(path.delimiter).filter(d => d && !(path.resolve(d).toLowerCase() + path.sep).startsWith(ours));
  const found = [
    ...dirs.flatMap(d => [path.join(d, 'claude.exe'), npm(d)]),
    path.join(home, '.local', 'bin', 'claude.exe'),
    npm(path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm')),
  ].find(isExe);
  return found || '';
}

// Returns { id, published: bool, shim: bool }. Throws with a plain reason when there is nothing to copy.
export function publishClaude({ root = agentSetup().root, source = ownerClaude({ root }) } = {}) {
  checkRoot(root);
  if (!source) throw new Error("claude.exe wasn't found on this PC, so agents can't run it. Install Claude Code, then run atelier setup agent-account again.");
  const before = fs.statSync(source);
  const id = `${before.size}-${Math.round(before.mtimeMs)}`;
  const dir = path.join(claudeDir(root), id);
  let published = false;
  if (!fs.existsSync(path.join(dir, STAMP))) {
    fs.mkdirSync(claudeDir(root), { recursive: true });
    const tmp = path.join(claudeDir(root), `.${id}.${process.pid}.tmp`);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    try {
      fs.copyFileSync(source, path.join(tmp, 'claude.exe'));
      // claude updates itself: a copy taken halfway through that must not be published.
      const after = fs.statSync(source);
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error('claude changed while it was being copied; the next pass takes it again.');
      writeJson(path.join(tmp, STAMP), { id, source, at: new Date().toISOString() });
      fs.rmSync(dir, { recursive: true, force: true });
      renameRetry(tmp, dir);
      published = true;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { id, published, shim: writeShim(claudeShimFile(root), claudeShimText(root, id)) };
}

// ---- programs and add-ons agents would otherwise be without (docs/agent-account-gaps.md, gaps 3, 5 and 6) ----
// Why: uv, ffmpeg and ffprobe, and Claude Code's add-on catalog, sit in the owner's profile, which the account can't
// open: voice-assistant couldn't set up, and designers and reviewers silently lost their add-ons. Copies go in
// tools\bin and tools\plugins. gh and tailscale are left out on purpose: the owner side runs those, and gh would need
// the owner's sign-in. The scheduler asks on every pass, so an unchanged source costs a few stats and nothing else.
// security-guidance's hooks also need a Python 3, so one of the owner's is copied too (publishPython below).
export const TOOL_NAMES = ['uv', 'ffmpeg', 'ffprobe'];
export const PLUGIN_NAMES = ['frontend-design', 'security-guidance'];
export const pluginDir = (root, name) => path.join(root, 'tools', 'plugins', name);
// Where lib/toolkit.mjs takes an add-on from.
const catalogDir = home => path.join(home, '.claude', 'plugins', 'marketplaces', 'claude-plugins-official', 'plugins');

const statOf = f => { try { return fs.statSync(f); } catch { return null; } };
const sameFile = (a, b) => a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2; // a copy keeps the source's time

// The owner's own copy of a program, '' when there is none. A scoop shim only names the real exe, which is what gets
// copied: a copied shim would still point back into the owner's profile. The two usual places are looked in too,
// since a scheduled tick's Path can be older than the install.
export function ownerTool(name, { env = process.env, home = os.homedir(), root = agentSetup().root } = {}) {
  const ours = path.resolve(root).toLowerCase() + path.sep;
  const dirs = [
    ...(env.Path || env.PATH || '').split(path.delimiter).filter(d => d && !(path.resolve(d).toLowerCase() + path.sep).startsWith(ours)),
    path.join(home, '.local', 'bin'),
    path.join(env.SCOOP || path.join(home, 'scoop'), 'shims'),
  ];
  for (const d of dirs) {
    let file = path.join(d, `${name}.exe`);
    if (!statOf(file)?.isFile()) continue;
    const shim = readText(path.join(d, `${name}.shim`));
    if (shim !== null) file = shim.match(/^\s*path\s*=\s*"?([^"\r\n]+?)"?\s*$/m)?.[1] || '';
    if (file && statOf(file)?.isFile()) return file;
  }
  return '';
}

// Copies `source` to tools\bin\<name>.exe unless the copy there is already it. Returns whether it copied. A program
// an agent is running can't be overwritten on Windows but can be renamed, so the old one steps aside first.
function publishTool(name, source, root) {
  const dest = path.join(root, 'tools', 'bin', `${name}.exe`);
  const want = fs.statSync(source), have = statOf(dest);
  if (have && sameFile(have, want)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(source, tmp);
    fs.utimesSync(tmp, want.atimeMs / 1000, want.mtimeMs / 1000);
    if (!sameFile(fs.statSync(source), want)) throw new Error(`${name} changed while it was being copied; the next pass takes it again.`);
    if (have) renameRetry(dest, `${dest}.${process.pid}-${Date.now()}.old`);
    renameRetry(tmp, dest);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return true;
}

// Every file of an add-on as [path inside it, size, time], in a steady order. Left out: its own tests, and what Python
// writes beside it as the owner uses it. Links are left behind too: one could point anywhere in the owner's profile,
// and its target would be copied to where agents can read it.
function pluginFiles(dir, rel = '') {
  const out = [];
  for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.name === '.git' || d.name === '__pycache__' || p === 'tests') continue;
    if (d.isDirectory()) out.push(...pluginFiles(dir, p));
    else if (d.isFile()) { const st = fs.statSync(path.join(dir, p)); out.push([p, st.size, Math.round(st.mtimeMs)]); }
  }
  return out;
}

// Copies one add-on to tools\plugins\<name> unless the copy there is already it. The new folder is made beside it and
// swapped in, so agents never see half of one. Returns { dir, published }.
export function publishPlugin(name, { root = agentSetup().root, source = path.join(catalogDir(os.homedir()), name) } = {}) {
  checkRoot(root);
  const dir = pluginDir(root, name);
  const files = pluginFiles(source);
  const id = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
  if (readJson(path.join(dir, STAMP), {}).id === id) return { dir, published: false };
  const base = path.dirname(dir);
  const tmp = path.join(base, `.${name}.${process.pid}.tmp`);
  fs.mkdirSync(base, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    for (const [rel] of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.copyFileSync(path.join(source, rel), path.join(tmp, rel));
    }
    writeJson(path.join(tmp, STAMP), { id, source, at: new Date().toISOString() });
    if (fs.existsSync(dir)) renameRetry(dir, path.join(base, `.${name}.${process.pid}-${Date.now()}.old`));
    renameRetry(tmp, dir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { dir, published: true };
}

// ---- the Python add-on hooks run on ----
// Why: security-guidance's hooks are Python, the owner's sits in their profile and the account's Path had none, so
// agents silently lost their security warnings (6yv4 review). The copy is the interpreter and its standard library
// only: none of the owner's installed packages. It keeps venv and ensurepip, which the add-on's reviewer needs.
const PY_SKIP = /^Lib\/(site-packages|test|idlelib|tkinter|turtledemo)$/i;

// A full CPython 3.10+ install in `dir`, as { dir, minor, dll }, or null. A virtual environment has no Lib\os.py, the
// Store's aliases no dll, and a conda install needs far more than its folder.
function pythonAt(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  const dll = names.find(n => /^python3\d\d\.dll$/i.test(n));
  const minor = Number(dll?.match(/3(\d\d)/)[1]);
  const ok = minor >= 10 && !names.includes('conda-meta') && statOf(path.join(dir, 'python.exe'))?.isFile() && statOf(path.join(dir, 'Lib', 'os.py'))?.isFile();
  return ok ? { dir, minor, dll: path.join(dir, dll) } : null;
}

// The owner's newest Python, found by looking (starting one on every scheduler pass would cost too much): the Python
// install manager's, python.org's for one user or all, any on the Path, then uv's. '' when there is none.
export function ownerPython({ env = process.env, home = os.homedir(), root = agentSetup().root } = {}) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const within = (base, pattern) => {
    try { return fs.readdirSync(base).filter(n => pattern.test(n)).sort().reverse().map(n => path.join(base, n)); } catch { return []; }
  };
  const ours = path.resolve(root).toLowerCase() + path.sep;
  const found = [
    ...within(path.join(local, 'Python'), /^pythoncore-3\.\d+-64$/i),
    ...within(path.join(local, 'Programs', 'Python'), /^Python3\d+$/i),
    ...(env.ProgramFiles ? within(env.ProgramFiles, /^Python3\d+$/i) : []),
    ...(env.Path || env.PATH || '').split(path.delimiter).filter(d => d && !(path.resolve(d).toLowerCase() + path.sep).startsWith(ours)),
    ...within(path.join(roaming, 'uv', 'python'), /^cpython-3\.\d+\.\d+-windows-x86_64/i),
  ].map(pythonAt).filter(Boolean);
  return found.sort((a, b) => b.minor - a.minor)[0]?.dir || ''; // a stable sort: the first place wins a tie
}

// The files of a Python install the copy takes, as paths inside it. Links are left behind, as for add-ons.
function pythonFiles(dir, rel = '') {
  const out = [];
  for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) { if ((rel || /^(DLLs|Lib)$/i.test(p)) && !PY_SKIP.test(p)) out.push(...pythonFiles(dir, p)); }
    // At the top only the interpreter and its dlls are wanted.
    else if (d.isFile() && (rel || /^(python\.exe|.+\.dll|LICENSE\.txt)$/i.test(p))) out.push(p);
  }
  return out;
}

// Copies `source` to tools\python\<id> unless it is there already, and points current.json at it. A new folder for
// each update, because Windows won't replace one a hook is running from. The id covers every file, not just the dll:
// a pass can land while the owner is installing Python, and that half copy must be replaced by a later one. What
// Python caches as the owner uses it is copied but not counted. Returns { dir, published }.
export function publishPython({ root = agentSetup().root, source } = {}) {
  checkRoot(root);
  const py = pythonAt(source);
  if (!py) throw new Error(`${source} isn't a full Python 3.10 or newer.`);
  const files = pythonFiles(source);
  const stats = files.filter(p => !p.includes('__pycache__/')).map(p => { const s = fs.statSync(path.join(source, p)); return [p, s.size, Math.round(s.mtimeMs)]; });
  const id = `3.${py.minor}-${createHash('sha256').update(JSON.stringify(stats)).digest('hex').slice(0, 16)}`;
  const base = pythonRoot(root);
  const dir = path.join(base, id);
  let published = false;
  if (!fs.existsSync(path.join(dir, STAMP))) {
    const tmp = path.join(base, `.${id}.${process.pid}.tmp`);
    fs.mkdirSync(base, { recursive: true });
    fs.rmSync(tmp, { recursive: true, force: true });
    try {
      for (const p of files) {
        fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
        fs.copyFileSync(path.join(source, p), path.join(tmp, p));
      }
      fs.mkdirSync(path.join(tmp, 'Lib', 'site-packages'), { recursive: true });
      writeJson(path.join(tmp, STAMP), { id, source, at: new Date().toISOString() });
      fs.rmSync(dir, { recursive: true, force: true });
      renameRetry(tmp, dir);
      published = true;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const pointer = path.join(base, 'current.json');
  if (readJson(pointer, {}).id !== id) { writeJson(pointer, { id }); published = true; }
  return { dir, published };
}

// Removes what earlier swaps set aside. A program or folder still in use stays for a later pass.
function clearAside(dir, pattern) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (pattern.test(n)) try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch { /* next pass */ }
  }
}

// Everything above. What the owner doesn't have is skipped quietly; a copy that fails is reported in `errors` and
// doesn't stop the others. Returns { published: bool, errors }.
export function publishExtras({ root = agentSetup().root, env = process.env, home = os.homedir() } = {}) {
  checkRoot(root);
  const errors = [];
  let published = false;
  const attempt = (what, copy) => {
    try { published = copy() || published; } catch (e) { errors.push(`could not copy ${what} for the agents: ${e.message}`); }
  };
  for (const name of TOOL_NAMES) {
    const source = ownerTool(name, { env, home, root });
    if (source) attempt(name, () => publishTool(name, source, root));
  }
  const python = ownerPython({ env, home, root });
  if (python) attempt('Python', () => publishPython({ root, source: python }).published);
  for (const name of PLUGIN_NAMES) {
    const source = path.join(catalogDir(home), name);
    if (statOf(source)?.isDirectory()) attempt(`the ${name} add-on`, () => publishPlugin(name, { root, source }).published);
  }
  clearAside(path.join(root, 'tools', 'bin'), /\.exe\.[\d-]+\.(old|tmp)$/);
  clearAside(path.join(root, 'tools', 'plugins'), /^\..+\.[\d-]+\.(old|tmp)$/);
  clearAside(pythonRoot(root), /^\..+\.\d+\.tmp$/);
  return { published, errors };
}

// The tick's entry points: nothing at all until the agent account is turned on (config.agentAccount),
// so other machines, tests and the time before setup never touch C:\atelier-agent.
// The programs and add-ons (half a gigabyte) also wait for the account's password file: without it nothing can start
// as the account, so nothing could use them. So do the read-only copies of the owner's test models and artwork
// (lib/agent-shares.mjs), which are only started here: they copy in a process of their own.
// A failed copy of those goes into `notes` (the tick's list of changes) in its own words and is not thrown: the tick
// prefixes whatever it catches with "could not publish the agents' CLI copy", which is wrong for models or artwork.
// Real publishing errors (claude, uv, add-ons) still throw. `home`, `env` and `credFile` are for tests: where the owner's things and the password file are.
export function tickPublish(cfg = config(), notes = [], { home = os.homedir(), env = process.env, credFile = agentSetup(cfg).credFile } = {}) {
  if (!cfg.agentAccount) return null;
  const { root } = agentSetup(cfg);
  const r = publish({ root });
  const extras = fs.existsSync(credFile) ? publishExtras({ root, home, env }) : { published: false, errors: [] };
  const errors = [r.claudeError, ...extras.errors];
  if (fs.existsSync(credFile)) {
    startShares({ root, home });
    notes.push(...(readJson(sharesState(root), {}).errors || [])); // what the last copying pass couldn't do
  }
  if (errors.some(Boolean)) throw new Error(errors.filter(Boolean).join(' ')); // so the tick's log says why agents can't start, or work poorer
  return { ...r, published: r.published || extras.published };
}
export function tickPrune(cfg = config()) {
  if (!cfg.agentAccount) return [];
  const root = agentSetup(cfg).root;
  return [...prune({ root }), ...pruneClaude({ root }), ...prunePython({ root })];
}

// A run's receipts\ (design section 3): the owner side writes ingest receipts there and the agent may only read
// them, but runs\<id>\ passes Modify down to everything in it. So this one folder gets its own rights, inheritance
// broken: SYSTEM, administrators and the owner full, `account` (a name or *SID) read. Make it before the agent's
// first run: once sealed, the agent can't delete or replace it (Modify on the parent doesn't include delete-child).
// Idempotent. Throws with icacls's own words if Windows refuses.
export function sealReceipts(runFolder, account = agentSetup().account) {
  if (!account) throw new Error('No agent account is set up yet, so there is no one to seal receipts\\ against. Run atelier setup agent-account first.');
  const dir = path.join(runFolder, 'receipts');
  // A junction planted at either name would carry icacls's new rights onto whatever it points at (an owner folder).
  for (const p of [runFolder, dir]) {
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (st && (st.isSymbolicLink() || !st.isDirectory())) throw new Error(`${p} is a link, junction or file, not a folder, so it was left alone. Remove it and start the task again.`);
  }
  fs.mkdirSync(dir, { recursive: true });
  const me = spawnSync(SYS('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout?.match(/"(S-1-[\d-]+)"/)?.[1];
  if (!me) throw new Error('could not read your own Windows account id (whoami /user)');
  const r = spawnSync(SYS('icacls.exe'), [dir, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)(F)', '*S-1-5-32-544:(OI)(CI)(F)', `*${me}:(OI)(CI)(F)`, `${account}:(OI)(CI)(RX)`], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`could not seal ${dir}: ${(r.stdout + r.stderr).trim()}`);
  return dir;
}

function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }

// The published folders under `base` whose names look like ids, newest first.
function published(base, pattern) {
  let names = [];
  try { names = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && pattern.test(d.name)).map(d => d.name); } catch { return []; }
  return names.map(id => ({ id, at: Date.parse(readJson(path.join(base, id, STAMP), {}).at || 0) || 0 })).sort((a, b) => b.at - a.at);
}

// Every published version of the CLI, newest first.
export function versions(root = agentSetup().root) {
  return published(toolsDir(root), /^[0-9a-f]{40,64}$/).map(v => ({ sha: v.id, at: v.at }));
}

// Removes old folders under `base`: all but the newest `keep`, the one `inUse`, and any replaced within graceMin.
function pruneFolders(base, list, { keep, inUse, now, graceMin }) {
  const removed = [];
  for (let i = keep; i < list.length; i++) {
    const v = list[i], replacedAt = list[i - 1].at;
    if (v.id === inUse || now - replacedAt < graceMin * 60_000) continue;
    try { fs.rmSync(path.join(base, v.id), { recursive: true, force: true }); removed.push(v.id); } catch { /* next pass */ }
  }
  return removed;
}

const graceDefault = () => Math.max(60, 2 * (config().iterationTimeoutMin || 45));

// Keeps the newest `keep`, and any version replaced less than `graceMin` minutes ago: an agent command or a run's
// iteration that started from it may still be going (iterations stop at iterationTimeoutMin). Also keeps whatever
// the shim points at, whatever its stamp says. Returns the shas removed. A folder Windows won't delete yet stays
// for the next pass.
export function prune({ root = agentSetup().root, keep = 2, now = Date.now(), graceMin = graceDefault() } = {}) {
  checkRoot(root);
  const list = versions(root).map(v => ({ id: v.sha, at: v.at }));
  return pruneFolders(toolsDir(root), list, { keep, inUse: current(root), now, graceMin });
}

// claude's copies are about 300 MB each, so only the newest stays (plus any a run may still be on: the grace time,
// and Windows refuses to delete a running exe).
export function pruneClaude({ root = agentSetup().root, keep = 1, now = Date.now(), graceMin = graceDefault() } = {}) {
  checkRoot(root);
  const inUse = (readText(claudeShimFile(root)) || '').match(/[\\/](\d+-\d+)[\\/]claude\.exe/)?.[1] || '';
  return pruneFolders(claudeDir(root), published(claudeDir(root), /^\d+-\d+$/), { keep, inUse, now, graceMin });
}

// Python's copies: the newest two, the one in use, and any a run may still be on.
export function prunePython({ root = agentSetup().root, keep = 2, now = Date.now(), graceMin = graceDefault() } = {}) {
  checkRoot(root);
  const base = pythonRoot(root);
  return pruneFolders(base, published(base, /^3\.\d+-[0-9a-f]{16}$/), { keep, inUse: path.basename(pythonDir(root)), now, graceMin });
}

// The version the shim points at: what every agent command runs from right now. '' before the first publish.
export function current(root = agentSetup().root) {
  return (readText(shimFile(root)) || '').match(/[\\/]([0-9a-f]{40,64})[\\/]bin[\\/]atelier\.mjs/)?.[1] || '';
}

// claude's arguments as the agent account can use them (build step 8). They name files in the owner's checkout
// (the standing orders, the bundled kits) and in the owner's profile (the plugin catalogue), and the account can't
// traverse into either (trial check 4), so claude would start without its orders. A file of the checkout becomes
// the same file in the published copy (published now if nothing is yet); a `--plugin-dir` under the owner's profile
// becomes the agents' copy of that add-on (PLUGIN_NAMES), and any other is dropped, since the account's own plugins
// live in its home\claude. Unchanged until the account is on.
const inside = (p, dir) => { const r = path.relative(dir, p); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : null; };

// A file of the checkout as the agent reads it: the same file in the published copy.
function agentFile(file, cfg, pkg) {
  const root = agentSetup(cfg).root;
  return path.join(toolsDir(root), current(root) || publish({ root }).sha, path.relative(pkg, file));
}

// The toolkit's MCP settings name checkout files inside them (the browser tool's lib/playwright-gpu.json), where
// remapping the arguments can't reach. The original sits in the owner's ~/.atelier\runs\<id>\, which the account
// can't read at all (A-35: every task with MCP tools died at start on EPERM). So a copy, with those paths remapped,
// always goes in the agent's own run folder, <agent root>\runs\<id>\mcp.agent.json, and that is what's returned.
function agentMcpConfig(file, cfg, pkg) {
  const settings = readJson(file, null);
  if (!settings) return file;
  for (const server of Object.values(settings.mcpServers || {})) {
    server.args = server.args?.map(a => (path.isAbsolute(a) && inside(a, pkg) ? agentFile(a, cfg, pkg) : a));
  }
  const id = path.basename(path.dirname(file));
  if (!/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error(`${file} isn't in a run folder, so its MCP settings can't be handed to the agent account.`);
  const dir = path.join(agentSetup(cfg).root, 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  const copy = path.join(dir, 'mcp.agent.json');
  // The run folder is the agent's: opened exclusively, then renamed over whatever is there, so a planted link is
  // replaced and never written through.
  const tmp = `${copy}.${process.pid}-${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), { flag: 'wx' });
  renameRetry(tmp, copy);
  return copy;
}

// The agents' copy of an add-on in the owner's catalog, made or refreshed now; '' for one they don't get. If it can't
// be refreshed, the copy already there is better than none.
function agentPlugin(dir, cfg, home) {
  const name = inside(dir, catalogDir(home));
  if (!PLUGIN_NAMES.includes(name)) return '';
  const { root } = agentSetup(cfg);
  try { return publishPlugin(name, { root, source: dir }).dir; } catch {
    const have = pluginDir(root, name);
    return fs.existsSync(path.join(have, STAMP)) ? have : '';
  }
}

export function forAgent(args, cfg = config(), { pkg = PKG, home = os.homedir() } = {}) {
  if (!cfg.agentAccount) return args;
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (path.isAbsolute(a) && inside(a, pkg)) { out.push(agentFile(a, cfg, pkg)); continue; }
    if (a.startsWith('--mcp-config=')) { out.push(`--mcp-config=${agentMcpConfig(a.slice('--mcp-config='.length), cfg, pkg)}`); continue; }
    const next = String(args[i + 1] || '');
    if (a === '--plugin-dir' && path.isAbsolute(next) && inside(next, home) && !inside(next, pkg)) {
      i++;
      const own = agentPlugin(next, cfg, home);
      if (own) out.push(a, own);
      continue;
    }
    out.push(a);
  }
  return out;
}

// ---- the lead's checkout and its commits (design section 4, "The lead's commits"; build step 8) ----
// Today the lead commits planning docs straight onto the base branch in the owner's main checkout, which is the
// live install. As the agent it commits in clones\<project>\lead instead, on the clone's `lead` branch, and the
// owner-side `atelier lead` wrapper takes those commits onto the owner's base only when every one of them, and
// their sum, touches nothing but what the lead owns. A lead commit to lib/ would otherwise be code the owner runs.
// (Here rather than in lib/agentgit.mjs, which another role owns; it uses that module's clone helpers.)

export const LEAD_BRANCH = 'lead';
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export function leadRef(alias) {
  if (!SAFE.test(String(alias)) || String(alias).includes('..')) throw new Error(`"${alias}" can't be used as a project name for an agent clone.`);
  return `refs/agent/lead-${alias}`;
}
const fwd = p => path.resolve(p).replace(/\\/g, '/');
const NO_HOOKS = process.platform === 'win32' ? 'NUL' : '/dev/null';

// The ledger's exclude lines (as lib/ledger.mjs keeps them out of the owner repo).
const LEDGER_FILES = ['atelier/LEDGER.md', 'atelier/LEDGER-archive.md'];
const LEDGER_EXCLUDES = ["# atelier: the lead's ledger is local notes, never committed", ...LEDGER_FILES.map(f => `/${f}`), '# atelier: end of ledger'];

// Makes (or refreshes) the lead's checkout, all as the agent: the project's clone, then a worktree on `lead`
// started from the owner's base, with the owner's newest base merged in on every call (as the lead's own `git pull`
// would). The ledger stays out of the clone's git. Returns the checkout's folder.
export function ensureLeadCheckout(alias, repo, base = 'main', root = agentSetup().root) {
  const meta = { project: alias, repo, base };
  const L = agentgit.layout(agentgit.projectOf(meta), root);
  agentgit.exportBase(meta, root);
  if (!fs.existsSync(path.join(L.repo, '.git'))) {
    agentgit.agentMust(root, 'clone', '-q', '--no-checkout', fwd(L.base), fwd(L.repo));
    for (const k of ['user.name', 'user.email']) {
      const v = gitx.git(repo, 'config', k).out;
      if (v) agentgit.agentMust(L.repo, 'config', k, v);
    }
  } else agentgit.agentMust(L.repo, 'fetch', '-q', '--prune', 'origin');
  if (!fs.existsSync(path.join(L.lead, '.git'))) {
    const local = agentgit.agentGit(L.repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${LEAD_BRANCH}`).ok;
    if (local) agentgit.agentMust(L.repo, 'worktree', 'add', '-q', fwd(L.lead), LEAD_BRANCH);
    else agentgit.agentMust(L.repo, 'worktree', 'add', '-q', '-b', LEAD_BRANCH, fwd(L.lead), `origin/${base}`);
  }
  writeExcludes(L.lead, LEDGER_EXCLUDES);
  try { agentgit.mergeInCheckout(L.lead, [`origin/${base}`]); } catch { /* a conflict: the lead resolves it in its checkout */ }
  return L.lead;
}

// Adds lines to an agent checkout's exclude list, written as the agent (the clone is the agent's).
function writeExcludes(wt, lines) {
  const common = agentgit.agentGit(wt, 'rev-parse', '--path-format=absolute', '--git-common-dir').out;
  if (!common) return;
  const file = path.join(common, 'info', 'exclude');
  if ((readText(file) || '').includes(lines[0])) return;
  const text = readText(file) || '';
  const next = `${text.replace(/\s*$/, text ? '\n\n' : '')}${lines.join('\n')}\n`;
  const code = "const fs=require('fs'),p=require('path'),f=process.argv[1];fs.mkdirSync(p.dirname(f),{recursive:true});fs.writeFileSync(f,fs.readFileSync(0,'utf8'))";
  const r = agentgit.runAsAgent('node', ['-e', code, file], { input: next });
  if (r.status !== 0) throw new Error(`couldn't write the agent clone's exclude list: ${(r.stderr || r.error?.message || '').trim()}`);
}

// What a lead commit may touch: the lead's own globs (lib/project.mjs, atelier/** and the housekeeping files),
// minus the owner's charter and rulings (they change only through the CLI, owner side) and the ledger.
export function leadMayCommit(file) {
  const f = file.replace(/\\/g, '/');
  if ([...project.PROTECTED, ...LEDGER_FILES].some(p => p.toLowerCase() === f.toLowerCase())) return false;
  return project.ownsFor(null, 'lead').some(g => guard.matches(f, g));
}

// Takes the lead's new commits onto the owner's base, by the same guarded fetch as a task's work (no hook, no
// fsmonitor, nothing of the clone's runs: trial check 12), and only when
//   - they build on the owner's base as it is now (nothing the owner side has is rewritten), and
//   - every new non-merge commit, and the net change, touches only what leadMayCommit allows. The net change
//     catches a merge commit whose own resolution adds a file.
// The base then moves as lib/sync.mjs advanceBase moves it: a fast-forward, in the main checkout when that has the
// base checked out, never over the owner's uncommitted work. Returns { ok: true, moved, sha } or
// { ok: false, sha, files, reason }, the reason written to the lead.
export function landLead(alias, repo, base = 'main', root = agentSetup().root) {
  const L = agentgit.layout(agentgit.projectOf({ project: alias, repo }), root);
  const ref = leadRef(alias), from = fwd(L.repo);
  const f = gitx.git(repo,
    '-c', `safe.directory=${from}`, '-c', 'core.fsmonitor=', '-c', `core.hooksPath=${NO_HOOKS}`,
    'fetch', '-q', '--no-recurse-submodules', '--no-tags', '--no-write-fetch-head', from, `+refs/heads/${LEAD_BRANCH}:${ref}`);
  if (!f.ok) return { ok: false, sha: '', files: [], reason: `couldn't collect the lead's commits from its checkout: ${f.err || f.out}` };
  const sha = gitx.must(repo, 'rev-parse', '--verify', `${ref}^{commit}`);
  const cur = gitx.must(repo, 'rev-parse', '--verify', `refs/heads/${base}^{commit}`);
  const isAncestor = (a, b) => gitx.git(repo, 'merge-base', '--is-ancestor', a, b).ok;
  if (sha === cur || isAncestor(sha, cur)) return { ok: true, moved: false, sha };
  if (!isAncestor(cur, sha)) {
    return { ok: false, sha, files: [], reason: `your commits don't build on the newest ${base}, so none were taken. Run git pull --ff-only (or git merge origin/${base}) in your checkout, then try again.` };
  }
  const names = out => out.split('\n').map(s => s.trim()).filter(Boolean);
  const touched = new Set([
    ...names(gitx.must(repo, '-c', 'core.quotePath=false', 'log', '--no-merges', '--no-renames', '--format=', '--name-only', `${cur}..${sha}`)),
    ...names(gitx.must(repo, '-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', cur, sha)),
  ]);
  const files = [...touched].filter(x => !leadMayCommit(x)).sort();
  if (files.length) {
    return { ok: false, sha, files, reason: `none of your new commits were taken onto ${base}, because they touch ${files.join(', ')}, outside what the lead may change (atelier/** and the housekeeping files, not the charter, rulings or ledger). Reset your lead branch to origin/${base}, commit only the planning docs again, and ask a specialist for the rest.` };
  }
  if (!advanceBase(repo, base, sha)) return { ok: false, sha, files: [], reason: `the owner's ${base} couldn't move to your commits yet (something in their checkout is in the way); they are taken at the next try.` };
  return { ok: true, moved: true, sha };
}

// ---- the lead's session as the agent (design section 5, the Lead row; build step 8) ----
// The `atelier lead` wrapper stays owner side; claude runs as the agent in clones\<project>\lead. Its prompt can't
// be a file in ~/.atelier (the account can't traverse the owner's profile), so it goes in the lead's own run folder,
// runs\lead-<project>\, which is also where the lead's drops go. That folder is made and its receipts\ sealed before
// the session starts, exactly as the runner does for a task (request qmer). Returns { cwd, run, promptFile }.
export function prepareLead(alias, repo, { base = 'main', prompt = '', cfg = config() } = {}) {
  leadRef(alias); // the alias becomes a folder name
  const root = agentSetup(cfg).root;
  const cwd = ensureLeadCheckout(alias, repo, base, root);
  const run = path.join(root, 'runs', `lead-${alias}`);
  fs.mkdirSync(run, { recursive: true });
  const st = fs.lstatSync(run);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${run} is a link, junction or file, not a folder, so the lead wasn't started. Remove it and start the lead again.`);
  if (cfg.agentAccount) sealReceipts(run, cfg.agentAccount);
  const promptFile = path.join(run, 'lead.md');
  // The folder is the agent's: a random temp name opened exclusively, so a planted file or hard link there is never
  // written through, then renamed over whatever sits at lead.md (a link is replaced, not followed).
  const tmp = path.join(run, `.lead-${process.pid}-${Date.now()}.tmp`);
  fs.writeFileSync(tmp, prompt, { flag: 'wx' });
  renameRetry(tmp, promptFile);
  return { cwd, run, promptFile };
}

// Claude asks "Trust this repository?" the first time it opens in a folder, and a lead started by the bridge waits on
// that in a console nobody can see: on 2 January 2027 tuesday-opt-visual's lead never spoke. The owner's yes to the
// account covers the projects they already trust themselves (A-127), so `atelier lead` records it for the lead about
// to start, once it has checked the owner's own: for that lead's checkout alone. (Claude's question names the clone's
// .repo folder, which would take in every task's checkout too; the lead's own is enough, tried as the account.)
//
// The account's .claude.json is in a folder agents can write, so this runs as the account: a link planted there leads
// nowhere the agents couldn't write themselves. The file holds the account's private settings, so nothing of it comes
// back, only what was done. Returns 'recorded' or 'already'; throws a plain reason.
export function trustLead(alias, { root = agentSetup().root } = {}) {
  const folder = fwd(agentgit.layout(alias, root).lead);
  const code = `import fs from 'node:fs';(${recordTrust})(fs, process.env.CLAUDE_CONFIG_DIR + '/.claude.json', process.argv[1])`;
  const r = agentgit.runAsAgent('node', ['--input-type=module', '-e', code, folder], { cwd: root, timeout: 60_000 });
  const said = (r.stdout || '').trim();
  if (r.status === 0 && (said === 'recorded' || said === 'already')) return said;
  throw new Error(said || (r.stderr || r.error?.message || '').trim().split('\n')[0] || 'the agents’ account gave no answer');
}

// Runs in the account's own node, from its source text: it may use nothing but what it is given. Claude writes this
// file too, under a lock folder beside it, so the same lock is taken; and the file is compared once more just before
// the swap, for a writer that didn't take it.
export function recordTrust(fs, file, folder, say = s => { process.stdout.write(s); }) {
  const nap = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const lock = `${file}.lock`;
  const fail = why => { say(why); process.exitCode = 1; };
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') return fail(`its settings folder can’t be written (${e.code})`);
      // A holder renews its lock every few seconds: one this old was left by a session that died.
      try { if (Date.now() - fs.lstatSync(lock).mtimeMs > 15_000) fs.rmdirSync(lock); } catch { /* just released */ }
      if (i >= 200) return fail('its settings file stayed locked by another session');
      nap(100);
    }
  }
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    for (let i = 0; i < 20; i++) {
      const st = fs.lstatSync(file, { throwIfNoEntry: false });
      if (st && (!st.isFile() || st.nlink > 1)) return fail('its settings file is a link, so it was left alone');
      const before = st ? fs.readFileSync(file, 'utf8') : '{}';
      let all;
      try { all = JSON.parse(before.replace(/^\uFEFF/, '')); } catch { /* below */ }
      const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
      if (!plain(all) || (all.projects !== undefined && !plain(all.projects))) return fail('its settings file can’t be read as settings, so it was left alone');
      if (all.projects?.[folder]?.hasTrustDialogAccepted === true) return say('already');
      all.projects = { ...all.projects, [folder]: { ...all.projects?.[folder], hasTrustDialogAccepted: true } };
      fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { flag: 'wx' });
      if (st && fs.readFileSync(file, 'utf8') !== before) { fs.rmSync(tmp); continue; }
      for (let n = 0; ; n++) {
        try { fs.renameSync(tmp, file); return say('recorded'); } catch (e) {
          if (n >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
          nap(25 + n * 10);
        }
      }
    }
    fail('its settings file kept changing');
  } catch (e) { fail(`its settings file couldn’t be changed (${e.code || e.message})`); } finally {
    fs.rmSync(tmp, { force: true });
    try { fs.rmdirSync(lock); } catch { /* taken over */ }
  }
}

// The lead session's settings: its hooks and what it may do (they travel on claude's command line).
// The lead may read anything, edit planning docs and housekeeping files, run atelier and read-only git,
// and commit. Landing task branches and pushing go through atelier (land, the GitHub sync), not raw git.
// dontAsk mode denies everything not on this list, so it can't write code even through the shell.
export function leadSettings(alias) {
  const shells = ['Bash', 'PowerShell'];
  const allowShell = ['atelier *', 'git status*', 'git log*', 'git diff*', 'git show*', 'git add atelier*', 'git add .gitignore*', 'git add .gitattributes*', 'git add *.gitignore', 'git add .editorconfig', 'git commit *', 'git pull --ff-only*', 'git fetch*',
    'git branch*', 'git rev-parse*', 'git ls-files*', 'git blame*', 'git worktree list*',
    'ls*', 'dir*', 'cat *', 'head *', 'tail *', 'wc *', 'type *', 'rg *', 'grep *', 'where *', 'which *', 'Get-ChildItem*', 'Get-Content*', 'Select-String*', 'Test-Path*', 'Get-Item *',
    'node --version', 'npm ls*', 'cargo --version', 'flutter --version', 'tasklist*', 'Get-Process*'];
  return {
    enabledPlugins: guard.hookSettings().enabledPlugins,
    hooks: {
      ...guard.hookSettings().hooks,
      // Fresh start or compaction: reload the decision layer and ledger, so files stay the source of truth.
      SessionStart: [{ matcher: 'startup|compact|resume|clear', hooks: [{ type: 'command', command: `atelier lead-context ${alias}` }] }],
      // Before the lead goes idle: record its spend, and send it back only for concrete, affordable work.
      Stop: [{ hooks: [{ type: 'command', command: `atelier lead-stop ${alias}` }] }],
    },
    statusLine: { type: 'command', command: 'atelier statusline' },
    permissions: {
      allow: [
        'Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'Skill', 'ToolSearch',
        'CronCreate', 'CronList', 'CronDelete', 'PushNotification', 'Monitor', 'TaskStop',
        'Edit(atelier/**)', ...project.HOUSEKEEPING.map(g => `Edit(${g})`),
        ...shells.flatMap(s => allowShell.map(c => `${s}(${c})`)),
      ],
    },
  };
}

// One landing pass for the wrapper's timer: takes the lead's commits onto the base (landLead) and tells the lead,
// once per refused tip, why they weren't taken. `told` is the wrapper's memory of tips already explained.
// emit is lib/events.mjs emit: a needs-lead event wakes the lead's watch.
export function landLeadPass(alias, repo, base, { root = agentSetup().root, told = new Set(), emit } = {}) {
  let r;
  try { r = landLead(alias, repo, base, root); } catch (e) { r = { ok: false, sha: '', files: [], reason: `couldn't take your commits onto ${base}: ${e.message}` }; }
  if (r.ok && r.moved) emit?.(alias, 'lead', `the lead's planning commits landed on ${base} (${r.sha.slice(0, 7)})`);
  if (!r.ok && !told.has(r.sha || r.reason)) { told.add(r.sha || r.reason); emit?.(alias, 'needs-lead', r.reason); }
  return r;
}

// The lead's newest transcript, as Claude Code keeps it in the account's home\claude (projects\<folder slug>\
// <session>.jsonl). The lead's hooks run as the agent and can't write the owner's lead-transcript.txt or usage, so
// the wrapper reads them from here. The folder is the agent's: a link or hard link is skipped unread, as ingest does.
// `since`: only one written at or after this time, so an earlier session's isn't taken for the one just started.
export function leadTranscript(cwd, root = agentSetup().root, since = 0) {
  const dir = path.join(root, 'home', 'claude', 'projects', path.resolve(cwd).replace(/[^A-Za-z0-9]/g, '-'));
  let best = null;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  for (const n of names) {
    if (!/^[\w-]+\.jsonl$/.test(n)) continue;
    const f = path.join(dir, n);
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.nlink > 1 || st.mtimeMs < since) continue;
    if (!best || st.mtimeMs > best.mtimeMs) best = { file: f, session: n.slice(0, -6), mtimeMs: st.mtimeMs };
  }
  return best && { file: best.file, session: best.session };
}
