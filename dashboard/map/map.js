// The project map: one project seen whole, on one canvas (C-58; atelier/briefs/r8-map-build.md, piece 2; rulings R-27 to
// R-30). It draws the answer of GET /api/map/<alias> (lib/project-map.mjs) and knows nothing else about the project.
//
// ── How the dashboard mounts it (piece 3) ──
//   <link rel="stylesheet" href="map/map.css"> in index.html, then, when the Map tab opens:
//     const map = await import('./map/map.js');
//     map.mount(element, { load, frame, onTalk, onOpen });
//   element        an empty box with a height of its own (the tab's whole room). The map fills it and never makes the page
//                  scroll. One map at a time: mounting again leaves the old one first.
//   load({ v })    -> Promise of the endpoint's answer; { v, same: true } is fine too. Asked for on opening, while the
//                  first map is being made (every 3 s), on "Try again" and when the device's connection comes or goes. If
//                  it fails, the map says it can't be reached, keeps what it has, and asks again by itself after 3, 6 and
//                  12 s and then every 15 s, until an answer comes or the tab is left. It should fail, not hang.
//   frame          { top, right, bottom, left } in px, or a function giving it: how far the dashboard's own bars lie over
//                  the element's edges. The map keeps its controls and its first view out of there. Leave out for none.
//   onTalk({ id, kind, name, picture })     "Talk about this". picture is { id, title, src } or null. Nothing is sent.
//   onOpen({ list: [{ id, title, src }], index, from })     show a picture in the dashboard's full-screen viewer. from is
//                  the element it grows from, or null. It fits Talk's cover(list, index, from).
//   map.update(answer)            a later answer, whole: new states, words and things come in where they belong and
//                  nothing else moves. { offline: true } or { offline: false } changes only the notice. While it is
//                  up the map asks by itself, as after a failed ask, so what the notice promises is true.
//   map.notes(list)               the owner's notes on pictures, whenever they change. onOpen then also gets note: the id
//                  of the one to open at once, or undefined.
//   One subject, stood in, is area.js. It keeps its place in the address by itself (#/p/<project>/map/<subject>).
//   map.unmount()  when the tab is left: every listener, timer and picture goes.
//
// ── Two views, one map ──
//   Full (shown first): everything on the table. Point: its picture pops up and its links light up. Pick: what happened to
//   it opens beside the map, in order. Pick it again: it opens large. Simple: subjects first, a subject's things come out
//   when it is picked. The choice is remembered on the device. full.js and simple.js draw, story.js tells, sheet.js opens
//   and lists, things.js turns the answer into things. This file is the camera, the hands, the keys and the search.
//
// Nothing moves by itself: places come from the answer, and only the owner's own hand, a pick, a search or leaving one
// moves the camera. Leaving brings back exactly the view there was, unless they moved the map themselves meanwhile.
import { V, $, $$, el, svg, ICON, KIND, calm, clamp, clip, count, need, say, target, toScreen, toMap, windowMark, photo, upper, role } from './base.js';
import { build, merge, reseat, stateOf, isFresh, isLive, look, about, find, hushed } from './things.js';
import { Full, team, moved, spread, wipe, fade as fadeFull, day26 } from './full.js';
import { Simple, Room, fade as fadeSimple } from './simple.js';
import { Story } from './story.js';
import { open, close, enlarge, lists, openList, shutList } from './sheet.js';
import { Area } from './area.js';

const REMEMBER = 'atelier.map.view', full = () => V.view === 'full', asking = () => !!(V.query || V.group);

/* ════ Opening and leaving ════ */
export function mount(element, opts = {}) {
  unmount(); const root = el('div', 'map'), off = new AbortController();
  Object.assign(V, {
    root, opts, off, m: null, P: null, views: {}, view: remembered(), images: new Map(), cam: { x: 0, y: 0, k: 1 }, w: 0, h: 0, dpr: 1, phone: false, near: 9, col: {}, lines: [], lineIn: 0, focus: null, trail: null, hover: null, sel: null, pick: null,
    query: '', hits: [], group: null, kept: null, spent: null, held: null, tween: null, glide: null, fingers: new Map(), moving: false, zooming: false, touch: matchMedia('(pointer: coarse)').matches, opened: null, path: [], peek: null, pops: [], marks: new Map(), stands: {}, time: 0, offline: false, failed: false, misses: 0, ask: null, asked: false, frame, dt: 16, last: 0, settled: false, spreadKey: '',
    area: null, album: null, notes: [], quiet: new Set(), backing: false, wants: null, minute: 0, deaf: 0, closer: null,
  });
  Room.reset(); Story.now = Story.at = null; page(root); element.append(root); colours(); size(); listen(off.signal); state(); refresh();
}
/* The ids of the tasks that have gone quiet: the dashboard knows from the live status, the stored map can't. Only
   states and words change: nothing is placed, moved or loaded again. */
export function quiet(ids) {
  if (!V.root) return; const next = new Set(ids), key = (s) => String([...s].sort()); if (key(next) === key(V.quiet)) return;
  V.quiet = next; if (!V.m || !V.P) return;
  for (const P of Object.values(V.views)) for (const o of P.all) if (o.state) o.state = hushed(o.id, o.n.state);
  // A group lit from the foot keeps to what its name says.
  if (V.group?.key.startsWith('s:')) { V.hits = V.P.all.filter(SIGNS.find(([c]) => 's:' + c === V.group.key)[1]); if (!V.hits.length) goOut(); }
  team(); Story.renew(); light(); Area.paint(); status(); Full.spare();
  if (V.opened) { const e = $('.pm-about', V.ui.sheet); if (e) e.textContent = `${about(V.opened)}.`; }
  if (V.peek && !V.peek.o.main && V.peek.o.kind !== 'piece') { const e = $('.pm-cap small', V.peek.e); if (e) e.textContent = about(V.peek.o); }
  need();
}
/* A lit sign whose last thing changed state goes out where it is. Nobody touched the page, so unlike clear() it moves no
   camera and closes nothing; the view from before the sign is kept, for the owner's own Escape. */
function goOut() {
  const on = V.ui.found.contains(document.activeElement) || document.activeElement?.dataset.key === V.group.key;
  V.spent = V.kept; V.kept = null; V.group = null; V.ui.found.hidden = true; clearTimeout(V.popTimer); wipe(); if (on) V.ui.box.focus({ preventScroll: true });
}
/* The owner's notes on pictures (notes.js), whole. They are shown only in an area; the map itself stays as it is. */
export function notes(l) { if (!V.root) return; V.notes = l; if (V.m) Area.paint(); }
export function unmount() {
  if (!V.root) return; V.off.abort(); V.watch?.disconnect(); V.themes?.disconnect(); cancelAnimationFrame(V.raf); for (const t of ['peekTimer', 'askTimer', 'popTimer', 'spare', 'sharp', 'again', 'slow', 'tick', 'minute']) clearTimeout(V[t]); clearInterval(V.tick);
  for (const i of V.images?.values() || []) i.onload = i.onerror = null; V.root.remove(); for (const k of Object.keys(V)) delete V[k];
}
function remembered() { try { return localStorage.getItem(REMEMBER) === 'simple' ? 'simple' : 'full'; } catch { return 'full'; } }

async function refresh() {
  clearTimeout(V.again); clearTimeout(V.slow); if (!V.opts.load) return; if (!V.m && !V.offline) V.slow = setTimeout(() => state('wait'), 300);
  const ask = (V.ask = {}); let m = null; try { m = await V.opts.load({ v: V.m?.v }); } catch { /* said on the map: see below */ }
  if (V.ask !== ask) return; clearTimeout(V.slow); if (m?.nodes || m?.same) return update(m); V.failed = true; lost(); // left, or a newer answer or ask came first: that one counts
}
/* Atelier can't be reached. The screen promises to catch up by itself, and the browser says "online" only when the device
   lost its own network, not when Atelier restarted: so keep asking, calmly, until an answer comes. The notice is drawn
   once, not on every try, so that "Try again" keeps the keyboard. */
function lost() {
  if (!V.offline) { V.offline = true; state(); status(); }
  clearTimeout(V.again); V.again = setTimeout(refresh, Math.min(15000, 3000 * 2 ** V.misses++));
}
const reached = () => { V.offline = V.failed = false; V.misses = 0; clearTimeout(V.again); };

/* A later answer. Places, sizes and layers of what stands are kept (things.js); the camera, the story and what you have
   open stay as they are. */
export function update(m) {
  if (!V.root || !m) return; if (!m.nodes && !m.same) { if (m.offline && !V.offline) lost(); else if (m.offline === false && V.offline) { V.offline = false; V.misses = 0; state(); status(); refresh(); } return; }
  if (m.same && !V.m) return; reached(); if (m.same) return status(); V.ask = null; clearTimeout(V.slow); if (m.building && !m.nodes.length) V.again = setTimeout(refresh, 3000);
  if (!m.nodes.some((n) => n.main)) { V.empty = m; if (V.m) V.m = { ...V.m, problem: m.problem }; state(); return status(); }
  V.empty = null; const first = !V.m; V.m = m; if (first) { state(); begin(V.view); Area.sync(); if (V.pressed && (!document.activeElement || document.activeElement === document.body)) V.ui.box.focus({ preventScroll: true }); V.pressed = false; return; }
  for (const P of Object.values(V.views)) merge(P, m); const { P } = V, here = (o) => o && P.by[o.id] === o;
  V.hits = V.hits.filter(here); for (const k of ['hover', 'sel', 'pick']) if (V[k] && !here(V[k])) V[k] = null; if (P.view === 'simple' && !V.pick && Story.now?.of?.main && !here(Story.now.of)) Story.hide(); if (V.peek && !here(V.peek.o)) unpeek(); for (const p of V.pops) if (!here(p.o)) p.e.remove(); V.pops = V.pops.filter((p) => here(p.o));
  if (full()) { Full.setup(P); team(); Full.spare(); } else Room.arrive(P.fresh);
  Story.renew(); light(); if (!V.ui.list.hidden) { const y = V.ui.list.scrollTop, f = document.activeElement?.dataset.id; lists(); V.ui.list.scrollTop = y; if (f) $$('.pm-to', V.ui.list).find((b) => b.dataset.id === f)?.focus({ preventScroll: true }); }
  Area.update(); status(); label(); need();
}

function begin(view) {
  V.view = view; V.root.dataset.view = view; for (const b of $$('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === view); colours(); V.P = V.views[view] ||= build(V.m, view); reseat(V.P); if (full()) Full.setup(V.P);
  V.near = view === 'simple' ? home().k * 1.7 : 9; V.arrived = null; if (V.P.cam) Object.assign(V.cam, V.P.cam); else arrive(); V.ui.play.hidden = !full(); light(); status(); team(); label(); Full.spare(); need();
}
/* The other view, with its own camera as you left it. A search goes along. */
function change(view) {
  if (view === V.view) return; try { localStorage.setItem(REMEMBER, view); } catch { /* private window: it just isn't remembered */ }
  if (!V.m) { V.view = view; V.root.dataset.view = view; for (const b of $$('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === view); return; }
  const { query } = V, cam = V.kept || V.held || target(); if (V.time || !V.ui.replay.hidden) replay(false); if (!V.ui.list.hidden) shutList(); quietly(); Story.hide(); Room.clear(); unpeek(); wipe(); Object.assign(V, { pick: null, sel: null, hover: null, kept: null, held: null, tween: null, glide: null, lines: [] }); V.P.cam = { ...cam }; begin(view);
  if (query) { V.ui.q.value = query; search(query); } if (!calm()) V.ui.box.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' }); say(view === 'full' ? 'Full map' : 'Simple map');
}
const label = () => V.ui.box.setAttribute('aria-label', `Map of ${V.m.name}: ${V.P.subs.length} subjects, ${V.P.all.length - V.P.subs.length} things. Arrow keys walk it, Enter picks, slash searches.`);

/* ════ The page around the canvas ════ */
function page(root) {
  const btn = (cls, icon, name, f, text) => { const b = el('button', `btn ${cls}`, icon && svg(ICON[icon]), text && el('span', '', text)); b.type = 'button'; if (name) b.setAttribute('aria-label', name); b.onclick = f; return b; }, group = (cls, name, ...kids) => { const d = el('div', cls, ...kids); if (name) { d.setAttribute('role', 'group'); d.setAttribute('aria-label', name); } return d; };
  const box = el('canvas', 'canvas'), q = el('input'), ui = (V.ui = { box, q, crew: el('div', 'over'), air: el('div', 'over air'), say: el('div', 'sr'), state: el('div', 'state'), status: el('div', 'status plate'), why: el('div', 'why plate') }); V.g = box.getContext('2d'); box.tabIndex = 0; box.setAttribute('role', 'application'); box.setAttribute('aria-label', 'Project map');
  Object.assign(q, { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Search this map' }); for (const [k, v] of [['inputmode', 'search'], ['enterkeyhint', 'search'], ['autocapitalize', 'off'], ['aria-label', 'Search this map']]) q.setAttribute(k, v);
  const views = group('seg plate', 'How much to show', ...['full', 'simple'].map((v) => { const b = btn('', null, null, () => change(v), upper(v)); b.dataset.v = v; b.setAttribute('aria-pressed', v === V.view); return b; })); root.dataset.view = V.view;
  ui.clear = btn('clear', 'x', 'Clear the search', () => { clear(); q.focus(); if (!ui.list.hidden) lists(); }); ui.clear.hidden = true;
  const search_ = el('div', 'find plate', svg(ICON.find), q, ui.clear); search_.setAttribute('role', 'search');
  ui.top = el('header', 'bar top', views, el('div', 'grow'), search_, btn('plate lst', 'list', 'Everything as a list', () => (ui.list.hidden ? openList() : shutList()), 'List'), el('div', 'grow'));
  ui.found = el('div', 'found', el('div', 'plate', el('p'), btn('step-by', 'back', 'Previous', () => stepBy(-1)), btn('step-by', 'next', 'Next', () => stepBy(1)), btn('order', null, null, order, 'In order'), btn('undo', null, 'Clear the search', clear, 'Clear'))); ui.found.hidden = true;
  ui.play = btn('plate play', 'play', 'Replay the last day', () => replay(true), 'Replay');
  ui.low = el('footer', 'bar low', ui.status, el('div', 'grow'), ui.play, btn('plate told-it', 'told', 'What happened', tell, 'What happened'), group('seg plate', 'Closer or further away', btn('zoom', 'minus', 'Further away', () => { zoom(1 / 1.5, V.w / 2, V.h / 2, 1); byHand(); }), btn('zoom', 'plus', 'Closer', () => { zoom(1.5, V.w / 2, V.h / 2, 1); byHand(); }), btn('all', 'whole', 'The whole map', wholeMap)));
  ui.why.hidden = true; ui.why.setAttribute('role', 'status');
  const time = el('input'); Object.assign(time, { type: 'range', min: 0, value: 0 }); time.setAttribute('aria-label', 'Time'); time.oninput = () => { run(false); moment(+time.value); }; ui.time = time; ui.pause = btn('pause', null, 'Pause', () => run(!V.tick)); ui.where = btn('where', null, null, null, 'Show me'); ui.where.hidden = true;
  ui.replay = el('div', 'replay plate', ui.pause, el('div', 'when', el('b'), el('p')), ui.where, time, btn('stop', null, null, () => replay(false), 'Back to now')); ui.replay.hidden = true;
  ui.story = el('aside', 'story', el('header'), el('ol')); ui.story.hidden = true; ui.story.setAttribute('aria-label', 'What happened, in order'); $('ol', ui.story).addEventListener('scroll', () => Story.passing(), { passive: true, signal: V.off.signal });
  const inner = el('div', 'sheet'); inner.setAttribute('role', 'dialog'); inner.setAttribute('aria-modal', 'true'); ui.sheet = el('div', 'open', inner); ui.sheet.hidden = true; ui.sheet.onclick = (e) => e.target === ui.sheet && close();
  ui.list = el('aside', 'list', el('div', 'head', el('h2', '', 'Everything here'), btn('listx', null, null, shutList, 'Close')), group('kinds', 'Light up on the map'), el('div', 'listed')); ui.list.hidden = true; ui.list.setAttribute('aria-label', 'Everything on the map'); $('.pm-listed', ui.list).onclick = (e) => { const b = e.target.closest('.pm-to'); if (!b) return; const o = V.P.by[b.dataset.id]; if (!o) return; shutList(); show(o); };
  ui.say.setAttribute('aria-live', 'polite'); q.oninput = () => { clearTimeout(V.askTimer); ui.clear.hidden = !q.value; V.askTimer = setTimeout(() => { if (!V.P) return; search(q.value); if (!ui.list.hidden) lists(); }, 110); };
  root.append(box, ui.crew, ui.top, ui.found, ui.low, ui.why, ui.replay, ui.story, ui.air, ui.state, ui.sheet, ui.list, ui.say);
}

/* What stands in the map's place while there is nothing to draw. Over a map that is there, it says nothing: that goes in
   the bar at the foot, which hides nothing. */
function state(as) {
  const s = V.ui.state, m = V.empty; V.root.classList.toggle('pm-bare', !V.m); s.hidden = !!V.m; if (V.m) return; s.textContent = ''; let title = '', line = '', again = false;
  if (V.failed || V.offline) [title, line, again] = ['The map can’t be reached', 'Your device isn’t connected to Atelier right now. The map opens by itself when it is.', true]; else if (as === 'wait') title = 'Opening the map';
  else if (m?.building) [title, line] = ['Making the first map', 'Atelier is reading this project’s ideas, decisions, work and pictures. It takes about a minute, and the map appears here by itself.'];
  else if (m?.problem) [title, line, again] = ['No map yet', m.problem, true]; else if (m) [title, line] = ['Nothing to show yet', 'Ideas, decisions and work appear here as soon as this project has some.']; else return;
  s.append(el('h2', '', title), el('p', '', line)); if (again) { const b = el('button', 'btn plate', 'Try again'); b.type = 'button'; b.onclick = () => { reached(); V.empty = null; V.pressed = true; state('wait'); refresh(); }; s.append(b); }
  if (V.pressed && again) { V.pressed = false; if (!document.activeElement || document.activeElement === document.body) $('button', s).focus({ preventScroll: true }); } // pressing it took the button away: the keyboard gets the new one
}
/* The signs in the bar at the foot: [mark, which things, its words, what the lit group is called]. */
const SIGNS = [['s', (o) => o.state === 'stuck', 'stuck', 'Stuck'], ['w', (o) => ['working', 'review'].includes(o.state), 'working', 'Working now'], ['q', (o) => o.state === 'quiet', 'gone quiet', 'Gone quiet'], ['d', (o) => isFresh(o), 'finished today', 'Finished in the last day']];
/* Who is stuck, at work, gone quiet, just finished: each one lights its things. When the map may be old, it says that instead. */
function status() {
  Area.note(); const s = V.ui.status, { P } = V; if (!P || !V.m) { s.hidden = true; return; } s.hidden = false; const held = s.contains(document.activeElement) && document.activeElement.dataset.key; s.textContent = '';
  const b = (cls, icon, text, name, f, key) => { const x = el('button', 'btn', el('span', `sign ${cls}`, icon), text); x.type = 'button'; if (name) x.setAttribute('aria-label', name); if (key) { x.dataset.key = key; x.setAttribute('aria-pressed', V.group?.key === key); } x.onclick = f; s.append(x); return x; };
  const old = V.offline ? ['Offline', `You are offline. This is the map as it was at ${new Date(V.m.at || V.m.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. It catches up by itself when the connection is back.`] : V.m.problem ? [V.phone ? 'Old' : 'Not up to date', V.m.problem] : null; if (!old) V.ui.why.hidden = true; else { V.ui.why.textContent = old[1]; const x = b('o', svg(ICON.off), old[0], null, () => { V.ui.why.hidden = !V.ui.why.hidden; x.setAttribute('aria-expanded', !V.ui.why.hidden); }); x.setAttribute('aria-expanded', !V.ui.why.hidden); }
  // A phone holds three of these. What is finished makes way: beside the old-map sign, or when stuck, working and gone quiet all show.
  const crowded = V.phone && (old || SIGNS.slice(0, 3).every(([, f]) => P.all.some(f)));
  if (!V.offline) for (const [c, f, text, long] of SIGNS) {
    const l = P.all.filter(f); if (!l.length || (crowded && c === 'd')) continue; const word = V.phone ? (V.w < 375 ? '' : text.split(' ')[c === 'q' ? 1 : 0]) : text; b(c, c === 'd' ? svg(ICON.tick) : windowMark(), el('span', '', `${l.length}`, word && el('span', 'word', ` ${word}`)), `${l.length} ${text}`, () => gather(long, l, 's:' + c), 's:' + c);
  }
  if (!s.children.length) s.append(el('span', 'btn quiet', V.phone ? 'Nobody at work' : 'Nobody is working right now')); if (held) $(`[data-key="${held}"]`, s)?.focus({ preventScroll: true }); fitLow();
}
/* The bar at the foot keeps clear of the story, and beside an open conversation little room is left for it. It gives up
   what it can spare, a step at a time, until the rest fits: 1 the words of Replay and What happened, 2 those two, 3 the
   words after the numbers, 4 the zoom buttons. Measured, because what stands there changes with the project. A phone has
   its own rules. */
function fitLow() {
  const { low, story, box } = V.ui, on = document.activeElement; delete low.dataset.tight; if (V.phone) return;
  for (let n = 1; n < 5 && low.scrollWidth > low.clientWidth; n++) low.dataset.tight = '1 2 3 4'.slice(0, n * 2 - 1);
  if (low.dataset.tight && low.contains(on) && !on.offsetParent) (story.hidden ? box : $('h2', story)).focus({ preventScroll: true }); // the pressed button made way
}

function colours() {
  const c = getComputedStyle(V.root), v = (n) => c.getPropertyValue(n).trim(), names = { board: '--pm-board', mat: '--pm-mat', matOn: '--pm-mat-on', chalk: '--text', chalk2: '--pm-chalk-2', pencil: '--pm-pencil', active: '--active', needs: '--needs', done: '--done', ring: '--focus-ring', paper: '--pm-paper', paperInk: '--pm-paper-ink', fold: '--pm-paper-fold', edge: '--pm-paper-edge', old: '--pm-old', oldInk: '--pm-old-ink', foldOld: '--pm-old-fold', sign: '--pm-sign', signEdge: '--pm-sign-edge', bubble: '--pm-bubble', bubbleInk: '--pm-bubble-ink', sheet: '--pm-sheet', sheetInk: '--pm-sheet-ink', line: '--pm-sheet-line', photo: '--pm-photo-edge', tag: '--pm-tag', tape: '--pm-tape', sans: '--font-sans', serif: '--font-display', hand: '--pm-hand' };
  for (const [k, n] of Object.entries(names)) V.col[k] = v(n);
  const s = (V.shade = document.createElement('canvas')); s.width = s.height = 96; const q = s.getContext('2d'); q.filter = 'blur(9px)'; q.fillStyle = v('--pm-shadow'); q.fillRect(16, 16, 64, 64); for (const P of Object.values(V.views)) for (const o of P.all) o.still = null;
}
function size() { const { box } = V.ui; V.dpr = Math.min(2, devicePixelRatio || 1); V.w = V.root.clientWidth; V.h = V.root.clientHeight; V.phone = V.w < 768; box.width = V.w * V.dpr; box.height = V.h * V.dpr; V.root.classList.toggle('pm-phone', V.phone); V.root.classList.toggle('pm-wide', V.w >= 1200); V.root.style.setProperty('--pm-h', V.h + 'px'); const f = bars(); for (const k of ['top', 'right', 'bottom', 'left']) V.root.style.setProperty('--pm-' + k, f[k] + 'px'); need(); }
const bars = () => { const f = typeof V.opts.frame === 'function' ? V.opts.frame() : V.opts.frame; return { top: 0, right: 0, bottom: 0, left: 0, ...f }; };

/* ════ The camera ════ */
const panel = () => (V.w >= 1200 ? 392 : 340);
/* What lies over the map's edges: the bars, the line a search adds, the story or the list. */
export function pad(told = !!Story.now) {
  const said = asking() ? 50 : 0, f = bars(), c = V.root.classList; let p;
  if (V.phone) p = [66 + said, 10, told ? (full() && c.contains('pm-peek') ? 196 : Math.round((V.h - f.bottom) * 0.5) + 6) : 66, 10];
  else { const right = told || !V.ui.list.hidden ? panel() + 26 : 0; p = full() ? [68 + said, right || 30, 76, 30] : [66 + (said ? 46 : 0), right || 16, told ? 16 : 62, 16]; }
  return [p[0] + f.top, p[1] + f.right, p[2] + f.bottom, p[3] + f.left];
}
function bounds(l) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const o of l) { const m = o.main && o.mat ? o.mat : o; a = Math.min(a, m.x - m.w / 2); b = Math.min(b, m.y - m.h / 2); c = Math.max(c, m.x + m.w / 2); d = Math.max(d, m.y + m.h / 2); } return [a, b, c, d]; }
export function fit(l, most = 1.5, p = pad()) { const [a, b, c, d] = bounds(l), [t, r, e, q] = p, k = clamp(Math.min((V.w - q - r) / (c - a), (V.h - t - e) / (d - b)), 0.04, most); return { k, x: (a + c) / 2 + (r - q) / 2 / k, y: (b + d) / 2 + (e - t) / 2 / k }; }
/* The whole map in the free part of the screen, as if nothing were open over it. */
export const whole = () => (full() ? fit(V.P.all, 1.5, pad(false)) : fit(V.P.subs, 1.6, pad(false)));
/* The view you arrive at. On a phone Full opens on the part that holds what is stuck or at work, as large as fits the
   height: of all the views that hold it, the one with the most in it, never half of an empty screen. */
function home() {
  const all = whole(); if (!full() || !V.phone) return all; const { P } = V, [a0, c, d0, f] = bounds(P.all), [t, r, e, l] = pad(false), k = Math.min(all.k * 2.6, (V.h - t - e) / (f - c)), b = busy()[0] || P.subs[0], a = a0 - 44 / k, d = d0 + 44 / k, hw = (V.w - l - r) / 2 / k, hh = (V.h - t - e) / 2 / k, mid = (v, lo, hi, q) => (hi - lo < q * 2 ? (lo + hi) / 2 : clamp(v, lo + q, hi - q)); let x = mid(b.x, a, d, hw), most = -1;
  for (let i = -12; i <= 12; i++) { const q = mid(b.x + (i / 12) * (hw - 96 / k), a, d, hw), n = P.all.filter((o) => Math.abs(o.x - q) < hw).length - Math.abs(i) * 0.1; if (n > most) { most = n; x = q; } } return { k, x, y: mid(b.y, c, f, hh) + (e - t) / 2 / k };
}
/* Until you touch it, the view follows the box it sits in, which may only get its size after opening. */
const arrive = () => { Object.assign(V.cam, home()); V.arrived = { ...V.cam }; };
const limits = () => { const { k } = whole(); return full() ? [k * 0.75, 2.6] : [k * 0.8, 9]; }, ease = (t) => 1 - Math.pow(1 - t, 3.4), here = () => ({ ...target() });
export function fly(to, ms = full() ? 620 : 520) { V.glide = null; if (calm() || !ms) { Object.assign(V.cam, to); V.tween = null; moved(); need(); return; } V.tween = { from: { ...V.cam }, to: { ...to }, t: 0, ms }; need(); }
function zoom(f, x = V.w / 2, y = V.h / 2, soft) { const [lo, hi] = limits(), base = soft ? target() : V.cam, k = clamp(base.k * f, lo, hi), mx = (x - V.w / 2) / base.k + base.x, my = (y - V.h / 2) / base.k + base.y, to = { k, x: mx - (x - V.w / 2) / k, y: my - (y - V.h / 2) / k }; if (soft) fly(to, 250); else { V.tween = null; Object.assign(V.cam, to); moved(); need(); } }
/* They moved the map themselves while a story was open in Full: that is now the view they chose, so leaving keeps it. */
const byHand = () => { V.spent = null; if (full() && !asking()) V.held = null; };
/* Slide only if the thing isn't on the free part of the screen, and only as far as needed. */
export function keep(o) {
  const cam = target(), simple = !full(), w = o.main && simple ? (o.half?.[0] || 60) * 2 : o.w * cam.k, h = o.main && simple ? (o.half?.[1] || 30) * 2 : o.h * cam.k, [t, r, b, l] = pad(), sx = (o.x - cam.x) * cam.k + V.w / 2 + (simple && o.ax ? o.ax : 0), sy = (o.y - cam.y) * cam.k + V.h / 2 + (simple && o.ay ? o.ay : 0), least = simple && !o.main ? [66, 40] : [0, 0], hw = Math.min((V.w - l - r) / 2 - 4, Math.max(w / 2, least[0]) + 14), hh = Math.min((V.h - t - b) / 2 - 4, Math.max(h / 2, least[1]) + 12), x = clamp(sx, l + hw, V.w - r - hw), y = clamp(sy, t + hh, V.h - b - hh);
  if (Math.abs(x - sx) + Math.abs(y - sy) <= 1) return; if (full() && Story.now) V.held ||= here(); fly({ k: cam.k, x: cam.x + (sx - x) / cam.k, y: cam.y + (sy - y) / cam.k }, 320);
}
function wholeMap() { fly(whole()); byHand(); }

/* ════ Who is lit ════ */
const busy = () => V.P.all.filter(isLive).sort((a, b) => (stateOf(b) === 'stuck') - (stateOf(a) === 'stuck'));
export function light() {
  if (!V.P) return; const { P } = V, from = V.hover || V.sel, core = from ? [from] : asking() ? V.hits : null, set = new Set(core || []), first = V.lines[0]; V.focus = core; V.lines = []; for (const o of P.all) o.lit = set.has(o) ? 2 : 0;
  /* The story of one thing is drawn on the map too: its steps lit where they stand, and a line from each to the next in time. */
  const trail = Story.trail(); V.trail = trail && (!from || trail.includes(from)) ? trail : null; if (!full()) Room.work();
  if (V.trail) { for (const o of trail) o.lit = 2; V.focus = trail; const l = full() ? trail : Room.steps; V.lines = l.slice(1).map((o, i) => ({ a: l[i], b: o })); }
  else if (full()) { if (from) for (const [b, l] of from.near) { b.lit = Math.max(b.lit, 1); V.lines.push(l); } else if (core) for (const l of P.links) if (l.a.lit === 2 && l.b.lit === 2) V.lines.push(l); }
  else if (from && !(V.phone && !V.pick)) { // its own few strongest links; one that leads to another subject is drawn to that subject, whose things stay put away
    const ends = new Set(); for (const [b, l] of from.near) {
      if (V.lines.length >= 5) break; if ((from.main ? !b.main : b.id === from.sub) || (b.sub === from.sub && !b.main && !(V.pick ? Room.box.has(b) : b.want))) continue; // it never pulls out more things: only what is there already is tied together
      const end = b.sub === from.sub || b.want ? b : P.by[b.sub]; if ((V.pick && end.sub !== V.pick.id) || (V.phone && !end.main && !end.want) || ends.has(end) || end === from) continue; ends.add(end); end.lit = Math.max(end.lit, 1); V.lines.push({ ...l, a: l.a === from ? from : end, b: l.a === from ? end : from });
    }
  }
  if (!full()) Room.route(); if (V.lines[0]?.a !== first?.a || V.lines[0]?.b !== first?.b) V.lineIn = 0; Story.mark(from); need();
}

/* ════ Drawing ════ */
function frame(now) {
  V.asked = false; if (!V.root || !V.P || !V.w) return; const { cam, P } = V; let more = false; V.dt = Math.min(50, now - V.last || 16); V.last = now;
  if (V.tween) { const w = V.tween; w.t += V.dt / w.ms; const q = ease(Math.min(1, w.t)), { from: a, to: b } = w, k = a.k * Math.pow(b.k / a.k, q), s = Math.abs(b.k / a.k - 1) < 0.01 ? q : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k); cam.k = k; cam.x = a.x + (b.x - a.x) * s; cam.y = a.y + (b.y - a.y) * s; if (w.t >= 1) { Object.assign(cam, b); V.tween = null; } more = true; moved(); }
  if (V.glide) { const v = V.glide, f = Math.exp(-V.dt / 190); cam.x -= (v.x * V.dt) / cam.k; cam.y -= (v.y * V.dt) / cam.k; v.x *= f; v.y *= f; if (Math.hypot(v.x, v.y) < 0.02) V.glide = null; more = true; moved(); }
  if (more && V.peek) peekAt(); if (cam.k !== V.was) { V.zooming = V.was !== undefined; V.was = cam.k; clearTimeout(V.sharp); V.sharp = setTimeout(() => { V.zooming = false; need(); }, 140); }
  const aim = (o, key, want, s) => { if (Math.abs(o[key] - want) > 0.004) { o[key] += (want - o[key]) * s; more = true; } else o[key] = want; };
  (full() ? fadeFull : fadeSimple)(aim); if ((full() ? Full : Simple).draw(V.g, P)) more = true; if (more) need(); else V.settled = true;
}

/* ════ A card beside what you point at: the full words, and its picture ════ */
function pop(o) {
  const seen = o.kind === 'pic' && Math.max(o.w, o.h) * V.cam.k > (full() ? 330 : 230), pics = (o.main && !full()) || seen ? [] : look(o).slice(0, 3), tap = V.touch, p = el(tap ? 'button' : 'div', `pop${pics.length ? '' : ' plain'}${tap ? ' tap' : ''}`), width = (w) => p.style.setProperty('--w', w + 'px');
  if (pics.length) { const a = clamp(pics[0].w / pics[0].h, 0.62, 2.3), h = Math.min(V.phone ? 230 : Math.min(290, V.h * 0.42), (V.phone ? 270 : 330) / a); width(Math.max(h * a, 200)); p.style.setProperty('--h', h + 'px'); p.append(el('div', 'fan', ...pics.map((x) => photo(x, x === pics[0])))); } else width(Math.min(300, V.w - 24));
  const said = o.kind === 'said', quote = (n) => el('span', 'hand', `“${clip(o.n.words, n)}”`), c = el('div', 'cap', o.main || o.kind === 'piece' ? '' : el('small', '', about(o)), said ? quote(pics.length ? 130 : 230) : el('b', '', o.n.name));
  if (o.kind === 'rule' && o.n.said) c.append(quote(120)); else if (o.n.plain) c.append(el('p', '', clip(o.n.plain, 180))); else if (o.main || o.kind === 'doc' || o.kind === 'piece') c.append(el('p', '', o.n.line || '')); if (pics[0] && pics[0] !== o) c.append(el('small', '', `Picture: ${pics[0].n.name}`)); if (o.main && !full()) c.append(el('small', '', 'Click to see what happened')); p.append(c);
  if (tap) { const came = performance.now(); p.type = 'button'; p.onclick = () => performance.now() - came > 350 && (pics[0] === o ? enlarge(o, p) : open(o)); } return p; // the tap that brought it must not also open it
}
export function point(o, now) {
  if (o === V.hover && !now) return; V.hover = o; clearTimeout(V.peekTimer); V.ui.box.classList.toggle('pm-on', !!o); light(); if (full()) moved();
  const show_ = () => { unpeek(); if (!V.root || !o || (!full() && (V.phone || (Story.now && o === V.sel)))) return; const e = pop(o); V.ui.air.append(e); e.style.transition = 'none'; const [t, , b] = pad(), over = e.offsetHeight - (V.h - t - b); if (over > 0) { const h = parseFloat(e.style.getPropertyValue('--h')); if (h - over >= 48) e.style.setProperty('--h', h - over + 'px'); else { e.querySelector('.pm-fan')?.remove(); e.classList.add('pm-plain'); } } V.peek = { o, e, w: e.offsetWidth, h: e.offsetHeight }; peekAt(); e.getBoundingClientRect(); e.style.transition = ''; e.classList.add('pm-in'); }; // it grows out of the thing itself, never flies in from a corner
  if (now || calm()) show_(); else V.peekTimer = setTimeout(show_, o ? (o.main && !full() ? 420 : V.peek ? 45 : 90) : 60);
}
export function unpeek() { clearTimeout(V.peekTimer); if (!V.peek) return; const { e } = V.peek; e.classList.remove('pm-in'); setTimeout(() => e.remove(), 170); V.peek = null; }
function peekAt() { // beside the thing, over it only where there is no other room, always whole
  const { o, e, w, h } = V.peek, k = V.cam.k, [x, y] = full() ? toScreen(o.x, o.y) : Simple.spot(o), [hw, hh] = full() ? [Math.min(o.w * k, V.w / 1.5) / 2, Math.min(o.h * k, V.h / 1.5) / 2] : o.main ? [((o.hit?.[2] || 0) - (o.hit?.[0] || 0)) / 2, ((o.hit?.[3] || 0) - (o.hit?.[1] || 0)) / 2] : Simple.half(o), rx = hw + 16, ry = hh + 14, [t, r, b, l] = pad(), low = V.h - b - h, right = V.w - r - w;
  const tries = [[x + rx, y - h * 0.42], [x - rx - w, y - h * 0.42], [x - w / 2, y - ry - h], [x - w / 2, y + ry]], ties = full() ? V.P.all.filter((z) => z.lit && z !== o).slice(0, 40).map((z) => toScreen(z.x, z.y)) : []; if (full()) ties.push(...V.P.subs.filter((z) => z !== o).map((z) => toScreen(z.x, z.y))); if (V.phone) tries.unshift(tries.pop(), tries.pop()); let best = null;
  for (const [i, [a, c]] of tries.entries()) { const px = clamp(a, l, Math.max(l, right)), py = clamp(c, t, Math.max(t, low)), over = Math.max(0, Math.min(px + w, x + rx) - Math.max(px, x - rx)) * Math.max(0, Math.min(py + h, y + ry) - Math.max(py, y - ry)), hides = ties.filter(([zx, zy]) => zx > px - 8 && zx < px + w + 8 && zy > py - 8 && zy < py + h + 8).length, s = over * 0.05 + (over / (4 * rx * ry)) * 400 + Math.abs(px - a) + Math.abs(py - c) * 0.6 + i * 6 + hides * 60; if (!best || s < best[2]) best = [px, py, s]; }
  const [px, py] = best; for (const [n, v] of [['--x', px], ['--y', py], ['--ox', clamp(x - px, 0, w)], ['--oy', clamp(y - py, 0, h)]]) e.style.setProperty(n, `${v}px`);
}

/* ════ Picking and leaving ════ */
/* Full: the map stays where it is and the thing's own story opens. If a wider story is open that holds it, that one goes
   to its step instead. */
function choose(o) {
  if (V.time || !V.ui.replay.hidden) replay(false); V.held ||= here(); wipe(); const st = Story.now; V.sel = o; if (st && !st.one && st.steps.some((s) => s.o === o)) Story.go(o); else { Story.show(o.main ? Story.subject(o) : Story.thing(o)); V.sel = o; keep(o); } Story.at = o; point(o, 1); say(`${KIND[o.kind][0]}: ${o.n.name}. ${about(o)}`);
}
/* Simple: go to a subject. Its things come out, its story opens; o: and to one of its things. */
function pick(s, o) { V.kept ||= here(); if (asking()) quietly(); V.spent = null; V.pick = s; V.sel = V.hover = null; unpeek(); const st = Story.subject(s); Story.show(st); fly(fit([s], 9)); if (o && !o.main) Story.go(o); else light(); say(`${s.n.name}. ${st.steps.length} steps.`); }
/* Leave the story, back to exactly the view there was. */
export function leave() {
  const { box } = V.ui; if (!full() && asking()) { clear(); return box.focus({ preventScroll: true }); } const back = full() ? V.held : V.kept; Story.hide(); V.pick = V.sel = V.hover = null; if (full()) V.held = null; else V.kept = null; unpeek(); light(); if (full()) moved(); if (back) fly(back); settle(); box.focus({ preventScroll: true });
}
/* In Full, once the way to the answers is clear again, their pictures come back. */
export function settle() { if (!full() || !V.hits.length || Story.now || V.opened) return; clearTimeout(V.popTimer); V.popTimer = setTimeout(() => { if (V.root && V.hits.length && asking() && !Story.now && !V.opened) spread(); }, V.tween ? 640 : 0); }
/* From the list or the opened thing back to the map. came: with its own story, not its subject's. */
export function show(o, came) {
  Area.out(1);
  if (full()) { V.held ||= here(); const k = Math.max(clamp(V.cam.k, 0.42, 1.6), limits()[0]); if (Story.now) Story.hide(); const [t, r, b, l] = pad(true); fly({ k, x: o.x + (r - l) / 2 / k, y: o.y + (b - t) / 2 / k }); return choose(o); }
  const s = V.P.by[o.sub]; if (V.pick !== s) pick(s, o); else if (!o.main) Story.go(o); if (came) { Story.show(Story.thing(o), 1); light(); }
}
/* A tap or a click. The same thing once more opens it large. */
export function tapped(o) {
  if (full()) {
    if (!o) { if (Story.now) return leave(); const had = V.sel || V.hover; V.sel = null; point(null, 1); if (V.touch && !had && asking()) return clear(); return settle(); }
    return V.sel === o && Story.now && (Story.now.of === o || Story.at === o) ? bigger(o) : choose(o);
  }
  if (!o) { if (V.sel) { V.sel = null; if (Story.now) Story.draw(); light(); } return; } const s = V.P.by[o.sub];
  if (Story.now && !V.pick) { if (o.main) return pick(o); if (V.sel === o || !Story.now.steps.some((x) => x.o === o)) return bigger(o); return Story.go(o); }
  if (asking() && !o.main) { if (V.sel === o || V.phone) return bigger(o); V.sel = o; light(); return point(o, 1); }
  if (V.pick !== s) return pick(s, o.main ? null : o); if (o.main) return; if (V.sel === o) return bigger(o); if (Story.now.of !== s) Story.show(Story.subject(s)); unpeek(); Story.go(o);
}
/* A picture goes straight to full screen, everything else opens with all its words and links. */
const bigger = (o) => (o.kind === 'pic' && V.opts.onOpen ? enlarge(o, V.peek?.o === o ? V.peek.e : null) : open(o));

/* ════ Search: the map answers ════ */
function quietly() { V.ui.q.value = ''; V.query = ''; V.group = null; V.spent = null; V.hits = []; V.ui.clear.hidden = V.ui.found.hidden = true; V.root.classList.remove('pm-asking'); clearTimeout(V.askTimer); clearTimeout(V.popTimer); wipe(); pressed(); }
function search(text) { const had = asking(), q = text.trim(); if (!q && !had) return; if (!had) V.kept ||= V.held || here(); V.query = q; V.group = null; V.ui.clear.hidden = !text; V.hits = q ? find(V.P, q) : []; answer(q); }
export function gather(name, l, key) { if (V.group?.key === key) return clear(); if (!asking()) V.kept ||= V.held || here(); V.ui.q.value = ''; V.query = ''; V.ui.clear.hidden = true; V.group = { name, key }; V.hits = l; answer(name); }
function answer(name) {
  const f = V.ui.found, p = $('p', f), l = V.hits; V.spent = null; if (!V.ui.replay.hidden) replay(false); Story.hide(); V.held = V.pick = V.sel = V.hover = null; unpeek(); wipe(); pressed(); V.root.classList.toggle('pm-asking', !!V.query); light(); if (full()) moved(); if (!name) { f.hidden = true; if (V.kept) { fly(V.kept); V.kept = null; } return; }
  f.hidden = false; const c = {}; for (const o of l) c[o.kind] = (c[o.kind] || 0) + 1; const kinds = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => count(k, n)); p.textContent = '';
  if (l.length) p.append(el('b', '', V.group ? V.group.name : `${l.length} ${l.length > 1 ? 'things' : 'thing'}`), V.group || !kinds.length || V.phone ? '' : `: ${kinds.join(', ')}`); else p.append(el('b', '', 'Nothing here says that.'), ' Try one shorter word.');
  for (const b of $$('.pm-step-by', f)) b.hidden = !full() || V.phone || l.length < 2; $('.pm-order', f).hidden = !l.some((o) => !o.main && o.kind !== 'piece'); if (!l.length) return say(p.textContent);
  const cam = roomy(gathered()); fly(cam); const out = l.filter((o) => Math.abs(o.x - cam.x) * cam.k > V.w / 2 || Math.abs(o.y - cam.y) * cam.k > V.h / 2).length; if (out) p.append(`, ${out} further out`); say(p.textContent); clearTimeout(V.popTimer); V.popTimer = setTimeout(() => { if (V.root && asking() && !Story.now) spread(); }, calm() ? 0 : 430);
}
/* Look where the answers are thickest, unless they fit in one readable view: scattered over the whole map they would be specks. */
const roomy = (l) => { if (full()) return fit(l, 0.9); const [t, r, b, q] = pad(), m = l === V.P.subs ? 0 : V.phone ? 46 : 60; return fit(l, 3.2, [t + m / 3, r + m, b + m / 3, q + m]); }; // in Simple what is found is drawn larger than its place
function gathered() {
  let l = full() ? V.hits.slice(0, 16) : V.hits.filter((o) => !o.main).slice(0, 18); if (!l.length) return V.hits.slice(0, 3); const enough = full() ? 0.42 : whole().k * 1.35, least = full() ? Math.max(3, Math.ceil(l.length * 0.5)) : Math.max(2, Math.ceil(l.length * 0.6)), mid = (i) => l.map((o) => o[i]).sort((a, b) => a - b)[l.length >> 1];
  while (l.length > least && roomy(l).k < enough) { const x = mid('x'), y = mid('y'), far = (o) => Math.hypot(o.x - x, o.y - y); l = [...l].sort((a, b) => far(a) - far(b)).slice(0, -1); } return full() || roomy(l).k >= enough ? l : V.P.subs;
}
function clear() { quietly(); const k = V.kept; Story.hide(); V.pick = V.sel = V.hover = V.kept = V.held = null; unpeek(); light(); if (full()) moved(); if (k) fly(k); }
export const pressed = () => { for (const b of $$('[data-key]')) b.setAttribute('aria-pressed', V.group?.key === b.dataset.key); };
/* From one answer to the next, the map moving along. */
function stepBy(d) { const l = V.hits, i = l.indexOf(V.sel), o = l[(i + d + l.length) % l.length]; if (o) show(o); }
function order() { const l = V.hits; V.held ||= full() ? here() : null; wipe(); unpeek(); V.sel = V.hover = null; Story.show(Story.list(V.query ? `“${V.query}”, in order` : V.group.name, l)); if (!full()) fly(roomy(gathered())); light(); }
/* The whole project's story. On half a phone there is too little room for the whole map: it keeps its size and slides to what you read. */
function tell() {
  if (!V.P) return; if (!V.ui.replay.hidden) replay(false); if (full()) V.held ||= V.kept || here(); else V.kept ||= here(); if (asking()) { quietly(); V.kept = full() ? null : V.kept; } unpeek(); V.sel = V.hover = null; Story.show(Story.whole()); Story.raise(); const ol = $('ol', V.ui.story), last = Story.now.steps.at(-1); ol.scrollTop = ol.scrollHeight; if (V.phone) { if (last) keep(last.o); } else if (!full()) fly(fit(V.P.subs, 1.6)); light();
}

/* ════ Replay: the last day, on the same map ════ */
export function replay(on) {
  const { ui } = V; for (const m of V.marks.values()) m.remove(); V.marks.clear(); V.stands = {}; clearInterval(V.tick); V.tick = 0; ui.replay.hidden = !on; ui.low.hidden = on; // both ways from a clean start, so afterwards every mark is back where it was
  if (!on) { V.time = 0; team(); light(); if (ui.replay.contains(document.activeElement) || document.activeElement === document.body) ui.play.focus({ preventScroll: true }); return; }
  if (asking()) clear(); if (Story.now) leave(); V.sel = null; point(null, 1); V.steps = day26(V.P); ui.time.max = V.steps.length; moment(0); if (V.steps.length) run(true); else $('b', ui.replay).textContent = 'Nothing happened in the last day.'; ui.pause.focus({ preventScroll: true });
}
function run(on) { clearInterval(V.tick); V.tick = 0; const b = V.ui.pause; b.textContent = ''; b.append(svg(ICON[on ? 'pause' : 'play'])); b.setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) return; if (V.now >= V.steps.length) moment(0); V.tick = setInterval(() => (V.now >= V.steps.length ? run(false) : moment(V.now + 1)), 950); }
export function moment(i) {
  const { ui, steps } = V, s = steps[i - 1], o = s?.[1], b = $('b', ui.replay), p = $('p', ui.replay); V.now = i; ui.time.value = i; V.time = s ? s[0] : (steps[0]?.[0] || V.P.now) - 1; b.textContent = new Date(V.time).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' }); p.textContent = s ? `${o.n.life ? `${role(o)} ${s[2]}` : s[2]}: ${o.n.name}` : steps.length ? `${steps.length} things happened since then` : ''; if (o) o.l = 1;
  ui.time.setAttribute('aria-valuetext', `${b.textContent}. ${p.textContent}`); const w = ui.where, [x, y] = o ? toScreen(o.x, o.y) : [0, 0]; w.hidden = !o || (x > 0 && y > 0 && x < V.w && y < V.h); w.onclick = () => { fly({ ...V.cam, x: o.x, y: o.y }); w.hidden = true; }; team(); light();
}

/* ════ Hands: mouse, fingers, wheel ════ */
const under = (x, y) => (V.P ? (full() ? Full.under(...toMap(x, y), (V.touch ? 20 : 9) / V.cam.k) : Simple.under(x, y)) : null);
function listen(signal) {
  const { root, ui } = V, { box } = ui, F = V.fingers, on = (e, t, f, o = {}) => e.addEventListener(t, f, { signal, ...o }), at = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let grip = null, trace = [];
  /* One movement closer, with two fingers or the wheel: how much, and how the view was before it (Area.into). */
  const before = () => ({ cam: { ...V.cam }, held: V.held }), apart = () => { const [a, b] = [...F.values()]; return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])); };
  on(box, 'pointerdown', (e) => { if (e.button) return; V.touch = e.pointerType !== 'mouse'; try { box.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ } const p = at(e); F.set(e.pointerId, p); V.tween = V.glide = null; if (F.size === 2) V.closer = { from: before(), wide: apart() }; trace = [[e.timeStamp, ...p]]; grip = { x: p[0], y: p[1], moved: F.size > 1 }; if (document.activeElement === ui.q) ui.q.blur(); });
  on(box, 'pointermove', (e) => {
    if (e.pointerType === 'mouse') V.touch = false; const f = F.get(e.pointerId), to = at(e); if (!f) { if (e.pointerType === 'mouse' && !V.tween) point(under(...to)); return; }
    if (F.size === 1) { if (!grip.moved && Math.hypot(to[0] - grip.x, to[1] - grip.y) < (V.touch ? 9 : 4)) return; if (!grip.moved) { grip.moved = V.moving = true; box.classList.add('pm-drag'); if (!V.touch) point(null, 1); } V.cam.x -= (to[0] - f[0]) / V.cam.k; V.cam.y -= (to[1] - f[1]) / V.cam.k; trace.push([e.timeStamp, ...to]); F.set(e.pointerId, to); }
    else { const o = [...F].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(f[0] - o[0], f[1] - o[1]), d1 = Math.hypot(to[0] - o[0], to[1] - o[1]); V.cam.x -= (to[0] - f[0]) / 2 / V.cam.k; V.cam.y -= (to[1] - f[1]) / 2 / V.cam.k; F.set(e.pointerId, to); V.moving = true; zoom(d1 / Math.max(1, d0), (to[0] + o[0]) / 2, (to[1] + o[1]) / 2); }
    byHand(); moved(); if (V.peek) peekAt(); need();
  });
  const lift = (e) => {
    if (F.size === 2 && F.has(e.pointerId) && V.closer?.wide) { const { from, wide } = V.closer, [a, b] = [...F.values()], by = apart() / wide; V.closer = null; if (e.type !== 'pointercancel' && Area.into(by, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, from)) { F.clear(); V.moving = false; box.classList.remove('pm-drag'); return; } }
    if (!F.delete(e.pointerId)) return; need(); if (F.size) { grip.moved = true; return; } V.moving = false; box.classList.remove('pm-drag');
    if (grip.moved) { const a = trace.find((t) => e.timeStamp - t[0] < 90), b = trace.at(-1); if (a && b && b[0] > a[0] && !calm() && e.timeStamp - b[0] < 60) { V.glide = { x: (b[1] - a[1]) / (b[0] - a[0]), y: (b[2] - a[2]) / (b[0] - a[0]) }; need(); } return; }
    if (e.type !== 'pointercancel' && V.P) tapped(under(...at(e)));
  };
  on(box, 'pointerup', lift); on(box, 'pointercancel', lift); on(box, 'pointerleave', (e) => { if (e.pointerType === 'mouse' && !F.size && !e.relatedTarget?.closest?.('.pm-live, .pm-pop')) point(null); });
  on(box, 'wheel', (e) => { e.preventDefault(); if (!V.P) return; const now = performance.now(); if (now < V.deaf) { V.deaf = now + 150; return; } const sideways = e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey); if (sideways) { V.tween = null; V.cam.x += (e.deltaX || e.deltaY) / V.cam.k; moved(); need(); } else {
      if (!full()) unpeek(); const [x, y] = at(e), c = V.closer; if (!c?.at || now - c.at > 400 || (e.deltaY > 0) !== (c.sum > 0)) V.closer = { from: before(), sum: 0 }; V.closer.at = now; V.closer.sum += e.deltaY * (e.ctrlKey ? 0.01 : 0.0019);
      if (V.closer.sum < -0.8 && Area.into(Math.exp(-V.closer.sum), x, y, V.closer.from)) { V.closer = null; return; } zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0019)), x, y, Math.abs(e.deltaY) >= 80 && !e.ctrlKey); } byHand(); if (V.peek) peekAt(); }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'dragstart', 'contextmenu']) on(root, t, (e) => { if (!e.target.closest?.('input,textarea,.pm-txt')) e.preventDefault(); });
  on(root, 'keydown', (e) => { if (keys(e)) { e.preventDefault(); e.stopPropagation(); } }); on(document, 'keydown', (e) => { if (e.target === document.body && !e.defaultPrevented && (e.key === '/' || e.key === 'Escape' || (Area.on && /^Arrow(Left|Right)$/.test(e.key))) && keys(e)) e.preventDefault(); });
  on(window, 'popstate', () => Area.sync()); on(window, 'hashchange', () => Area.sync());
  on(window, 'online', () => { V.misses = 0; refresh(); }); on(window, 'offline', () => refresh()); // on the PC Atelier is still there without a network: ask, don't assume
  /* A box can get its first size after it is there, and grows with the window: so watch the box, not the window. */
  V.watch = new ResizeObserver(() => { resized(); if (V.root) fitLow(); }); V.watch.observe(root); V.watch.observe(V.ui.low); V.themes = new MutationObserver(() => { colours(); need(); }); V.themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
function resized() {
  if (!V.root || (V.root.clientWidth === V.w && V.root.clientHeight === V.h)) return; if (!V.P) return size(); const still = V.arrived && ['x', 'y', 'k'].every((a) => V.arrived[a] === V.cam[a]), all = Math.abs(V.cam.k / whole().k - 1) < 0.03, phone = V.phone; size(); if (!V.w) return; const anew = reseat(V.P); if (anew) for (const P of Object.values(V.views)) if (P !== V.P) P.cam = null;
  if (still || anew) arrive(); else if (all) Object.assign(V.cam, whole()); if (!full()) V.near = whole().k * 1.7; if (V.pick) Object.assign(V.cam, fit([V.pick], 9)); if (Story.now && phone !== V.phone) { V.root.classList.remove('pm-peek', 'pm-tall'); Story.draw(); } V.spreadKey = ''; wipe(); status(); light(); moved(); settle(); if (V.peek) peekAt(); need();
}

/* ════ Keys. The map is one stop for Tab; arrows walk it, to the nearest thing that way. True: it was for the map. ════ */
function walk(dx, dy) {
  const from = V.sel || V.pick, pool = V.P.all.filter((o) => (full() ? !V.hits.length || V.hits.includes(o) : V.pick ? o.sub === V.pick.id && !o.main && o.want : V.hits.length ? V.hits.includes(o) : o.main)); let best = null, s0 = 1e9;
  if (!from) best = pool.sort((a, b) => Math.hypot(a.x - V.cam.x, a.y - V.cam.y) * (a.main ? 0.4 : 1) - Math.hypot(b.x - V.cam.x, b.y - V.cam.y) * (b.main ? 0.4 : 1))[0]; else for (const o of pool) if (o !== from) { const a = (o.x - from.x) * dx + (o.y - from.y) * dy, side = Math.abs((o.x - from.x) * dy) + Math.abs((o.y - from.y) * dx); if (a <= 0 || side > a * 1.9) continue; const s = a + side * 1.8; if (s < s0) { s0 = s; best = o; } }
  if (!best) return; if (V.pick) return Story.go(best); wipe(); V.sel = best; keep(best); if (full()) point(best, 1); else light(); say(`${KIND[best.kind][0]}: ${best.n.name}. ${about(best)}`);
}
function keys(e) {
  const { ui } = V, k = e.key, t = e.target, typing = t.matches?.('input:not([type=range]),textarea'), only = !e.ctrlKey && !e.metaKey && !e.altKey;
  if (Area.on && !V.opened) return Area.key(k, only);
  if (k === 'Escape') { if (V.opened) return close(), true; if (!V.P) return false; if (!ui.list.hidden) return shutList(), true; if (!ui.replay.hidden) return replay(false), true; if (Story.now?.back) return Story.back(), true; if (Story.now) return leave(), true; if (V.sel) { V.sel = null; point(null, 1); settle(); return true; } if (asking()) return clear(), true; if (V.spent) { fly(V.spent); V.spent = null; return true; } return false; }
  if (!V.P) return false;
  if (V.opened) { if (k === 'Tab') { const f = $$('button:not([disabled]),summary', ui.sheet).filter((x) => x.offsetParent), a = document.activeElement; if (e.shiftKey ? a === f[0] || !f.includes(a) : a === f.at(-1)) { f.at(e.shiftKey ? -1 : 0).focus(); return true; } } else if (only && (k === 'ArrowRight' || k === 'ArrowLeft') && V.walkPics) { V.walkPics(k === 'ArrowRight' ? 1 : -1); return true; } return false; }
  if (typing) { if (!V.hits.length || (k !== 'ArrowDown' && k !== 'Enter')) return false; ui.box.focus(); const o = V.hits.find((x) => !x.main) || V.hits[0]; if (full()) { show(o); return true; } V.sel = o; light(); keep(o); say(`${KIND[o.kind][0]}: ${o.n.name}`); return true; }
  if (k === '/' && only) { ui.q.focus(); ui.q.select(); return true; } if (!only || t.matches?.('[type=range]')) return false;
  if ((k === 'ArrowDown' || k === 'ArrowUp') && t.closest?.('.pm-story ol')) { const l = $$('.pm-step, .pm-fold', ui.story), n = l[l.indexOf(t.closest('.pm-step, .pm-fold')) + (k === 'ArrowDown' ? 1 : -1)]; n?.focus(); return true; }
  if (t !== ui.box) return false; const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]; if (way) return walk(...way), true;
  if (k === 'Enter' && V.sel) { tapped(V.sel); if (Story.now && !V.opened) $('h2', ui.story)?.focus({ preventScroll: true }); return true; } if (k === '+' || k === '=') return zoom(1.35, V.w / 2, V.h / 2, 1), byHand(), true; if (k === '-') return zoom(1 / 1.35, V.w / 2, V.h / 2, 1), byHand(), true; if (k === '0') return wholeMap(), true; if (k === 'l') return ui.list.hidden ? openList() : shutList(), true; return false;
}
