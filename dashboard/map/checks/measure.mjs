// Two promises of the map, measured on the open map itself: nothing jumps (still), and what is lit can be read (read).
// A port of still.mjs and read.mjs from atelier/design/montage/checks. Taken from the pen while the map is drawn: where each
// letter, thing and line really lands. Stored places can't change, so they prove nothing.
// The same code runs in a real browser (checks/run.mjs) and in node over a made-up page (test/ui-map.test.mjs).
//   M: every export of the map's files in one object, as checks/serve.mjs puts on window.M. Needs less motion switched on
//   (then every fade is done at once); next: waits until a frame is drawn.
const twice = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const fontSize = (g) => parseFloat(/([\d.]+)px/.exec(g.font)[1]);

/* Listens in on the painter. Every frame starts a new log: { o, words: [[x, y]], box, name } and { line }, in the order drawn. */
function listen(M) {
  const { V } = M, { g } = V, full = V.view === 'full', L = full ? M.Full : M.Simple, own = { ...['draw', 'thing', 'name', 'names', 'links'].reduce((q, k) => ({ ...q, [k]: L[k] }), {}) }, pen = { translate: g.translate, fillText: g.fillText, moveTo: g.moveTo, quadraticCurveTo: g.quadraticCurveTo };
  const S = { log: [], least: 99 }; let who = null, tie = 0, from = null;
  const px = (x, y) => { const m = g.getTransform(); return [(m.a * x + m.c * y + m.e) / V.dpr, (m.b * x + m.d * y + m.f) / V.dpr]; };
  const during = (make, f) => function (...z) { who = make(...z); who.n = S.log.length; const r = f.apply(this, z); if (who.box || who.name) S.log.push(who); who = null; return r; };
  L.draw = function (...z) { S.log = []; return own.draw.apply(this, z); };
  L.thing = during((G, o) => ({ o, words: [] }), own.thing);
  if (full) L.names = function (...z) { tie = 2; const r = own.names.apply(this, z); tie = 0; return r; };
  else { L.name = during((G, o) => ({ o, words: [], name: 1 }), own.name); L.links = function (...z) { tie = 1; const r = own.links.apply(this, z); tie = 0; return r; }; }
  g.translate = function (x, y) {
    const r = pen.translate.call(g, x, y);
    if (who && !who.name && !who.box) { const { o } = who, s = full ? V.cam.k : L.scale(o) * (1 + o.l * 0.06) * (0.86 + 0.14 * o.v), t = (o.tilt * (1 - o.l) * Math.PI) / 180, [cx, cy] = px(0, 0); who.box = { x: cx, y: cy, w: (o.w * s) / 2, h: (o.h * s) / 2, c: Math.cos(t), s: Math.sin(t) }; }
    return r;
  };
  g.fillText = function (t, x, y, ...z) {
    let e = who; if (tie === 2) { const o = V.P.subs.find((s) => s.n.rows.includes(t) && Math.abs(M.toScreen(s.x, s.y)[0] - x) < 1); e = o && (S.log.find((q) => q.name && q.o === o) || (S.log.push({ o, words: [], name: 1, n: S.log.length }), S.log.at(-1))); }
    if (e) {
      const m = g.getTransform(), f = fontSize(g), wide = g.measureText(t).width, left = { left: 0, center: 0.5, right: 1 }[g.textAlign] ?? 0; if (e.name || (!full && e.o.v > 0.9)) S.least = Math.min(S.least, (f * Math.hypot(m.a, m.b)) / V.dpr); e.at ||= px(x, y);
      for (let i = 0; i <= 12; i++) for (const d of [-0.25, 0, 0.25]) e.words.push(px(x - wide * left + (wide * i) / 12, y + d * f));
    }
    return pen.fillText.call(g, t, x, y, ...z);
  };
  g.moveTo = function (x, y) { if (tie === 1) from = [x, y]; return pen.moveTo.call(g, x, y); };
  g.quadraticCurveTo = function (mx, my, x, y) { if (tie === 1) S.log.push({ n: S.log.length, line: Array.from({ length: 41 }, (_, i) => { const t = i / 40; return [(1 - t) ** 2 * from[0] + 2 * t * (1 - t) * mx + t * t * x, (1 - t) ** 2 * from[1] + 2 * t * (1 - t) * my + t * t * y]; }) }); return pen.quadraticCurveTo.call(g, mx, my, x, y); };
  S.stop = () => { for (const k in own) if (own[k]) L[k] = own[k]; Object.assign(g, pen); };
  /* Where everything that can be seen stands now. An agent's mark is a page element beside its thing. */
  S.spots = () => { const at = new Map(); for (const e of S.log) if (e.name ? e.at : e.box && e.o.a * (full ? e.o.g : e.o.v) > 0.04) at.set((e.name ? 'name ' : '') + e.o.id, e.name ? e.at : [e.box.x, e.box.y]); for (const [o, m] of V.marks) at.set('mark ' + o.id, /\((-?[\d.e-]+)px, ?(-?[\d.e-]+)px\)/.exec(m.style.transform).slice(1).map(Number)); return at; };
  return S;
}
const everyNth = (l, most) => l.filter((x, i) => i % Math.ceil(l.length / most) === 0);

/* With the camera held still: pointing at everything, picking subjects and things and leaving them, walking a story, searching,
   a later answer. What shows before and after may not have moved more than 2 px; the one thing pointed at may grow and is let
   off up to 12. Then with the camera free: after leaving, everything is back to the pixel. */
export async function still(M, { most = 1e9, next = twice, later } = {}) {
  const { V } = M, S = listen(M), full = V.view === 'full', whole = { ...V.cam }, out = { seen: 0, pointed: 0, picks: 0, steps: 0, searched: 0, updates: 0, moved: [], back: [] };
  const hold = () => { V.tween = V.glide = null; Object.assign(V.cam, whole); M.moved(); }, see = async (held = 1) => { for (let i = 0; i < 2; i++) { if (held) hold(); M.need(); await next(); } return S.spots(); };
  const name = (id) => { const [kind, i] = id.includes(' ') ? id.split(' ') : ['', id]; return `${kind} ${V.P.by[i]?.key || V.P.by[i]?.n.name}`.trim(); };
  const compare = (was, now, when, but, list = out.moved) => { for (const [id, p] of now) { const q = was.get(id); if (!q) continue; out.seen++; const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!(d <= 2) && !(but && id.endsWith(but) && d < 12)) list.push(`${when}: ${name(id)} ${d.toFixed(0)} px`); } };
  try {
    const first = await see(); let was = first; const { P } = V;
    for (const o of everyNth(P.all.filter((o) => full || o.want || o.main), most)) { M.point(o, 1); const now = await see(); compare(was, now, `pointing at ${o.n.name}`, o.id); was = now; out.pointed++; }
    M.point(null, 1); compare(first, await see(), 'after pointing');
    const picks = full ? [...P.subs, ...everyNth(P.all.filter((o) => !o.main), Math.min(most, 24))] : P.subs;
    for (const s of picks) {
      const a = await see(); M.tapped(s); let last = await see(); compare(a, last, `picking ${s.n.name}`, s.id); out.picks++;
      for (const x of everyNth(M.Story.now.steps, 9)) { M.Story.point(x.o); const now = await see(); compare(last, now, `step ${x.o.n.name}`, x.o.id); last = now; out.steps++; }
      M.Story.point(null); M.leave(); compare(a, await see(), `leaving ${s.n.name}`);
    }
    for (const w of everyNth([...new Set(P.all.flatMap((o) => o.n.name.toLowerCase().split(/[^a-z']+/)).filter((w) => w.length > 4))], 8)) {
      const a = await see(); M.gather(w, M.find(P, w), 'w:' + w); compare(a, await see(), `searching ${w}`); M.gather(w, [], 'w:' + w); compare(a, await see(), `clearing ${w}`); out.searched++;
    }
    for (const s of picks.slice(0, 12)) { hold(); M.tapped(s); await see(0); M.leave(); const now = await see(0); compare(first, now, `after ${s.n.name}`, '', out.back); if (now.size !== first.size) out.back.push(`after ${s.n.name}: ${now.size} drawn, was ${first.size}`); }
    if (['x', 'y', 'k'].some((a) => V.cam[a] !== whole[a])) out.back.push('the view is not the one before');
    if (later) for (const [i, m] of later.entries()) for (const open of [null, P.subs[0]]) { if (open) M.tapped(V.P.by[open.id]); const a = await see(); M.update(m); compare(a, await see(), `answer ${i + 1}${open ? ' with a subject open' : ''}`); out.updates++; if (open) M.leave(); }
    return out;
  } finally { S.stop(); }
}

/* The whole map, every subject picked and every story drawn on the map. Simple: no thing covers another's words, nothing
   covers a name, every step is there and in sight, every line can be followed and keeps off the subject's name. Full is seen
   from across the room, so there small things may be scribbles: names and marks are always readable, and what is picked shows
   its words large beside it, whole and on the screen. page: false where there is no real page to measure boxes on. */
export async function read(M, { most = 1e9, next = twice, page = true } = {}) {
  const { V, Story } = M, S = listen(M), full = V.view === 'full', out = { wrong: [], least: 99, picks: 0, came: 0, held: 0, stories: 0, steps: 0, lines: 0, through: 0 };
  const see = async () => { for (let i = 0; i < 2; i++) { M.need(); await next(); } }, inside = ([x, y], b, m = 0) => { const dx = x - b.x, dy = y - b.y; return Math.abs(dx * b.c + dy * b.s) < b.w - m && Math.abs(dy * b.c - dx * b.s) < b.h - m; };
  const over = (e) => S.log.filter((z) => z.box && z.n > e.n && z.o.v > 0.5), spread = (b) => { const l = []; for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) { const u = (i / 4 - 1) * b.w * 0.97, v = (j / 3 - 1) * b.h * 0.97; l.push([b.x + u * b.c - v * b.s, b.y + u * b.s + v * b.c]); } return l; };
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const plain = (when) => {
    if (full) { const l = [...V.marks.values()].map((m) => m.getBoundingClientRect()); if (page) for (const [i, a] of l.entries()) for (const b of l.slice(i + 1)) if (meet(a, b)) out.wrong.push(`${when}: two marks cover each other`); return; }
    for (const e of S.log) {
      if ((!e.box && !e.name) || e.o.a < 0.5 || (e.box && e.o.v < 0.5) || !e.words.length) continue;
      for (const z of over(e)) if (z.o !== e.o && e.words.some((p) => inside(p, z.box, 1))) out.wrong.push(`${when}: "${z.o.key}" covers words of "${e.o.key || e.o.n.name}"`);
      if (e.box) for (const s of S.log) if (s.name && s.o.a > 0.5 && s.n > e.n && s.words.some((p) => inside(p, e.box, 1))) out.wrong.push(`${when}: "${e.o.key}" lies under the name "${s.o.n.name}"`);
    }
  };
  try {
    await see(); plain('whole'); const { P } = V;
    if (full) for (const o of everyNth(P.all, most)) {
      M.tapped(o); await see(); out.picks++; plain(o.n.name); const when = `picked ${o.n.name}`; if (Story.now?.of !== o) out.wrong.push(`${when}: no story`); if (!V.peek) out.wrong.push(`${when}: nothing pops up`);
      else { const said = V.peek.e.textContent, words = o.kind === 'said' ? o.n.words.slice(0, 40) : o.n.name; if (!said.includes(words.slice(0, 40))) out.wrong.push(`${when}: its words are not shown`);
        if (page) { const x = M.$('.pm-pop:last-child', V.ui.air), r = { left: V.peek.e.offsetLeft, top: V.peek.e.offsetTop }, s = getComputedStyle(x), left = parseFloat(s.getPropertyValue('--x')) + r.left, top = parseFloat(s.getPropertyValue('--y')) + r.top, p = M.pad(); if (left < 0 || top < p[0] - 2 || left + V.peek.w > V.w - p[1] + 12 || top + V.peek.h > V.h - p[2] + 2) out.wrong.push(`${when}: what pops up is not whole on the screen (${[left, top, left + V.peek.w, top + V.peek.h].map(Math.round)})`); const [cx, cy] = M.toScreen(o.x, o.y); if (cx > left && cx < left + V.peek.w && cy > top && cy < top + V.peek.h && !V.phone) out.wrong.push(`${when}: what pops up covers it`); } }
      M.leave(); await see();
    } else for (const s of everyNth(P.subs, most)) {
      M.tapped(s); await see(); out.picks++; plain(s.n.name); const came = S.log.filter((e) => e.box && e.o.sub === s.id && e.o.v > 0.5 && e.o.t === 1).length, stand = S.spots(), home = Story.now; out.came += came; out.held += s.mine.filter((o) => o.t === 1).length - came;
      for (const o of s.mine) {
        V.sel = o; Story.show(Story.thing(o), 1); V.sel = null; M.light(); await see(); if (!V.trail) { Story.show(home); continue; }
        const st = [...new Set(Story.now.steps.filter((x) => x.main).map((x) => x.o))].filter((x) => x.sub === s.id), when = `${s.n.name}, story of "${o.key}"`; out.stories++; out.steps += st.length;
        for (const x of st) { const e = S.log.find((e) => e.box && e.o === x && x.v > 0.5); if (!e) { out.wrong.push(`${when}: "${x.key}" is not on the map`); continue; } const pts = x.kind === 'pic' ? spread(e.box) : e.words, hid = pts.filter((p) => p[0] < 0 || p[0] > V.w || p[1] < 0 || p[1] > V.h || over(e).some((z) => z.o !== x && inside(p, z.box, 1))).length / pts.length; if (hid > (x.kind === 'pic' ? 0.04 : 0)) out.wrong.push(`${when}: ${(hid * 100).toFixed(0)}% of "${x.key}" is hidden`); }
        const ls = S.log.filter((e) => e.line); out.lines += ls.length; if (ls.length !== st.length - 1) out.wrong.push(`${when}: ${ls.length} lines drawn for ${st.length} steps`);
        for (const [i, e] of ls.entries()) { const free = e.line.filter((p) => !over(e).some((z) => inside(p, z.box))), seen = free.length / e.line.length, long = e.line.slice(1).reduce((q, p, j) => q + Math.hypot(p[0] - e.line[j][0], p[1] - e.line[j][1]), 0); if (seen < 0.75 || long * seen < 14) out.wrong.push(`${when}: line ${i + 1} is ${(long * seen).toFixed(0)} px in sight of ${long.toFixed(0)}`); if (S.log.some((n) => n.name && n.o === s && e.line.some((p) => n.words.some((w) => Math.hypot(w[0] - p[0], w[1] - p[1]) < 5)))) { out.through++; out.wrong.push(`${when}: line ${i + 1} crosses the subject's name`); } }
        for (const [id, q] of S.spots()) { const was = stand.get(id); if (was && Math.hypot(q[0] - was[0], q[1] - was[1]) > 1) out.wrong.push(`${when}: "${V.P.by[id]?.key || id}" moved`); }
        Story.show(home);
      }
      M.leave(); await see();
    }
    out.least = S.least; const least = full ? (V.phone ? 13.9 : 16.9) : 10; if (S.least < least) out.wrong.push(`letters of ${S.least.toFixed(1)} px`); return out;
  } finally { S.stop(); }
}

/* A later answer: something finished, something new in a subject, nothing else. */
export function laterAnswers(m) {
  const a = structuredClone(m), t = a.nodes.find((n) => ['working', 'review', 'stuck'].includes(n.state)) || a.nodes.find((n) => n.kind === 'task'); if (t) { t.state = 'done'; t.t = a.now; t.life = [...(t.life || []), [a.now, 'done']]; } a.v = 'later 1';
  const b = structuredClone(a), like = b.nodes.find((n) => n.kind === 'idea'), id = like.id + '-new', put = (at, dx, dy) => { const [x, y, ...r] = at[like.id]; at[id] = [x + dx, y + dy, ...r]; }; b.v = 'later 2'; b.nodes.push({ ...like, id, name: 'A new idea just now', words: 'A new idea just now', key: 'New just now', open: true, t: b.now });
  for (const f of ['pc', 'phone']) { if (b.places[f] !== b.places[f === 'pc' ? 'phone' : ''] ) put(b.places[f], 0, 900); put(b.simple.places[f].at, 0, 60); b.simple.places[f].at[id][6] = 1; } b.simple.tier[id] = 1; b.simple.weight[id] = 1; return [a, b];
}
