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
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PKG, config, writeJson, readJson, renameRetry } from './home.mjs';
import * as gitx from './git.mjs';
import { agentSetup } from './bridge.mjs';

// What agents run: the CLI and what it reads at run time. No .git, no tests, no dashboard.
export const PARTS = ['bin', 'lib', 'roles', 'prompts', 'templates', 'package.json'];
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
  const current = (readText(shimFile(root)) || '').match(/[\\/]([0-9a-f]{40,64})[\\/]bin[\\/]atelier\.mjs/)?.[1];
  const removed = [];
  for (let i = keep; i < list.length; i++) {
    const v = list[i], replacedAt = list[i - 1].at;
    if (v.sha === current || now - replacedAt < graceMin * 60_000) continue;
    try { fs.rmSync(path.join(toolsDir(root), v.sha), { recursive: true, force: true }); removed.push(v.sha); } catch { /* next pass */ }
  }
  return removed;
}
