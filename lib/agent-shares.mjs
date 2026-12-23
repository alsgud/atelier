// Read-only copies of two of the owner's things for agents under their own Windows account (task n4ag, C-38b-5;
// owner's answer A-79). Why: the account can't open the owner's profile, so voice-assistant's tests would download
// gigabytes of AI models again, and tuesday-opt-visual has no artwork to work on.
//
// What is shared is the list below and nothing else. No agent, project setting or drop file can add to it. Never
// .tuesday, .mem0, a key or a sign-in: agents go without those on purpose.
//
// The copies go in <agent root>\tools\shares\<name>\<id>\. tools\ is already readable and not writable by the
// account (agent-account setup), so no folder's rights change. A version folder is filled under a .tmp name, stamped
// and only then named in current.json, so an interrupted copy is never used. Gigabytes take minutes, so the scheduler
// only starts this file as its own process (startShares) and never copies anything itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME, readJson, writeJson, renameRetry } from './home.mjs';
import { agentSetup, checkRoot } from './bridge.mjs';

const hub = (repo, skip) => ({ from: ['.cache', 'huggingface', 'hub', repo], to: ['hf', 'hub', repo], skip });

export const SHARES = [
  {
    // Only the models voice-assistant's tests load, and only the files they load: whole, Parakeet alone is 3.2 GB.
    name: 'models', project: 'voice-assistant', limit: 4e9,
    parts: [
      hub('models--istupakov--parakeet-tdt-0.6b-v3-onnx', /(^|\/)(encoder-model\.onnx(\.data)?|decoder_joint-model\.onnx)$/),
      hub('models--istupakov--silero-vad-onnx'),
      hub('models--pipecat-ai--smart-turn-v3'),
      hub('models--videosdk-live--Namo-Turn-Detector-v1-English'),
      hub('models--audeering--wav2vec2-large-robust-12-ft-emotion-msp-dim'),
      { from: ['Documents', 'voice-assistant', 'data', 'models', 'fastembed', 'models--nomic-ai--nomic-embed-text-v1.5'], to: ['fastembed', 'models--nomic-ai--nomic-embed-text-v1.5'] },
    ],
    // Offline, because the copy can't be written to: an online look-up that found a newer model would try to.
    env: dir => ({ HF_HOME: path.join(dir, 'hf'), HF_HUB_OFFLINE: '1', EMBED_CACHE_DIR: path.join(dir, 'fastembed') }),
  },
  {
    // The folder keeps its name: some of the project's scripts refuse a path without "tuesday-assets" in it.
    name: 'artwork', project: 'tuesday-opt-visual',
    parts: [{ from: ['Documents', 'tuesday-assets'], to: ['tuesday-assets'] }],
    env: dir => {
      const a = path.join(dir, 'tuesday-assets');
      return { TUESDAY_ASSETS: a, SHIBAHU_WORK: path.join(a, 'shibahu-work'), SHIBAHU_TEXTURES: path.join(a, 'shibahu', 'Shibahu', 'Data', 'Texture') };
    },
  },
];

export const sharesDir = root => path.join(root, 'tools', 'shares');
const STAMP = 'published.json';
const CHECK_EVERY_MS = 10 * 60_000;
const LOCK_STALE_MS = 3 * 60 * 60_000;
const SPARE_BYTES = 2e9; // left free on the disk after a copy

// The whole copy in use for one share, '' when there is none. Only a stamped folder counts.
export function sharedDir(root, name) {
  const base = path.join(sharesDir(root), name);
  const id = String(readJson(path.join(base, 'current.json'), {}).id || '');
  return /^[0-9a-f]{16}$/.test(id) && fs.existsSync(path.join(base, id, STAMP)) ? path.join(base, id) : '';
}

// What a run of `project` is told, so its code finds the copies. {} until there are some.
export function sharedEnv(root, project) {
  const env = {};
  for (const s of SHARES) {
    const dir = s.project === project ? sharedDir(root, s.name) : '';
    if (dir) Object.assign(env, s.env(dir));
  }
  return env;
}

// Is there a folder of the owner's at this place, itself and not a link or junction to somewhere else?
function realFolder(home, parts) {
  try {
    const dir = path.join(home, ...parts);
    const want = path.join(fs.realpathSync.native(home), ...parts).toLowerCase();
    return fs.statSync(dir).isDirectory() && fs.realpathSync.native(dir).toLowerCase() === want ? dir : '';
  } catch { return ''; }
}

export const hasSource = (share, home = os.homedir()) => share.parts.some(p => realFolder(home, p.from));

// Would the switch-over give this project that share? For lib/agent-needs.mjs.
export const wouldShare = (project, name, home = os.homedir()) => SHARES.some(s => s.name === name && s.project === project && hasSource(s, home));

// Every file of one shared folder as { rel, file, size, mtime }. A link is followed only to a file inside the same
// folder (the model cache links its snapshots to its blobs); folder links and junctions are never walked into.
function walk(root, skip, rel = '', real = fs.realpathSync.native(root).toLowerCase() + path.sep) {
  const out = [];
  for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const p = rel ? `${rel}/${d.name}` : d.name;
    let file = path.join(root, p);
    if (d.isDirectory()) { if (p !== 'blobs') out.push(...walk(root, skip, p, real)); continue; }
    if (d.isSymbolicLink()) {
      try { file = fs.realpathSync.native(file); } catch { continue; }
      if (!file.toLowerCase().startsWith(real)) continue;
    } else if (!d.isFile()) continue;
    if (skip?.test(p)) continue;
    const st = fs.statSync(file);
    if (st.isFile()) out.push({ rel: p, file, size: st.size, mtime: Math.round(st.mtimeMs) });
  }
  return out;
}

function listing(share, home) {
  return share.parts.flatMap(part => {
    const dir = realFolder(home, part.from);
    return dir ? walk(dir, part.skip).map(f => ({ ...f, rel: `${part.to.join('/')}/${f.rel}` })) : [];
  });
}

const idOf = files => createHash('sha256').update(JSON.stringify(files.map(f => [f.rel, f.size, f.mtime]))).digest('hex').slice(0, 16);
const gb = n => `${(n / 1e9).toFixed(1)} GB`;
const freeBytes = dir => { const s = fs.statfsSync(dir); return s.bavail * s.bsize; };

// Makes one share's copy match the owner's. Returns { name, published, dir } ('' when there is nothing to share).
// Files that haven't changed are hard-linked from the copy before, so a small change costs neither time nor disk.
export function publishShare(share, { root = agentSetup().root, home = os.homedir(), free = freeBytes } = {}) {
  checkRoot(root);
  checkSource(home);
  const files = listing(share, home);
  if (!files.length) return { name: share.name, published: false, dir: '' };
  const total = files.reduce((n, f) => n + f.size, 0);
  if (share.limit && total > share.limit) throw new Error(`The ${share.name} are ${gb(total)}, over the ${gb(share.limit)} agreed, so no new copy was made.`);
  const id = idOf(files);
  const base = path.join(sharesDir(root), share.name);
  const dir = path.join(base, id);
  const pointer = path.join(base, 'current.json');
  let published = false;
  if (!fs.existsSync(path.join(dir, STAMP))) {
    const before = sharedDir(root, share.name);
    const had = new Map((before ? readJson(path.join(before, STAMP), {}).files || [] : []).map(([rel, size, mtime]) => [rel, `${size} ${mtime}`]));
    const same = f => had.get(f.rel) === `${f.size} ${f.mtime}`;
    fs.mkdirSync(base, { recursive: true });
    const need = files.filter(f => !same(f)).reduce((n, f) => n + f.size, 0);
    if (free(base) < need + SPARE_BYTES) throw new Error(`There isn't room for the agents' copy of the ${share.name}: it needs ${gb(need)} and ${gb(SPARE_BYTES)} to spare. Free some space; it is tried again by itself.`);
    const tmp = path.join(base, `.${id}.${process.pid}.tmp`);
    fs.rmSync(tmp, { recursive: true, force: true });
    try {
      for (const f of files) {
        const to = path.join(tmp, f.rel);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (same(f)) try { fs.linkSync(path.join(before, f.rel), to); continue; } catch { /* copy it */ }
        fs.copyFileSync(f.file, to);
      }
      if (idOf(listing(share, home)) !== id) throw new Error(`The ${share.name} changed while being copied; it is tried again shortly.`);
      writeJson(path.join(tmp, STAMP), { id, at: new Date().toISOString(), files: files.map(f => [f.rel, f.size, f.mtime]) });
      fs.rmSync(dir, { recursive: true, force: true });
      renameRetry(tmp, dir);
      published = true;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  if (readJson(pointer, {}).id !== id) { writeJson(pointer, { id }); published = true; }
  return { name: share.name, published, dir };
}

// Nothing of the owner's is copied by a trial or a test: an Atelier with a state folder of its own may only share
// files from a stand-in user folder. os.userInfo() ignores USERPROFILE, so it names the real one.
export function checkSource(home, atelierHome = HOME, real = os.userInfo().homedir) {
  const norm = p => path.resolve(p).toLowerCase();
  if (norm(home) === norm(real) && norm(atelierHome) !== norm(path.join(real, '.atelier'))) {
    throw new Error('this Atelier has a state folder of its own, so it copies nothing of yours');
  }
}

// ---- the copying process ----
const lockFile = root => path.join(sharesDir(root), 'copying.lock');
export const stateFile = root => path.join(sharesDir(root), 'state.json');

export function copying(root) {
  try {
    if (Date.now() - fs.statSync(lockFile(root)).mtimeMs > LOCK_STALE_MS) return false;
    const pid = Number(fs.readFileSync(lockFile(root), 'utf8'));
    if (!(pid > 0)) return false; // signal 0 to process 0 would always succeed
    process.kill(pid, 0);
    return true;
  } catch (e) { return e.code === 'EPERM'; }
}

// Removes half-made copies, and whole ones replaced long enough ago that no run can still be reading them.
function clearOld(root, name, graceMs, now = Date.now()) {
  const base = path.join(sharesDir(root), name);
  const current = path.basename(sharedDir(root, name));
  const since = current ? Date.parse(readJson(path.join(base, current, STAMP), {}).at) : NaN;
  let names = [];
  try { names = fs.readdirSync(base); } catch { return; }
  for (const n of names) {
    const old = /^[0-9a-f]{16}$/.test(n) && n !== current && now - since >= graceMs;
    if (old || n.endsWith('.tmp')) try { fs.rmSync(path.join(base, n), { recursive: true, force: true }); } catch { /* next time */ }
  }
}

// One pass over every share, by one process at a time. A share that fails keeps the copy it had and doesn't stop the
// others. Returns { published: bool, errors }, or null when another process is at it.
export function publishShares({ root = agentSetup().root, home = os.homedir(), free, graceMs = 2 * 60 * 60_000 } = {}) {
  checkRoot(root);
  checkSource(home);
  fs.mkdirSync(sharesDir(root), { recursive: true });
  if (copying(root)) return null;
  fs.rmSync(lockFile(root), { force: true });
  try { fs.writeFileSync(lockFile(root), String(process.pid), { flag: 'wx' }); } catch { return null; }
  const errors = [];
  let published = false;
  try {
    for (const s of SHARES) {
      clearOld(root, s.name, graceMs);
      try { published = publishShare(s, { root, home, ...(free ? { free } : {}) }).published || published; }
      catch (e) { errors.push(`could not copy the ${s.name} for the agents: ${e.message}`); }
    }
    writeJson(stateFile(root), { checkedAt: new Date().toISOString(), errors });
  } finally {
    fs.rmSync(lockFile(root), { force: true });
  }
  return { published, errors };
}

const SELF = fileURLToPath(import.meta.url);

// What the scheduler and the switch-over call: starts a copying process unless one is at it, one looked in the last
// few minutes (`force` skips that), or there is nothing of the owner's to share. Returns whether it started one.
export function startShares({ root = agentSetup().root, home = os.homedir(), force = false, start = spawn } = {}) {
  try { checkRoot(root); checkSource(home); } catch { return false; }
  if (!force && Date.now() - (fs.statSync(stateFile(root), { throwIfNoEntry: false })?.mtimeMs || 0) < CHECK_EVERY_MS) return false;
  if (!SHARES.some(s => hasSource(s, home)) || copying(root)) return false;
  start(process.execPath, [SELF, root, home], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return true;
}

// Run as a script: `node lib/agent-shares.mjs <agent root> <owner's folder>`.
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === SELF.toLowerCase()) {
  const [root, home] = process.argv.slice(2);
  try {
    const r = publishShares({ ...(root ? { root } : {}), ...(home ? { home } : {}) });
    for (const e of r?.errors || []) console.error(e);
  } catch (e) {
    console.error(`Sharing with the agents failed: ${e.message}`);
    process.exitCode = 1;
  }
}
