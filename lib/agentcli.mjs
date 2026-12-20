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
import { spawnSync } from 'node:child_process';
import { PKG, config, writeJson, readJson, renameRetry } from './home.mjs';
import * as gitx from './git.mjs';
import * as agentgit from './agentgit.mjs';
import * as project from './project.mjs';
import * as guard from './guard.mjs';
import { advanceBase } from './sync.mjs';
import { agentSetup } from './bridge.mjs';

// What agents run: the CLI and what it reads at run time. No .git, no tests, no dashboard.
export const PARTS = ['bin', 'lib', 'roles', 'prompts', 'templates', 'kits', 'package.json'];
const STAMP = 'published.json';

export const toolsDir = root => path.join(root, 'tools', 'atelier');
export const shimFile = root => path.join(root, 'tools', 'bin', 'atelier.cmd');

// The shim's whole text. node by its full path, so the agent's Path order can't swap in another node.
export function shimText(root, sha, node = process.execPath) {
  return `@echo off\r\n"${node}" "${path.join(toolsDir(root), sha, 'bin', 'atelier.mjs')}" %*\r\n`;
}

// Windows' own tar (bsdtar). Git for Windows' GNU tar may come first on Path, and it reads "C:\..." as a remote host.
const SYS = exe => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe);
const TAR = process.platform === 'win32' ? SYS('tar.exe') : 'tar';

// Returns { sha, published: bool, shim: bool }. Throws with a plain reason when the export itself fails.
export function publish({ repo = PKG, root = agentSetup().root, node = process.execPath } = {}) {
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
  const file = shimFile(root), text = shimText(root, sha, node);
  let shim = false;
  if (readText(file) !== text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    renameRetry(tmp, file);
    shim = true;
  }
  return { sha, published, shim };
}

// The tick's entry points: nothing at all until the agent account is turned on (config.agentAccount),
// so other machines, tests and the time before setup never touch C:\atelier-agent.
export function tickPublish(cfg = config()) {
  if (!cfg.agentAccount) return null;
  return publish({ root: agentSetup(cfg).root });
}
export function tickPrune(cfg = config()) {
  if (!cfg.agentAccount) return [];
  return prune({ root: agentSetup(cfg).root });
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

// Every published version, newest first.
export function versions(root = agentSetup().root) {
  const base = toolsDir(root);
  let names = [];
  try { names = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && /^[0-9a-f]{40,64}$/.test(d.name)).map(d => d.name); } catch { return []; }
  return names.map(sha => ({ sha, at: Date.parse(readJson(path.join(base, sha, STAMP), {}).at || 0) || 0 })).sort((a, b) => b.at - a.at);
}

// Keeps the newest `keep`, and any version replaced less than `graceMin` minutes ago: an agent command or a run's
// iteration that started from it may still be going (iterations stop at iterationTimeoutMin). Also keeps whatever
// the shim points at, whatever its stamp says. Returns the shas removed. A folder Windows won't delete yet stays
// for the next pass.
export function prune({ root = agentSetup().root, keep = 2, now = Date.now(), graceMin = Math.max(60, 2 * (config().iterationTimeoutMin || 45)) } = {}) {
  const list = versions(root);
  const inUse = current(root);
  const removed = [];
  for (let i = keep; i < list.length; i++) {
    const v = list[i], replacedAt = list[i - 1].at;
    if (v.sha === inUse || now - replacedAt < graceMin * 60_000) continue;
    try { fs.rmSync(path.join(toolsDir(root), v.sha), { recursive: true, force: true }); removed.push(v.sha); } catch { /* next pass */ }
  }
  return removed;
}

// The version the shim points at: what every agent command runs from right now. '' before the first publish.
export function current(root = agentSetup().root) {
  return (readText(shimFile(root)) || '').match(/[\\/]([0-9a-f]{40,64})[\\/]bin[\\/]atelier\.mjs/)?.[1] || '';
}

// claude's arguments as the agent account can use them (build step 8). They name files in the owner's checkout
// (the standing orders, the bundled kits) and in the owner's profile (the plugin catalogue), and the account can't
// traverse into either (trial check 4), so claude would start without its orders. A file of the checkout becomes
// the same file in the published copy (published now if nothing is yet); a `--plugin-dir` under the owner's profile
// is dropped, since the account's own plugins live in its home\claude. Unchanged until the account is on.
export function forAgent(args, cfg = config(), { pkg = PKG, home = os.homedir() } = {}) {
  if (!cfg.agentAccount) return args;
  const root = agentSetup(cfg).root;
  const sha = current(root) || publish({ root }).sha;
  const copy = path.join(toolsDir(root), sha);
  const inside = (p, dir) => { const r = path.relative(dir, p); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : null; };
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    const ofPkg = path.isAbsolute(a) ? inside(a, pkg) : null;
    if (ofPkg) { out.push(path.join(copy, ofPkg)); continue; }
    const next = String(args[i + 1] || '');
    if (a === '--plugin-dir' && path.isAbsolute(next) && inside(next, home) && !inside(next, pkg)) { i++; continue; }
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
    agentgit.agentMust(root, ...agentgit.trustBase(root), 'clone', '-q', '--no-checkout', fwd(L.base), fwd(L.repo));
    for (const k of ['user.name', 'user.email']) {
      const v = gitx.git(repo, 'config', k).out;
      if (v) agentgit.agentMust(L.repo, 'config', k, v);
    }
  } else agentgit.agentMust(L.repo, ...agentgit.trustBase(root), 'fetch', '-q', '--prune', 'origin');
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
export function leadTranscript(cwd, root = agentSetup().root) {
  const dir = path.join(root, 'home', 'claude', 'projects', path.resolve(cwd).replace(/[^A-Za-z0-9]/g, '-'));
  let best = null;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  for (const n of names) {
    if (!/^[\w-]+\.jsonl$/.test(n)) continue;
    const f = path.join(dir, n);
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.nlink > 1) continue;
    if (!best || st.mtimeMs > best.mtimeMs) best = { file: f, session: n.slice(0, -6), mtimeMs: st.mtimeMs };
  }
  return best && { file: best.file, session: best.session };
}
