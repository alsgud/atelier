/* Version B, One surface. The whole project hangs on one wall; you move over it and go closer.
   Every area is a tight little collage with places kept for each kind of thing, so nothing shuffles when work arrives.
   Going closer brings words to the same pictures: far = names and pictures, mid = what each one is, near = everything. */
const GAP = 8, AW = 640, AH = 560;
/* Four hangings, so the wall reads as a collage and not a table. [x, y, w, h] in an area of 640 by 560.
   now = the design now, work = being worked on, d = other directions, r = references, q = your words, old = folded away */
const HANG = [
  { now: [0, 0, 316, 384], work: [324, 0, 316, 236], q: [[324, 244, 316, 140], [324, 468, 230, 92]], d: [[0, 392, 154, 168], [162, 392, 154, 168], [324, 392, 154, 68]], r: [[486, 392, 154, 68]], old: [562, 468, 78, 92] },
  { now: [210, 0, 430, 340], work: [0, 0, 202, 252], q: [[0, 260, 202, 172], [350, 484, 290, 76]], d: [[210, 348, 132, 212], [350, 348, 142, 128], [0, 440, 97, 120]], r: [[500, 348, 140, 128]], old: [105, 440, 97, 120] },
  { now: [0, 156, 360, 404], work: [368, 0, 272, 268], q: [[0, 0, 360, 148]], d: [[368, 276, 126, 192], [502, 276, 138, 92], [368, 476, 126, 84]], r: [[502, 376, 138, 92]], old: [502, 476, 138, 84] },
  { now: [280, 128, 360, 432], work: [0, 0, 272, 264], q: [[280, 0, 360, 120]], d: [[0, 272, 132, 188], [140, 272, 132, 110], [140, 390, 132, 70]], r: [[194, 468, 78, 92]], old: [0, 468, 186, 92] },
];
const WHICH = [0, 1, 2, 3, 2, 0, 1];
document.body.insertAdjacentHTML('beforeend', '<main class="view vb" tabindex="0" aria-label="The wall. Drag to move, pinch or scroll to go closer."><div class="world"></div></main>');
const view = $('.vb'), world = $('.world');
let cols = 0, W = 0, H = 0;
const spots = {};

const btn = (c, r, inner) => `<button class="tile ${c}" style="left:${r[0]}px;top:${r[1]}px;width:${r[2]}px;height:${r[3]}px">${inner}</button>`;
world.innerHTML = D.areas.map((a, i) => { const h = HANG[WHICH[i]], pic = `<span class="frame">${img('')}</span><span class="cap"><b></b><i></i></span>`;
  return `<section class="area" data-a="${a.id}" aria-label="${a.name}"><button class="name"><b>${a.name}</b><span></span></button>
    ${btn('now', h.now, pic)}${btn('work', h.work, `${pic}<span class="lit-spill"></span>`)}${h.q.map((r) => r ? `<div class="said" style="left:${r[0]}px;top:${r[1]}px;width:${r[2]}px;height:${r[3]}px"><q></q></div>` : '').join('')}
    ${h.d.map((r) => btn('d', r, pic)).join('')}${h.r.map((r) => btn('r', r, pic)).join('')}${btn('old', h.old, '<span class="stack"></span><span class="n"></span>')}</section>`; }).join('');

function lay() {
  const n = view.clientWidth / view.clientHeight > 0.95 ? 4 : 2; if (n === cols) return; cols = n; const gx = n === 4 ? 60 : 44, gy = n === 4 ? 150 : 148, top = n === 4 ? 70 : 100;
  $$('.area').forEach((e, i) => { const x = (i % n) * (AW + gx), y = top + Math.floor(i / n) * (AH + gy); e.style.left = `${x}px`; e.style.top = `${y}px`; if (e.dataset.a) spots[e.dataset.a] = [x, y - top + 10, x + AW, y + AH]; });
  W = n * (AW + gx) - gx; H = Math.ceil(8 / n) * (AH + gy) - gy + top; world.style.width = `${W}px`; world.style.height = `${H}px`;
}
const names = $$('.area .name'); let level = ''; const barH = () => (S.replay ? (phone() ? 172 : 104) : 0);
const cam = new Camera(view, world, {
  limits: () => { const f = Math.min(view.clientWidth / (W + 88), (view.clientHeight - barH()) / (H + 60)); return { min: f, max: Math.max(2.4, f * 8) }; },
  bounds: () => [-44, -30, W + 44, H + 30], pad: () => [0, 0, barH(), 0],
  painted: (k) => { // names keep one readable size on the screen; words appear only when they can be read
    const s = clamp(1 / k, 0.62, phone() ? 5 : 2.6) * (phone() ? 0.8 : 1); names.forEach((n) => { n.style.transform = `scale(${s})`; });
    const l = k < 0.52 ? 'far' : k < 1.02 ? 'mid' : 'near'; if (l !== level) { level = l; world.dataset.level = l; } world.classList.toggle('terse', AW * k < 290); // no room for a line beside the name: only the lit window or the red words stay

  },
});
const home = (ms = 620) => cam.frame([-44, -30, W + 44, H + 30], ms, 1);
const near = (a, ms = 720) => cam.frame(spots[a], ms, phone() ? 0.96 : 0.92);

/* Zoomed out on a phone or tablet the pictures are too small to hit one by one, so the first tap brings that collage closer. */
const tiny = () => innerWidth < 1100 && world.dataset.level === 'far';
const put = (el, i, sub, first) => {
  el.classList.toggle('none', !i); el.tabIndex = i ? 0 : -1; if (!i) return; const id = picOf(i), f = $('.frame', el);
  if (setPic($('.pic', f), id, i.cap || i.title) && !first) { el.classList.remove('arrive'); void el.offsetWidth; el.classList.add('arrive'); }
  $('b', $('.cap', el)).textContent = i.cap || i.title; $('.cap i', el).textContent = sub; el.onclick = () => (tiny() ? near(el.closest('.area').dataset.a) : openPic(i.id, f));
  $$('.mark', f).forEach((m) => m.remove());
  S.notes.filter((n) => n.pic === id && noteState(n) && noteState(n) !== 'closed').forEach((n) => { const m = document.createElement('i'); m.className = 'mark'; m.dataset.s = noteState(n); const w = parseFloat(el.style.width), h = parseFloat(el.style.height), r = ratio(id), PW = Math.max(w, h * r), PH = PW / r; m.style.left = `${clamp((w - PW) * 0.5 + n.x * PW, 14, w - 14)}px`; m.style.top = `${clamp((h - PH) * 0.22 + n.y * PH, 14, h - 14)}px`; m.classList.toggle('low', parseFloat(m.style.top) > h * 0.66); f.append(m); });
};
const fresh = (i) => (S.t - i.t < 3 * HOUR ? 'New, ' : '') + ago(i.t);
function paint(why) {
  const first = !why;
  D.areas.forEach((a, k) => {
    const el = $(`.area[data-a="${a.id}"]`), h = HANG[WHICH[k]], w = workIn(a.id)[0], c = current(a.id), dd = places(inArea(a.id, 'd'), h.d.length), rr = places(inArea(a.id, 'r'), h.r.length), look = toLook(a.id)[0], last = lastDone(a.id), before = inArea(a.id, 'v').at(-2);
    $('.name span', el).innerHTML = `${w ? win(1) : ''}${look ? '<em>Have a look</em>' : esc(lineOf(a.id))}`; $('.name', el).onclick = () => near(a.id);
    put($('.now', el), c, `The design now, ${fresh(c).replace('New', 'new')}`, first); $('.now', el).classList.toggle('look', !!look);
    const we = $('.work', el), nw = w ? (w.shows ? w : { ...w, shows: c.id }) : null; we.classList.toggle('lit', !!w);
    if (w) { put(we, { id: w.shows ? w.id : c.id, title: w.title, shows: nw.shows }, `Designer. ${w.step || 'Started ' + ago(w.spans[0][0])}`, first); we.classList.remove('rest'); }
    else if (before) { we.classList.remove('rest'); put(we, before, 'The one before', first); }
    else { we.classList.remove('none'); we.classList.add('rest'); we.tabIndex = -1; we.onclick = null; setPic($('.pic', we), last && last.gives ? '' : '', ''); $('.pic', we).removeAttribute('src'); $$('.mark', we).forEach((m) => m.remove()); $('.cap b', we).textContent = waitingIn(a.id)[0] ? `Next: ${waitingIn(a.id)[0].title.toLowerCase()}` : 'Nobody is here right now'; $('.cap i', we).textContent = last ? `Last finished ${ago(last.done)}` : ''; if (!$('.win', we)) $('.frame', we).insertAdjacentHTML('beforeend', win(0)); }
    $$('.d', el).forEach((e, i) => put(e, dd[i], dd[i] ? dd[i].end || fresh(dd[i]) : '', first)); $$('.r', el).forEach((e, i) => put(e, rr[i], 'Reference', first));
    const said = inArea(a.id, 'q').slice(-$$('.said', el).length).reverse(); $$('.said', el).forEach((e, i) => { const q = said[i], t = $('q', e); e.classList.toggle('none', !q); if (q && t.textContent !== q.words) { t.textContent = q.words; e.dataset.l = q.words.length > 70 ? 'l' : q.words.length > 34 ? 'm' : 's'; } });
    const old = folded(a.id, [c, before, ...dd, ...rr]), o = $('.old', el); o.classList.toggle('none', !old.length); o.tabIndex = old.length ? 0 : -1; if (o.dataset.n !== String(old.length)) { o.dataset.n = old.length; $('.stack', o).innerHTML = old.slice(0, 3).map((i) => img(i.id)).join(''); $('.n', o).textContent = `${old.length} older`; } o.setAttribute('aria-label', `${old.length} older pictures in ${a.name}`); o.onclick = () => (tiny() ? near(a.id) : openOlder(a.id, old, o));
  });
}
view.addEventListener('focusin', (e) => { // tabbing brings what you reach into sight
  const t = e.target.closest('.tile,.name'); if (!t || !t.matches(':focus-visible')) return; view.scrollTo(0, 0); const r = t.getBoundingClientRect(), v = view.getBoundingClientRect(); if (r.left < v.left || r.right > v.right || r.top < v.top || r.bottom > v.bottom) near(t.closest('.area').dataset.a, 300);
});
chrome({ show: (e) => near(e.area), fit: () => home(300) }); zoomBar(cam, () => home());
document.addEventListener('keydown', (e) => { if (!V.open && e.key === 'Escape') home(); });
document.addEventListener('keydown', camKeys(cam, home));
lay(); paint(); home(0); onTime((why) => { paint(why); });
let was = [innerWidth, innerHeight]; addEventListener('resize', () => { const c = cols; lay(); if (c !== cols || was[0] !== innerWidth) home(0); else { cam.bound(); cam.paint(); } was = [innerWidth, innerHeight]; });
