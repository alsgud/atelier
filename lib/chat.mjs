// The owner's conversation with a project's lead (C-49, atelier/briefs/r8-talk.md): one per project, kept whole.
//
// Why it exists: the owner had to leave Atelier for the Claude app to talk with a lead. Notes (lib/asks.mjs) were
// separate threads, reached the lead cut to 300 characters, and every reply had to be cleared from the Inbox.
//
// The store is projects/<alias>/chat.jsonl, only ever appended to. A line is a message, or a mark saying up to where
// the owner has read ({ seen: 't9', at }). Attachments sit beside it in projects/<alias>/chat/, under names used once.
// Who may do what:
//   - only the owner's own context writes from: 'owner' or marks anything seen (owner.assertOwner);
//   - say() always writes from: 'lead'. Its callers check that it is this project's lead: the CLI by its shell, and
//     lib/ingest.mjs by the drop folder;
//   - mayRead() keeps the words from other projects' agents and from task agents in every command that prints them.
//     So no event carries the text either: every project's agents can read the event log.
//
// "Answered" is not "a lead message came after it": an answer already being written when a second message lands would
// have hidden that one for good. So a lead's message records the newest owner message it had been handed (upto), and
// what a lead has been handed is kept in its own folder (chat-handed.json), by whichever hook or watch showed it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AGENT, writeJson, agentRunFolder } from './home.mjs';
import * as project from './project.mjs';
import * as cards from './card.mjs';
import * as events from './events.mjs';
import * as asks from './asks.mjs';
import * as owner from './owner.mjs';
import * as leadNow from './lead-activity.mjs';
import { leadState } from './team.mjs';
import { takeLock, dropLock } from './runner.mjs';

export const MAX_TEXT = 20_000;
export const MAX_FILE = 40 * 1024 * 1024;
export const PAGE = 50;
const MAX_FILES = 16;
const ABOUT = ['ask', 'task', 'doc', 'picture'];

const file = alias => path.join(project.PROJECTS, alias, 'chat.jsonl');
export const filesDir = alias => path.join(project.PROJECTS, alias, 'chat');
const CLIENT_ID = /^[\w-]{1,64}$/;
const num = id => Number(/^t(\d{1,9})$/.exec(String(id || ''))?.[1] || 0);

// ---------- reading ----------
// The open conversation is asked for every 2 seconds, so the file is parsed again only when it has changed.
const cache = new Map();
export function all(alias) {
  let st;
  try { st = fs.statSync(file(alias)); } catch { return []; }
  const had = cache.get(alias);
  if (had && had.size === st.size && had.mtimeMs === st.mtimeMs) return had.list;
  const list = [];
  let text = '';
  try { text = fs.readFileSync(file(alias), 'utf8'); } catch { return []; }
  for (const line of text.split('\n')) {
    let m; try { m = JSON.parse(line); } catch { continue; } // blank, or torn by a crash part way
    if (m.seen) { for (let i = list.length - 1; i >= 0; i--) if (list[i].from === 'lead' && !list[i].seenAt && num(list[i].id) <= num(m.seen)) list[i].seenAt = m.at; }
    else if (num(m.id)) list.push(m);
  }
  cache.set(alias, { size: st.size, mtimeMs: st.mtimeMs, list });
  return list;
}

// after: what came after that message, oldest first. before: the page before it, to scroll back. Neither: the newest
// page. more: there is more in the direction asked for (older, when neither was given).
export function page(alias, { after, before } = {}) {
  for (const id of [after, before]) if (id !== undefined && !num(id)) throw new Error('That isn’t a message in this conversation. Reload the page.');
  const list = all(alias);
  if (after !== undefined) {
    const rest = list.filter(m => num(m.id) > num(after));
    return { messages: rest.slice(0, PAGE), more: rest.length > PAGE };
  }
  const upTo = before === undefined ? list : list.filter(m => num(m.id) < num(before));
  return { messages: upTo.slice(-PAGE), more: upTo.length > PAGE };
}

export const unread = alias => all(alias).filter(m => m.from === 'lead' && !m.seenAt).length;

// Owner messages no answer covers yet, oldest first.
export function unanswered(alias) {
  const list = all(alias);
  const done = list.reduce((n, m) => m.from === 'lead' ? Math.max(n, num(m.upto)) : n, 0);
  return list.filter(m => m.from === 'owner' && num(m.id) > done);
}

// When the owner last wrote here (ms, 0 for never): lib/tick.mjs doesn't restart a lead mid-conversation.
export function ownerAt(alias) {
  return Date.parse(all(alias).findLast(m => m.from === 'owner')?.at || 0) || 0;
}

// ---------- writing ----------
// The dashboard and the lead's command are different processes, so taking the next number and writing it is one locked
// step.
function append(alias, build) {
  const lock = path.join(project.dir(alias), 'chat.lock');
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (const until = Date.now() + 5000; !takeLock(lock, 30_000); Atomics.wait(pause, 0, 0, 20)) {
    if (Date.now() > until) throw new Error('The conversation is busy, so nothing was sent. Try again.');
  }
  try {
    const line = build(all(alias));
    if (!line) return null;
    let torn = false;
    try { const text = fs.readFileSync(file(alias), 'utf8'); torn = !!text && !text.endsWith('\n'); } catch { /* the first message */ }
    fs.appendFileSync(file(alias), `${torn ? '\n' : ''}${JSON.stringify(line)}\n`);
    return line;
  } finally { dropLock(lock); }
}
const nextId = list => `t${num(list.at(-1)?.id) + 1}`;

function checkText(text, files) {
  if (typeof text !== 'string') throw new Error('The message must be text, so nothing was sent.');
  if (!text.trim() && !files) throw new Error('Write something, or add a file.');
  if (text.length > MAX_TEXT) throw new Error(`That is over ${MAX_TEXT.toLocaleString('en-GB')} characters, so nothing was sent. Send it in parts, or as a file.`);
}

function checkAbout(alias, about) {
  if (about === undefined || about === null || about === '') return undefined;
  const { kind, id } = about;
  if (!ABOUT.includes(kind) || typeof id !== 'string' || !id.trim() || id.length > 300) throw new Error('What the message is about couldn’t be read, so nothing was sent. Reload the page and try again.');
  if (kind === 'ask' && !asks.all(alias).some(a => a.id === id)) throw new Error(`There is no ${id} in this project, so nothing was sent.`);
  if (kind === 'task') {
    let m = null;
    try { m = /^\w+$/.test(id) ? cards.load(id).meta : null; } catch { /* no such task */ }
    if (m?.project !== alias) throw new Error(`There is no task ${id} in this project, so nothing was sent.`);
  }
  return { kind, id };
}

// The lead's --about "A-12", "x82b", "atelier/PLAN.md" or "shot.png", as { kind, id }.
export function parseAbout(text) {
  const id = String(text || '').trim();
  if (!id) return undefined;
  if (/^A-\d+$/i.test(id)) return { kind: 'ask', id: id.toUpperCase() };
  if (/\.(png|jpe?g|webp|gif|svg|mp4|webm|mov)$/i.test(id)) return { kind: 'picture', id };
  return { kind: /[./\\]/.test(id) ? 'doc' : 'task', id };
}

// What the messages' Inbox items say now: { [id]: { title, state, answer } }. Read from the items each time and never
// kept in the store, so a card in the conversation says what the Inbox says. answer: { verdict, text, at }, or null.
// An id that isn't one of this project's items is left out.
export function askCards(alias, messages) {
  const ids = new Set(messages.filter(m => m.about?.kind === 'ask').map(m => m.about.id));
  if (!ids.size) return {};
  const state = s => ['open', 'unread'].includes(s) ? 'waiting' : s === 'withdrawn' ? 'withdrawn' : 'answered';
  return Object.fromEntries(asks.all(alias).filter(a => ids.has(a.id)).map(({ id, title, status, answer }) =>
    [id, { title, state: state(status), answer: answer ? { verdict: answer.verdict, text: answer.text, at: answer.at } : null }]));
}

// The owner's message. files: [{ name, caption }] (or names), as POST /api/chat-file returned them.
// clientId: the page's own name for it. The page sends again when it never heard back (a phone losing its signal), so
// a second one with the same clientId is the first: it is returned as stored, with nothing written and nobody woken.
export function send(alias, { text = '', files = [], about, clientId } = {}) {
  owner.assertOwner('write in the conversation');
  project.load(alias);
  clientId ??= undefined;
  if (clientId !== undefined && (typeof clientId !== 'string' || !CLIENT_ID.test(clientId))) throw new Error('The message couldn’t be sent from this page. Reload the page and try again.');
  const sent = list => clientId && list.find(m => m.from === 'owner' && m.clientId === clientId);
  const before = sent(all(alias));
  if (before) return before;
  if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error(`Send at most ${MAX_FILES} files in one message.`);
  const picked = files.map(f => {
    const { name, caption = '' } = typeof f === 'string' ? { name: f } : f || {};
    if (typeof name !== 'string' || typeof caption !== 'string' || !/^[\w-][\w.-]*$/.test(name) || !fs.existsSync(path.join(filesDir(alias), name))) throw new Error('One of the files isn’t here any more, so nothing was sent. Add it again.');
    return { name, caption: caption.slice(0, 300) };
  });
  checkText(text, picked.length);
  const on = checkAbout(alias, about);
  let twin; // stored by the same request arriving twice at once
  const m = append(alias, list => (twin = sent(list)) ? null : { id: nextId(list), at: new Date().toISOString(), from: 'owner', text, files: picked, ...(on && { about: on }), ...(clientId && { clientId }) });
  if (twin) return twin;
  // For the scheduler (a lead that has stopped listening) and Activity. The watch reads the message itself, from here.
  events.emit(alias, 'owner-chat', 'wrote to the lead in the conversation');
  return m;
}

// The lead's message. attach: "file=caption" entries, checked as an ask's are. upto: the newest owner message the lead
// had been handed when it wrote this.
export function say(alias, { text = '', attach = [], about, upto = '' } = {}) {
  project.load(alias);
  const picked = asks.collect({ attach });
  checkText(text, picked.length);
  const on = checkAbout(alias, about);
  for (const p of picked) p.name = freshName(p.name);
  const { files, captions } = asks.store(picked, filesDir(alias));
  return append(alias, list => {
    // Never past what the owner has really written, whatever the lead's folder says.
    const last = list.findLast(m => m.from === 'owner' && num(m.id) <= num(upto));
    return { id: nextId(list), at: new Date().toISOString(), from: 'lead', text, files: files.map(name => ({ name, caption: captions[name] || '' })), ...(on && { about: on }), ...(last && { upto: last.id }) };
  });
}

// The owner has read up to this message.
export function markSeen(alias, id) {
  owner.assertOwner('mark a message read');
  if (!all(alias).some(m => m.from === 'lead' && !m.seenAt && num(m.id) <= num(id))) return false;
  return !!append(alias, () => ({ seen: id, at: new Date().toISOString() }));
}

// ---------- the owner's files ----------
// What a file must start with to be what its name says. No svg or html from here: they can carry scripts.
const ascii = (b, at, s) => b.subarray(at, at + s.length).toString('latin1') === s;
const movie = b => ['ftyp', 'moov', 'mdat', 'wide', 'free'].some(s => ascii(b, 4, s));
const TYPES = {
  png: b => ascii(b, 0, '\x89PNG'), jpg: b => ascii(b, 0, '\xff\xd8\xff'), gif: b => ascii(b, 0, 'GIF8'),
  webp: b => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP'), pdf: b => ascii(b, 0, '%PDF-'),
  mp4: movie, mov: movie, webm: b => ascii(b, 0, '\x1a\x45\xdf\xa3'),
};
TYPES.jpeg = TYPES.jpg;

// A readable name no other file in the conversation has: shot.png becomes shot-3f9a1c2b.png.
function freshName(name) {
  const ext = path.extname(name).toLowerCase();
  const base = path.basename(name, path.extname(name)).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file';
  return `${base}-${crypto.randomBytes(4).toString('hex')}${ext}`;
}

// Keeps one uploaded file and returns its stored name. It belongs to no message until one is sent with it.
export function keepFile(alias, name, bytes) {
  owner.assertOwner('add a file to the conversation');
  project.load(alias);
  const is = TYPES[path.extname(String(name || '')).slice(1).toLowerCase()];
  if (!is || !is(bytes)) throw new Error('Only pictures (PNG, JPEG, WebP, GIF), PDFs and short videos (MP4, MOV, WebM) can be sent, so this file wasn’t added.');
  if (bytes.length > MAX_FILE) throw new Error('That file is over 40 MB, so it wasn’t added. Send a shorter clip or a smaller picture.');
  const dir = filesDir(alias);
  fs.mkdirSync(dir, { recursive: true });
  dropUnsent(alias);
  const stored = freshName(String(name));
  fs.writeFileSync(path.join(dir, stored), bytes, { flag: 'wx' });
  return stored;
}

// Files added a week ago and never sent.
function dropUnsent(alias) {
  const sent = new Set(all(alias).flatMap(m => m.files.map(f => f.name)));
  for (const n of fs.readdirSync(filesDir(alias))) {
    const at = path.join(filesDir(alias), n);
    try { if (!sent.has(n) && Date.now() - fs.statSync(at).mtimeMs > 7 * 24 * 3600_000) fs.rmSync(at); } catch { /* in use: next time */ }
  }
}

// ---------- handing messages to the lead ----------
// This shell may see the conversation: this project's lead, or a shell of no project and no task (the owner's).
export function mayRead(alias, env = process.env) {
  if (env.ATELIER_TASK || (AGENT && env.ATELIER_ROLE !== 'lead')) return false;
  return !env.ATELIER_PROJECT || env.ATELIER_PROJECT === alias;
}

// This shell is this project's lead, the only one that may answer.
export const isLead = (alias, env = process.env) => !env.ATELIER_TASK && env.ATELIER_ROLE === 'lead' && env.ATELIER_PROJECT === alias;

// dir: the lead's own bookkeeping folder (leadState in bin/atelier.mjs). As the agent it is the agent's to write, so
// what it says is only ever about what that lead was shown. lstat and the size: never follow a link, or read much.
const handedFile = dir => path.join(dir, 'chat-handed.json');
export function handed(dir) {
  try {
    const st = fs.lstatSync(handedFile(dir));
    if (!st.isFile() || st.size > 1000) return { upto: '', at: 0 };
    const h = JSON.parse(fs.readFileSync(handedFile(dir), 'utf8'));
    return { upto: num(h.upto) ? h.upto : '', at: Number(h.at) || 0 };
  } catch { return { upto: '', at: 0 }; }
}
export function markHanded(dir, messages) {
  const last = messages.at(-1);
  if (last && num(last.id) > num(handed(dir).upto)) writeJson(handedFile(dir), { upto: last.id, at: Date.now() });
}

// What the lead's watch wakes it for: owner messages it hasn't been shown. A few sent quickly go together: the watch
// waits for a second's pause after the newest, but never more than 2.5 s after the first.
export function toHand(alias, dir, now = Date.now()) {
  const upto = num(handed(dir).upto);
  const fresh = all(alias).filter(m => m.from === 'owner' && num(m.id) > upto);
  // No place kept (a new folder): only what still needs an answer, not the whole history again.
  const list = upto ? fresh : unanswered(alias);
  if (!list.length || (now - Date.parse(list.at(-1).at) < 1000 && now - Date.parse(list[0].at) < 2500)) return [];
  return list;
}

// Messages as the lead reads them: whole, with the files' paths and how to answer. In agent mode the paths are in
// the view, where lib/view.mjs puts the owner's files.
export function forLead(alias, messages) {
  const about = m => {
    if (!m.about) return '';
    const { kind, id } = m.about;
    let title = '';
    try { title = kind === 'ask' ? asks.all(alias).find(a => a.id === id)?.title : kind === 'task' ? cards.load(id).meta.title : ''; } catch { /* gone since */ }
    return `, about ${{ ask: 'Inbox item', task: 'task', doc: 'the document', picture: 'the picture' }[kind]} ${id}${title ? ` "${title}"` : ''}`;
  };
  return [
    `THE OWNER WROTE TO YOU in the conversation (${messages.length === 1 ? 'one message' : `${messages.length} messages`}):`,
    ...messages.map(m => [`[${m.id}, ${m.at}${about(m)}]`, m.text, ...m.files.map(f => `file: ${path.join(filesDir(alias), f.name)}${f.caption ? ` (${f.caption})` : ''}`)].filter(Boolean).join('\n')),
    `Answer in the conversation, not the Inbox: write your answer to a text file, then atelier say ${alias} --text-file "<that file>" (every line arrives; add --attach "a.png=What it shows | b.png=..." for files, --about A-12 for the Inbox item it is about). A decision you need from the owner still goes through atelier ask.`,
  ].join('\n');
}

// ---------- what the lead is doing ----------
// reading: it has the owner's newest message and hasn't started on anything else. Everything else it does is working.
// since: when its latest step began, not the whole turn; null when that isn't known, or it isn't running.
export function lead(alias) {
  const waiting = unanswered(alias).at(-1);
  if (!leadState(alias).running) return { state: 'off', line: waiting ? 'The lead isn’t running. Your message is kept, and it reads it when it starts.' : 'The lead isn’t running.', since: null };
  const got = [path.join(project.PROJECTS, alias), agentRunFolder(`lead-${alias}`)].map(handed).sort((a, b) => b.at - a.at)[0];
  const has = !!waiting && num(got.upto) >= num(waiting.id);
  const now = leadNow.forProject(alias), since = now?.since || null;
  if (now?.busy) {
    if (has && now.doing === 'Thinking') return { state: 'reading', line: 'Reading your message', since };
    return { state: 'working', line: waiting && !has ? `${now.doing}. It gets to your message when this is done.` : now.doing, since };
  }
  // Between the watch handing it over and the lead's first thought: its record still ends with the turn before.
  if (has && Date.now() - got.at < 60_000) return { state: 'reading', line: 'Reading your message', since: new Date(got.at).toISOString() };
  return { state: 'idle', line: waiting && !has ? 'Your message is on its way to the lead' : 'Here, waiting for you or the team', since };
}
