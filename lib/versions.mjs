// The fingerprints of what the owner reads, apart from the actions that act on them (audit 2026-12-20, finding 9).
// They used to live in owner.mjs, so anything that only wanted to read an item's version (the Inbox, Tuesday's
// read-only connector) had to load the module that merges gates and approves plans. This module must never import
// owner.mjs, dashboard.mjs or runner.mjs, directly or through another module (test/versions.test.mjs checks).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as project from './project.mjs';
import * as decisions from './decisions.mjs';
import * as cards from './card.mjs';
import { agentRunFolder, readJson } from './home.mjs';

// ---------- files the owner looks at ----------
// Attached files go by size and modified time, not by name alone: a picture swapped under the same name is another
// picture. Not a hash of the bytes: the queue is rebuilt often and recordings are large (R-4).
export const stampOf = file => { try { const st = fs.statSync(file); return `${st.size}-${Math.round(st.mtimeMs)}`; } catch { return 'gone'; } };
const stamped = (dir, files) => files.map(f => [f, stampOf(path.join(dir, f))]);

// The proof an outcome waiting on the owner's judgement shows: the newest task citing it that has any, the first
// plain paragraph of its notes and the pictures, recordings and clips the Inbox draws. One choice of files, so
// what is fingerprinted is what is drawn. tasks: the project's task records, when the caller has them.
export function proofShown(alias, id, tasks = project.tasks(alias).map(c => c.meta)) {
  const citing = tasks.filter(t => decisions.criteriaIds(t.criteria).includes(id))
    .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  for (const t of citing) {
    const dir = path.join(agentRunFolder(t.id), 'evidence');
    if (!fs.existsSync(dir)) continue;
    const names = fs.readdirSync(dir).filter(f => !fs.statSync(path.join(dir, f)).isDirectory());
    const notes = names.includes('EVIDENCE.md') ? fs.readFileSync(path.join(dir, 'EVIDENCE.md'), 'utf8') : '';
    const files = names.filter(f => f !== 'EVIDENCE.md');
    if (!files.length && !notes) continue;
    const shown = [...files.filter(f => /\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(f)).slice(0, 4), ...files.filter(f => /\.(wav|mp3|ogg|flac|m4a)$/i.test(f)).slice(0, 3)];
    return { task: t.id, taskTitle: t.title, notes: notes.replace(/^#.*\n+/, '').split(/\n\s*\n/)[0].slice(0, 600), files: shown.map(name => ({ name, stamp: stampOf(path.join(dir, name)) })) };
  }
  return null;
}

// What a plan's item shows that the card itself doesn't hold: the project's default budget when the card names
// none, and the words of the outcomes it cites.
function planShown(meta) {
  const p = meta.project && project.tryLoad(meta.project);
  if (!p) return [];
  let criteria = [];
  try { criteria = decisions.loadCriteria(meta.project).criteria; } catch { /* none to show */ }
  return [Number(meta.budget) ? '' : project.dials(p).budget.task, decisions.criteriaIds(meta.criteria).map(id => criteria.find(c => c.id === id)?.statement || '')];
}

// Today's limit as the "budget is used up" item offers to raise it.
export const budgetRaise = day => String(Math.ceil(day * 1.5));

// ---------- what the owner saw ----------
// Every Inbox item carries a `version`: a short fingerprint of the fields the owner reads (audit 2026-12-20,
// finding 5). The dashboard sends it back with the decision; the server rebuilds it from the files as they are
// now and refuses a mismatch. Before this a gate merged whatever its branch tip was at click time, and an
// approved ask ran whatever command was stored then, so either could change between looking and tapping.
// Pure functions of the source records: the reads worker (queue) and the server (action) must agree exactly.
export const hashOf = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

// A decision that no longer matches what was on screen. gone: nothing waits there any more (decided elsewhere,
// withdrawn). The dashboard answers 409 with the code, and the Inbox shows the item as it is now.
export class Changed extends Error {
  constructor(gone) {
    super(gone ? 'Already decided, or changed since you opened it. Nothing was done.' : 'This changed since you opened it. Here’s the new version. Nothing was done.');
    this.status = 409;
    this.code = gone ? 'gone' : 'changed';
  }
}

export const versions = {
  // The command an approved ask runs, word for word, where and how.
  run: run => run ? hashOf('run', run.command, run.cwd || '', run.shell || '') : '',
  // Charter text as the owner reads it: no comments, one kind of line ending.
  charter: text => hashOf('charter', String(text || '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim()),
  // A gate: the branch tip commit it would merge, or (nothing to merge) the request itself and, for documents already
  // on the main branch, a fingerprint of the files shown (lib/inbox.mjs docPrint).
  gate: (g, sha, docs) => sha || hashOf('gate', g?.summary || '', g?.at || '', g?.status || '', ...(docs ? [docs] : [])),
  // proof: proofShown() of an outcome waiting on the owner's judgement, which is drawn with its proof.
  criterion: (c, proof) => hashOf('criterion', c.id, c.statement || '', c.serves || '', c.status || '',
    ...(proof ? [[proof.task, proof.taskTitle, proof.notes, proof.files.map(f => [f.name, f.stamp])]] : [])),
  criteria: list => hashOf('criteria', list.map(c => versions.criterion(c))),
  finding: f => hashOf('finding', f.id, f.headline || '', f.claim || '', f.impact || '', f.expected || '', f.observed || '', f.evidence || '', f.severity || '', ...(f.reversibility ? [f.reversibility] : [])),
  screen: r => hashOf('screen', r.id, r.why || '', r.minutes || 0, r.task || ''),
  notice: n => hashOf('notice', n.id, n.app || '', n.title || '', n.count || 1, !!n.closed),
  plan: (meta, body) => hashOf('plan', meta.id, meta.title || '', meta.role || '', meta.criteria || '', String(meta.iterations ?? ''), String(meta.budget ?? ''), body || '', ...planShown(meta)),
  question: q => hashOf('question', q.title || '', q.body || ''),
  // to: the value an Inbox item offers to change it to. Settings draws only the current value.
  dial: (name, current, to) => hashOf('dial', name, String(current ?? ''), ...(to === undefined ? [] : [String(to)])),
  // `finish` is only on rounds stored before rounds lost their dates (R-31). It stays in the hash so a page already
  // open on such a waiting round can still approve it; newer rounds hash it as empty.
  round: r => hashOf('round', r.n, r.goal || '', r.status || '', (r.items || []).map(i => [i.id, i.text]), r.finish || '', r.cost ?? '', r.why || '', r.research || ''),
  line: (it, alias) => hashOf('line', it.id, it.text || '', it.status || '', it.how || '', it.files?.length ? stamped(path.join(project.PROJECTS, alias, 'checklist', it.id), it.files) : [], it.links || [], it.readyAt || ''),
  since: (what, at) => hashOf(what, at || ''),
  // Hidden tests to store: the folder, every file by its hash, and the command that runs them.
  holdout: r => hashOf('holdout', r.from || '', r.command || '', (r.files || []).map(f => [f.name, f.sha])),
  reopen: (phase, r) => hashOf('reopen', phase, r?.why || '', r?.at || ''),
  runChange: c => hashOf('run-change', c.id, c.what, c.from, c.to, c.by || '', ...(c.role ? [c.role] : [])),
  // A lead's item: everything shown, the command by its hash, the thread so a new reply counts as a change, and
  // the plans it carries (approving it approves them) as they read now.
  ask: (a, alias) => hashOf('ask', a.id, a.kind, a.title || '', a.todo || '', a.body || '', a.options || [], a.recommend || '', a.files?.length ? stamped(path.join(project.PROJECTS, alias, 'asks', a.id), a.files) : [], a.captions || {},
    a.links || [], versions.run(a.run), (a.thread || []).map(t => [t.from, t.at, t.text || '']), !!a.reply,
    (a.plans || []).map(id => { try { const c = cards.load(id); return versions.plan(c.meta, c.body) + c.meta.status; } catch { return `${id}:gone`; } })),
};

// ---------- picture notes, as they read now ----------
// Reading only: adding, sending back and closing are in picture-notes.mjs, which loads owner.mjs, and the Inbox must
// not. A note's version is not worked out here: picture-notes.mjs stamps it on the note at every change.
export const notesStore = alias => path.join(project.PROJECTS, alias, 'picture-notes.json');
export const notesPictures = alias => path.join(project.PROJECTS, alias, 'picture-notes');

// A file that is there but can't be read must not look like an empty one: the next save would drop every note.
export function loadNotes(alias) {
  let text;
  try { text = fs.readFileSync(notesStore(alias), 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { next: 1, notes: [] };
    throw new Error('Atelier couldn’t read the picture notes just now, so nothing was changed. Try again.');
  }
  let s = null;
  try { s = JSON.parse(text); } catch { /* said below */ }
  if (!s || !Array.isArray(s.notes) || !Number.isInteger(s.next)) throw new Error(`The picture notes file isn’t valid, so nothing was changed. Restore ${notesStore(alias)}, then try again.`);
  return s;
}

// The subject's name as the map has it, or '' for a note on a task's picture that is under no subject. Read from the
// stored map itself: lib/project-map.mjs reads the Inbox, so the Inbox can't go through it.
export function areaName(alias, id) {
  if (!id) return '';
  return readJson(path.join(project.PROJECTS, alias, 'map', 'map.json'), null)?.nodes?.find(n => n.id === id)?.name || id;
}

// The full path of one of a note's own pictures, or null. which: 'before' | 'after' | 'closeUp'. The name's shape is
// checked, so an edited store can't point a picture address anywhere else.
export function noteFileOf(alias, n, which) {
  const name = which === 'closeUp' ? `${n.id}-spot.png` : ['before', 'after'].includes(which) ? n[which] : '';
  if (typeof name !== 'string' || !/^N-\d+-(before|spot|after-\d+)\.(png|jpg|gif|webp)$/.test(name)) return null;
  const file = path.join(notesPictures(alias), name);
  return fs.existsSync(file) ? file : null;
}

// ---------- hidden tests, as they read now ----------
// Reading only: storing or declining them is the owner's action, in owner.mjs.
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };

// The files under a folder, relative and sorted, with their hashes: what the owner approves.
export function holdoutFiles(dir) {
  const out = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) out.push({ name: path.relative(dir, f).replace(/\\/g, '/'), sha: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16) }); } };
  walk(dir);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function checkHoldoutSource(alias, fromDir, command) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('say how the tests run: --command "<cmd; tests appear under .atelier-holdout/>"');
  project.load(alias);
  const src = path.resolve(String(fromDir || ''));
  const store = path.resolve(decisions.holdoutDir(alias));
  let st;
  try { st = fs.lstatSync(src); } catch { throw new Error(`${src} doesn't exist. Point at the folder that holds the tests.`); }
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${src} isn't a plain folder. Point at the folder that holds the tests.`);
  if (inside(src, store) || inside(store, src)) throw new Error('the tests must come from a folder outside Atelier’s holdout store');
  const files = holdoutFiles(src);
  if (!files.length) throw new Error(`${src} holds no files, so there are no tests to store`);
  return { src, store, files };
}

// The request as it reads now: null if there is none, or its source can no longer be read.
export function holdoutNow(alias) {
  const r = project.tryLoad(alias)?.holdoutRequest;
  if (!r) return null;
  try { const { files } = checkHoldoutSource(alias, r.from, r.command); return { ...r, files, version: versions.holdout({ from: r.from, command: r.command, files }) }; } catch { return null; }
}
