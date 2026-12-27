// Where everything on the project map sits, worked out ONCE, when the map is made (C-58, atelier/briefs/r8-map-build.md).
//
// Why it exists: the map must be the same on every opening and nothing may move by itself. So the server places things
// and keeps the places; the page only draws them. A port of the accepted design's two files, atelier/design/free-map/
// place.mjs (Full) and atelier/design/montage/place.mjs (Simple), with these differences for a map that lives for
// months: a thing that changed subject looks for a new place; a new subject gets a free spot and the others stay where
// they are (the design laid every mat out again); and a map that changed wholesale (first names) is laid out afresh.
// Everything random comes from the thing's own id, so the same project always gives the same map.
const GOLD = Math.PI * (3 - Math.sqrt(5));
const seed = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const r1 = (x) => Math.round(x * 10) / 10, DAY = 864e5, LIVE = ['working', 'review', 'stuck'];

const degrees = (m) => { const d = {}; for (const l of m.links) { d[l.a] = (d[l.a] || 0) + 1; d[l.b] = (d[l.b] || 0) + 1; } return d; };

/* A subject's name, on two lines when that makes it rounder. The page draws it with the same two. */
export const two = (name) => { const w = name.split(' '); if (name.length < 11 || w.length < 2) return [name]; let best = [name]; for (let i = 1; i < w.length; i++) { const t = [w.slice(0, i).join(' '), w.slice(i).join(' ')]; if (Math.max(...t.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = t; } return best; };

/* ════ Full: things laid down one by one, the important ones first, each as near as it can get to what it came from ════ */

/* How much a thing matters: decides its size on the page, and who picks a place first. */
export const weight = (n, deg) => ({ part: 100, pic: 40 + 14 * (n.big || 0), idea: n.open ? 34 : 14, rule: n.said ? 24 : 16, said: 26, task: LIVE.includes(n.state) ? 33 : 13, doc: 12, piece: 6 }[n.kind] + Math.min(10, deg / 2));

/* Subjects first: those with much in common stand near each other, in a loose oval with no centre and no rows. */
function subjects(m) {
  const S = m.nodes.filter((n) => n.main), at = Object.fromEntries(m.nodes.map((n) => [n.id, n.sub])), tie = {}, size = {};
  for (const n of m.nodes) size[n.sub] = (size[n.sub] || 0) + 1;
  for (const l of m.links) { const a = at[l.a], b = at[l.b]; if (a !== b) { const k = [a, b].sort().join('|'); tie[k] = (tie[k] || 0) + l.n; } }
  const p = S.map((s, i) => { const r = seed(s.id + '.sub'); return { id: s.id, r: 0.5 + Math.sqrt(size[s.id]) / 6, x: Math.cos(i * GOLD) * Math.sqrt(i + 0.5) * 1.6 + r() * 0.4, y: Math.sin(i * GOLD) * Math.sqrt(i + 0.5) * 1.6 + r() * 0.4 }; });
  for (let t = 0; t < 600; t++) {
    const heat = 0.12 * (1 - t / 600);
    for (const a of p) for (const b of p) if (a !== b) {
      const dx = b.x - a.x, dy = (b.y - a.y) * 1.75, d = Math.hypot(dx, dy) || 0.01, want = a.r + b.r, k = tie[[a.id, b.id].sort().join('|')] || 0;
      const f = d < want ? (d - want) * 0.9 : Math.min(1, k / 40) * (d - want) * 0.25 - 0.32 / (d * d);
      a.x += (dx / d) * f * heat; a.y += (dy / d) * f * heat;
    }
    for (const a of p) { a.x -= a.x * 0.02 * heat; a.y -= a.y * 0.03 * heat; }
  }
  return Object.fromEntries(p.map((a) => [a.id, a]));
}

const cut = (s, n) => (s.length > n ? s.slice(0, n) : s);
function fullSize(n, pics, s = 1) {
  const r = seed(n.id + '.size')(), text = (w0, f0, words, p0) => { const w = w0 * s, font = f0 * s, pad = p0 * s; const per = (w - pad * 2) / (font * 0.56), lines = Math.max(1, Math.ceil(cut(words, 104).length / per + 0.35)); return [w, lines * font * 1.36 + pad * 2]; };
  switch (n.kind) {
    case 'part': { const rows = two(n.name); return [Math.max(...rows.map((x) => x.length)) * s * 0.5 + s * 1.7, (rows.length * 1.12 + 1.15) * s]; } // s: how tall its letters are
    case 'pic': { const [w, h] = pics?.[n.id] || [4, 3], area = [186, 270, 385, 520][n.big || 0] ** 2 * 0.72, a = Math.max(0.5, Math.min(2.6, w / h)); return [Math.sqrt(area * a), Math.sqrt(area / a)]; }
    case 'idea': return n.open ? text(212, 20, n.name, 18) : text(132 + r * 24, 13.5, n.name, 12);
    case 'rule': return text(n.said ? 214 : 178, n.said ? 19 : 16, n.name, 6);
    case 'said': return text(n.words.length > 60 ? 250 : 200, 18, n.words, 8);
    case 'task': return text(172, 13, n.name, 12);
    case 'doc': return [96, 124];
    default: return [n.name.length * 7.4 + 12, 24];
  }
}
const FULL_TILT = { pic: 3.4, idea: 2.8, rule: 1.6, said: 2.2, task: 2.4, doc: 4.2, piece: 1.2, part: 1 };
/* Words are never covered. Pictures may lie over each other's edges, and paper over a picture's edge. */
const lap = (a, b) => { const p = (a.n.kind === 'pic') + (b.n.kind === 'pic'), paper = (x) => ['idea', 'doc', 'task'].includes(x.n.kind); return p === 2 ? 20 : p && (paper(a) || paper(b)) ? 15 : -13; };
const clash = (a, b, x, y, more = 0) => { const g = lap(a, b) - more; return Math.abs(a.x + x - b.x) < (a.w + b.w) / 2 - g && Math.abs(a.y + y - b.y) < (a.h + b.h) / 2 - g; };

function montage(m, subs, deg, before, pics, letters = 64) {
  const loud = {}; /* What you said last in a subject, and what you still want, is written large. The rest is small print. */
  for (const s of Object.keys(subs)) { const mine = m.nodes.filter((n) => n.sub === s && (n.said || (n.kind === 'idea' && n.open) || n.kind === 'rule')).map((n) => [n, (n.said || n.open ? 1e13 : 0) + (n.t || 0) - (n.kind === 'said' && n.words.length > 80 ? 4e8 : 0)]).sort((a, b) => b[1] - a[1]); mine.forEach(([n], i) => (loud[n.id] = i < 2 ? 2 - i * 0.25 : i < 5 ? 1.35 : n.open ? 1.35 : 1)); }
  const box = (n) => { const s = n.main ? letters : loud[n.id] || (n.kind === 'task' && LIVE.includes(n.state) ? 1.4 : 1), [w, h] = fullSize(n, pics, s), r = seed(n.id + '.tilt'), tilt = (r() * 2 - 1) * (FULL_TILT[n.kind] || 0) * (n.big > 1 ? 0.5 : 1); return { n, id: n.id, w, h, tilt, s, x: 0, y: 0 }; };
  const all = {}, laid = [], tied = {};
  for (const l of m.links) { (tied[l.a] ??= []).push([l.b, l.n]); (tied[l.b] ??= []).push([l.a, l.n]); }
  const settle = (b, near, spots, flat) => {
    const r = seed(b.id + '.spot'), turn = r() * 6.283; let best = null;
    for (let k = 1; !best; k++) for (let i = 0, c = 10 + k * 2; i < c; i++) { // as far out as it takes: never on top of another
      const a = turn + (i / c) * 6.283, d = k * 11, x = near.x + Math.cos(a) * d * flat, y = near.y + Math.sin(a) * d; b.x = b.y = 0;
      if (spots.some((o) => clash(b, o, x, y))) continue; const score = Math.hypot(x / flat, y) + r() * 34; if (!best || score < best[2]) best = [x, y, score];
    }
    [b.x, b.y] = best; spots.push(b);
  };
  const big = (b) => (b.n.main ? 1e9 : b.w * b.h * (b.n.kind === 'pic' ? 1 : 1.25)), order = (a, b) => big(b) - big(a) || (a.id < b.id ? -1 : 1);
  for (const [id, p] of Object.entries(before)) { const n = m.nodes.find((x) => x.id === id); if (n) { all[id] = { n, id, x: p[0], y: p[1], w: p[2], h: p[3], tilt: p[4], s: p[5] }; laid.push(all[id]); } }
  if (laid.length) {
    const named = Math.max(...laid.filter((b) => b.n.main).map((b) => b.s), 0); if (named) letters = named; // a new subject's name is as tall as the others
    for (const b of m.nodes.filter((n) => !all[n.id]).map(box).sort(order)) { const near = (tied[b.id] || []).sort((x, y) => y[1] - x[1]).map(([i]) => all[i]).find(Boolean) || { x: 0, y: 0 }; settle(b, near, laid, 1.2); all[b.id] = b; }
  } else {
    const piles = Object.values(subs).map((s) => {
      const mine = m.nodes.filter((n) => n.sub === s.id).map(box).sort(order), spots = [], r = seed(s.id + '.flat')(), flat = 1.05 + r * 0.45;
      for (const b of mine) { if (b.n.main) { spots.push(b); continue; } const near = (tied[b.id] || []).filter(([i]) => i !== s.id).sort((x, y) => y[1] - x[1]).map(([i]) => spots.find((o) => o.id === i)).find(Boolean) || spots[0]; settle(b, { x: near.x * 0.8, y: near.y * 0.8 }, spots, flat); }
      return { s, spots, R: Math.max(...spots.map((b) => Math.hypot(b.x, b.y) + b.w / 2)) };
    }).sort((a, b) => b.spots.length - a.spots.length);
    for (const p of piles) { // whole piles slide in towards where their subject belongs, and stop where they would touch
      const U = 175, tx = p.s.x * U, ty = p.s.y * U; let best = null;
      for (let k = 0; k < 90; k++) { for (let i = 0, c = k ? 12 + k * 2 : 1; i < c; i++) { const a = (i / c) * 6.283 + k, x = tx + Math.cos(a) * k * 42 * 1.15, y = ty + Math.sin(a) * k * 42; const score = Math.hypot(x - tx, y - ty) + Math.hypot(x / 1.7, y) * 0.9; if (best && score >= best[2]) continue; if (!laid.some((o) => Math.abs(o.x - x) < p.R + o.w && Math.abs(o.y - y) < p.R + o.h && p.spots.some((b) => clash(b, o, x, y, 24)))) best = [x, y, score]; } if (best && k * 42 > best[2]) break; }
      const [bx, by] = best || [tx + 4000, ty];
      for (const b of p.spots) { b.x += bx; b.y += by; laid.push(b); all[b.id] = b; }
    }
  }
  if (letters === 64 && !Object.keys(before).length) { // the names must be readable with the whole map in view, so their letters are as tall as the map asks for
    const v = Object.values(all), span = (p, q) => Math.max(...v.map((b) => b[p] + b[q] / 2)) - Math.min(...v.map((b) => b[p] - b[q] / 2)), k = Math.min(1380 / span('x', 'w'), 740 / span('y', 'h')), tall = Math.round(Math.min(130, 21 / k)); if (tall > 66) return montage(m, subs, deg, before, pics, tall);
  }
  return Object.fromEntries(Object.values(all).map((b) => [b.id, before[b.id] || [r1(b.x), r1(b.y), r1(b.w), r1(b.h), r1(b.tilt), b.s]]));
}

/* Full's places: { id: [x, y, wide, high, tilt, how loud] }, and each thing's weight. One arrangement serves both a PC
   and a phone, as the design does (a phone opens on a part of it). Pictures' true proportions come in `pics`. */
export function placeFull(m, before = {}, pics) {
  if (!m.nodes.length) return { places: {}, weight: {} };
  const deg = degrees(m), subs = subjects(m);
  return { places: montage(m, subs, deg, before, pics), weight: Object.fromEntries(m.nodes.map((n) => [n.id, weight(n, deg[n.id] || 0)])) };
}

/* ════ Simple: each subject a mat on a table, with what stands on it and room kept for what comes out ════ */

/* room: what is left of the screen once the bars are off. letters: name, standing words, words that come. pics: the
   longer side's scale of a standing picture and of one that comes. */
const FORMS = {
  wide: { room: [1400, 770], flat: 1.5, letters: [27, 13.6, 5.6], pics: [112, 38], stand: { pics: 2, words: 2 }, come: 14, name: [150, 32], askew: 260, gap: 12 },
  tall: { room: [370, 640], flat: 1.35, letters: [25, 17.5, 8.8], pics: [84, 40], stand: { pics: 1, words: 1 }, come: 3, name: [158, 48], askew: 40, gap: 5 },
};

/* A decision that quotes the owner is two things: what they said, and what was decided because of it. `heard` gives the
   keyword, cut from the quote itself. Returns a copy: Full keeps the decision whole, Simple shows the two. The page
   does this same split when it draws Simple, so the ids and fields here are part of the contract. */
export function splitHeard(m) {
  const nodes = m.nodes.map((n) => ({ ...n })), links = m.links.map((l) => ({ ...l }));
  for (const [id, key] of Object.entries(m.heard || {})) {
    const r = nodes.find((n) => n.id === id && n.kind === 'rule' && n.said); if (!r) continue; const q = 'q:' + id;
    nodes.push({ id: q, kind: 'said', name: r.words, words: r.words, said: 1, sub: r.sub, t: r.t - 1, key, ...(r.dayOnly ? { dayOnly: 1 } : {}) });
    links.push({ a: q, b: id, why: 'led to this decision', n: 4 }, { a: q, b: r.sub, why: 'you said this about it', n: 2 }); r.words = r.line; delete r.said;
  }
  return { ...m, nodes, links };
}

/* How much a thing matters now. */
export function score(n, now, deg = 0) {
  const base = { pic: 20 + 12 * (n.big || 0), idea: n.open ? 34 : 12, rule: n.said ? 24 : 18, said: 26, task: LIVE.includes(n.state) ? 60 : n.state === 'done' ? 10 : 13, doc: 7 }[n.kind] || 0;
  return base + Math.min(8, deg / 2) + 9 * Math.exp(-Math.max(0, now - (n.t || 0)) / (9 * DAY));
}

/* { id: 0 | 1 | 2 }: 0 stands always, 1 comes when you pick the subject, 2 when its story, a search or a link asks for
   it. `rank` orders the standing ones. The keywords chosen as `top` go first; then one of each kind before a second. */
export function levels(m) {
  const deg = degrees(m), tier = {}, rank = {};
  for (const s of m.nodes.filter((n) => n.main)) {
    tier[s.id] = 0; const mine = m.nodes.filter((n) => n.sub === s.id && !n.main).map((n) => ({ n, v: score(n, m.now, deg[n.id]) + ((m.top || []).includes(n.id) ? 1000 - m.top.indexOf(n.id) : 0) })).sort((a, b) => b.v - a.v || (a.n.id < b.n.id ? -1 : 1));
    for (const { n } of mine) tier[n.id] = 2;
    const pics = mine.filter((x) => x.n.kind === 'pic').slice(0, 2).filter((x, i) => !i || x.n.big), used = {}, words = mine.filter((x) => ['idea', 'rule', 'said'].includes(x.n.kind)).map((x, i) => { const seen = (used[x.n.kind] = (used[x.n.kind] || 0) + 1); return { ...x, v: x.v - (x.v > 900 ? 0 : (seen - 1) * 40) - i * 1e-3 }; }).sort((a, b) => b.v - a.v).slice(0, 3);
    for (const x of [...pics, ...words]) tier[x.n.id] = 0; pics.forEach((x, i) => (rank[x.n.id] = i)); words.forEach((x, i) => (rank[x.n.id] = i));
    let left = 17 - pics.length - words.length; const more = {}; /* and again one of each kind before many of one: pictures alone don't tell what happened */
    for (const x of mine) { const c = tier[x.n.id] ? (more[x.n.kind] = (more[x.n.kind] || 0) + 1) : 0; x.v -= x.v > 900 ? 0 : c * 5; } mine.sort((a, b) => b.v - a.v || (a.n.id < b.n.id ? -1 : 1));
    for (const x of mine) if (tier[x.n.id] === 2 && (left > 0 || LIVE.includes(x.n.state))) { tier[x.n.id] = 1; left--; }
  }
  return { tier, rank };
}

/* How much room a thing takes, for letters of a given height. Handwriting is wide, and wider on some devices. */
export const PADS = { idea: [1.3, 1.1], rule: [2.2, 1.0], said: [1.5, 1.1], task: [3, 1.1], doc: [1.5, 1.7] };
function simpleSize(n, f, F, sizes, stands) {
  if (n.kind === 'pic') { const [w, h] = sizes?.[n.id] || [4, 3], a = Math.max(0.62, Math.min(2.1, w / h)), side = F.pics[stands ? 0 : 1] * (stands ? [0.94, 1, 1.14, 1.3][n.big || 0] : 1); return [side * Math.sqrt(a), side / Math.sqrt(a)]; }
  const text = n.kind === 'said' ? `“${n.key}”` : n.key, wide = { task: 0.54, doc: 0.54 }[n.kind] || 0.63, words = text.split(' '), all = text.length * wide * f;
  const most = f * (n.kind === 'doc' ? 7.5 : stands ? 8 : 8.5), rows = all <= most * 1.12 || words.length < 2 ? 1 : Math.min(3, words.length, Math.ceil(all / most)), longest = Math.max(...words.map((w) => w.length)) * wide * f, [px, py] = PADS[n.kind];
  return [Math.max(longest, (all / rows) * (rows > 1 ? 1.16 : 1)) + px * f, rows * f * 1.3 + py * f];
}
const SIMPLE_TILT = { pic: 2.6, idea: 2.4, rule: 0, said: 1.2, task: 1.6, doc: 3 };

/* One subject: its name in the middle, what stands round it, and in the gaps the room for what comes later. Older things
   look for a place on the left and newer ones on the right, as far as there is room: that is the only order there is. */
/* `kept`: the places already made. With them come `world`, everything shown on the whole table (levels 0 and 1, every
   subject, in the table's own coordinates), and `others`, the other subjects' mats: the design only ever laid a map
   once, so it looked no further than the subject's own things, and a new one landed on the neighbour's. */
function lay(m, s, tier, rank, name, F, sizes, kept, world, others) {
  const mine = m.nodes.filter((n) => n.sub === s.id && !n.main), rows = two(s.name), f0 = F.letters[0] * name, w0 = Math.max(Math.max(...rows.map((r) => r.length)) * f0 * 0.5, F.name[0] + (mine.some((n) => LIVE.includes(n.state)) ? (F === FORMS.wide ? 88 : 84) : 0)) + 8, h0 = rows.length * f0 * 1.1 + F.name[1];
  const pics = mine.filter((n) => n.kind === 'pic' && tier[n.id] === 0).length; /* the more pictures stand, the fewer words need to; a phone shows one or the other */
  const come = mine.filter((n) => tier[n.id] < 2).sort((a, b) => score(b, m.now) - score(a, m.now)); /* a phone has room for fewer */
  const box = (n) => { const stands = tier[n.id] === 0 && rank[n.id] < (n.kind === 'pic' ? F.stand.pics : Math.max(F.stand.words > 1 ? 1 : 0, F.stand.words - pics)), t = stands ? 0 : tier[n.id] === 2 || come.indexOf(n) >= F.come ? 2 : 1, first = stands && rank[n.id] === 0, f = (stands ? F.letters[1] : F.letters[2]) * (first && n.kind !== 'pic' ? (F === FORMS.tall ? 1.45 : 1.24) : 1), [w, h] = simpleSize(n, f, F, sizes, stands), r = seed(n.id + '.tilt'); return { n, id: n.id, t, w, h, f, tilt: (r() * 2 - 1) * SIMPLE_TILT[n.kind] * (stands ? 1 : 1.2), x: 0, y: 0 }; };
  const [ox, oy] = kept ? kept.mats[s.id].slice(4) : [0, 0], meets = (o, x, y, w, h) => Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2;
  const head = { id: s.id, n: s, t: 0, x: 0, y: 0, w: w0, h: h0, f: f0, tilt: 0 }, spots = [head], todo = [], later = [];
  /* A subject that got busier writes its name larger, but not over what already stands beside it. */
  const was = kept?.at[s.id];
  if (was && (w0 > was[2] || h0 > was[3]) && world.some((o) => o.id !== s.id && meets(o, ox, oy, w0, h0))) Object.assign(head, { w: was[2], h: was[3], f: was[5] });
  /* New things keep clear of what is in `world`, so it must hold the name's new size before any of them is placed. */
  const named = world?.find((o) => o.id === s.id); if (named) Object.assign(named, { w: head.w, h: head.h });
  for (const n of mine) { const old = kept?.at[n.id]; if (old) spots.push({ id: n.id, n, t: old[6], x: old[0] - ox, y: old[1] - oy,w: old[2], h: old[3], tilt: old[4], f: old[5] }); else { const b = box(n); (b.t === 2 ? later : todo).push(b); } }
  const area = [...todo, ...spots.filter((b) => b.t < 2)].reduce((q, b) => q + (b.w + 6) * (b.h + 6), 0), W = Math.sqrt(area * 1.12 * F.flat), when = [...mine].sort((a, b) => (a.t || 0) - (b.t || 0)).map((n) => n.id), gap = (a, b) => (a.t + b.t === 0 ? (F === FORMS.tall ? 2 : 4) : a.t && b.t ? 2.4 : 3);
  const near = (o, b, x, y) => Math.abs(o.x - x) < (o.w + b.w) / 2 + gap(o, b) && Math.abs(o.y - y) < (o.h + b.h) / 2 + gap(o, b) + (o.n.main && b.n.kind === 'pic' && !b.t ? 9 : 0); /* room for the tape */
  const hit = (b, x, y) => (kept ? world.some((o) => near(o, b, x + ox, y + oy)) : spots.some((o) => o.t < 2 && near(o, b, x, y)));
  /* Better further out on open table than on a neighbour's mat. */
  const trespass = (b, x, y) => (kept && others.some((o) => meets(o, x + ox, y + oy, b.w, b.h)) ? 220 : 0);
  todo.sort((a, b) => a.t - b.t || b.w * b.h - a.w * a.h || (a.id < b.id ? -1 : 1));
  for (const b of todo) {
    const r = seed(b.id + '.spot'), want = ((when.indexOf(b.id) + 0.5) / when.length - 0.5) * W * 0.86, turn = r() * 6.283; let best = null; const step = b.t ? 3 : 5;
    for (let k = 1; !best || k * step <= best[2]; k++) { for (let i = 0, c = 10 + k * 2; i < c; i++) { const a = turn + (i / c) * 6.283, x = Math.cos(a) * k * step * F.flat, y = Math.sin(a) * k * step; if (hit(b, x, y)) continue; const p = (Math.abs(x) + b.w / 2) / F.flat, q = Math.abs(y) + b.h / 2, reach = Math.max(p, q) + Math.min(p, q) * 0.12, v = reach * (b.t ? 1.5 : 1.6) + Math.abs(x - want) * (b.t ? 0.5 : 0.22) + r() * 5 + trespass(b, x, y); if (!best || v < best[2]) best = [x, y, v]; } }
    [b.x, b.y] = best; spots.push(b);
    if (kept && b.t < 2) world.push({ ...b, x: b.x + ox, y: b.y + oy });
  }
  const L = Math.min(...spots.map((b) => b.x - b.w / 2)), R = Math.max(...spots.map((b) => b.x + b.w / 2)), T = Math.min(...spots.map((b) => b.y - b.h / 2)), B = Math.max(...spots.map((b) => b.y + b.h / 2)), pad = F === FORMS.tall ? 5 : 9;
  /* The rest gets a place on the mat too, but no room of its own: the page finds free room near it when asked. */
  for (const b of later) { const r = seed(b.id + '.spot'), want = ((when.indexOf(b.id) + 0.5) / when.length - 0.5) * (R - L); let best = null; for (let i = 0; i < 90; i++) { const x = L + b.w / 2 + r() * Math.max(0, R - L - b.w), y = T + b.h / 2 + r() * Math.max(0, B - T - b.h), v = Math.abs(x - want) * 0.6 + spots.reduce((q, o) => q + [9, 2, 1][o.t] * Math.max(0, (o.w + b.w) / 2 - Math.abs(o.x - x)) * Math.max(0, (o.h + b.h) / 2 - Math.abs(o.y - y)) / b.h, 0); if (!best || v < best[2]) best = [x, y, v]; } b.x = best[0]; b.y = best[1]; spots.push(b); }
  return { s, spots, ox, oy, w: R - L + pad * 2, h: B - T + pad * 2, cx: (L + R) / 2, cy: (T + B) / 2 };
}

/* The mats on the table. Many loose tries, each laying the mats down one after another, then the one that shows
   largest and keeps subjects near those they share most with. They are laid askew on purpose, so no rows appear. */
function table(m, piles, F) {
  const at = Object.fromEntries(m.nodes.map((n) => [n.id, n.sub])), tie = {}; for (const l of m.links) { const a = at[l.a], b = at[l.b]; if (a && b && a !== b) { const k = a < b ? a + '|' + b : b + '|' + a; tie[k] = (tie[k] || 0) + l.n; } }
  const [RW, RH] = F.room; let top = null; const pull = (a, b) => Math.min(60, tie[a.q.s.id < b.q.s.id ? a.q.s.id + '|' + b.q.s.id : b.q.s.id + '|' + a.q.s.id] || 0);
  for (let go = 0; go < 150; go++) {
    const r = seed(m.name + go), p = [], todo = piles.map((q) => ({ q, x: 0, y: 0, w: q.w + F.gap, h: q.h + F.gap, o: q.w * q.h * (0.55 + r()) })).sort((a, b) => b.o - a.o);
    for (const a of todo) {
      const xs = [0], ys = [0], off = () => (r() - 0.5) * 120; for (const b of p) { xs.push(b.x - (a.w + b.w) / 2, b.x + (a.w + b.w) / 2, b.x + off(), b.x + off()); ys.push(b.y - (a.h + b.h) / 2, b.y + (a.h + b.h) / 2, b.y + off(), b.y + off()); } let best = null; const l = Math.min(0, ...p.map((b) => b.x - b.w / 2)), e = Math.max(0, ...p.map((b) => b.x + b.w / 2)), t = Math.min(0, ...p.map((b) => b.y - b.h / 2)), u = Math.max(0, ...p.map((b) => b.y + b.h / 2)), cx = (l + e) / 2, cy = (t + u) / 2;
      for (const x of xs) for (const y of ys) { const far = Math.max((Math.max(e, x + a.w / 2) - Math.min(l, x - a.w / 2)) / RW, (Math.max(u, y + a.h / 2) - Math.min(t, y - a.h / 2)) / RH) / 2; if (best && far * 1000 > best[2] + 60) continue; if (p.some((b) => Math.abs(b.x - x) < (a.w + b.w) / 2 - 0.01 && Math.abs(b.y - y) < (a.h + b.h) / 2 - 0.01)) continue; let v = far * 1000 + p.reduce((q, b) => q + Math.max(0, 1 - Math.abs(b.y - y) / 26) + Math.max(0, 1 - Math.abs(b.x - x) / 26), 0) * 22 + (Math.abs(x - cx) / RW + Math.abs(y - cy) / RH) * 160; for (const b of p) v += (pull(a, b) * Math.hypot((b.x - x) / RW, (b.y - y) / RH)) * 1.1; if (!best || v < best[2]) best = [x, y, v]; }
      a.x = best[0]; a.y = best[1]; p.push(a);
    }
    const L = Math.min(...p.map((a) => a.x - a.w / 2)), R = Math.max(...p.map((a) => a.x + a.w / 2)), T = Math.min(...p.map((a) => a.y - a.h / 2)), B = Math.max(...p.map((a) => a.y + a.h / 2)), k = Math.min(RW / (R - L), RH / (B - T));
    let far = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) far += pull(p[i], p[j]) * Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
    let rows = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) rows += Math.max(0, 1 - Math.abs(p[i].y - p[j].y) / 26) + Math.max(0, 1 - Math.abs(p[i].x - p[j].x) / 26); // no rows, no columns
    const v = k * 1000 - far / 900 - (rows * F.askew) / p.length; if (!top || v > top.v) top = { v, k, p: p.map((a) => ({ ...a, x: a.x - (L + R) / 2, y: a.y - (T + B) / 2 })) };
  }
  return top.p;
}

/* A mat for a subject that wasn't there before: the free spot nearest the middle, so the kept mats stay put. */
function freeSpot(w, h, taken, F) {
  const [RW, RH] = F.room, xs = [0], ys = [0];
  for (const [x, y, bw, bh] of taken) { xs.push(x - (w + bw) / 2, x, x + (w + bw) / 2); ys.push(y - (h + bh) / 2, y, y + (h + bh) / 2); }
  let best = null;
  for (const x of xs) for (const y of ys) { const v = Math.hypot(x / RW, y / RH); if ((!best || v < best[2]) && !taken.some((b) => Math.abs(b[0] - x) < (w + b[2]) / 2 - 0.01 && Math.abs(b[1] - y) < (h + b[3]) / 2 - 0.01)) best = [x, y, v]; }
  return best || [Math.max(...taken.map((b) => b[0] + b[2] / 2)) + w / 2, 0];
}

function simplePlaces(m, tier, rank, before, sizes) {
  const out = {}, count = (s) => m.nodes.filter((n) => n.sub === s.id).length, subs = m.nodes.filter((n) => n.main), most = Math.max(...subs.map(count));
  for (const [form, F] of Object.entries(FORMS)) {
    const kept = before[form]?.mats && subs.some((s) => before[form].mats[s.id]) ? before[form] : null;
    const loud = (s) => { const live = m.nodes.some((n) => n.sub === s.id && LIVE.includes(n.state)), v = count(s) / most + (live ? 0.3 : 0); return v > 0.8 ? 1.24 : v > 0.42 ? 1.06 : 0.9; };
    const pile = (s, ...more) => lay(m, s, tier, rank, loud(s), F, sizes, ...more), at = {}, mats = {};
    const write = (q, ox, oy) => { for (const b of q.spots) at[b.id] = (!b.n.main && kept?.at[b.id]) || [r1(ox + b.x), r1(oy + b.y), r1(b.w), r1(b.h), r1(b.tilt), Math.round(b.f * 100) / 100, b.t]; };
    const fresh = (q, x, y) => { const ox = x - q.cx, oy = y - q.cy; mats[q.s.id] = [x, y, q.w, q.h, ox, oy].map(r1); write(q, ox, oy); };
    if (!kept) for (const { q, x, y } of table(m, subs.map((s) => pile(s, null)), F)) fresh(q, x, y);
    else {
      /* Subjects already on the table come first, one after another, each seeing what the ones before it added. */
      const old = subs.filter((s) => kept.mats[s.id]), rect = Object.fromEntries(old.map((s) => [s.id, { x: kept.mats[s.id][0], y: kept.mats[s.id][1], w: kept.mats[s.id][2], h: kept.mats[s.id][3] }]));
      const world = m.nodes.flatMap((n) => { const a = kept.at[n.id]; return a && rect[n.sub] && a[6] < 2 ? [{ id: n.id, n, x: a[0], y: a[1], w: a[2], h: a[3], t: a[6] }] : []; });
      for (const s of old) {
        const q = pile(s, kept, world, old.filter((o) => o !== s).map((o) => rect[o.id])), k = kept.mats[s.id];
        write(q, q.ox, q.oy);
        /* A mat only ever grows, as far as what now stands on it. */
        const span = (c, size, mid, wide) => { const lo = c - size / 2, hi = c + size / 2, a = mid - wide / 2, b = mid + wide / 2; return lo >= a - 0.3 && hi <= b + 0.3 ? [mid, wide] : [(Math.min(lo, a) + Math.max(hi, b)) / 2, Math.max(hi, b) - Math.min(lo, a)]; };
        const [x, w] = span(q.ox + q.cx, q.w, k[0], k[2]), [y, h] = span(q.oy + q.cy, q.h, k[1], k[3]);
        mats[s.id] = [x, y, w, h, q.ox, q.oy].map(r1); rect[s.id] = { x, y, w, h };
      }
      const taken = old.map((s) => [rect[s.id].x, rect[s.id].y, rect[s.id].w + F.gap, rect[s.id].h + F.gap]);
      for (const s of subs.filter((s) => !kept.mats[s.id])) { const q = pile(s, null), w = q.w + F.gap, h = q.h + F.gap, [x, y] = freeSpot(w, h, taken, F); fresh(q, x, y); taken.push([x, y, w, h]); }
    }
    out[form] = { at, mats };
  }
  return out;
}

/* Simple, whole: splits heard words off their decisions, decides what stands, and places both forms. Every thing that
   isn't a subject needs a `key` before it gets here. */
export function placeSimple(m, before = {}, sizes) {
  if (!m.nodes.some((n) => n.main)) return { places: { wide: { at: {}, mats: {} }, tall: { at: {}, mats: {} } }, tier: {}, weight: {} };
  const s = splitHeard(m), { tier, rank } = levels(s), deg = degrees(s);
  return { places: simplePlaces(s, tier, rank, before, sizes), tier, weight: Object.fromEntries(s.nodes.map((n) => [n.id, Math.round(n.main ? 100 : score(n, s.now, deg[n.id]))])) };
}
