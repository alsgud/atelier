// The project map (C-58; atelier/briefs/r8-map-build.md, piece 2): what its files share. V is everything about the map
// that is open now; there is one map at a time, and mount() in map.js fills V afresh.
//
// Why V is one plain object: the design ran as one page of shared names (atelier/design/free-map, atelier/design/montage).
// Its parts still ask each other for the camera, the hover and the story in the middle of a frame, and one object they
// all read is easier to follow than passing twenty things around.
//
// Project and owner text is untrusted: it goes in through el() as text, never as HTML. svg() takes only the drawings below.
export const V = {};

export const HOUR = 36e5, DAY = 24 * HOUR;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const $ = (s, e = V.root) => e.querySelector(s), $$ = (s, e = V.root) => [...e.querySelectorAll(s)];
// Every class of the map starts with pm-, so the dashboard's own .btn, .bar and .sheet can't reach in, nor the map out.
const named = (cls) => cls.split(' ').filter(Boolean).map((c) => 'pm-' + c).join(' ');
export const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = named(cls);
  for (const k of kids) if (k != null && k !== '') e.append(k);
  return e;
};
export const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
// Always the same row of chances for the same words: a thing is drawn by the same hand every time.
export const rnd = (s) => { let h = hash(s); return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'");
export const clip = (s, n) => (s.length > n ? s.slice(0, n - 3).replace(/[\s.,…]+\S*$/, '') + '…' : s);
export const upper = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
// Less motion: the device's setting, or the dashboard's own.
export const calm = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
export const need = () => { if (!V.asked && V.root) { V.asked = true; V.raf = requestAnimationFrame(V.frame); } };
export const say = (t) => { if (V.ui) V.ui.say.textContent = t; };

export const svg = (d, box = '0 0 24 24', cls = '') => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="${box}"${cls ? ` class="pm-${cls}"` : ''} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  return t.content.firstChild;
};
// The same shapes as on the map, small, and the controls' own signs.
export const ICON = {
  x: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="m14 6-6 6 6 6"/>', next: '<path d="m10 6 6 6-6 6"/>', up: '<path d="m6 15 6-6 6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  whole: '<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>', find: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  told: '<path d="M6 4v16M6 6h.01M6 12h.01M6 18h.01M11 6h8M11 12h8M11 18h5"/>', play: '<path d="M8 5.5v13l10-6.5z"/>', pause: '<path d="M8.5 6v12M15.5 6v12"/>', tick: '<path d="m5 13 4 4L19 7"/>', off: '<path d="M12 8v5M12 16.5h.01"/><circle cx="12" cy="12" r="8.5"/>',
  part: '<path d="M5 7c4-3 11-3 14 1s1 9-4 10-11 0-12-5 1-5 2-6z"/>', idea: '<path d="M4 4h16v11l-5 5H4z" fill="currentColor" fill-opacity=".22"/><path d="M20 15h-5v5"/>', rule: '<path d="M2 12 6.5 6h11L22 12l-4.500 6h-11z" fill="currentColor" fill-opacity=".22"/>',
  said: '<path d="M7 4h10a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4h-6l-5 4 .5-4.2A4 4 0 0 1 3 13V8a4 4 0 0 1 4-4z" fill="currentColor" fill-opacity=".22"/>', doc: '<path d="M6 3h8l5 5v13H6z" fill="currentColor" fill-opacity=".22"/><path d="M14 3v5h5"/>',
  pic: '<rect x="3" y="4" width="18" height="16" fill="currentColor" fill-opacity=".22"/><path d="m5 17 5-6 4 4 2-2 3 4"/>', task: '<path d="M7 6h14v12H7l-4-4v-4z" fill="currentColor" fill-opacity=".22"/><circle cx="8" cy="12" r="1.2"/>', piece: '<circle cx="12" cy="12" r="3"/>',
};
// An agent at work is a small lit window, as everywhere in the dashboard.
export const windowMark = () => svg('<path class="pm-glass" d="M1.5 17.5V8a6.5 6.5 0 0 1 13 0v9.500z" fill="currentColor" fill-opacity=".55" stroke="none"/><path d="M1.5 17.5V8a6.5 6.5 0 0 1 13 0v9.500zM8 1.500v16M1.5 10h13" stroke-width="1.5"/>', '0 0 16 19', 'win');

export const KIND = { part: ['Subject', 'Subjects'], idea: ['Idea', 'Ideas'], rule: ['Decision', 'Decisions'], said: ['Your words', 'Your words'], pic: ['Picture', 'Pictures'], task: ['Work', 'Work'], doc: ['Paper', 'Papers'], piece: ['Piece', 'Pieces'] };
export const count = (k, n) => `${n} ${k === 'task' ? (n > 1 ? 'tasks' : 'task') : k === 'said' ? 'of your words' : KIND[k][n > 1 ? 1 : 0].toLowerCase()}`;
export const role = (o) => ({ ml: 'ML' }[o.n.role] || upper(o.n.role) || 'Agent');
// The states of work that somebody holds right now. 'quiet' is one the stored map never says (things.js, hushed): its
// agent has said nothing for a while, so it is neither lit (nobody is known to be there) nor red.
export const LIVE = ['working', 'review', 'stuck', 'quiet'];
export const day = (t, now) => {
  const gone = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY);
  return gone <= 0 ? 'today' : gone === 1 ? 'yesterday' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// ── Where things are on the screen ──
export const toScreen = (x, y) => [(x - V.cam.x) * V.cam.k + V.w / 2, (y - V.cam.y) * V.cam.k + V.h / 2];
export const toMap = (x, y) => [(x - V.w / 2) / V.cam.k + V.cam.x, (y - V.h / 2) / V.cam.k + V.cam.y];
export const sees = (x, y, r) => { const [a, b] = toScreen(x, y), q = r * V.cam.k; return a > -q && b > -q && a < V.w + q && b < V.h + q; };
// How much of the way to go in this frame, for something that takes about this long.
export const step = (ms) => (calm() ? 1 : 1 - Math.exp(-V.dt / ms));
export const target = () => (V.tween ? V.tween.to : V.cam);

// ── Pictures: the small one first; the large one only when it is really shown large ──
function image(o, size) {
  const key = size + o.id, had = V.images.get(key);
  if (had) return had;
  const url = o.n[size]; if (!url) return null;
  const i = new Image(); V.images.set(key, i);
  i.onload = () => { i.ok = 1; need(); };
  // A signed address runs out. The next answer brings a new one, and then the picture is asked for again.
  i.onerror = () => { i.lost = url; };
  i.src = url;
  return i;
}
export function picture(o, wide) {
  const small = image(o, 'small');
  if (wide * V.dpr > 420) { const large = image(o, 'large'); if (large?.ok) return large; }
  return small?.ok ? small : null;
}
export function photo(o, large, alt = '') { // the same, for the page around the map
  const i = new Image(); i.alt = alt; i.draggable = false; i.src = o.n.small || o.n.large || '';
  if (large && o.n.large && o.n.large !== i.src) { const l = new Image(); l.onload = () => { i.src = l.src; }; l.src = o.n.large; }
  return i;
}
