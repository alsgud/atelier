// The lead's ledger (atelier/LEDGER.md and atelier/LEDGER-archive.md) is the lead's working memory. It changes
// at every heartbeat, so committing it buried each project's history: in Dec 2026, 95% of the lead's commits
// ("Ledger: ...") touched nothing else. It stays in the project folder, where the lead and the dashboard read it,
// but out of git:
//   ensureExcluded(): the repo's own exclude list skips it (never committed, shared by every worktree);
//   untrack():        a repo that still tracks it stops, in one commit that carries nothing else;
//   backup():         one copy a day goes to ~/.atelier/projects/<alias>/ledger/, and the newest copy is put
//                     back if the file goes missing (a clone that merges the untracking commit loses its file).
// keepLocal() does all three; the sync tick runs it for every open project.
import fs from 'node:fs';
import path from 'node:path';
import * as gitx from './git.mjs';
import * as project from './project.mjs';
import * as events from './events.mjs';
import { resolveRepo } from './home.mjs';

export const FILES = ['atelier/LEDGER.md', 'atelier/LEDGER-archive.md'];
const MARK = "# atelier: the lead's ledger is local notes, never committed (backed up in ~/.atelier/projects/<alias>/ledger)";
export const EXCLUDES = [MARK, ...FILES.map(f => `/${f}`), '# atelier: end of ledger'];

const day = d => d.toISOString().slice(0, 10);
const nameOf = f => path.basename(f, '.md');

export function ensureExcluded(repo) {
  const common = gitx.git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir').out;
  if (!common) return false;
  const file = path.join(common, 'info', 'exclude');
  let text = ''; try { text = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  if (text.includes(MARK)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text.replace(/\s*$/, text ? '\n\n' : '')}${EXCLUDES.join('\n')}\n`);
  return true;
}

// Only when it's safe to make a commit that holds the untracking alone: on a branch, not mid-merge or rebase,
// and with nothing else staged. Otherwise it waits for a later tick. Returns the files that stopped being tracked.
export function untrack(repo) {
  const tracked = gitx.git(repo, 'ls-files', '--', ...FILES).out.split('\n').map(s => s.trim()).filter(Boolean);
  if (!tracked.length) return [];
  if (!gitx.git(repo, 'symbolic-ref', '-q', 'HEAD').ok) return [];
  const gitDir = gitx.git(repo, 'rev-parse', '--path-format=absolute', '--git-dir').out;
  if (!gitDir || ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some(f => fs.existsSync(path.join(gitDir, f)))) return [];
  if (gitx.git(repo, 'diff', '--cached', '--name-only').out) return [];
  if (!gitx.git(repo, 'rm', '--cached', '-q', '--', ...tracked).ok) return [];
  const c = gitx.git(repo, 'commit', '-q', '--no-verify', '-m', "atelier: keep the lead's ledger out of git (local notes, backed up daily by Atelier)");
  if (!c.ok) { gitx.git(repo, 'reset', '-q', '--', ...tracked); return []; }
  return tracked;
}

function newestCopy(dir, name) {
  let list = [];
  try { list = fs.readdirSync(dir); } catch { return null; }
  const re = new RegExp(`^${name}-\\d{4}-\\d{2}-\\d{2}\\.md$`);
  const hits = list.filter(f => re.test(f)).sort();
  return hits.length ? path.join(dir, hits[hits.length - 1]) : null;
}

// Keeps today's copy of each ledger file (rewritten while it changes during the day), and puts the newest copy
// back when the file is missing. Returns the files put back.
export function backup(alias, repo, { now = new Date(), dir = path.join(project.dir(alias), 'ledger') } = {}) {
  const restored = [];
  for (const f of FILES) {
    const src = path.join(repo, f);
    const latest = newestCopy(dir, nameOf(f));
    if (!fs.existsSync(src)) {
      if (latest) { fs.mkdirSync(path.dirname(src), { recursive: true }); fs.copyFileSync(latest, src); restored.push(f); }
      continue;
    }
    const text = fs.readFileSync(src, 'utf8');
    if (latest && fs.readFileSync(latest, 'utf8') === text) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${nameOf(f)}-${day(now)}.md`), text);
  }
  return restored;
}

export function keepLocal(alias) {
  const p = project.tryLoad(alias);
  if (!p || p.closed) return null;
  let repo;
  try { repo = resolveRepo(alias); } catch { return null; }
  if (!fs.existsSync(path.join(repo, 'atelier')) || !gitx.git(repo, 'rev-parse', '--git-dir').ok) return null;
  const restored = backup(alias, repo);
  ensureExcluded(repo);
  const untracked = untrack(repo);
  if (untracked.length) events.emit(alias, 'ledger', `the lead's ledger is no longer committed (${untracked.join(', ')}); Atelier keeps a daily copy`);
  if (restored.length) events.emit(alias, 'ledger', `put back ${restored.join(', ')} from Atelier's copy`);
  return { restored, untracked };
}
