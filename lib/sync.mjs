// Keeps GitHub up to date, so pushing never depends on an agent remembering to. Every tick:
//   merge autonomy: push the base branch when it is simply ahead of GitHub (the lead's commits, gate
//                   merges, anything that landed locally); never force. A diverged base is merged first when
//                   the main checkout is on it and the merge is clean; otherwise it is left alone and reported.
//                   The same for the branch the main checkout is on, when that isn't the base: the lead commits
//                   planning docs there, and voice-assistant (base v2) left 130 commits on main only on this PC.
//   merge and pr:  push every unfinished task branch, so work in progress is backed up off this PC.
//   branch:         nothing leaves the machine.
import { spawnSync } from 'node:child_process';
import { resolveRepo, copiedHome } from './home.mjs';
import * as project from './project.mjs';
import * as events from './events.mjs';
import fs from 'node:fs';
import path from 'node:path';
import * as gitx from './git.mjs';

function git(cwd, ...args) {
  // No credential prompts (nobody is there to answer) and a hard timeout, so a tick can't hang.
  const run = () => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 90_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  let r = run();
  // On a busy PC a git call can fail once for no reason of the repo's. Read as the answer, a failed fetch or count
  // changed the reported problem, so the next pass sent the same divergence a second time (seen 20 Dec in the full
  // suite). So a failed call is tried once more; not a push, a timeout, or --quiet's plain "no" (exit 1).
  if (r.status && args[0] !== 'push' && !(r.status === 1 && args.includes('--quiet'))) r = run();
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
}

const count = (cwd, range) => Number(git(cwd, 'rev-list', '--count', range).out || 0);
const has = (cwd, ref) => git(cwd, 'rev-parse', '--verify', '--quiet', ref).ok;

// The main checkout's copy of base has to keep up with GitHub: a task that landed while the lead committed a note
// left the two diverged, and the owner was asked to approve a merge. The checkout may hold the owner's own
// uncommitted work, so neither of these ever stashes, resets or switches branches.
const checkedOutBranch = repo => gitx.git(repo, 'symbolic-ref', '-q', '--short', 'HEAD').out; // empty when detached
const exists = (repo, rev) => gitx.git(repo, 'rev-parse', '--verify', '--quiet', rev).ok;

// Moves the local base up to `sha` when that is a pure fast-forward. False when it was left as it was.
export function advanceBase(repo, base, sha) {
  if (!gitx.git(repo, 'merge-base', '--is-ancestor', `refs/heads/${base}`, sha).ok) return false; // no local base, or its own commits
  // Git itself refuses to overwrite uncommitted or untracked files; ignored ones only with --no-overwrite-ignore.
  if (checkedOutBranch(repo) === base) return gitx.git(repo, '-c', 'merge.autoStash=false', 'merge', '-q', '--ff-only', '--no-overwrite-ignore', sha).ok;
  // Not update-ref: `branch -f` also refuses a branch another worktree has checked out or is rebasing.
  return gitx.git(repo, 'branch', '-f', base, sha).ok;
}

// Whether adding `file` would replace something on disk that isn't committed here: the file itself, or a file
// where one of its folders has to go (git deletes an ignored one of those too).
function inTheWay(repo, file) {
  const parts = file.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const at = parts.slice(0, i).join('/');
    const stat = fs.lstatSync(path.join(repo, at), { throwIfNoEntry: false });
    if (!stat) return false;
    if (i === parts.length || !stat.isDirectory()) return !exists(repo, `HEAD:${at}`);
  }
  return false;
}

// Merges origin/<base> into the main checkout when it is on base. False, with nothing changed, when it can't.
function mergeRemoteBase(repo, base) {
  if (checkedOutBranch(repo) !== base) return false;
  // A merge, cherry-pick or revert already under way is someone's to finish; `merge --abort` would discard it.
  if (['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].some(r => exists(repo, r))) return false;
  const ref = `refs/remotes/origin/${base}`;
  // A true merge overwrites ignored files without a word (--no-overwrite-ignore only covers fast-forwards),
  // and the lead's ledger is one. Don't start when an incoming new file is already on disk but not committed here.
  const added = gitx.git(repo, 'diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', `HEAD...${ref}`).out.split('\0').filter(Boolean);
  if (added.some(f => inTheWay(repo, f))) return false;
  const r = gitx.git(repo, '-c', 'merge.autoStash=false', 'merge', '--no-edit', '--ff', ref);
  if (!r.ok && exists(repo, 'MERGE_HEAD')) gitx.git(repo, 'merge', '--abort');
  return r.ok;
}

export function syncProject(alias, cards) {
  if (copiedHome()) return []; // a copy of the owner's data never pushes their real repos (lib/home.mjs)
  const p = project.tryLoad(alias);
  const autonomy = p?.autonomy || 'pr';
  if (!p || autonomy === 'branch' || p.closed) return []; // a closed project keeps everything on this PC
  let repo;
  try { repo = resolveRepo(alias); } catch { return []; }
  if (!git(repo, 'remote', 'get-url', 'origin').ok) return [];
  const changes = [];
  const fetched = git(repo, 'fetch', '-q', '--prune', 'origin');
  const state = { at: new Date().toISOString(), ahead: 0, problem: fetched.ok ? '' : `can't reach GitHub: ${fetched.err.split('\n')[0]}` };

  if (fetched.ok && autonomy === 'merge') {
    const base = p.base || git(repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').out.replace(/^origin\//, '') || 'main';
    if (has(repo, `refs/remotes/origin/${base}`)) {
      let ahead = count(repo, `origin/${base}..${base}`), behind = count(repo, `${base}..origin/${base}`);
      if (ahead && behind && mergeRemoteBase(repo, base)) {
        changes.push(`${alias}: merged GitHub's ${base} into this PC's copy`);
        ahead = count(repo, `origin/${base}..${base}`);
        behind = 0;
      }
      // No commit counts: the event is sent when the message changes, and once is enough.
      if (ahead && behind) state.problem = `${base} here and on GitHub have both moved; the lead needs to merge them`;
      else if (ahead) {
        const r = git(repo, 'push', 'origin', `refs/heads/${base}:refs/heads/${base}`);
        if (r.ok) { events.emit(alias, 'pushed', `${ahead} commit(s) on ${base} pushed to GitHub`); changes.push(`${alias}: pushed ${ahead} commit(s) on ${base}`); }
        else state.problem = `push of ${base} failed: ${r.err.split('\n').pop()}`;
      }
      state.ahead = state.problem ? count(repo, `origin/${base}..${base}`) : 0;
    }

    // Only ever to the branch of the same name, and only one GitHub already has: a configured upstream can be
    // another branch (a feature cut from origin/main tracks main), and a new branch is nobody's to publish.
    const out = git(repo, 'symbolic-ref', '-q', '--short', 'HEAD').out; // empty when detached (mid-rebase)
    const remote = `refs/remotes/origin/${out}`;
    if (out && out !== base && has(repo, remote)) {
      const ahead = count(repo, `${remote}..refs/heads/${out}`), behind = count(repo, `refs/heads/${out}..${remote}`);
      // No commit counts in this one: the event is sent when the message changes, and once is enough.
      if (ahead && behind) state.problem ||= `${out} here and on GitHub have both moved, so it isn't being pushed; the lead needs to merge them`;
      else if (ahead) {
        const r = git(repo, 'push', 'origin', `refs/heads/${out}:refs/heads/${out}`);
        if (r.ok) { events.emit(alias, 'pushed', `${ahead} commit(s) on ${out} pushed to GitHub`); changes.push(`${alias}: pushed ${ahead} commit(s) on ${out}`); }
        else state.problem ||= `push of ${out} failed: ${r.err.split('\n').pop()}`;
      }
    }
  }

  // Task branches are pushed from the owner repo's own refs/heads/atelier/<id> only, never from a task's folder.
  // For a task in an agent's clone (lib/agentgit.mjs) that branch is what the runner accepted (fast-forward only):
  // commits not yet taken, or rewritten, never leave the PC, and no owner git runs in the agent's checkout.
  if (fetched.ok) {
    for (const m of cards.map(c => c.meta).filter(m => m.project === alias && m.branch && !['done', 'failed', 'cancelled'].includes(m.status))) {
      if (!has(repo, `refs/heads/${m.branch}`)) continue;
      const remote = `refs/remotes/origin/${m.branch}`;
      if (has(repo, remote) && !count(repo, `${remote}..refs/heads/${m.branch}`)) continue;
      if (has(repo, remote) && count(repo, `refs/heads/${m.branch}..${remote}`)) continue; // moved on GitHub: leave it
      const r = git(repo, 'push', '-u', 'origin', `refs/heads/${m.branch}:refs/heads/${m.branch}`);
      if (r.ok) changes.push(`${alias}: backed up ${m.branch}`);
      else if (!state.problem) state.problem = `backup of ${m.branch} failed: ${r.err.split('\n').pop()}`;
    }
  }

  // Remember the outcome so the dashboard and the lead can see when GitHub is behind.
  const was = p.github?.problem || '';
  // A pass that couldn't fetch learned nothing about the branches, so what was last said about them is held over:
  // otherwise every outage ended with the same divergence reported again.
  if (!fetched.ok) state.held = p.github?.held ?? was;
  if (state.problem && state.problem !== was && state.problem !== p.github?.held) events.emit(alias, 'push-failed', state.problem);
  if (was !== state.problem || (p.github?.ahead || 0) !== state.ahead || !p.github) {
    const fresh = project.load(alias);
    fresh.github = state;
    project.save(fresh);
  }
  return changes;
}
