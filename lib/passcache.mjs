// Test commands that already passed on exactly this code don't run again. A finished task used to sit through the
// same ~10-minute suite four times (as an acceptance check and as the full suite, then both again after a cheap gate
// sent it back) on code that never changed, while it looked stuck (14 Nov: 40 minutes of checks after 2 minutes of
// work). Keyed by the commit's tree (identical files, in any worktree) and the exact command; only passes are kept.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { HOME, config } from './home.mjs';

const FILE = path.join(HOME, 'passed.json');
const KEEP_MS = 3 * 86400_000, MAX = 400;

// lib/agentgit.mjs when the agent account (or its clones) is on, else null; the same test as its enabled(). Loaded
// only then, not by a top-level import: the MCP server and the idle watch load this module to read, and must never
// load git.mjs, which agentgit brings with it.
const require = createRequire(import.meta.url);
export const agentSide = () => config().agentAccount || process.env.ATELIER_AGENT_CLONES === '1' ? require('./agentgit.mjs') : null;

// Under the agent account the folder is an agent's checkout, whose git config can name commands to run, so git
// there runs as that account and never as the owner.
function git(cwd, ...args) {
  const agent = agentSide();
  if (agent) {
    try { return agent.agentGit(cwd, ...args); }
    catch (e) { return { ok: false, out: '', err: e.message }; }
  }
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

// The tree of what's checked out, or null when tracked files have uncommitted changes (then nothing is cached).
export function treeOf(cwd) {
  const t = git(cwd, 'rev-parse', 'HEAD^{tree}');
  if (!t.ok) return null;
  const dirty = git(cwd, 'status', '--porcelain', '--untracked-files=no');
  return dirty.ok && !dirty.out ? t.out : null;
}

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
const keyOf = (tree, cmd) => `${tree} ${String(cmd).trim()}`;

export function passedAt(cwd, cmd) {
  const tree = treeOf(cwd);
  if (!tree) return null;
  const at = load()[keyOf(tree, cmd)];
  return at && Date.now() - Date.parse(at) < KEEP_MS ? at : null;
}

export function remember(cwd, cmd) {
  const tree = treeOf(cwd);
  if (!tree) return;
  const all = load();
  all[keyOf(tree, cmd)] = new Date().toISOString();
  const kept = Object.entries(all).filter(([, at]) => Date.now() - Date.parse(at) < KEEP_MS).sort((a, b) => b[1].localeCompare(a[1])).slice(0, MAX);
  fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(kept)));
}

// run() returns { ok, code, tail }; a pass on identical code comes back without running anything. Except in an
// agent's checkout: the tree there is whatever the agent's git says it is, so an agent could point it at code that
// already passed and skip a check on code that wouldn't. There every run is a real one.
export function once(cmd, cwd, run) {
  if (agentSide()) return run();
  const at = passedAt(cwd, cmd);
  if (at) return { ok: true, code: 0, cached: at, tail: `passed already on exactly this code at ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}; not run again` };
  const r = run();
  if (r.ok) remember(cwd, cmd);
  return r;
}
