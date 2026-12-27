// The project map's data (C-58, AC-25; atelier/briefs/r8-map-build.md, piece 1; rulings R-27 to R-30): every project has
// a stored, ready-made map of its ideas, decisions, work, papers, pictures and the owner's words, with places.
//
// Why it exists: the accepted design read one project by hand into a page. This keeps that map for every project, kept
// true as things change, so the dashboard answers from a file and never works anything out while the owner waits (R-4).
// A port of atelier/design/free-map/collect.mjs and atelier/design/montage/collect.mjs; places are lib/project-map-place.mjs.
//
// ── For the dashboard (piece 3) and the page (piece 2) ──
//   readMap(alias, { v, picture })  -> the answer below, from the stored copy, at once. With the same v: { v, same: true }.
//                                      picture(nodeId, 'small' | 'large') returns the signed address for a picture.
//   refreshMap(alias, { force })    -> Promise<boolean>: works it out in a child process and stores it; true if it changed.
//                                      Nothing changed in the sources: no work. Never throws; see mapState for problems.
//   mapState(alias)                 -> { building, problem, v, at }
//   pictureFile(alias, id, size)    -> the file behind a picture in the current map, or null. Serve only what this returns.
//   refreshMapNow(alias, { force }) -> boolean, in this process (the child's own work, and tests).
//   markOpened(alias)               -> the owner is looking at this map (a map nobody has named is named only then).
//   naming(alias)                   -> Promise of the naming that a refresh started, if one is running.
//
// The answer:
//   { v, at, now, building, problem?, name, left, looked,
//     nodes:  [{ id, kind, name, key, words, line, sub, t, ... }],
//     links:  [{ a, b, why, n, unsure? }],
//     places: { pc, phone },          Full. Each { nodeId: [x, y, wide, high, tilt, letters] }; both are the same
//                                     arrangement, as in the design (a phone opens on a part of it).
//     simple: { places: { pc, phone },  each { at: { id: [x, y, w, h, tilt, letters, level] }, mats: { subjectId: [x, y, w, h, ox, oy] } }
//               top, heard, tier: { id: 0|1|2 }, weight: { id: n } },
//     areas: [{ id, line, current, pics, older, tasks, waiting }],   one per subject, in the map's own order
//     areaPics: [{ id, kind: 'pic', name, sub, t, pic: 1, small, large }],   pictures only areas show, newest first
//     counts: { unplaced, undated, unknownAreas } }
//
// Areas (round 9, lib/project-areas.mjs; atelier/briefs/r9-areas-notes.md): line is at most seven words ('' if there is
// nothing to say); current is a picture's id or null; pics are up to 8 beside it, newest first; older is the rest. A
// picture's id is found in nodes (kind pic) or else in areaPics: the map draws only the first kind. tasks are the open
// ones, those being worked on first; waiting are the ids that need the owner. The lead's line and current picture come
// from areas.json, { "<subjectId>": { line, current } }.
// Where this is more exact than the brief, or differs from it:
//   - kind is the design's own word, as sample.js shows: part (subject), piece (a named piece of a subject; Full only,
//     Simple leaves them out), idea, rule (decision), said (the owner's words), task (work), doc (paper), pic (picture).
//   - extra fields: subjects main: 1, rows, pieces; every node but a piece has weight and a key; decisions said, plain,
//     dayOnly; ideas open, status, asked, tasks; work role, state, life; pictures pic: 1, big (0 to 3), small, large.
//   - simple.heard is { decisionId: keyword }. For Simple the page splits each one into the words and the decision
//     (splitHeard in lib/project-map-place.mjs); the places, tier and weight already include the ids 'q:<decisionId>'.
//   - t is 0 when no time is known: leave the thing out of the story (counts.undated).
//
// Stored in projects/<alias>/map/: names.json and areas.json (the lead's, only ever read here), places.json, map.json,
// pictures.json (where picture files are, relative to Atelier's folder; never part of the answer), small/ and
// copies.json and copies-wanted.json (the small copies), pictures-seen.json (sizes already read), state.json, history.json (when
// things were first written, up to a commit), unnamed.json (what has no name yet). New things are named by
// lib/project-map-names.mjs, into auto-names.json. Nothing is written anywhere else, and the project's repo is only
// read, on its team branch, never from the folder on disk.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME, AGENT, readJson, writeJson, resolveRepo, agentRunFolder, alive } from './home.mjs';
import * as project from './project.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as chat from './chat.mjs';
import * as asks from './asks.mjs';
import * as checklist from './checklist.mjs';
import { openQuestion } from './inbox.mjs';
import { placeFull, placeSimple, two } from './project-map-place.mjs';
import { areasOf, smallCopies } from './project-areas.mjs';

const VERSION = 4; // bump when the way a map is worked out changes, so stored maps are made again
const DAY = 864e5, LOCK_MS = 10 * 60_000, CHILD_MS = 5 * 60_000;
const SELF = fileURLToPath(import.meta.url);
const NAMER = path.join(path.dirname(SELF), 'project-map-names.mjs');

export const mapDir = (alias) => path.join(project.PROJECTS, checked(alias), 'map');
const at = (alias, name) => path.join(mapDir(alias), name);
function checked(alias) {
  if (!/^[\w-]+$/.test(String(alias || ''))) throw new Error('That isn’t a project name.');
  return String(alias);
}

// ---------- small things ----------
const sha = (x) => crypto.createHash('sha1').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 16);
const ms = (t) => Date.parse(t) || 0;
const byName = (key, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
const count = (list) => { const n = {}; for (const x of list) if (x) n[x] = (n[x] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)); };
const four = (s) => String(s || '').trim().split(/\s+/).slice(0, 4).join(' ').replace(/[\s,.;:—–-]+$/, '') || String(s || '');

// A file that is there but can't be read must not look like an empty one: the map would drop everything from it, and
// their places with them. So it is a problem, and the last good map stays.
function strict(file, fallback) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return fallback; throw new Plain(`Atelier couldn’t read ${path.basename(file)} for this map. It will try again.`); }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Plain(`${path.basename(file)} isn’t valid, so the map was left as it was. Ask the project’s lead to fix it.`); }
}
class Plain extends Error {} // its message is for the owner

// Keys, addresses and folders on this PC never go into the map, whoever wrote them down.
const SECRET = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, 'an email address'],
  // A folder's name may hold spaces, but then the next slash must lean the same way as the path's first one, so that
  // "D:\stuff now and/or later" keeps its sentence. Neither a full stop and a space nor "and/or" is part of a name.
  [/(?:\b[A-Za-z]:|~)(?=([\\/]))(?:[\\/]+(?:[^\\/\s,;:()'"`<>|]+(?=[\\/])|(?:(?!\. |\b(?:and\/or|either\/or|w\/))[^\\/\n,;:()'"`<>|])+?(?=\1)))*[\\/]+[^\s,;()'"`<>|]*(?<![.!?])/g, 'a folder on your PC'],
  [/(?<![\w.])\/(?:[a-z]\/|mnt\/[a-z]\/)?(?:Users|home)\/[^\s,;()'"`<>|]+/gi, 'a folder on your PC'],
  [/\b(?:sk|pk|rk)-[\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bxox[abprs]-[\w-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g, '(a key, hidden)'],
  [/\b(?:sk|pk|rk)_(?=[\w-]*\d)[\w-]{16,}/g, '(a key, hidden)'], // voice and payment services' form
  [/\b(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{32,}\b/g, '(a key, hidden)'],
  // One unbroken run: hex, or letters and digits in one case. No - or _ inside, so file names and ids come through.
  [/(?<![A-Za-z0-9])(?:[0-9a-fA-F]{32,}|(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{32,}|(?=[A-Z]*\d)(?=\d*[A-Z])[A-Z0-9]{32,})(?![A-Za-z0-9])/g, '(a key, hidden)'],
  // A key with slashes in it (the AWS form), which the runs above stop at.
  [/(?<![A-Za-z0-9+/])(?=[A-Za-z0-9+/]*[+/])[A-Za-z0-9+/]{32,}={0,2}/g, (run) => (random(run) ? '(a key, hidden)' : run)],
  // "password: x". After "token" or "pin" a short ordinary word or number is just writing: "token: keep", "pin: 4 digits".
  [/\b(password|passwd|secret|token|api[_ -]?key|pin)(\s*[:=]\s*(?:(?:is|was)\s+)?)(\S+)/gi, (all, word, is, value) => (/^(token|pin)$/i.test(word) && /^(?:[A-Za-z][a-z]{0,7}|\d{1,2})[.,;!?]*$/.test(value) ? all : `${word}${is}(hidden)`)],
  // "my password is x", "is: x", "changed the password to x": only a value that doesn't read as a word, so "the
  // password is wrong" stays.
  [/\b((?:password|passwd|passcode|secret|token|api[_ -]?key|pin(?: code| number)?)(?:\s+(?:for|to|on|of)(?:\s+[\w'’-]+){1,6}?)?(?:(?:\s+(?:is|was)|['’]s)(?:\s+(?:now|still|just|currently|actually|set\s+to))*(?:\s*[:=]\s*|\s+[-–—]+\s+|\s+)|\s+to\s+)["'`“]?)([^\s"'`“”,;]+)/gi, (all, lead, value) => {
    const bare = value.replace(/[.)]+$/, '');
    return secretValue(bare) ? `${lead}(hidden)${value.slice(bare.length)}` : all;
  }],
];
// Letters and digits mixed, a sign inside, or three digits and more. Not "8-character", "3rd" or the name of an encoding.
function secretValue(v) {
  if (/^\d{3,}$/.test(v)) return true;
  if (v.length < 4 || /^(?:\d+(?:-?[a-z]+)?\+?|base64|sha-?\d+|utf-?8|md5)$/i.test(v)) return false;
  return (/[A-Za-z]/.test(v) && /\d/.test(v)) || /[A-Za-z0-9][!@#$^&*+=~|][A-Za-z0-9!@#$^&*]/.test(v);
}
// A folder path or a long camelCase name changes between small letters, capitals and digits now and then; a key does it
// all the time. A capital before a small letter is how words are written, so it doesn't count.
function random(run) {
  if (!(/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run))) return false;
  const kind = (c) => (/[a-z]/.test(c) ? 'a' : /[A-Z]/.test(c) ? 'A' : /\d/.test(c) ? '1' : '');
  let changes = 0;
  for (let i = 1; i < run.length; i++) { const a = kind(run[i - 1]), b = kind(run[i]); if (a && b && a !== b && a + b !== 'Aa') changes++; }
  return changes >= Math.max(8, run.length * 0.2);
}
export const scrub = (s) => SECRET.reduce((t, [re, to]) => t.replace(re, to), String(s ?? ''));

// ---------- the team branch ----------
function git(repo, ...args) {
  const r = spawnSync('git', ['--no-optional-locks', '-c', 'core.quotepath=off', ...args], { cwd: repo, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

// Here and not in lib/git.mjs because the map is its only user (the lead's ruling on vnyx). Exported for its test.
// Many files of one commit with a single git start: a start costs a large part of a second on this PC, and one per file
// was most of the time a project map took. Returns a Map of name -> text for the files that are there (an empty file is
// '', a missing one or a folder has no entry), or null if git failed.
export function readFiles(cwd, rev, files) {
  const asked = [...new Set(files)].filter((f) => !/[\r\n]/.test(f)); // one name per line of input
  const found = new Map();
  if (!asked.length) return found;
  const r = spawnSync('git', ['--no-optional-locks', 'cat-file', '--batch'], { cwd, input: asked.map((f) => `${rev}:${f}\n`).join(''), windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) return null;
  // Each answer, in the order asked: "<id> <type> <bytes>\n<content>\n", or "<what was asked> missing\n". Sizes are in
  // bytes, so the content is cut out before it is read as text.
  let at = 0;
  for (const f of asked) {
    const end = r.stdout.indexOf('\n', at);
    if (end < 0) return null;
    const head = /^[0-9a-f]+ (\w+) (\d+)$/.exec(r.stdout.toString('utf8', at, end));
    at = end + 1;
    if (!head) continue;
    const size = Number(head[2]);
    if (head[1] === 'blob') found.set(f, r.stdout.toString('utf8', at, at + size));
    at += size + 1;
  }
  return found;
}

// The project's team branch: its own copy or origin's, whichever is ahead.
function teamRef(alias) {
  let repo;
  try { repo = resolveRepo(alias); } catch { throw new Plain('Atelier doesn’t know where this project’s code is. Add it with: atelier repo add.'); }
  const base = project.tryLoad(alias)?.base;
  const names = base ? [base] : ['main', 'master'];
  // One call for every candidate: each git start costs half a second on this PC.
  const refs = Object.fromEntries((git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', ...names.flatMap((n) => [`refs/heads/${n}`, `refs/remotes/origin/${n}`])) || '').split('\n').filter(Boolean).map((l) => l.split(' ')));
  for (const name of names) {
    const local = refs[`refs/heads/${name}`], remote = refs[`refs/remotes/origin/${name}`];
    if (local && remote && local !== remote && git(repo, 'merge-base', '--is-ancestor', local, remote) !== null) return { repo, sha: remote };
    if (local || remote) return { repo, sha: local || remote };
  }
  throw new Plain(base ? `This project’s team branch (${base}) isn’t in its repository.` : 'Atelier couldn’t read a main branch in this project’s repository.');
}

// ---------- what is read ----------
function namesOf(alias) { return strict(at(alias, 'names.json'), {}); }
// The machine's own names (lib/project-map-names.mjs). Read underneath names.json, so a name there always wins.
const autoOf = (alias) => readJson(at(alias, 'auto-names.json'), {});
const projectCards = (alias) => cards.all().filter((c) => c.meta.project === alias && c.meta.role !== 'lead').map((c) => ({ ...c.meta, id: String(c.meta.id), body: c.body }));
const criteriaOf = (alias) => strict(path.join(project.PROJECTS, alias, 'criteria.json'), {}).criteria || [];
const roundsOf = (alias) => { strict(path.join(project.PROJECTS, alias, 'checklist.json'), []); return checklist.rounds(alias); };
const looked = (alias) => Math.max(0, ...asks.all(alias).map((a) => ms(a.answer?.at)));
const openAsks = (alias) => asks.all(alias).filter((a) => a.status === 'open');
// Where the runs are is read from config.json: once a refresh, not once for each of thousands of cards.
const evidenceDir = (id) => path.join(cards.held('map-runs', () => path.dirname(agentRunFolder('x'))), id, 'evidence');
const statOf = (f) => { try { return fs.statSync(f); } catch { return null; } };

// ---------- what waits for the owner ----------
// The areas mark it, and it has to say what the Inbox says (lib/inbox.mjs, queueFor; the test compares the two): a plan
// to approve, a question that has reached the owner, an outcome or a finished line to judge, and whatever an open message
// of the lead is about. Stuck work is the lead's to sort out, so it counts only when such a message names it (mkbj review,
// 28 Dec: it was the one red thing in three real projects, with nothing for the owner to do).

// Specialists' questions go to the lead first; the owner sees one only if it's addressed to them or the lead hasn't
// answered it within 15 minutes. The question is read only while it's new.
function asked(card, now) {
  if (card.status !== 'needs-you') return false;
  if (!(now - Date.parse(card.updated || 0) < 15 * 60_000)) return true;
  const q = openQuestion(card.id);
  return /\bowner\b/i.test(q.title + q.body) && !/for the lead/i.test(q.title);
}
// list: the project's cards. same: a checklist line or outcome -> the idea on the map that stands for it.
function needsOwner(alias, list, same, now) {
  // A plan put inside a message is decided there: once that message is answered "no", nothing waits for the owner.
  const inAsk = new Set(asks.all(alias).filter((a) => a.plans?.length && a.status !== 'withdrawn' && a.answer?.verdict !== 'approve').flatMap((a) => a.plans));
  return new Set([
    ...list.filter((c) => (c.status === 'planned' && !inAsk.has(c.id)) || asked(c, now)).map((c) => c.id),
    ...[...criteriaOf(alias).filter((c) => c.status === 'awaiting-owner'), ...checklist.forOwner(alias).review.map((r) => r.item)].map((x) => same.get(x.id)),
    ...openAsks(alias).flatMap((a) => [a.task, ...(a.plans || []), ...(a.lines || []).map((l) => same.get(l))]),
  ].filter(Boolean));
}

// Everything a map is made from, as one short string. A card's heartbeat and cost change every minute and draw nothing,
// so only what is drawn counts.
function fingerprint(alias, ref, now) {
  const text = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const mine = projectCards(alias);
  return sha([VERSION, ref, Math.floor(now / DAY), text(at(alias, 'names.json')), text(at(alias, 'auto-names.json')),text(path.join(project.PROJECTS, alias, 'criteria.json')),
    text(path.join(project.PROJECTS, alias, 'checklist.json')), chat.all(alias).filter((m) => m.from === 'owner').map((m) => m.id), looked(alias), !!statOf(at(alias, 'places.json')),
    text(at(alias, 'areas.json')), openAsks(alias).map((a) => [a.id, a.task, a.plans, a.lines]),
    // A new question reaches the owner by time alone, and a message can be withdrawn after its answer.
    [...needsOwner(alias, mine, new Map(), now)].sort(),
    mine.map((c) => [c.id, c.title, c.body.match(/\bR-\d+\b/g), c.role, c.status,/review|fail/.exec(String(c.reason || ''))?.[0], c.files, c.for, c.criteria, statOf(evidenceDir(c.id))?.mtimeMs]).sort()]);
}

// ---------- pictures ----------
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
// Width and height from the file's own header: the map needs each picture's shape, and there is nothing to install.
export function imageSize(file) {
  let b;
  try {
    const fd = fs.openSync(file, 'r');
    try { const buf = Buffer.alloc(256 * 1024); b = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)); } finally { fs.closeSync(fd); }
  } catch { return null; }
  if (b.length < 30) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('latin1', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >>> 14) & 0x3fff) + 1]; }
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += m === 0xff ? 1 : 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

// Where a picture may be: a task's run folder or this map's own folder. A names file can't point the dashboard at any
// other file on the PC.
function roots(alias) {
  return { home: HOME, agent: path.dirname(path.dirname(agentRunFolder('x'))), allowed: [path.join(HOME, 'runs'), path.dirname(agentRunFolder('x')), mapDir(alias)] };
}
function pictureRef(alias, file) {
  if (!file || !IMAGE.test(file)) return null;
  const r = roots(alias);
  let real;
  try { real = fs.realpathSync(path.resolve(mapDir(alias), file)); if (!fs.statSync(real).isFile()) return null; } catch { return null; }
  const inside = (dir, f) => { const rel = path.relative(dir, f); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : null; };
  const real_ = (d) => { try { return fs.realpathSync(d); } catch { return d; } };
  if (!r.allowed.some((d) => inside(real_(d), real))) return null;
  const home = inside(real_(r.home), real);
  if (home) return home.replace(/\\/g, '/');
  const agent = inside(real_(r.agent), real);
  return agent ? 'agent:' + agent.replace(/\\/g, '/') : null;
}
function refFile(alias, ref) {
  const r = roots(alias);
  return ref.startsWith('agent:') ? path.join(r.agent, ref.slice(6)) : path.join(r.home, ref);
}
export function pictureFile(alias, id, size = 'small') {
  // Parsed once: a screen of an area asks for many pictures, and a large project has thousands listed.
  const ref = stored(alias, 'pictures.json')?.[id]?.[size === 'large' ? 'large' : 'small'];
  if (!ref) return null;
  const file = refFile(alias, ref);
  return pictureRef(alias, file) === ref ? file : null;
}

// ---------- subjects ----------
// No names file: the main folders of the team branch are the subjects. A folder holding much of the project is split
// into what is inside it. Of atelier/ only the designs and the research are things the project is about, and tests are
// about other parts, not a part of their own.
const SKIP = /(^|\/)(\.[^/]*|node_modules|vendor|dist|build|target|__pycache__|coverage|tests?|evidence)(\/|$)|^atelier\/(?!design\/|research\/)/;
const MOST = 12;
function folderSubjects(tree, before = []) {
  const files = tree.filter((f) => f.includes('/') && !SKIP.test(f));
  const childrenOf = (dir) => count(files.filter((f) => f.startsWith(dir) && f.slice(dir.length).includes('/')).map((f) => dir + f.slice(dir.length).split('/')[0] + '/'));
  const groups = new Map(childrenOf('')), done = new Set();
  for (let go = 0; go < 20; go++) {
    let split = false;
    for (const [dir, n] of [...groups].sort((a, b) => b[1] - a[1])) {
      if (done.has(dir) || dir.split('/').length > 3 || dir === 'atelier/research/') continue;
      const kids = childrenOf(dir), inKids = kids.reduce((q, [, k]) => q + k, 0);
      const wrapper = dir === 'atelier/' || (kids.length === 1 && inKids === n);
      // The designs stay one subject unless they are most of the project: then they are what it is about.
      const big = n > files.length * (dir === 'atelier/design/' ? 0.6 : 0.35) && kids.length >= 2;
      if (!wrapper && !big) continue;
      const take = wrapper ? kids : kids.slice(0, Math.max(0, MOST - groups.size));
      if (!wrapper && take.length < 2) continue;
      done.add(dir); groups.delete(dir); for (const [k, v] of take) groups.set(k, v);
      const rest = n - take.reduce((q, [, k]) => q + k, 0);
      if (rest > 1 && !wrapper) groups.set(dir, rest);
      split = true; break;
    }
    if (!split) break;
  }
  const found = [...groups].filter(([dir, n]) => n > 1 || dir.startsWith('atelier/')).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  // Subjects drawn once stay as they were, so nothing moves when a folder grows. Only a folder none of them covers is added.
  const old = before.map((s) => s.paths[0]);
  const dirs = [...old, ...found.map(([d]) => d).filter((d) => !old.some((o) => d.startsWith(o) || o.startsWith(d)))].slice(0, Math.max(MOST, old.length));
  const human = (s) => { const t = s.replace(/[-_]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const names = dirs.map((dir) => dir.split('/').filter(Boolean));
  return dirs.map((dir, i) => {
    if (before[i]) return before[i];
    const parts = names[i], twice = names.filter((o) => o.at(-1) === parts.at(-1)).length > 1;
    return { id: 's-' + dir.slice(0, -1).replace(/[^\w]+/g, '-'), name: four(human(twice && parts.length > 1 ? `${parts.at(-2)} ${parts.at(-1)}` : parts.at(-1))), is: '', paths: [dir] };
  });
}

// ---------- collect ----------
// Whether the model should be asked about a thing: it never has been, or what it chose (or what the thing had instead,
// when it was only asked for a keyword) is gone and it has no other subject. One the model left without a subject is
// not asked again, so this costs tokens only when subjects really change.
export const waiting = (item, things, ids) => {
  const g = things?.[item.id];
  return !g || (!item.sub && !g.none && !ids.has(g.sub));
};
const glob = (p, g) => (g.includes('*') ? new RegExp('^' + g.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')).test(p) : p.startsWith(g));
const best = (p, list) => list.map(([id, g]) => [id, Math.max(0, ...g.filter((x) => glob(p, x)).map((x) => x.length))]).filter((x) => x[1]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const stem = (s) => String(s || '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g)?.map((w) => w.replace(/(?<=..[^s])s$/, '')) || [];
const COMMON = new Set('the and for her his its with that this from what how when who you your new one all out not are was can may will more other them they thing things work project test atelier'.split(' '));

// The first sentence of a paper that reads as plain English (reports open with their task, date and file names).
const JARGON = /\b[A-Z]{1,2}-\d+|`|[\w-]+\.(?:md|mjs|js|py|ps1|json|png|toml)\b|\w\/\w|\w_\w|https?:|\[|^(?:status|task|research(?:ed|er)?|owner|labels?|goal|updates|consolidated)\b|\b(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{4}\b/i;
const plainLine = (src) => src.replace(/\r/g, '').replace(/```[\s\S]*?```/g, '').split(/\n\s*\n|\n(?=[#|>*-])/).filter((p) => /^[A-Z*]/.test(p)).flatMap((p) => p.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) (?=[A-Z])/)).find((s) => s.length > 40 && s.length < 170 && /[.!?]$/.test(s) && !JARGON.test(s)) || '';

// A quote really set off as one; in the decision's own text only one said to be the owner's.
const quoted = (x, lead) => [...(x || '').matchAll(/(^|[\s(])'((?:[^']|'(?=\w))+)'(?=[\s).,;:]|$)/g)]
  .filter((m) => !lead || /(owner\S*|words|added|sees?|were|was|is) ?(\w+ ){0,4}[^\w']{0,3}$/i.test(x.slice(Math.max(0, m.index - 44), m.index + m[1].length)))
  .map((m) => m[2].trim()).filter((q) => /^\w/.test(q) && q.split(/\s+/).length > 3)[0];

// The day each paper and each decision was first written, from the team branch's history. Walking all of it is the
// slowest thing git does here (well over a second on a large project), so what was found is kept with the commit it was
// found at: the same commit again costs nothing, and a later one only the commits since. A rewritten branch is walked
// from the start. `keep` is what to store, or null when nothing is new or git failed.
function firstDays(alias, repo, head) {
  const kept = readJson(at(alias, 'history.json'), null), usable = kept?.version === VERSION;
  if (usable && kept.head === head) return { born: new Map(kept.born), written: kept.written, keep: null };
  const onward = usable && git(repo, 'merge-base', '--is-ancestor', kept.head, head) !== null;
  const born = new Map(onward ? kept.born : []), written = onward ? { ...kept.written } : {};
  const log = (how, path_) => git(repo, 'log', '--reverse', ...how, '--format=@@@%cI', onward ? `${kept.head}..${head}` : head, '--', path_);
  const papers = log(['-M', '--diff-filter=AR', '--name-status'], '*.md');
  const rulings = log(['-p', '-U0'], 'atelier/RULINGS.md');
  let t = 0;
  for (const l of (papers || '').split('\n')) {
    if (l.startsWith('@@@')) { t = ms(l.slice(3)); continue; }
    const [kind, a, b] = l.split('\t');
    if (kind === 'A') { if (!born.has(a)) born.set(a, t); } else if (b) born.set(b, born.get(a) || t);
  }
  for (const l of (rulings || '').split('\n')) {
    if (l.startsWith('@@@')) t = ms(l.slice(3));
    const q = /^\+## ([A-Z]+-\d+):/.exec(l); if (q) written[q[1]] ??= t;
  }
  return { born, written, keep: papers === null || rulings === null ? null : { version: VERSION, head, born: [...born], written } };
}

export function collect(alias, ref, now = Date.now()) {
  const N = namesOf(alias), { repo, sha: head } = ref;
  const listed = git(repo, 'ls-tree', '-r', '--name-only', head);
  if (listed === null) throw new Plain('Atelier couldn’t read this project’s team branch. It will try again.');
  const tree = listed.split('\n').filter(Boolean), known = new Set(tree);
  const named = !!N.subjects?.length;
  const prior = strict(at(alias, 'places.json'), {});
  let subjects = named ? N.subjects : folderSubjects(tree, prior.folders || []);
  const folders = named ? [] : subjects;
  const auto = autoOf(alias), given = auto.things || {};
  if (!named) subjects = subjects.map((s) => (auto.rename?.[s.id] ? { ...s, ...auto.rename[s.id] } : s));
  // Subjects drafted while there were no folders stay once folders arrive, or everything on them would leave the map.
  if (!named && auto.subjects?.length) subjects = [...auto.subjects, ...subjects];
  if (!subjects.length) subjects = [{ id: 's-all', name: four(project.tryLoad(alias)?.name || alias), is: '', paths: [] }];
  const subIds = new Set(subjects.map((s) => s.id));
  const paths = subjects.map((s) => [s.id, s.paths || []]);
  const subjectOf = (p) => ((N.shared || []).includes(p) ? null : best(p, paths));
  const sure = (s) => (s && subIds.has(s) ? s : null);
  // Old things stay where they are for good: only the names file moves a thing to another subject, never later work.
  const was = (id) => sure(prior.subs?.[id]);

  const words = subjects.map((s) => [s.id, new Set(stem(`${s.name} ${(s.paths || []).map((p) => p.split('/').filter(Boolean).at(-1)).join(' ')}`).filter((w) => !COMMON.has(w)))]);
  const guess = (text) => { const has = new Set(stem(text)); const hits = words.map(([id, w]) => [id, [...w].filter((x) => has.has(x)).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]); return hits.length && hits[0][1] > (hits[1]?.[1] || 0) ? hits[0][0] : null; };

  const nodes = new Map(), links = new Map(), pictures = {}, sizes = {};
  let unplaced = 0;
  const add = (n) => (nodes.set(n.id, n), n.id);
  const link = (a, b, why, n = 1, more = {}) => { if (a === b || !nodes.has(a) || !nodes.has(b)) return; const k = a < b ? `${a}|${b}` : `${b}|${a}`, l = links.get(k); if (!l) links.set(k, { a, b, why, n, ...more }); else if (n > l.n) Object.assign(l, { a, b, why, n }); };
  const keyOf = (id) => N.keys?.[id]?.[0];
  const autoKey = (id) => given[id]?.key, autoSub = (id) => sure(given[id]?.sub), GUESSED = 'Atelier’s guess from its words';
  // What still has no keyword or no subject, and is waiting to be asked about: the next batch to be named.
  const unnamed = [];
  const want = (id, kind, text, sub, name, t) => {
    if ((name && sub) || !waiting({ id, sub }, given, subIds)) return;
    unnamed.push({ id, kind, text: scrub(text).replace(/\s+/g, ' ').trim().slice(0, 200), ...(sub ? { sub } : {}), ...(name || autoKey(id) ? { named: 1 } : {}), t: t || 0 });
  };

  for (const s of subjects) {
    add({ id: s.id, kind: 'part', name: s.name, line: s.is || '', sub: s.id, main: 1, pieces: (s.pieces || []).map(([n]) => n) });
    (s.pieces || []).forEach(([n], i) => { add({ id: `${s.id}.${i}`, kind: 'piece', name: n, line: `Inside ${s.name}`, sub: s.id }); link(`${s.id}.${i}`, s.id, 'is inside it', 3); });
  }
  for (const l of Array.isArray(N.links) ? N.links : []) {
    if ((N.behind || []).includes(l.a) || (N.behind || []).includes(l.b)) continue;
    if (l.say || l.n >= 4) link(l.a, l.b, l.say || `uses it in the code, in ${l.n} places`, l.unsure ? 1 : 2 + l.n / 10, l.unsure ? { unsure: 1 } : {});
  }

  // Task cards and their real story.
  const list = projectCards(alias);
  for (const c of list) { c.cites = new Set(c.body.match(/\bR-\d+\b/g) || []); c.wants = `${c.for || ''} ${c.criteria || ''}`.match(/\b(?:AC|C)-\d+/g) || []; }
  const byId = new Map(list.map((c) => [c.id, c])), story = new Map();
  for (const e of events.history()) if (byId.has(String(e.id))) (story.get(String(e.id)) || story.set(String(e.id), []).get(String(e.id))).push(e);
  const front = (l) => { const p = l.filter(([s]) => !(N.behind || []).includes(s)); return p.length ? p : l; };
  for (const c of list) c.subs = front(count(String(c.files || '').split(',').map((x) => x.trim().replace(/\*+$/, '')).filter(Boolean).map(subjectOf))).map(([s]) => s);
  const votesOf = (mine) => front(count(mine.filter((c) => c.status !== 'failed').flatMap((c) => c.subs.slice(0, 2))));
  const life = (c) => { // [when, state]: next, working, review, paused, stuck, done, dropped
    const s = [], put = (t, k) => { if (s.at(-1)?.[1] !== k) s.push([t, k]); };
    for (const e of story.get(c.id) || []) {
      const t = ms(e.ts), m = e.msg || '', last = s.at(-1)?.[1];
      if (e.type === 'added' || e.type === 'queued') { if (last !== 'working' && last !== 'review') put(t, 'next'); }
      else if (e.type === 'started') put(t, 'working'); else if (e.type === 'review-started') put(t, 'review');
      else if (e.type === 'reviewed') { if (!/approve/.test(m)) put(t, 'working'); }
      else if (e.type === 'land-failed' || e.type === 'stalled' || (e.type === 'needs-you' && /fail/.test(m))) put(t, 'stuck');
      else if (e.type === 'paused') { if (last !== 'stuck') put(t, 'paused'); } else if (e.type === 'done') put(t, 'done'); else if (e.type === 'failed') put(t, 'dropped');
    }
    const reason = String(c.reason || '');
    if (cards.stopped(c)) put(Math.min(ms(c.updated), now), 'dropped'); // stopped on purpose: it is over
    const end = cards.stopped(c) ? 'dropped' : { done: 'done', failed: 'dropped',running: /review/.test(reason) ? 'review' : 'working', review: 'review', queued: 'next', stalled: 'stuck', paused: /fail/.test(reason) ? 'stuck' : 'paused' }[c.status];
    if (end && s.at(-1)?.[1] !== end) put(Math.min(ms(c.updated), now), end);
    return s;
  };

  // The owner's ideas: the outcomes they are asked to judge, then every checklist line once. The same words asked again
  // are one idea.
  const same = new Map(), asWords = new Map(), ideas = [];
  const idea = (id, text, status, open, t, asked) => {
    const k = String(text).toLowerCase().replace(/\W+/g, ' ').trim(), old = asWords.get(k);
    if (old) { Object.assign(old, { status, open, t, again: (old.again || 0) + 1 }); same.set(id, old.id); return; }
    const o = { id, text: String(text), status, open, t, asked }; asWords.set(k, o); same.set(id, id); ideas.push(o);
  };
  for (const c of criteriaOf(alias)) {
    if ((c.level && c.level !== 'owner') || ['draft', 'withdrawn', 'dropped', 'replaced'].includes(c.status)) continue;
    const h = c.history || [], open = c.status !== 'accepted';
    idea(c.id, c.statement, c.status, open ? 1 : 0, ms(h.at(-1)?.at), ms(h[0]?.at));
  }
  const rounds = roundsOf(alias), wish = new Map(rounds.flatMap((r) => (r.items || []).map((i) => [i.id, i])));
  const final = (i) => { for (let n = 0; i.carriedTo && wish.has(i.carriedTo) && n < 20; n++) i = wish.get(i.carriedTo); return i; }; // moved to a later round: what became of it there
  for (const r of rounds) for (const first of r.items || []) {
    const i = final(first), open = ['open', 'sent-back', 'ready'].includes(i.status) ? 1 : 0;
    // Settled with no day kept: no time, rather than the day it was asked.
    idea(first.id, first.text, i.status, open, ms(i.judgedAt || i.droppedAt || i.movedAt || i.readyAt) || (open ? ms(r.at) : 0), ms(r.at));
  }
  for (const i of ideas) {
    const mine = list.filter((c) => c.status !== 'failed' && c.wants.some((w) => same.get(w) === i.id)), votes = votesOf(mine);
    const [name, where] = N.ideas?.[i.id] || [];
    if (name === null) continue; // the lead left it off
    const sub = sure(where) || was(i.id) || autoSub(i.id) || votes[0]?.[0] || guess(i.text);
    want(i.id, 'idea', i.text, sub, name || keyOf(i.id), i.t || i.asked);
    if (!sub) { unplaced++; continue; }
    const worked = votes.find((x) => x[0] === sub)?.[1];
    add({ id: i.id, kind: 'idea', name: name || autoKey(i.id) || four(i.text), words: i.text, sub, t: i.t, asked: i.asked, status: i.status, open: i.open, tasks: mine.filter((c) => c.status === 'done').length, ...(i.again ? { again: i.again } : {}) });
    link(i.id, sub, sure(where) ? 'this idea is about it' : worked ? `${worked === 1 ? 'a task' : `${worked} tasks`} for this idea worked here` : guess(i.text) === sub ? 'its words name it' : autoSub(i.id) === sub ? GUESSED : 'it was first put here', 3, sure(where) || worked ? {} : { unsure: 1 });
    for (const [s, n] of votes.slice(0, 3)) if (s !== sub && n > 1) link(i.id, s, `${n} tasks for this idea worked here`, 1.5);
  }

  // Which research and design papers are on the map. Chosen before anything is read, so every file is read in one go.
  const { born, written, keep } = firstDays(alias, repo, head);
  const PAPER = /^(?:atelier\/research|docs\/research|research)\/.+\.md$|^atelier\/design\/[^/]+\/README\.md$|^atelier\/DESIGN\.md$/;
  const chosenDocs = new Map((N.docs || []).map(([p, ...rest]) => [p, rest]));
  const newest = Math.max(0, ...[...chosenDocs.keys()].map((p) => born.get(p) || 0));
  const fresh = tree.filter((p) => PAPER.test(p) && !chosenDocs.has(p) && (!N.docs || (born.get(p) || 0) > newest)).sort((a, b) => (born.get(b) || 0) - (born.get(a) || 0) || (a < b ? -1 : 1)).slice(0, 40);
  const papers = [...chosenDocs.keys(), ...fresh].filter((p) => known.has(p) && chosenDocs.get(p)?.[0] !== null);
  const files = readFiles(repo, head, ['atelier/RULINGS.md', ...papers]);
  if (!files) throw new Plain('Atelier couldn’t read this project’s team branch. It will try again.');

  // The owner's decisions.
  const rulings = files.get('atelier/RULINGS.md') || '';
  const rules = {};
  for (const b of rulings.split(/^## /m).slice(1)) {
    const m = /^([A-Z]+-\d+):([^\n]*)\n?([\s\S]*)$/.exec(b.replace(/\r/g, '')); if (!m) continue;
    const foot = /_(\d{4}-\d\d-\d\d) · ([\s\S]*?)_\s*$/.exec(m[3].trim());
    const text = scrub(m[2].trim().replace(/ ?\((?:[A-Z]:|~)[\\/][^)]*\)/g, ''));
    const quote = quoted(scrub(foot?.[2])) || (N.quotesInText ?? !named ? quoted(text, 1) : undefined);
    rules[m[1]] = { words: text, quote, t: ms(foot?.[1]) };
  }
  // The names file leaves some decisions off on purpose. Ones made after it was written are new, and belong.
  const num = (id) => Number(/\d+$/.exec(id)?.[0] || 0), lastNamed = Math.max(0, ...Object.keys(N.rules || {}).map(num));
  // The day under a decision and the moment it was saved have to agree; if they don't, only the day is used.
  const agrees = (saved, date) => saved && saved - date > -14 * 36e5 && saved - date < 40 * 36e5;
  for (const [id, r] of Object.entries(rules)) {
    const chosen = N.rules?.[id];
    if (chosen === null || (N.rules && !chosen && num(id) <= lastNamed)) continue;
    const citing = list.filter((c) => c.cites.has(id) && c.cites.size <= 6), sub = sure(chosen?.[1]) || was(id) || autoSub(id) || guess(r.words) || votesOf(citing)[0]?.[0];
    want(id, 'decision', r.words, sub, chosen?.[0] || keyOf(id), r.t);
    if (!sub) { unplaced++; continue; }
    add({ id, kind: 'rule', name: chosen?.[0] || autoKey(id) || four(r.words), words: r.quote || r.words, said: r.quote ? 1 : 0, line: r.words, sub, ...(agrees(written[id], r.t) ? { t: written[id] } : r.t ? { t: r.t, dayOnly: 1 } : { t: 0 }) });
    link(id, sub, 'this decision is about it', 3, sure(chosen?.[1]) ? {} : { unsure: 1 });
  }
  for (const id of Object.keys(rules)) for (const m of rules[id].words.matchAll(/\b(replaces|updates|narrows|widens|refined|refines|lifted|corrects?|[Cc]orrection to|strengthens) (?:\w+ )?([A-Z]+-\d+)/gi)) link(id, m[2], `${/corr/i.test(m[1]) ? 'corrects' : /repl/i.test(m[1]) ? 'replaces' : 'changes'} this earlier decision`, 2.5);

  // Research and design papers.
  for (const p of papers) {
    const src = (files.get(p) || '').replace(/\r/g, ''), [name, where, line] = chosenDocs.get(p) || [];
    const title = /^#\s+(.+)$/m.exec(src)?.[1] || path.basename(p, '.md').replace(/[-_]+/g, ' ');
    const writers = list.filter((c) => String(c.files || '').includes(p));
    const sub = sure(where) || was(`d:${p}`) || subjectOf(p) || autoSub(`d:${p}`) || votesOf(writers)[0]?.[0] || guess(title) || sure(N.papers);
    want(`d:${p}`, 'paper', `${title}. ${line || plainLine(src)}`, sub, name || keyOf(`d:${p}`), born.get(p));
    if (!sub) { unplaced++; continue; }
    const id = add({ id: `d:${p}`, kind: 'doc', name: name || autoKey(`d:${p}`) || four(title.replace(/[*`]/g, '')), line: line || plainLine(src), sub, t: born.get(p) || 0 });
    link(id, sub, 'this paper is about it', 3, sure(where) || subjectOf(p) === sub ? {} : { unsure: 1 });
    for (const cited of new Set(src.match(/\b(?:AC|[RC])-\d+\b/g) || [])) { const to = cited.startsWith('R') ? cited : same.get(cited); if (to && nodes.get(to)?.sub === sub) link(id, to, `this paper names this ${cited.startsWith('R') ? 'decision' : 'idea'}`, 1.2); }
  }

  // Work: everything unfinished, and what finished in the last days.
  for (const c of list) {
    if (/^Request:/.test(c.title) && c.status !== 'running') continue;
    const s = life(c), end = s.at(-1);
    if (!end || end[1] === 'dropped' || (end[1] === 'done' && end[0] < now - (N.days || 5) * DAY)) continue;
    const [name, where] = N.work?.[c.id] || [];
    if (name === null) continue;
    const sub = sure(where) || was(c.id) || c.subs[0] || (c.role === 'researcher' ? sure(N.papers) : null) || autoSub(c.id) || guess(c.title);
    const title = String(c.title || c.id);
    want(c.id, 'work', title, sub, name || N.short?.[c.id] || keyOf(c.id), end[0]);
    if (!sub) { unplaced++; continue; }
    add({ id: c.id, kind: 'task', name: name || N.short?.[c.id] || autoKey(c.id) || four(title), words: title, role: c.role || 'builder', sub, t: end[0], state: end[1], life: s });
    link(c.id, sub, end[1] === 'done' ? 'this work was done here' : 'this work is here', 3);
    for (const o of c.subs.slice(1, 3)) if (o !== sub) link(c.id, o, end[1] === 'done' ? 'this work also touched it' : 'this work may touch it too', 1);
    for (const w of c.wants) link(c.id, same.get(w), 'this work is for this idea', 2.8);
    for (const r of c.cites) link(c.id, r, 'this work mentions this decision', c.cites.size > 6 ? 0.8 : 1.4);
  }

  // The owner's words: what the names file kept, and their newest messages to the lead.
  const say = (id, text, sub, t) => { add({ id, kind: 'said', name: text, words: text, said: 1, sub, t }); link(id, sub, 'you said this about it', 2); };
  for (const [id, x] of Object.entries(N.said || {})) if (sure(x.sub)) say(id, String(x.words), x.sub, x.t || 0); else unplaced++;
  for (const m of chat.all(alias).filter((x) => x.from === 'owner').slice(-40)) {
    const text = scrub(m.text).replace(/\s+/g, ' ').trim();
    if (text.split(' ').length < 4) continue;
    const sub = was(`m:${m.id}`) || nodes.get(m.about?.id)?.sub || guess(text); if (!sub) { unplaced++; continue; }
    say(`m:${m.id}`, text.length > 280 ? text.slice(0, 277).replace(/\s+\S*$/, '') + '…' : text, sub, ms(m.at));
    link(`m:${m.id}`, m.about?.id, 'you said this about it', 2.4);
  }

  // Pictures: the ones the names file chose, then those tasks made since. A picture's time is its own file's.
  const picture = (p) => {
    const large = pictureRef(alias, p.src); if (!large) return false;
    const file = path.resolve(mapDir(alias), p.src), smallSrc = file.replace(/\.l(\.\w+)$/, '.s$1'), small = (smallSrc !== file && pictureRef(alias, smallSrc)) || large;
    const id = String(p.id);
    pictures[id] = { small, large };
    sizes[id] = imageSize(file) || [4, 3];
    add({ id, kind: 'pic', name: p.name, sub: p.sub, t: p.t || Math.round(statOf(file).mtimeMs), big: Math.min(3, Math.max(0, Number(p.big) || 0)), pic: 1 });
    link(id, p.sub, 'a picture of it', 2);
    if (nodes.has(p.task)) link(id, p.task, 'this work made it', 3);
    for (const w of p.for || byId.get(p.task)?.wants || []) link(id, same.get(w), 'made for this idea', 2.6);
    for (const r of p.rules || []) link(id, r, 'this decision is about it', 2.4);
    return true;
  };
  let lastPic = 0;
  for (const p of N.pics || []) {
    if (!sure(p.sub)) { unplaced++; continue; }
    const task = p.task || /runs[\\/](\w{4})[\\/]/.exec(p.src || '')?.[1];
    if (picture({ ...p, task })) lastPic = Math.max(lastPic, nodes.get(String(p.id)).t);
  }
  const chosenFiles = new Set(Object.values(pictures).flatMap((p) => [p.small, p.large]));
  // A project can have thousands of task pictures. What was read from each is kept, so only new ones are opened.
  const last = readJson(at(alias, 'pictures-seen.json'), {}), seen = {};
  const look = (file) => {
    const st = statOf(file); if (!st) return null;
    let k = last[file];
    if (!k || k[0] !== st.mtimeMs || k[1] !== st.size) {
      const size = imageSize(file), worth = size && Math.min(...size) >= 200; // icons and crops say nothing
      k = [st.mtimeMs, st.size, size?.[0] || 0, size?.[1] || 0, worth ? pictureRef(alias, file) : null];
    }
    seen[file] = k;
    return { t: k[0], size: [k[2], k[3]], ref: k[4] };
  };
  const made = [], rest = [];
  for (const c of list) {
    if (c.status === 'failed') continue;
    let files = [];
    try { files = fs.readdirSync(evidenceDir(c.id)).filter((f) => IMAGE.test(f)); } catch { continue; }
    const shots = files.map((f) => ({ f, file: path.join(evidenceDir(c.id), f), id: `p:${c.id}:${f}`, c })).map((x) => ({ ...x, ...look(x.file) }))
      .filter((x) => x.ref && !chosenFiles.has(x.ref)).sort((a, b) => b.t - a.t || (a.f < b.f ? -1 : 1));
    let taken = 0;
    for (const x of shots) {
      if (taken >= 2 || !(x.t > lastPic)) break;
      const sub = was(x.id) || c.subs[0] || guess(c.title); if (!sub) { unplaced++; break; }
      made.push({ id: x.id, src: x.file, name: four(c.title), sub, task: c.id, t: Math.round(x.t) }); taken++;
    }
    rest.push(...shots);
  }
  made.sort((a, b) => b.t - a.t || (a.id < b.id ? -1 : 1)).slice(0, 40).forEach((p, i) => picture({ ...p, big: i < 3 ? 1 : 0 }));
  // Every other picture stays reachable from its area, without being drawn on the map.
  const more = [], byFile = new Map(rest.map((x) => [x.file, x]));
  for (const x of rest) {
    if (nodes.has(x.id)) continue;
    const twin = (from, to) => (from.test(x.file) ? byFile.get(x.file.replace(from, to)) : null);
    if (twin(/\.s(\.\w+)$/, '.l$1')) continue; // the small one of a pair is not a second picture
    const sub = was(x.id) || x.c.subs[0] || was(x.c.id) || autoSub(x.c.id) || guess(x.c.title); if (!sub) continue;
    pictures[x.id] = { small: twin(/\.l(\.\w+)$/, '.s$1')?.ref || x.ref, large: x.ref };
    sizes[x.id] = x.size;
    more.push({ id: x.id, kind: 'pic', name: four(x.c.title), sub, t: Math.round(x.t), pic: 1 });
  }
  for (const [a, b, why] of N.also || []) link(a, b, why, 2.9);

  // Keywords and plain sentences.
  for (const n of nodes.values()) {
    if (n.main || n.kind === 'piece') continue;
    const plain = N.keys?.[n.id]?.[1]; if (plain) n.plain = plain;
    n.key = keyOf(n.id) || (n.kind === 'pic' ? n.name : n.kind === 'said' ? four(n.words) : four(n.name));
    if (n.kind === 'said' && !n.words.toLowerCase().includes(n.key.toLowerCase())) n.key = four(n.words);
  }
  const heard = {};
  for (const [id, key] of [...Object.entries(N.keys || {}).filter(([k]) => k.startsWith('q:')).map(([k, v]) => [k.slice(2), v[0]]), ...Object.entries(N.heard || {})]) {
    const r = nodes.get(id);
    if (r?.said && key && r.words.toLowerCase().includes(String(key).toLowerCase())) heard[id] = key;
  }

  // Every word on the map is text from a project or its owner: it stays plain text, without keys, addresses or folders.
  for (const n of nodes.values()) for (const k of ['name', 'key', 'words', 'line', 'plain']) if (typeof n[k] === 'string') n[k] = scrub(n[k]);
  for (const n of nodes.values()) if (n.main) { n.pieces = n.pieces.map(scrub); n.rows = two(n.name); }
  for (const l of links.values()) l.why = scrub(l.why);
  for (const k of Object.keys(heard)) heard[k] = scrub(heard[k]);

  // A folder with nothing on it says nothing.
  if (!named) {
    const used = new Set([...nodes.values()].filter((n) => !n.main).map((n) => n.sub));
    if (used.size) for (const n of [...nodes.values()]) if (n.main && !used.has(n.id)) { nodes.delete(n.id); for (const [k, l] of links) if (l.a === n.id || l.b === n.id) links.delete(k); }
  }

  const all = [...nodes.values()];
  // ---------- areas ----------
  const mains = new Set(all.filter((n) => n.main).map((n) => n.id));
  const areaPics = more.filter((p) => mains.has(p.sub)).map((p) => ({ ...p, name: scrub(p.name) })).sort((a, b) => b.t - a.t || (a.id < b.id ? -1 : 1));
  const listedPics = new Set([...all, ...areaPics].map((n) => n.id));
  for (const id of Object.keys(pictures)) if (!listedPics.has(id)) delete pictures[id];
  const { areas, unknown } = areasOf({ nodes: all, more: areaPics, set: strict(at(alias, 'areas.json'), {}), needs: needsOwner(alias, list, same, now), clean: scrub });
  return {
    folders, seen,
    unnamed: {
      hasNames: !!statOf(at(alias, 'names.json')), items: unnamed,
      // The fixed list a name may choose from.
      subjects: subjects.map((s) => ({ id: s.id, name: scrub(s.name), ...(s.is ? { is: scrub(s.is) } : {}) })),
    },
    map: {
      name: scrub(N.name || project.tryLoad(alias)?.name || alias), now, left: scrub(N.left), looked: looked(alias),
      top: N.top || [], heard, nodes: all, links: [...links.values()], areas, areaPics,
      counts: { unplaced, undated: all.filter((n) => !n.main && n.kind !== 'piece' && !n.t).length, unknownAreas: unknown },
    },
    pictures, sizes, keep,
  };
}

// ---------- places ----------
// A kept place counts only while its thing is on the same subject, and only if this is still mostly the same map: a
// first names file changes every subject, and places made for the old ones would be nonsense. New subjects beside the
// old ones do not make it another map, however many there are.
function placeAll(map, sizes, stored) {
  const subjects = map.nodes.filter((n) => n.main).map((n) => n.id), had = new Set(Object.values(stored.subs || {}));
  const kept = [...had].filter((s) => subjects.includes(s)).length * 2 >= had.size ? stored : {};
  const subs = Object.fromEntries(map.nodes.map((n) => [n.id, n.sub]));
  for (const id of Object.keys(map.heard)) subs[`q:${id}`] = subs[id];
  const same = (places) => Object.fromEntries(Object.entries(places || {}).filter(([id]) => subs[id] !== undefined && subs[id] === kept.subs[id]));
  const full = placeFull(map, same(kept.full), sizes);
  const form = (f) => (kept[f] ? { at: same(kept[f].at), mats: Object.fromEntries(Object.entries(kept[f].mats).filter(([s]) => subs[s] !== undefined)) } : undefined);
  const plain = { ...map, nodes: map.nodes.filter((n) => n.kind !== 'piece') };
  const simple = placeSimple(plain, { wide: form('wide'), tall: form('tall') }, sizes);
  for (const n of map.nodes) if (full.weight[n.id] !== undefined) n.weight = full.weight[n.id];
  return {
    full: full.places,
    simple: { places: { pc: simple.places.wide, phone: simple.places.tall }, tier: simple.tier, weight: simple.weight },
    keep: { subs, full: full.places, wide: simple.places.wide, tall: simple.places.tall },
  };
}

// ---------- refresh and read ----------
function lock(alias) {
  const file = at(alias, 'refresh.lock');
  fs.mkdirSync(mapDir(alias), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); return () => { try { fs.rmSync(file, { force: true }); } catch { /* goes stale */ } }; } catch {
      if (busy(alias)) return null;
      try { fs.rmSync(file, { force: true }); } catch { return null; }
    }
  }
  return null;
}
function busy(alias) {
  const file = at(alias, 'refresh.lock'), st = statOf(file);
  if (!st) return false;
  let pid = 0; try { pid = Number(fs.readFileSync(file, 'utf8')); } catch { return false; }
  return Date.now() - st.mtimeMs < LOCK_MS && (!pid || alive(pid));
}

// The board is thousands of files, so it is read once for a whole refresh. What changes on it while one runs is not in
// this map or its fingerprint, so the next look sees it.
export function refreshMapNow(alias, opts) {
  return cards.hold(() => refreshOnce(alias, opts));
}
function refreshOnce(alias, { force = false, now = Date.now() } = {}) {
  if (AGENT) return false; // an agent's process has a read-only view
  if (!statOf(path.join(project.PROJECTS, checked(alias))) && !project.exists(alias)) return false;
  const release = lock(alias);
  if (!release) return false;
  const state = readJson(at(alias, 'state.json'), {});
  try {
    const ref = teamRef(alias), old = readJson(at(alias, 'map.json'), null);
    const print = fingerprint(alias, ref.sha, now);
    if (!force && old && state.fingerprint === print) {
      // Nothing to work out. But small copies may still be waiting their turn (due): then only they are made.
      if (state.due) writeJson(at(alias, 'state.json'), { ...state, due: makeSmall(alias, readJson(at(alias, 'copies-wanted.json'), []), readJson(at(alias, 'pictures.json'), {})) });
      return false;
    }
    const started = Date.now();
    const { map, pictures, sizes, folders, unnamed, keep, seen } = collect(alias, ref, now);
    if (keep) writeJson(at(alias, 'history.json'), keep);
    writeJson(at(alias, 'pictures-seen.json'), seen);
    const places = placeAll(map, sizes, strict(at(alias, 'places.json'), {}));
    places.keep.folders = folders;
    const content = {
      name: map.name, left: map.left, looked: map.looked, nodes: map.nodes, links: map.links, places: { pc: places.full, phone: places.full },
      simple: { places: places.simple.places, top: map.top, heard: map.heard, tier: places.simple.tier, weight: places.simple.weight }, counts: map.counts,
      areas: map.areas, areaPics: map.areaPics,
    };
    // The version is of what the page is told. A small copy made later changes no address, so it is not news; neither
    // is the order places happen to be listed in once they are kept ones.
    const v = sha(JSON.stringify([content, pictures], byName)), changed = old?.v !== v;
    const wanted = wantedSmall(alias, content, pictures, sizes);
    writeJson(at(alias, 'copies-wanted.json'), wanted);
    const due = makeSmall(alias, wanted, pictures);
    if (changed) {
      writeJson(at(alias, 'places.json'), places.keep);
      writeJson(at(alias, 'map.json'), { v, at: now, now, ...content });
    }
    writeJson(at(alias, 'unnamed.json'), unnamed);
    // Taken again: places.json now exists, and that is part of it.
    writeJson(at(alias, 'state.json'), { fingerprint: fingerprint(alias, ref.sha, now), at: now, ms: Date.now() - started, ...(due ? { due } : {}) });
    return changed;
  } catch (e) {
    const problem = e instanceof Plain ? e.message : 'The map couldn’t be brought up to date. Atelier will try again.';
    writeJson(at(alias, 'state.json'), { problem, detail: scrub(e.stack || e.message).slice(0, 2000), at: now });
    return false;
  } finally { release(); }
}

// Which pictures may need a small copy, the first to be made at the front: what an area shows first, then the rest of
// the map's pictures, then the older ones. A picture that already came with a small file of its own keeps it.
function wantedSmall(alias, content, pictures, sizes) {
  const order = new Set([
    ...content.areas.map((a) => a.current), ...content.areas.flatMap((a) => a.pics),
    ...content.nodes.map((n) => n.id), ...content.areaPics.map((p) => p.id),
  ]);
  return [...order].filter((id) => pictures[id] && pictures[id].small === pictures[id].large)
    .map((id) => ({ id, src: refFile(alias, pictures[id].large), wide: sizes[id]?.[0] }));
}
// Makes the next batch and stores where each picture's files are. True when more are left to make.
function makeSmall(alias, wanted, pictures) {
  let due = false;
  try {
    const made = smallCopies(mapDir(alias), wanted);
    for (const [id, file] of Object.entries(made.files)) if (pictures[id]) pictures[id].small = pictureRef(alias, file) || pictures[id].small;
    due = made.due;
  } catch { /* the full files are used, and the map still works */ }
  if (JSON.stringify(readJson(at(alias, 'pictures.json'), null)) !== JSON.stringify(pictures)) writeJson(at(alias, 'pictures.json'), pictures);
  return due;
}

export const localDay = (now) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export function markOpened(alias) {
  const file = at(alias, 'opened');
  if (AGENT || statOf(file)) return;
  try { fs.mkdirSync(mapDir(alias), { recursive: true }); fs.writeFileSync(file, ''); } catch { /* the next look writes it */ }
}

// Naming runs in its own process after a refresh, so no map waits for a model. This is only the cheap look at whether
// it is worth starting one; lib/project-map-names.mjs checks the rest. A trial or test dashboard (ATELIER_NO_TICK)
// never calls a real model.
const namers = new Map();
export const naming = (alias) => namers.get(alias) || Promise.resolve();
function startNaming(alias) {
  if (namers.has(alias) || (process.env.ATELIER_NO_TICK === '1' && !/\.mjs$/i.test(process.env.ATELIER_CLAUDE || ''))) return;
  const u = readJson(at(alias, 'unnamed.json'), {}), auto = autoOf(alias);
  const ids = new Set(u.subjects?.map((s) => s.id));
  if (!u.items?.some((i) => waiting(i, auto.things, ids)) || auto.day === localDay(Date.now())) return;
  if (!u.hasNames && !auto.drafted && !statOf(at(alias, 'opened'))) return;
  const done = new Promise((end) => {
    const child = spawn(process.execPath, [NAMER, '--name', alias], { windowsHide: true, stdio: 'ignore', timeout: CHILD_MS });
    child.on('error', end); child.on('close', end);
  }).finally(() => namers.delete(alias));
  namers.set(alias, done);
}

const running = new Map();
export function refreshMap(alias, { force = false } = {}) {
  checked(alias);
  if (AGENT) return Promise.resolve(false);
  if (running.has(alias)) return running.get(alias);
  const work = new Promise((done) => {
    let out = '';
    const child = spawn(process.execPath, [SELF, '--refresh', alias, ...(force ? ['--force'] : [])], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: CHILD_MS });
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => done(false));
    child.on('close', () => {
      // No answer at all: it was killed or couldn't start. Say so, or a first map would be "building" for ever.
      if (!/"changed"/.test(out)) try { fs.mkdirSync(mapDir(alias), { recursive: true }); writeJson(at(alias, 'state.json'), { problem: 'The map couldn’t be brought up to date. Atelier will try again.', at: Date.now() }); } catch { /* the next try says it */ }
      else try { startNaming(alias); } catch { /* the next refresh tries */ }
      done(/"changed":true/.test(out));
    });
  }).finally(() => running.delete(alias));
  running.set(alias, work);
  return work;
}

export function mapState(alias) {
  const state = readJson(at(alias, 'state.json'), {}), map = stored(alias);
  const working = running.has(alias) || busy(alias);
  return { building: !map && (working || !state.problem), ...(state.problem ? { problem: state.problem } : {}), v: map?.v ?? null, at: map?.at ?? null };
}

// A stored file (the map, or where its pictures are) is parsed again only when it has changed.
const cache = new Map();
function stored(alias, name = 'map.json') {
  const file = at(alias, name), st = statOf(file);
  if (!st) return null;
  const key = `${st.mtimeMs}:${st.size}`, had = cache.get(file);
  if (had?.key === key) return had.map;
  const map = readJson(file, null);
  if (map) cache.set(file, { key, map });
  return map;
}

export function readMap(alias, { v, picture } = {}) {
  // Only the dashboard signs picture addresses, so this call is the owner looking at the map.
  if (picture) markOpened(alias);
  const map = stored(alias), { building, problem } = mapState(alias);
  // A signed address runs out, so a new one is a change the page has to hear of; so is a problem.
  const first = picture && (map?.nodes.find((n) => n.kind === 'pic') || map?.areaPics?.[0]);
  const version = [map?.v ?? '0', problem || first ? sha([problem || '', first ? picture(first.id, 'small') : '']) : ''].filter(Boolean).join('-');
  if (v !== undefined && v !== null && String(v) === version) return { v: version, same: true };
  if (!map) {
    const none = () => ({ at: {}, mats: {} });
    return { v: version, at: null, now: Date.now(), building, ...(problem ? { problem } : {}), name: alias, left: '', looked: 0, nodes: [], links: [], areas: [], areaPics: [], places: { pc: {}, phone: {} }, simple: { places: { pc: none(), phone: none() }, top: [], heard: {}, tier: {}, weight: {} }, counts: { unplaced: 0, undated: 0, unknownAreas: 0 } };
  }
  const signed = (list) => (picture ? list.map((n) => (n.kind === 'pic' ? { ...n, small: picture(n.id, 'small'), large: picture(n.id, 'large') } : n)) : list);
  // A map stored before areas existed has none until its next refresh.
  return { areas: [], ...map, v: version, building: false, ...(problem ? { problem } : {}), nodes: signed(map.nodes), areaPics: signed(map.areaPics || []) };
}

// The child that refreshMap starts.
if (process.argv[1] && path.resolve(process.argv[1]) === SELF && process.argv[2] === '--refresh') {
  const changed = refreshMapNow(process.argv[3], { force: process.argv.includes('--force') });
  process.stdout.write(JSON.stringify({ changed }) + '\n');
}
