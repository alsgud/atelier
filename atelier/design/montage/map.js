/* The montage map: camera, hands, keys, search and the opened thing. montage.js decides how a thing is drawn and when it
   can be read; room.js finds room beside a picked subject; story.js tells what happened in order; places come from place.mjs, so nothing here can move a thing.
   Three levels:
   - Whole: subjects, their few standing pictures and keywords, and who is at work.
   - A subject picked: its things come out in room that was kept for them, the rest steps back, and its story opens.
   - A thing opened: everything about it.
   Leaving brings back exactly the view you had. Nothing is sent anywhere, nothing is stored. Task and owner text is
   untrusted: it only goes in through textContent. */
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null && k !== '') e.append(k); return e; };
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rnd = (s) => { let h = hash(s); return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), HOUR = 36e5;
const svg = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
/* The same shapes as on the map, small. */
const ICON = {
  x: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="m14 6-6 6 6 6"/>', up: '<path d="m6 15 6-6 6 6"/>', whole: '<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>',
  part: '<path d="M5 7c4-3 11-3 14 1s1 9-4 10-11 0-12-5 1-5 2-6z"/>', idea: '<path d="M4 4h16v11l-5 5H4z" fill="currentColor" fill-opacity=".22"/><path d="M20 15h-5v5"/>', rule: '<path d="M2 12 6.500 6h11L22 12l-4.500 6h-11z" fill="currentColor" fill-opacity=".22"/>', said: '<path d="M7 4h10a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4h-6l-5 4 .500-4.200A4 4 0 0 1 3 13V8a4 4 0 0 1 4-4z" fill="currentColor" fill-opacity=".22"/>', doc: '<path d="M6 3h8l5 5v13H6z" fill="currentColor" fill-opacity=".22"/><path d="M14 3v5h5"/>', pic: '<rect x="3" y="4" width="18" height="16" fill="currentColor" fill-opacity=".22"/><path d="m5 17 5-6 4 4 2-2 3 4"/>', task: '<path d="M7 6h14v12H7l-4-4v-4z" fill="currentColor" fill-opacity=".22"/><circle cx="8" cy="12" r="1.200"/>',
};
const windowMark = () => { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 16 19" class="win" aria-hidden="true"><path d="M1.500 17.500V8a6.500 6.500 0 0 1 13 0v9.500z" fill="currentColor" fill-opacity=".55"/><path d="M1.500 17.500V8a6.500 6.500 0 0 1 13 0v9.500zM8 1.500v16M1.500 10h13" fill="none" stroke="currentColor" stroke-width="1.500"/></svg>'; return t.content.firstChild; };
const KIND = { part: ['Subject', 'Subjects'], idea: ['Idea', 'Ideas'], rule: ['Decision', 'Decisions'], said: ['Your words', 'Your words'], pic: ['Picture', 'Pictures'], task: ['Work', 'Work'], doc: ['Paper', 'Papers'] };
const ROLE = { builder: 'Builder', designer: 'Designer', frontend: 'Frontend', backend: 'Backend', researcher: 'Researcher', reviewer: 'Reviewer', voice: 'Voice', cognition: 'Cognition', persona: 'Persona', ml: 'ML' };
const STATE = { working: 'Working on it now', review: 'Being checked', stuck: 'Stuck', next: 'Next in line', paused: 'Paused', done: 'Finished' };
const day = (t, now) => { const d = new Date(t), gone = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return gone <= 0 ? 'today' : gone === 1 ? 'yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const ask = new URLSearchParams(location.search), calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
if (ask.get('theme')) document.documentElement.dataset.theme = ask.get('theme');
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'");

/* ── The things, ready to draw ── */
const PROJECTS = MAPS.map((m) => {
  const by = {}, all = m.nodes.map((n) => (by[n.id] = { n, id: n.id, kind: n.kind, main: !!n.main, sub: n.sub, key: n.key || n.name, state: n.life ? n.state : null, level: m.tier[n.id], near: [], a: 1, l: 0, v: 0, f1: 0, on: 0, lit: 0 }));
  const links = m.links.map((l) => ({ ...l, a: by[l.a], b: by[l.b] })); for (const l of links) { l.a.near.push([l.b, l]); l.b.near.push([l.a, l]); }
  for (const o of all) { o.w8 = m.weight[o.id]; o.near.sort((a, b) => b[1].n - a[1].n || b[0].n.t - a[0].n.t); o.find = [`${o.key} ${o.n.name}`, o.n.words, [o.n.line, o.n.plain, ...(o.n.pieces || [])].join(' '), KIND[o.kind][0]].map((s) => fold(s || '')); }
  return { m, by, all, links, subs: all.filter((o) => o.main), now: m.now };
});

const box = $('#map'), g = box.getContext('2d');
const V = { cam: { x: 0, y: 0, k: 1 }, w: 0, h: 0, col: {}, near: 9, lines: [], lineIn: 0, sel: null, pick: null, touch: matchMedia('(pointer: coarse)').matches };
let P, form, hover = null, query = '', hits = [], group = null, kept = null, need = true, last = 0, tween = null, glide = null, opened = null, trail = [];
V.toScreen = (x, y) => [(x - V.cam.x) * V.cam.k + V.w / 2, (y - V.cam.y) * V.cam.k + V.h / 2];
/* Where a thing is drawn: its place, unless a search had to put it beside a name. Names stop shrinking before their mat
   does, so on a small screen what stands beside one is pushed clear of it, by exactly as much as it would touch. */
V.push = (o, k, n, hw, hh) => { const x = (o.x - o.home.x) * k, y = (o.y - o.home.y) * k; return Math.sign(y) * clamp(hh + n[1] + (o.kind === 'pic' && y < 0 ? 5 : 2) - Math.abs(y), 0, 16) * clamp((hw + n[0] - Math.abs(x)) / 12, 0, 1); };
V.spot = (o) => {
  const [x, y] = V.toScreen(o.x, o.y), n = o.t === 0 && o.home?.half; let dy = o.dy || 0;
  if (n) dy += V.push(o, V.cam.k, n, ...Montage.half(V, o, 0));
  return [x + (o.dx || 0), y + dy];
};
V.toMap = (x, y) => [(x - V.w / 2) / V.cam.k + V.cam.x, (y - V.h / 2) / V.cam.k + V.cam.y];
V.step = (ms) => (calm() ? 1 : 1 - Math.exp(-V.dt / ms));
V.stateOf = (o) => o.state;
V.fresh = (o) => (o.state ? o.state === 'done' && P.now - o.n.t < 24 * HOUR : o.kind === 'idea' && !o.n.open && o.n.status !== 'moved' && o.n.status !== 'dropped' && P.now - o.n.t < 24 * HOUR);
/* The quiet line under a subject: who is at work, what finished in the last day, and how much is held back. */
V.note = (s, small) => { const mine = s.mine, live = mine.filter((o) => ['working', 'review'].includes(o.state)), stuck = mine.filter((o) => o.state === 'stuck'), done = mine.filter((o) => o.state && V.fresh(o)).length, more = mine.filter((o) => !o.out).length, out = []; if (stuck.length) out.push(['stuck', small ? '' : stuck.length > 1 ? `${stuck.length} stuck` : 'Stuck']); if (live.length) out.push(['work', small ? (live.length > 1 ? `${live.length}` : '') : live.length > 1 ? `${live.length} working` : ROLE[live[0].n.role] || 'Agent']); if (done) out.push(['done', `${done}${small ? '' : ' today'}`]); if (more) out.push(['more', `${more} more`]); return out; };
const need_ = () => { if (!need) { need = true; requestAnimationFrame(frame); } };

/* Take the places made for this kind of screen. The same every time. */
function lay() {
  const want = V.w < 768 ? 'tall' : 'wide'; V.phone = V.w < 768; if (P.form === want) return; P.form = want; const at = P.m.places[want];
  for (const o of P.all) { [o.x, o.y, o.w, o.h, o.tilt, o.f, o.t] = at.at[o.id]; o.ink = o.wrap = o.fold = null; } for (const s of P.subs) { const [x, y, w, h] = at.mats[s.id]; s.mat = { x, y, w, h }; s.mine = P.all.filter((o) => o.sub === s.id && !o.main); for (const o of s.mine) o.home = s; }
  const z = { pic: 0, doc: 2, task: 3, idea: 4, rule: 5, said: 6 }; P.order = P.all.filter((o) => !o.main).sort((a, b) => b.t - a.t || z[a.kind] - z[b.kind]);
}

/* Small pictures first; a large one only when it is really shown large. */
const IMG = {}, bag = () => window.PICS?.[PROJECTS.indexOf(P)] || {}, big = () => window.LARGE?.[PROJECTS.indexOf(P)] || {};
const image = (key, url) => { if (IMG[key]) return IMG[key]; if (!url) return null; const i = (IMG[key] = new Image()); i.onload = () => { i.ok = 1; need_(); }; i.src = url; return i; };
V.picture = (o, wide) => { const p = P.m.name, s = image(p + 's' + o.id, bag()[o.id]); if (wide * V.dpr > 420) { const l = image(p + 'l' + o.id, big()[o.id]); if (l?.ok) return l; } return s?.ok ? s : null; };
const src = (o, l) => (l && big()[o.id]) || bag()[o.id] || '';

function colours() {
  const c = getComputedStyle(document.documentElement), v = (n) => c.getPropertyValue(n).trim();
  Object.assign(V.col, { board: v('--board'), mat: v('--mat'), matOn: v('--mat-on'), chalk: v('--chalk'), chalk2: v('--chalk-2'), pencil: v('--pencil'), active: v('--active'), needs: v('--needs'), done: v('--done'), ring: v('--focus-ring'), paper: v('--paper'), paperInk: v('--paper-ink'), fold: v('--paper-fold'), edge: v('--paper-edge'), old: v('--paper-old'), oldInk: v('--paper-old-ink'), foldOld: v('--paper-old-fold'), sign: v('--sign'), signEdge: v('--sign-edge'), bubble: v('--bubble'), bubbleInk: v('--bubble-ink'), sheet: v('--sheet'), sheetInk: v('--sheet-ink'), line: v('--sheet-line'), photo: v('--photo-edge'), tag: v('--tag'), tape: v('--tape'), sans: v('--font-sans'), serif: v('--font-display'), hand: v('--font-hand') });
  const s = (V.shade = document.createElement('canvas')); s.width = s.height = 96; const q = s.getContext('2d'); q.filter = 'blur(9px)'; q.fillStyle = v('--shadow-ink'); q.fillRect(16, 16, 64, 64);
}
function size() { V.dpr = Math.min(2, devicePixelRatio || 1); V.w = innerWidth; V.h = innerHeight; box.width = V.w * V.dpr; box.height = V.h * V.dpr; need_(); }

/* ── The camera ── */
const panel = () => (V.w >= 1200 ? 392 : 340);
const pad = (told = !!Story.now) => { const said = query || group ? 50 : 0; return V.phone ? [112 + said, 10, told ? Math.round(V.h * 0.5) + 6 : 66, 10] : [66 + (said ? 46 : 0), told || !list.hidden ? panel() + 26 : 16, told ? 16 : 62, 16]; };
function bounds(l) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const o of l) { const m = o.main ? o.mat : o; a = Math.min(a, m.x - m.w / 2); b = Math.min(b, m.y - m.h / 2); c = Math.max(c, m.x + m.w / 2); d = Math.max(d, m.y + m.h / 2); } return [a, b, c, d]; }
function fit(l, most = 9, p = pad()) { const [a, b, c, d] = bounds(l), [t, r, e, q] = p, k = clamp(Math.min((V.w - q - r) / (c - a), (V.h - t - e) / (d - b)), 0.05, most); return { k, x: (a + c) / 2 + (r - q) / 2 / k, y: (b + d) / 2 + (e - t) / 2 / k }; }
const home = () => fit(P.subs, 1.6, pad(false)), limits = () => { const k = home().k; return [k * 0.8, 9]; };
const ease = (t) => 1 - Math.pow(1 - t, 3.4);
function fly(to, ms = 520) { glide = null; if (calm() || !ms) { Object.assign(V.cam, to); tween = null; need_(); return; } tween = { from: { ...V.cam }, to, t: 0, ms }; need_(); }
function zoom(f, x = V.w / 2, y = V.h / 2, soft) { const [lo, hi] = limits(), base = tween && soft ? tween.to : V.cam, k = clamp(base.k * f, lo, hi), mx = (x - V.w / 2) / base.k + base.x, my = (y - V.h / 2) / base.k + base.y, to = { k, x: mx - (x - V.w / 2) / k, y: my - (y - V.h / 2) / k }; if (soft) fly(to, 240); else { tween = null; Object.assign(V.cam, to); need_(); } }
/* Slide only if the thing isn't on the free part of the screen, and only as far as needed. */
function keep(o) { const cam = tween ? tween.to : V.cam, m = o.main ? { x: o.x, y: o.y, w: ((o.half?.[0] || 60) * 2) / cam.k, h: ((o.half?.[1] || 30) * 2) / cam.k } : o, [t, r, b, l] = pad(), sx = (m.x - cam.x) * cam.k + V.w / 2 + (o.ax || 0), sy = (m.y - cam.y) * cam.k + V.h / 2 + (o.ay || 0), hw = Math.min((V.w - l - r) / 2 - 4, Math.max((m.w * cam.k) / 2, o.main ? 0 : 66) + 14), hh = Math.min((V.h - t - b) / 2 - 4, Math.max((m.h * cam.k) / 2, o.main ? 0 : 40) + 12), x = clamp(sx, l + hw, V.w - r - hw), y = clamp(sy, t + hh, V.h - b - hh); if (Math.abs(x - sx) + Math.abs(y - sy) > 1) fly({ k: cam.k, x: cam.x + (sx - x) / cam.k, y: cam.y + (sy - y) / cam.k }, 320); }

/* ── Who is lit, and what is out ── */
function light() {
  const from = hover || V.sel, core = from ? [from] : group || query ? hits : null, set = new Set(core || []), old = V.lines[0]; V.focus = core; V.lines = [];
  for (const o of P.all) { o.lit = set.has(o) ? 2 : 0; }
  /* The story of one thing is drawn on the map too: its steps lit where they stand, and a line from each to the next in time. */
  const trail = Story.now?.one && V.pick ? [...new Set(Story.now.steps.filter((s) => s.main || Story.now.all).map((s) => s.o))].filter((o) => o.sub === V.pick.id) : []; V.trail = trail.length > 1 && trail.length <= (V.phone ? 6 : 9) /* more would be a web again */ && (!from || trail.includes(from)) ? trail : null; Room.work();
  if (V.trail) { for (const o of trail) o.lit = 2; V.focus = trail; V.lines = Room.steps.slice(1).map((o, i) => ({ a: Room.steps[i], b: o })); }
  else if (from && !(V.phone && !V.pick)) { // its own few strongest links; one that leads to another subject is drawn to that subject, whose things stay put away
    const ends = new Set(); for (const [b, l] of from.near) { if (V.lines.length >= 5) break; if ((from.main ? !b.main : b.id === from.sub) || (b.sub === from.sub && !b.main && !(V.pick ? Room.box.has(b) : b.want))) continue; /* it never pulls out more things: only what is there already is tied together */ const end = b.sub === from.sub || b.want ? b : P.by[b.sub]; if ((V.pick && end.sub !== V.pick.id) || (V.phone && !end.main && !end.want)) continue; if (ends.has(end) || end === from) continue; ends.add(end); end.lit = Math.max(end.lit, 1); V.lines.push({ ...l, a: l.a === from ? from : end, b: l.a === from ? end : from }); }
  }
  Room.route(); if (V.lines[0]?.a !== old?.a || V.lines[0]?.b !== old?.b) V.lineIn = 0;
  Story.mark(from); need_();
}
/* Things found by a search are drawn large enough to read even from far away. One that stood there already stays put. The
   others come out at their place, or just beside it when a name or a better match is in the way; what still finds no
   room is only counted. Worked out once per step of zoom, so nothing flickers. */
let spread = '';
function found() {
  if (!hits.length) { if (spread) { spread = ''; for (const o of P.all) { o.found = 0; if (!V.pick) o.ax = o.ay = 0; } } return; }
  const n =Math.round(Math.log2(V.cam.k) * 4), key = [P.m.name, P.form, query, group?.key, n, hits.length].join('|'); if (key === spread) return; spread = key; for (const o of P.all) { o.found = 0; o.ax = o.ay = 0; }
  const K = 2 ** (n / 4), put = P.subs.map((s) => [s.x * K, s.y * K, Math.max(s.w * K, V.phone ? 88 : 104), Math.max(s.h * K, V.phone ? 48 : 58)]), free = (x, y, w, h, m = 4) => !put.some((q) => Math.abs(q[0] - x) < (q[2] + w) / 2 + m && Math.abs(q[1] - y) < (q[3] + h) / 2 + m), side = V.phone ? 84 : 124, [L, T, R, B] = bounds(P.subs).map((v) => v * K); /* never past the edge of the map, where the bars are */
  const list = hits.filter((o) => !o.main).sort((a, b) => (a.t === 0 ? 0 : 1) - (b.t === 0 ? 0 : 1)); for (const o of hits) if (o.main) o.found = 1;
  for (const o of list) {
    const s = o.kind === 'pic' ? Math.max(K, side / Math.max(o.w, o.h)) : Math.max(Math.min(K, Montage.cap(V, o) / o.f), (V.phone ? 12 : 13.5) / o.f), w = o.w * s, h = o.h * s, x = o.x * K, y = o.y * K; if (put.length > P.subs.length + (V.phone ? 14 : 30)) break;
    if (o.t === 0) { o.found = 1; put.push([x, y, w, h]); continue; } for (let i = 0; i < 90; i++) { const a = i * 2.399, d = i ? 6 + i * 1.5 : 0, dx = Math.cos(a) * d * 1.3, dy = Math.sin(a) * d; if (x + dx - w / 2 < L || x + dx + w / 2 > R || y + dy - h / 2 < T || y + dy + h / 2 > B) continue; if (free(x + dx, y + dy, w, h)) { o.found = 1; o.ax = dx; o.ay = dy; put.push([x + dx, y + dy, w, h]); break; } }
  }
}

/* ── Drawing ── */
function frame(now) {
  need = false; V.dt = Math.min(50, now - last || 16); last = now; let more = false;
  if (tween) { tween.t += V.dt / tween.ms; const q = ease(Math.min(1, tween.t)), { from: a, to: b } = tween, k = a.k * Math.pow(b.k / a.k, q), s = Math.abs(b.k / a.k - 1) < 0.01 ? q : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k); V.cam.k = k; V.cam.x = a.x + (b.x - a.x) * s; V.cam.y = a.y + (b.y - a.y) * s; if (tween.t >= 1) { Object.assign(V.cam, b); tween = null; } more = true; }
  if (glide) { V.cam.x -= (glide.x * V.dt) / V.cam.k; V.cam.y -= (glide.y * V.dt) / V.cam.k; const f = Math.exp(-V.dt / 190); glide.x *= f; glide.y *= f; if (Math.hypot(glide.x, glide.y) < 0.02) glide = null; more = true; }
  if (more && peek) peekAt(); found(); V.near = home().k * 1.7; { const was = Room.key; Room.work(); if (Room.key !== was) light(); }
  const aim = (o, key, want, s) => { if (Math.abs(o[key] - want) > 0.004) { o[key] += (want - o[key]) * s; more = true; } else o[key] = want; }, f = V.focus, q = V.step(70), soft = V.step(hover && !V.sel ? 120 : 75), asked = !!(query || group), rest = V.trail ? 0.36 : Story.now && !asked ? 0.68 : hover && !hits.length ? 0.6 : 0.3;
  aim(V, 'lineIn', V.lines.length ? 1 : 0, V.step(110));
  for (const o of P.all) {
    const step = f && !o.lit ? rest : 1, away = V.pick && (o.main ? o !== V.pick : V.pick.id !== o.sub); aim(o, 'a', away ? Math.min(step, o.lit ? 1 : 0.26) : o.main && f && !o.lit ? 0.6 : step, soft); aim(o, 'l', o === hover || o === V.sel ? 1 : 0, V.step(55)); if (o.main) { aim(o, 'on', o === V.pick ? 1 : 0, q); continue; }
    const forced = o === hover || o === V.sel || (V.trail && Room.steps.includes(o)) || o.found; /* Words too dim to read are not drawn either: while you search, or beside a subject you picked, only names and pictures stay. */ o.out = Montage.shows(V, o) && !(o.kind !== 'pic' && away) && !o.full; o.want = forced || (o.out && !(o.kind !== 'pic' && asked && !o.lit)); if (o.v < 0.02) { o.dx = o.ax || 0; o.dy = o.ay || 0; } else if (o.want) { aim(o, 'dx', o.ax || 0, q); aim(o, 'dy', o.ay || 0, q); } aim(o, 'v', o.want ? 1 : 0, V.step(o.want ? 90 : 60)); aim(o, 'f1', V.pick?.id === o.sub ? (o.up ?? Room.rest(o, V.cam.k)) : forced ? 1 : 0, V.step(70));
  }
  Montage.draw(g, V, P); if (more) need_(); else if (!window.settled && V.w) window.settled = 1;
}

/* ── What a thing has to show ── */
function look(o) {
  if (o.kind === 'pic') return [o, ...o.near.filter(([b]) => b.kind === 'pic').map(([b]) => b)];
  const own = o.near.filter(([b]) => b.kind === 'pic').map(([b]) => b).sort((a, b) => (b.n.big || 0) - (a.n.big || 0) || b.n.t - a.n.t); if (own.length || o.main) return own;
  return o.near.filter(([b]) => b.kind === 'idea' || b.kind === 'task').flatMap(([b]) => b.near.filter(([c]) => c.kind === 'pic' && c.sub === o.sub).map(([c]) => c)).filter((c, i, l) => l.indexOf(c) === i).sort((a, b) => b.n.t - a.n.t).slice(0, 3);
}
function about(o) { const n = o.n; if (o.main) return n.line; const s = Story.step(o); return `${s.what}${s.live || !s.t ? '' : `, ${day(s.t, P.now)}`}`; }

/* ── A card beside what you point at: the full words, and its picture ── */
const air = $('#air'); let peek = null, timer = 0;
function pop(o) {
  const pics = o.main || (o.kind === 'pic' && Math.max(o.w, o.h) * V.cam.k > 230) ? [] : look(o).slice(0, 3), p = el(V.touch ? 'button' : 'div', `pop${pics.length ? '' : ' said'}`);
  if (pics.length) { const fan = el('div', 'fan'); for (const x of pics) fan.append(Object.assign(new Image(), { alt: '', src: src(x, x === pics[0]) })); const im = V.picture(pics[0], 0), a = clamp(im ? im.naturalWidth / im.naturalHeight : 1.4, 0.62, 2.3), h = Math.min(V.phone ? 230 : Math.min(270, V.h * 0.4), 310 / a), w = Math.max(h * a, 200); p.style.setProperty('--w', w + 'px'); p.style.setProperty('--h', h + 'px'); p.append(fan); } else p.style.setProperty('--w', '290px');
  const c = el('div', 'cap', el('small', '', o.main ? '' : about(o)), el(o.kind === 'said' ? 'span' : 'b', o.kind === 'said' ? 'hand' : '', o.kind === 'said' ? `“${clip(o.n.words, 150)}”` : o.n.name)); if (o.n.plain) c.append(el('p', '', o.n.plain)); else if (o.main) c.append(el('p', '', o.n.line)); else if (o.kind === 'doc') c.append(el('p', '', o.n.line || '')); if (pics[0] && pics[0] !== o) c.append(el('small', '', `Picture: ${pics[0].n.name}`)); if (o.main) c.append(el('small', '', 'Click to see what happened')); p.append(c); p.onclick = () => open(o); return p;
}
function point(o, now) {
  if (o === hover && !now) return; hover = o; clearTimeout(timer); box.classList.toggle('on', !!o); light();
  const show = () => { unpeek(); if (!o || V.phone || (Story.now && o === V.sel)) return; const e = pop(o); air.append(e); e.style.transition = 'none'; peek = { o, e, w: e.offsetWidth, h: e.offsetHeight }; peekAt(); e.getBoundingClientRect(); e.style.transition = ''; e.classList.add('in'); };
  if (now || calm()) show(); else timer = setTimeout(show, o ? (o.main ? 420 : peek ? 45 : 90) : 60);
}
const unpeek = () => { if (!peek) return; const q = peek.e; q.classList.remove('in'); setTimeout(() => q.remove(), 170); peek = null; };
function peekAt() { // beside the thing, never over it, always whole
  const { o, e, w, h } = peek, [x, y] = V.spot(o), [hw, hh] = o.main ? [((o.hit?.[2] || 0) - (o.hit?.[0] || 0)) / 2, ((o.hit?.[3] || 0) - (o.hit?.[1] || 0)) / 2] : Montage.half(V, o), rx = hw + 16, ry = hh + 14, [t, r, b, l] = pad(), low = V.h - b - h, right = V.w - r - w;
  let best = null; for (const [i, [a, c]] of [[x + rx, y - h * 0.42], [x - rx - w, y - h * 0.42], [x - w / 2, y - ry - h], [x - w / 2, y + ry]].entries()) { const px = clamp(a, l, Math.max(l, right)), py = clamp(c, t, Math.max(t, low)), over = Math.max(0, Math.min(px + w, x + rx) - Math.max(px, x - rx)) * Math.max(0, Math.min(py + h, y + ry) - Math.max(py, y - ry)), s = over * 0.05 + Math.abs(px - a) + Math.abs(py - c) * 0.6 + i * 6; if (!best || s < best[2]) best = [px, py, s]; }
  const [px, py] = best; for (const [n, v] of [['--x', px], ['--y', py], ['--ox', clamp(x - px, 0, w)], ['--oy', clamp(y - py, 0, h)]]) e.style.setProperty(n, `${v}px`);
}

/* ── Pick and leave ── */
function pick(s, o) { // go to a subject: its things come out, its story opens; o: and to one of its things
  if (!kept) kept = { cam: { ...(tween ? tween.to : V.cam) } }; if (query || group) { quietly(); }
  V.pick = s; V.sel = null; hover = null; clearTimeout(timer); unpeek(); const st = Story.subject(s); Story.show(st); $('.low').classList.add('off'); fly(fit([s], 9)); if (o && !o.main) Story.go(o, 1); else light(); say(`${s.n.name}. ${st.steps.length} steps.`);
}
function leave() { if (query || group) { clear(); return box.focus({ preventScroll: true }); } const k = kept; Story.hide(); V.pick = V.sel = null; hover = null; kept = null; unpeek(); $('.low').classList.remove('off'); light(); if (k) fly(k.cam); box.focus({ preventScroll: true }); }
/* A tap or a click. A subject, or anything standing on it, picks it. Inside a picked one a thing goes to its step, and the
   same thing once more opens it large. */
function tapped(o) {
  if (!o) return V.sel ? ((V.sel = null), Story.now && Story.draw(), light()) : 0; const s = P.by[o.sub];
  if (Story.now && !V.pick) { if (o.main) return pick(o); if (V.sel === o || !Story.now.steps.some((x) => x.o === o)) return open(o); return Story.go(o); }
  if ((query || group) && !o.main) { if (V.sel === o) return open(o); V.sel = o; light(); return point(o, 1), V.phone ? open(o) : 0; }
  if (V.pick !== s) return pick(s, o.main ? null : o); if (o.main) return; if (V.sel === o) return open(o); if (Story.now.of !== s) { Story.show(Story.subject(s)); } unpeek(); Story.go(o);
}

/* ── Search: the map answers ── */
let qTimer = 0;
function find(text) {
  const parts = fold(text).split(/[^\p{L}\p{N}']+/u).filter(Boolean).map((w) => (w.length > 4 ? w.replace(/(?:es|s)$/, '') : w)); if (!parts.length) return [];
  const test = parts.map((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u')), out = [];
  for (const o of P.all) { let s = 0; for (const t of test) { const i = o.find.findIndex((f) => t.test(f)); if (i < 0) { s = 0; break; } s += [6, 3, 2, 0.6][i]; } if (s) out.push([o, s + o.w8 / 40]); }
  return out.sort((a, b) => b[1] - a[1]).map(([o]) => o);
}
const quietly = () => { $('#q').value = ''; query = ''; group = null; hits = []; $('#clear').hidden = true; $('#found').hidden = true; pressed(); };
function search(text) { const had = query || group; query = text.trim(); group = null; $('#clear').hidden = !text; if (query && !had && !kept) kept = { cam: { ...(tween ? tween.to : V.cam) } }; hits = query ? find(query) : []; answer(query); }
function gather(name, l, key) { if (group?.key === key) return clear(); if (!query && !group && !kept) kept = { cam: { ...(tween ? tween.to : V.cam) } }; $('#q').value = ''; query = ''; $('#clear').hidden = true; group = { name, key }; hits = l; answer(name); }
function answer(name) {
  const f = $('#found'); Story.hide(); $('.low').classList.remove('off'); V.pick = V.sel = null; hover = null; unpeek(); pressed(); light(); if (!name) { f.hidden = true; if (kept) { fly(kept.cam); kept = null; } return; }
  f.hidden = false; const c = {}; for (const o of hits) c[o.kind] = (c[o.kind] || 0) + 1; const kinds = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, V.phone ? 2 : 4).map(([k, n]) => `${n} ${k === 'task' ? (n > 1 ? 'tasks' : 'task') : k === 'said' ? 'of your words' : KIND[k][n > 1 ? 1 : 0].toLowerCase()}`), p = $('p', f);
  p.textContent = ''; if (hits.length) p.append(el('b', '', group ? group.name : `${hits.length} ${hits.length > 1 ? 'things' : 'thing'}`), group || !kinds.length || V.phone ? '' : `: ${kinds.join(', ')}`); else p.append(el('b', '', 'Nothing here says that.'), ' Try one shorter word.'); $('#order').hidden = !hits.some((o) => !o.main); if (!hits.length) return say(p.textContent);
  const cam = roomy(gathered()); fly(cam); const out = hits.filter((o) => { const m = o; return Math.abs(m.x - cam.x) * cam.k > V.w / 2 || Math.abs(m.y - cam.y) * cam.k > V.h / 2; }).length; if (out) p.append(`, ${out} further out`); say(p.textContent);
}
/* Look where the answers are thickest, unless they fit in one readable view. */
const roomy = (l) => { const [t, r, b, q] = pad(), m = l === P.subs ? 0 : V.phone ? 46 : 60; return fit(l, 3.2, [t + m / 3, r + m, b + m / 3, q + m]); }; // what is found is drawn larger than its place
function gathered() { let l = hits.filter((o) => !o.main).slice(0, 18); if (!l.length) return hits.slice(0, 3); const enough = home().k * 1.35, least = Math.max(2, Math.ceil(l.length * 0.6)), mid = (i) => l.map((o) => o[i]).sort((a, b) => a - b)[l.length >> 1]; while (l.length > least && roomy(l).k < enough) { const x = mid('x'), y = mid('y'), far = (o) => Math.hypot(o.x - x, o.y - y); l = l.sort((a, b) => far(a) - far(b)).slice(0, -1); } return roomy(l).k < enough ? P.subs : l; }
function clear() { quietly(); const k = kept; Story.hide(); V.pick = V.sel = null; hover = null; kept = null; $('.low').classList.remove('off'); unpeek(); light(); if (k) fly(k.cam); }
const pressed = () => $$('[data-key]').forEach((b) => b.setAttribute('aria-pressed', group?.key === b.dataset.key));

/* ── Opened large: everything about one thing ── */
const sheet = $('#open'), glyph = (o) => el('i', '', svg(ICON[o.kind]));
function row(o, why) { const i = o.kind === 'pic' ? Object.assign(new Image(), { src: src(o), alt: '' }) : glyph(o), s = el('span', '', o.kind === 'said' ? `“${clip(o.n.words, 104)}”` : o.n.name); if (why) s.append(el('small', '', why)); const b = el('button', 'to', i, s); b.dataset.id = o.id; return b; }
function open(o, back) {
  if (!o) return; if (opened && !back) trail.push(opened); if (!opened) trail = []; opened = o; clearTimeout(timer); hover = null; unpeek(); const inner = $('.sheet', sheet); inner.textContent = ''; inner.scrollTop = 0; inner.setAttribute('aria-label', o.n.name);
  const n = o.n, pics = look(o), stage = el('div', 'stage'), side = el('div', 'side'), own = o.kind === 'said' || o.kind === 'idea' || n.said, lead = n.said ? `“${n.words}”` : o.kind === 'idea' ? n.words : n.plain || n.line || n.words || n.name;
  if (pics.length) {
    const im = new Image(), cap = el('figcaption'), strip = el('div', 'more'), show = (p) => { im.src = src(p, 1); im.alt = p.n.name; cap.textContent = p === o ? '' : p.n.name; $$('button', strip).forEach((b) => b.setAttribute('aria-current', b.dataset.id === p.id)); stage.shown = p; }, few = pics.slice(0, 6);
    stage.append(el('figure', '', im, cap)); if (few.length > 1) { for (const p of few) { const b = el('button', '', Object.assign(new Image(), { src: src(p), alt: p.n.name })); b.dataset.id = p.id; b.onclick = () => show(p); strip.append(b); } stage.append(strip); } show(few[0]); stage.walk = (d) => show(few[(few.indexOf(stage.shown) + d + few.length) % few.length]);
  } else stage.append(el('blockquote', `${own ? '' : 'print'}${lead.length > 190 ? ' long' : ''}`, lead));
  const acts = el('div', 'acts'), btn = (i, t, f) => { const b = el('button', 'btn', svg(ICON[i]), t); b.onclick = f; return b; }; acts.append(trail.length ? btn('back', 'Back', () => open(trail.pop(), 1)) : btn('whole', 'Show on the map', () => { close(); const s = P.by[o.sub]; if (V.pick !== s) pick(s, o); else if (!o.main) Story.go(o); }), btn('x', 'Close', close));
  const h = el('h2', '', o.kind === 'said' ? 'Your words' : n.name); h.tabIndex = -1; side.append(acts, el('p', 'kind', o.main ? 'Subject' : `${o.kind === 'said' ? 'About' : `${KIND[o.kind][0]} in`} ${P.by[o.sub].n.name}`), h); if (o.kind === 'said' && pics.length) side.append(el('p', 'hand quote', `“${n.words}”`)); /* without a picture they fill the stage */ if (!o.main) side.append(el('p', 'txt', `${about(o)}.`));
  const texts = o.main ? [n.line, n.pieces?.length ? `Inside: ${n.pieces.join(', ')}` : ''] : o.kind === 'rule' ? [n.plain || '', pics.length && n.said ? `“${n.words}”` : ''] : [o.kind !== 'said' && n.words && n.words !== n.name ? n.words : n.line || '']; for (const t of texts) if (t && !(t === lead && !pics.length)) side.append(el('p', 'txt', t));
  const r = replaced(o); if (r) side.append(el('p', 'txt', `Later ${r[1]} by: ${r[0].n.name}`)); if (o.kind === 'rule' && n.plain) { const d = el('details', '', el('summary', '', 'As it was written down'), el('p', 'txt', n.line)); side.append(d); }
  const talk = el('button', 'main', 'Talk about this'); talk.onclick = () => chat(o, talk); side.append(talk); if (!o.main) { const b = el('button', 'btn wide', 'See how it came about'); b.onclick = () => { close(); const s = P.by[o.sub]; if (V.pick !== s) pick(s, o); Story.show(Story.thing(o), 1); light(); }; side.append(b); }
  const seen = {}; for (const [b, l] of o.near) if (b.id !== o.sub) (seen[b.kind] ??= []).push([b, l]);
  for (const k of ['said', 'idea', 'rule', 'task', 'pic', 'part', 'doc']) if (seen[k]) { const l = seen[k].sort((a, b) => b[1].n - a[1].n || (b[0].n.t || 0) - (a[0].n.t || 0)), add = (x) => x.map(([b, y]) => row(b, words(o, b, y))); side.append(el('h3', '', KIND[k][l.length > 1 ? 1 : 0]), ...add(l.slice(0, 5))); if (l.length > 5) { const m = el('button', 'btn', `Show ${l.length - 5} more`); m.onclick = () => m.replaceWith(...add(l.slice(5))); side.append(m); } }
  side.onclick = (e) => { const b = e.target.closest('.to'); if (b) open(P.by[b.dataset.id]); }; inner.append(stage, side); sheet.hidden = false; sheet.getBoundingClientRect(); sheet.classList.add('in'); document.body.classList.add('deep'); h.focus({ preventScroll: true });
}
/* A reason is written from one side. Read from the other, it has to be turned round. */
function words(me, other, l) {
  const w = l.why, mine = l.a.id === me.id, up = (s) => s[0].toUpperCase() + s.slice(1); if (w === 'led to this decision') return mine ? 'Decided because of this' : 'Led to this decision'; if (l.unsure) return `Not confirmed: ${l.a.n.name} ${w} (${l.b.n.name})`; if (me.main && other.main) return mine ? `This ${w}` : `It ${w}`;
  if (/^(grew|came|then|the same|this look|the look|the drawings|the next|shown|made in|led)/.test(w)) return mine ? (w.startsWith('grew') ? w.replace('grew into this', 'Grew out of this') : w.startsWith('led') ? 'Came next' : up(w)) : w.startsWith('grew') ? w.replace('grew into this', 'This grew out of it') : w.startsWith('led') ? 'Led to this' : `Before this: ${w}`;
  const turn = { 'made after you said this': ['Made after you said this', 'This was made after you said it'], 'you said this about it': ['You said this about it', 'What you said about this'], 'made with this in mind': ['Made with this in mind', 'This was made with it in mind'], 'made after this decision': ['Made after this decision', 'This was made after it'], 'replaces this earlier decision': ['This replaces it', 'Replaces this one'], 'changes this earlier decision': ['This changes it', 'Changes this one'], 'corrects this earlier decision': ['This corrects it', 'Corrects this one'], 'this decision is about it': ['This decision is about it', 'Decided about this'], 'this work is for this idea': ['The idea this work is for', 'Work for this idea'], 'this work mentions this decision': ['A decision this work goes by', 'Work that goes by this decision'], 'made for this idea': ['The idea it was made for', 'Made for this idea'], 'this work made it': ['The work that made it', 'Made by this work'] }[w]; return turn ? turn[mine ? 0 : 1] : up(w);
}
function chat(o, b) { const t = el('textarea'), s = el('button', 'main', 'Send to the lead'), note = el('p', ''); t.placeholder = 'What do you want to say about it?'; t.setAttribute('aria-label', `Say something about ${o.n.name}`); s.disabled = true; t.oninput = () => (s.disabled = !t.value.trim()); s.onclick = () => { note.textContent = 'This is a sample, so nothing was sent. In the dashboard this goes to the lead, with this thing and its picture attached.'; say(note.textContent); }; b.replaceWith(el('div', 'talk', t, s, note)); t.focus(); }
function close() { if (!opened) return; const o = opened; opened = null; trail = []; document.body.classList.remove('deep'); sheet.classList.remove('in'); setTimeout(() => { if (!opened) sheet.hidden = true; }, calm() ? 0 : 200); light(); ($(`#story [data-id="${o.id}"]`) || box).focus({ preventScroll: true }); }

/* ── The plain list: everything, in words ── */
const list = $('#list');
function lists(kind) {
  const ks = $('.kinds'), b = $('#listed'); ks.textContent = ''; b.textContent = ''; for (const k of ['idea', 'rule', 'said', 'pic', 'task', 'doc']) { const all = P.all.filter((o) => o.kind === k); if (!all.length) continue; const x = el('button', 'btn', svg(ICON[k]), KIND[k][1]); x.dataset.key = 'k:' + k; x.setAttribute('aria-pressed', group?.key === 'k:' + k); x.onclick = () => { gather(KIND[k][1], all, 'k:' + k); lists(kind === k ? null : k); }; ks.append(x); }
  const from = query ? hits : P.all; for (const s of P.subs) { const l = from.filter((o) => o.sub === s.id && o !== s && (!kind || o.kind === kind)).sort((a, c) => c.w8 - a.w8); if (!l.length && !(query ? hits.includes(s) : !kind)) continue; b.append(el('h3', '', s.n.name), ...(kind ? [] : [row(s)]), ...l.map((o) => row(o))); }
  if (!b.children.length) b.append(el('p', 'foot', 'Nothing here says that.')); b.append(el('p', 'foot', P.m.left ? P.m.left + '.' : ''));
}
$('#listed').onclick = (e) => { const b = e.target.closest('.to'); if (!b) return; const o = P.by[b.dataset.id]; shut(); pick(P.by[o.sub], o); };
const shut = () => { list.hidden = true; $('.lst').focus({ preventScroll: true }); };
$('.lst').onclick = () => { if (!list.hidden) return shut(); if (Story.now) leave(); lists(null); list.hidden = false; list.scrollTop = 0; $('#listx').focus({ preventScroll: true }); }; $('#listx').onclick = shut;

/* ── Hands: mouse, fingers, wheel ── */
function under(x, y) {
  const slack = V.touch ? 7 : 2, inside = (o, p) => { const [sx, sy] = V.spot(o), [hw, hh] = Montage.half(V, o); return Math.abs(x - sx) < hw + p && Math.abs(y - sy) < hh + p; }, seen = P.order.filter((o) => o.want && o.v > 0.4);
  for (const p of [0, slack]) for (let i = seen.length - 1; i >= 0; i--) if (inside(seen[i], p)) return seen[i]; for (const s of P.subs) if (s.hit && x > s.hit[0] && x < s.hit[2] && y > s.hit[1] && y < s.hit[3]) return s;
  const [mx, my] = V.toMap(x, y); return P.subs.find((s) => Math.abs(mx - s.mat.x) < s.mat.w / 2 && Math.abs(my - s.mat.y) < s.mat.h / 2 && s !== V.pick) || null;
}
const fingers = new Map(); let grip = null, trace = [];
box.addEventListener('pointerdown', (e) => { if (e.button) return; V.touch = e.pointerType !== 'mouse'; try { box.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, [e.clientX, e.clientY]); tween = glide = null; trace = [[e.timeStamp, e.clientX, e.clientY]]; grip = { x: e.clientX, y: e.clientY, moved: fingers.size > 1 }; folded(); });
box.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') V.touch = false; const f = fingers.get(e.pointerId); if (!f) { if (e.pointerType === 'mouse' && !tween) point(under(e.clientX, e.clientY)); return; }
  const to = [e.clientX, e.clientY]; if (fingers.size === 1) { if (!grip.moved && Math.hypot(to[0] - grip.x, to[1] - grip.y) < (V.touch ? 9 : 4)) return; if (!grip.moved) { grip.moved = true; box.classList.add('drag'); if (!V.touch) point(null, 1); } V.cam.x -= (to[0] - f[0]) / V.cam.k; V.cam.y -= (to[1] - f[1]) / V.cam.k; trace.push([e.timeStamp, ...to]); fingers.set(e.pointerId, to); }
  else { const o = [...fingers].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(f[0] - o[0], f[1] - o[1]), d1 = Math.hypot(to[0] - o[0], to[1] - o[1]); V.cam.x -= (to[0] - f[0]) / 2 / V.cam.k; V.cam.y -= (to[1] - f[1]) / 2 / V.cam.k; fingers.set(e.pointerId, to); zoom(d1 / Math.max(1, d0), (to[0] + o[0]) / 2, (to[1] + o[1]) / 2); } need_();
});
const lift = (e) => {
  if (!fingers.delete(e.pointerId)) return; need_(); if (fingers.size) { grip.moved = true; return; } box.classList.remove('drag');
  if (grip.moved) { const a = trace.find((t) => e.timeStamp - t[0] < 90), b = trace.at(-1); if (a && b && b[0] > a[0] && !calm() && e.timeStamp - b[0] < 60) { glide = { x: (b[1] - a[1]) / (b[0] - a[0]), y: (b[2] - a[2]) / (b[0] - a[0]) }; need_(); } return; }
  if (e.type !== 'pointercancel') tapped(under(e.clientX, e.clientY));
};
box.addEventListener('pointerup', lift); box.addEventListener('pointercancel', lift); box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !fingers.size) point(null); });
box.addEventListener('wheel', (e) => { e.preventDefault(); if (e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey)) { V.cam.x += (e.deltaX || e.deltaY) / V.cam.k; need_(); return; } unpeek(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0019)), e.clientX, e.clientY, Math.abs(e.deltaY) >= 80 && !e.ctrlKey); }, { passive: false });
for (const t of ['gesturestart', 'gesturechange', 'dragstart', 'contextmenu']) document.addEventListener(t, (e) => { if (!e.target.closest?.('input,textarea,.txt')) e.preventDefault(); });
$('#story ol').addEventListener('scroll', () => Story.passing(), { passive: true });

/* ── Keys. The map is one stop for Tab; arrows walk it, to the nearest thing that way. ── */
function walk(dx, dy) {
  const from = V.sel || V.pick, pool = P.all.filter((o) => (V.pick ? o.sub === V.pick.id && !o.main && o.want : hits.length ? hits.includes(o) : o.main)); let best = null, s0 = 1e9;
  if (!from) best = pool.sort((a, b) => Math.hypot(a.x - V.cam.x, a.y - V.cam.y) - Math.hypot(b.x - V.cam.x, b.y - V.cam.y))[0]; else for (const o of pool) if (o !== from) { const a = (o.x - from.x) * dx + (o.y - from.y) * dy, off = Math.abs((o.x - from.x) * dy) + Math.abs((o.y - from.y) * dx); if (a <= 0 || off > a * 1.9) continue; const s = a + off * 1.8; if (s < s0) { s0 = s; best = o; } }
  if (!best) return; if (V.pick) return Story.go(best); V.sel = best; light(); keep(best); say(`${KIND[best.kind][0]}: ${best.n.name}. ${about(best)}`);
}
const say = (t) => ($('#say').textContent = t);
addEventListener('keydown', (e) => {
  const typing = e.target.matches('input,textarea'), k = e.key;
  if (k === 'Escape') { e.preventDefault(); if (opened) return close(); if (!$('#menu').hidden) { folded(); return $('#proj').focus(); } if (!list.hidden) return shut(); if (Story.now?.back) return Story.back(); if (Story.now) return leave(); if (V.sel) { V.sel = null; return light(); } return query || group ? clear() : 0; }
  if (opened) { if (k === 'Tab') { const f = $$('button:not([disabled]),textarea,summary', sheet).filter((x) => x.offsetParent), a = document.activeElement; if (e.shiftKey ? a === f[0] || !f.includes(a) : a === f.at(-1)) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus(); } } else if (!typing && k === 'ArrowRight') $('.stage', sheet).walk?.(1); else if (!typing && k === 'ArrowLeft') $('.stage', sheet).walk?.(-1); return; }
  if (typing) { if ((k === 'ArrowDown' || k === 'Enter') && hits.length) { e.preventDefault(); box.focus(); const o = hits.find((x) => !x.main) || hits[0]; V.sel = o; light(); keep(o); say(`${KIND[o.kind][0]}: ${o.n.name}`); } return; }
  if (k === '/' || ((e.ctrlKey || e.metaKey) && k === 'f')) { e.preventDefault(); $('#q').focus(); return $('#q').select(); } if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.classList?.contains('step') && (k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); const l = $$('#story ol button.step, #story ol button.fold'); return l[l.indexOf(e.target) + (k === 'ArrowDown' ? 1 : -1)]?.focus(); }
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
  if (way && (e.target === box || e.target === document.body)) { e.preventDefault(); walk(...way); } else if (k === 'Enter' && e.target === box && V.sel) { e.preventDefault(); const o = V.sel; tapped(o); if (o.main) $('#story h2')?.focus({ preventScroll: true }); } else if (k === '+' || k === '=') zoom(1.35, V.w / 2, V.h / 2, 1); else if (k === '-') zoom(1 / 1.35, V.w / 2, V.h / 2, 1); else if (k === '0') $('#all').click(); else if (k === 'l') $('.lst').click();
});

/* ── Bars ── */
$('#q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { search(e.target.value); if (!list.hidden) lists(); }, 110); $('#clear').hidden = !e.target.value; }; $('#clear').onclick = () => { clear(); $('#q').focus(); if (!list.hidden) lists(); }; $('#undo').onclick = clear;
$('#order').onclick = () => { const st = Story.list(query ? `“${query}”, in order` : group.name, hits); Story.show(st); $('.low').classList.add('off'); fly(roomy(gathered())); light(); };
$('#in').onclick = () => zoom(1.5, V.w / 2, V.h / 2, 1); $('#out').onclick = () => zoom(1 / 1.5, V.w / 2, V.h / 2, 1); $('#all').onclick = () => fly(home()); sheet.onclick = (e) => e.target === sheet && close();
$('#told').onclick = () => { if (!kept) kept = { cam: { ...V.cam } }; if (query || group) quietly(); Story.show(Story.whole()); const ol = $('#story ol'); ol.scrollTop = ol.scrollHeight; $('.low').classList.add('off'); if (V.phone) { const l = Story.now.steps.at(-1); if (l) keep(l.o); } else fly(fit(P.subs, 1.6)); light(); }; // half a phone is too little for the whole map: it keeps its size and slides to what you read
const folded = () => { $('#menu').hidden = true; $('#proj').setAttribute('aria-expanded', false); };
$('#proj').onclick = () => { const m = $('#menu'); m.hidden = !m.hidden; $('#proj').setAttribute('aria-expanded', !m.hidden); if (!m.hidden) $('button', m).focus(); };
PROJECTS.forEach((p, i) => { const b = el('button', 'btn', p.m.name); b.onclick = () => { folded(); if (P !== p) project(i); $('#proj').focus(); }; $('#menu').append(b); });
function status() {
  const s = $('.status'), of = (f) => P.all.filter(f); s.textContent = '';
  for (const [c, l, t, long] of [['s', of((o) => o.state === 'stuck'), 'stuck', 'Stuck'], ['w', of((o) => ['working', 'review'].includes(o.state)), 'working', 'Working now'], ['d', of((o) => V.fresh(o)), 'finished today', 'Finished in the last day']]) if (l.length) { const b = el('button', 'btn', el('span', `sign ${c}`, c === 'd' ? svg('<path d="m5 13 4 4L19 7"/>') : windowMark()), `${l.length} ${V.phone ? t.split(' ')[0] : t}`); b.dataset.key = 's:' + c; b.setAttribute('aria-pressed', false); b.onclick = () => gather(long, l, 's:' + c); s.append(b); } if (!s.children.length) s.append(el('span', 'btn', 'Nobody is working right now'));
}
/* The view you arrive at. Until you touch it, it follows the frame it sits in, which may only get its size after opening. */
let arrived = null; const arrive = () => { Object.assign(V.cam, home()); arrived = { ...V.cam }; };
function project(i) { clearTimeout(timer); if (P) { quietly(); Story.hide(); $('.low').classList.remove('off'); if (!list.hidden) shut(); } unpeek(); hover = V.sel = V.pick = kept = null; V.lines = []; tween = glide = null; P = PROJECTS[i]; $('#proj span').textContent = P.m.name; $$('#menu .btn').forEach((b, j) => b.setAttribute('aria-current', j === i)); lay(); for (const o of P.all) if (!o.main) o.v = 0; arrive(); light(); status(); need_(); box.setAttribute('aria-label', `Map of ${P.m.name}: ${P.subs.length} subjects, ${P.all.length - P.subs.length} things. Arrow keys walk it, Enter opens a subject, slash searches.`); }
function picturesReady() { need_(); }
const resized = () => { if (innerWidth === V.w && innerHeight === V.h) return; const still = arrived && ['x', 'y', 'k'].every((a) => arrived[a] === V.cam[a]), was = P.form; size(); lay(); if (still || was !== P.form) arrive(); if (V.pick) Object.assign(V.cam, fit([V.pick])); if (Story.now) Story.draw(); spread = ''; status(); light(); };
/* A frame can get its first size after the page has started, and the browser does not announce that one: so watch the map itself too. */
addEventListener('resize', resized); new ResizeObserver(resized).observe(box);
colours(); size(); project(clamp(+ask.get('project') || 0, 0, PROJECTS.length - 1)); requestAnimationFrame(frame);
