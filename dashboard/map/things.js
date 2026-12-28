// From the server's answer to the things on the map, once for each view, and the words that go with a thing.
//
// Why two sets: Full and Simple stand differently and Simple shows a decision that quotes the owner as two things.
// Why merge() is so careful: while the map is open the owner is looking at it. What stands keeps its place, its size and
// its layer, whatever a later answer says; only states, words and new things come in (nothing moves by itself).
import { V, KIND, LIVE, DAY, day, plain, role, upper } from './base.js';

const two = (name) => { // a subject's name on one line or two; the server sends `rows`, this is for when it doesn't
  const w = name.split(' '); if (name.length < 11 || w.length < 2) return [name];
  let best = [name]; for (let i = 1; i < w.length; i++) { const t = [w.slice(0, i).join(' '), w.slice(i).join(' ')]; if (Math.max(...t.map((x) => x.length)) < Math.max(...best.map((x) => x.length))) best = t; }
  return best;
};

/* The same split as splitHeard in lib/project-map-place.mjs, whose places already hold these ids. */
export function split(nodes, links, heard = {}) {
  nodes = nodes.map((n) => ({ ...n })); links = [...links];
  for (const [id, key] of Object.entries(heard)) {
    const r = nodes.find((n) => n.id === id && n.kind === 'rule' && n.said); if (!r) continue;
    const q = 'q:' + id;
    nodes.push({ id: q, kind: 'said', name: r.words, words: r.words, said: 1, sub: r.sub, t: r.t ? r.t - 1 : 0, key, ...(r.dayOnly ? { dayOnly: 1 } : {}) });
    links.push({ a: q, b: id, why: 'led to this decision', n: 4 }, { a: q, b: r.sub, why: 'you said this about it', n: 2 });
    r.words = r.line; delete r.said;
  }
  return { nodes, links };
}

function parts(m, view) {
  const simple = m.simple || {}, tier = simple.tier || {};
  if (view === 'full') return { nodes: m.nodes, links: m.links, tier, weight: Object.fromEntries(m.nodes.map((n) => [n.id, n.weight || 0])), at: () => m.places.pc, mats: () => null };
  const form = V.phone ? 'phone' : 'pc', no = new Set(m.nodes.filter((n) => n.kind === 'piece').map((n) => n.id));
  const s = split(m.nodes.filter((n) => !no.has(n.id)), m.links.filter((l) => !no.has(l.a) && !no.has(l.b)), simple.heard);
  return { ...s, tier, weight: simple.weight || {}, at: () => simple.places[form].at, mats: () => simple.places[form].mats };
}

const seat = (o, p, view) => { [o.x, o.y, o.w, o.h, o.tilt] = p; if (view === 'full') o.s = p[5] || 1; else [o.f, o.t] = [p[5], p[6]]; o.ink = o.wrap = o.fold = o.still = null; };
const cut = (n) => (n.words.length > 104 ? n.words.slice(0, 101).replace(/\s+\S*$/, '') + '…' : n.words);

/* A task's state as it is shown. Overview says "Gone quiet" from the live status, which the stored map can't know, so
   the dashboard hands the map those tasks (V.quiet: id → minutes without a word; map.js, quiet). */
export const hushed = (id, state) => (V.quiet?.has(id) && (state === 'working' || state === 'review') ? 'quiet' : state);

function dress(o, n, m) { // everything that may change while the thing stands
  if (o.n && (o.n.name !== n.name || o.n.key !== n.key || o.n.words !== n.words)) o.wrap = o.still = null;
  const had = o.n; o.n = n; o.key = n.key || n.name; o.state = n.life || n.state ? hushed(o.id, n.state) : null;
  if (o.main && !n.rows) n.rows = two(n.name);
  o.short = n.kind === 'said' ? cut(n) : n.name;
  o.heard = n.kind === 'rule' && n.said && !!m.simple?.heard?.[n.id];
  o.find = [`${o.key} ${n.name}`, n.words, [n.line, n.plain, ...(n.pieces || [])].join(' '), KIND[n.kind][0]].map(plain);
  if (had) for (const size of ['small', 'large']) if (V.images.get(size + o.id)?.lost && V.images.get(size + o.id).lost !== n[size]) V.images.delete(size + o.id);
}

function tie(P, links) {
  for (const o of P.all) o.near = [];
  P.links = links.filter((l) => P.by[l.a] && P.by[l.b] && l.a !== l.b).map((l) => ({ ...l, a: P.by[l.a], b: P.by[l.b] }));
  for (const l of P.links) { l.a.near.push([l.b, l]); l.b.near.push([l.a, l]); }
  for (const o of P.all) o.near.sort((a, b) => b[1].n - a[1].n || (b[0].n.t || 0) - (a[0].n.t || 0));
}
const Z = { full: { pic: 0, doc: 2, task: 3, idea: 4, rule: 5, said: 6, piece: 7, part: 8 }, simple: { pic: 0, doc: 2, task: 3, idea: 4, rule: 5, said: 6 } };
function layers(P) {
  const z = Z[P.view];
  P.subs = P.all.filter((o) => o.main);
  P.order = P.view === 'full' ? [...P.all].sort((a, b) => z[a.kind] - z[b.kind] || (a.big - b.big) || a.w8 - b.w8 || (a.id < b.id ? -1 : 1)) : P.all.filter((o) => !o.main).sort((a, b) => b.t - a.t || z[a.kind] - z[b.kind]);
  for (const s of P.subs) { s.mine = P.all.filter((o) => o.sub === s.id && !o.main); for (const o of s.mine) o.home = s; }
}

export function build(m, view) {
  const P = { view, by: {}, all: [], cam: null, form: view === 'full' ? 'full' : V.phone ? 'phone' : 'pc' };
  merge(P, m);
  for (const o of P.all) o.g = 1;
  P.fresh = [];
  return P;
}

/* Bring in a later answer. P.fresh is what is new. */
export function merge(P, m) {
  const d = parts(m, P.view), at = d.at(), mats = d.mats(), ids = new Set(); P.fresh = []; P.m = m; P.now = m.now || Date.now();
  for (const n of d.nodes) {
    // Without a place, a subject or a known kind it can't stand anywhere: the list counts what the server left off.
    if (!KIND[n.kind] || !at[n.id] || !at[n.main ? n.id : n.sub]) continue;
    ids.add(n.id); let o = P.by[n.id];
    if (!o) {
      o = P.by[n.id] = { id: n.id, kind: n.kind, main: !!n.main, sub: n.main ? n.id : n.sub, w8: d.weight[n.id] || 0, big: n.big || 0, level: d.tier[n.id] ?? 2, a: 1, l: 0, g: 0, v: 0, f1: 0, on: 0, lit: 0, dx: 0, dy: 0, ax: 0, ay: 0 };
      seat(o, at[n.id], P.view); P.all.push(o); P.fresh.push(o);
    }
    dress(o, n, m);
    if (o.main && mats) { const [x, y, w, h] = mats[o.id]; if (!o.mat || o.mat.w !== w || o.mat.h !== h || o.mat.x !== x || o.mat.y !== y) o.mat = { x, y, w, h }; }
  }
  P.gone = P.all.filter((o) => !ids.has(o.id));
  if (P.gone.length) { P.all = P.all.filter((o) => ids.has(o.id)); for (const o of P.gone) delete P.by[o.id]; }
  tie(P, d.links); layers(P);
  return P;
}

/* Simple has one arrangement for a PC and one for a phone. */
export function reseat(P) {
  const form = V.phone ? 'phone' : 'pc'; if (P.view === 'full' || P.form === form) return false;
  P.form = form; const at = P.m.simple.places[form];
  for (const o of P.all) { seat(o, at.at[o.id], P.view); o.half = o.halfK = null; if (o.main) { const [x, y, w, h] = at.mats[o.id]; o.mat = { x, y, w, h }; } }
  layers(P); return true;
}

// ── What a thing is and says ──
/* Its state now, or at the moment a replay has reached. */
export function stateOf(o) {
  if (!V.time || !o.n.life) return o.state;
  let s = null; for (const [t, k] of o.n.life) if (t <= V.time) s = k; return s;
}
export function isFresh(o) { // finished in the last day
  if (o.state) { if (stateOf(o) !== 'done') return false; let t = o.n.t; if (V.time) for (const [x, k] of o.n.life || []) if (x <= V.time && k === 'done') t = x; return (V.time || V.P.now) - t < DAY; }
  return o.kind === 'idea' && !o.n.open && !['moved', 'dropped', 'withdrawn'].includes(o.n.status) && !!o.n.t && V.P.now - o.n.t < DAY;
}
export const isLive = (o) => LIVE.includes(stateOf(o));

/* When it counts, and what happened then, in plain words. */
export function what(o) {
  const n = o.n, s = stateOf(o), who = role(o);
  switch (o.kind) {
    case 'idea': return n.open ? { t: n.asked || n.t, what: n.status === 'sent-back' ? 'You sent this back' : 'You want this' } : { t: n.t, what: { moved: 'Moved to a later list', dropped: 'You dropped this', withdrawn: 'You set this aside' }[n.status] || 'You said yes to this' };
    case 'rule': return { t: n.t, what: 'Decided', vague: n.dayOnly };
    case 'said': return { t: n.t, what: 'You said', vague: n.dayOnly };
    case 'pic': return { t: n.t, what: 'Picture' };
    case 'doc': return { t: n.t, what: 'Paper written' };
    case 'piece': return { t: 0, what: n.line || 'Part of this' };
    case 'part': return { t: 0, what: n.line || '' };
    default: return LIVE.includes(s) ? { t: n.t || V.P.now, live: 1, hot: s === 'stuck' ? 'stuck' : s === 'quiet' ? 'hush' : 'work', what: `${who}: ${s === 'stuck' ? 'stuck' : s === 'quiet' ? 'gone quiet' : s === 'review' ? 'being checked' : 'working on it'}` }
      : { t: n.t, what: `${who}: ${{ done: 'finished', paused: 'paused', next: 'next in line' }[s] || 'not started'}`, done: s === 'done' };
  }
}
export function about(o) { const s = what(o); return `${s.what}${s.live || !s.t ? '' : `, ${day(s.t, V.P.now)}`}`; }

/* The pictures it has to show, the best first. */
export function look(o) {
  const own = o.near.filter(([b]) => b.kind === 'pic').map(([b]) => b);
  if (o.kind === 'pic') return [o, ...own];
  own.sort((a, b) => b.big - a.big || b.n.t - a.n.t); if (own.length || o.main || o.kind === 'piece') return own;
  return o.near.filter(([b]) => b.kind === 'idea' || b.kind === 'task').flatMap(([b]) => b.near.filter(([c]) => c.kind === 'pic' && c.sub === o.sub).map(([c]) => c)).filter((c, i, l) => l.indexOf(c) === i).sort((a, b) => b.n.t - a.n.t).slice(0, 3);
}

/* A decision that was changed later must not read as if it still holds. Links run from the later one to the earlier. */
export function replaced(o) {
  if (o.kind !== 'rule') return null;
  const l = o.near.find(([b, l]) => l.b === o && b.kind === 'rule' && /(replaces|changes|corrects) this earlier/.test(l.why));
  return l && [l[0], /repl/.test(l[1].why) ? 'replaced' : /corr/.test(l[1].why) ? 'corrected' : 'changed'];
}

/* A reason is written from one side. Read from the other, it has to be turned round. */
const TURN = {
  'led to this decision': ['Decided because of this', 'Led to this decision'], 'made after you said this': ['Made after you said this', 'This was made after you said it'], 'you said this about it': ['You said this about it', 'What you said about this'],
  'made with this in mind': ['Made with this in mind', 'This was made with it in mind'], 'made after this decision': ['Made after this decision', 'This was made after it'], 'replaces this earlier decision': ['This replaces it', 'Replaces this one'],
  'changes this earlier decision': ['This changes it', 'Changes this one'], 'corrects this earlier decision': ['This corrects it', 'Corrects this one'], 'this decision is about it': ['This decision is about it', 'Decided about this'],
  'this work is for this idea': ['The idea this work is for', 'Work for this idea'], 'this work mentions this decision': ['A decision this work goes by', 'Work that goes by this decision'], 'made for this idea': ['The idea it was made for', 'Made for this idea'], 'this work made it': ['The work that made it', 'Made by this work'],
};
export function reason(me, other, l) {
  const w = l.why || '', mine = l.a.id === me.id;
  if (l.unsure) return `Not confirmed: ${l.a.n.name} ${w} (${l.b.n.name})`;
  if (TURN[w]) return TURN[w][mine ? 0 : 1];
  if (me.main && other.main) return mine ? `This ${w}` : `It ${w}`;
  if (/^(grew|came|then|the same|this look|the look|the drawings|the next|shown|made in|led)/.test(w)) {
    if (w.startsWith('grew')) return w.replace('grew into this', mine ? 'Grew out of this' : 'This grew out of it');
    if (w.startsWith('led')) return mine ? 'Came next' : 'Led to this';
    return mine ? upper(w) : `Before this: ${w}`;
  }
  return upper(w);
}

/* Search: the start of words, in names first, then in what was said and written. Every word has to be there. */
export function find(P, text) {
  const words = plain(text).split(/[^\p{L}\p{N}']+/u).filter(Boolean).map((w) => (w.length > 4 ? w.replace(/(?:es|s)$/, '') : w)); if (!words.length) return [];
  const tests = words.map((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u')), out = [];
  for (const o of P.all) {
    let s = 0; for (const t of tests) { const i = o.find.findIndex((f) => t.test(f)); if (i < 0) { s = 0; break; } s += [6, 3, 2, 0.6][i]; }
    if (s && !(P.view === 'full' && s < tests.length - 0.01)) out.push([o, s + o.w8 / 50]); // in Full a kind alone ("picture") would light half the map
  }
  return out.sort((a, b) => b[1] - a[1]).map(([o]) => o);
}
