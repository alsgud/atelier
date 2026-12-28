// An area: one subject of the project map, stood in (C-65; atelier/briefs/r9-areas-notes.md, piece 3; ruling R-27). The
// design now, large; the work under way, live; what the owner decided; and the pictures around it, each in its own frame.
// A port of version A of atelier/design/board (a.js), on the dashboard's own tokens. Look and sizes: area.css.
//
// It lies over the map, inside the map's box, and draws `areas` of the same answer (the header of lib/project-map.mjs).
//   In:   "Open" on a picked subject (story.js), or pinching or zooming in on it (map.js).
//   Out:  Back, Escape, pinching out. The map underneath hasn't moved, and a zoom that led in here is undone.
//   Next: a sideways swipe, the arrow keys, or the two arrows, in the map's own order of subjects.
//
// Nothing moves by itself, which takes three rules:
//   - A picture keeps its frame while it is one of the pictures shown. A newcomer takes the frame of the one that left
//     (seats). The answer lists them newest first, so placing them by that order would shift all of them each time. The
//     frames are remembered on the device, so they are the same at the next visit.
//   - How many places there are for work and for decisions is settled as you come in. More than fit are counted in words.
//   - The pictures come last on the page, so a new row of them has nothing under it to push down.
//
// The address is #/p/<project>/map/<subject>, so reload and Back work. This file writes it itself: the dashboard only
// needs to see that it is still on the Map tab. The step into an area is one step in the history, and Back undoes it;
// walking from area to area replaces it, so that one Back always leads to the map.
//
// The owner's notes on pictures (V.notes, from notes.js, which also writes and shows them) say how they stand in three
// places that are always there: on the picture's own frame, in the line of what waits, and in a button that lists them.
//
// Project and owner text goes in through el() as text, never as HTML.
import { V, $, $$, el, svg, ICON, LIVE, calm, clamp, clip, day, need, role, say, toScreen, upper, windowMark } from './base.js';
import { look, hushed } from './things.js';
import { moved } from './full.js';
import { Story } from './story.js';
import { open as details } from './sheet.js';
import { unpeek } from './map.js';
import { first as foremost, word } from './notes.js';

export const FRAMES = 8, WORK = 2, SAID = 3, CHUNK = 60;
const FRAMED = 'atelier.map.frames', HASH = /^(#\/p\/[^/?]+\/map)(?:\/([^/?]+))?\/?(?:\?.*)?$/;
const button = (cls, name, f, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; if (name) b.setAttribute('aria-label', name); b.onclick = f; return b; };
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
/* What a thing is called in a whole sentence. Its name may be only its first four words (lib/project-map.mjs), which is fine
   beside a mark on the map, but reads as a broken-off sentence here ("A red number that"). A task's words are its title. */
const whole = (n) => (n.kind !== 'task' && n.plain) || n.words || n.name;
const go = (e, frames, o) => (calm() ? null : e.animate?.(frames, { duration: 420, easing: 'cubic-bezier(.16, 1, .3, 1)', ...o }));
const after = (a, f) => { if (a) a.onfinish = f; else f(); };

/* Who stands where. was: the ids as they stood, null for an empty frame. now: the ids to show, newest first. Whoever is
   still there stays; the others take the free frames, the first ones first. */
export function seats(was, now, most = FRAMES) {
  const out = Array.from({ length: most }, (_, i) => (now.includes(was[i]) ? was[i] : null)), come = now.filter((id) => !out.includes(id));
  return out.map((id) => id ?? come.shift() ?? null);
}
export function ago(t, now = Date.now()) {
  if (!t) return ''; const m = Math.max(0, now - t) / 6e4; if (m < 2) return 'just now'; if (m < 60) return `${Math.floor(m)} min ago`; if (m < 720) return `${Math.floor(m / 60)} h ago`; return day(t, now);
}
/* The open tasks nobody is at: queued or paused. A paused one won't start by itself, so it is never called next; only when
   nothing is queued is it named, and as paused. */
function upNext(open) {
  const queued = open.filter((n) => n.state !== 'paused'), l = queued.length ? queued : open;
  return l.length ? `${queued.length ? 'Next' : 'Paused'}: ${clip(whole(l[0]), 160)}${l.length > 1 ? `, and ${l.length - 1} more` : ''}` : '';
}
/* What stands over the tiles. "Being worked on" never covers work whose agent has gone quiet: then each kind is counted. */
function heading(work, places) {
  const n = (state) => work.filter((x) => hushed(x.id, x.state) === state).length, stuck = n('stuck'), hush = n('quiet'), on = work.length - stuck - hush;
  if (!hush) return work.length <= places ? 'Being worked on' : `Being worked on: ${on}${stuck ? `, stuck: ${stuck}` : ''}`;
  if (hush === work.length && hush <= places) return 'Gone quiet';
  return upper([on && `being worked on: ${on}`, stuck && `stuck: ${stuck}`, `gone quiet: ${hush}`].filter(Boolean).join(', '));
}
const framed = () =>{ try { return JSON.parse(localStorage.getItem(FRAMED)) || {}; } catch { return {}; } };
function remember(id, l) { const all = framed(), p = (all[V.m.name] ||= {}); if (String(p[id]) === String(l)) return; p[id] = l; try { localStorage.setItem(FRAMED, JSON.stringify(all)); } catch { /* full or private: the frames hold until the tab is left */ } }

/* ── The address ── Null on a page that isn't the dashboard's Map tab: then there is nothing to write. */
const base = () => (typeof location === 'undefined' ? null : HASH.exec(location.hash)?.[1] ?? null);
const asked = () => { try { return decodeURIComponent(HASH.exec(location.hash)?.[2] || ''); } catch { return ''; } };
const step = () => (typeof history === 'undefined' ? '' : history.state?.pm || '');

const areas = () => V.m?.areas || [], area = (id) => areas().find((a) => a.id === id), node = (id) => V.m.nodes.find((n) => n.id === id);
/* Every picture an area may name: those on the map, then the older ones that aren't. The dashboard turns the addresses of
   the first into full ones, and the others come from the same place. */
function album() {
  if (V.album?.of === V.m) return V.album.by; const by = new Map(), pics = V.m.nodes.filter((n) => n.kind === 'pic'), full = pics.map((n) => n.small || n.large || '').find((u) => /^https?:/.test(u)), at = (u) => (u && full && u[0] === '/' ? new URL(full).origin + u : u);
  for (const n of V.m.areaPics || []) by.set(n.id, { ...n, small: at(n.small), large: at(n.large) }); for (const n of pics) by.set(n.id, n); V.album = { of: V.m, by }; return by;
}

export const Area = {
  has: (id) => !!area(id) && !!V.P?.by[id],
  get on() { return !!V.area; },

  /* ════ In and out ════ from: the view to come back to, when a zoom led in here. */
  enter(id, from) {
    if (!this.has(id) || V.area) return; if (V.backing) { V.wants = [id, from]; return; } const b = base();
    if (b && asked() !== id) history.pushState({ pm: 'in' }, '', `${b}/${encodeURIComponent(id)}`); this.show(id, from, 1);
  },
  show(id, from, grow) {
    unpeek(); const bar = el('header', 'ar-bar'), stage = el('div', 'ar-stage'), root = el('section', 'area', bar, stage), note = el('p', 'ar-note plate'), A = (V.area = { id, root, stage, note, from, older: null, room: null }); note.setAttribute('role', 'status'); note.hidden = true; root.append(note);
    A.back = button('btn ar-back', '', () => this.leave(), svg(ICON.back), el('span')); A.name = el('h2'); A.name.tabIndex = -1; A.prev = button('btn', '', () => this.walk(-1), svg(ICON.back), el('span')); A.next = button('btn', '', () => this.walk(1), el('span'), svg(ICON.next)); bar.append(A.back, A.name, el('div', 'grow'), A.prev, A.next);
    V.root.append(root); V.root.classList.add('pm-inside'); for (const e of this.under()) e.inert = true; hands(root);
    A.room = this.room(id); stage.append(A.room.e); this.title(); this.note(); clearInterval(V.minute); V.minute = setInterval(() => this.paint(), 6e4);
    if (grow) { const o = V.P.by[id], [x, y] = toScreen(o.x, o.y); root.style.transformOrigin = `${clamp(x, 0, V.w)}px ${clamp(y, 0, V.h)}px`; go(root, [{ transform: 'scale(.4)', opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }]); }
    const at = document.activeElement; if (grow || !at || at === document.body) A.name.focus({ preventScroll: true }); this.tell();
  },
  under: () => { const { box, crew, air, top, found, low, why, replay, story, state, list } = V.ui; return [box, crew, air, top, found, low, why, replay, story, state, list]; },
  /* One step out: from the older pictures to the area, from the area to the map. */
  leave() {
    const A = V.area; if (!A || V.backing) return; if (A.older) { if (base() && step() === 'older') { V.backing = true; history.back(); } return this.fold(); } this.out();
  },
  /* All the way out. still: the map is about to be moved to something else, so it isn't put back as it was. */
  out(still) {
    const A = V.area; if (!A) return; const b = base();
    if (b && asked()) { const deep = { in: 1, older: 2 }[step()]; if (deep) { V.backing = true; history.go(-deep); } else history.replaceState(null, '', b); } this.shut(still);
  },
  shut(still) {
    const { root, id, from } = V.area; clearInterval(V.minute); V.area = null; V.root.classList.remove('pm-inside'); for (const e of this.under()) e.inert = false; root.inert = true; root.classList.add('pm-ar-gone');
    if (from && !still) { Object.assign(V.cam, from.cam); V.held = from.held; V.tween = V.glide = null; moved(); need(); } V.deaf = performance.now() + 400;
    const o = V.P?.by[id]; if (o) { const [x, y] = toScreen(o.x, o.y); root.style.transformOrigin = `${clamp(x, 0, V.w)}px ${clamp(y, 0, V.h)}px`; }
    after(go(root, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 260 }), () => root.remove()); if (!still) ($('.pm-go', V.ui.story) || V.ui.box).focus({ preventScroll: true });
  },
  /* The address changed: Back, Forward, a link, a reload. What is on screen follows it. */
  sync() {
    if (V.backing) { V.backing = false; const w = V.wants; V.wants = null; if (w) return this.enter(...w); } if (!V.P) return; const b = base(), id = b && asked(); if (!b || history.state?.tk) return; // tk: a picture or the conversation lies over this page
    if (!id) { if (V.area) this.shut(); return; }
    if (!this.has(id)) { if (areas().length) { if (V.area) this.shut(); history.replaceState(null, '', b); } return; } // gone, or never there; without any areas yet, wait for the next answer
    if (!V.area) this.show(id); else if (V.area.id !== id) this.swap(id); if (step() === 'older') this.unfold(); else if (V.area.older) this.fold();
  },

  /* ════ Walking on ════ */
  beside: (d) => { const l = areas().filter((a) => V.P.by[a.id]); return l[l.findIndex((a) => a.id === V.area.id) + d]; },
  walk(d, x = 0) {
    const A = V.area, to = !A.older && this.beside(d); if (!to) { if (x) go(A.stage, [{ transform: `translateX(${x}px)` }, { transform: 'none' }], { duration: 260 }); return; }
    const b = base(); if (b) history.replaceState(history.state, '', `${b}/${encodeURIComponent(to.id)}`); const { w } = V, was = this.swap(to.id, 1); go(A.room.e, [{ transform: `translateX(${d * w + x}px)` }, { transform: 'none' }], { duration: 480 });
    if (!calm()) { was.inert = true; after(go(was, [{ transform: `translateX(${x}px)` }, { transform: `translateX(${-d * w}px)` }], { duration: 480 }), () => was.remove()); } this.tell();
  },
  /* stays: the room that was is still seen going; taken out and put back, it would jump to its top. */
  swap(id, stays) { const A = V.area, was = A.room.e; if (A.older) this.fold(); if (!stays || calm()) was.remove(); A.id = id; A.room = this.room(id); A.stage.append(A.room.e); this.title(); return was; },
  title() {
    const A = V.area, { name } = node(A.id); put(A.name, A.older ? 'Older pictures' : name); put($('span', A.back), A.older ? name : 'Map'); A.back.setAttribute('aria-label', A.older ? `Back to ${name}` : 'Back to the map'); A.root.setAttribute('aria-label', name);
    for (const [b, d, t] of [[A.prev, -1, 'Previous'], [A.next, 1, 'Next']]) { const a = this.beside(d), n = a && node(a.id).name; b.hidden = !!A.older; b.disabled = !a; put($('span', b), n || ''); b.setAttribute('aria-label', n ? `${t}: ${n}` : t); }
  },
  tell() { const A = V.area; say(`${node(A.id).name}. ${area(A.id).line}`); },

  /* ════ One room ════ */
  facts(id) {
    const a = area(id), by = album(), all = V.m.nodes.filter((n) => n.sub === id && !n.main), tasks = a.tasks.map(node).filter(Boolean), newest = (x, y) => (y.t || 0) - (x.t || 0);
    return { a, current: by.get(a.current) || null, pics: a.pics.filter((p) => by.has(p)), older: a.older.filter((p) => by.has(p)), work: tasks.filter((n) => LIVE.includes(n.state)), next: tasks.filter((n) => !LIVE.includes(n.state)), done: all.filter((n) => n.kind === 'task' && n.state === 'done' && n.t).sort(newest)[0],
      said: all.filter((n) => n.kind === 'rule' || n.kind === 'said').sort(newest), waiting: a.waiting.map(node).filter(Boolean), notes: V.notes.filter((n) => n.area === id) };
  },
  room(id) {
    const f = this.facts(id), e = el('div', 'room'), r = { id, e, all: [], seat: framed()[V.m.name]?.[id] || [], workers: [], words: [] }; e.dataset.area = id;
    r.none = !f.current && !f.work.length && !f.next.length && !f.done && !f.said.length && !f.waiting.length && !f.a.line && !f.notes.length;
    if (r.none) { e.append(el('div', 'ar-none', el('b', '', 'Nothing here yet'), el('p', '', `Pictures, work and decisions about ${node(id).name} appear here by themselves.`))); return r; }
    const col = (cls, title, ...kids) => { const h = el('h3', '', title), s = el('section', cls, h, ...kids); s.head = h; return s; }, slot = (cls, open) => { const s = button(`slot ${cls}`, '', () => s.pic && open(s)); s.frame = el('span', 'frame'); s.b = el('b'); s.small = el('small'); s.append(s.frame, el('span', 'ar-cap', s.b, s.small)); return s; };
    const see = (s) => this.see([this.current, ...r.seat].filter(Boolean), s.pic, s.frame);
    r.line = el('p', 'ar-line'); r.wait = el('div', 'ar-wait'); r.now = slot('ar-now', (s) => see(s)); r.empty = el('span', 'ar-empty', 'No pictures here yet. The first one appears here by itself.'); r.now.frame.append(r.empty);
    e.classList.toggle('pm-ar-bare', !f.current); // settled as you come in too: the frame must not grow under the first picture
    r.places = clamp(f.work.length, 1, WORK); r.work = Array.from({ length: r.places }, () => { const s = button('slot ar-task', '', () => s.task && V.P.by[s.task] && details(V.P.by[s.task])); s.frame = el('span', 'frame', windowMark()); s.b = el('b'); s.small = el('small'); s.append(s.frame, el('span', 'ar-cap', windowMark(), s.b, s.small)); return s; }); r.idle = el('div', 'ar-idle', windowMark(), el('p'), el('p'), el('p')); r.working = col('ar-work', 'Being worked on', el('div', 'ar-tasks', r.idle, ...r.work)); r.working.dataset.places = r.places;
    r.said = Array.from({ length: Math.min(SAID, f.said.length) }, () => { const b = button('ar-word', '', () => b.word && V.P.by[b.word] && details(V.P.by[b.word]), el('span'), el('small')); return b; }); r.told = col('ar-said', 'What you decided', ...r.said); r.told.head.hidden = !r.said.length; r.told.append(button('btn ar-about', '', () => V.P.by[id] && details(V.P.by[id]), 'Everything about this'));
    r.mine = el('div', 'ar-mine'); r.told.append(r.mine);
    r.frames = Array.from({ length: FRAMES }, () => slot('ar-pic', (s) => see(s))); r.fold = button('ar-fold', '', () => this.unfold(1), el('span', 'ar-stack', ...[0, 1, 2].map(() => el('span', 'frame'))), el('span')); r.around = col('ar-pics', 'Other pictures', el('div', 'ar-grid', ...r.frames, r.fold));
    e.append(el('div', 'ar-in', el('header', 'ar-head', r.line, r.wait), el('section', 'ar-main', r.now), r.working, r.told, r.around)); this.fill(r, f, 1); return r;
  },
  get current() { return area(V.area.id).current; },
  paint() {
    const A = V.area; if (!A) return; const r = A.room, f = this.facts(A.id); if (r.none) { const n = this.room(A.id); if (!n.none) { r.e.replaceWith(n.e); A.room = n; } return; } this.fill(r, f);
  },
  /* first: the room is being made, so nothing in it is news and nothing fades in. */
  fill(r, f, first) {
    const by = album(), set = (s, p, line, large) => { s.pic = p?.id || null; picture(s.frame, p, { large, first }); put(s.b, p?.name || ''); put(s.small, line); s.disabled = !p; s.setAttribute('aria-label', p ? `${p.name}. ${line}. See it full screen` : 'No picture yet'); };
    put(r.line, f.a.line || 'Nothing is open here right now'); this.waits(r, f.waiting, f.notes); this.mine(r, f.notes); r.empty.hidden = !!f.current; set(r.now, f.current, f.current ? `The design now, ${ago(f.current.t) || 'day not known'}` : '', 1);
    const active = f.work.filter((n) => n.state !== 'stuck'); r.workers = seats(r.workers, (active.length < r.places ? f.work : active).map((n) => n.id), r.places); put(r.working.head, heading(f.work, r.places)); r.idle.hidden = !!f.work.length;
    // With nobody there the message, which comes first, takes the place of the first tile. A second tile stays unseen, for its height.
    r.work.forEach((s, i) => {
      const n = r.workers[i] && f.work.find((x) => x.id === r.workers[i]), o = n && V.P.by[n.id], p = o && look(o).find((x) => x.n.sub === r.id); s.hidden = !n && !f.work.length && i === 0; s.classList.toggle('pm-ar-free', !n); s.disabled = !n; s.task = n?.id || null; if (!n) return;
      const state = hushed(n.id, n.state), stuck = state === 'stuck', hush = state === 'quiet', from = (n.life || []).find(([, k]) => k === 'working')?.[0]; s.classList.toggle('pm-ar-lit', !stuck && !hush); s.classList.toggle('pm-ar-hush', hush); picture(s.frame, p ? by.get(p.id) || p.n : null, { first }); s.frame.classList.toggle('pm-ar-dark', !p); put(s.b, clip(whole(n), 160)); put(s.small, `${role({ n })}. ${stuck ? 'Stuck' : hush ? `Gone quiet. Nothing for ${V.quiet.get(n.id)} min, longer than usual` : n.state === 'review' ? 'Being checked' : from ? `Started ${ago(from)}` : 'Working on it'}`); s.setAttribute('aria-label', `${whole(n)}. ${s.small.textContent}`);
    });
    const [a, b, c] = $$('p', r.idle); put(a, 'Nobody is here right now.'); put(b, f.done ? `Last finished ${ago(f.done.t)}: ${clip(whole(f.done), 160)}` : ''); put(c, upNext(f.next));
    r.words = seats(r.words, f.said.slice(0, r.said.length).map((n) => n.id), r.said.length);
    r.said.forEach((e, i) => { const n = f.said.find((x) => x.id === r.words[i]), [q, t] = e.children; e.word = n?.id; e.classList.toggle('pm-ar-free', !n); if (!n) return; const own = n.said || n.kind === 'said'; q.className = own ? 'pm-hand' : 'pm-ar-print'; put(q, own ? `“${clip(n.words, 220)}”` : clip(whole(n), 220)); put(t, upper(n.t ? day(n.t, Date.now()) : 'day not known')); });
    r.seat = seats(r.seat, f.pics); remember(r.id, r.seat); const last = r.seat.findLastIndex(Boolean); r.around.hidden = last < 0 && !f.older.length; r.frames.forEach((s, i) => { const p = by.get(r.seat[i]) || null; s.hidden = i > last; s.classList.toggle('pm-ar-free', !p); set(s, p, p ? ago(p.t) : ''); });
    this.chips(r.e); if (V.area?.older) this.chips(V.area.older.e); r.fold.hidden = !f.older.length; if (f.older.length) { put(r.fold.children[1], `${f.older.length} older`); r.fold.setAttribute('aria-label', `See ${f.older.length} older ${f.older.length > 1 ? 'pictures' : 'picture'}`); $$('.pm-frame', r.fold).forEach((e, i) => { e.hidden = !f.older[i]; picture(e, by.get(f.older[i]) || null, { first }); }); }
  },
  /* How the owner's note on a picture stands, on that picture's frame. It lies over the frame, so it moves nothing. */
  chips(e) {
    for (const s of $$('.pm-slot', e)) {
      const n = s.pic && foremost(V.notes.filter((x) => x.picture === s.pic)), t = n ? word(n) : '', c = $('.pm-ar-chip', s); spoken(s, t); if ((c?.dataset.s || '') === t) continue; c?.remove(); if (!n) continue;
      const chip = el('span', `ar-chip ar-${n.state}`, n.state === 'changed' ? glow(t) : t); chip.dataset.s = t; s.frame.append(chip);
    }
  },
  /* A button that lists the owner's notes on pictures here, those that still run first. */
  mine(r, l) {
    const key = l.map((n) => n.version).join('|') || '-'; if (r.mine.dataset.key === key) return; const held = r.mine.contains(document.activeElement); r.mine.dataset.key = key; r.mine.textContent = '';
    const b = button('btn ar-notes', '', null, l.length ? `Your notes on pictures: ${l.length}` : 'No notes on pictures yet'); b.disabled = !l.length; r.mine.append(b); if (!l.length) return;
    const some = [...l].reverse().sort((x, y) => (x.state === 'closed') - (y.state === 'closed')).slice(0, 8); r.mine.append(menu(b, some.map((n) => [el('span', '', `“${clip(n.text, 90)}”`, el('small', '', n.state === 'changed' ? glow(word(n)) : word(n))), () => this.look(n, b)]))); if (held) b.focus({ preventScroll: true });
  },
  /* A note, opened on its picture, or on its own kept copy when that has left the map. */
  look(n, from) { const p = album().get(n.picture); V.opts.onOpen?.({ list: [{ id: n.picture, title: p?.name || 'The picture you marked', src: p?.large || p?.small || n.before }], index: 0, from: from.isConnected ? from : null, note: n.id }); },

  /* What waits for the owner, in red words that keep glowing (R-32, R-33), in a line that is always there: things on the
     map, then the notes whose changed picture is there to look at. */
  waits(r, things, notes = []) {
    const l = [...things.map((n) => ({ id: n.id, name: clip(whole(n), 120), open: () => V.P.by[n.id] && details(V.P.by[n.id]) })), ...notes.filter((n) => n.state === 'changed').map((n) => ({ id: n.id, name: `A changed picture: “${clip(n.text, 90)}”`, open: () => this.look(n, b) }))];
    let b = null; const key = l.map((n) => n.id + n.name).join('|') || '-'; if (r.wait.dataset.key === key) return; const held = r.wait.contains(document.activeElement); r.wait.dataset.key = key; r.wait.textContent = ''; if (!l.length) { r.wait.append(el('p', '', 'Nothing here waits for you')); if (held) V.area?.name.focus({ preventScroll: true }); return; }
    b = button('ar-ask', '', () => l[0].open(), glow('Waiting for you'), el('span', 'ar-what', l.length > 1 ? `${l.length} things` : l[0].name)); r.wait.append(b); if (l.length > 1) r.wait.append(menu(b, l.map((n) => [el('span', '', n.name), n.open]))); if (held) b.focus({ preventScroll: true });
  },

  /* ════ Older pictures, in the same place ════ There can be hundreds: a part at a time, as the end comes near. The list
     holds still while it is open; what folds in meanwhile is there the next time. */
  unfold(push) {
    const A = V.area; if (A.older) return; const l = this.facts(A.id).older; if (!l.length) return; if (push && base()) history.pushState({ pm: 'older' }, '', location.href); const grid = el('div', 'ar-grid ar-all'), end = el('div', 'ar-end'), e = el('div', 'room ar-olds', el('div', 'ar-in', el('p', 'ar-hint', `${l.length} ${l.length > 1 ? 'pictures' : 'picture'}, newest first. They fold away when something newer takes their place.`), grid, end)); let n = 0;
    const more = () => { for (const id of l.slice(n, n + CHUNK)) { const p = album().get(id); if (!p) continue; const f = el('span', 'frame'), b = button('slot ar-pic', `${p.name}. ${ago(p.t)}. See it full screen`, () => this.see(l, id, f), f, el('span', 'ar-cap', el('b', '', p.name), el('small', '', ago(p.t)))); b.dataset.pic = b.pic = id; b.frame = f; picture(f, p, { first: 1, lazy: 1 }); grid.append(b); } n += CHUNK; end.hidden = n >= l.length; this.chips(grid); };
    more(); A.older = { e, stop: null }; A.stage.append(e); A.room.e.inert = true; if (!end.hidden) { if (typeof IntersectionObserver === 'undefined') while (n < l.length) more(); else { const w = new IntersectionObserver((x) => { if (!x.some((y) => y.isIntersecting)) return; more(); w.unobserve(end); if (!end.hidden) w.observe(end); }, { root: e, rootMargin: '600px' }); w.observe(end); A.older.stop = () => w.disconnect(); } }
    go(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); this.title(); A.name.focus({ preventScroll: true }); say(`Older pictures: ${l.length}`);
  },
  fold() { const A = V.area, { e, stop } = A.older; stop?.(); A.older = null; e.remove(); A.room.e.inert = false; this.title(); if (!A.room.none) A.room.fold.focus({ preventScroll: true }); },

  /* The dashboard's own full-screen viewer, with the other pictures one step away. */
  see(ids, id, from) { const by = album(), l = ids.map((x) => by.get(x)).filter(Boolean); V.opts.onOpen?.({ list: l.map((p) => ({ id: p.id, title: p.name, src: p.large || p.small })), index: Math.max(0, l.findIndex((p) => p.id === id)), from: from.closest('button') }); },

  /* ════ News, and the connection ════ */
  update() {
    const A = V.area; if (Story.now?.of?.main && !$('.pm-go', V.ui.story) && this.has(Story.now.of.id)) Story.draw(); // a map stored before areas existed has just got them
    if (!A) return this.sync(); if (!this.has(A.id)) return areas().length ? this.out() : undefined; this.title(); this.paint(); this.note(); },
  note() {
    const A = V.area; if (!A) return; const t = V.offline ? `Offline. This is how it was at ${new Date(V.m.at || V.m.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. It catches up by itself.` : V.m.problem || ''; A.note.hidden = !t; put(A.note, t);
  },
  /* The thing pressed in here opened over it, and is closed again: the keyboard goes back to it. */
  opened: null,
  refocus() { const A = V.area; if (!A) return false; const b = this.opened; (b?.isConnected ? b : A.name).focus({ preventScroll: true }); return true; },

  /* ════ Keys. True: it was for the area. ════ */
  key(k, only) {
    if (k === 'Escape') { const m = shutMenus(V.area.root); if (m) m.by.focus({ preventScroll: true }); else this.leave(); return true; }
    if (only && (k === 'ArrowRight' || k === 'ArrowLeft') && !V.area.older) { this.walk(k === 'ArrowRight' ? 1 : -1); return true; } return false;
  },

  /* ════ Zooming in on the picked subject walks in (map.js) ════ closer: how much closer this one movement went. x, y:
     where, on the map's box. from: { cam, held } as they were before it. True: it did. */
  into(closer, x, y, from) {
    const s = V.pick || (Story.now?.of?.main ? Story.now.of : null); if (V.area || !s || closer < 1.6 || !this.has(s.id)) return false; const far = (o) => { const [a, b] = toScreen(o.x, o.y); return Math.hypot(a - x, b - y); }; if (V.P.subs.some((o) => o !== s && far(o) < far(s))) return false;
    V.tween = V.glide = null; this.enter(s.id, from); V.deaf = performance.now() + 400; return true;
  },
};

/* Red words that glow until dealt with. */
const glow = (t) => { const e = el('span', 'ar-red', t); e.dataset.n = t; return e; };
/* A frame is a button with a name of its own, which has to say what the chip on it says. */
function spoken(s, t) { const l = (s.getAttribute('aria-label') || '').split(' Your note: ')[0], full = t ? `${l} Your note: ${t}.` : l; if (s.getAttribute('aria-label') !== full) s.setAttribute('aria-label', full); }
/* A short list that opens under its button, over what is there. rows: [what it shows, what a press does]. */
function menu(b, rows) {
  const more = el('div', 'ar-more plate', ...rows.map(([what, f]) => button('to', '', () => { more.hidden = true; b.setAttribute('aria-expanded', 'false'); f(); }, what))); more.hidden = true; more.by = b;
  b.setAttribute('aria-expanded', 'false'); b.onclick = () => { more.hidden = !more.hidden; b.setAttribute('aria-expanded', !more.hidden); }; return more;
}
/* but: the place a press was in, whose own button sees to its list. Gives the list that was open. */
function shutMenus(root, but) { let was = null; for (const m of $$('.pm-ar-more', root)) if (!m.hidden && !but?.contains(m)) { m.hidden = true; m.by.setAttribute('aria-expanded', 'false'); was = m; } return was; }

/* A picture in its frame: the small copy first, the large one over it only where it is shown large. A newer picture fades
   in over the old one, which stays until the new one is there, so a frame is never empty in between. */
function picture(f, p, { large, first, lazy } = {}) {
  const key = p ? `${p.id}|${p.t || 0}` : '', src = p && (p.small || p.large); if (f.dataset.key === key && !(f.lost && f.lost !== src)) return; f.dataset.key = key; f.lost = null; f.classList.remove('pm-ar-lost'); const old = $$('img', f); if (!src) { for (const i of old) i.remove(); if (p) f.classList.add('pm-ar-lost'); return; }
  const i = new Image(), mine = () => f.dataset.key === key, fresh = !first && !lazy; i.alt = ''; i.draggable = false; i.decoding = 'async'; if (lazy) i.loading = 'lazy'; if (fresh) i.className = 'pm-ar-coming';
  i.onload = () => {
    i.onload = null; if (!mine()) return i.remove(); i.className = ''; const done = () => { for (const x of old) x.remove(); }; if (fresh) after(go(i, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' }), done); else done();
    if (large && p.large && p.large !== src) { const l = new Image(); l.onload = () => { if (mine()) i.src = l.src; }; l.src = p.large; }
  };
  // A signed address runs out. The next answer brings a new one, and then the picture is asked for again.
  i.onerror = () => { i.remove(); if (!mine()) return; for (const x of old) x.remove(); f.lost = src; f.classList.add('pm-ar-lost'); };
  i.src = src; f.append(i);
}

/* ════ Hands ════ One finger sideways walks on, two fingers together walk out. Up and down stays the page's own scroll. */
function hands(root) {
  const { signal } = V.off, on = (t, f, o = {}) => root.addEventListener(t, f, { signal, ...o }), F = new Map(); let wide = 0, s = 0, dx = 0, used = false, ate = false, roll = 0, rolled = 0; const lift = (t) => { V.area.stage.style.transform = t; };
  on('pointerdown', (e) => { if (e.pointerType === 'mouse') return; F.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); if (F.size === 1) { dx = 0; used = false; } if (F.size === 2) { const [a, b] = [...F.values()], r = root.getBoundingClientRect(); wide = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])); used = true; dx = 0; if (V.area?.root === root) V.area.stage.style.transformOrigin = `${(a[0] + b[0]) / 2 - r.left}px ${(a[1] + b[1]) / 2 - r.top}px`; } });
  on('pointermove', (e) => {
    const p = F.get(e.pointerId); if (!p || V.area?.root !== root) return; p[0] = e.clientX; p[1] = e.clientY; if (F.size === 2) { const [a, b] = [...F.values()]; s = clamp(Math.hypot(a[0] - b[0], a[1] - b[1]) / wide, 0.6, 1.06); return lift(`scale(${s})`); }
    if (used || V.area.older) return; const x = p[0] - p[2], y = p[1] - p[3]; if (dx || (Math.abs(x) > 12 && Math.abs(x) > Math.abs(y) * 1.4)) { dx = x || 0.01; lift(`translateX(${Area.beside(x < 0 ? 1 : -1) ? x : x * 0.25}px)`); }
  });
  const up = (e) => {
    if (!F.delete(e.pointerId) || F.size) return; const was = [s, dx]; s = dx = 0; if (V.area?.root !== root || (!was[0] && !was[1])) return; lift(''); ate = true; setTimeout(() => { ate = false; }, 60); const back = (t) => go(V.area.stage, [{ transform: t }, { transform: 'none' }], { duration: 220 });
    if (was[0]) { if (was[0] < 0.82) Area.leave(); else back(`scale(${was[0]})`); } else if (e.type !== 'pointercancel' && Math.abs(was[1]) > 64) Area.walk(was[1] < 0 ? 1 : -1, was[1]); else back(`translateX(${was[1]}px)`);
  };
  on('pointerup', up); on('pointercancel', up); on('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  on('click', (e) => { if (ate) { e.preventDefault(); e.stopPropagation(); return; } const b = e.target.closest?.('button'); if (b) Area.opened = b; shutMenus(root, e.target.closest?.('.pm-ar-wait, .pm-ar-mine')); }, { capture: true });
  // Pinching a trackpad arrives as a wheel with Ctrl. The rest of the movement that led in here is not for this page.
  on('wheel', (e) => { const now = performance.now(); if (now < (V.deaf || 0)) { V.deaf = now + 150; return e.preventDefault(); } if (!e.ctrlKey) return; e.preventDefault(); if (now - rolled > 400 || Math.sign(e.deltaY) !== Math.sign(roll)) roll = 0; rolled = now; roll += e.deltaY; if (roll > 40 && V.area?.root === root) { roll = 0; Area.leave(); } }, { passive: false });
}
