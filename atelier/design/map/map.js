/* The project map: a big project's parts as rooms in one plan, told in words, with a lit window where an agent works.
   It is the broad view of the project board the owner chose (version A, Rooms, with words instead of pictures), so
   walking in, pinching and swiping behave exactly as in ../board/a.js.
   Everything is a function of one time, S.t: now, or a moment of the replayed day. No room ever moves. */
const HOUR = 36e5, MIN = 6e4;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => innerWidth < 768;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const and = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1');
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const ROLE = { builder: 'Builder', backend: 'Server builder', frontend: 'Screen builder', designer: 'Designer', researcher: 'Researcher', voice: 'Voice specialist', cognition: 'Mind specialist', persona: 'Character writer', ml: 'Model specialist', reviewer: 'Reviewer' };
const tasks = (n, more = '') => `${n} ${more}task${n > 1 ? 's' : ''} waiting`;
const WAIT = { queued: 'Waiting its turn', another: 'Waiting for another task', limit: 'Reached its limit. The lead decides', lead: 'Paused by the lead', check: 'Its checks fail. The lead is on it' };

const icon = {
  back: '<path d="M12.5 4l-6 6 6 6"/>', next: '<path d="M7.5 4l6 6-6 6"/>', close: '<path d="M5 5l10 10M15 5L5 15"/>', play: '<path d="M7 4.5v11l9-5.5z" class="fill"/>', pause: '<path d="M7 5v10M13 5v10"/>',
  past: '<path d="M4 10a6 6 0 1 0 2-4.5M4 3.5V7h3.5M10 7v3.5l2.2 1.4"/>', down: '<path d="M5 8l5 5 5-5"/>', tick: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>', talk: '<path d="M4 5.5h12v8H9l-3.5 3v-3H4z"/>',
  day: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7L6 6M14 14l1.3 1.3M4.7 15.3L6 14M14 6l1.3-1.3"/>', paper: '<path d="M6 3h6l3 3v11H6zM8.5 9h4M8.5 12h4"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true">${icon[n]}</svg>`;
/* The N1 window: lit while somebody works, dim where the same agent may also work, dark while work waits. */
const win = (s = '') => `<svg class="win ${s}" viewBox="0 0 32 32" aria-hidden="true"><path class="spill" d="M8.5 24.5h15l5 6h-15z"/><path class="pane" d="M8.5 22V11.5a7.5 7.5 0 0 1 15 0V22z"/><path class="bar" d="M16 4v18M8.5 13.5h15"/></svg>`;

/* ── The project shown, and what is true at S.t ──────────────────── */
let D, P, story;
const S = { t: 0, playing: false, replay: false, step: -1 };
const stateAt = (w, t = S.t) => w.states.findLast((s) => s[0] <= t) || null;
const is = (w, k) => { const s = stateAt(w); return !!s && s[1] === k; };
const busy = (w) => is(w, 'working') || is(w, 'review');
/* Where a task is: the files it has really saved say so. Until it saves any, its card only says where it may work. */
const whereAt = (w, t = S.t) => {
  const began = w.states.findLast((s) => s[0] <= t && s[1] === 'working')?.[0] ?? 0, a = w.at.findLast((x) => x[0] <= t), on = a ? a[1] : w.may;
  const seen = a ? w.at.filter((x) => x[0] <= t && x[0] >= began - HOUR).flatMap((x) => x[1]) : [];
  const pieces = {}; for (const [p, q] of [...on, ...seen]) (pieces[p] ??= new Set()), q.forEach((x) => pieces[p].add(x));
  return { sure: !!a, main: on[0][0], also: Object.keys(pieces).filter((p) => p !== on[0][0]), pieces: Object.fromEntries(Object.entries(pieces).map(([k, v]) => [k, [...v]])) };
};
const newest = (l) => l.sort((a, b) => stateAt(b)[0] - stateAt(a)[0]);
const recentFrom = () => (S.replay ? S.t - 1.5 * HOUR : D.looked);
const inPart = (p) => {
  const here = D.works.filter((w) => stateAt(w)).map((w) => ({ w, at: whereAt(w) })).filter((x) => x.at.main === p || x.at.also.includes(p));
  const of = (k, main) => newest(here.filter((x) => is(x.w, k) && (!main || x.at.main === p)).map((x) => x.w));
  const on = newest(here.filter((x) => busy(x.w)).map((x) => x.w));
  return { on: on.filter((w) => whereAt(w).main === p), also: on.filter((w) => whereAt(w).main !== p), stuck: of('stuck', 1), waiting: of('waiting', 1), done: of('done') };
};
const name = (w) => w.short || up(w.title.replace(/^(C-\d+|Docs|Finish): /, '')); // a plan number in front of a title means nothing to the owner
const role = (w) => ROLE[w.role] || up(w.role);

const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const dayOf = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const ago = (t) => {
  const m = (S.t - t) / MIN, d = Math.round((new Date(S.t).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  if (m < 2) return 'just now'; if (m < 60) return `${Math.round(m)} min ago`; if (m < 12 * 60) return `${Math.round(m / 60)} h ago`;
  return d === 0 ? 'today' : d === 1 ? 'yesterday' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const since = (t) => { const a = ago(t); return a === 'today' ? `since ${clock(t)}` : / ago|now/.test(a) ? (S.t - t < 90 * MIN ? 'just now' : `for ${a.replace(' ago', '').replace(/ h$/, ' hours')}`) : `since ${a}`; };

/* ── The frame of the page ───────────────────────────────────────── */
document.body.insertAdjacentHTML('beforeend', `
<header class="top"><button class="btn icon back" hidden aria-label="Back to the map">${ic('back')}</button>
  <div class="who"><h1><button class="crumb" aria-haspopup="menu" aria-expanded="false"></button></h1><p class="glance" aria-live="polite"></p></div>
  <button class="btn quiet day" aria-label="Switch between night and day">${ic('day')}</button>
  <button class="btn replay-open" aria-label="Replay the last day">${ic('past')}<span>Replay</span></button></header>
<div class="menu" role="menu" hidden></div>
<main class="view"><div class="notice" role="status" hidden></div><div class="plan"></div></main>
<div class="replay" role="group" aria-label="Replay" hidden><button class="btn icon play" aria-label="Play">${ic('play')}</button>
  <div class="tl"><p class="happened" aria-live="polite"></p><p class="when"></p><input class="scrub" type="range" min="0" max="1000" step="1" aria-label="Time"></div>
  <button class="btn live">Back to now</button></div>
<aside class="talk" role="dialog" aria-label="Talk with the lead" inert></aside>
<div class="toast" role="status"></div>`);
const view = $('.view'), plan = $('.plan');
let rooms = {}, room = null;

/* ── Laying out the plan: a fixed place for every part, decided once when the parts are named ── */
function open(i) {
  D = MAPS[i]; P = Object.fromEntries(D.parts.map((p) => [p.id, p])); S.t = D.now; S.replay = false; story = tell(); room = null;
  $$('.inside').forEach((e) => e.remove()); view.classList.remove('in'); plan.classList.remove('away'); plan.inert = false; crumb(null);
  // On the phone the four columns fold into two pairs, one above the other, so neighbours stay neighbours.
  const cols = [1, 2, 3, 4].map((c) => D.parts.filter((p) => p.at[0] === c && p.at[1] < 7)), low = D.parts.filter((p) => p.at[1] >= 7).sort((a, b) => a.at[0] - b.at[0]), ph = {}, label = {};
  let r = 1;
  for (const k of [0, 2]) { label[k] = label[k + 1] = r++; const n = Math.max(cols[k].length, cols[k + 1].length); for (const c of [k, k + 1]) cols[c].forEach((p, j) => { ph[p.id] = [r + j, (c % 2) + 1, cols[c].length < n && j === cols[c].length - 1 ? n - j : 1]; }); r += n; }
  label.low = r++; low.forEach((p, j) => { ph[p.id] = [r + (j >> 1), (j % 2) + 1, 1]; });
  const total = r - 1 + Math.ceil(low.length / 2), heads = [label[0], label[2], label.low];
  plan.style.setProperty('--ph-rows', Array.from({ length: total }, (_, j) => (heads.includes(j + 1) ? 'var(--head)' : 'minmax(var(--least), 1fr)')).join(' '));
  const areas = D.areas.map(([id, text]) => { const c = D.parts.filter((p) => p.area === id), a = Math.min(...c.map((p) => p.at[0])), z = Math.max(...c.map((p) => p.at[0])), back = c[0].at[1] >= 7;
    return `<h2 class="area" style="--pc:${back ? 8 : 1}/${back ? 1 : a}/auto/${back ? 5 : z + 1};--ph:${back ? label.low : label[a - 1]}/${back || a % 2 ? 1 : 2}/auto/${back || z > a ? 3 : (a % 2) + 2 - (a % 2 ? 1 : 0)}">${esc(text)}</h2>`; }).join('');
  plan.innerHTML = D.parts.length ? `<svg class="lines" aria-hidden="true"><g class="rest"></g><g class="tied"></g></svg>${areas}${D.parts.map((p) => { const [c, y, n] = p.at, q = ph[p.id];
    return `<button class="room" data-p="${p.id}" style="--pc:${y < 7 ? y + 1 : 9}/${c}/span ${n}/auto;--ph:${q[0]}/${q[1]}/span ${q[2]}/auto"><span class="name">${esc(p.name)}</span><span class="is">${esc(p.is)}</span><span class="line"></span><span class="more"></span><span class="tie"></span></button>`; }).join('')}${D.unplaced.length ? `<button class="unplaced">${D.unplaced.length} not placed yet</button>` : ''}`
    : `<div class="none">${win()}<h2>This project isn’t mapped yet</h2><p>Its lead names the parts once, from its code. That takes a few minutes, and you can correct any name.</p><button class="btn ink ask">Ask the lead to map it</button></div>`;
  const u = $('.unplaced', plan); if (u) u.onclick = () => toast(`New and not placed yet: ${and(D.unplaced.map(([f, n]) => `${f} (${n} file${n > 1 ? 's' : ''})`))}. Nothing else moves when it gets its place.`);
  const a = $('.ask', plan); if (a) a.onclick = () => talk(null, 'Please map this project.');
  rooms = {}; for (const p of D.parts) { const el = document.createElement('article'); el.className = 'inside'; el.hidden = true; el.dataset.p = p.id; el.setAttribute('aria-label', p.name); view.append(el); rooms[p.id] = el; }
  $$('.room').forEach((b) => { b.onclick = () => enter(b.dataset.p); b.onfocus = () => { if (b.matches(':focus-visible')) choose(b.dataset.p); }; b.onblur = () => choose(null); b.onpointerenter = (e) => { if (e.pointerType === 'mouse') { clearTimeout(choose.t); choose.t = setTimeout(choose, 180, b.dataset.p); } }; b.onpointerleave = () => { clearTimeout(choose.t); choose.t = setTimeout(choose, 90, null); }; });
  $('.notice').hidden = !D.stale; if (D.stale) $('.notice').textContent = `Can’t reach your PC. This is how it stood at ${clock(D.now)}.`;
  document.body.classList.toggle('stale', !!D.stale); $('.replay-open').hidden = !story.length; $('.replay').hidden = true; document.body.classList.remove('replaying'); prev = null; paint(true); draw();
}

/* ── Painting: one short line per room ───────────────────────────── */
const lineOf = (p) => {
  const x = inPart(p.id), recent = x.done.filter((w) => stateAt(w)[0] > recentFrom());
  const n = [x.waiting.length && tasks(x.waiting.length), x.stuck.length && x.on.length && `<em>${x.stuck.length} stuck</em>`, recent.length && (x.on.length || x.stuck.length || x.waiting.length) && `${recent.length} finished`].filter(Boolean);
  /* nothing saved yet: its card says where it may work, not where it is, so its place is drawn dotted like an unconfirmed line */
  const loose = (w) => !whereAt(w).sure, NOT = 'Place not confirmed', more = (w, l = n) => (w && loose(w) ? NOT + (l.length ? `<span> · ${l.join(' · ')}</span>` : '') : l.join(' · '));
  const unsaved = x.on.filter(loose).length, guess = unsaved === x.on.length;
  if (x.on.length) { const w = x.on[0], r = is(w, 'review'); return { k: 'lit', guess, html: `${x.on.map((v) => win(is(v, 'review') ? 'lit still' : 'lit')).slice(0, 3).join('')}<b>${x.on.length > 1 ? `${x.on.length} agents` : r ? 'Being checked' : role(w)}</b> ${esc(name(w))}${x.on.length > 1 ? `${/[?!.]$/.test(name(w)) ? ' And' : ', and'} ${x.on.length === 2 ? 'one more thing' : `${x.on.length - 1} more things`}` : ''}`, more: unsaved && !guess ? [`${unsaved} of ${x.on.length} not confirmed here`, ...n].join(' · ') : more(w) }; }
  if (x.stuck.length) return { k: 'stuck', guess: loose(x.stuck[0]), html: `<b>Stuck</b> ${esc(name(x.stuck[0]))}`, more: more(x.stuck[0]) };
  if (x.also.length) { const w = x.also[0], a = whereAt(w); return { k: 'also', guess: !a.sure, more: more(), html: `${win('dim')}<b>${role(w)}</b> ${a.sure ? 'Also here' : 'May work here too'}, from ${esc(P[a.main].name)}` }; }
  if (recent.length) return { k: 'done', html: `${ic('tick')}<b>Finished</b> ${esc(name(recent[0]))}`, more: x.waiting.length ? tasks(x.waiting.length) : '' };
  if (x.waiting.length) return { k: 'wait', guess: loose(x.waiting[0]), html: `${win()}<b>${['queued', 'another'].includes(stateAt(x.waiting[0])[2]) ? 'Next' : 'Paused'}</b> ${esc(name(x.waiting[0]))}`, more: more(x.waiting[0], x.waiting.length > 1 ? [tasks(x.waiting.length - 1, 'more ')] : []) };
  const last = Math.max(p.changed <= S.t ? p.changed : 0, ...x.done.map((w) => stateAt(w)[0])); return { k: 'quiet', html: last ? `Quiet ${since(last)}` : 'Quiet', more: '' };
};
let prev = null; // which room each working agent stood in at the last painting, so it can be seen walking over
function paint(first) {
  if (!D.parts.length) return glance();
  const from = {}; if (prev && !first && !calm()) for (const [id, p] of Object.entries(prev)) { const g = $(`.room[data-p="${p}"] .win`); if (g) from[id] = g.getBoundingClientRect(); }
  for (const p of D.parts) {
    const el = $(`.room[data-p="${p.id}"]`), l = lineOf(p), line = $('.line', el), more = $('.more', el);
    if (el.dataset.k !== l.k) el.dataset.k = l.k; el.toggleAttribute('data-guess', !!l.guess);
    if (line.dataset.h !== l.html) { line.dataset.h = l.html; line.innerHTML = l.html; if (!first && !calm()) line.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.16,1,.3,1)' }); }
    if (more.innerHTML !== l.more) more.innerHTML = l.more;
  }
  const now = Object.fromEntries(D.works.filter(busy).map((w) => [w.id, whereAt(w).main]));
  for (const id in now) if (from[id] && prev[id] !== now[id] && !room) walkOver(from[id], $(`.room[data-p="${now[id]}"] .win`));
  prev = now; if (room) fill(room); glance();
}
function walkOver(r, to) { // the agent's window glides from its old room to the new one
  if (!to) return; const z = to.getBoundingClientRect(), g = to.cloneNode(true); g.classList.add('gliding'); g.style.cssText = `left:${z.left}px;top:${z.top}px`; document.body.append(g); to.style.opacity = 0;
  g.animate([{ transform: `translate(${r.left - z.left}px,${r.top - z.top}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3,.9,.3,1)' }).onfinish = () => { g.remove(); to.style.opacity = ''; };
}
function glance() {
  const on = D.works.filter(busy), stuck = D.works.filter((w) => is(w, 'stuck')), done = D.works.filter((w) => is(w, 'done') && stateAt(w)[0] > D.looked), g = $('.glance');
  const spot = (sure) => on.filter((w) => whereAt(w).sure === sure).map((w) => P[whereAt(w).main]?.name), known = spot(true), where = [...new Set([...known, ...spot(false).filter((x) => !known.includes(x)).map((x) => `maybe ${x}`)])];
  g.innerHTML = `<span class="g-work">${win(on.length ? 'lit' : '')}<span>${on.length ? `${on.length} working<span class="where">: ${esc(and(where))}</span>` : 'Nobody is working'}</span></span>${stuck.length && D.parts.length ? `<button class="g-look"><i></i>${stuck.length} stuck</button>` : ''}${done.length && !S.replay ? `<span class="g-new" title="Since you last answered something, at ${clock(D.looked)}">${done.length} finished since ${clock(D.looked)}</span>` : ''}`;
  const b = $('.g-look', g); if (b) b.onclick = () => { const p = whereAt(stuck[0]).main; if (room && room !== p) walkTo(p); else if (!room) enter(p); };
}
function crumb(p) { const c = $('.crumb'); c.innerHTML = p ? `<i>${esc(D.name)} / </i>${esc(P[p].name)}` : `${esc(D.name)}${MAPS.length > 1 ? ic('down') : ''}`; c.disabled = !!p || MAPS.length < 2; $('.back').hidden = !p; $('.back').onclick = leave; }
function toast(text) { const t = $('.toast'); t.innerHTML = `<span>${esc(text)}</span>`; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 4200); }

/* ── Lines: they run only in the gaps between rooms, so they never cross a word ─────────────
   At rest: the strongest links between neighbours. When a room is chosen: all of its links, with what passes. They all
   belong to that room, so they share one trunk that branches, like a transit line, instead of running side by side. */
const pairs = () => {
  const m = {}; for (const l of D.links) { const k = [l.a, l.b].sort().join('|'); (m[k] ??= { a: l.a, b: l.b, n: 0, l: [] }).l.push(l); m[k].n += l.n; }
  /* two parts can be linked in several ways, but the map says one thing about them. That one thing decides: an unrelated import never confirms a guess. */
  for (const l of Object.values(m)) { l.told = l.l.filter((x) => x.say).sort((x, y) => y.n - x.n)[0]; l.unsure = l.told ? !!l.told.unsure : l.l.every((x) => x.unsure); }
  return Object.values(m).sort((x, y) => y.n - x.n);
};
/* Nearly everything uses the parts behind the scenes, so those links get no line. They are told in words instead, never kept silent. */
const lineless = (l) => !l.unsure && (D.tooling.includes(l.a) || D.tooling.includes(l.b));
const REST = 12;
function atRest() { // both ends side by side or one above the other; anything longer waits until you choose a room
  const near = ({ a, b }) => { const [c, y, n] = P[a].at, [d, z, m] = P[b].at; return c === d ? y + n === z || z + m === y : Math.abs(c - d) === 1 && (y < 7) === (z < 7); };
  const all = pairs().filter((l) => near(l) && !lineless(l)), keep = [], y = (p) => P[p].at[1] + P[p].at[2] / 2, ends = (l) => (P[l.a].at[0] < P[l.b].at[0] ? [l.a, l.b] : [l.b, l.a]);
  const cross = (l, m) => { const [a, b] = ends(l), [c, d] = ends(m); return P[a].at[0] === P[c].at[0] && P[b].at[0] === P[d].at[0] && P[a].at[0] !== P[b].at[0] && (y(a) - y(c)) * (y(b) - y(d)) < 0; };
  for (const l of all) if (!l.unsure && keep.length < REST && !keep.some((m) => cross(l, m))) keep.push(l); // the strongest come first; one that would cross them waits until you choose its room
  return [...keep, ...all.filter((l) => l.unsure)];
}
/* Lines side by side in one gap, in the order that crosses least: a line's left end cuts every run standing left of it. */
function lanes(runs, gap) {
  const cuts = (i, j) => (j.yl > i.lo && j.yl < i.hi) + (i.yr > j.lo && i.yr < j.hi), order = []; // i stands left of j
  for (const r of runs) { const cost = (k) => order.reduce((n, q, i) => n + (i < k ? cuts(q, r) : cuts(r, q)), 0); let best = 0; for (let k = 1; k <= order.length; k++) if (cost(k) < cost(best)) best = k; order.splice(best, 0, r); }
  order.forEach((r, i) => { r.n = Math.max(0, ...order.slice(0, i).filter((q) => q.lo < r.hi + 10 && q.hi > r.lo - 10).map((q) => q.n + 1)); });
  const most = Math.max(0, ...order.map((r) => r.n)); for (const r of order) r.l.lane = (r.n - most / 2) * Math.min(10, (gap - 20) / (most || 1));
}
function route(list, trunk) {
  const o = plan.getBoundingClientRect(), z = o.width / plan.offsetWidth || 1; // the plan may still be zooming back when you come out of a part: measure it at its own size
  const box = Object.fromEntries($$('.room').map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.p, { l: (r.left - o.left) / z, r: (r.right - o.left) / z, t: (r.top - o.top) / z + plan.scrollTop, b: (r.bottom - o.top) / z + plan.scrollTop, c: P[e.dataset.p].at[0], low: P[e.dataset.p].at[1] >= 7 }]; }));
  const top = Object.values(box).filter((b) => !b.low), col = (c) => top.filter((b) => b.c === c), left = (c) => Math.min(...Object.values(box).filter((b) => b.c === c).map((b) => b.l)), right = (c) => Math.max(...Object.values(box).filter((b) => b.c === c).map((b) => b.r));
  const gut = (c) => (c < 1 ? left(1) - 12 : c > 3 ? right(4) + 12 : (right(c) + left(c + 1)) / 2), floor = Math.max(...top.map((b) => b.b)) + 10;
  const mid = (b) => (b.t + b.b) / 2, port = {}, at = (id, side, key, l) => { (port[id + side] ??= []).push({ key, l }); };
  for (const l of list) { // which sides each line leaves and enters
    const A = box[l.a], B = box[l.b], [u, d] = A.t < B.t ? [l.a, l.b] : [l.b, l.a];
    const between = A.c === B.c && Object.values(box).some((x) => x.c === A.c && x.t > box[u].t && x.t < box[d].t);
    if (A.c === B.c && !between) { l.kind = 'down'; l.u = u; l.d = d; continue; }
    l.kind = A.c === B.c ? 'round' : Math.abs(A.c - B.c) === 1 && A.low === B.low ? 'side' : 'far';
    if (l.kind === 'round') { const s = A.c < 4 ? 'r' : 'l'; l.sa = l.sb = s; } else { l.sa = A.c < B.c ? 'r' : A.c > B.c ? 'l' : 'r'; l.sb = A.c < B.c ? 'l' : 'r'; }
    if (A.low && l.kind === 'far') l.sa = 't'; if (B.low && l.kind === 'far') l.sb = 't';
    at(l.a, l.sa, l.sa === 't' ? B.l : mid(B), l); at(l.b, l.sb, l.sb === 't' ? A.l : mid(A), l);
  }
  for (const k in port) { const id = k.slice(0, -1), s = k.slice(-1), b = box[id], q = port[k].sort((x, y) => x.key - y.key); q.forEach((e, i) => { e.l[e.l.a === id ? 'pa' : 'pb'] = s === 't' ? b.l + (b.r - b.l) * 0.7 : trunk ? mid(b) : b.t + ((b.b - b.t) * (i + 1)) / (q.length + 1); }); } // 0.7: clear of the area's name
  if (!trunk) for (const g of [1, 2, 3]) lanes(list.filter((l) => l.kind === 'side' && Math.min(box[l.a].c, box[l.b].c) === g).map((l) => { const [yl, yr] = l.sa === 'r' ? [l.pa, l.pb] : [l.pb, l.pa]; return { l, yl, yr, lo: Math.min(yl, yr), hi: Math.max(yl, yr) }; }), left(g + 1) - right(g));
  for (const l of list) {
    const A = box[l.a], B = box[l.b];
    if (l.kind === 'down') { const u = box[l.u], x = (u.l + u.r) / 2; l.pts = [[x, u.b], [x, box[l.d].t]]; continue; }
    const xa = l.sa === 'r' ? A.r : A.l, xb = l.sb === 'r' ? B.r : B.l;
    if (l.kind === 'side' || l.kind === 'round') {
      const g = l.kind === 'round' ? (l.sa === 'r' ? A.c : A.c - 1) : Math.min(A.c, B.c);
      if (l.kind === 'side') { const lo = Math.max(A.t, B.t) + 14, hi = Math.min(A.b, B.b) - 14; if (hi > lo && Math.abs(l.pa - l.pb) < 26) { const y = clamp((l.pa + l.pb) / 2, lo, hi); l.pts = [[xa, y], [xb, y]]; continue; } }
      const x = gut(g) + (l.lane || 0); l.pts = [[xa, l.pa], [x, l.pa], [x, l.pb], [xb, l.pb]]; continue;
    }
    // Far apart: along the gap beside it, through a gap between the rooms in the way, and up beside the other.
    const c0 = Math.min(A.c, B.c), c1 = Math.max(A.c, B.c), gaps = (c) => { const q = col(c).sort((x, y) => x.t - y.t); return q.slice(1).map((b, i) => (q[i].b + b.t) / 2); };
    const ga = l.sa === 't' ? null : l.sa === 'r' ? A.c : A.c - 1, gb = l.sb === 't' ? null : l.sb === 'r' ? B.c : B.c - 1, ya = l.sa === 't' ? A.t : l.pa, yb = l.sb === 't' ? B.t : l.pb;
    const opts = [floor, ...(c1 - c0 === 2 && !A.low && !B.low ? gaps(c0 + 1) : [])], y0 = A.low || B.low ? floor : opts.sort((p, q) => Math.abs(p - ya) + Math.abs(p - yb) - Math.abs(q - ya) - Math.abs(q - yb))[0];
    const xa2 = ga === null ? l.pa : gut(ga), xb2 = gb === null ? l.pb : gut(gb), y = y0;
    l.pts = [...(ga === null ? [[l.pa, A.t]] : [[xa, l.pa], [xa2, l.pa]]), [xa2, y], [xb2, y], ...(gb === null ? [[l.pb, B.t]] : [[xb2, l.pb], [xb, l.pb]])];
  }
  return list;
}
const path = (pts) => { // straight runs with soft corners
  const p = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5); let d = `M${p[0].map((v) => v.toFixed(1))}`;
  for (let i = 1; i < p.length - 1; i++) { const [a, b, c] = [p[i - 1], p[i], p[i + 1]], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), r = Math.min(10, la / 2, lc / 2), q = (z, len) => [b[0] + ((z[0] - b[0]) / len) * r, b[1] + ((z[1] - b[1]) / len) * r].map((v) => v.toFixed(1)); d += `L${q(a, la)}Q${b.map((v) => v.toFixed(1))} ${q(c, lc)}`; }
  return d + `L${p.at(-1).map((v) => v.toFixed(1))}`;
};
const strokes = (l) => l.map((x) => `<path d="${path(x.pts)}"${x.unsure ? ' class="unsure"' : ''} data-l="${x.a}|${x.b}"/>`).join('');
function draw() { if (!D.parts.length) return; const s = $('.lines'); if (phone()) { s.style.display = 'none'; if (choose.on) choose(choose.on, true); return; } s.style.display = 'none'; $('.tied', s).innerHTML = ''; /* old lines reach outside a plan that shrank, and would keep it scrollable */ const h = plan.scrollHeight, rest = strokes(route(atRest())); s.setAttribute('width', plan.clientWidth); s.setAttribute('height', h); $('.rest', s).innerHTML = rest; s.style.display = ''; if (choose.on) choose(choose.on, true); }
const both = (p) => pairs().filter((l) => l.a === p || l.b === p);
const places = (n) => `${n} place${n > 1 ? 's' : ''}`;
/* What passes, as a sentence that makes sense in the other room: "Takes from the store first" or "Orders asks it to…". */
const tieWords = (l, p) => (!l.told ? `Linked in the code, in ${places(l.n)}` : l.told.a === p ? `${P[p].name} ${l.told.say}` : up(l.told.say));
const doubt = (l) => (!l.unsure ? '' : l.n ? `. Not confirmed: the code links them in ${places(l.n)}, but doesn’t show this` : '. Not confirmed: the code doesn’t show it');
function choose(p, again) {
  if (choose.on === p && !again) return; choose.on = p; if (phone()) p = null; plan.classList.toggle('chosen', !!p); // the phone has no lines, so nothing may stay dimmed when a window is made narrow
  const tied = p ? both(p) : [], drawn = tied.filter((l) => !lineless(l));
  $$('.room').forEach((e) => { const id = e.dataset.p, l = tied.find((x) => (x.a === p ? x.b : x.a) === id); e.classList.toggle('me', id === p); e.classList.toggle('near', !!l); $('.tie', e).innerHTML = l ? `${esc(tieWords(l, p))}${l.unsure ? ' <i>Not confirmed</i>' : lineless(l) ? ' <i>No line drawn</i>' : ''}` : ''; });
  $('.tied').innerHTML = drawn.length ? strokes(route(drawn, true)) : '';
}

/* ── Inside a part ───────────────────────────────────────────────── */
const plain = (s) => { const t = s.replace(/\([^)]*\)/g, '').replace(/\b[A-Z]{1,2}-\d+\b/g, '').replace(/\s+/g, ' ').replace(/ ([.,:;])/g, '$1').trim(), f = /^(.{24,150}?[.;])(\s|$)/.exec(t); return f ? f[1].replace(/;$/, '.') : t.length > 150 ? t.slice(0, 146).replace(/\s\S*$/, '') + '…' : t; };
function fill(id) {
  const p = P[id], el = rooms[id], x = inPart(id), mine = [...x.on, ...x.also], i = D.parts.findIndex((q) => q.id === id), b = D.parts[i - 1], n = D.parts[i + 1];
  const lit = new Set(mine.flatMap((w) => whereAt(w).pieces[id] || [])), wait = x.waiting, links = both(id), tool = D.tooling.includes(id), told = links.filter((l) => tool || !lineless(l)), aside = links.filter((l) => !told.includes(l)), maybe = told.filter((l) => l.unsure), firm = told.filter((l) => !l.unsure), room6 = 6 - maybe.length, /* a guess is always shown as one, never folded into the last line */ other = (l) => P[l.a === id ? l.b : l.a].name, want = (w) => (w.why.split(/[ ,]+/).map((k) => D.wants[k]).find(Boolean));
  const sure = (w) => whereAt(w).sure, last = x.done[0], pics = D.pictures[id] || [];
  const row = (w) => { const s = stateAt(w); return `<li><b>${esc(name(w))}</b><span>${WAIT[s[2]] || WAIT.lead}, since ${S.t - s[0] < 12 * HOUR || ago(s[0]) === 'today' ? clock(s[0]) : ago(s[0])}${sure(w) ? '' : '. No saved work found yet, so its place is not confirmed'}</span></li>`; };
  const html = `<div class="in"><header class="in-head"><div><p class="lead-line">${esc(p.is)}</p>${p.stack ? `<p class="stack">Built with ${esc(p.stack)}</p>` : ''}</div><div class="acts"><nav>${b ? `<button class="btn quiet icon" data-to="${b.id}" aria-label="Previous part: ${esc(b.name)}">${ic('back')}</button>` : ''}${n ? `<button class="btn quiet icon" data-to="${n.id}" aria-label="Next part: ${esc(n.name)}">${ic('next')}</button>` : ''}</nav><button class="btn ink talkto">${ic('talk')}Talk about this</button></div></header>
  <div class="c1">${x.stuck.length ? `<section class="trouble"><h3>Stuck</h3><ul class="rows">${x.stuck.map(row).join('')}</ul></section>` : ''}<section><h3>Being worked on</h3>${mine.map((w) => { const a = whereAt(w), others = [a.main, ...a.also].filter((q) => q !== id).map((q) => P[q].name), q = want(w), r = is(w, 'review'), st = w.states.findLast((s) => s[0] <= S.t && s[1] === 'working');
    return `<div class="job${x.on.includes(w) ? '' : ' dim'}${a.sure ? '' : ' unsaved'}">${win(r ? 'lit still' : x.on.includes(w) ? 'lit' : 'dim')}<div><p class="whoby">${role(w)}<span>${r ? 'finished, being checked' : `since ${clock(st?.[0] ?? S.t)}`}</span></p><p class="does">${esc(name(w))}</p>${a.pieces[id]?.length ? `<p class="note">${a.sure ? 'Changing' : 'May change'}: ${esc(and(a.pieces[id].map((z) => z.charAt(0).toLowerCase() + z.slice(1))))}</p>` : ''}${others.length ? `<p class="note">${a.sure ? 'Also in' : 'May also work in'} ${esc(and(others))}</p>` : ''}${!a.sure ? '<p class="note">No saved work found yet, so its place is not confirmed</p>' : ''}${q ? `<p class="note">For your wish: “${esc(q)}”</p>` : ''}</div></div>`; }).join('') || `<div class="empty">${win()}<p>Nobody is here right now.${last ? ` Last finished ${ago(stateAt(last)[0])}: ${esc(name(last))}.` : ''}</p></div>`}</section>
  ${wait.length ? `<section><h3>Waiting</h3><ul class="rows">${wait.slice(0, 5).map(row).join('')}</ul>${wait.length > 5 ? `<p class="note">And ${wait.length - 5} more</p>` : ''}</section>` : ''}
  <section><h3>Lately finished</h3>${x.done.length ? `<ul class="rows ticked">${x.done.slice(0, 5).map((w) => `<li>${ic('tick')}<div><b>${esc(name(w))}</b><span>${ago(stateAt(w)[0])}${!S.replay && stateAt(w)[0] > D.looked ? ', new to you' : ''}</span></div></li>`).join('')}</ul>` : '<p class="note">Nothing in the last three weeks.</p>'}</section></div>
  <div class="c2">${pics.length ? `<section><h3>Pictures</h3><div class="pics">${pics.map(([src, cap]) => `<figure><img src="${src}" alt="${esc(cap)}" draggable="false"><figcaption>${esc(cap)}</figcaption></figure>`).join('')}</div></section>` : ''}
  <section><h3>What’s inside</h3><ul class="pieces">${p.pieces.map((q) => `<li${lit.has(q) ? ' class="on"' : ''}>${lit.has(q) ? win(mine.some((w) => sure(w) && whereAt(w).pieces[id]?.includes(q)) ? 'lit' : 'dim') : '<i></i>'}<span>${esc(q)}</span></li>`).join('')}</ul></section></div>
  <div class="c3"><section><h3>Connects to</h3>${told.length ? `<ul class="ties">${[...firm.slice(0, room6), ...maybe].map((l) => `<li><button data-to="${l.a === id ? l.b : l.a}"${l.unsure ? ' class="unsure"' : ''}><b>${esc(other(l))}</b><span>${esc(tieWords(l, id) + doubt(l))}</span></button></li>`).join('')}</ul>${firm.length > room6 ? `<p class="note">With fewer links: ${esc(and(firm.slice(room6).map((l) => `${other(l)} (${l.n})`)))}</p>` : ''}` : ''}${aside.length ? `<p class="note">Behind the scenes, without a line on the map: ${esc(and(aside.map((l) => `${other(l)} (${places(l.n)})`)))}</p>` : ''}${links.length ? '' : `<p class="note">${p.unread ? `No links found, but ${p.unread} of its code files weren’t read for links.` : p.read ? 'Nothing in the code links it to another part.' : 'It holds no code, so there are no links to show.'}</p>`}</section>
  ${p.decided.length ? `<section><h3>What you decided</h3><ul class="said">${p.decided.map((r) => `<li><p>${esc(plain(r.words))}</p><span>${r.t ? ago(r.t) : ''}</span></li>`).join('')}</ul></section>` : ''}
  ${p.docs.length ? `<section><h3>Papers</h3><ul class="papers">${p.docs.map(([t]) => `<li><button data-doc="${esc(t)}">${ic('paper')}${esc(t)}</button></li>`).join('')}</ul></section>` : ''}
  <details><summary>Technical details</summary><p>${p.files} files in ${esc(p.folders.join(', '))}</p>${mine.map((w) => `<p>${esc(w.id)}${w.last ? `: ${esc(w.last)}` : ''}</p>`).join('')}<p>Links: ${esc(links.map((l) => `${l.a === id ? l.b : l.a} ${l.n}`).join(', ') || 'none')}${p.unread ? `. Not read for links: ${p.unread} code files` : ''}</p></details></div></div>`;
  if (el.dataset.h === html) return; const open_ = $('details', el)?.open, y = el.scrollTop; el.dataset.h = html; el.innerHTML = html; if (open_) $('details', el).open = true; el.scrollTop = y;
  $$('[data-to]', el).forEach((e) => { e.onclick = () => walkTo(e.dataset.to); }); $$('[data-doc]', el).forEach((e) => { e.onclick = () => toast(`“${e.dataset.doc}” opens in the project’s Docs. This sample has no Docs page.`); });
  $('.talkto', el).onclick = () => talk(id);
}

/* ── Walking: tap or pinch out to go in, pinch in to come out, swipe to the next part (as in ../board/a.js) ── */
const at = (el) => { const r = el.getBoundingClientRect(), v = view.getBoundingClientRect(); return `${r.left + r.width / 2 - v.left}px ${r.top + r.height / 2 - v.top}px`; };
const go = (el, k, o) => el.animate(k, { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', ...o });
const cellOf = (p) => $(`.room[data-p="${p}"]`);
function enter(p) {
  choose(null); clearTimeout(choose.t); const r = rooms[p]; $$('.inside').forEach((e) => { e.hidden = e !== r; }); fill(p); r.scrollTop = 0; room = p; plan.inert = true; plan.classList.add('away'); view.classList.add('in'); crumb(p);
  if (!calm()) { r.style.transformOrigin = plan.style.transformOrigin = at(cellOf(p)); go(r, [{ transform: 'scale(.4)', opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }]); go(plan, [{ transform: `scale(${pinch.s || 1})`, opacity: 1 }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 320 }); }
  $('.back').focus({ preventScroll: true });
}
function leave() {
  if (!room) return; const p = room, r = rooms[p]; room = null; plan.inert = false; plan.classList.remove('away'); view.classList.remove('in'); crumb(null);
  if (calm()) r.hidden = true; else { r.style.transformOrigin = plan.style.transformOrigin = at(cellOf(p)); go(plan, [{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'none', opacity: 1 }]); go(r, [{ transform: `scale(${pinch.s || 1})`, opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], { duration: 260 }).onfinish = () => { if (room !== p) r.hidden = true; }; }
  cellOf(p).focus({ preventScroll: true, focusVisible: false }); draw();
}
const index = (p) => D.parts.findIndex((x) => x.id === p);
function walkTo(p, fromX = 0) {
  const d = Math.sign(index(p) - index(room)) || 1, r = rooms[room], m = rooms[p], W = view.clientWidth; if (m === r) return; fill(p); room = p; m.hidden = false; m.scrollTop = 0; m.style.transformOrigin = r.style.transformOrigin = '50% 50%'; crumb(p);
  if (calm()) r.hidden = true; else { go(m, [{ transform: `translateX(${d * W + fromX}px)` }, { transform: 'none' }], { duration: 480 }); go(r, [{ transform: `translateX(${fromX}px)` }, { transform: `translateX(${-d * W}px)` }], { duration: 480 }).onfinish = () => { if (rooms[room] !== r) r.hidden = true; }; }
  $('.back').focus({ preventScroll: true });
}
const step = (d, x) => { const n = D.parts[index(room) + d]; if (n) walkTo(n.id, x); else if (x) go(rooms[room], [{ transform: `translateX(${x * 0.25}px)` }, { transform: 'none' }], { duration: 260 }); };

const pinch = { p: new Map(), s: 0 }, live = () => (room ? rooms[room] : plan), lift = (t) => { live().style.transform = t; };
view.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; pinch.p.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); pinch.dx = 0; if (pinch.p.size === 2) { const [a, b] = [...pinch.p.values()]; pinch.d = Math.hypot(a[0] - b[0], a[1] - b[1]); pinch.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const v = view.getBoundingClientRect(); live().style.transformOrigin = `${pinch.mid[0] - v.left}px ${pinch.mid[1] - v.top}px`; pinch.used = true; } });
view.addEventListener('pointermove', (e) => {
  const p = pinch.p.get(e.pointerId); if (!p) return; p[0] = e.clientX; p[1] = e.clientY;
  if (pinch.p.size === 2) { const [a, b] = [...pinch.p.values()]; pinch.s = clamp(Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, room ? 0.6 : 0.92, room ? 1.06 : 1.7); lift(`scale(${pinch.s})`); }
  else if (room && !pinch.used) { const dx = p[0] - p[2], dy = p[1] - p[3]; if (pinch.dx || (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4)) { pinch.dx = dx; const i = index(room), end = (dx > 0 && !i) || (dx < 0 && i === D.parts.length - 1); lift(`translateX(${end ? dx * 0.25 : dx}px)`); } }
});
const lifted = (e) => {
  if (!pinch.p.delete(e.pointerId) || pinch.p.size) return; const { s, dx } = pinch, was = live(); was.style.transform = '';
  if (s) { const c = !room && s > 1.18 && document.elementsFromPoint(...pinch.mid).map((x) => x.closest('.room')).find(Boolean); if (c) enter(c.dataset.p); else if (room && s < 0.86) leave(); else if (!calm()) go(was, [{ transform: `scale(${s})` }, { transform: 'none' }], { duration: 220 }); }
  else if (dx) { if (Math.abs(dx) > 64) step(dx < 0 ? 1 : -1, dx); else go(was, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 220 }); }
  if (s || dx) { pinch.ate = true; setTimeout(() => { pinch.ate = false; }, 60); } pinch.s = 0; pinch.dx = 0; pinch.used = false;
};
view.addEventListener('pointerup', lifted); view.addEventListener('pointercancel', (e) => { if (pinch.p.size < 2) pinch.s = 0; lifted(e); });
view.addEventListener('click', (e) => { if (pinch.ate) { e.preventDefault(); e.stopPropagation(); } }, true);
for (const n of ['gesturestart', 'gesturechange']) document.addEventListener(n, (e) => e.preventDefault(), { passive: false }); // Safari would zoom the whole Inbox
let turn = 0; view.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); if (Math.sign(e.deltaY) !== Math.sign(turn)) turn = 0; turn += e.deltaY; if (turn < -40 && !room) { const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('.room'); turn = -1e3; if (c) enter(c.dataset.p); } else if (turn > 40 && room) { turn = 1e3; leave(); } clearTimeout(view.w); view.w = setTimeout(() => { turn = 0; }, 260); }, { passive: false });
addEventListener('pointerdown', (e) => document.documentElement.classList.toggle('by-touch', e.pointerType === 'touch'), true);
addEventListener('keydown', (e) => {
  document.documentElement.classList.remove('by-touch'); if (e.target.closest('textarea,input,.menu') || $('.talk.open')) return;
  if (e.key === 'Escape') leave(); if (room && e.key === 'ArrowRight') step(1); if (room && e.key === 'ArrowLeft') step(-1); if (e.key === 't' || e.key === 'T') { e.preventDefault(); talk(room); }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (room || !d || !D.parts.length) return; e.preventDefault();
  const from = document.activeElement.closest('.room'); if (!from) return $('.room').focus({ focusVisible: true });
  const c = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [x, y] = c(from); // the nearest room in that direction
  const to = $$('.room').map((el) => { const [a, b] = c(el), along = (a - x) * d[0] + (b - y) * d[1], off = Math.abs((a - x) * d[1]) + Math.abs((b - y) * d[0]); return [along > 8 ? along + off * 2 : 1e9, el]; }).sort((p, q) => p[0] - q[0])[0]; if (to[0] < 1e9) to[1].focus({ focusVisible: true });
});

/* ── Replay of the last day: agents arrive, move and finish; no room moves ── */
function tell() {
  const e = [], from = D.now - 26 * HOUR;
  for (const w of D.works) {
    let wasOn = -1e15, main = null;
    w.states.forEach(([t, k], i) => {
      const p = whereAt(w, t).main, say = (x) => e.push({ t, p, id: w.id, k, say: x });
      if (k === 'working' && t - wasOn > 40 * MIN && w.states[i - 1]?.[1] !== 'review') say(`${role(w)} ${w.states.slice(0, i).some((s) => s[1] === 'working') ? 'is back' : 'starts'}: ${name(w)}`);
      if (k === 'done') say(`Finished: ${name(w)}`); if (k === 'stuck') say(`Stuck, its checks fail: ${name(w)}`); if (k === 'review' && w.states[i - 1]?.[1] !== 'review') say(`Being checked: ${name(w)}`);
      if (['working', 'review'].includes(w.states[i - 1]?.[1]) || k === 'working') wasOn = t;
    });
    for (const [t, on] of w.at) { const s = stateAt(w, t); if (main && on[0][0] !== main && s && s[1] === 'working') e.push({ t, p: on[0][0], id: w.id, k: 'move', say: `${role(w)} moves on to ${P[on[0][0]].name}: ${name(w)}` }); main = on[0][0]; }
  }
  return e.filter((x) => x.t > from && x.t <= D.now).sort((a, b) => a.t - b.t);
}
const startT = () => D.now - 26 * HOUR;
function seek(t, i) { S.t = t; S.step = i ?? story.findLastIndex((e) => e.t <= t); paint(); bar(); $$('.room').forEach((r) => r.classList.toggle('now', S.replay && story[S.step]?.p === r.dataset.p)); }
function bar(t = S.t) { const e = story[S.step], v = (t - startT()) / (D.now - startT()); $('.when').textContent = `${dayOf(t)}, ${clock(t)}`; $('.scrub').value = v * 1000; $('.scrub').style.setProperty('--p', v); $('.scrub').setAttribute('aria-valuetext', `${dayOf(t)}, ${clock(t)}`); const h = e ? e.say : `The day as it began`; if ($('.happened').textContent !== h) $('.happened').textContent = h; $('.play').innerHTML = ic(S.playing ? 'pause' : 'play'); $('.play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play'); }
function startReplay() { S.replay = true; document.body.classList.add('replaying'); $('.replay').hidden = false; $('.replay-open').hidden = true; seek(startT(), -1); draw(); play(900); $('.play').focus({ preventScroll: true }); }
function play(wait = 200) { S.playing = true; bar(); clearTimeout(play.t); play.t = setTimeout(tick, wait); }
function pause() { S.playing = false; clearTimeout(play.t); cancelAnimationFrame(play.r); bar(); }
function tick() {
  const n = story[S.step + 1]; if (!n) { S.playing = false; seek(D.now, story.length - 1); return; } const from = S.t, t0 = performance.now(), ms = 320; // the clock runs on, then the moment lands
  const run = (now) => { const p = Math.min(1, (now - t0) / ms); if (p < 1) { bar(from + (n.t - from) * p); play.r = requestAnimationFrame(run); } else { seek(n.t, S.step + 1); play.t = setTimeout(tick, 950); } }; play.r = requestAnimationFrame(run);
}
function endReplay() { pause(); S.replay = false; document.body.classList.remove('replaying'); $('.replay').hidden = true; $('.replay-open').hidden = false; seek(D.now); draw(); $('.replay-open').focus({ preventScroll: true }); }
$('.replay-open').onclick = startReplay; $('.live').onclick = endReplay; $('.play').onclick = () => (S.playing ? pause() : S.step >= story.length - 1 ? (seek(startT(), -1), play(600)) : play());
$('.scrub').oninput = (e) => { const v = e.target.value / 1000; if (S.playing) pause(); seek(startT() + (D.now - startT()) * v); };
$('.day').onclick = () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'light' ? 'dark' : 'light'; };

/* ── Which project, and Talk about this ──────────────────────────── */
const menu = $('.menu'), shutMenu = (back) => { menu.hidden = true; $('.crumb').setAttribute('aria-expanded', 'false'); if (back) $('.crumb').focus(); };
$('.crumb').onclick = () => { if (!menu.hidden) return shutMenu(); menu.innerHTML = MAPS.map((m, i) => `<button role="menuitemradio" aria-checked="${m === D}" data-i="${i}">${esc(m.name)}<span>${m.parts.length ? `${m.parts.length} parts` : 'Not mapped yet'}</span></button>`).join(''); menu.hidden = false; $('.crumb').setAttribute('aria-expanded', 'true'); $$('button', menu).forEach((b) => { b.onclick = () => { shutMenu(1); if (S.replay) endReplay(); open(+b.dataset.i); }; }); $('[aria-checked=true]', menu).focus({ focusVisible: false }); };
menu.onkeydown = (e) => { const l = $$('button', menu), i = l.indexOf(document.activeElement); if (e.key === 'Escape') shutMenu(1); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); } };
addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest('.menu,.crumb')) shutMenu(); });
const said = [], drafts = {};
/* The part's line as one phrase: "Builder: also here, from…" */
const chip = (p) => { const l = $('.line', cellOf(p)), b = $('b', l)?.textContent; return b ? `${b}: ${l.textContent.replace(b, '').trim()}` : l.textContent.trim(); };
function talk(p, words = '') { // the conversation itself is designed in ../talk; here it only shows that the part comes along
  const t = $('.talk'), back = document.activeElement, about = p && `<div class="about">${win(inPart(p).on.length ? 'lit' : '')}<span><b>${esc(P[p].name)}</b>${esc(chip(p))}</span></div>`, key = `${D.name}/${p}`;
  t.innerHTML = `<header><div><b>${esc(D.name)}’s lead</b><span>Sample: nothing is sent</span></div><button class="btn quiet icon" aria-label="Close">${ic('close')}</button></header><div class="thread">${said.filter((m) => m.d === D.name).map((m) => `<div class="mine">${m.about}<p>${esc(m.words)}</p></div><small>Received</small>`).join('') || `<p class="hint">Ask what’s going on here, or say what should change.</p>`}</div><form>${about || ''}<label class="sr" for="say">Your message</label><textarea id="say" rows="2" placeholder="${p ? 'About this part…' : 'About the whole project…'}">${esc(drafts[key] || words)}</textarea><button type="button" class="btn ink" disabled>Send</button></form>`;
  t.inert = false; t.classList.add('open'); const ta = $('textarea', t), s = $('form .btn', t), ready = () => { s.disabled = !ta.value.trim(); drafts[key] = ta.value; }; ta.oninput = ready; ready(); const th = $('.thread', t); th.scrollTop = 1e6;
  const shut = () => { t.classList.remove('open'); t.inert = true; if (back?.isConnected) back.focus({ preventScroll: true }); }; $('header .btn', t).onclick = shut; t.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } if (e.key === 'Enter' && e.target === ta && !e.shiftKey && !phone()) { e.preventDefault(); send(); } };
  $('form .ink', t).onclick = send; /* not a form submit: the Inbox shows pages in a frame where those are blocked */ function send() { const w = ta.value.trim(); if (!w) return; said.push({ d: D.name, about: about || '', words: w }); drafts[key] = ''; talk(p); }; ta.focus({ preventScroll: true });
}

/* ── Begin. ?state=quiet|empty|offline|new shows the other states ── */
const want = new URLSearchParams(location.search).get('state'), first = MAPS[0];
if (want === 'quiet') first.works.forEach((w) => { if (['working', 'review', 'stuck'].includes(w.states.at(-1)[1])) w.states.push([first.now - HOUR, 'waiting', 'lead']); });
if (want === 'empty') Object.assign(first, { parts: [], areas: [], links: [], works: [], unplaced: [] });
if (want === 'offline') first.stale = true;
if (want === 'new') first.unplaced = [['src/invoices', 3]];
open(0);
new ResizeObserver(() => { draw(); }).observe(view);
/* The first time anything scales, the graphics card needs about 300 ms to get ready. A nudge too small to see spends that now. */
setTimeout(() => { if (!room && !calm()) plan.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.002)' }], 200); }, 250);
