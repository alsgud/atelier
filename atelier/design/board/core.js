/* What all three board versions share, so they differ only in how you move and how things relate:
   the clock (now, or replaying the past), what is true at that moment, the camera (pan, pinch, wheel, keys),
   the picture view with notes on a spot, and the bars around them.
   Everything is a function of one time, S.t. Nothing here ever moves a picture that is already on the board. */
const D = window.BOARD;
const HOUR = 36e5, ZONE = 11 * HOUR; // the owner's clock (Sydney, summer)
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => innerWidth < 768;
const byId = Object.fromEntries([...D.items, ...D.works].map((i) => [i.id, i]));
const areaOf = Object.fromEntries(D.areas.map((a) => [a.id, a]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const S = { t: D.end, playing: false, replay: false, notes: D.notes.map((n) => ({ ...n })) };
const listeners = [];
const onTime = (f) => listeners.push(f);
const changed = (why) => { listeners.forEach((f) => f(why)); paintGlance(); };

/* ── What is true at S.t ─────────────────────────────────────────── */
const shown = (i) => i.t <= S.t;
const inArea = (a, type) => D.items.filter((i) => i.area === a && i.type === type && shown(i)).sort((x, y) => x.t - y.t);
const current = (a) => inArea(a, 'v').at(-1);
const running = (w) => w.spans.some(([s, e]) => s <= S.t && S.t < e);
const workIn = (a) => D.works.filter((w) => w.area === a && running(w));
const allWork = () => D.works.filter(running);
const lastDone = (a) => D.works.filter((w) => w.area === a && w.done && w.done <= S.t).sort((x, y) => y.done - x.done)[0];
const waitingIn = (a) => D.waiting.filter((w) => w.area === a && w.t <= S.t);
const lineOf = (a) => (D.lines[a].filter(([t]) => t <= S.t).at(-1) || [0, ''])[1];
const noteState = (n) => n.t > S.t ? null : n.closed && n.closed <= S.t ? 'closed' : n.back && n.back <= S.t ? 'changed'
  : (n.mine ? n.working : n.work ? running(byId[n.work]) : D.works.some((w) => w.gives === n.after && running(w))) ? 'working' : 'sent';
const stateWords = { sent: 'Sent to the team', working: 'Being worked on', changed: 'Changed, have a look', closed: 'Closed by you' };
const openNotes = (a) => S.notes.filter((n) => (!a || n.area === a) && noteState(n) && noteState(n) !== 'closed');
const toLook = (a) => openNotes(a).filter((n) => noteState(n) === 'changed');
const picOf = (i) => i.shows || i.id;
/* Fixed places: the nth thing of a kind takes place n; when all are full it takes over the oldest one's place. */
const places = (list, n) => { const out = Array(n).fill(null); list.forEach((i, k) => { out[k % n] = i; }); return out; };
const folded = (a, keep) => { const k = new Set(keep.filter(Boolean).map((i) => i.id)); return D.items.filter((i) => i.area === a && i.type !== 'q' && shown(i) && !k.has(i.id)).sort((x, y) => y.t - x.t); };

const ago = (t) => {
  const h = (S.t - t) / HOUR, day = (x) => Math.floor((x + ZONE) / (24 * HOUR));
  if (h < 0.2) return 'just now';
  if (h < 1) return `${Math.round(h * 60)} min ago`;
  if (h < 12) return `${Math.round(h)} h ago`;
  if (day(S.t) - day(t) === 0) return 'today';
  if (day(S.t) - day(t) === 1) return 'yesterday';
  return new Date(t + ZONE).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const clock = (t) => { const d = new Date(t + ZONE); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '') + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).toLowerCase(); };

/* ── Pictures: frames are drawn first, pictures drop in after ────── */
const SIZES = window.SIZES || {};
const ratio = (id) => (SIZES[id] ? SIZES[id][0] / SIZES[id][1] : 1);
const img = (id, alt = '', cls = '') => `<img class="pic ${cls}" data-pic="${id}" alt="${esc(alt)}" draggable="false" decoding="async"${window.PICS ? ` src="${window.PICS[id] || ''}"` : ''}>`;
const setPic = (el, id, alt) => { if (el.dataset.pic === id) return false; el.dataset.pic = id; el.alt = alt || ''; if (window.PICS) el.src = window.PICS[id] || ''; return true; };
window.picturesReady = () => { $$('img[data-pic]').forEach((e) => { if (!e.getAttribute('src')) e.src = window.PICS[e.dataset.pic] || ''; }); document.documentElement.classList.add('has-pics'); performance.mark('pictures'); };

/* The N1 window: lit in lilac while somebody works. */
const win = (lit) => `<svg class="win${lit ? ' lit' : ''}" viewBox="0 0 32 32" aria-hidden="true"><path class="spill" d="M8.5 24.5h15l5 6h-15z"/><path class="pane" d="M8.5 22V11.5a7.5 7.5 0 0 1 15 0V22z"/><path class="bar" d="M16 4v18M8.5 13.5h15"/></svg>`;
const icon = {
  back: '<path d="M12.5 4l-6 6 6 6"/>', close: '<path d="M5 5l10 10M15 5L5 15"/>', play: '<path d="M7 4.5v11l9-5.5z" class="fill"/>', pause: '<path d="M7 5v10M13 5v10"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>', minus: '<path d="M4.5 10h11"/>', fit: '<path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/>', past: '<path d="M4 10a6 6 0 1 0 2-4.5M4 3.5V7h3.5M10 7v3.5l2.2 1.4"/>',
  spot: '<circle cx="10" cy="10" r="5.5"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3"/>', day: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7L6 6M14 14l1.3 1.3M4.7 15.3L6 14M14 6l1.3-1.3"/>', next: '<path d="M7.5 4l6 6-6 6"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true">${icon[n]}</svg>`;

/* ── Camera: one finger or the mouse moves, two fingers or the wheel go closer ── */
addEventListener('pointerdown', (e) => document.documentElement.classList.toggle('by-touch', e.pointerType === 'touch'), true);
addEventListener('keydown', () => document.documentElement.classList.remove('by-touch'), true);
class Camera {
  constructor(view, world, o) {
    Object.assign(this, { view, world, o, x: 0, y: 0, k: 1, pts: new Map(), v: [0, 0], raf: 0 });
    view.addEventListener('pointerdown', (e) => this.down(e));
    view.addEventListener('pointermove', (e) => this.move(e));
    for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, (e) => this.up(e));
    view.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    // Safari on the iPhone zooms the page itself unless told not to; inside a frame that would zoom the whole Inbox.
    for (const n of ['gesturestart', 'gesturechange', 'touchmove']) view.addEventListener(n, (e) => { if (!e.target.closest('textarea')) e.preventDefault(); }, { passive: false });
    view.addEventListener('click', (e) => { if (this.dragged) { e.preventDefault(); e.stopPropagation(); this.dragged = false; } }, true);
  }
  rect() { const r = this.view.getBoundingClientRect(); return { left: r.left, top: r.top, width: this.view.clientWidth, height: this.view.clientHeight }; }
  lim() { const l = this.o.limits(); return { min: l.min, max: l.max }; }
  down(e) {
    if (e.button || e.target.closest('[data-hold]')) return;
    this.stop(); this.dragged = false;
    this.pts.set(e.pointerId, [e.clientX, e.clientY]);
    this.from = [e.clientX, e.clientY]; this.v = [0, 0]; this.last = e.timeStamp;
    if (this.pts.size === 2) { this.dragged = true; this.hold(); }
  }
  hold() { for (const id of this.pts.keys()) try { this.view.setPointerCapture(id); } catch {} this.view.classList.add('moving'); }
  move(e) {
    const p = this.pts.get(e.pointerId); if (!p) return;
    const now = [e.clientX, e.clientY], r = this.rect();
    if (this.pts.size === 1) {
      if (!this.dragged) { if (Math.hypot(now[0] - this.from[0], now[1] - this.from[1]) < 6) return; this.dragged = true; this.hold(); p[0] = this.from[0]; p[1] = this.from[1]; }
      const dx = now[0] - p[0], dy = now[1] - p[1], dt = Math.max(1, e.timeStamp - this.last);
      this.v = [this.v[0] * 0.6 + (dx / dt) * 0.4, this.v[1] * 0.6 + (dy / dt) * 0.4]; this.last = e.timeStamp;
      this.x += dx; this.y += dy;
    } else if (this.pts.size === 2) {
      const o = [...this.pts].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(p[0] - o[0], p[1] - o[1]), d1 = Math.hypot(now[0] - o[0], now[1] - o[1]);
      const m0 = [(p[0] + o[0]) / 2 - r.left, (p[1] + o[1]) / 2 - r.top], m1 = [(now[0] + o[0]) / 2 - r.left, (now[1] + o[1]) / 2 - r.top];
      this.scaleAt(m0, d0 > 4 ? d1 / d0 : 1, true); this.x += m1[0] - m0[0]; this.y += m1[1] - m0[1]; this.v = [0, 0];
    }
    this.pts.set(e.pointerId, now); this.paint();
  }
  up(e) {
    if (!this.pts.delete(e.pointerId)) return;
    if (this.pts.size) { this.v = [0, 0]; return; }
    if (this.dragged) { setTimeout(() => { this.dragged = false; }, 60); this.settle(e.timeStamp - this.last < 60 && !calm() ? this.v : [0, 0]); }
    this.view.classList.remove('moving');
  }
  scaleAt([px, py], f, soft) {
    const { min, max } = this.lim(); let k = this.k * f;
    if (soft) { if (k < min) k = this.k * Math.pow(f, 0.35); if (k > max) k = this.k * Math.pow(f, 0.25); } else k = clamp(k, min, max);
    const g = k / this.k; this.x = px - (px - this.x) * g; this.y = py - (py - this.y) * g; this.k = k;
  }
  wheel(e) {
    e.preventDefault(); this.stop(); const r = this.rect(), p = [e.clientX - r.left, e.clientY - r.top];
    // A mouse wheel turns in big whole steps and goes closer; a trackpad slides in small ones and moves, and pinching it sends ctrl.
    const mouse = !e.ctrlKey && !e.deltaX && (e.deltaMode || Math.abs(e.deltaY) >= 80) && Number.isInteger(e.deltaY);
    if (e.ctrlKey || mouse) this.scaleAt(p, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey && Math.abs(e.deltaY) < 60 ? 0.01 : 0.0016)));
    else { this.x -= e.deltaX; this.y -= e.deltaY; }
    this.bound(); this.paint();
  }
  bounded(x, y, k) {
    const r = this.rect(), b = this.o.bounds(), pad = this.o.pad ? this.o.pad() : [0, 0, 0, 0]; // empty space can't be reached, so nobody gets lost
    const W = r.width - pad[1] - pad[3], H = r.height - pad[0] - pad[2];
    const fit = (v, lo, hi, room, off) => { const s = (hi - lo) * k; return s <= room ? off + (room - s) / 2 - lo * k : clamp(v, off + room - hi * k, off - lo * k); };
    return [fit(x, b[0], b[2], W, pad[3]), fit(y, b[1], b[3], H, pad[0])];
  }
  bound() { [this.x, this.y] = this.bounded(this.x, this.y, this.k); }
  settle(v) {
    const { min, max } = this.lim(), k = clamp(this.k, min, max);
    if (k !== this.k) { const r = this.rect(), c = [r.width / 2, r.height / 2], g = k / this.k; const [x, y] = this.bounded(c[0] - (c[0] - this.x) * g, c[1] - (c[1] - this.y) * g, k); return this.to(x, y, k, 260); }
    const [x, y] = this.bounded(this.x + v[0] * 220, this.y + v[1] * 220, this.k);
    if (Math.hypot(x - this.x, y - this.y) > 1) this.to(x, y, k, 520, (t) => 1 - Math.pow(1 - t, 4));
  }
  to(x, y, k, ms = 620, ease = (t) => 1 - Math.pow(1 - t, 3.4)) {
    this.stop(); if (calm() || !ms) { Object.assign(this, { x, y, k }); return this.paint(); }
    // Glide in the picture's own space, so it zooms towards the thing and never swings past it.
    const r = this.rect(), c = [r.width / 2, r.height / 2], w0 = [(c[0] - this.x) / this.k, (c[1] - this.y) / this.k], w1 = [(c[0] - x) / k, (c[1] - y) / k], k0 = this.k, t0 = performance.now(), g = k / k0;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = ease(t), kk = k0 * Math.pow(g, e), m = Math.abs(g - 1) < 0.01 ? e : (1 / kk - 1 / k0) / (1 / k - 1 / k0);
      this.k = kk; this.x = c[0] - (w0[0] + (w1[0] - w0[0]) * m) * kk; this.y = c[1] - (w0[1] + (w1[1] - w0[1]) * m) * kk;
      this.paint(); this.anim = t < 1 ? requestAnimationFrame(step) : 0; this.view.classList.toggle('moving', t < 1);
    };
    this.anim = requestAnimationFrame(step);
  }
  stop() { if (this.anim) cancelAnimationFrame(this.anim); this.anim = 0; this.view.classList.remove('moving'); }
  frame(b, ms, room = 0.9) { // show the box b = [x0, y0, x1, y1]
    const r = this.rect(), p = this.o.pad ? this.o.pad() : [0, 0, 0, 0], W = r.width - p[1] - p[3], H = r.height - p[0] - p[2], l = this.lim();
    const k = clamp(Math.min(W / (b[2] - b[0]), H / (b[3] - b[1])) * room, l.min, l.max);
    const [x, y] = this.bounded(p[3] + W / 2 - (b[0] + b[2]) / 2 * k, p[0] + H / 2 - (b[1] + b[3]) / 2 * k, k); this.to(x, y, k, ms);
  }
  zoom(f, ms = 260) { const r = this.rect(), c = [r.width / 2, r.height / 2], { min, max } = this.lim(), k = clamp(this.k * f, min, max), g = k / this.k; const [x, y] = this.bounded(c[0] - (c[0] - this.x) * g, c[1] - (c[1] - this.y) * g, k); this.to(x, y, k, ms); }
  pan(dx, dy) { const [x, y] = this.bounded(this.x + dx, this.y + dy, this.k); this.to(x, y, this.k, 180); }
  paint() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.world.style.transform = `translate3d(${this.x}px,${this.y}px,0) scale(${this.k})`; this.o.painted && this.o.painted(this.k); if (this.view.classList.contains('view')) document.body.classList.toggle('at-home', this.k <= this.lim().min * 1.06); }); }
}
const camKeys = (cam, home) => (e) => {
  if (e.target.closest('textarea,input') || $('.viewer.open')) return;
  const s = 120, m = { ArrowLeft: [s, 0], ArrowRight: [-s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
  if (m && !e.defaultPrevented) { e.preventDefault(); cam.pan(...m); }
  if (e.key === '+' || e.key === '=') cam.zoom(1.4);
  if (e.key === '-') cam.zoom(1 / 1.4);
  if (e.key === '0') home();
};

/* ── The bars: glance line on top, replay at the bottom ──────────── */
function chrome(o) {
  document.body.insertAdjacentHTML('afterbegin', `
  <header class="top"><button class="btn icon back" hidden aria-label="Back">${ic('back')}</button>
    <div class="who"><h1><span class="crumb">${esc(D.name)}</span></h1><p class="glance" aria-live="polite"></p></div>
    <button class="btn quiet day" aria-label="Switch between night and day">${ic('day')}</button>
    <button class="btn replay-open">${ic('past')}<span>Replay</span></button></header>
  <div class="replay" role="group" aria-label="Replay" hidden>
    <button class="btn icon play" aria-label="Play">${ic('play')}</button>
    <div class="tl"><p class="happened" aria-live="polite"></p><input class="scrub" type="range" min="0" max="1000" step="1" aria-label="Time"><p class="when"></p></div>
    <button class="btn showme" hidden>Show me</button><button class="btn live">Back to now</button></div>
  <div class="toast" role="status"></div>`);
  $('.day').onclick = () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'light' ? 'dark' : 'light'; };
  $('.replay-open').onclick = () => startReplay();
  $('.live').onclick = endReplay;
  $('.play').onclick = () => (S.playing ? pause() : S.t >= D.end ? startReplay() : play());
  $('.scrub').oninput = (e) => { const at = e.target.value / 1000; /* read before pausing: pausing redraws the slider at the old time */ pause(); seek(D.start + (D.end - D.start) * at); };
  $('.showme').onclick = () => { const e = story[S.step]; if (e) o.show(e); };
  chrome.o = o; paintGlance();
}
function paintGlance() {
  const g = $('.glance'); if (!g) return;
  const w = allWork(), l = toLook();
  g.innerHTML = `<span class="g-work">${win(w.length)}<span>${w.length ? `${w.length} <span class="by">designer${w.length > 1 ? 's' : ''} </span>working<span class="where">: ${[...new Set(w.map((x) => areaOf[x.area].name))].join(', ').replace(/, ([^,]*)$/, ' and $1')}</span>` : 'Nobody is working'}</span></span>${l.length ? `<button class="g-look"><i></i>${l.length} ${l.length > 1 ? 'changes' : 'change'} to look at</button>` : ''}`;
  const b = $('.g-look', g); if (b) b.onclick = () => openNote(l[0].id, b);
}
const crumb = (html, back) => { $('.crumb').innerHTML = html; $('.back').hidden = !back; $('.back').onclick = back; };
function toast(text, act, fn) { const t = $('.toast'); t.innerHTML = `<span>${esc(text)}</span>${act ? `<button class="btn">${esc(act)}</button>` : ''}`; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), act ? 6000 : 3200); if (act) $('button', t).onclick = () => { t.classList.remove('on'); fn(); }; }

/* The story: every real start, arrival, answer and finish, in order. Things within ten minutes count as one moment. */
const story = (() => {
  const e = [];
  for (const w of D.works) { w.spans.forEach(([s], i) => e.push({ t: s, area: w.area, id: w.id, say: i ? `${areaOf[w.area].name}: back at it. ${w.title}` : `${areaOf[w.area].name}: started. ${w.title}` })); if (w.done) e.push({ t: w.done, area: w.area, id: w.gives || w.id, say: `${areaOf[w.area].name}: finished. ${w.title}`, done: 1 }); }
  for (const i of D.items) if (i.type === 'q') e.push({ t: i.t, area: i.area, id: i.id, say: `You: “${i.words}”` }); else if (i.type === 'v') e.push({ t: i.t, area: i.area, id: i.id, say: `${areaOf[i.area].name}: new picture. ${i.cap}` });
  const s = e.filter((x) => x.t > D.start && x.t <= D.end).sort((a, b) => a.t - b.t), out = [];
  for (const x of s) { const p = out.at(-1); if (p && p.area === x.area && x.t - p.t < HOUR / 6 && !x.say.startsWith('You')) { p.t = x.t; if (x.done || byId[x.id].type) { p.say = x.say; p.id = x.id; } } else out.push({ ...x }); }
  return out;
})();
function seek(t, step) { S.t = t; S.step = step ?? story.findLastIndex((e) => e.t <= t); changed('time'); paintReplay(); }
function paintReplay() {
  const e = story[S.step];
  $('.when').textContent = clock(S.t); $('.scrub').value = (S.t - D.start) / (D.end - D.start) * 1000; $('.scrub').style.setProperty('--p', (S.t - D.start) / (D.end - D.start));
  $('.scrub').setAttribute('aria-valuetext', clock(S.t));
  $('.happened').textContent = e ? e.say : 'The board as it stood on Christmas morning'; $('.showme').hidden = !e;
  $('.play').innerHTML = ic(S.playing ? 'pause' : 'play'); $('.play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
}
function startReplay() { const all = document.body.classList.contains('at-home'); S.replay = true; document.body.classList.add('replaying'); $('.replay').hidden = false; $('.replay-open').hidden = true; if (all && chrome.o.fit) chrome.o.fit(); /* the whole board steps up above the bar once, before anything plays */ seek(D.start, -1); play(900); $('.play').focus({ preventScroll: true }); }
function play(wait = 200) { S.playing = true; paintReplay(); clearTimeout(play.t); play.t = setTimeout(tick, wait); }
function pause() { S.playing = false; clearTimeout(play.t); cancelAnimationFrame(play.r); paintReplay(); }
function tick() {
  const n = story[S.step + 1]; if (!n) { S.playing = false; seek(D.end, story.length - 1); return; }
  const from = S.t, t0 = performance.now(), ms = 420; // the clock runs on, then the moment lands
  const run = (now) => { const p = Math.min(1, (now - t0) / ms); if (p < 1) { const t = from + (n.t - from) * p; $('.when').textContent = clock(t); $('.scrub').value = (t - D.start) / (D.end - D.start) * 1000; $('.scrub').style.setProperty('--p', (t - D.start) / (D.end - D.start)); play.r = requestAnimationFrame(run); } else { seek(n.t, S.step + 1); play.t = setTimeout(tick, 1050); } };
  play.r = requestAnimationFrame(run);
}
function endReplay() { pause(); S.replay = false; document.body.classList.remove('replaying'); $('.replay').hidden = true; $('.replay-open').hidden = false; S.t = D.end; changed('time'); if (document.body.classList.contains('at-home') && chrome.o.fit) chrome.o.fit(); $('.replay-open').focus({ preventScroll: true }); }

/* ── The picture, and your note on a spot ────────────────────────── */
const V = { cam: null, pic: null, draft: null, back: null };
const spotBg = (pic, n, z = 2.6) => `<div class="crop" data-crop="${pic}" data-x="${n.x}" data-y="${n.y}" data-z="${z}">${img(pic)}<b class="ring"></b></div>`;
function layCrops(root) { // the same spot in the middle of each frame, whatever shape the picture is
  $$('.crop', root).forEach((c) => {
    const w = c.clientWidth, h = c.clientHeight, r = ratio(c.dataset.crop), z = +c.dataset.z, x = +c.dataset.x, y = +c.dataset.y, W = Math.max(w, h * r) * z, H = W / r, i = $('img', c);
    const l = clamp(w / 2 - x * W, w - W, 0), t = clamp(h / 2 - y * H, h - H, 0); i.style.cssText = `width:${W}px;height:${H}px;left:${l}px;top:${t}px`;
    Object.assign($('.ring', c).style, { left: `${l + x * W}px`, top: `${t + y * H}px` });
  });
}
function viewer() {
  if ($('.viewer')) return $('.viewer');
  document.body.insertAdjacentHTML('beforeend', `<div class="viewer" role="dialog" aria-modal="true" aria-label="Picture" inert>
    <div class="stage" tabindex="0" aria-label="The picture. Tap to mark a spot."><div class="sheet"><img class="pic" alt=""><div class="pins"></div></div>
      <div class="zoomers" data-hold><button class="btn icon" data-z="1.5" aria-label="Closer">${ic('plus')}</button><button class="btn icon" data-z="0.667" aria-label="Further">${ic('minus')}</button></div></div>
    <div class="side"></div><button class="btn icon shut" aria-label="Close">${ic('close')}</button></div>`);
  const v = $('.viewer'), st = $('.stage', v), sh = $('.sheet', v);
  V.cam = new Camera(st, sh, { limits: () => ({ min: V.fit || 1, max: (V.fit || 1) * 7 }), bounds: () => [0, 0, V.w, V.h], painted: (k) => sh.style.setProperty('--inv', 1 / k) });
  $$('[data-z]', v).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); V.cam.zoom(+b.dataset.z); }; });
  st.addEventListener('click', (e) => { if (e.target.closest('.pin,.zoomers') || V.mode === 'compare') return; const r = $('.sheet>img', v).getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if (x >= 0 && x <= 1 && y >= 0 && y <= 1) mark(x, y); });
  $('.shut', v).onclick = shut;
  v.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); return V.draft ? unmark() : shut(); }
    if (e.key === 'Tab') { const f = $$('button:not([hidden]),textarea,[tabindex="0"]', v).filter((x) => x.offsetParent); const a = f[0], z = f.at(-1); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } return; }
    if (e.target.closest('textarea')) return;
    const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (m && V.draft) { e.preventDefault(); V.draft.x = clamp(V.draft.x + m[0] * 0.02, 0, 1); V.draft.y = clamp(V.draft.y + m[1] * 0.02, 0, 1); paintPins(); layDraft(); } else if (m && e.target === st) { e.preventDefault(); V.cam.pan(-m[0] * 80, -m[1] * 80); }
    if (e.key === '+' || e.key === '=') V.cam.zoom(1.5); if (e.key === '-') V.cam.zoom(0.667);
    if (e.key === 'Enter' && e.target === st && !V.draft && V.mode === 'picture') mark(0.5, 0.5);
  });
  return v;
}
function reveal(from) {
  const v = viewer(); if (!V.open) V.back = document.activeElement; V.open = true; v.inert = false; v.classList.add('open'); $$('body>:not(.viewer):not(.toast):not(script)').forEach((e) => { e.inert = true; });
  if (from && !calm()) { const r = from.getBoundingClientRect(), s = $('.stage', v).getBoundingClientRect(); $('.stage', v).animate([{ transform: `translate(${r.left + r.width / 2 - s.left - s.width / 2}px,${r.top + r.height / 2 - s.top - s.height / 2}px) scale(${clamp(r.width / s.width, 0.12, 1)})`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.16,1,.3,1)' }); }
}
function shut() { const v = $('.viewer'); if (!v) return; v.classList.remove('open'); v.inert = true; V.open = false; V.draft = null; $$('body>:not(.viewer)').forEach((e) => { e.inert = false; }); if (V.back && V.back.isConnected) V.back.focus({ preventScroll: true }); chrome.o.closed && chrome.o.closed(); }
const kindWords = (i) => i.type === 'r' ? 'Reference' : i.type === 'd' ? (i.end || 'Another view') : current(i.area) === i ? 'The design now' : 'An earlier version';
function openPic(id, from) {
  const i = byId[id], work = !!i.spans, v = viewer(), pic = picOf(i), W = v.classList.contains('open'); V.mode = 'picture'; V.pic = pic; V.item = i; V.draft = null; v.dataset.mode = 'picture';
  info(); const el = $('.sheet>img', v); el.src = (window.LARGE && window.LARGE[pic]) || (window.PICS || {})[pic] || ''; el.alt = i.cap || i.title;
  const a = ratio(pic); V.w = 1000; V.h = 1000 / a; Object.assign(el.style, { width: '1000px', height: `${V.h}px` });
  refit(); paintPins(); reveal(W ? null : from); $('.stage', v).focus({ preventScroll: true });
}
/* The window changed size or the phone was turned: same spot, same words, same closeness. Nothing is drawn again. */
function resized() {
  if (V.mode === 'picture') {
    const s = $('.viewer .stage'), z = Math.max(1, V.cam.k / V.fit), [w, h] = V.box, c = V.draft ? [V.draft.x * V.w, V.draft.y * V.h] : [(w / 2 - V.cam.x) / V.cam.k, (h / 2 - V.cam.y) / V.cam.k];
    V.fit = Math.min(s.clientWidth / V.w, s.clientHeight / V.h); V.cam.stop(); V.cam.k = V.fit * z; V.cam.x = s.clientWidth / 2 - c[0] * V.cam.k; V.cam.y = s.clientHeight / 2 - c[1] * V.cam.k; V.cam.bound(); V.cam.paint(); V.box = [s.clientWidth, s.clientHeight];
  }
  layCrops($('.viewer')); const g = $('.ghost img'); if (g) g.style.cssText = $('.cmp .crop img').style.cssText;
  const ta = $('.viewer textarea'); if (ta) ta.scrollIntoView({ block: 'nearest' });
}
function refit() { const s = $('.viewer .stage'), z = V.fit ? V.cam.k / V.fit : 1; V.fit = Math.min(s.clientWidth / V.w, s.clientHeight / V.h); if (z < 1.05 || !V.draft) V.cam.k = V.fit; V.cam.stop(); V.cam.bound(); V.cam.paint(); V.box = [s.clientWidth, s.clientHeight]; } // the panel's height changes, the picture stays whole
function info() {
  const i = V.item, s = $('.viewer .side'), work = !!i.spans, from = (i.from || []).map((x) => byId[x]).filter(shown), to = D.items.filter((x) => (x.from || []).includes(i.id) && shown(x));
  const link = (x) => x.type === 'q' ? `<li class="said">“${esc(x.words)}”</li>` : `<li><button class="chip" data-go="${x.id}">${img(x.id)}<span>${esc(x.cap)}</span></button></li>`;
  const mine = S.notes.filter((n) => n.pic === V.pic && noteState(n));
  s.innerHTML = `<p class="eyebrow">${work ? `${win(1)}${areaOf[i.area].name}, being worked on` : `${areaOf[i.area].name} · ${kindWords(i)}`}</p><h2>${esc(work ? i.title : i.cap)}</h2><p class="meta">${work ? `Designer · ${esc(i.step || '')}` : ago(i.t)}</p>
    <button class="btn ink markit">${ic('spot')}Mark a spot</button><p class="hint">Or tap the picture where you mean.</p>
    ${mine.map(noteRow).join('')}
    ${from.length ? `<h3>Came from</h3><ul class="links">${from.map(link).join('')}</ul>` : ''}${to.length ? `<h3>Led to</h3><ul class="links">${to.map(link).join('')}</ul>` : ''}`;
  s.scrollTop = 0; $('.markit', s).onclick = () => mark(0.5, 0.5);
  $$('[data-go]', s).forEach((b) => { b.onclick = () => openPic(b.dataset.go); }); wireNotes(s);
}
const noteRow = (n) => `<button class="noterow" data-note="${n.id}" data-s="${noteState(n)}">${spotBg(n.pic, n, 2)}<span><q>${esc(n.words)}</q><em>${stateWords[noteState(n)]}</em></span></button>`;
const wireNotes = (r) => { $$('[data-note]', r).forEach((b) => { b.onclick = () => openNote(b.dataset.note, b); }); requestAnimationFrame(() => layCrops(r)); };
function paintPins() {
  const p = $('.viewer .pins'), pin = (n, i, c) => `<button class="pin ${c}" ${n.id ? `data-note="${n.id}" data-s="${noteState(n)}"` : ''} data-hold style="left:${n.x * V.w}px;top:${n.y * V.h}px" aria-label="${n.id ? 'Your note: ' + esc(n.words) : 'The spot you mean. Drag it, or use the arrow keys.'}"></button>`;
  p.innerHTML = S.notes.filter((n) => n.pic === V.pic && noteState(n)).map((n, i) => pin(n, i, '')).join('') + (V.draft ? pin(V.draft, 0, 'draft') : '');
  $$('[data-note]', p).forEach((b) => { b.onclick = () => openNote(b.dataset.note); });
  const d = $('.draft', p); if (d) d.onpointerdown = (e) => { e.preventDefault(); d.setPointerCapture(e.pointerId); d.onpointermove = (m) => { const r = $('.sheet>img').getBoundingClientRect(); V.draft.x = clamp((m.clientX - r.left) / r.width, 0, 1); V.draft.y = clamp((m.clientY - r.top) / r.height, 0, 1); d.style.left = `${V.draft.x * V.w}px`; d.style.top = `${V.draft.y * V.h}px`; layDraft(); }; d.onpointerup = () => { d.onpointermove = null; }; };
}
function layDraft() { const c = $('.viewer .side .crop'); if (c) { c.dataset.x = V.draft.x; c.dataset.y = V.draft.y; layCrops($('.viewer .side')); } }
function mark(x, y) {
  const words = V.draft ? $('.viewer textarea').value : ''; V.draft = { x, y }; paintPins();
  const s = $('.viewer .side'); s.innerHTML = `<div class="compose">${spotBg(V.pic, V.draft)}<div><label for="say">What should change here?</label><textarea id="say" rows="3" placeholder="Softer, tired, not sad…">${esc(words)}</textarea><div class="acts"><button class="btn cancel">Cancel</button><button class="btn ink send" disabled>Send</button></div></div></div>`;
  layCrops(s); refit(); const ta = $('textarea', s), b = $('.send', s); ta.oninput = () => { b.disabled = !ta.value.trim(); }; ta.oninput();
  $('.cancel', s).onclick = unmark; b.onclick = () => send(ta.value.trim()); if (!phone()) ta.focus({ preventScroll: true });
}
function unmark() { V.draft = null; paintPins(); info(); refit(); }
function send(words, old) {
  const n = old || { id: `mine-${S.notes.length}`, mine: true, pic: V.pic, area: V.item.area, x: V.draft.x, y: V.draft.y, after: D.next[V.pic] };
  Object.assign(n, { t: Math.min(S.t, D.end), words, working: false, back: null }); if (!old) S.notes.push(n); V.draft = null; changed('note'); openNote(n.id);
  // The demo's team answers in seconds, with the later picture that really came next. If none exists yet it says so.
  // A note sent again ("Not yet") goes round the same way. Only the note you are looking at redraws itself; you are never pulled away from another one.
  const here = () => V.open && V.mode === 'compare' && V.note === n.id;
  setTimeout(() => { n.working = true; changed('note'); if (here()) openNote(n.id); }, 1600);
  if (n.after) setTimeout(() => { n.back = n.t; changed('note'); if (here()) openNote(n.id); else if (V.open && $('.viewer textarea')) toast('Your other note came back changed'); /* no button here: it would throw away what you are writing */ else toast('Your note came back: changed, have a look', 'Look', () => openNote(n.id)); }, 4200);
}
function openNote(id, from) {
  const n = S.notes.find((x) => x.id === id), st = noteState(n), v = viewer(); if (V.mode !== 'compare' || !V.open) reveal(from); V.mode = 'compare'; v.dataset.mode = 'compare'; V.note = id; V.item = byId[n.pic]; V.pic = n.pic;
  const s = $('.viewer .side'), two = (st === 'changed' || st === 'closed') && n.after, i = ['sent', 'working', 'changed', 'closed'].indexOf(st);
  s.innerHTML = `<div class="cmp${two ? '' : ' one'}"><figure>${spotBg(n.pic, n)}<figcaption>${two ? 'Before' : esc(byId[n.pic].cap)}</figcaption></figure>${two ? `<figure>${spotBg(n.after, n)}<figcaption>After: ${esc(byId[n.after].cap)}</figcaption></figure>` : ''}</div>
    <div class="cmp-side"><p class="eyebrow">${areaOf[n.area].name}, your note · ${ago(n.t)}</p><h2><q>${esc(n.words)}</q></h2>
    <ol class="steps">${['Sent', 'Being worked on', 'Changed', 'Closed by you'].map((w, k) => `<li class="${k < i ? 'was' : k === i ? 'is' : ''}"${k === i ? ' aria-current="step"' : ''}>${w}</li>`).join('')}</ol>
    ${two ? `<button class="btn flip" aria-pressed="false">Hold to flip before and after in one place</button>` : ''}
    ${st === 'changed' ? '<p class="hint">Only you can close it.</p><div class="acts"><button class="btn notyet">Not yet</button><button class="btn ink closeit">That’s it, close it</button></div>' : st === 'closed' ? '' : `<p class="hint">${n.mine && n.working && !n.after ? 'There is no newer picture of this one yet. When there is, you see before and after here.' : 'When it changes, you see before and after of this spot here.'}</p>`}
    <button class="btn quiet whole">See the whole picture</button></div>`;
  requestAnimationFrame(() => layCrops(s));
  $('.whole', s).onclick = () => openPic(n.pic); const f = $('.flip', s);
  if (f) { const a = $$('.crop', s), cap = $$('figcaption', s)[1], after = cap.textContent, on = (y) => { if (y) cap.style.minHeight = `${cap.offsetHeight}px`; /* a shorter caption must not resize the picture */ cap.textContent = y ? 'Before' : after; a[1].classList.toggle('flip', y); f.setAttribute('aria-pressed', y); }; const over = document.createElement('div'); over.className = 'ghost'; over.innerHTML = img(n.pic); a[1].append(over); requestAnimationFrame(() => { const b = $('img', a[0]).style.cssText; $('img', over).style.cssText = b; }); f.onpointerdown = (e) => { f.setPointerCapture(e.pointerId); on(true); }; f.onpointerup = f.onpointercancel = () => on(false); f.onkeydown = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); on(true); } }; f.onkeyup = () => on(false); f.onblur = () => on(false); }
  const c = $('.closeit', s); if (c) c.onclick = () => { n.closed = S.t; changed('note'); shut(); toast('Closed. It stays with its picture.', 'Undo', () => { n.closed = null; changed('note'); }); };
  const no = $('.notyet', s); if (no) no.onclick = () => { const h = $('.acts', s); h.outerHTML = `<div class="again"><label for="say">What is still off?</label><textarea id="say" rows="2"></textarea><div class="acts"><button class="btn ink send" disabled>Send again</button></div></div>`; const ta = $('textarea', s), b = $('.send', s); ta.oninput = () => { b.disabled = !ta.value.trim(); }; b.onclick = () => { n.mine = true; n.pic = n.after; n.after = D.next[n.pic]; send(ta.value.trim(), n); }; ta.focus(); };
  if (!from) $('.shut').focus({ preventScroll: true });
}
/* Folded away, never gone: everything older in one area, newest first. */
function openOlder(a, list, from) {
  const v = viewer(); V.mode = 'older'; v.dataset.mode = 'older'; reveal(from); const s = $('.viewer .side');
  s.innerHTML = `<p class="eyebrow">${areaOf[a].name}</p><h2>Older pictures</h2><p class="hint">They fold away when something newer takes their place. Nothing is deleted.</p><div class="older">${list.map((i) => `<button class="tile" data-go="${i.id}">${img(i.id, i.cap)}<span>${esc(i.cap)}</span><em>${ago(i.t)}</em></button>`).join('')}</div>`;
  $$('[data-go]', s).forEach((b) => { b.onclick = () => openPic(b.dataset.go); }); s.scrollTop = 0; $('.shut').focus({ preventScroll: true });
}
addEventListener('resize', () => { if (V.open) resized(); });
const zoomBar = (cam, home) => { $('.day').insertAdjacentHTML('beforebegin',`<div class="zoombar"><button class="btn icon" aria-label="Closer">${ic('plus')}</button><button class="btn icon" aria-label="Further">${ic('minus')}</button><button class="btn icon" aria-label="See everything">${ic('fit')}</button></div>`); const b = $$('.zoombar button'); b[0].onclick = () => cam.zoom(1.6); b[1].onclick = () => cam.zoom(1 / 1.6); b[2].onclick = home; };
