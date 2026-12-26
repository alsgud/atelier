/* Works out what stands, what waits, and where everything sits, ONCE, when the map is made. Never in the page: so the
   map is the same on every opening, and bringing detail out can't move anything, because its room was kept from the start.
     levels(map)              -> { id: 0 | 1 | 2 }   0 stands always, 1 comes when you pick the subject, 2 when its story, a search or a link asks for it
     place(map, tier, before) -> { wide, tall }      each { at: { id: [x, y, w, h, tilt, letters, level] }, mats: { subject: [x, y, w, h] } }
   Two arrangements of the same things: "wide" for a PC, "tall" for a phone. One map squeezed into both was unreadable in one.
   Give it the places from last time and nothing already placed moves; a new thing looks for room on its subject's mat.
   Sizes are in screen pixels of the screen each arrangement is made for (1440 x 900, and a 390 x 844 phone). In a smaller frame less is drawn, never smaller.
   Everything random comes from the thing's own id. */
const seed = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const r1 = (x) => Math.round(x * 10) / 10, DAY = 864e5, LIVE = ['working', 'review', 'stuck'];

/* room: what is left of the screen once the bars are off. letters: name, standing words, words that come. pics: the longer side's scale of a standing picture and of one that comes. */
const FORMS = {
  wide: { room: [1400, 770], flat: 1.5, letters: [27, 13.6, 5.6], pics: [112, 38], stand: { pics: 2, words: 2 }, come: 14, name: [150, 32], askew: 260, gap: 12 },
  tall: { room: [370, 640], flat: 1.35, letters: [25, 17.5, 8.8], pics: [84, 40], stand: { pics: 1, words: 1 }, come: 3, name: [158, 48], askew: 40, gap: 5 },
};

/* A decision that quotes the owner is two things: what they said, and what was decided because of it. The quote is written
   down inside the decision, so it came first; it has no time of its own and stands just before it. m.heard gives the
   keyword, cut from the quote itself. */
export function heard(m) {
  for (const [id, key] of Object.entries(m.heard || {})) {
    const r = m.nodes.find((n) => n.id === id && n.kind === 'rule' && n.said); if (!r) continue; const q = 'q:' + id;
    m.nodes.push({ id: q, kind: 'said', name: r.words, words: r.words, said: 1, sub: r.sub, t: r.t - 1, key, ...(r.dayOnly ? { dayOnly: 1 } : {}) });
    m.links.push({ a: q, b: id, why: 'led to this decision', n: 4 }, { a: q, b: r.sub, why: 'you said this about it', n: 2 }); r.words = r.line; delete r.said;
  }
  delete m.heard; return m;
}

/* ── How much a thing matters now ── */
export function score(n, now, deg = 0) {
  const base = { pic: 20 + 12 * (n.big || 0), idea: n.open ? 34 : 12, rule: n.said ? 24 : 18, said: 26, task: LIVE.includes(n.state) ? 60 : n.state === 'done' ? 10 : 13, doc: 7 }[n.kind] || 0;
  return base + Math.min(8, deg / 2) + 9 * Math.exp(-Math.max(0, now - (n.t || 0)) / (9 * DAY));
}
/* The lead's own choice of keywords (names file, "top") goes first. Then the best, but one of each kind before a second
   one, so a glance shows an idea, a decision and your words, not three of the same. */
export function levels(m) {
  const deg = {}, tier = {}; for (const l of m.links) for (const x of [l.a, l.b]) deg[x] = (deg[x] || 0) + 1;
  for (const s of m.nodes.filter((n) => n.main)) {
    tier[s.id] = 0; const mine = m.nodes.filter((n) => n.sub === s.id && !n.main).map((n) => ({ n, v: score(n, m.now, deg[n.id]) + ((m.top || []).includes(n.id) ? 1000 - m.top.indexOf(n.id) : 0) })).sort((a, b) => b.v - a.v || (a.n.id < b.n.id ? -1 : 1));
    for (const { n } of mine) tier[n.id] = 2;
    const pics = mine.filter((x) => x.n.kind === 'pic').slice(0, 2).filter((x, i) => !i || x.n.big), used = {}, words = mine.filter((x) => ['idea', 'rule', 'said'].includes(x.n.kind)).map((x, i) => { const seen = (used[x.n.kind] = (used[x.n.kind] || 0) + 1); return { ...x, v: x.v - (x.v > 900 ? 0 : (seen - 1) * 40) - i * 1e-3 }; }).sort((a, b) => b.v - a.v).slice(0, 3);
    for (const x of [...pics, ...words]) tier[x.n.id] = 0; m.rank ??= {}; pics.forEach((x, i) => (m.rank[x.n.id] = i)); words.forEach((x, i) => (m.rank[x.n.id] = i));
    let left = 17 - pics.length - words.length; const more = {}; /* and again one of each kind before many of one: pictures alone don't tell what happened */
    for (const x of mine) { const c = tier[x.n.id] ? (more[x.n.kind] = (more[x.n.kind] || 0) + 1) : 0; x.v -= x.v > 900 ? 0 : c * 5; } mine.sort((a, b) => b.v - a.v || (a.n.id < b.n.id ? -1 : 1));
    for (const x of mine) if (tier[x.n.id] === 2 && (left > 0 || LIVE.includes(x.n.state))) { tier[x.n.id] = 1; left--; }
  }
  return tier;
}

/* A subject's name, on two lines when that makes it rounder. */
export const two = (name) => { const w = name.split(' '); if (name.length < 11 || w.length < 2) return [name]; let best = [name]; for (let i = 1; i < w.length; i++) { const t = [w.slice(0, i).join(' '), w.slice(i).join(' ')]; if (Math.max(...t.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = t; } return best; };

/* How much room a thing takes, for letters of a given height. Handwriting is wide, and wider on some devices. */
export const PADS = { idea: [1.3, 1.1], rule: [2.2, 1.0], said: [1.5, 1.1], task: [3, 1.1], doc: [1.5, 1.7] };
function size(n, f, F, sizes, stands) {
  if (n.kind === 'pic') { const [w, h] = sizes?.[n.id] || [4, 3], a = Math.max(0.62, Math.min(2.1, w / h)), side = F.pics[stands ? 0 : 1] * (stands ? [0.94, 1, 1.14, 1.3][n.big || 0] : 1); return [side * Math.sqrt(a), side / Math.sqrt(a)]; }
  const text = n.kind === 'said' ? `“${n.key}”` : n.key, wide = { task: 0.54, doc: 0.54 }[n.kind] || 0.63, words = text.split(' '), all = text.length * wide * f;
  const most = f * (n.kind === 'doc' ? 7.5 : stands ? 8 : 8.5), rows = all <= most * 1.12 || words.length < 2 ? 1 : Math.min(3, words.length, Math.ceil(all / most)), longest = Math.max(...words.map((w) => w.length)) * wide * f, [px, py] = PADS[n.kind];
  return [Math.max(longest, (all / rows) * (rows > 1 ? 1.16 : 1)) + px * f, rows * f * 1.3 + py * f];
}
const TILT = { pic: 2.6, idea: 2.4, rule: 0, said: 1.2, task: 1.6, doc: 3 };

/* One subject: its name in the middle, what stands round it, and in the gaps the room for what comes later. Older things
   look for a place on the left and newer ones on the right, as far as there is room: that is the only order there is. */
function lay(m, s, tier, name, F, sizes, kept) {
  const mine = m.nodes.filter((n) => n.sub === s.id && !n.main), rows = two(s.name), f0 = F.letters[0] * name, w0 = Math.max(Math.max(...rows.map((r) => r.length)) * f0 * 0.5, F.name[0] + (mine.some((n) => LIVE.includes(n.state)) ? (F === FORMS.wide ? 88 : 84) : 0)) + 8, h0 = rows.length * f0 * 1.1 + F.name[1];
  const pics = mine.filter((n) => n.kind === 'pic' && tier[n.id] === 0).length; /* the more pictures stand, the fewer words need to; a phone shows one or the other */
  const come = mine.filter((n) => tier[n.id] < 2).sort((a, b) => score(b, m.now) - score(a, m.now)); /* a phone has room for fewer */
  const box = (n) => { const stands = tier[n.id] === 0 && m.rank[n.id] < (n.kind === 'pic' ? F.stand.pics : Math.max(F.stand.words > 1 ? 1 : 0, F.stand.words - pics)), t = stands ? 0 : tier[n.id] === 2 || come.indexOf(n) >= F.come ? 2 : 1, first = stands && m.rank[n.id] === 0, f = (stands ? F.letters[1] : F.letters[2]) * (first && n.kind !== 'pic' ? (F === FORMS.tall ? 1.45 : 1.24) : 1), [w, h] = size(n, f, F, sizes, stands), r = seed(n.id + '.tilt'); return { n, id: n.id, t, w, h, f, tilt: (r() * 2 - 1) * TILT[n.kind] * (stands ? 1 : 1.2), x: 0, y: 0 }; };
  const spots = [{ id: s.id, n: s, t: 0, x: 0, y: 0, w: w0, h: h0, f: f0, tilt: 0 }], todo = [], later = [];
  for (const n of mine) { const old = kept?.at[n.id]; if (old) spots.push({ id: n.id, n, t: old[6], x: old[0] - kept.mats[s.id][4], y: old[1] - kept.mats[s.id][5], w: old[2], h: old[3], tilt: old[4], f: old[5] }); else { const b = box(n); (b.t === 2 ? later : todo).push(b); } }
  const area = [...todo, ...spots.filter((b) => b.t < 2)].reduce((q, b) => q + (b.w + 6) * (b.h + 6), 0), W = Math.sqrt(area * 1.12 * F.flat), when = [...mine].sort((a, b) => (a.t || 0) - (b.t || 0)).map((n) => n.id), gap = (a, b) => (a.t + b.t === 0 ? (F === FORMS.tall ? 2 : 4) : a.t && b.t ? 2.4 : 3);
  const hit = (b, x, y) => spots.some((o) => o.t < 2 && Math.abs(o.x - x) < (o.w + b.w) / 2 + gap(o, b) && Math.abs(o.y - y) < (o.h + b.h) / 2 + gap(o, b) + (o.n.main && b.n.kind === 'pic' && !b.t ? 9 : 0)); /* room for the tape */
  todo.sort((a, b) => a.t - b.t || b.w * b.h - a.w * a.h || (a.id < b.id ? -1 : 1));
  for (const b of todo) {
    const r = seed(b.id + '.spot'), want = ((when.indexOf(b.id) + 0.5) / when.length - 0.5) * W * 0.86, turn = r() * 6.283; let best = null; const step = b.t ? 3 : 5;
    for (let k = 1; k < 130; k++) { for (let i = 0, c = 10 + k * 2; i < c; i++) { const a = turn + (i / c) * 6.283, x = Math.cos(a) * k * step * F.flat, y = Math.sin(a) * k * step; if (hit(b, x, y)) continue; const p = (Math.abs(x) + b.w / 2) / F.flat, q = Math.abs(y) + b.h / 2, reach = Math.max(p, q) + Math.min(p, q) * 0.12, v = reach * (b.t ? 1.5 : 1.6) + Math.abs(x - want) * (b.t ? 0.5 : 0.22) + r() * 5; if (!best || v < best[2]) best = [x, y, v]; } if (best && k * step > best[2]) break; }
    b.x = best[0]; b.y = best[1]; spots.push(b);
  }
  const L = Math.min(...spots.map((b) => b.x - b.w / 2)), R = Math.max(...spots.map((b) => b.x + b.w / 2)), T = Math.min(...spots.map((b) => b.y - b.h / 2)), B = Math.max(...spots.map((b) => b.y + b.h / 2)), pad = F === FORMS.tall ? 5 : 9;
  /* The rest gets a place on the mat too, but no room of its own: room.js finds free room near it when it is asked for. */
  for (const b of later) { const r = seed(b.id + '.spot'), want = ((when.indexOf(b.id) + 0.5) / when.length - 0.5) * (R - L); let best = null; for (let i = 0; i < 90; i++) { const x = L + b.w / 2 + r() * Math.max(0, R - L - b.w), y = T + b.h / 2 + r() * Math.max(0, B - T - b.h), v = Math.abs(x - want) * 0.6 + spots.reduce((q, o) => q + [9, 2, 1][o.t] * Math.max(0, (o.w + b.w) / 2 - Math.abs(o.x - x)) * Math.max(0, (o.h + b.h) / 2 - Math.abs(o.y - y)) / b.h, 0); if (!best || v < best[2]) best = [x, y, v]; } b.x = best[0]; b.y = best[1]; spots.push(b); }
  return { s, spots, w: R - L + pad * 2, h: B - T + pad * 2, cx: (L + R) / 2, cy: (T + B) / 2 };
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

export function place(m, tier, before = {}, sizes) {
  const out = {}, count = (s) => m.nodes.filter((n) => n.sub === s.id).length, most = Math.max(...m.nodes.filter((n) => n.main).map(count));
  for (const [form, F] of Object.entries(FORMS)) {
    const kept = before[form], subs = m.nodes.filter((n) => n.main); /* the more there is now, the larger the name */
    const loud = (s) => { const live = m.nodes.some((n) => n.sub === s.id && LIVE.includes(n.state)), v = count(s) / most + (live ? 0.3 : 0); return v > 0.8 ? 1.24 : v > 0.42 ? 1.06 : 0.9; };
    const piles = subs.map((s) => lay(m, s, tier, loud(s), F, sizes, kept?.mats[s.id] ? kept : null)), at = {}, mats = {};
    const put = kept && piles.every((p) => kept.mats[p.s.id]) ? piles.map((q) => { const k = kept.mats[q.s.id]; return { q, x: k[4] + q.cx, y: k[5] + q.cy, w: Math.max(q.w, k[2]) + F.gap, h: Math.max(q.h, k[3]) + F.gap }; }) : table(m, piles, F);
    for (const { q, x, y } of put) { const ox = x - q.cx, oy = y - q.cy, k = kept?.mats[q.s.id]; mats[q.s.id] = [x, y, q.w, q.h, ox, oy].map(r1); if (k && k[2] >= q.w - 0.2 && k[3] >= q.h - 0.2) mats[q.s.id] = k; for (const b of q.spots) at[b.id] = kept?.at[b.id] || [r1(b.x + ox), r1(b.y + oy), r1(b.w), r1(b.h), r1(b.tilt), Math.round(b.f * 100) / 100, b.t]; }
    out[form] = { at, mats };
  }
  return out;
}
