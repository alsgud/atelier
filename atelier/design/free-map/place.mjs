/* Works out where everything sits, ONCE. Both takes get their places here, never in the page, so the map is the same
   on every opening and nothing can wobble. Give it the places from last time and nothing already placed moves: only new
   things look for room, near what they belong to.
     place(map, before) -> { vault: { id: [x, y] }, montage: { id: [x, y, wide, high, tilt, how loud] } }
   Everything random comes from the thing's own id, so the same project always gives the same map. */
const GOLD = Math.PI * (3 - Math.sqrt(5));
const seed = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const r1 = (x) => Math.round(x * 10) / 10;

/* How much a thing matters: decides its size, and who picks a place first. */
export const weight = (n, deg) => ({ part: 100, pic: 40 + 14 * (n.big || 0), idea: n.open ? 34 : 14, rule: n.said ? 24 : 16, said: 26, task: ['working', 'review', 'stuck'].includes(n.state) ? 33 : 13, doc: 12, piece: 6 }[n.kind] + Math.min(10, deg / 2));
export const radius = (n, deg) => ({ part: 11, pic: 10 + 2 * (n.big || 0), idea: n.open ? 10 : 6.5, rule: 6.5, said: 6, task: 6, doc: 6.5, piece: 3.2 }[n.kind] + Math.min(5, deg * 0.22));

const degrees = (m) => { const d = {}; for (const l of m.links) { d[l.a] = (d[l.a] || 0) + 1; d[l.b] = (d[l.b] || 0) + 1; } return d; };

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

/* ── The vault: a graph that was allowed to settle once, and then stopped for good ── */
function vault(m, subs, deg, before = {}) {
  const U = 150, N = m.nodes.map((n) => { const s = subs[n.sub], r = seed(n.id), a = r() * 6.283, d = 40 + r() * 90, old = before[n.id]; return { n, id: n.id, sub: n.sub, stray: 0.55 + r() * 0.95, r: radius(n, deg[n.id] || 0), fix: !!old, x: old ? old[0] : n.main ? s.x * U : s.x * U + Math.cos(a) * d, y: old ? old[1] : n.main ? s.y * U : s.y * U + Math.sin(a) * d }; });
  const by = Object.fromEntries(N.map((a) => [a.id, a])), any = N.some((a) => a.fix), free = N.filter((a) => !a.fix);
  if (any) { for (const a of free) { const near = m.links.filter((l) => l.a === a.id || l.b === a.id).sort((x, y) => y.n - x.n).map((l) => by[l.a === a.id ? l.b : l.a]).filter((b) => b.fix)[0]; if (near) { a.x = near.x + 30; a.y = near.y + 12; } } }
  const L = m.links.map((l) => ({ a: by[l.a], b: by[l.b], n: l.n }));
  const T = any ? 0 : 520;
  for (let t = 0; t < T; t++) {
    const heat = 1 - t / T;
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      const a = N[i], b = N[j]; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy + 4; if (d2 > 90000) continue;
      const d = Math.sqrt(d2), f = Math.min(6, ((a.n.main ? 760 : 330) + (b.n.main ? 760 : 330)) / d2 * (a.sub === b.sub ? 1 : 1.7)) * heat; dx *= f / d; dy *= f / d; a.x -= dx; a.y -= dy; b.x += dx; b.y += dy;
    }
    for (const { a, b, n } of L) { const same = a.sub === b.sub, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, hub = a.n.main || b.n.main, far = 1 - Math.min(1, (hub ? weight(a.n.main ? b.n : a.n, 0) : 30) / 40), want = a.r + b.r + (same ? (hub ? (34 + far * 74) * (a.n.main ? b : a).stray : 22) : 60), f = (d - want) / d * (same ? (hub ? 0.02 : 0.045) : 0.007) * Math.min(3, n) * heat, k = a.n.main && !b.n.main ? 0.1 : b.n.main && !a.n.main ? 0.9 : 0.5; a.x += dx * f * k * 2; a.y += dy * f * k * 2; b.x -= dx * f * (1 - k) * 2; b.y -= dy * f * (1 - k) * 2; }
    for (const a of N) { const s = subs[a.sub], g = a.n.main ? 0.2 : 0.006; a.x += (s.x * U - a.x) * g * heat; a.y += (s.y * U - a.y) * g * heat; }
  }
  const gap = (a, b) => a.r + b.r + (a.n.main || b.n.main ? 20 : 10);
  for (let t = 0; t < 260; t++) { // last: nobody on top of anybody, with a little more room sideways for names
    let hit = 0;
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) { const a = N[i], b = N[j]; if (a.fix && b.fix) continue; const dx = (b.x - a.x) / 1.35, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.1, w = gap(a, b); if (d < w) { hit = 1; const p = (w - d) / d * (a.fix || b.fix ? 1 : 0.5); if (!a.fix) { a.x -= dx * p * 1.35; a.y -= dy * p; } if (!b.fix) { b.x += dx * p * 1.35; b.y += dy * p + 0.01; } } }
    if (!hit) break;
  }
  return Object.fromEntries(N.map((a) => [a.id, before[a.id] || [r1(a.x), r1(a.y)]]));
}

/* ── The montage: things laid down one by one, the important ones first, each as near as it can get to what it came from ── */
/* A subject's name, on two lines when that makes it rounder. montage.js draws it with the same two. */
export const two = (name) => { const w = name.split(' '); if (name.length < 11 || w.length < 2) return [name]; let best = [name]; for (let i = 1; i < w.length; i++) { const t = [w.slice(0, i).join(' '), w.slice(i).join(' ')]; if (Math.max(...t.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = t; } return best; };
const cut = (s, n) => (s.length > n ? s.slice(0, n) : s);
function size(n, pics, s = 1) {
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
const TILT = { pic: 3.4, idea: 2.8, rule: 1.6, said: 2.2, task: 2.4, doc: 4.2, piece: 1.2, part: 1 };
/* Words are never covered. Pictures may lie over each other's edges, and paper over a picture's edge. */
const lap = (a, b) => { const p = (a.n.kind === 'pic') + (b.n.kind === 'pic'), paper = (x) => ['idea', 'doc', 'task'].includes(x.n.kind); return p === 2 ? 20 : p && (paper(a) || paper(b)) ? 15 : -13; };
const clash = (a, b, x, y, more = 0) => { const g = lap(a, b) - more; return Math.abs(a.x + x - b.x) < (a.w + b.w) / 2 - g && Math.abs(a.y + y - b.y) < (a.h + b.h) / 2 - g; };
function montage(m, subs, deg, before = {}, pics, letters = 64) {
  const loud = {}; /* What you said last in a subject, and what you still want, is written large. The rest is small print. */
  for (const s of Object.keys(subs)) { const mine = m.nodes.filter((n) => n.sub === s && (n.said || (n.kind === 'idea' && n.open) || n.kind === 'rule')).map((n) => [n, (n.said || n.open ? 1e13 : 0) + (n.t || 0) - (n.kind === 'said' && n.words.length > 80 ? 4e8 : 0)]).sort((a, b) => b[1] - a[1]); mine.forEach(([n], i) => (loud[n.id] = i < 2 ? 2 - i * 0.25 : i < 5 ? 1.35 : n.open ? 1.35 : 1)); }
  const box = (n) => { const s = n.main ? letters : loud[n.id] || (n.kind === 'task' && ['working', 'review', 'stuck'].includes(n.state) ? 1.4 : 1), [w, h] = size(n, pics, s), r = seed(n.id + '.tilt'), tilt = (r() * 2 - 1) * (TILT[n.kind] || 0) * (n.big > 1 ? 0.5 : 1); return { n, id: n.id, w, h, tilt, s, x: 0, y: 0 }; };
  const all = {}, laid = [], tied = {};
  for (const l of m.links) { (tied[l.a] ??= []).push([l.b, l.n]); (tied[l.b] ??= []).push([l.a, l.n]); }
  const settle = (b, near, spots, flat) => {
    const r = seed(b.id + '.spot'), turn = r() * 6.283; let best = null;
    for (let k = 1; k < 150 && !best; k++) for (let i = 0, c = 10 + k * 2; i < c; i++) {
      const a = turn + (i / c) * 6.283, d = k * 11, x = near.x + Math.cos(a) * d * flat, y = near.y + Math.sin(a) * d; b.x = b.y = 0;
      if (spots.some((o) => clash(b, o, x, y))) continue; const score = Math.hypot(x / flat, y) + r() * 34; if (!best || score < best[2]) best = [x, y, score];
    }
    [b.x, b.y] = best || [near.x + 900, near.y]; spots.push(b);
  };
  const big = (b) => (b.n.main ? 1e9 : b.w * b.h * (b.n.kind === 'pic' ? 1 : 1.25)), order = (a, b) => big(b) - big(a) || (a.id < b.id ? -1 : 1);
  for (const [id, p] of Object.entries(before)) { const n = m.nodes.find((x) => x.id === id); if (n) { all[id] = { n, id, x: p[0], y: p[1], w: p[2], h: p[3], tilt: p[4], s: p[5] }; laid.push(all[id]); } }
  if (laid.length) { for (const b of m.nodes.filter((n) => !all[n.id]).map(box).sort(order)) { const near = (tied[b.id] || []).sort((x, y) => y[1] - x[1]).map(([i]) => all[i]).find(Boolean) || { x: 0, y: 0 }; settle(b, near, laid, 1.2); all[b.id] = b; } }
  else {
    const piles = Object.values(subs).map((s) => {
      const mine = m.nodes.filter((n) => n.sub === s.id).map(box).sort(order), spots = [], r = seed(s.id + '.flat')(), flat = 1.05 + r * 0.45;
      for (const b of mine) { if (b.n.main) { spots.push(b); continue; } const near = (tied[b.id] || []).filter(([i]) => i !== s.id).sort((x, y) => y[1] - x[1]).map(([i]) => spots.find((o) => o.id === i)).find(Boolean) || spots[0]; settle(b, { x: near.x * 0.8, y: near.y * 0.8 }, spots, flat); }
      return { s, spots, R: Math.max(...spots.map((b) => Math.hypot(b.x, b.y) + b.w / 2)) };
    }).sort((a, b) => b.spots.length - a.spots.length);
    for (const p of piles) { // whole piles slide in towards where their subject belongs, and stop where they would touch
      const U = 175, tx = p.s.x * U, ty = p.s.y * U; let best = null;
      for (let k = 0; k < 90; k++) { for (let i = 0, c = k ? 12 + k * 2 : 1; i < c; i++) { const a = (i / c) * 6.283 + k, x = tx + Math.cos(a) * k * 42 * 1.15, y = ty + Math.sin(a) * k * 42; const score = Math.hypot(x - tx, y - ty) + Math.hypot(x / 1.7, y) * 0.9; if (best && score >= best[2]) continue; if (!laid.some((o) => Math.abs(o.x - x) < p.R + o.w && Math.abs(o.y - y) < p.R + o.h && p.spots.some((b) => clash(b, o, x, y, 24)))) best = [x, y, score]; } if (best && k * 42 > best[2]) break; }
      for (const b of p.spots) { b.x += best[0]; b.y += best[1]; laid.push(b); all[b.id] = b; }
    }
  }
  if (letters === 64 && !Object.keys(before).length) { // the names must be readable with the whole map in view, so their letters are as tall as the map asks for
    const v = Object.values(all), span = (p, q) => Math.max(...v.map((b) => b[p] + b[q] / 2)) - Math.min(...v.map((b) => b[p] - b[q] / 2)), k = Math.min(1380 / span('x', 'w'), 740 / span('y', 'h')), tall = Math.round(Math.min(130, 21 / k)); if (tall > 66) return montage(m, subs, deg, before, pics, tall);
  }
  return Object.fromEntries(Object.values(all).map((b) => [b.id, before[b.id] || [r1(b.x), r1(b.y), r1(b.w), r1(b.h), r1(b.tilt), b.s]]));
}

export function place(m, before = {}, pics) { const deg = degrees(m), subs = subjects(m); return { vault: vault(m, subs, deg, before.vault), montage: montage(m, subs, deg, before.montage, pics) }; }
