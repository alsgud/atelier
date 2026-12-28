// The agent's read-only view of Atelier (docs/agent-account-design.md section 2, "Reads"; step 2).
//
// Why it exists: under their own Windows account agents can't read ~/.atelier, yet they and the lead read the board,
// messages, requests, asks and criteria through the CLI all day. So the owner side publishes a snapshot into
// <agent root>\view\ (owner writes, agent reads), and in agent mode the CLI's HOME is that folder (lib/home.mjs).
//
// What goes in is an allowlist, never a copy of ~/.atelier with secrets filtered out: anything new in ~/.atelier
// stays out until someone decides it belongs here. That keeps out the dashboard token, sessions, passkeys, owner
// signatures, a project's env.json and hidden tests, the lead's ledger and usage files, and every config setting
// not listed in CONFIG_KEYS. A project's pending hidden-test request is stripped too: it names the hidden files.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, AGENT, paths, config, readJson, renameRetry } from './home.mjs';

// Settings agent-run code needs (pacing, defaults, the deny list, where the agent side lives). Nothing secret.
export const CONFIG_KEYS = ['maxParallel', 'perProject', 'pace', 'iterationTimeoutMin', 'checkTimeoutMin', 'stallAfterNoChange', 'defaults', 'deny', 'agentRoot', 'agentAccount', 'claudeDefaultModel', 'modelFallback', 'blockedModels'];
// Per project, the files under projects/<alias>/ an agent may read.
export const PROJECT_FILES = ['messages.jsonl', 'asks.json', 'criteria.json', 'checklist.json', 'screen.json', 'run-changes.json', 'picture-notes.json'];
const PROJECT_STRIP = ['holdoutRequest'];

// Where the view lives for this owner: <agentRoot>\view (C:\atelier-agent by default, as lib/bridge.mjs).
export const defaultDir = (cfg = config()) => path.join(cfg.agentRoot || 'C:\\atelier-agent', 'view');

// What the view should hold: { 'relative/path': Buffer }.
export function snapshot() {
  const files = {};
  const put = (rel, data) => { files[rel] = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n'); };
  const copy = (rel, from) => { try { const st = fs.lstatSync(from); if (st.isFile()) put(rel, fs.readFileSync(from)); } catch { /* not there */ } };
  const user = readJson(paths.config, {});
  put('config.json', Object.fromEntries(CONFIG_KEYS.filter(k => k in user).map(k => [k, user[k]])));
  copy('repos.json', paths.repos);
  copy('limits.json', paths.limits);
  copy('events.jsonl', paths.events);
  for (const name of list(paths.board)) if (/^[A-Za-z0-9_]+\.md$/.test(name)) copy(`board/${name}`, path.join(paths.board, name));
  const projects = path.join(HOME, 'projects');
  for (const name of list(projects)) {
    const m = /^([\w-]+)\.json$/.exec(name);
    if (!m) continue;
    const p = readJson(path.join(projects, name), null);
    if (!p || typeof p !== 'object') continue;
    for (const k of PROJECT_STRIP) delete p[k];
    put(`projects/${name}`, p);
    for (const f of PROJECT_FILES) copy(`projects/${m[1]}/${f}`, path.join(projects, m[1], f));
    const areas = areaList(m[1]);
    if (areas.length) put(`projects/${m[1]}/area-list.json`, areas);
  }
  return files;
}

// A project's areas as its lead reads them (`atelier area`): names, ids and pictures, with what the lead has set on top,
// so a new line or picture shows before the next map refresh. Going back to "auto" shows only after it: the map holds
// the lead's old choice until then. Only names go into the view, not the map with everything on it.
export function areaList(alias) {
  const dir = path.join(HOME, 'projects', alias);
  const map = readJson(path.join(dir, 'map', 'map.json'), null);
  if (!Array.isArray(map?.areas)) return readJson(path.join(dir, 'area-list.json'), []); // in the view
  const set = readJson(path.join(dir, 'map', 'areas.json'), {});
  const names = new Map([...(map.nodes || []), ...(map.areaPics || [])].map(n => [n.id, n.name]));
  const named = id => ({ id, name: names.get(id) || id });
  return map.areas.map(a => {
    const mine = set?.[a.id] || {};
    const all = [a.current, ...a.pics, ...a.older].filter(Boolean);
    const current = all.includes(mine.current) ? mine.current : a.current;
    return { ...named(a.id), line: mine.line || a.line, current: current ? named(current) : null, pics: all.filter(p => p !== current).map(named) };
  });
}

// The owner's conversation with a project's lead (lib/chat.mjs) isn't in the snapshot above: a message must reach the
// lead at once, not at the next minute's pass, and its files can be 40 MB each, too much to read every minute. So the
// dashboard calls this for one project as a message is sent, and publish() for all of them. The conversation is only
// ever appended to and a stored file never changes, so a copy of the right size is up to date and left alone. The
// files go before the text that names them.
// Returns the relative paths it covers.
const TALK = /^projects\/([\w-]+)\/(chat\.jsonl|chat\/[\w.-]+)$/;
export function publishChat(alias, dir = defaultDir()) {
  const { kept, copy, from } = copier(alias, dir);
  for (const n of list(path.join(from, 'chat'))) copy(`chat/${n}`);
  copy('chat.jsonl');
  return kept;
}

// The kept pictures of a project's picture notes (lib/picture-notes.mjs), for a lead under the agents' account. Only
// the notes still open: a closed one's pictures leave the view. The notes' words travel with PROJECT_FILES. Read here
// without that module, which reaches back to this one; the names are checked as its noteFile checks them.
const NOTE_PICTURE = /^N-\d+-(before|spot|after-\d+)\.(png|jpg|gif|webp)$/;
export function publishNotes(alias, dir = defaultDir()) {
  const { kept, copy, from } = copier(alias, dir);
  const store = readJson(path.join(from, 'picture-notes.json'), null);
  for (const n of Array.isArray(store?.notes) ? store.notes : []) {
    if (!n || n.state === 'closed') continue;
    for (const f of [n.before, n.after, `${n.id}-spot.png`]) if (typeof f === 'string' && NOTE_PICTURE.test(f)) {
      // One that can't be copied now is tried again next pass; it must not stop everything else reaching the agents.
      try { copy(`picture-notes/${f}`); } catch { /* next pass */ }
    }
  }
  return kept;
}

// Copies files of one project's folder that never change once written, so one of the right size is left alone.
function copier(alias, dir) {
  if (AGENT) throw new Error('the view is published owner side, not in agent mode.');
  const from = path.join(HOME, 'projects', alias), to = path.join(dir, 'projects', alias);
  const kept = [];
  const copy = rel => {
    const src = path.join(from, rel), at = path.join(to, rel);
    const st = fs.lstatSync(src, { throwIfNoEntry: false });
    if (!st?.isFile()) return;
    kept.push(`projects/${alias}/${rel}`);
    if (fs.statSync(at, { throwIfNoEntry: false })?.size === st.size) return;
    fs.mkdirSync(path.dirname(at), { recursive: true });
    const tmp = `${at}.${process.pid}.tmp`;
    fs.copyFileSync(src, tmp);
    renameRetry(tmp, at);
  };
  return { kept, copy, from };
}

// Write the snapshot into dir: changed files through a temp file and renameRetry, files no longer in it removed.
// Readers may see one file newer than another mid-publish, never a half-written one. Owner side only.
export function publish(dir = defaultDir()) {
  if (AGENT) throw new Error('the view is published owner side, not in agent mode.');
  dir = path.resolve(dir);
  if (path.resolve(HOME).toLowerCase() === dir.toLowerCase()) throw new Error('the view can\'t be ~/.atelier itself.');
  const want = snapshot();
  fs.mkdirSync(dir, { recursive: true });
  // Notes' pictures go first: the event and the note that name them must not arrive before they do.
  const noted = Object.keys(want).flatMap(rel => { const m = /^projects\/([\w-]+)\.json$/.exec(rel); return m ? publishNotes(m[1], dir) : []; });
  let wrote = 0;
  for (const [rel, data] of Object.entries(want)) {
    const at = path.join(dir, ...rel.split('/'));
    let had = null;
    try { had = fs.readFileSync(at); } catch { /* new */ }
    if (had && had.equals(data)) continue;
    fs.mkdirSync(path.dirname(at), { recursive: true });
    const tmp = `${at}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data);
    renameRetry(tmp, at);
    wrote++;
  }
  // The folders readers expect even when empty: some readers (messages, project.dir) make a project's folder if
  // it's missing, which the agent account can't do in the view.
  fs.mkdirSync(path.join(dir, 'board'), { recursive: true });
  for (const rel of Object.keys(want)) { const m = /^projects\/([\w-]+)\.json$/.exec(rel); if (m) fs.mkdirSync(path.join(dir, 'projects', m[1]), { recursive: true }); }
  const keep = new Set([...Object.keys(want), ...noted]);
  for (const rel of Object.keys(want)) {
    const m = /^projects\/([\w-]+)\.json$/.exec(rel);
    if (m) for (const k of publishChat(m[1], dir)) keep.add(k);
  }
  let removed = 0;
  // A message can be published by the dashboard while this pass runs: neither it nor its half-written copy is stale.
  const arriving = rel => TALK.test(rel.replace(/\.\d+\.tmp$/, '')) && fs.existsSync(path.join(HOME, ...rel.replace(/\.\d+\.tmp$/, '').split('/')));
  for (const rel of walk(dir)) if (!keep.has(rel) && !arriving(rel)) { fs.rmSync(path.join(dir, ...rel.split('/')), { force: true }); removed++; }
  return { dir, files: keep.size, wrote, removed };
}

function list(dir) { try { return fs.readdirSync(dir); } catch { return []; } }
function walk(dir, pre = '') {
  const out = [];
  for (const d of (() => { try { return fs.readdirSync(path.join(dir, pre), { withFileTypes: true }); } catch { return []; } })()) {
    const rel = pre ? `${pre}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...walk(dir, rel));
    else out.push(rel);
  }
  return out;
}
