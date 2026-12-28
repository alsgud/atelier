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
export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- the owner's own home is not for tests or agents' scripts (28 Dec 2026) ----------
// A new test imported this file before it set ATELIER_HOME, so it wrote a made-up project and a sign-in into the
// owner's ~/.atelier. A rule to set it first was already written down, so it is enforced here instead. Guarded are:
// every process of a test run (NODE_TEST_CONTEXT, which children inherit), and any program that isn't Atelier's own
// inside a task agent's shell (ATELIER_TASK). Everything Atelier starts is bin/ or lib/ of the installed copy.

// The signed-in Windows user's own, whatever USERPROFILE says: tests make up a home folder.
export function ownerHome() {
  try { return path.join(os.userInfo().homedir, '.atelier'); } catch { return path.join(os.homedir(), '.atelier'); }
}
// Is `entry` (process.argv[1]) one of this copy's programs? A task's worktree is a copy being worked on, not the
// installed Atelier, so nothing in one counts.
export function ownProgram(entry, pkg = PKG, owner = ownerHome()) {
  if (!entry) return false; // node -e, a script piped in
  const within = (at, dir) => at.startsWith(realPlace(dir) + path.sep);
  if (within(realPlace(pkg), path.join(owner, 'worktrees'))) return false;
  const at = realPlace(entry);
  return within(at, path.join(pkg, 'bin')) || within(at, path.join(pkg, 'lib'));
}
// Where state goes: a folder, or null for "a throwaway one". Throws rather than let a guarded process use the
// owner's own home by name.
export function pickHome({ env = process.env, entry = process.argv[1], pkg = PKG, owner = ownerHome(), fallback = path.join(os.homedir(), '.atelier') } = {}) {
  const named = env.ATELIER_HOME;
  const test = !!env.NODE_TEST_CONTEXT;
  if (!test && !(env.ATELIER_TASK && !ownProgram(entry, pkg, owner))) return named || fallback;
  if (!named) return samePlace(fallback, owner) ? null : fallback;
  if (samePlace(named, owner)) throw new Error(`ATELIER_HOME points at the owner’s own Atelier (${named}), which ${test ? 'a test run' : 'a script in a task agent’s shell'} must not touch. Set ATELIER_HOME to a temporary folder${test ? '' : ', or use the `atelier` command'}.`);
  return named;
}
function chooseHome() {
  const picked = pickHome();
  if (picked) return picked;
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-throwaway-'));
  process.env.ATELIER_HOME = made; // so what this process starts shares it, and knows it isn't the owner's
  process.on('exit', () => { try { fs.rmSync(made, { recursive: true, force: true }); } catch { /* temp: Windows clears it */ } });
  // Said out loud outside tests: a command that seems to work but reached nothing would mislead.
  if (!process.env.NODE_TEST_CONTEXT) console.error(`Atelier: this isn’t the installed Atelier, so it is using a throwaway folder (${made}), not the owner’s. Use the \`atelier\` command for real work, or set ATELIER_HOME.`);
  return made;
}
export const HOME = AGENT ? VIEW : chooseHome();

// An agent's shell can't serve the owner's own home: it would take the owner's port and schedule real work.
export function assertMayServe({ env = process.env, home = HOME, owner = ownerHome(), agent = agentProcess() } = {}) {
  if (!(env.ATELIER_TASK || env.ATELIER_ROLE === 'lead' || agent) || !samePlace(home, owner)) return;
  throw new Error('An agent can’t start a dashboard on the owner’s own Atelier. Set ATELIER_HOME to a temporary folder for a trial one, or file an ask so the owner can restart the real one.');
}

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
  return {
    ...DEFAULTS, ...user,
    pace: { ...DEFAULTS.pace, ...user.pace },
    defaults: { ...DEFAULTS.defaults, ...user.defaults },
  };
}

// ---------- a copy of the owner's data (27 Dec 2026) ----------
// A reviewer ran the dashboard on a copy of the real board in a temporary ATELIER_HOME and pressed Approve: the copy
// carried the owner's real commands and real folders, and one of them pushed a test site nobody had approved. A rule
// against it was already written down. So a copy is recognised here, and nothing in it may act on what it points at.
// A home is a copy when it isn't the owner's own (~/.atelier) and shares something real with it: that needs no mark, so
// copies made before this count too, and a test's home with its own made-up repos never does. A copy may be of only
// some of the files (a review stopped real processes from one without repos.json), so any of these is enough: a repo
// in repos.json or on a card that the owner's home names, or a project or card that is the owner's own one (same name,
// made at the same millisecond).
// (Both are hoisted functions: the choice of HOME above uses them.)
function realPlace(p) { let r = path.resolve(String(p)); try { r = fs.realpathSync.native(r); } catch { /* gone: as written */ } return process.platform === 'win32' ? r.toLowerCase() : r; }
function samePlace(a, b) { return realPlace(a) === realPlace(b); }
const ownHome = () => path.join(os.homedir(), '.atelier'); // asked each time: tests make up a home folder
export function copiedHome() {
  if (AGENT || samePlace(HOME, ownHome())) return false;
  const own = ownHome(), theirs = new Set(Object.values(readJson(path.join(own, 'repos.json'), {}) || {}).map(realPlace));
  const seen = new Map(); // many cards, few repos
  const theirRepo = r => { if (!r) return false; if (!seen.has(r)) seen.set(r, theirs.has(realPlace(r))); return seen.get(r); };
  if (Object.values(readJson(paths.repos, {}) || {}).some(theirRepo)) return true;
  const list = (dir, ext) => { try { return fs.readdirSync(dir).filter(f => f.endsWith(ext)); } catch { return []; } };
  const made = f => readJson(f, null)?.created;
  if (list(path.join(HOME, 'projects'), '.json').some(f => { const at = made(path.join(HOME, 'projects', f)); return at && at === made(path.join(own, 'projects', f)); })) return true;
  // Read here, not with lib/card.mjs, which imports this file. Only the lines above the card's body count.
  const field = (file, ...keys) => { let head = ''; try { head = fs.readFileSync(file, 'utf8').split(/\r?\n---\r?\n/)[0]; } catch { /* none */ } return keys.map(k => new RegExp(`^${k}:[ \\t]*(.*?)\\s*$`, 'm').exec(head)?.[1] || ''); };
  return list(paths.board, '.md').some(f => {
    const [r, at] = field(path.join(paths.board, f), 'repo', 'created');
    return theirRepo(r) || (!!at && at === field(path.join(own, 'board', f), 'created')[0]);
  });
}
export const COPY_WORDS = 'This is a copy of the owner’s Atelier data, so it can’t change anything outside itself. Nothing was done. Use the real dashboard for this.';
export function assertNotCopy() { if (copiedHome()) throw new Error(COPY_WORDS); }
// Whether something recorded as made in `home` belongs to this one. No record (made before homes were kept) counts
// only in the owner's own home.
export const madeHere = home => samePlace(HOME, home || ownHome());

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJson(file, value) { writeText(file, JSON.stringify(value, null, 2) + '\n'); }

// Written beside the file, then swapped in: a reader, or a crash part way, never meets half a file.
export function writeText(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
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

// A task's id, or an audit's or lead's run (audit-<project>, lead-<project>): one plain name. Ids arrive in requests and
// in files agents write, and end up in paths, so anything else ("../x", "a/b") stops here (audit finding 15).
export const plainId = id => /^[\w-]+$/.test(id);
export function checkId(id) { if (!plainId(id)) throw new Error(`“${String(id).slice(0, 60)}” isn’t a task id: ids are letters, numbers, - and _ only.`); return id; }

export function runDir(id) {
  checkId(id);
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
