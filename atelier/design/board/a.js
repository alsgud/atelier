/* Version A, Rooms. You step through doors: the project, a room, a picture. Every frame has one set place for good:
   a newer picture takes over its frame, and a full group hands the oldest one's frame to the newcomer.
   Pinching out walks in, pinching in walks out, and a sideways swipe goes to the next room. */
const DIRS = 5, REFS = 2, SAID = 3;
document.body.insertAdjacentHTML('beforeend', '<main class="view va"><div class="house"></div></main>');
const view = $('.va'), house = $('.house');
let room = null;

house.innerHTML = D.areas.map((a) => `<button class="cell" data-a="${a.id}"><span class="pane"><span class="frame">${img('', '')}</span><span class="lit-spill"></span></span>
  <span class="cap"><b>${a.name}</b><span class="ln"></span></span></button>`).join('') + '<section class="cell words" aria-label="You decided lately"><h2>You decided lately</h2><ul></ul></section>';
const slot = (c) => `<button class="slot ${c}" hidden><span class="frame">${img('', '')}</span><span class="cap"><b></b><span class="ln"></span></span></button>`;
const rooms = Object.fromEntries(D.areas.map((a, i) => {
  const el = document.createElement('article'); el.className = 'room'; el.hidden = true; el.setAttribute('aria-label', a.name);
  const p = D.areas[i - 1], n = D.areas[i + 1];
  el.innerHTML = `<div class="r-in"><header class="r-head"><p class="r-line"></p><nav>${p ? `<button class="btn quiet" data-to="${p.id}">${ic('back')}${p.name}</button>` : ''}${n ? `<button class="btn quiet" data-to="${n.id}">${n.name}${ic('next')}</button>` : ''}</nav></header>
    <section class="rm-now">${slot('now')}</section>
    <section class="rm-work"><h3>Being worked on</h3><div class="wk"></div></section>
    <section class="rm-said"><h3>What you decided</h3><ul></ul></section>
    <section class="rm-refs"><h3>References</h3><div class="row">${slot('ref').repeat(REFS)}</div></section>
    <section class="rm-dirs"><h3>Other directions and views</h3><div class="row">${slot('dir').repeat(DIRS)}<button class="olderb"></button></div></section></div>`;
  view.append(el); return [a.id, el];
}));

const cap = (el, b, l) => { const x = $('.cap b', el), y = $('.cap .ln', el); if (x.textContent !== b) x.textContent = b; if (y.innerHTML !== l) y.innerHTML = l; };
const marks = (f, id) => { $$('.mark', f).forEach((m) => m.remove()); S.notes.filter((n) => n.pic === id && noteState(n) && noteState(n) !== 'closed').forEach((n) => { const p = document.createElement('i'); p.className = 'mark'; p.dataset.s = noteState(n); p.dataset.x = n.x; p.dataset.y = n.y; f.append(p); }); };
const place = (root) => $$('.mark', root).forEach((m) => { // where the spot lands once the frame has cropped the picture
  const f = m.parentElement, i = $('.pic', f), w = f.clientWidth, h = f.clientHeight, r = ratio(i.dataset.pic); if (!w) return;
  const W = Math.max(w, h * r), H = W / r, x = (w - W) * 0.5 + m.dataset.x * W, y = (h - H) * 0.22 + m.dataset.y * H; m.style.cssText = `left:${clamp(x, 14, w - 14)}px;top:${clamp(y, 14, h - 14)}px`; });
const fill = (el, i, line, first) => {
  el.hidden = !i; if (!i) return; const f = $('.frame', el), id = picOf(i);
  if (setPic($('.pic', f), id, i.cap || i.title) && !first) { f.classList.remove('arrive'); void f.offsetWidth; f.classList.add('arrive'); }
  el.dataset.open = i.id; cap(el, i.cap || i.title, line); marks(f, id);
};
const when = (i) => `${S.t - i.t < 3 * HOUR && S.t >= i.t ? '<span class="newmark">New</span>, ' : ''}${ago(i.t)}`;
const parts = (a) => { const c = current(a), dirs = places(inArea(a, 'd'), DIRS), refs = places(inArea(a, 'r'), REFS); return { c, dirs, refs, older: folded(a, [c, ...dirs, ...refs]) }; };

function paint(why) {
  const first = !why;
  D.areas.forEach((a) => {
    const w = workIn(a.id), el = $(`.cell[data-a="${a.id}"]`), c = current(a.id), look = toLook(a.id).length;
    fill(el, c, lineOf(a.id), first); $$('.mark', el).forEach((m) => m.remove()); el.dataset.open = ''; $('.cap b', el).textContent = a.name;
    $('.pane', el).classList.toggle('lit', !!w.length); $('.pane', el).classList.toggle('look', !!look); $('.pic', el).alt = '';
    cap(el, a.name, `${w.length ? win(1) : ''}<span>${esc(lineOf(a.id))}</span>${look ? '<em>Have a look</em>' : ''}`);
    paintRoom(a.id, first);
  });
  const said = D.items.filter((i) => i.type === 'q' && shown(i)).sort((x, y) => y.t - x.t).slice(0, 4);
  const ul = $('.words ul'), h = said.map((q) => `<li><button data-a="${q.area}"><q>${esc(q.words)}</q><span>${areaOf[q.area].name}, ${ago(q.t)}</span></button></li>`).join(''); if (ul.innerHTML !== h) ul.innerHTML = h;
  $$('button', ul).forEach((b) => { b.onclick = () => enter(b.dataset.a, b); });
  place(document);
}
function paintRoom(a, first) {
  const r = rooms[a], p = parts(a), w = workIn(a), last = lastDone(a);
  $('.r-line', r).textContent = lineOf(a);
  fill($('.now', r), p.c, `The design now, ${when(p.c)}`, first);
  const k = w.map((x) => x.id).join() + (w.length ? '' : (last || {}).id + waitingIn(a).length + ago((last || p.c).t || last.done)), box = $('.wk', r);
  if (box.dataset.k !== k) {
    box.dataset.k = k;
    box.innerHTML = w.length ? w.map((x) => { const c = byId[x.shows] || p.c; return `<button class="slot work lit" data-open="${x.shows ? x.id : c.id}"><span class="frame">${img(x.shows || c.id, x.title)}</span><span class="lit-spill"></span><span class="cap">${win(1)}<b>${esc(x.title)}</b><span class="ln">Designer. ${esc(x.step || `Started ${ago(x.spans[0][0])}`)}</span></span></button>`; }).join('')
      : `<div class="empty">${win(0)}<p>Nobody is here right now.${last ? `<br>Last finished ${ago(last.done)}: ${esc(last.title.toLowerCase())}.` : ''}</p>${waitingIn(a).map((x) => `<p>Next: ${esc(x.title.toLowerCase())}.</p>`).join('')}</div>`;
    wire(box);
  }
  const q = places(inArea(a, 'q'), SAID).filter(Boolean).sort((x, y) => y.t - x.t), ul = $('.rm-said ul', r), h = q.map((x) => `<li><q>${esc(x.words)}</q><span>${ago(x.t)}</span></li>`).join(''); if (ul.innerHTML !== h) ul.innerHTML = h; $('.rm-said', r).hidden = !q.length;
  $$('.ref', r).forEach((e, i) => fill(e, p.refs[i], '', first)); $('.rm-refs', r).hidden = !p.refs[0];
  $$('.dir', r).forEach((e, i) => fill(e, p.dirs[i], p.dirs[i] ? p.dirs[i].end || when(p.dirs[i]) : '', first));
  const o = $('.olderb', r); o.hidden = !p.older.length; const oh = `<span class="stack">${p.older.slice(0, 3).map((i) => img(i.id)).join('')}</span><span>${p.older.length} older</span>`; if (o.dataset.n !== String(p.older.length)) { o.dataset.n = p.older.length; o.innerHTML = oh; } o.onclick = () => openOlder(a, parts(a).older, o);
}
const wire = (r) => $$('[data-open]', r).forEach((b) => { b.onclick = () => openPic(b.dataset.open, $('.frame', b) || b); });

/* ── Walking ── */
const at = (el) => { const r = el.getBoundingClientRect(), v = view.getBoundingClientRect(); return [r.left + r.width / 2 - v.left, r.top + r.height / 2 - v.top, r.width / v.width]; };
const go = (el, k, o) => el.animate(k, { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', ...o });
function enter(a, from) {
  const cell = $(`.cell[data-a="${a}"]`), r = rooms[a], [x, y] = at(cell); Object.values(rooms).forEach((e) => { e.hidden = e !== r; }); r.scrollTop = 0; room = a;
  house.inert = true; house.classList.add('away'); view.classList.add('in'); crumb(`<i>${esc(D.name)} / </i>${areaOf[a].name}`, leave); place(r); wire(r);
  if (!calm()) { r.style.transformOrigin = house.style.transformOrigin = `${x}px ${y}px`; go(r, [{ transform: 'scale(.4)', opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }]); go(house, [{ transform: `scale(${pinch.s || 1})`, opacity: 1 }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 320 }); }
  $('.back').focus({ preventScroll: true });
}
function leave() {
  if (!room) return; const a = room, r = rooms[a], cell = $(`.cell[data-a="${a}"]`); room = null; house.inert = false; house.classList.remove('away'); view.classList.remove('in'); crumb(esc(D.name), null);
  if (calm()) r.hidden = true; else { const [x, y] = at(cell); r.style.transformOrigin = house.style.transformOrigin = `${x}px ${y}px`; go(house, [{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'none', opacity: 1 }]); go(r, [{ transform: `scale(${pinch.s || 1})`, opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 260 }).onfinish = () => { if (room !== a) r.hidden = true; }; }
  cell.focus({ preventScroll: true });
}
function walk(d, fromX = 0) {
  const i = D.areas.findIndex((x) => x.id === room), n = D.areas[i + d], r = rooms[room], W = view.clientWidth;
  if (!n) { if (fromX) go(r, [{ transform: `translateX(${fromX}px)` }, { transform: 'none' }], { duration: 260 }); return; }
  const m = rooms[n.id]; room = n.id; m.hidden = false; m.scrollTop = 0; m.style.transformOrigin = r.style.transformOrigin = '50% 50%'; crumb(`<i>${esc(D.name)} / </i>${n.name}`, leave); place(m); wire(m);
  if (calm()) r.hidden = true; else { go(m, [{ transform: `translateX(${d * W + fromX}px)` }, { transform: 'none' }], { duration: 480 }); go(r, [{ transform: `translateX(${fromX}px)` }, { transform: `translateX(${-d * W}px)` }], { duration: 480 }).onfinish = () => { if (room !== r.getAttribute('data-id')) r.hidden = r !== rooms[room]; }; }
}
$$('.cell[data-a]').forEach((b) => { b.onclick = () => enter(b.dataset.a, b); });
$$('[data-to]').forEach((b) => { b.onclick = () => walk(D.areas.findIndex((x) => x.id === b.dataset.to) - D.areas.findIndex((x) => x.id === room)); });

/* Two fingers walk in and out; one finger sideways walks on. Up and down stays the page's own scroll. */
const pinch = { p: new Map(), s: 0 };
const live = () => (room ? rooms[room] : house);
const lift = (t) => { const e = live(); e.style.transform = t; };
view.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; pinch.p.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); pinch.dx = 0; if (pinch.p.size === 2) { const [a, b] = [...pinch.p.values()]; pinch.d = Math.hypot(a[0] - b[0], a[1] - b[1]); pinch.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const v = view.getBoundingClientRect(); live().style.transformOrigin = `${pinch.mid[0] - v.left}px ${pinch.mid[1] - v.top}px`; pinch.used = true; } });
view.addEventListener('pointermove', (e) => {
  const p = pinch.p.get(e.pointerId); if (!p) return; p[0] = e.clientX; p[1] = e.clientY;
  if (pinch.p.size === 2) { const [a, b] = [...pinch.p.values()]; pinch.s = clamp(Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, room ? 0.6 : 0.92, room ? 1.06 : 1.7); lift(`scale(${pinch.s})`); }
  else if (room && !pinch.used) { const dx = p[0] - p[2], dy = p[1] - p[3]; if (pinch.dx || (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4)) { pinch.dx = dx; const i = D.areas.findIndex((x) => x.id === room), end = (dx > 0 && !i) || (dx < 0 && i === D.areas.length - 1); lift(`translateX(${end ? dx * 0.25 : dx}px)`); } }
});
const lifted = (e) => {
  if (!pinch.p.delete(e.pointerId) || pinch.p.size) return; const { s, dx } = pinch; lift('');
  if (s) { const c = !room && s > 1.18 && document.elementsFromPoint(...pinch.mid).map((x) => x.closest('.cell[data-a]')).find(Boolean); if (c) enter(c.dataset.a, c); else if (room && s < 0.86) leave(); else if (!calm()) go(live(), [{ transform: `scale(${s})` }, { transform: 'none' }], { duration: 220 }); }
  else if (dx) { if (Math.abs(dx) > 64) walk(dx < 0 ? 1 : -1, dx); else go(live(), [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 220 }); }
  if (s || dx) { pinch.ate = true; setTimeout(() => { pinch.ate = false; }, 60); } pinch.s = 0; pinch.dx = 0; pinch.used = false;
};
view.addEventListener('pointerup', lifted); view.addEventListener('pointercancel', (e) => { if (pinch.p.size < 2) pinch.s = 0; lifted(e); });
view.addEventListener('click', (e) => { if (pinch.ate) { e.preventDefault(); e.stopPropagation(); } }, true);
for (const n of ['gesturestart', 'gesturechange']) view.addEventListener(n, (e) => e.preventDefault(), { passive: false });
let turn = 0; view.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); if (Math.sign(e.deltaY) !== Math.sign(turn)) turn = 0; turn += e.deltaY; if (turn < -40 && !room) { const c = document.elementFromPoint(e.clientX, e.clientY).closest('.cell[data-a]'); turn = -1e3; if (c) enter(c.dataset.a, c); } else if (turn > 40 && room) { turn = 1e3; leave(); } clearTimeout(view.w); view.w = setTimeout(() => { turn = 0; }, 260); }, { passive: false });
addEventListener('keydown', (e) => { if (e.target.closest('textarea,input') || V.open) return; if (e.key === 'Escape') leave(); if (room && e.key === 'ArrowRight') walk(1); if (room && e.key === 'ArrowLeft') walk(-1); });

chrome({ show: (e) => { if (room !== e.area) { if (room) walk(D.areas.findIndex((x) => x.id === e.area) - D.areas.findIndex((x) => x.id === room)); else enter(e.area); } }, closed: () => paint('note') });
onTime(paint); paint(); addEventListener('resize', () => place(document));

/* The first walk into a room had to read a dozen pictures at once and stuttered. So while nothing is happening each
   room is drawn once behind the house front, one at a time, and is ready when the door opens. */
const warm = (l = D.areas.map((a) => a.id)) => {
  const a = l.shift(); if (!a) return; const r = rooms[a];
  if (room || S.playing || !r.hidden) { l.push(a); return setTimeout(warm, 1500, l); }
  Promise.allSettled($$('img[src]', r).map((i) => i.decode())).then(() => { if (!r.hidden || room) return warm(l); r.classList.add('warm'); r.hidden = false; setTimeout(() => { r.classList.remove('warm'); if (room !== a) r.hidden = true; warm(l); }, 90); });
};
/* The first time anything scales, the graphics card needs about 300 ms to get ready. A nudge too small to see spends that now. */
setTimeout(() => { if (!room && !calm()) house.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.002)' }], 200); warm(); }, 250);
