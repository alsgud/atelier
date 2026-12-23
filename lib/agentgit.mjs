// Agent-owned clones and the one way their work comes back (R-23 stage 2; docs/agent-account-design.md section 4,
// build step 7). Why: a task worktree today shares the owner repo's .git, so an agent could plant a hook or a
// core.fsmonitor command that later runs as the owner the next time the owner's git touches it (the research's
// "git trap"). Under the agent account no agent-run process has a path into an owner .git, and no owner git
// command runs inside an agent's checkout.
//
//   <agentRoot>\base\<project>.git    bare, owner-owned. The owner side pushes the base and integration branches
//                                     (and a resumed task's branch) into it. Its hooks are the owner's alone.
//   <agentRoot>\clones\<project>\.repo the agent's clone of base\, made and fetched as the agent account
//   <agentRoot>\clones\<project>\<id>  each task's worktree of that clone, on atelier/<id>
//
// Work comes back by the guarded fetch trial check 12 proved runs none of the clone's code, into refs/agent/<id>
// only. The owner's refs/heads/atelier/<id> then moves to it only when it descends from the last tip accepted (no
// force), and the owner side pushes and opens the PR from its own repo. Everything here is off (and nothing under
// agentRoot is touched) until config.agentAccount is set.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PKG, config, repoAlias } from './home.mjs';
import * as gitx from './git.mjs';
import { agentSetup, agentEnv, resolveOn, quoteArg } from './bridge.mjs';

// ATELIER_AGENT_CLONES=1 turns the clone path on with no account (the "agent" is then a plain spawn with the
// bridge's environment, as runAsAgent does before setup), so tests can drive the whole runner through it. It
// only ever moves work into clones; it never loosens anything.
export const enabled = (cfg = config()) => !!cfg.agentAccount || process.env.ATELIER_AGENT_CLONES === '1';

// A project alias or task id becomes a folder name and a ref name: nothing that could climb out of either.
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function safeName(what, s) {
  s = String(s || '');
  if (!SAFE.test(s) || s.includes('..') || s.endsWith('.lock')) throw new Error(`"${s}" can't be used as a ${what} name for an agent clone. Use letters, digits, dots, dashes and underscores.`);
  return s;
}

export const projectOf = meta => safeName('project', meta.project || repoAlias(meta.repo));
export function layout(projectName, root = agentSetup().root) {
  const p = safeName('project', projectName);
  const clones = path.join(root, 'clones', p);
  return { base: path.join(root, 'base', `${p}.git`), clones, repo: path.join(clones, '.repo'), lead: path.join(clones, 'lead') };
}
export const checkoutOf = (meta, root = agentSetup().root) => path.join(layout(projectOf(meta), root).clones, safeName('task', meta.id));
export const agentRef = id => `refs/agent/${safeName('task', id)}`;
// The agent root a task checkout lives under (<root>\clones\<project>\<id>), or '' for any other folder.
export function cloneRootOf(worktree) {
  if (!worktree) return '';
  const wt = path.resolve(String(worktree));
  const root = path.dirname(path.dirname(path.dirname(wt)));
  if (path.basename(path.dirname(path.dirname(wt))).toLowerCase() !== 'clones') return '';
  return fs.existsSync(path.join(path.dirname(wt), '.repo')) ? root : '';
}
const branchOf = meta => meta.branch || `atelier/${safeName('task', meta.id)}`;
const fwd = p => path.resolve(p).replace(/\\/g, '/');
// A hooks folder that can't exist, so git finds no hook at all (the trial's form on Windows).
const NO_HOOKS = process.platform === 'win32' ? 'NUL' : '/dev/null';

// ---- running as the agent ----

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// spawnSync, as the agent account: through lib/bridge.ps1 when it is set up, else a plain spawnSync with the
// bridge's allowlisted environment (lib/bridge.mjs agentEnv), never the owner's. Returns spawnSync's result.
//   opts.shell   `exe` is a whole command line for cmd.exe, as spawnSync(command, { shell: true })
//   opts.timeout ms. On timeout the bridge is killed, which closes its job and ends the program's whole tree.
//   opts.self    tests only: through the bridge, but as the current user (as lib/bridge.mjs spawnAgent)
//   opts.project whose read-only copies to point at, when vars has no ATELIER_PROJECT (lib/bridge.mjs agentEnv)
//   opts.check   the runner's checks (done-check, full suite, criteria): no agent mode, see checkEnv
export function runAsAgent(exe, args = [], opts = {}) {
  const { cwd, vars = {}, project, shell = false, input, timeout, maxBuffer = 32 * 1024 * 1024, self = false, check = false } = opts;
  const setup = agentSetup();
  const full = agentEnv(vars, setup, project);
  const env = check ? checkEnv(full) : full;
  const common = { encoding: 'utf8', windowsHide: true, timeout, maxBuffer };
  if (!setup.account && !self) {
    return shell ? spawnSync(exe, { ...common, cwd, env, shell: true, input }) : spawnSync(exe, args, { ...common, cwd, env, input });
  }
  if (process.platform !== 'win32') throw new Error('The agent account only works on Windows. Turn agentAccount off in config.json on this machine.');
  let file, argline;
  if (shell) {
    // What node runs for shell: true on Windows. /s keeps the command's own quotes as they are.
    file = env.ComSpec || path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    argline = `/d /s /c "${exe}"`;
  } else {
    file = resolveOn(exe, env.Path);
    if (!file) throw new Error(`${exe} isn't on the agent account's Path (${env.Path}). Put it in ${path.join(setup.root, 'tools', 'bin')}.`);
    argline = args.map(quoteArg).join(' ');
  }
  const request = { exe: file, argline, cwd: cwd || setup.root, env, mode: 'stream' };
  if (self) request.self = true; else request.credFile = setup.credFile;
  return spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(PKG, 'lib', 'bridge.ps1')], {
    ...common, input: JSON.stringify(request) + '\n' + (input ?? ''),
  });
}

// A check is code run *on* the agent's work, not an agent session, so it carries no agent mode (ATELIER_AGENT,
// ATELIER_HOME, ATELIER_VIEW). Agent mode makes lib/home.mjs ignore ATELIER_HOME, so each test's own throwaway home
// became the read-only view and Atelier's own suite failed as the agent (huem). Nothing is unlocked by this: it is
// still the agent's account and the bridge's allowlisted environment, the account still can't touch owner files,
// assertOwner still knows the account by name (home.mjs agentProcess), and agent sessions keep the flag.
export function checkEnv(env) {
  const out = { ...env };
  delete out.ATELIER_AGENT; delete out.ATELIER_HOME; delete out.ATELIER_VIEW;
  // A check that falls back to the default home (USERPROFILE\.atelier, on the agent side) never starts a tick.
  out.ATELIER_NO_TICK = '1';
  return out;
}

// git as the agent, shaped like lib/git.mjs git(): { ok, out, err }. A `clone` or `fetch` gets the base\ trust here,
// so no caller (tasks here, the lead in lib/agentcli.mjs) can leave it out.
export function agentGit(cwd, ...args) {
  const trust = args[0] === 'clone' || args[0] === 'fetch' ? trustBase() : [];
  const r = runAsAgent('git', [...trust, ...args], { cwd });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
}
export function agentMust(cwd, ...args) {
  const r = agentGit(cwd, ...args);
  if (!r.ok) throw new Error(`git ${args.join(' ')} failed in the agent's clone: ${r.err || r.out}`);
  return r.out;
}

// base\ is the owner's, so the agent's git refuses to read it ("dubious ownership"). These go before `clone` and
// `fetch` (agentGit adds them): trust the bare repos under base\ for that one command, nothing else and nothing
// kept in any config.
export const trustBase = (root = agentSetup().root) => ['-c', `safe.directory=${fwd(path.join(root, 'base'))}/*`];

// ---- owner to agent: base\<project>.git ----

// The owner's base branches, copied into the bare base\ repo. Pushed, never pulled into: a push runs only the
// receiving repo's hooks, and base\ is the owner's (hooks off all the same). Returns the refs written there:
//   <base> and the integration branch as themselves, origin's copy of base as upstream/<base>, and the task's own
//   branch when the owner repo already has it (a resumed task).
export function exportBase(meta, root = agentSetup().root) {
  const { base: bare } = layout(projectOf(meta), root);
  if (!fs.existsSync(path.join(bare, 'HEAD'))) {
    fs.mkdirSync(path.dirname(bare), { recursive: true });
    gitx.must(path.dirname(bare), 'init', '--bare', '-q', bare);
  }
  const repo = meta.repo, base = meta.base || 'main';
  const has = ref => gitx.git(repo, 'rev-parse', '--verify', '--quiet', ref).ok;
  const specs = [];
  const add = (from, to) => { if (has(from)) specs.push(`+${from}:${to}`); };
  add(`refs/heads/${base}`, `refs/heads/${base}`);
  add(`refs/remotes/origin/${base}`, `refs/heads/upstream/${base}`);
  const integration = gitx.git(repo, 'symbolic-ref', '--short', 'HEAD').out;
  if (integration && integration !== base && !integration.startsWith('atelier/')) add(`refs/heads/${integration}`, `refs/heads/${integration}`);
  if (meta.id) add(`refs/heads/${branchOf(meta)}`, `refs/heads/${branchOf(meta)}`);
  if (!specs.length) throw new Error(`${repo} has no ${base} branch to give the agents.`);
  gitx.must(repo, '-c', `core.hooksPath=${NO_HOOKS}`, 'push', '-q', '--no-verify', bare, ...specs);
  return specs.map(s => s.split(':')[1]);
}

// ---- the agent's clone and task checkout ----

// Makes (or refreshes) the agent's clone from base\ and the task's worktree of it, all as the agent, then merges
// the base refs in there, as lib/git.mjs ensureWorktree and mergeBases do for an owner worktree today.
// Returns { branch, worktree, clone }.
export function ensureCheckout(meta, root = agentSetup().root) {
  const L = layout(projectOf(meta), root);
  const base = meta.base || 'main', branch = branchOf(meta);
  const refs = exportBase(meta, root);
  if (!fs.existsSync(path.join(L.repo, '.git'))) {
    // git clone makes the folders itself, so they belong to the agent account (one the owner made would fail the
    // agent's own git ownership check: trial check 11).
    agentMust(root, 'clone', '-q', '--no-checkout', fwd(L.base), fwd(L.repo));
    // Commits need a name. The owner's, as their task commits carry today; read owner-side, set agent-side.
    for (const k of ['user.name', 'user.email']) {
      const v = gitx.git(meta.repo, 'config', k).out;
      if (v) agentMust(L.repo, 'config', k, v);
    }
  } else {
    agentMust(L.repo, 'fetch', '-q', '--prune', 'origin');
  }
  const wt = checkoutOf(meta, root);
  const fresh = !fs.existsSync(path.join(wt, '.git'));
  if (fresh) {
    const local = agentGit(L.repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).ok;
    if (local) agentMust(L.repo, 'worktree', 'add', '-q', fwd(wt), branch);
    else {
      const from = refs.includes(`refs/heads/${branch}`) ? `origin/${branch}` : `origin/${base}`;
      agentMust(L.repo, 'worktree', 'add', '-q', '-b', branch, fwd(wt), from);
    }
  }
  // A new checkout that can't take its base is an error. An existing one (a resumed task) carries on, and the
  // conflict comes back for the runner to tell the agent, as syncWithBase does today.
  let merged = [], conflict = '';
  try { merged = mergeInCheckout(wt, baseRefs(refs, branch)); } catch (e) { if (fresh) throw e; conflict = e.message; }
  return { branch, worktree: wt, clone: L.repo, merged, conflict };
}

// The base refs exportBase wrote, as the agent's clone names them, without the task's own branch.
const baseRefs = (refs, branch) => refs.filter(r => r !== `refs/heads/${branch}`).map(r => `origin/${r.replace(/^refs\/heads\//, '')}`);

// The owner's newest base into an existing task checkout (lib/runner.mjs syncWithBase and mergeAndPush): export,
// fetch as the agent, merge as the agent. Returns the refs merged; throws on a conflict (the merge is aborted).
export function syncCheckout(meta, root = agentSetup().root) {
  const L = layout(projectOf(meta), root);
  const refs = exportBase(meta, root);
  agentMust(L.repo, 'fetch', '-q', '--prune', 'origin');
  return mergeInCheckout(checkoutOf(meta, root), baseRefs(refs, branchOf(meta)));
}

// lib/git.mjs mergeBases, as the agent, over the base refs exportBase wrote. Throws on a conflict.
export function mergeInCheckout(wt, refs) {
  const merged = [];
  for (const ref of refs) {
    if (!agentGit(wt, 'rev-parse', '--verify', '--quiet', ref).ok) continue;
    if (agentGit(wt, 'merge-base', '--is-ancestor', ref, 'HEAD').ok) continue;
    const r = agentGit(wt, 'merge', '--no-edit', ref);
    if (!r.ok) { agentGit(wt, 'merge', '--abort'); throw new Error(`merging ${ref} conflicted`); }
    merged.push(ref);
  }
  return merged;
}

// ---- agent to owner: the guarded fetch and the fast-forward-only accept ----

// Brings the task branch from the agent's clone into the owner repo as refs/agent/<id>, running none of the
// clone's code: no hooks (core.hooksPath to nothing), no fsmonitor, no submodules, no tags, and safe.directory for
// that one folder only (trial check 12). Returns the fetched commit.
export function fetchWork(meta, root = agentSetup().root) {
  const from = fwd(layout(projectOf(meta), root).repo), ref = agentRef(meta.id);
  const r = gitx.git(meta.repo,
    '-c', `safe.directory=${from}`, '-c', 'core.fsmonitor=', '-c', `core.hooksPath=${NO_HOOKS}`,
    'fetch', '-q', '--no-recurse-submodules', '--no-tags', '--no-write-fetch-head', from, `+refs/heads/${branchOf(meta)}:${ref}`);
  if (!r.ok) throw new Error(`couldn't collect ${meta.id}'s work from the agent's clone: ${r.err || r.out}`);
  return gitx.must(meta.repo, 'rev-parse', '--verify', `${ref}^{commit}`);
}

// Moves the owner's branch to the fetched tip only when the tip descends from where the branch is now, so an
// agent can rewrite its own clone but never the history the owner side already took. Returns
//   { ok: true, sha, moved }  or  { ok: false, sha, reason }
export function accept(meta) {
  const ref = agentRef(meta.id), branch = `refs/heads/${branchOf(meta)}`;
  const sha = gitx.must(meta.repo, 'rev-parse', '--verify', `${ref}^{commit}`);
  const cur = gitx.git(meta.repo, 'rev-parse', '--verify', '--quiet', `${branch}^{commit}`).out;
  if (cur === sha) return { ok: true, sha, moved: false };
  if (cur && !gitx.git(meta.repo, 'merge-base', '--is-ancestor', cur, sha).ok) {
    return { ok: false, sha, reason: `the agent's ${branchOf(meta)} (${sha.slice(0, 7)}) no longer builds on the ${cur.slice(0, 7)} already taken from it, so it was not taken. The agent must add commits on top, not rewrite them.` };
  }
  // The old value guards a race: if something moved the branch meanwhile, this fails rather than overwrites.
  gitx.must(meta.repo, 'update-ref', '-m', `atelier: took ${meta.id}'s work from the agent's clone`, branch, sha, cur || '0'.repeat(sha.length));
  return { ok: true, sha, moved: true };
}

// After an iteration: fetch, then accept. Never throws for a refused tip; does for a failed fetch.
export function collect(meta, root = agentSetup().root) {
  fetchWork(meta, root);
  return accept(meta);
}

// ---- where the runner's git goes, per task ----

// One task's git, split as section 4's table says. Without the agent clones it is all the task's own worktree, as
// before. With them:
//   write(...args)  git that changes the work tree (leftover commits, reverts, media out of git), as the agent in
//                   its checkout
//   at, tip         where git that only looks at commits runs, and the name of the task's newest commit there: the
//                   owner repo and refs/agent/<id>, so those reads see the work as of the last collect()
//   collect()       takes the work back (fetch, fast-forward-only accept); { ok, sha, moved } or { ok:false, reason }
//
// A task keeps the side it started on. If the owner switches agents back to their own account while a task runs in
// an agent's clone (q83g, 20 Dec: its finish then counted commits in the clone, as the owner, got "dubious
// ownership" and failed it as "no commits"), its reads still go to the owner repo and its fetch still runs none of
// the clone's code. Only write is refused: no owner git ever runs inside an agent's checkout.
export function taskGit(meta, worktree) {
  const stranded = !enabled() && cloneRootOf(worktree);
  if (stranded) {
    const write = () => ({ ok: false, out: '', err: `agents were switched back to your own account while ${meta.id} ran in the agent's clone, so Atelier won't run git there as you. Its committed work is safe in your repo on ${branchOf(meta)}.` });
    return { agent: true, worktree, at: meta.repo, tip: agentRef(meta.id), write, collect: () => collect(meta, stranded) };
  }
  if (!enabled()) {
    const write = (...a) => gitx.git(worktree, ...a);
    return { agent: false, worktree, at: worktree, tip: 'HEAD', write, collect: () => ({ ok: true, moved: false }) };
  }
  return { agent: true, worktree, at: meta.repo, tip: agentRef(meta.id), write: (...a) => agentGit(worktree, ...a), collect: () => collect(meta) };
}

// lib/git.mjs commitIfDirty, through taskGit().write: whatever the agent left uncommitted becomes a commit.
export function commitIfDirty(tg, message) {
  if (!tg.agent) return gitx.commitIfDirty(tg.worktree, message);
  if (!tg.write('status', '--porcelain').out) return false;
  const add = tg.write('add', '-A');
  if (!add.ok) throw new Error(`git add -A failed in the agent's checkout: ${add.err || add.out}`);
  if (tg.write('diff', '--cached', '--quiet').ok) return false;
  const r = tg.write('commit', '-m', message, '--no-verify');
  if (!r.ok && /nothing to commit|no changes added/i.test(`${r.out}\n${r.err}`)) return false;
  if (!r.ok) throw new Error(`git commit failed in the agent's checkout: ${r.err || r.out}`);
  return true;
}

// The task's newest commit, as taskGit's reads see it.
export const tipOf = tg => gitx.git(tg.at, 'rev-parse', '--verify', '--quiet', `${tg.tip}^{commit}`).out;
