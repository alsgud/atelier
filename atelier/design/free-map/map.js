/* The free-form map: what both takes share. One camera, one set of things, one way to point, open, search and replay;
   vault.js and montage.js only decide how a thing is drawn and where it stands (places come from place.mjs, never from
   here, so nothing on this page can move a thing).
   - Pointing (a mouse resting, or a tap): its picture pops up, its links light up, the rest steps back.
   - Clicking (or a second tap): it opens large, with what it is linked to and why, and Talk about this.
   - Searching: the map itself answers. Clearing brings back exactly the view you had.
   Nothing is sent anywhere, nothing is stored. Task and owner text is untrusted: it only goes in through textContent. */
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rnd = (s) => { let h = hash(s); return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), HOUR = 36e5;
const svg = (d, box = 24, extra = '') => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${extra}</svg>`; return t.content.firstChild; };
const ICON = {
  find: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', down: '<path d="m5 9 7 7 7-7"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', play: '<path d="M8 5.5v13l10-6.5z"/>', pause: '<path d="M8.5 6v12M15.5 6v12"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', whole: '<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>', back: '<path d="m14 6-6 6 6 6"/>', next: '<path d="m10 6 6 6-6 6"/>',
  part: '<circle cx="12" cy="12" r="8.5"/>', idea: '<path d="M6 20V11a6 6 0 0 1 12 0v9z" fill="currentColor"/>', rule: '<path d="M12 4l8 8-8 8-8-8z" fill="currentColor"/>', said: '<path d="M7.5 18.5 4 21l1.4-5A8 7 0 1 1 7.500 18.500z" fill="currentColor"/>', doc: '<path d="M6 3.500h12v17H6z"/>', pic: '<rect x="3" y="5" width="18" height="14" rx="2" fill="currentColor"/><path d="m6 16 4-5 3 3 2-2 3 4" stroke="var(--surface)"/>', task: '<circle cx="12" cy="12" r="5.500" fill="currentColor"/>', piece: '<circle cx="12" cy="12" r="2.800" fill="currentColor"/>',
};
const windowMark = () => { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 16 19" aria-hidden="true"><path class="glass" d="M1.500 17.500V8a6.500 6.500 0 0 1 13 0v9.500z" fill="currentColor" fill-opacity=".55"/><path d="M1.500 17.500V8a6.500 6.500 0 0 1 13 0v9.500zM8 1.500v16M1.500 10h13" fill="none" stroke="currentColor" stroke-width="1.500"/></svg>'; return t.content.firstChild; };
const KIND = { part: ['Subject', 'Subjects'], idea: ['Idea', 'Ideas'], rule: ['Decision', 'Decisions'], said: ['Your words', 'Your words'], pic: ['Picture', 'Pictures'], task: ['Work', 'Work'], doc: ['Paper', 'Papers'], piece: ['Piece', 'Pieces'] };
const ROLE = { builder: 'Builder', designer: 'Designer', frontend: 'Frontend', backend: 'Backend', researcher: 'Researcher', reviewer: 'Reviewer', voice: 'Voice', cognition: 'Cognition', persona: 'Persona', ml: 'ML' };
const STATE = { working: 'Working on it now', review: 'Being checked', stuck: 'Stuck', next: 'Next in line', paused: 'Paused', done: 'Finished' };
const day = (t, now) => { const d = new Date(t), gone = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return gone <= 0 ? 'today' : gone === 1 ? 'yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const ask = new URLSearchParams(location.search), calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
if (ask.get('theme')) document.documentElement.dataset.theme = ask.get('theme');

/* ── The things, ready to draw ── */
const PROJECTS = MAPS.map((m) => {
  const by = {}, all = m.nodes.map((n) => { const [vx, vy] = m.places.vault[n.id], [mx, my, mw, mh, tilt, s] = m.places.montage[n.id], short = n.kind === 'said' && n.words.length > 104 ? n.words.slice(0, 101).replace(/\s+\S*$/, '') + '…' : n.name; return (by[n.id] = { n, id: n.id, kind: n.kind, sub: n.sub, short, tag: n.kind === 'said' ? `“${n.words.length > 34 ? n.words.slice(0, 32).replace(/\s+\S*$/, '').replace(/[.\s…]+$/, '') + '…' : n.words}”` : n.name, state: n.life ? n.state : null, vx, vy, mx, my, mw, mh, tilt, s: s || 1, near: [], a: 1, l: 0, g: 1, la: 0, lit: 0 }); });
  const links = m.links.map((l) => ({ ...l, a: by[l.a], b: by[l.b] })); for (const l of links) { l.a.near.push([l.b, l]); l.b.near.push([l.a, l]); }
  for (const o of all) { o.deg = o.near.length; o.w = m.weight[o.id]; o.r = m.radius[o.id]; o.near.sort((a, b) => b[1].n - a[1].n); o.find = [o.n.name, o.n.words, o.n.line, KIND[o.kind][0]].map((s) => fold(s || '')); }
  return { m, by, all, links, subs: all.filter((o) => o.n.main), now: m.now };
});
function fold(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'"); }

const box = $('#map'), g = box.getContext('2d'), TAKES = { vault: Vault, montage: Montage };
const V = { cam: { x: 0, y: 0, k: 1 }, w: 0, h: 0, col: {}, dim: 0, lines: [], lineIn: 0, tags: [], cards: [], sel: null, focus: null, touch: matchMedia('(pointer: coarse)').matches, time: 0 };
let P, take, hover = null, query = '', hits = [], group = null, kept = null, need = true, last = 0, tween = null, glide = null, mouse = null, opened = null, trail = [];

V.toScreen = (x, y) => [(x - V.cam.x) * V.cam.k + V.w / 2, (y - V.cam.y) * V.cam.k + V.h / 2];
V.toMap = (x, y) => [(x - V.w / 2) / V.cam.k + V.cam.x, (y - V.h / 2) / V.cam.k + V.cam.y];
V.sees = (x, y, r) => { const [a, b] = V.toScreen(x, y), q = r * V.cam.k; return a > -q && b > -q && a < V.w + q && b < V.h + q; };
V.step = (ms) => (calm() ? 1 : 1 - Math.exp(-V.dt / ms));
V.lens = () => (opened ? null : V.touch ? [V.w / 2, V.h / 2] : mouse);
V.fresh = (o) => { const s = V.stateOf(o), t = V.stateAt; return o.state ? s === 'done' && (V.time || P.now) - t < 24 * HOUR : o.kind === 'idea' && !o.n.open && P.now - o.n.t < 24 * HOUR; };
V.stateOf = (o) => { V.stateAt = o.n.t; if (!V.time || !o.n.life) return o.state; let s = null; for (const [t, k] of o.n.life) if (t <= V.time) { s = k; V.stateAt = t; } return s; };
const T = () => TAKES[take], at = (o) => T().at(o), need_ = () => { if (!need) { need = true; requestAnimationFrame(frame); } };

/* Small pictures first; a large one only when it is really shown large. */
const IMG = {}; const bag = () => window.PICS?.[PROJECTS.indexOf(P)] || {}, big = () => window.LARGE?.[PROJECTS.indexOf(P)] || {};
const image = (key, src) => { if (IMG[key]) return IMG[key]; if (!src) return null; const i = (IMG[key] = new Image()); i.onload = () => { i.ok = 1; need_(); }; i.src = src; return i; };
V.picture = (o, wide) => { const p = P.m.name, dpr = V.dpr, s = image(p + 's' + o.id, bag()[o.id]); if (wide * dpr > 420) { const l = image(p + 'l' + o.id, big()[o.id]); if (l?.ok) return l; } return s?.ok ? s : null; };
const src = (o, l) => (l && big()[o.id]) || bag()[o.id] || '';

function colours() {
  const c = getComputedStyle(document.documentElement), v = (n) => c.getPropertyValue(n).trim();
  Object.assign(V.col, { board: v('--board'), chalk: v('--chalk'), chalk2: v('--chalk-2'), pencil: v('--pencil'), mid: v('--text-3'), part: v('--surface-selected'), active: v('--active'), needs: v('--needs'), done: v('--done'), ring: v('--focus-ring'), glow: v('--glow'), paper: v('--paper'), paperInk: v('--paper-ink'), edge: v('--paper-edge'), old: v('--paper-old'), oldInk: v('--paper-old-ink'), sheet: v('--sheet'), sheetInk: v('--sheet-ink'), line: v('--sheet-line'), photo: v('--photo-edge'), tag: v('--surface'), tape: document.documentElement.dataset.theme === 'light' ? 'rgba(160,172,186,.55)' : 'rgba(190,200,212,.42)', sans: v('--font-sans'), serif: v('--font-display'), hand: v('--font-hand') });
  const s = (V.shade = document.createElement('canvas')); s.width = s.height = 96; const q = s.getContext('2d'); q.filter = 'blur(9px)'; q.fillStyle = v('--shadow-ink'); q.fillRect(16, 16, 64, 64);
}
function size() { V.dpr = Math.min(2, devicePixelRatio || 1); V.w = innerWidth; V.h = innerHeight; box.width = V.w * V.dpr; box.height = V.h * V.dpr; need_(); }

/* ── The camera ── */
const pad = () => { const said = query || group ? 48 : 0; return V.w < 768 ? [118 + said, 14, 74, 14] : [84 + said, list.hidden ? 30 : 410, 76, 30]; };
function bounds(list) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const o of list) { const [x, y] = at(o), w = take === 'vault' ? 40 : o.mw / 2, h = take === 'vault' ? 24 : o.mh / 2; a = Math.min(a, x - w); b = Math.min(b, y - h); c = Math.max(c, x + w); d = Math.max(d, y + h); } return [a, b, c, d]; }
function fit(list, most = 1.5) { const [a, b, c, d] = bounds(list), [t, r, e, l] = pad(), k = clamp(Math.min((V.w - l - r) / (c - a), (V.h - t - e) / (d - b)), 0.04, most); return { k, x: (a + c) / 2 + (r - l) / 2 / k, y: (b + d) / 2 + (e - t) / 2 / k }; }
const limits = () => { const k = fit(P.all).k; return [k * 0.75, take === 'vault' ? 4.5 : 2.6]; };
const ease = (t) => 1 - Math.pow(1 - t, 3.4);
function fly(to, ms = 620) { glide = null; if (calm() || !ms) { Object.assign(V.cam, to); tween = null; moved(); need_(); return; } tween = { from: { ...V.cam }, to, t: 0, ms }; need_(); }
function zoom(f, x = V.w / 2, y = V.h / 2, soft) { const [lo, hi] = limits(), base = tween && soft ? tween.to : V.cam, k = clamp(base.k * f, lo, hi), mx = (x - V.w / 2) / base.k + base.x, my = (y - V.h / 2) / base.k + base.y, to = { k, x: mx - (x - V.w / 2) / k, y: my - (y - V.h / 2) / k }; if (soft) fly(to, 260); else { tween = null; Object.assign(V.cam, to); moved(); need_(); } }
const start = () => { const all = fit(P.all); if (V.w >= 768) return all; const [z1, z2, z3, z4] = bounds(P.all), k = Math.min(all.k * 2.6, (V.h - 200) / (z4 - z2)), b = busy()[0] || P.subs[0], [bx, y] = at(b), [t, r, e, l] = pad(), [a0, c, d0, f] = bounds(P.all), beside = take === 'montage' ? 44 / k : 0, a = a0 - beside, d = d0 + beside, hw = (V.w - l - r) / 2 / k, hh = (V.h - t - e) / 2 / k, mid = (v, lo, hi, q) => (hi - lo < q * 2 ? (lo + hi) / 2 : clamp(v, lo + q, hi - q)); /* Of all the views that hold what needs you, the one with the most in it, never half of an empty screen. */ let x = mid(bx, a, d, hw), most = -1; for (let i = -12; i <= 12; i++) { const q = mid(bx + (i / 12) * (hw - (take === 'montage' ? 96 : 44) / k), a, d, hw), n = P.all.filter((o) => Math.abs(at(o)[0] - q) < hw).length - Math.abs(i) * 0.1; if (n > most) { most = n; x = q; } } return { k, x, y: mid(y, c, f, hh) + (e - t) / 2 / k }; };

/* ── Who is lit ── */
const busy = () => P.all.filter((o) => ['working', 'review', 'stuck'].includes(V.stateOf(o))).sort((a, b) => (V.stateOf(b) === 'stuck') - (V.stateOf(a) === 'stuck'));
function light() {
  const from = hover || V.sel, core = from ? [from] : group ? group.list : hits.length ? hits : query ? [] : null, set = new Set(core || []), old = V.lines[0];
  for (const o of P.all) o.lit = set.has(o) ? 2 : 0;
  V.focus = core; V.lines = [];
  if (from) for (const [b, l] of from.near) { b.lit = Math.max(b.lit, 1); V.lines.push(l); }
  else if (core) for (const l of P.links) if (l.a.lit === 2 && l.b.lit === 2) V.lines.push(l);
  if (V.lines[0] !== old) V.lineIn = 0;
  need_();
}

/* ── Drawing ── */
let sharp = 0, spare = 0; // V.zooming: until a moment after the size last changed
function making() {
  clearTimeout(spare); if (take !== 'montage') return; const left = P.all.filter((o) => !o.still && o.kind !== 'pic' && o.kind !== 'part').sort((a, b) => Math.hypot(a.mx - V.cam.x, a.my - V.cam.y) - Math.hypot(b.mx - V.cam.x, b.my - V.cam.y)); let i = 0;
  const some = () => { if (tween || glide || V.moving) { spare = setTimeout(some, 200); return; } const t = performance.now(); while (i < left.length && performance.now() - t < 5) Montage.make(V, left[i++]); if (i < left.length) spare = setTimeout(some, 24); }; spare = setTimeout(some, 350);
}
function frame(now) {
  need = false; if (V.cam.k !== V.was) { V.zooming = V.was !== undefined; V.was = V.cam.k; clearTimeout(sharp); sharp = setTimeout(() => { V.zooming = false; need_(); }, 140); } V.dt = Math.min(50, now - last || 16); last = now; let more = false;
  if (tween) { tween.t += V.dt / tween.ms; const q = ease(Math.min(1, tween.t)), { from: a, to: b } = tween, k = a.k * Math.pow(b.k / a.k, q), s = Math.abs(b.k / a.k - 1) < 0.01 ? q : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k); V.cam.k = k; V.cam.x = a.x + (b.x - a.x) * s; V.cam.y = a.y + (b.y - a.y) * s; if (tween.t >= 1) { Object.assign(V.cam, b); tween = null; } more = true; moved(); }
  if (glide) { V.cam.x -= (glide.x * V.dt) / V.cam.k; V.cam.y -= (glide.y * V.dt) / V.cam.k; const f = Math.exp(-V.dt / 190); glide.x *= f; glide.y *= f; if (Math.hypot(glide.x, glide.y) < 0.02) glide = null; more = true; moved(); }
  const f = V.focus, q = V.step(70), rest = hover && !V.sel && !hits.length ? 0.42 : 0.24, slow = V.step(hover && !V.sel ? 130 : 75); // passing over things must not make the whole map flash
  const aim = (o, key, want, s) => { if (Math.abs(o[key] - want) > 0.004) { o[key] += (want - o[key]) * s; more = true; } else o[key] = want; };
  aim(V, 'dim', f ? 1 : 0, q); aim(V, 'lineIn', V.lines.length ? 1 : 0, V.step(take === 'vault' ? 60 : 120));
  for (const o of P.all) { aim(o, 'a', !f || o.lit === 2 ? 1 : o.lit ? 0.96 : o.n.main ? Math.max(rest, 0.5) : rest, slow); aim(o, 'l', o === hover || o === V.sel ? 1 : hits.length && o.lit === 2 && !group ? 0.45 : 0, V.step(55)); aim(o, 'g', V.time && born(o) > V.time ? 0 : 1, V.step(110)); }
  const d = V.dpr; g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = V.col.board; g.fillRect(0, 0, V.w, V.h);
  const { x, y, k } = V.cam; g.setTransform(k * d, 0, 0, k * d, (V.w / 2 - x * k) * d, (V.h / 2 - y * k) * d); T().draw(g, V, P);
  g.setTransform(d, 0, 0, d, 0, 0); ties(); strings(); if (T().names(g, V, P) || V.more) more = true; V.more = false;
  if (more) need_(); else if (!window.settled && V.w) { window.settled = 1; }
}
/* In the vault, a mark that had to stand beside its dot is tied to it by a thin line. */
function ties() { if (take !== 'vault') return; g.lineWidth = 1.5; for (const [o] of marks) { const p = stands.of?.get(o); if (!p || (p[0] === -16 && p[1] === -16)) continue; const [x, y] = V.toScreen(o.vx, o.vy), [a, c, w] = p; g.strokeStyle = V.stateOf(o) === 'stuck' ? V.col.needs : V.col.active; g.globalAlpha = V.focus && !o.lit ? 0.3 : 0.85; g.beginPath(); g.moveTo(x, y); g.lineTo(x + clamp(0, a + 16, a + w - 16), y + c + 16); g.stroke(); } g.globalAlpha = 1; }
/* A thin line from each picture that popped up to the thing it belongs to. */
function strings() { if (!pops.length) return; g.strokeStyle = V.col.chalk2; g.lineWidth = 1.2; for (const p of pops) { const [x, y] = V.toScreen(...at(p.o)); g.globalAlpha = 0.7; g.beginPath(); g.moveTo(x, y); g.lineTo(clamp(x, p.x + 10, p.x + p.w - 10), clamp(y, p.y + 6, p.y + p.h - 6)); g.stroke(); } g.globalAlpha = 1; }

/* ── Agents at work: small lit windows that stay readable at any distance ── */
const crew = $('#crew'), marks = new Map();
/* Where an agent's mark stands: on or beside its own thing, wherever it hides least; never on another mark, and a
   subject's name or your own words count most. Settled once per step of zoom and kept for as long as the mark shows, so
   it holds still while you drag or point, and during a replay when others come and go. */
const COVERS = { part: 6, said: 3, rule: 3, idea: 3, pic: 1.5, task: 0.4, doc: 0.4, piece: 1 }; let stands = {};
function stand(o, wide, mode) {
  const n = Math.round(Math.log2(V.cam.k) * 3), step = [take, mode, n, P.m.name].join(), had = (stands.step === step ? stands : (stands = { step, of: new Map() })).of, K = 2 ** (n / 3);
  if (!had.has(o) && take === 'vault') {
    const s = Vault.sides(g, V, P), near = [], r = o.r * K, off = (b) => [(b.vx - o.vx) * K, (b.vy - o.vy) * K]; let best = null;
    for (const b of P.all) if (b !== o) { const [x, y] = off(b), q = b.r * K; near.push([b.n.main ? 30 : b.kind === 'pic' ? 1.5 : 0.8, x - q, y - q, x + q, y + q]); if (b.n.main) { const px = Vault.size(b, K), w = b.unit * px; near.push([8, ...Vault.frame(Vault.spot(b, s.get(b), x, y, K, px, w), w, px)]); } }
    for (const [b, [x, y, W]] of had) { const [a, c] = off(b); near.push([40, a + x - 3, c + y - 3, a + x + W + 3, c + y + 35]); }
    for (const y of [-16, r + 4, -r - 36, r + 22, -r - 54, r + 40, -r - 72]) for (const x of [-16, -wide / 2, 16 - wide, r + 4, -wide - r - 4]) { let cost = Math.hypot(x + clamp(-x, 16, wide - 16), y + 16) * 9; /* how far its nearest end is from its own dot */ for (const [c, a, b, d, e] of near) cost += c * Math.max(0, Math.min(x + wide, d) - Math.max(x, a)) * Math.max(0, Math.min(y + 32, e) - Math.max(y, b)); if (!best || cost < best[0]) best = [cost, x, y]; }
    had.set(o, [best[1], best[2], wide]);
  }
  if (!had.has(o)) {
    const w = o.mw * K, h = o.mh * K, box = (b, x, y) => [x - (b.mw * K) / 2, y - (b.mh * K) / 2, x + (b.mw * K) / 2, y + (b.mh * K) / 2], near = P.all.filter((b) => b !== o).map((b) => [COVERS[b.kind] || 1, ...box(b, (b.mx - o.mx) * K, (b.my - o.my) * K)]);
    for (const [b, [x, y, W]] of had) near.push([40, (b.mx - o.mx) * K + x, (b.my - o.my) * K + y, (b.mx - o.mx) * K + x + W, (b.my - o.my) * K + y + 32]);
    let best = null; const rows = [-h / 2 - 34, -16, h / 2 + 2], cols = [-w / 2 - wide - 4, -w / 2, -wide / 2, w / 2 - wide, w / 2 + 4];
    for (const y of rows) for (const x of cols) { let cost = Math.hypot(x + wide / 2, y + 16) * 3 + (K > limits()[0] * 2.4 && y === -16 && Math.abs(x + wide / 2) < (w + wide) / 2 - 2 ? 3000 : 0); for (const [c, a, b, d, e] of near) cost += c * Math.max(0, Math.min(x + wide, d) - Math.max(x, a)) * Math.max(0, Math.min(y + 32, e) - Math.max(y, b)); if (!best || cost < best[0]) best = [cost, x, y]; }
    had.set(o, [best[1], best[2], wide]);
  }
  const [x, y] = had.get(o); return [x + 16, y + 16];
}
function team() {
  const now = busy(); for (const [o, m] of marks) if (!now.includes(o)) { m.remove(); marks.delete(o); stands.of?.delete(o); }
  for (const o of now) { const s = V.stateOf(o); let m = marks.get(o); if (!m) { m = el('button', 'live', windowMark(), el('b', '', ROLE[o.n.role] || 'Agent'), el('span', '', o.n.name)); m.onclick = (e) => { e.stopPropagation(); tapped(o); }; m.onpointerenter = (e) => e.pointerType === 'mouse' && point(o); m.onpointerleave = (e) => e.pointerType === 'mouse' && point(null); crew.append(m); marks.set(o, m); } m.classList.toggle('stuck', s === 'stuck'); $('b', m).textContent = s === 'stuck' ? 'Stuck' : ROLE[o.n.role] || 'Agent'; m.setAttribute('aria-label', `${s === 'stuck' ? 'Stuck' : ROLE[o.n.role] || 'Agent'}: ${o.n.name}`); }
  moved();
}
function moved() {
  V.tags = []; const whole = limits()[0] / 0.75, plain = V.cam.k < whole * 1.7, small = V.w < 768 && V.cam.k < whole * 3.4;
  for (const [o, m] of marks) { const [x0, y0] = V.toScreen(...at(o)), full = !small && !plain && take === 'vault', role = (ROLE[o.n.role] || 'Agent').length, wide = small ? 32 : take === 'montage' ? 104 : 46 + 6.8 * (role + (full ? o.n.name.length + 1.5 : 0)), [a, c] = stand(o, wide, small ? 's' : full ? 'f' : 'p'), x = x0 + a, y = y0 + c; V.tags.push([x - 18, y - 18, x + wide - 14, y + 18]); m.classList.toggle('small', small); m.classList.toggle('plain', (plain || take === 'montage') && o !== hover); m.classList.toggle('back', !!V.focus && !o.lit); m.style.transform = `translate(${x}px,${y}px)`; }
  if (peek) peekAt(); if (pops.length && (tween || glide || V.moving)) pops.forEach(popAt);
}

/* ── What a thing has to show ── */
function look(o) {
  if (o.kind === 'pic') return [o, ...o.near.filter(([b]) => b.kind === 'pic').map(([b]) => b)];
  const own = o.near.filter(([b]) => b.kind === 'pic').map(([b]) => b).sort((a, b) => (b.n.big || 0) - (a.n.big || 0) || b.n.t - a.n.t); if (own.length || o.kind === 'part' || o.kind === 'piece') return own;
  return o.near.filter(([b]) => b.kind === 'idea' || b.kind === 'task').flatMap(([b]) => b.near.filter(([c]) => c.kind === 'pic' && c.sub === o.sub).map(([c]) => c)).filter((c, i, l) => l.indexOf(c) === i).sort((a, b) => b.n.t - a.n.t).slice(0, 3);
}
const quote = (o) => (o.n.said ? o.n.words : null);
function about(o) {
  const n = o.n, when = n.t ? day(n.t, P.now) : '';
  switch (o.kind) {
    case 'part': return n.line; case 'piece': return n.line;
    case 'idea': return n.open ? 'Your idea, still open' : `Your idea, ${n.status === 'withdrawn' ? 'set aside' : 'done'}${when ? ' ' + when : ''}`;
    case 'rule': return `Your decision, ${when}`; case 'said': return `You said this ${when}`; case 'pic': return `${P.by[o.sub].n.name}, ${when}`; case 'doc': return n.line || `A paper about ${P.by[o.sub].n.name}`;
    case 'task': return `${ROLE[n.role] || 'Agent'}: ${(STATE[V.stateOf(o)] || 'Not started').toLowerCase()}${V.stateOf(o) === 'done' ? ' ' + when : ''}`;
  }
}

/* ── A picture popping up beside what you point at ── */
const air = $('#air'); let peek = null, timer = 0;
function caption(o, full) {
  const c = el('div', 'cap'), q = quote(o), pics = look(o), own = o.kind === 'pic' || !pics.length;
  if (q) c.append(el('p', 'hand', `“${q.length > (full ? 230 : 120) ? q.slice(0, full ? 226 : 116).replace(/[\s.]+\S*$/, '').replace(/[.\s]+$/, '') + '…' : q}”`)); if (o.kind !== 'said') c.prepend(el('b', '', o.n.name));
  c.append(about(o)); if (!own) c.append(el('span', '', `. Picture: ${pics[0].n.name}`)); return c;
}
function pop(o) {
  const pics = look(o).slice(0, 3), phone = V.w < 768, p = el(V.touch ? 'button' : 'div', `pop${pics.length ? '' : ' said'}${V.touch ? ' tap' : ''}`);
  if (pics.length) { const fan = el('div', 'fan'); pics.forEach((x) => { const i = new Image(); i.alt = ''; i.src = src(x, x === pics[0]); fan.append(i); }); const im = V.picture(pics[0], 0), a = clamp(im ? im.naturalWidth / im.naturalHeight : 1.4, 0.62, 2.3), room = phone ? 250 : Math.min(290, V.h * 0.42); let h = Math.min(room, (phone ? 270 : 330) / a), w = Math.max(h * a, 200); p.style.setProperty('--w', w + 'px'); p.style.setProperty('--h', h + 'px'); p.append(fan); } else p.style.setProperty('--w', Math.min(phone ? 280 : 310, V.w - 24) + 'px');
  p.append(caption(o, !pics.length)); const came = performance.now(); if (V.touch) p.onclick = () => performance.now() - came > 350 && open(o); return p; // the tap that brought it must not also open it
}
function point(o, now) {
  if (o === hover && !now) return; hover = o; clearTimeout(timer); box.classList.toggle('on', !!o); light(); moved();
  const show = () => { if (peek) { const q = peek.e; q.classList.remove('in'); setTimeout(() => q.remove(), 170); peek = null; } if (!o) return; const e = pop(o); air.append(e); e.style.transition = 'none'; peek = { o, e, w: e.offsetWidth, h: e.offsetHeight }; peekAt(); e.getBoundingClientRect(); e.style.transition = ''; e.classList.add('in'); }; // it grows out of the thing itself, never flies in from a corner
  if (now || calm()) show(); else timer = setTimeout(show, o ? (peek ? 45 : 90) : 60);
}
function peekAt() { // beside the thing, never over it, always whole
  const { o, e, w, h } = peek, [x, y] = V.toScreen(...at(o)), k = V.cam.k, rx = (take === 'vault' ? o.r * 1.4 : Math.min(o.mw / 2, V.w / k / 3)) * k + 16, ry = (take === 'vault' ? o.r * 1.4 : Math.min(o.mh / 2, V.h / k / 3)) * k + 16, [t, r, b, l] = pad(), top = t - (V.w < 768 ? 2 : 14), low = V.h - b + 8 - h, right = V.w - 10 - w;
  const tries = [[x + rx, y - h * 0.42], [x - rx - w, y - h * 0.42], [x - w / 2, y - ry - h], [x - w / 2, y + ry + (take === 'vault' ? 18 : 0)]]; if (V.w < 768) tries.unshift(tries.pop(), tries.pop());
  let best = null; for (const [i, [a, c]] of tries.entries()) { const px = clamp(a, 10, Math.max(10, right)), py = clamp(c, top, Math.max(top, low)), over = Math.max(0, Math.min(px + w, x + rx * 0.8) - Math.max(px, x - rx * 0.8)) * Math.max(0, Math.min(py + h, y + ry * 0.8) - Math.max(py, y - ry * 0.8)), hides = P.all.filter((z) => z.lit === 1 && z !== o).slice(0, 40).filter((z) => { const [zx, zy] = V.toScreen(...at(z)); return zx > px - 8 && zx < px + w + 8 && zy > py - 8 && zy < py + h + 8; }).length, s = over * 0.05 + Math.abs(px - a) + Math.abs(py - c) * 0.6 + i * 6 + hides * 60; if (!best || s < best[2]) best = [px, py, s]; }
  const [px, py] = best; e.style.setProperty('--x', `${px}px`); e.style.setProperty('--y', `${py}px`); e.style.setProperty('--ox', `${clamp(x - px, 0, w)}px`); e.style.setProperty('--oy', `${clamp(y - py, 0, h)}px`);
}
function select(o, show = true) { V.sel = o; if (o) say(`${KIND[o.kind][0]}: ${o.n.name}. ${about(o)}. ${o.deg} links.`); if (show) point(o, 1); else light(); }
/* A tap is pointing; a second tap on the same thing opens it. */
function tapped(o) { if (!V.touch) return open(o); if (V.sel === o) return open(o); select(o); }
function go(o) { const [lo] = limits(), k = clamp(V.cam.k, take === 'vault' ? 0.95 : 0.42, 1.6), [x, y] = at(o); fly({ k: Math.max(k, lo), x: V.w < 768 ? x : x + 60 / k, y: V.w < 768 ? y - 90 / k : y }); select(o); }

/* ── Search: the map answers ── */
let pops = [], qTimer = 0;
function find(text) {
  const words = fold(text).split(/[^\p{L}\p{N}']+/u).filter(Boolean).map((w) => (w.length > 4 ? w.replace(/(?:es|s)$/, '') : w)); if (!words.length) return [];
  const test = words.map((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u')), out = [];
  for (const o of P.all) { let s = 0; for (const t of test) { const i = o.find.findIndex((f) => t.test(f)); if (i < 0) { s = 0; break; } s += [6, 3, 2, 0.6][i]; } if (s > (test.length * 1) - 0.01) out.push([o, s + o.w / 60]); }
  return out.sort((a, b) => b[1] - a[1]).map(([o]) => o);
}
function search(text) {
  const had = !!(query || group); query = text.trim(); group = null; $('#clear').hidden = !text; V.sel = null; point(null, 1); if (query && !had) kept = { ...(tween ? tween.to : V.cam) };
  hits = query ? find(query) : []; pressed(); answer(query ? `“${query}”` : '');
}
function gather(name, list, key) { if (group?.key === key) return clear(); if (!query && !group) kept = { ...(tween ? tween.to : V.cam) }; group = { name, list, key }; hits = list; V.sel = null; point(null, 1); pressed(); answer(name); }
function answer(name) {
  const f = $('#found'); wipe(); light(); moved(); if (!name) { f.hidden = true; if (kept) { fly(kept); kept = null; } return; }
  f.hidden = false; const c = {}; for (const o of hits) c[o.kind] = (c[o.kind] || 0) + 1; const kinds = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, V.w < 768 ? 2 : 4).map(([k, n]) => `${n} ${(k === 'task' ? ['task', 'tasks'] : k === 'said' ? ['of your words', 'of your words'] : KIND[k])[n > 1 ? 1 : 0].toLowerCase()}`);
  const p = $('p', f); p.textContent = ''; if (hits.length) p.append(el('b', '', `${hits.length} ${hits.length > 1 ? 'things' : 'thing'}`), kinds.length && !group ? `: ${kinds.join(', ')}` : ''); else p.append(el('b', '', 'Nothing here says that.'), ' Try one shorter word.'); $$('.step', f).forEach((b) => (b.hidden = hits.length < 2)); say(p.textContent);
  if (!hits.length) return; const cam = fit(gathered(), take === 'vault' ? 1.7 : 0.9); far(cam, p); fly(cam); setTimeout(() => { if (hits.length && (query || group)) spread(); }, calm() ? 0 : 430);
}
/* Look where the answers are thickest. Answers scattered over the whole map would otherwise be shown as specks. */
function gathered() {
  const enough = take === 'vault' ? 0.85 : 0.42, mid = (l, i) => l.map((o) => at(o)[i]).sort((a, b) => a - b)[l.length >> 1]; let l = hits.slice(0, 16); const least = Math.max(3, Math.ceil(l.length * 0.5));
  while (l.length > least && fit(l).k < enough) { const [x, y] = [mid(l, 0), mid(l, 1)], away = (o) => Math.hypot(at(o)[0] - x, at(o)[1] - y); l = l.sort((a, b) => away(a) - away(b)).slice(0, -1); } return l;
}
function far(cam, p) { const n = hits.filter((o) => { const [x, y] = at(o); return Math.abs(x - cam.x) * cam.k > V.w / 2 || Math.abs(y - cam.y) * cam.k > V.h / 2; }).length; if (n) p.append(`, ${n} further out`); }
/* The best answers bring their pictures with them, each beside its own thing and never over another. */
function spread() {
  wipe(); const cam = tween ? tween.to : V.cam, S = (o) => { const [x, y] = at(o); return [(x - cam.x) * cam.k + V.w / 2, (y - cam.y) * cam.k + V.h / 2]; }, phone = V.w < 768, most = phone ? 3 : V.w > 1200 ? 7 : 5, used = new Set(), put = [], [t, , b] = pad();
  const lit = new Set(hits), tall = take === 'montage' ? P.all.filter((z) => z.n.main || lit.has(z)).map((z) => { const [zx, zy] = S(z), a = (z.mw * cam.k) / 2, e = (z.mh * cam.k) / 2; return [z.n.main ? 14 : z.kind === 'pic' ? 9 : 4, zx - a, zy - e, zx + a, zy + e]; }) : []; // on the montage things have a real size: keep off subjects' names first, then the pictures and words that were found
  for (const o of hits) {
    if (pops.length >= most) break; const pic = look(o).find((p) => !used.has(p)), mine = o.kind === 'idea' ? o.n.words : quote(o), text = !pic && mine && !look(o).length && !(take === 'montage' && o.mh * cam.k > 40) ? mine : null; if ((!pic && !text) || (o.kind === 'part' && hits.length > 3)) continue; const [x, y] = S(o); if (x < 0 || y < t || x > V.w || y > V.h - b) continue;
    const own = o.kind === 'pic'; if (take === 'montage' && own && o.mw * cam.k > 96) { used.add(pic); continue; } // already there, large enough to see
    const im = pic && V.picture(pic, 0), a = clamp(im ? im.naturalWidth / im.naturalHeight : 1.4, 0.7, 2.1), h = phone ? 92 : 124, w = text ? (phone ? 168 : 196) : Math.max(h * a, 104), cut = text && (text.length > 72 ? text.slice(0, 70).replace(/[\s.,]+\S*$/, '') + '…' : text), H = text ? Math.ceil(cut.length / (phone ? 14.5 : 18)) * 21 + 42 : h + (o.n.name.length * 6.2 > w - 16 ? 44 : 28); let best = null;
    for (let i = 0; i < 40; i++) { const an = i * 2.399 + 0.6, d = 52 + i * 5.5, px = x + Math.cos(an) * (d + w / 2) - w / 2, py = y + Math.sin(an) * (d + H / 2) - H / 2; if (px < 10 || py < t || px + w > V.w - 10 || py + H > V.h - b) continue; if (put.some((q) => px < q[0] + q[2] + 9 && px + w + 9 > q[0] && py < q[1] + q[3] + 9 && py + H + 9 > q[1])) continue; const cover = take === 'montage' ? tall.reduce((n, [c, a, e, x2, y2]) => n + c * Math.max(0, Math.min(px + w, x2) - Math.max(px, a)) * Math.max(0, Math.min(py + H, y2) - Math.max(py, e)), 0) / (w * H) : hits.filter((z) => { const [zx, zy] = S(z); return zx > px - 6 && zx < px + w + 6 && zy > py - 6 && zy < py + H + 6; }).length + 3 * P.subs.filter((z) => { const [zx, zy] = S(z), r = take === 'vault' ? 26 : 14; return zx > px - 40 && zx < px + w + 40 && zy > py - r - 10 && zy < py + H + r; }).length, s = d + cover * 34; if (!best || s < best[2]) best = [px, py, s]; }
    if (!best) continue; if (pic) used.add(pic); put.push([best[0], best[1], w, H]); const e = el('button', `pop mini${text ? ' note' : ''}`), f = el('div', 'fan'), i = new Image(); if (text) { e.style.height = H + 'px'; e.append(el('span', '', quote(o) ? `“${cut}”` : cut), el('small', '', about(o))); } else { i.alt = ''; i.src = src(pic); f.append(i); e.append(f, el('div', 'cap', o.n.name)); } e.style.setProperty('--w', w + 'px'); e.style.setProperty('--h', h + 'px'); const p = { o, e, w, h: H, x: best[0], y: best[1], dx: best[0] - x, dy: best[1] - y }; e.style.setProperty('--ox', `${x - p.x}px`); e.style.setProperty('--oy', `${y - p.y}px`);
    e.onclick = () => open(o); e.onpointerenter = (v) => v.pointerType === 'mouse' && ((hover = o), light()); e.onpointerleave = (v) => v.pointerType === 'mouse' && ((hover = null), light()); air.append(e); pops.push(p); popAt(p, 1); e.getBoundingClientRect(); setTimeout(() => e.classList.add('in'), calm() ? 0 : (pops.length - 1) * 45);
  }
  need_();
}
function popAt(p, first) { if (first !== 1) { const [x, y] = V.toScreen(...at(p.o)); p.x = x + p.dx; p.y = y + p.dy; } p.e.style.setProperty('--x', `${p.x}px`); p.e.style.setProperty('--y', `${p.y}px`); if (first !== 1) p.e.style.transition = 'none'; cards(); }
const cards = () => (V.cards = pops.map((p) => [p.x - 2, p.y - 2, p.x + p.w + 2, p.y + p.h + 2]));
function wipe() { for (const p of pops) p.e.remove(); pops = []; V.cards = []; need_(); }
function clear() { $('#q').value = ''; search(''); }
function step(d) { const i = hits.indexOf(V.sel), o = hits[(i + d + hits.length) % hits.length]; wipe(); go(o); }
const pressed = () => { $$('[data-key]').forEach((b) => b.setAttribute('aria-pressed', group?.key === b.dataset.key)); };

/* ── Opened large ── */
const sheet = $('#open');
const glyph = (o) => el('i', '', svg(ICON[o.kind]));
function row(o, why) { const p = o.kind === 'pic' ? o : null, i = p ? Object.assign(new Image(), { src: src(p), alt: '' }) : glyph(o), s = el('span', '', o.kind === 'said' ? `“${o.short}”` : o.n.name); if (why) s.append(el('small', '', why)); const b = el('button', 'to', i, s); b.dataset.id = o.id; return b; }
function open(o, back) {
  if (!o) return; if (opened && !back) trail.push(opened); if (!opened) trail = []; const fresh = !opened; opened = o; V.sel = o; point(null, 1); wipe(); const inner = $('.sheet', sheet); inner.textContent = ''; inner.scrollTop = 0; inner.setAttribute('aria-label', o.n.name);
  const n = o.n, pics = look(o), stage = el('div', 'stage'), side = el('div', 'side'), q = quote(o);
  if (pics.length) {
    const im = new Image(), cap = el('figcaption'), strip = el('div', 'more'), show = (p) => { im.src = src(p, 1); im.alt = p.n.name; cap.textContent = p === o ? '' : p.n.name; $$('button', strip).forEach((b) => b.setAttribute('aria-current', b.dataset.id === p.id)); stage.shown = p; };
    stage.append(el('figure', '', im, cap)); if (pics.length > 1) { for (const p of pics.slice(0, 6)) { const b = el('button', '', Object.assign(new Image(), { src: src(p), alt: p.n.name })); b.dataset.id = p.id; b.onclick = () => show(p); strip.append(b); } stage.append(strip); } show(pics[0]); stage.walk = (d) => { const l = pics.slice(0, 6); show(l[(l.indexOf(stage.shown) + d + l.length) % l.length]); };
  } else { const w = q || (o.kind === 'idea' ? n.words : n.line || n.words || n.name); stage.text = w; stage.append(el('blockquote', `${q || o.kind === 'idea' ? '' : 'print'}${w.length > 190 ? ' long' : ''}`, q ? `“${w}”` : w)); }
  const acts = el('div', 'acts'), btn = (i, t, f) => { const b = el('button', 'btn', svg(ICON[i]), t); b.onclick = f; return b; }; acts.append(trail.length ? btn('back', 'Back', () => open(trail.pop(), 1)) : btn('whole', 'Show on the map', () => { close(); go(o); }), btn('x', 'Close', close));
  const st = o.state && V.stateOf(o), h = el('h2', '', o.kind === 'said' ? 'Your words' : n.name); h.tabIndex = -1;
  side.append(acts, el('p', 'kind', o.kind === 'part' ? 'Subject' : `${KIND[o.kind][0]} in ${P.by[o.sub].n.name}${n.t && o.kind !== 'piece' ? `, ${day(n.t, P.now)}` : ''}`), h);
  const texts = { part: [n.line], piece: [n.line], idea: [n.words, n.open ? 'Still open.' : n.tasks ? `Done. ${n.tasks} ${n.tasks > 1 ? 'tasks' : 'task'} worked on it.` : 'Done.'], rule: [q && pics.length ? `“${q}”` : '', n.line !== q ? n.line : ''], said: [pics.length ? `“${n.words}”` : ''], doc: [n.line], task: [n.words !== n.name ? n.words : ''], pic: [] }[o.kind]; for (const t of texts) if (t && t !== stage.text) side.append(el('p', 'txt', t));
  if (o.state) { const d = el('span', `dot ${st === 'stuck' ? 's' : st === 'working' || st === 'review' ? 'w' : st === 'done' ? 'd' : ''}`); side.append(el('p', 'st', d, `${ROLE[n.role] || 'Agent'}: ${STATE[st] || 'Not started'}`)); }
  const talk = el('button', 'main', 'Talk about this'); talk.onclick = () => chat(o, talk); side.append(talk);
  const seen = {}; for (const [b, l] of o.near) (seen[b.kind] ??= []).push([b, l]);
  for (const k of ['said', 'idea', 'rule', 'task', 'pic', 'part', 'piece', 'doc']) if (seen[k]) { const l = seen[k].sort((a, b) => b[1].n - a[1].n || (b[0].n.t || 0) - (a[0].n.t || 0)), add = (list) => list.map(([b, x]) => row(b, words(o, b, x))); side.append(el('h3', '', KIND[k][l.length > 1 ? 1 : 0]), ...add(l.slice(0, 5))); if (l.length > 5) { const m = el('button', 'btn', `Show ${l.length - 5} more`); m.onclick = () => m.replaceWith(...add(l.slice(5))); side.append(m); } }
  side.onclick = (e) => { const b = e.target.closest('.to'); if (b) open(P.by[b.dataset.id]); }; inner.append(stage, side); sheet.hidden = false; sheet.getBoundingClientRect(); sheet.classList.add('in'); document.body.classList.add('deep'); light(); h.focus({ preventScroll: true }); if (fresh) say('');
}
/* A reason is written from one side. Read from the other, it has to be turned round. */
const TURN = { 'grew into this': 'This grew out of it', 'grew into this, in steps': 'This grew out of it, in steps', 'made after you said this': 'Made after these words', 'you said this about it': 'You said this about it', 'made with this in mind': 'Made with this in mind', 'led to this': 'Led to this' };
function words(me, other, l) {
  const w = l.why, mine = l.a === me, name = (o) => (o.kind === 'said' ? 'your words' : o.n.name);
  if (l.unsure) return `Not confirmed: ${l.a.n.name} ${w} (${l.b.n.name})`;
  if (me.kind === 'part' && other.kind === 'part') return mine ? `This ${w}` : `It ${w}`;
  if (/^(grew|came|then|the same|this look|the look|the drawings|the next|shown|made in|led)/.test(w)) return mine ? (w.startsWith('grew') ? w.replace('grew into this', 'Grew out of this') : w.startsWith('led') ? 'Came next' : cap(w)) : w.startsWith('grew') ? w.replace('grew into this', 'This grew out of it') : w.startsWith('led') ? 'Led to this' : `Before this: ${w}`;
  if (w === 'made after you said this') return mine ? 'Made after you said this' : 'This was made after you said it'; if (w === 'you said this about it') return mine ? 'You said this about it' : 'What you said about this'; if (w === 'made with this in mind') return mine ? 'Made with this in mind' : 'This was made with it in mind';
  if (w === 'made after this decision') return mine ? 'Made after this decision' : 'This was made after it';
  return cap(w);
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function chat(o, b) { const t = el('textarea'), s = el('button', 'main', 'Send to the lead'), note = el('p', ''); t.placeholder = 'What do you want to say about it?'; t.setAttribute('aria-label', `Say something about ${o.n.name}`); s.disabled = true; t.oninput = () => (s.disabled = !t.value.trim()); s.onclick = () => { note.textContent = 'This is a sample, so nothing was sent. In the dashboard this goes to the lead, with this thing and its picture attached.'; say(note.textContent); }; b.replaceWith(el('div', 'talk', t, s, note)); t.focus(); }
function close() { if (!opened) return; const o = opened; opened = null; trail = []; document.body.classList.remove('deep'); sheet.classList.remove('in'); setTimeout(() => { if (!opened) sheet.hidden = true; }, calm() ? 0 : 200); V.sel = null; light(); box.focus({ preventScroll: true }); V.sel = V.touch ? null : o; V.sel = null; light(); if (hits.length) spread(); }

/* What each shape means, and a way to light up all of that kind: under the vault on a wide screen, and in the list. */
function keys(into, also) {
  into.textContent = ''; for (const k of ['idea', 'rule', 'said', 'pic', 'task', 'doc']) { const all = P.all.filter((o) => o.kind === k); if (!all.length) continue; const x = el('button', 'btn', svg(ICON[k]), KIND[k][1]); x.dataset.key = 'k:' + k; x.setAttribute('aria-pressed', group?.key === 'k:' + k); x.onclick = () => { gather(KIND[k][1], all, 'k:' + k); also?.(k); }; into.append(x); }
}

/* ── The plain list: everything, in words ── */
const list = $('#list');
function lists(kind) {
  const b = $('#listed'); b.textContent = ''; keys($('.kinds'), (k) => lists(kind === k ? null : k));
  const from = query ? hits : P.all; for (const s of P.subs) { const l = from.filter((o) => o.sub === s.id && o !== s && (!kind || o.kind === kind)).sort((a, c) => c.w - a.w); if (!l.length && !(query ? hits.includes(s) : !kind)) continue; b.append(el('h3', '', s.n.name), ...(kind ? [] : [row(s)]), ...l.map((o) => row(o))); }
  if (!b.children.length) b.append(el('p', 'foot', 'Nothing here says that.')); b.append(el('p', 'foot', P.m.left ? P.m.left + '.' : ''));
}
$('#listed').onclick = (e) => { const b = e.target.closest('.to'); if (!b) return; if (V.w < 768) shut(); go(P.by[b.dataset.id]); };
const shut = () => { list.hidden = true; $('.lst').focus({ preventScroll: true }); };
$('.lst').onclick = () => { if (!list.hidden) return shut(); lists(group?.key?.startsWith('k:') ? group.key.slice(2) : null); list.hidden = false; list.scrollTop = 0; $('#list .btn').focus({ preventScroll: true }); }; $('#listx').onclick = shut;

/* ── Replay: the last day of real work, on the same map. The camera is yours the whole time. ── */
let steps = [], now = 0, tick = 0;
const born = (o) => (o.n.life ? o.n.life[0][0] : ['pic', 'said', 'rule'].includes(o.kind) ? o.n.t : 0);
function steps_() {
  const from = P.now - 26 * HOUR, s = []; for (const o of P.all) { if (o.n.life) for (const [t, k] of o.n.life) { if (t > from && k !== 'paused' && k !== 'dropped') s.push([t, o, { next: 'is next', working: 'started', review: 'is being checked', stuck: 'is stuck', done: 'finished' }[k]]); } else if (o.n.t > from) s.push([o.n.t, o, { pic: 'New picture', said: 'You said', rule: 'You decided', idea: o.n.open ? '' : 'You said yes to' }[o.kind]]); }
  return s.filter((x) => x[2]).sort((a, b) => a[0] - b[0]);
}
function replay(on) {
  for (const m of marks.values()) m.remove(); marks.clear(); stands = {}; // both ways from a clean start, so afterwards every mark is back where it was
  clearInterval(tick); tick = 0; $('#replay').hidden = !on; $('.low').hidden = on; if (!on) { V.time = 0; team(); light(); $('#play').focus({ preventScroll: true }); return; }
  if (query || group) clear(); V.sel = null; point(null, 1); steps = steps_(); const r = $('#time'); r.max = steps.length; r.value = 0; moment(0); if (steps.length) run(true); else $('#replay b').textContent = 'Nothing happened in the last day.';
}
function run(on) { clearInterval(tick); tick = 0; const b = $('#pause'); b.textContent = ''; b.append(svg(ICON[on ? 'pause' : 'play'])); b.setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) return; if (now >= steps.length) moment(0); tick = setInterval(() => { if (now >= steps.length) return run(false); moment(now + 1); }, 950); }
function moment(i) {
  now = i; $('#time').value = i; const s = steps[i - 1]; V.time = s ? s[0] : (steps[0]?.[0] || P.now) - 1; const [b, p] = [$('#replay b'), $('#replay p')]; const d = new Date(V.time);
  b.textContent = d.toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' }); if (s) { const o = s[1]; p.textContent = o.n.life ? `${ROLE[o.n.role] || 'Agent'} ${s[2]}: ${o.n.name}` : `${s[2]}: ${o.n.name}`; if (s[2] !== 'started') o.l = 1; else o.l = 1; } else p.textContent = steps.length ? `${steps.length} things happened since then` : '';
  $('#time').setAttribute('aria-valuetext', `${b.textContent}. ${p.textContent}`); const o = s?.[1], w = $('#where'); w.hidden = !(o && !V.sees(...at(o), 0)); w.onclick = () => { const [x, y] = at(o); fly({ ...V.cam, x, y }); w.hidden = true; }; team(); light();
}
$('#play').onclick = () => replay(true); $('#stop').onclick = () => replay(false); $('#pause').onclick = () => run(!tick); $('#time').oninput = (e) => { run(false); moment(+e.target.value); };

/* ── Hands: mouse, fingers, wheel ── */
function under(x, y) {
  const [mx, my] = V.toMap(x, y), slack = (V.touch ? 20 : 9) / V.cam.k; let best = null, d0 = 1e9;
  if (take === 'vault') { for (const o of P.all) { if (o.g < 0.5) continue; const d = Math.hypot(o.vx - mx, o.vy - my) - o.r; if (d < slack && d < d0) { d0 = d; best = o; } } return best; }
  const l = P.montage.order; for (let i = l.length - 1; i >= 0; i--) if (l[i].g > 0.5 && Montage.inside(l[i], mx, my, 0)) return l[i]; for (const o of l) { const d = Math.hypot(o.mx - mx, o.my - my); if (Montage.inside(o, mx, my, slack) && d < d0) { d0 = d; best = o; } } return best;
}
const fingers = new Map(); let grip = null, trace = [];
box.addEventListener('pointerdown', (e) => { if (e.button) return; V.touch = e.pointerType !== 'mouse'; try { box.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, [e.clientX, e.clientY]); tween = glide = null; trace = [[e.timeStamp, e.clientX, e.clientY]]; grip = { x: e.clientX, y: e.clientY, moved: fingers.size > 1 }; folded(); });
box.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') { V.touch = false; mouse = [e.clientX, e.clientY]; }
  const f = fingers.get(e.pointerId); if (!f) { if (e.pointerType === 'mouse' && !tween) { point(under(e.clientX, e.clientY) || null); if (take === 'vault') need_(); } return; }
  const to = [e.clientX, e.clientY]; if (fingers.size === 1) { if (!grip.moved && Math.hypot(to[0] - grip.x, to[1] - grip.y) < (V.touch ? 9 : 4)) return; if (!grip.moved) { grip.moved = true; V.moving = true; box.classList.add('drag'); if (!V.touch) point(null, 1); } V.cam.x -= (to[0] - f[0]) / V.cam.k; V.cam.y -= (to[1] - f[1]) / V.cam.k; trace.push([e.timeStamp, ...to]); fingers.set(e.pointerId, to); }
  else { const other = [...fingers].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(f[0] - other[0], f[1] - other[1]), d1 = Math.hypot(to[0] - other[0], to[1] - other[1]), m0 = [(f[0] + other[0]) / 2, (f[1] + other[1]) / 2], m1 = [(to[0] + other[0]) / 2, (to[1] + other[1]) / 2]; V.cam.x -= (m1[0] - m0[0]) / V.cam.k; V.cam.y -= (m1[1] - m0[1]) / V.cam.k; fingers.set(e.pointerId, to); V.moving = true; zoom(d1 / Math.max(1, d0), ...m1); }
  moved(); need_();
});
const lift = (e) => {
  if (!fingers.delete(e.pointerId)) return; if (fingers.size) { grip.moved = true; return; } V.moving = false; box.classList.remove('drag');
  if (grip.moved) { const a = trace.find((t) => e.timeStamp - t[0] < 90), b = trace.at(-1); if (a && b && b[0] > a[0] && !calm() && e.timeStamp - b[0] < 60) { glide = { x: (b[1] - a[1]) / (b[0] - a[0]), y: (b[2] - a[2]) / (b[0] - a[0]) }; need_(); } return; }
  if (e.type === 'pointercancel') return; const o = under(e.clientX, e.clientY); if (o) { if (hits.length) wipe(); tapped(o); } else { const had = V.sel || hover; V.sel = null; point(null, 1); if (had && hits.length) spread(); if (!had && (query || group) && V.touch) clear(); }
};
box.addEventListener('pointerup', lift); box.addEventListener('pointercancel', lift); box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !fingers.size) { mouse = null; if (!e.relatedTarget?.closest?.('.live,.pop')) point(null); need_(); } });
box.addEventListener('wheel', (e) => { e.preventDefault(); if (e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey)) { V.cam.x += (e.deltaX || e.deltaY) / V.cam.k; moved(); need_(); return; } V.moving = true; const n = Math.abs(e.deltaY) >= 80 && !e.ctrlKey; zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0019)), e.clientX, e.clientY, n); setTimeout(() => (V.moving = false), 320); }, { passive: false });
for (const t of ['gesturestart', 'gesturechange', 'dragstart', 'contextmenu']) document.addEventListener(t, (e) => { if (!e.target.closest?.('input,textarea,.txt')) e.preventDefault(); });

/* ── Keys. The map is one stop for Tab; arrows walk it, to the nearest thing that way. ── */
function walk(dx, dy) {
  const from = V.sel; if (!from) { const o = [...P.all].filter((x) => x.g > 0.5).sort((a, b) => { const d = (o) => { const [x, y] = V.toScreen(...at(o)); return Math.hypot(x - V.w / 2, y - V.h / 2) - (o.n.main ? 120 : 0); }; return d(a) - d(b); })[0]; return select(o); }
  const [x, y] = at(from); let best = null, s0 = 1e9; const pool = hits.length ? hits : P.all; for (const o of pool) if (o !== from && o.g > 0.5) { const [a, b] = at(o), along = (a - x) * dx + (b - y) * dy, off = Math.abs((a - x) * dy) + Math.abs((b - y) * dx); if (along <= 0 || off > along * 1.6) continue; const s = along + off * 1.8; if (s < s0) { s0 = s; best = o; } }
  if (!best) return; const [sx, sy] = V.toScreen(...at(best)), [t, r, b, l] = pad(); if (sx < l + 40 || sx > V.w - r - 40 || sy < t + 20 || sy > V.h - b - 20) { const [a, c] = at(best); fly({ ...V.cam, x: a, y: c }, 320); } wipe(); select(best);
}
const say = (t) => ($('#say').textContent = t);
addEventListener('keydown', (e) => {
  const typing = e.target.matches('input:not([type=range]),textarea'), k = e.key; V.touch = V.touch && matchMedia('(pointer: coarse)').matches;
  if (k === 'Escape') { e.preventDefault(); if (opened) return close(); if (!$('#menu').hidden) { folded(); return $('#proj').focus(); } if (!list.hidden) return shut(); if (!$('#replay').hidden) return replay(false); if (V.sel) { V.sel = null; point(null, 1); if (hits.length) spread(); return; } return clear(); }
  if (opened) { if (k === 'Tab') { const f = $$('button:not([disabled]),textarea', sheet).filter((x) => x.offsetParent), a = document.activeElement; if (e.shiftKey ? a === f[0] || !f.includes(a) : a === f.at(-1)) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus(); } } else if (!typing && k === 'ArrowRight') $('.stage', sheet).walk?.(1); else if (!typing && k === 'ArrowLeft') $('.stage', sheet).walk?.(-1); return; }
  if (typing) { if (k === 'Enter' && hits.length) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } else if (k === 'ArrowDown' && hits.length) { e.preventDefault(); box.focus(); step(1); } return; }
  if (k === '/' || ((e.ctrlKey || e.metaKey) && k === 'f')) { e.preventDefault(); $('#q').focus(); return $('#q').select(); } if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('[type=range]')) return;
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
  if (way && (e.target === box || e.target === document.body)) { e.preventDefault(); walk(...way); } else if (k === 'Enter' && e.target === box && V.sel) { e.preventDefault(); open(V.sel); } else if (k === '+' || k === '=') zoom(1.35, V.w / 2, V.h / 2, 1); else if (k === '-') zoom(1 / 1.35, V.w / 2, V.h / 2, 1); else if (k === '0') fly(fit(P.all)); else if (k === 'l') $('.lst').click();
});

/* ── Bars ── */
$('#q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { search(e.target.value); if (!list.hidden) lists(); }, 110); $('#clear').hidden = !e.target.value; }; $('#clear').onclick = () => { clear(); $('#q').focus(); if (!list.hidden) lists(); }; $('#undo').onclick = clear;
$$('.step').forEach((b) => (b.onclick = () => step(+b.dataset.d))); $('#in').onclick = () => zoom(1.5, V.w / 2, V.h / 2, 1); $('#out').onclick = () => zoom(1 / 1.5, V.w / 2, V.h / 2, 1); $('#all').onclick = () => fly(fit(P.all)); sheet.onclick = (e) => e.target === sheet && close();
const folded = () => { $('#menu').hidden = true; $('#proj').setAttribute('aria-expanded', false); };
$('#proj').onclick = () => { const m = $('#menu'); m.hidden = !m.hidden; $('#proj').setAttribute('aria-expanded', !m.hidden); if (!m.hidden) $('button', m).focus(); };
PROJECTS.forEach((p, i) => { const b = el('button', 'btn', p.m.name); b.onclick = () => { folded(); if (P !== p) project(i); $('#proj').focus(); }; $('#menu').append(b); });
function status() {
  const s = $('.status'), all = busy(), w = all.filter((o) => V.stateOf(o) !== 'stuck'), k = all.filter((o) => V.stateOf(o) === 'stuck'), d = P.all.filter((o) => V.fresh(o)); s.textContent = '';
  for (const [c, l, t, long] of [['s', k, 'stuck', 'Stuck'], ['w', w, 'working', 'Working now'], ['d', d, 'finished today', 'Finished today']]) if (l.length) { const b = el('button', 'btn', el('span', `dot ${c}`), `${l.length} ${V.w < 768 ? t.split(' ')[0] : t}`); b.dataset.key = 's:' + c; b.setAttribute('aria-pressed', false); b.onclick = () => gather(long, l, 's:' + c); s.append(b); } if (!s.children.length) s.append(el('span', 'btn', 'Nobody is working right now'));
}
/* The view you arrive at. Until you touch it, it follows the frame it sits in, which may only get its size after opening. */
let arrived = null; const home = () => { Object.assign(V.cam, start()); arrived = { ...V.cam }; };
function switchTo(t, first) {
  if (t === take) return; const old = take && { near: P.subs.map((s) => [s, Math.hypot(at(s)[0] - V.cam.x, at(s)[1] - V.cam.y)]).sort((a, b) => a[1] - b[1])[0][0], z: V.cam.k / fit(P.all).k }; take = t; document.body.dataset.take = t; $$('[data-t]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === t)); if (!P[t]) T().setup(P); hover = V.sel = null; point(null, 1);
  if (first || !old) home(); else if (query || group) { kept = fit(P.all); answer(group ? group.name : query); } else if (old.z < 1.3) Object.assign(V.cam, start()); else { const [x, y] = at(old.near); Object.assign(V.cam, { x, y, k: fit(P.all).k * old.z }); }
  if (!first && !calm()) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); team(); need_(); making();
}
$$('[data-t]').forEach((b) => (b.onclick = () => switchTo(b.dataset.t)));
function project(i) { const t = take || (ask.get('take') === 'montage' ? 'montage' : 'vault'); clearTimeout(timer); if (P) { $('#q').value = ''; query = ''; group = null; hits = []; kept = null; wipe(); $('#found').hidden = true; $('#clear').hidden = true; if (!list.hidden) shut(); } if (peek) { peek.e.remove(); peek = null; } hover = V.sel = null; V.focus = null; V.lines = []; P = PROJECTS[i]; for (const m of marks.values()) m.remove(); marks.clear(); $('#proj span').textContent = P.m.name; $$('#menu .btn').forEach((b, j) => b.setAttribute('aria-current', j === i)); take = null; switchTo(t, true); status(); keys($('#key')); box.setAttribute('aria-label', `Map of ${P.m.name}: ${P.all.length} things. Arrow keys walk it, Enter opens, slash searches.`); }
function picturesReady() { need_(); }
const resized = () => { if (innerWidth === V.w && innerHeight === V.h) return; const still = arrived && ['x', 'y', 'k'].every((a) => arrived[a] === V.cam[a]), whole = Math.abs(V.cam.k / fit(P.all).k - 1) < 0.03; size(); if (still) home(); else if (whole) Object.assign(V.cam, fit(P.all)); wipe(); if (hits.length) spread(); status(); moved(); };
/* A frame can get its first size after the page has started, and the browser does not announce that one: so watch the map itself too. */
addEventListener('resize', resized); new ResizeObserver(resized).observe(box);
colours(); size(); project(clamp(+ask.get('project') || 0, 0, PROJECTS.length - 1)); requestAnimationFrame(frame);
