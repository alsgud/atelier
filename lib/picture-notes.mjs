// Notes on a spot of a picture (round 9, C-66; atelier/briefs/r9-areas-notes.md, piece 2): the owner marks a spot,
// writes what should change, the lead hears it, sends back the changed picture, and only the owner closes it.
//
// Why it exists: the owner could look at a picture but had to describe in words which corner of which screen they
// meant. A note keeps the spot, the words and its own copy of the picture as it was when marked, so later cleaning of
// run folders can't break it.
//
// The store is projects/<alias>/picture-notes.json ({ next, notes }), its pictures in projects/<alias>/picture-notes/.
// Who may do what:
//   - add, again and close are the owner's (owner.assertOwner): no agent's shell can write, reopen or close a note;
//   - working and changed are the lead's. Like chat.say, their callers check that it is this project's lead: the CLI
//     by its shell, lib/ingest.mjs by the drop folder. Neither can close a note or speak as the owner;
//   - changed takes a file only from this project's own places, and keeps its bytes, never the path.
//
// The picture marked is one the map lists for an area, or one in the proof of one of this project's own tasks (C-71:
// the owner looks at those on the task's page). Reading the notes without acting on them is in versions.mjs.
//
// A new note and an "again" are logged as `owner-note`, the type the lead's watch already prints as the owner's and
// the scheduler already wakes an idle lead for. The words are in the event, so every agent that reads the log sees
// them, as with the other notes to a lead (lib/asks.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { paths, readJson, writeJson, renameRetry, agentRunFolder } from './home.mjs';
import * as project from './project.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as owner from './owner.mjs';
import { mapDir, readMap, pictureFile } from './project-map.mjs';
import { notesStore, notesPictures, loadNotes, areaName, noteFileOf } from './versions.mjs';
import { takeLock, dropLock } from './runner.mjs';

export const MAX_TEXT = 4000;
export const MAX_PICTURE = 40 * 1024 * 1024;
const SAID = 600; // how much of the words an event carries

const dirOf = alias => path.join(project.PROJECTS, alias);
export const picturesDir = notesPictures;

// By name from the list, so a name with a path in it never reaches the file system.
function known(alias) {
  if (!project.list().includes(alias)) throw new Error(`“${String(alias).slice(0, 40)}” isn’t a project, so nothing was done.`);
  return alias;
}

// ---------- the store ----------
// The dashboard and the lead's command are different processes, so reading and saving is one locked step.
function locked(alias, fn) {
  fs.mkdirSync(dirOf(alias), { recursive: true });
  const lock = path.join(dirOf(alias), 'picture-notes.lock');
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const until = Date.now() + 5000; !takeLock(lock, 30_000); Atomics.wait(pause, 0, 0, 20)) {
    if (Date.now() > until) throw new Error('The picture notes are busy, so nothing was changed. Try again.');
  }
  try {
    const store = loadNotes(alias);
    const out = fn(store);
    writeJson(notesStore(alias), store);
    return out;
  } finally { dropLock(lock); }
}

// What the owner reads of a note. A decision names the version it was made on, so it can't land on a newer one.
const stamp = n => owner.hashOf('picture-note', n.id, n.state, n.text, n.after || '', n.thread);

function find(store, id) {
  const n = store.notes.find(x => x.id === id);
  if (!n) throw new Error(`There is no note ${String(id).slice(0, 20)} in this project, so nothing was done.`);
  return n;
}

export function list(alias) { return loadNotes(known(alias)).notes; }
export function get(alias, id) { return find(loadNotes(known(alias)), id); }

// ---------- checking what comes in ----------
function words(text, what = 'Write what should change.') {
  if (typeof text !== 'string') throw new Error('The note must be text, so nothing was sent.');
  const t = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  if (!t) throw new Error(what);
  if (t.length > MAX_TEXT) throw new Error(`That is over ${MAX_TEXT} characters, so nothing was sent. Say it shorter, or send it in the conversation.`);
  return t;
}

// Fractions of the picture, as drawn (a phone's photo already turned the right way).
function spotOf(spot) {
  const { x, y, w, h } = spot && typeof spot === 'object' ? spot : {};
  const EDGE = 1.001; // a drag to the very edge can add up to a hair over 1
  if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w < 0.001 || h < 0.001 || x + w > EDGE || y + h > EDGE) {
    throw new Error('The marked spot isn’t inside the picture, so nothing was sent. Mark it again.');
  }
  const r = v => Math.round(v * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(Math.min(w, 1 - x)), h: r(Math.min(h, 1 - y)) };
}

// By what the file starts with, not its name. No SVG: it can carry scripts.
function typeOf(b) {
  const at = (i, s) => b.subarray(i, i + s.length).toString('latin1') === s;
  if (at(0, '\x89PNG')) return 'png';
  if (at(0, '\xff\xd8\xff')) return 'jpg';
  if (at(0, 'GIF8')) return 'gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  return null;
}

// Read once, so what was checked is what is kept, even if the file changes meanwhile. again: looks up once more
// which file is allowed. A folder swapped for a junction between the check and the open would otherwise hand over a
// file from anywhere, so what was opened must be that very file.
function bytesOf(file, again) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { throw new Error('That picture isn’t there any more, so nothing was done.'); }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error('That isn’t a picture file, so nothing was done.');
    if (again) {
      const opened = fs.fstatSync(fd, { bigint: true }), there = fs.statSync(again(), { bigint: true });
      if (opened.ino !== there.ino || opened.dev !== there.dev) throw new Error('That picture was moved while it was being read, so nothing was done.');
    }
    // A second name for a file can sit in an allowed folder while the file itself belongs somewhere else.
    if (st.nlink > 1) throw new Error('That picture is a link to a file kept elsewhere, so nothing was done. Make a real copy of it.');
    if (st.size > MAX_PICTURE) throw new Error('That picture is over 40 MB, so nothing was done. Use a smaller one.');
    const bytes = fs.readFileSync(fd);
    const type = typeOf(bytes);
    if (!type) throw new Error('Only PNG, JPEG, WebP and GIF pictures can be used, so nothing was done.');
    return { bytes, type, seen: seenOf(st) };
  } finally { fs.closeSync(fd); }
}

// The lead's new picture: from this project's repository, its map folder, or the run folder or worktree of one of its
// own tasks (or its lead's or auditor's). Judged on where the file really is, so no link or junction leads out.
function ownPicture(alias, file) {
  const no = () => new Error('That file isn’t one of this project’s own pictures, so nothing was done. Use one from its repository or from the proof of one of its tasks.');
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file)) throw no();
  const real = f => { try { return fs.realpathSync.native(f); } catch { return null; } };
  const at = real(file);
  if (!at) throw new Error('That picture isn’t there, so nothing was done.');
  const under = root => {
    const r = root && real(root);
    const rel = r ? path.relative(r, at) : '';
    return rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel) ? rel : null;
  };
  const mine = id => {
    if (id === `lead-${alias}` || id === `audit-${alias}`) return true;
    try { return /^\w+$/.test(id) && cards.load(id).meta.project === alias; } catch { return false; }
  };
  // Atelier's own folders first: in them only the task's name says whose a file is.
  for (const root of [paths.runs, path.dirname(agentRunFolder('x')), paths.worktrees]) {
    const rel = under(root);
    if (rel) { if (mine(rel.split(path.sep)[0])) return at; throw no(); }
  }
  if (under(mapDir(alias)) || under(readJson(paths.repos, {})[alias])) return at;
  throw no();
}

// ---------- the pictures that can be marked ----------
// A picture in the proof of one of this project's own tasks, by its map id p:<task>:<file>: { task, file }, or null.
// A name, never a path: the file must be listed under that name in that task's own proof folder, and really be there,
// so no junction or second name leads anywhere else.
function taskPicture(alias, picture) {
  const [, task, name] = /^p:(\w+):([^\\/:]+)$/.exec(typeof picture === 'string' ? picture : '') || [];
  if (!task || !/\.(png|jpe?g|webp|gif)$/i.test(name)) return null;
  try {
    const m = cards.load(task).meta;
    if (m.id !== task || m.project !== alias) return null;
    const runs = path.dirname(agentRunFolder('x')), dir = path.join(agentRunFolder(task), 'evidence');
    if (!fs.readdirSync(dir).includes(name)) return null;
    const file = fs.realpathSync.native(path.join(dir, name));
    if (path.relative(fs.realpathSync.native(runs), file) !== path.join(task, 'evidence', name)) return null;
    const st = fs.statSync(file);
    return st.isFile() && st.nlink === 1 ? { task, file } : null;
  } catch { return null; }
}

// The subject a task is under on the map (or the one its other pictures are under), '' when it has none.
function taskArea(map, task) {
  const subjects = new Set(map.areas.map(a => a.id));
  const about = [...map.nodes.filter(n => n.id === task), ...map.nodes, ...map.areaPics].filter(n => n.id === task || n.id.startsWith(`p:${task}:`));
  return about.find(n => subjects.has(n.sub))?.sub || '';
}

const listedIn = (a, picture) => [a.current, ...a.pics, ...a.older].includes(picture);

// What a picture on screen may be marked as: { area, task? }, or null. An area the map lists it under comes first;
// else it is a task's own proof, under the task's subject.
export function markable(alias, picture) {
  const map = readMap(known(alias));
  const a = map.areas.find(x => listedIn(x, picture));
  if (a) return { area: a.id };
  const t = taskPicture(alias, picture);
  return t && { area: taskArea(map, t.task), task: t.task };
}

// The file behind a picture that can be marked: the map's own, else the task's.
export function markableFile(alias, picture, size = 'large') {
  return pictureFile(known(alias), picture, size) || taskPicture(alias, picture)?.file || null;
}

// ---------- what the owner was looking at ----------
// A retake under the same name would put the owner's spot and words on a picture they never saw. So whoever shows a
// picture to be marked takes this with it, and add refuses when the file is no longer that one.
const seenOf = st => owner.hashOf('picture-seen', st.size, st.mtimeMs);
export function pictureSeen(alias, picture) {
  const file = markableFile(alias, picture);
  try { return file ? seenOf(fs.statSync(file)) : null; } catch { return null; }
}

// ---------- the owner's actions ----------
function keep(alias, name, bytes) {
  fs.mkdirSync(picturesDir(alias), { recursive: true });
  const to = path.join(picturesDir(alias), name), tmp = `${to}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, bytes);
  renameRetry(tmp, to);
  return name;
}

const flat = s => String(s).replace(/\s+/g, ' ').trim();

// “Getting it there”, or what to call the place of a task's picture that is under no subject.
const where = (alias, n) => { const name = areaName(alias, n.area); return name ? `“${flat(name)}”` : 'a task’s picture'; };

// Where the owner pointed, in words: it reaches the lead even when no close-up can be drawn.
const pct = v => `${Math.round(v * 100)}%`;
const spotWords = s => `${pct(s.x)} from the left, ${pct(s.y)} from the top, ${pct(s.w)} wide, ${pct(s.h)} high`;
// Windows' own drawing can't open WebP, so no close-up is promised or tried for one.
const canCrop = file => process.platform === 'win32' && !file.endsWith('.webp');

// Tell the lead, in the owner's name. Only ever called after assertOwner, and before the note is saved: if the log
// can't be written, nothing is saved and the owner is told, rather than a note nobody hears of.
// What only the lead needs sits in one "(details: …)" tail: the dashboard cuts it from the owner's Activity line.
function tell(alias, n, said, again) {
  const t = flat(said);
  const cut = t.length > SAID ? `${t.slice(0, SAID)}… (the rest is in the note)` : t;
  const picture = path.join(picturesDir(alias), n.before);
  const details = [n.area ? `area ${n.area}` : `task ${n.picture.split(':')[1]}`, `spot ${spotWords(n.spot)}`, `picture: ${picture}`, canCrop(picture) && `close-up: ${closeUpPath(alias, n.id)}`].filter(Boolean).join('; ');
  const msg = `Picture note ${n.id}${again ? ', not right yet,' : ''} on ${where(alias, n)}: “${cut}” (details: ${details})`;
  events.emit(alias, 'owner-note', msg, { actor: 'owner' });
}
// After the save. The lead has the picture and the spot without it, so a failure here is nobody's problem.
const startCloseUp = (alias, id) => { closeUp(alias, id).catch(() => {}); };

// picture: the id of a picture of that area, as the map lists it. Never a path. seen: pictureSeen() of it, taken
// when it was put on screen.
export function add(alias, { area, picture, spot, text, seen } = {}) {
  owner.assertOwner('mark a spot on a picture');
  known(alias);
  const said = words(text), marked = spotOf(spot);
  const gone = () => new Error('That picture isn’t one of this area’s any more, so nothing was sent. Reload the page and mark it again.');
  // The area must be the one the page was told; '' is a task's picture under no subject.
  const map = readMap(alias), a = map.areas.find(x => x.id === area);
  let file = null, again;
  if (a && listedIn(a, picture)) file = pictureFile(alias, picture, 'large');
  else {
    const as = markable(alias, picture);
    if (as?.task && as.area === (area ?? '')) {
      again = () => { const t = taskPicture(alias, picture); if (!t) throw gone(); return t.file; };
      file = again();
    }
  }
  if (!file) throw gone();
  const got = bytesOf(file, again);
  if (seen !== got.seen) throw new owner.Changed(false);
  const { bytes, type } = got;
  const note = locked(alias, store => {
    const id = `N-${store.next++}`;
    const n = { id, area: area ?? '', picture, spot: marked, text: said, state: 'sent', at: new Date().toISOString(), before: keep(alias, `${id}-before.${type}`, bytes), thread: [] };
    n.version = stamp(n);
    store.notes.push(n);
    tell(alias, n, said, false);
    return n;
  });
  startCloseUp(alias, note.id);
  return note;
}

// A decision on what is on screen: version is the note's as the owner saw it.
function decide(alias, id, version, change) {
  return locked(known(alias), store => {
    const n = store.notes.find(x => x.id === id);
    if (!n || n.state === 'closed') throw new owner.Changed(true);
    if (version !== n.version) throw new owner.Changed(false);
    change(n);
    n.version = stamp(n);
    return n;
  });
}

// "Not yet": the changed picture isn't right, and these words say why.
export function again(alias, id, text, { version } = {}) {
  owner.assertOwner('send a picture note back');
  const said = words(text, 'Write what is still wrong.');
  const note = decide(alias, id, version, n => {
    if (n.state !== 'changed') throw new owner.Changed(false);
    n.state = 'sent';
    delete n.task;
    n.thread.push({ from: 'owner', at: new Date().toISOString(), text: said });
    tell(alias, n, said, true);
  });
  startCloseUp(alias, note.id);
  return note;
}

// From any state: the owner may also take back a note nobody has acted on.
export function close(alias, id, { version } = {}) {
  owner.assertOwner('close a picture note');
  return decide(alias, id, version, n => {
    n.state = 'closed';
    events.emit(alias, 'picture-note-closed', `Picture note ${n.id} closed by the owner`, { actor: 'owner' });
  });
}

// ---------- the lead's actions ----------
function move(alias, id, fn) {
  return locked(known(alias), store => {
    const n = find(store, id);
    if (n.state === 'closed') throw new Error(`The owner has closed ${n.id}, so nothing was changed.`);
    fn(n);
    n.version = stamp(n);
    return n;
  });
}

export function working(alias, id, task) {
  return move(alias, id, n => {
    if (n.state === 'changed') throw new Error(`${n.id} is waiting for the owner to look at the change, so nothing was changed. If there is a better picture, send it back instead.`);
    let m = null;
    try { m = /^\w+$/.test(task) ? cards.load(task).meta : null; } catch { /* said below */ }
    if (m?.project !== alias) throw new Error(`There is no task ${String(task).slice(0, 20)} in this project, so nothing was changed.`);
    n.state = 'working';
    n.task = String(task);
  });
}

// file: the new picture, a full path. text: what was changed, if there is something to say. Sending again while the
// owner hasn't answered replaces the picture, and their answer to the old one is then refused.
export function changed(alias, id, { file, text } = {}) {
  const said = text === undefined || text === '' ? '' : words(text);
  const allowed = () => ownPicture(known(alias), file);
  const { bytes, type } = bytesOf(allowed(), allowed);
  return move(alias, id, n => {
    const round = (Number(/-after-(\d+)\./.exec(n.after || '')?.[1]) || 0) + 1;
    n.after = keep(alias, `${n.id}-after-${round}.${type}`, bytes);
    n.state = 'changed';
    n.changedAt = new Date().toISOString();
    if (said) n.thread.push({ from: 'lead', at: new Date().toISOString(), text: said });
  });
}

// ---------- reading a note's pictures ----------
const closeUpPath = (alias, id) => path.join(picturesDir(alias), `${id}-spot.png`);

// The full path of a note's own picture, or null: the only files a signed address may serve.
// which: 'before' | 'after' | 'closeUp'.
export function noteFile(alias, id, which) {
  const n = list(alias).find(x => x.id === id);
  return n ? noteFileOf(alias, n, which) : null;
}

// The spot with some of what is around it, the spot itself outlined. Windows' own drawing, so nothing to install.
// No double quotes in here: it is one argument.
const CROP = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$j = [Console]::In.ReadToEnd() | ConvertFrom-Json
$img = [Drawing.Image]::FromStream((New-Object IO.MemoryStream(,[IO.File]::ReadAllBytes($j.src))))
if ($img.PropertyIdList -contains 274) {
  $turn = @{ 3 = 'Rotate180FlipNone'; 6 = 'Rotate90FlipNone'; 8 = 'Rotate270FlipNone' }[[int]$img.GetPropertyItem(274).Value[0]]
  if ($turn) { $img.RotateFlip($turn) }
}
$x = $j.x * $img.Width; $y = $j.y * $img.Height; $w = $j.w * $img.Width; $h = $j.h * $img.Height
$cw = [Math]::Min($img.Width, [Math]::Max($w * 2, 320)); $ch = [Math]::Min($img.Height, [Math]::Max($h * 2, 240))
$cx = [Math]::Max(0, [Math]::Min($img.Width - $cw, $x + $w / 2 - $cw / 2))
$cy = [Math]::Max(0, [Math]::Min($img.Height - $ch, $y + $h / 2 - $ch / 2))
$scale = [Math]::Max(1, [Math]::Min(3, 640 / $cw))
if ($cw * $scale -gt 1600) { $scale = 1600 / $cw }
if ($ch * $scale -gt 1600) { $scale = 1600 / $ch }
$bmp = New-Object Drawing.Bitmap([int][Math]::Max(1, $cw * $scale), [int][Math]::Max(1, $ch * $scale))
$g = [Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = 'HighQualityBicubic'
$to = New-Object Drawing.Rectangle(0, 0, $bmp.Width, $bmp.Height)
$g.DrawImage($img, $to, [single]$cx, [single]$cy, [single]$cw, [single]$ch, [Drawing.GraphicsUnit]::Pixel)
$pen = New-Object Drawing.Pen([Drawing.Color]::FromArgb(255, 230, 40, 40), 3)
$g.DrawRectangle($pen, [single](($x - $cx) * $scale), [single](($y - $cy) * $scale), [single]($w * $scale), [single]($h * $scale))
$bmp.Save($j.dst, [Drawing.Imaging.ImageFormat]::Png)
`;

// The close-up's path, made if it isn't there yet. Never inside a request the owner waits for: it runs on its own.
// null when it can't be made (not Windows, or WebP): the picture and the spot's numbers still say where.
const making = new Map();
export async function closeUp(alias, id) {
  const n = get(alias, id);
  const to = closeUpPath(alias, n.id);
  if (fs.existsSync(to)) return to;
  const src = noteFile(alias, n.id, 'before');
  if (!src || !canCrop(src)) return null;
  if (making.has(to)) return making.get(to);
  const part = `${to}.${process.pid}.part`;
  const done = new Promise(resolve => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CROP], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], timeout: 60_000 });
    child.on('error', () => resolve(null));
    child.on('close', code => {
      try {
        if (code === 0) { renameRetry(part, to); resolve(to); return; }
        fs.rmSync(part, { force: true });
      } catch { /* none this time: asked for again, it is made again */ }
      resolve(null);
    });
    child.stdin.on('error', () => { /* it ended first: close says so */ });
    // Letters outside plain ASCII go as \uXXXX, so no console's code page can bend a folder's name.
    child.stdin.end(JSON.stringify({ src, dst: part, ...n.spot }).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
  }).finally(() => making.delete(to));
  making.set(to, done);
  return done;
}

// A note as its lead reads it: the words, then the files to open.
export async function forLead(alias, id) {
  const n = get(alias, id);
  const close = await closeUp(alias, n.id);
  return [
    `PICTURE NOTE ${n.id} (${n.state}) on ${where(alias, n)} (${n.area ? `area ${n.area}` : 'under no area'}), written ${n.at}${n.task ? `, task ${n.task}` : ''}`,
    `The owner: ${n.text}`,
    ...n.thread.map(t => `${t.from === 'owner' ? 'The owner' : 'You'}, ${t.at}: ${t.text}`),
    `Spot: ${spotWords(n.spot)}`,
    `Picture as marked: ${noteFile(alias, n.id, 'before') || 'missing'}`,
    close && `Close-up of the spot: ${close}`,
    noteFile(alias, n.id, 'after') && `Last changed picture sent: ${noteFile(alias, n.id, 'after')}`,
  ].filter(Boolean).join('\n');
}
