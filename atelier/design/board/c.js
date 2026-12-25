/* Version C, Constellation. The whole Tuesday sits in the middle. Around it, each area has a seat for the design as it is
   now, with the work, other directions and references in fixed seats around that. A thread runs back to the middle, and
   everything that came before is a bead on it, in the order it happened: pictures, and small dots for your words.
   Choosing a picture draws the true lines: what it came out of, in whose words, and what it led to.
   Nothing is ever pushed, as it would be in a force-directed graph. A thing moves once in its life: when something
   newer takes its seat it steps back onto the next free place on the thread, and stays there. */
document.body.insertAdjacentHTML('beforeend', `<main class="view vc" tabindex="0" aria-label="The constellation. Drag to move, pinch or scroll to go closer."><div class="world"><svg class="lines" aria-hidden="true"></svg><div class="nodes"></div></div></main><aside class="story" aria-label="The picture you chose" inert></aside>`);
const view = $('.vc'), world = $('.world'), svg = $('.lines'), box = $('.nodes'), story_ = $('.story');
const startOf = (w) => w.spans[0][0];
const things = [...D.items.map((i) => ({ id: i.id, i, kind: i.type, area: i.area })), ...D.works.map((w) => ({ id: w.id, i: w, kind: 'w', area: w.area }))];
const node = Object.fromEntries(things.map((n) => [n.id, n]));
things.forEach((n) => { n.from = n.kind === 'w' ? [] : (n.i.from || []).map((x) => node[x]).filter(Boolean); });
const SEATS = { d: 3, r: 2 }, AROUND = { d: [-36, 36, 100], r: [-68, 68] }, STEP = 34;

/* Where the seats are. The same order on every screen: reading order on the phone, clockwise on the PC. */
let tall = null, X = [0, 0, 1, 1];
const thread = (a, pts) => { a.pts = pts; a.len = pts.reduce((q, p, i) => q + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0); a.path = 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L'); };
/* On a tall screen the threads share the clear lane down the middle, so none of them runs behind another area:
   far areas go straight along it, near ones swing out beside it. Each arrives on its area's inner side, where nothing sits. */
function bend(a, x, y) {
  const s = Math.sign(x), v = Math.sign(y), alone = Math.abs(y) > 600 && v > 0;
  const c = Math.abs(y) > 600 ? [[(alone ? 0 : 24) * s, 116 * v], [(alone ? 0 : 24) * s, y * 0.62], [(alone ? 0 : 24) * s, y], [x - 118 * s, y]] : [[114 * s, 34 * v], [206 * s, 120 * v], [44 * s, 250 * v], [x - 118 * s, y + 14 * -v]];
  thread(a, arc(c));
}
const arc = (c) => Array.from({ length: 161 }, (_, i) => { const t = i / 160, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map((k) => c.reduce((q, p, j) => q + p[k] * w[j], 0)); });
function settle() {
  const t = view.clientWidth / view.clientHeight < 0.95; if (t === tall) return false; tall = t;
  const at = tall ? [[-292, -905], [292, -905], [-300, -330], [300, -330], [-300, 330], [300, 330], [-292, 905]] : [[-560, -405], [60, -450], [700, -375], [905, 175], [330, 440], [-330, 440], [-905, 175]];
  D.areas.forEach((a, k) => {
    const [x, y] = at[k], l = Math.hypot(x, y); a.x = x; a.y = y; a.th = (x < -200 ? -145 : x > 200 ? -35 : -90) * Math.PI / 180; a.turn = x > 200 ? -1 : 1; // the seats fan over the top and the outer side, so the name below stays clear
    if (tall) return bend(a, x, y); if (a.id === 'hair') return thread(a, arc([[-30, -114], [-10, -250], [-240, -215], [x - 100, y + 62]])); // its name hangs right above the middle, so the thread goes round it
    const p0 = [x / l * 118, y / l * 118], p1 = [x - x / l * 118, y - y / l * 118], dx = p1[0] - p0[0], dy = p1[1] - p0[1], d = Math.hypot(dx, dy), nx = -dy / d, ny = dx / d; // the thread swings just enough to hold its beads
    let A = 14, pts; do { A += 6; pts = Array.from({ length: 161 }, (_, i) => { const s = i / 160, w = Math.sin(s * Math.PI * (d > 420 ? 3 : 2)) * A * Math.sqrt(Math.sin(Math.PI * s)); return [p0[0] + dx * s + nx * w, p0[1] + dy * s + ny * w]; }); a.len = pts.reduce((q, p, i) => q + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0); } while (a.len < STEP * 14.5 && A < 150);
    thread(a, pts);
  });
  const e = 280; X = [Math.min(...D.areas.map((a) => a.x)) - e, Math.min(...D.areas.map((a) => a.y)) - e - (tall ? 0 : 30), Math.max(...D.areas.map((a) => a.x)) + e, Math.max(...D.areas.map((a) => a.y)) + e - 60];
  return true;
}
const onThread = (a, n) => { let left = Math.min(STEP, (a.len - (tall ? 24 : 60)) / a.beads) * (n + 0.6); /* the spacing is set by the whole history, so a new bead never shifts the others */ for (let i = 1; i < a.pts.length; i++) { const p = a.pts[i - 1], q = a.pts[i], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (left <= d) return [p[0] + (q[0] - p[0]) * left / d, p[1] + (q[1] - p[1]) * left / d]; left -= d; } return a.pts.at(-1); };
const seat = (a, deg, r) => { const t = a.th + a.turn * deg * Math.PI / 180; return [a.x + Math.cos(t) * r, a.y + Math.sin(t) * r]; };
/* When each thing leaves its seat for the thread: a design when the next one arrives, a direction when its seat is taken. */
D.areas.forEach((a) => {
  const l = (k) => things.filter((n) => n.area === a.id && n.kind === k).sort((x, y) => x.i.t - y.i.t), v = l('v'), join = [];
  v.forEach((n, i) => { n.back = v[i + 1] ? v[i + 1].i.t : Infinity; }); for (const k of ['d', 'r']) l(k).forEach((n, i, all) => { n.seat = i % SEATS[k]; n.back = all[i + SEATS[k]] ? all[i + SEATS[k]].i.t : Infinity; });
  l('q').forEach((n) => { n.back = n.i.t; }); things.filter((n) => n.area === a.id && n.kind !== 'w' && n.back < Infinity).sort((x, y) => x.back - y.back || x.i.t - y.i.t).forEach((n, i, all) => { n.bead = i; a.beads = all.length; });
});
box.innerHTML = `<button class="node hub" style="left:0;top:0" aria-label="Tuesday today"><span class="disc">${img('l-body')}</span></button>` + things.map((n) => `<button class="node k-${n.kind}" data-id="${n.id}">${n.kind === 'q' ? `<span class="disc"></span><q>${esc(n.i.words)}</q>` : `<span class="disc">${img(n.i.spans ? n.i.shows || '' : n.id)}</span><span class="lab">${esc(n.i.cap || n.i.title)}</span>`}</button>`).join('') + D.areas.map((a) => `<button class="aname" data-a="${a.id}"><b>${a.name}</b><span></span></button>`).join('');
const els = Object.fromEntries($$('.node[data-id]').map((e) => [e.dataset.id, e])), tags = Object.fromEntries($$('.aname').map((e) => [e.dataset.a, e]));
const links = []; things.forEach((n) => n.from.forEach((p) => links.push([p, n])));
const curve = (p, q) => { const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y; return `M${p.x} ${p.y}Q${mx - dy * 0.16} ${my + dx * 0.16} ${q.x} ${q.y}`; };
svg.innerHTML = D.areas.map(() => '<path class="thread"/>').join('') + links.map(() => '<path class="tie"/>').join(''); const threads = $$('.thread', svg), paths = $$('.tie', svg);

let sel = null, level = ''; const barH = () => (S.replay ? (phone() ? 172 : 104) : 0);
const cam = new Camera(view, world, {
  limits: () => { const f = Math.min(view.clientWidth / (X[2] - X[0]), (view.clientHeight - barH()) / (X[3] - X[1])); return { min: f * 0.96, max: Math.max(2.2, f * 7) }; },
  bounds: () => X, pad: () => (phone() ? [0, 0, sel ? story_.offsetHeight : barH(), 0] : [0, sel ? 392 : 0, barH(), 0]),
  painted: (k) => { const s = clamp(1 / k, 0.7, phone() ? 4.4 : 2.4) * (phone() ? 0.84 : 1); for (const a in tags) tags[a].style.transform = `translate(-50%,0) scale(${s})`; const l = k < 0.62 ? 'far' : k < 1.15 ? 'mid' : 'near'; if (l !== level) { level = l; world.dataset.level = l; } },
});
const home = (ms = 700) => { if (sel) choose(null, false); cam.frame(X, ms, 1); };
function arrange() {
  if (!settle()) return; view.classList.toggle('tall', tall); Object.assign(svg.style, { left: `${X[0]}px`, top: `${X[1]}px`, width: `${X[2] - X[0]}px`, height: `${X[3] - X[1]}px` }); svg.setAttribute('viewBox', `${X[0]} ${X[1]} ${X[2] - X[0]} ${X[3] - X[1]}`);
  D.areas.forEach((a, i) => { threads[i].setAttribute('d', a.path); tags[a.id].style.left = `${a.x}px`; tags[a.id].style.top = `${a.y + 119}px`; tags[a.id].style.setProperty('--out', `${tall && Math.abs(a.y) < 600 ? Math.sign(a.x) * 18 : 0}px`); });
}
/* What each thing is at this moment, and so where it sits. */
const stateOf = (n) => (n.kind === 'w' ? (running(n.i) ? 'work' : 'gone') : !shown(n.i) ? 'gone' : n.kind === 'q' ? 'say' : n.back <= S.t ? 'bead' : n.kind === 'v' ? 'cur' : 'side');
const spot = (n, st) => { const a = areaOf[n.area]; return st === 'work' ? seat(a, 0, 184) : st === 'cur' || n.kind === 'v' && st === 'gone' ? [a.x, a.y] : st === 'bead' || st === 'say' || n.kind === 'q' ? onThread(a, n.bead) : n.kind === 'w' ? seat(a, 0, 184) : seat(a, AROUND[n.kind][n.seat], 168); };
const lineage = (id) => { const up = new Set([id]), walk = (n) => n.from.forEach((p) => { if (!up.has(p.id) && stateOf(p) !== 'gone') { up.add(p.id); walk(p); } }); walk(node[id]); const down = things.filter((n) => n.from.some((p) => p.id === id) && stateOf(n) !== 'gone'); down.forEach((n) => up.add(n.id)); const me = node[id]; if (me.kind === 'v' && stateOf(me) === 'cur') things.forEach((n) => { if (n.area === me.area && /side|work/.test(stateOf(n))) up.add(n.id); }); return up; /* the design now keeps its whole company lit */ };
function paint(why) {
  const fam = sel ? lineage(sel) : null; view.classList.toggle('picking', !!sel);
  things.forEach((n) => {
    const e = els[n.id], st = stateOf(n), was = e.dataset.st; if (was !== st) { e.dataset.st = st; e.classList.toggle('pop', !!why && was === 'gone' && st !== 'gone'); e.tabIndex = /cur|side|work/.test(st) ? 0 : -1; } /* older steps are reached with the arrows, along the lines, so Tab stays short */
    [n.x, n.y] = spot(n, st); e.style.transform = `translate(${n.x}px,${n.y}px)`;
    if (st === 'side' || st === 'work') { const a = areaOf[n.area], h = Math.atan2(n.y - a.y, n.x - a.x), r = st === 'work' ? 61 : 43, w = st === 'work' ? 78 : 56, l = $('.lab', e); l.style.left = `${Math.cos(h) * (r + w)}px`; l.style.top = `${Math.sin(h) * (r + 26)}px`; } else if (n.kind !== 'q') $('.lab', e).style.cssText = ''; // words sit on the far side of the picture
    e.classList.toggle('on', !!fam && fam.has(n.id)); e.classList.toggle('sel', sel === n.id); e.classList.toggle('kin', !!sel && (sel === n.id || node[sel].from.includes(n) || n.from.includes(node[sel]))); e.setAttribute('aria-label', n.kind === 'q' ? `You said: ${n.i.words}` : `${areaOf[n.area].name}: ${n.i.cap || n.i.title}`);
    if (n.kind === 'w' && st === 'work' && !n.i.shows) setPic($('.pic', e), current(n.area).id, '');
    const ns = n.i.spans ? [] : S.notes.filter((x) => x.pic === n.id && noteState(x) && noteState(x) !== 'closed'); e.classList.toggle('look', st === 'cur' && !!toLook(n.area).length); e.dataset.note = ns.length ? noteState(ns[0]) : '';
  });
  links.forEach(([p, n], i) => { const on = fam && (p.id === sel || n.id === sel) && fam.has(p.id) && fam.has(n.id); paths[i].classList.toggle('on', !!on); if (on) paths[i].setAttribute('d', curve(p, n)); });
  D.areas.forEach((a, i) => { const t = tags[a.id], w = workIn(a.id).length, l = toLook(a.id).length; $('span', t).innerHTML = l ? '<em>Have a look</em>' : `${w ? win(1) : ''}<i>${esc(lineOf(a.id))}</i>`; t.classList.toggle('on', !!sel && node[sel].area === a.id); threads[i].classList.toggle('on', !!sel && node[sel].area === a.id); });
}
/* Go to the whole area, not only the one picture, so its neighbours stay in sight. */
const go = (n, ms = 700) => { const a = areaOf[n.area], h = phone() ? 262 : 310; cam.frame([Math.min(a.x - h, n.x - 60), Math.min(a.y - (phone() ? 262 : 338), n.y - 60), Math.max(a.x + h, n.x + 60), Math.max(a.y + 262, n.y + 60)], ms, 1); };
function choose(id, move = true) {
  sel = id; const s = story_; document.body.classList.toggle('chosen', !!id); s.inert = !id; paint('pick'); if (!id) return; const n = node[id], i = n.i, up = n.from.filter((p) => stateOf(p) !== 'gone'), down = things.filter((m) => m.from.includes(n) && stateOf(m) !== 'gone');
  const w = i.spans ? i : null, pic = n.kind === 'q' ? null : i.spans ? (i.shows || current(n.area).id) : id;
  const row = (m) => `<li><button class="hop${m.kind === 'q' ? ' words' : ''}" data-hop="${m.id}">${m.kind === 'q' ? `<q>${esc(m.i.words)}</q>` : `${img(m.i.spans ? m.i.shows || 'l-body' : m.id)}<span>${esc(m.i.cap || m.i.title)}</span>`}</button></li>`;
  s.innerHTML = `<button class="btn icon unpick" aria-label="Show everything again">${ic('close')}</button>${pic ? `<button class="big" aria-label="Open the picture">${img(pic)}</button>` : ''}
    <div class="txt"><p class="eyebrow">${w ? win(1) : ''}${areaOf[n.area].name} · ${w ? 'being worked on' : n.kind === 'q' ? 'you decided' : kindWords(i)}</p><h2>${n.kind === 'q' ? `<q>${esc(i.words)}</q>` : esc(w ? w.title : i.cap)}</h2><p class="meta">${w ? `Designer. ${esc(w.step || 'Started ' + ago(startOf(w)))}` : ago(i.t)}</p></div>
    ${pic && !w ? `<button class="btn ink openit">${ic('spot')}Open and mark a spot</button>` : ''}
    <div class="ties">${up.length ? `<h3>Came from</h3><ul>${up.map(row).join('')}</ul>` : ''}${down.length ? `<h3>Led to</h3><ul>${down.map(row).join('')}</ul>` : ''}</div>`;
  s.scrollTop = 0; $('.unpick', s).onclick = () => { choose(null); els[id].focus({ preventScroll: true }); }; const op = (b) => { if (b) b.onclick = () => openPic(i.spans && i.shows ? id : pic, b); }; op($('.big', s)); op($('.openit', s));
  $$('[data-hop]', s).forEach((b) => { b.onclick = () => choose(b.dataset.hop); }); if (move) go(n);
}
box.addEventListener('click', (e) => {
  const t = e.target.closest('.aname'); if (t) return choose(current(t.dataset.a).id); if (e.target.closest('.hub')) return home();
  const b = e.target.closest('.node[data-id]'); if (!b) return; if (!sel && cam.k < 0.5 && stateOf(node[b.dataset.id]) !== 'cur' && phone()) return go(node[b.dataset.id]); /* too small to hit from here: the first tap brings that part closer */ if (sel === b.dataset.id && node[sel].kind !== 'q' && !stateOf(node[sel]).includes('work')) return openPic(sel, $('.disc', b)); choose(b.dataset.id);
});
view.addEventListener('click', (e) => { if (sel && !e.target.closest('.node,.aname')) choose(null); });
document.addEventListener('keydown', (e) => {
  if (V.open) return; if (e.key === 'Escape') { if (sel) { const b = els[sel]; choose(null); b.focus({ preventScroll: true }); } else home(); return; }
  if (!sel || !/^Arrow/.test(e.key) || e.target.closest('textarea,input')) return; const n = node[sel], live = (l) => l.filter((m) => stateOf(m) !== 'gone'); // left: where it came from, right: where it led, up and down: beside it
  const up = live(n.from), down = live(things.filter((m) => m.from.includes(n))), sib = live(things.filter((m) => m.area === n.area)), k = sib.indexOf(n);
  const to = { ArrowLeft: up[0], ArrowRight: down.at(-1), ArrowUp: sib[k - 1], ArrowDown: sib[k + 1] }[e.key]; e.preventDefault(); if (to) choose(to.id);
});
view.addEventListener('focusin', (e) => { const b = e.target.closest('.node[data-id]'); view.scrollTo(0, 0); if (b && b.matches(':focus-visible') && !sel) { const r = b.getBoundingClientRect(), v = view.getBoundingClientRect(); if (r.left < v.left || r.right > v.right || r.top < v.top || r.bottom > v.bottom) go(node[b.dataset.id], 300); } });
chrome({ show: (e) => { const n = node[e.id] || node[current(e.area).id]; go(stateOf(n) === 'gone' ? node[current(e.area).id] : n); }, closed: () => paint('note'), fit: () => !sel && home(300) });
zoomBar(cam, () => home()); document.addEventListener('keydown', camKeys(cam, home));
arrange(); paint(); home(0); onTime((why) => { if (sel && stateOf(node[sel]) === 'gone') choose(null); paint(why); });
let wide = innerWidth; addEventListener('resize', () => { const t = tall; arrange(); if (t !== tall || wide !== innerWidth) { paint(); home(0); } else { cam.bound(); cam.paint(); } wide = innerWidth; });
