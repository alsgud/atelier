// Where atelier keeps its state, and its config with defaults filled in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Agent mode (docs/agent-account-design.md sections 2 and 6, step 2): the bridge starts agent code with
// ATELIER_AGENT=1, ATELIER_HOME at the agent side (C:\atelier-agent) and ATELIER_VIEW at the owner's read-only
// snapshot there. The account can't read or write ~/.atelier, so in agent mode HOME *is* the view: every read
// (board, projects, messages, asks, config.json) comes from the snapshot, and the only writes are drops into the
// run's out\ folder (lib/drop.mjs). The flag is a convenience, not the lock: clearing it only gets an agent
// direct writes into ~/.atelier, which Windows refuses. The scheduler never runs inside an agent's process.
export const AGENT = process.env.ATELIER_AGENT === '1';
export const AGENT_HOME = AGENT ? path.resolve(process.env.ATELIER_HOME || 'C:\\atelier-agent') : '';
export const VIEW = AGENT ? path.resolve(process.env.ATELIER_VIEW || path.join(AGENT_HOME, 'view')) : '';
if (AGENT) process.env.ATELIER_NO_TICK = '1';
export const HOME = AGENT ? VIEW : process.env.ATELIER_HOME || path.join(os.homedir(), '.atelier');
export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const paths = {
  board: path.join(HOME, 'board'),
  // The agent's own run folders and lessons live on the agent side, not in the view.
  runs: path.join(AGENT ? AGENT_HOME : HOME, 'runs'),
  worktrees: path.join(HOME, 'worktrees'),
  // A getter: with config.agentRoot set, lessons live on the agent side (see agentRoot below).
  get lessons() { return path.join(agentRoot() || HOME, 'lessons'); },
  foreman: path.join(HOME, 'foreman'),
  config: path.join(HOME, 'config.json'),
  repos: path.join(HOME, 'repos.json'),
  limits: path.join(HOME, 'limits.json'),
  events: path.join(HOME, 'events.jsonl'),
  eventsSeen: path.join(HOME, 'events.seen'),
  tickLock: path.join(HOME, 'tick.lock'),
};

const DEFAULTS = {
  // Tasks running at once: perProject in each project, maxParallel across all of them (the machine's cap).
  maxParallel: 6,
  perProject: 2,
  // Pause runners when a plan window is this full (percent), resume after it resets.
  // Plan limits are shared with the owner's own Claude use: Atelier stops at these percentages, and with
  // `spread` it also keeps its weekly use on an even pace so it can't spend the week early.
  pace: { fiveHour: 70, sevenDay: 75, spread: true },
  iterationTimeoutMin: 45,
  checkTimeoutMin: 15,
  stallAfterNoChange: 3,
  defaults: { iterations: 10, hours: 3, autonomy: 'pr', where: 'local', base: 'main', permission: 'auto' },
  // Tools no atelier agent may use. The runner pushes and opens PRs itself.
  deny: [
    'Bash(git push *)', 'Bash(git push)', 'PowerShell(git push *)',
    'Bash(gh pr merge *)', 'PowerShell(gh pr merge *)',
    'Bash(git reset --hard *)', 'Bash(git clean *)',
    'Bash(vercel *)', 'Bash(npm publish *)',
  ],
};

// Never in agent mode: the view is the owner's to write, and settings come from view\config.json or the defaults.
export function ensureHome() {
  if (AGENT) return;
  for (const p of [HOME, paths.board, paths.runs, paths.worktrees, paths.lessons, paths.foreman]) {
    fs.mkdirSync(p, { recursive: true });
  }
  if (!fs.existsSync(paths.config)) writeJson(paths.config, DEFAULTS);
  if (!fs.existsSync(paths.repos)) writeJson(paths.repos, {});
}

export function config() {
  const user = readJson(paths.config, {});
  const cfg = {
    ...DEFAULTS, ...user,
    pace: { ...DEFAULTS.pace, ...user.pace },
    defaults: { ...DEFAULTS.defaults, ...user.defaults },
  };
  // The strict pace (`atelier limits strict`, pace.strict) also runs fewer tasks at once. The caps are applied here,
  // on the way out, so the owner's own numbers stay in the file untouched and `atelier limits normal` brings them
  // back by doing nothing more than clearing the switch.
  if (cfg.pace.strict) {
    // Owner, 22 Dec: one task at a time overall while strict ("we're using way too much"). Both caps are settings:
    // pace.maxParallel and pace.perProject change what strict allows, without touching the normal numbers.
    const cap = (set, usual) => (Number.isInteger(set) && set > 0 ? set : usual);
    const total = cap(cfg.pace.maxParallel, STRICT.maxParallel), each = cap(cfg.pace.perProject, STRICT.perProject);
    cfg.maxParallel = Math.min(cfg.maxParallel, total);
    cfg.perProject = Math.min(cfg.perProject || each, each);
  }
  return cfg;
}
// What the strict pace allows: tasks at once across all projects and in each project, and the points of slack on
// the even weekly pace (8 normally). weekDollars: a whole week of the plan in dollars, for the 5-hour line's dollar
// stand-in (lib/limits.mjs fiveHourShare) until pace.weekDollars says otherwise.
export const STRICT = { maxParallel: 1, perProject: 1, slack: 1, weekDollars: 3000 };

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameRetry(tmp, file);
}

// Windows refuses a rename while another process (a reader, antivirus, the indexer) has the target open, which
// crashed runners mid-write. It clears within milliseconds, so retry briefly before giving up.
export function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { fs.rmSync(from, { force: true }); } catch { /* leave it */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 + i * 10);
    }
  }
}

// Lives here rather than in the runner so that read-only callers (the Inbox, Tuesday) can ask whether a
// process is up without loading the runner and everything it pulls in.
export function alive(pid) {
  if (!pid) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Is this process agent code? The flag, or (whatever the environment says) the Windows user being the agent
// account named in config, so an agent that clears ATELIER_AGENT still can't pass as the owner.
export function agentProcess(cfg = config()) {
  if (AGENT) return true;
  if (!cfg.agentAccount) return false;
  try { return os.userInfo().username.toLowerCase() === String(cfg.agentAccount).toLowerCase(); } catch { return false; }
}

export function runDir(id) {
  const dir = path.join(paths.runs, id);
  if (AGENT) return dir; // reading only: the run folder is made owner side
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Step 4 of docs/agent-account-design.md (section 3): agents' files live outside the owner's profile. Trial check 4
// failed because node and git examine every parent folder, so a folder the agent account works in can't sit under
// C:\Users\<owner>. With config.agentRoot set, a run is split in two: the runner's own files (runner.lock,
// runner.log, last-check.txt, iteration logs, BLOCKED.md, pr-body.md) stay in runDir(id) under ~/.atelier, and the
// files agents write (PROGRESS, DECISIONS, QUESTIONS, REVIEW.md, evidence\, out\) go to <agentRoot>\runs\<id>, with
// lessons in <agentRoot>\lessons. With agentRoot unset both are the same folder, exactly as before.
// In agent mode the agent side is AGENT_HOME, which runDir already points at.
// Task nhq5 found the gap: the owner switched agents over (agentAccount set) but agentRoot was never written, so this
// returned '' and agents were told to keep their notes in ~/.atelier, which their account is (rightly) denied. So
// with agentAccount set and agentRoot unset, the agent side is the default root, the one the bridge and setup use.
// With agentAccount off (and no agentRoot) it is '' again: one folder, exactly as before the account.
export const DEFAULT_AGENT_ROOT = 'C:\\atelier-agent';
export function agentRoot(cfg = config()) {
  if (AGENT) return AGENT_HOME;
  const root = cfg.agentRoot || (cfg.agentAccount ? DEFAULT_AGENT_ROOT : '');
  return root ? path.resolve(String(root)) : '';
}

// Where a run's agent-written files are. Readers use this; it never creates anything.
export function agentRunFolder(id) {
  const root = agentRoot();
  return root ? path.join(root, 'runs', id) : path.join(paths.runs, id);
}

// The same folder, made if missing (owner side only: in agent mode the owner side makes it).
export function agentRunDir(id) {
  const dir = agentRunFolder(id);
  if (!AGENT) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// A project's lessons file, made if missing (owner side, by the runner). Once agents have their own account the
// lessons move to the agent side (paths.lessons); the first time, it starts as a copy of the owner-side file, so
// what earlier tasks learned isn't silently left behind (task 8tzk). The owner-side file is never changed.
export function lessonsFile(alias) {
  const file = path.join(paths.lessons, `${alias}.md`);
  if (fs.existsSync(file)) return file;
  const before = path.join(HOME, 'lessons', `${alias}.md`);
  if (before !== file && fs.existsSync(before)) fs.copyFileSync(before, file);
  else fs.writeFileSync(file, `# Lessons — ${alias}\n`);
  return file;
}

export function resolveRepo(nameOrPath) {
  const repos = readJson(paths.repos, {});
  if (repos[nameOrPath]) return repos[nameOrPath];
  const abs = path.resolve(nameOrPath);
  if (fs.existsSync(abs)) return abs;
  throw new Error(`Unknown repo "${nameOrPath}". Add it with: atelier repo add <alias> <path>`);
}

export function repoAlias(repoPath) {
  const repos = readJson(paths.repos, {});
  const hit = Object.entries(repos).find(([, p]) => path.resolve(p) === path.resolve(repoPath));
  return hit ? hit[0] : path.basename(repoPath);
}
