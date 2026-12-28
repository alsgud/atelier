// What happened, in order. Pick a subject, a thing, a search or nothing at all: the same panel tells its story, each
// step with its day, its kind and its picture, beside either view of the map. The map and the story point at each other:
// rest on a step and its thing lights up where it stands; pick a thing on the map and the story goes to its step.
//
// Only times that are written down are used. A decision that carries a day but no hour says so, and a thing without a
// known time is left out and counted. The steps you need to follow the story show; the smaller ones between them are
// folded, and the fold says what it holds. A port of atelier/design/montage/story.js.
import { V, $, $$, el, svg, ICON, KIND, LIVE, HOUR, calm, clip, day, say, upper, windowMark, photo, role } from './base.js';
import { stateOf, isFresh, look, about, reason, replaced, what } from './things.js';
import { enlarge, open } from './sheet.js';
import { keep, leave, light, replay } from './map.js';
import { Area } from './area.js';

const longDay = (t) => { const d = day(t, V.P.now); return d === 'today' || d === 'yesterday' ? upper(d) : new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
const kinds = (k, n) => (k === 'said' ? 'your words' : `${n} ${k === 'task' ? (n > 1 ? 'tasks' : 'task') : KIND[k][n > 1 ? 1 : 0].toLowerCase()}`);
/* What a fold holds, so you know whether to open it. */
export function inFold(l) {
  const c = {}; for (const s of l) { const k = s.quote ? 'said' : s.o.kind; c[k] = (c[k] || 0) + 1; } const e = Object.entries(c), n = l.length;
  if (e.length === 1) return e[0][0] === 'said' ? `${n} more of your words` : `${n} more ${kinds(e[0][0], n).replace(/^\d+ /, '')}`;
  return `${n} more: ${e.map(([k, n]) => kinds(k, n)).join(', ')}`;
}
/* In Simple a decision that quotes the owner stands as two things. In Full it is one, so its story says both: first
   what they said, then what was decided because of it. */
const steps = (o, x = {}) => { const s = { o, ...what(o), ...x }; return o.heard && s.t ? [{ ...s, quote: 1, t: s.t - 1, what: 'You said', main: s.main }, s] : [s]; };
const id = (s) => [s.o.id, s.t, s.quote ? 'q' : '', s.k || ''].join('|');

export const Story = {
  now: null, at: null, quiet: 0, // now: { of, title, line, steps, open: Set of steps unfolded, all, again }
  sort(l) { const r = l.filter((s) => s.t || s.live).sort((a, b) => (a.live || 0) - (b.live || 0) || a.t - b.t || (a.o.id < b.o.id ? -1 : 1)); if (r.length) r[0].main = r.at(-1).main = 1; return r; }, // how it began and where it stands are never folded away
  of(list, main) { const l = list.filter((o) => !o.main && o.kind !== 'piece'); return { steps: this.sort(l.flatMap((o) => steps(o, { main: main(o) }))), untold: l.filter((o) => { const s = what(o); return !s.t && !s.live; }).length }; },
  subject(s) { return { of: s, title: s.n.name, line: s.n.line, again: () => this.subject(V.P.by[s.id]), ...this.of(s.mine, (o) => o.level < 2) }; },
  list(name, l, line = 'In the order it happened') { const few = l.length <= 16; return { of: null, title: name, line, again: () => this.list(name, l.filter((o) => V.P.by[o.id] === o), line), ...this.of(l, (o) => few || o.level < 2) }; },
  whole() { const from = V.P.now - 72 * HOUR; return { of: null, whole: 1, title: 'What happened', line: V.P.m.name, again: () => this.whole(), ...this.of(V.P.all, (o) => o.level === 0 || (o.n.t > from && o.level < 2)) }; },
  /* One thing: what led to it, what it went through, and what came of it, along the links that are written down. */
  thing(o) {
    const list = [], n = o.n, seen = new Set([o]), add = (x) => list.push({ main: 1, ...x }), chain = (x) => ['pic', 'said'].includes(x.kind), t = (x) => x.n.t || 0;
    /* Only pictures and words are followed further, back from what is earlier and on from what is later, never sideways. */
    const reach = [[o, 0, 0]]; while (reach.length) {
      const [x, d, way] = reach.shift();
      for (const [b, l] of x.near) if (!b.main && b.kind !== 'piece' && !seen.has(b) && (d === 0 || (d < 4 && chain(x) && chain(b) && chain(o) && (t(b) - t(x)) * way > 0))) { seen.add(b); reach.push([b, d + 1, d ? way : Math.sign(t(b) - t(o))]); list.push(...steps(b, { why: d === 0 ? reason(o, b, l) : way < 0 ? 'Before that' : 'After that', main: d < 2 })); }
    }
    if (o.kind === 'idea') { if (n.asked && !n.open && n.asked < n.t) add({ o, self: 1, t: n.asked, what: 'You wanted this' }); add({ o, self: 1, ...what(o) }); }
    else if (n.life) {
      let last = ''; const had = new Set();
      for (const [t, k] of n.life) if (['working', 'stuck', 'done', 'review'].includes(k) && k !== last && !(k === 'working' && (last === 'review' || had.has(k))) && !(k === 'review' && had.has(k))) { last = k; had.add(k); add({ o, self: 1, k, t, what: { working: 'Work started', stuck: 'It got stuck', done: 'Finished', review: 'Being checked' }[k] }); }
      if (LIVE.includes(stateOf(o))) add({ o, self: 1, ...what(o), t: V.P.now });
    } else list.push(...steps(o, { self: 1, main: 1 }));
    if (list.length > 16) for (const s of list.filter((s) => !s.self).sort((a, b) => b.o.w8 - a.o.w8).slice(12)) s.main = false;
    const known = this.sort(list), gone = new Set(list.filter((s) => !known.includes(s)).map((s) => s.o));
    return { of: o, one: 1, title: o.kind === 'said' ? 'Your words' : n.name, line: `${o.kind === 'said' ? 'About' : `${KIND[o.kind][0]} in`} ${V.P.by[o.sub].n.name}`, steps: known, untold: gone.size, alone: seen.size === 1, again: () => this.thing(V.P.by[o.id]) };
  },
  /* What of it is drawn on the map: the steps of one thing's story, each once, if they are few enough to follow. */
  trail() {
    if (!this.now?.one || (V.view === 'simple' && !V.pick)) return null;
    const l = [...new Set(this.now.steps.filter((s) => s.main || this.now.all).map((s) => s.o))].filter((o) => V.view === 'full' || o.sub === V.pick.id); return l.length > 1 && l.length <= (V.phone ? 6 : 9) ? l : null; // more would be a web again
  },

  /* ── The panel ── */
  show(st, back) { const e = V.ui.story, fresh = e.hidden; st.open = new Set(); st.back = back ? this.now : null; this.now = st; this.at = null; V.hover = null; e.hidden = false; V.root.classList.add('pm-told'); if (fresh) V.root.classList.toggle('pm-peek', V.phone && V.view === 'full'); this.draw(); $('ol', e).scrollTop = 0; light(); if (fresh) { e.classList.remove('pm-in'); e.getBoundingClientRect(); } e.classList.add('pm-in'); },
  hide() { const e = V.ui.story; this.now = this.at = null; V.root.classList.remove('pm-told', 'pm-tall', 'pm-peek'); e.classList.remove('pm-in'); e.hidden = true; },
  /* On a phone the panel stands at the foot: in Full only its top, so the picture has room beside its thing; half the map
     in Simple, where the pictures are in the story; and nearly all of it when asked. */
  low: () => V.root.classList.contains('pm-peek'),
  raise() { V.root.classList.remove('pm-peek'); },
  draw() {
    const st = this.now, e = V.ui.story, hd = $('header', e), ol = $('ol', e), main = st.steps.filter((s) => s.main).length, more = st.steps.length - main; hd.textContent = ''; ol.textContent = '';
    const btn = (icon, label, f, text) => { const b = el('button', 'btn', svg(ICON[icon]), text && el('span', '', text)); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = f; return b; };
    const top = el('div', 'acts', st.back ? btn('back', `Back to ${st.back.title}`, () => this.back(), st.back.title) : V.pick ? btn('whole', 'Back to the whole map', () => leave(), 'Whole map') : el('span'), el('span', 'grow'));
    const into = st.of?.main && Area.has(st.of.id); // a subject opens as a place to stand in; its words and links stay one press away
    if (st.of) { const b = el('button', 'btn', into ? 'Details' : 'Open'); b.type = 'button'; b.setAttribute('aria-label', `${into ? 'Details of' : 'Open'} ${st.title}: everything about it`); b.onclick = () => open(st.of); top.append(b); }
    if (into) { const b = el('button', 'btn go', 'Open'); b.type = 'button'; b.setAttribute('aria-label', `Open ${st.title}: the design now, the work and its pictures`); b.onclick = () => Area.enter(st.of.id); top.append(b); }
    if (st.whole && V.view === 'full' && V.phone) top.append(btn('play', 'Replay the last day', () => { leave(); replay(true); }, 'Replay'));
    if (V.phone) {
      const c = V.root.classList, tall = () => c.contains('pm-tall'), b = btn('up', 'Taller story', () => { if (this.low()) this.raise(); else if (V.view === 'full' && tall()) { c.remove('pm-tall'); c.add('pm-peek'); } else c.toggle('pm-tall'); b.setAttribute('aria-label', tall() ? 'Shorter story' : 'Taller story'); }); b.classList.add('pm-taller'); b.setAttribute('aria-label', tall() ? 'Shorter story' : 'Taller story'); top.append(b);
    }
    top.append(btn('x', 'Close the story', () => leave())); hd.append(top);
    const h = el('h2', '', st.title), first = st.steps[0]; h.tabIndex = -1; hd.append(h, el('p', '', st.line));
    const live = st.steps.filter((s) => s.live && !s.self);
    if (live.length) {
      const words = [['stuck', 'stuck'], ['work', 'being worked on'], ['hush', 'gone quiet']].map(([hot, t]) => [live.filter((s) => s.hot === hot).length, t]).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ');
      // Lilac only while somebody is at work: with nobody, red for stuck, and neither for gone quiet.
      const tone = live.some((s) => s.hot === 'work') ? '' : live.some((s) => s.hot === 'stuck') ? ' stuck' : ' hush', one = live[0].hot === 'hush' ? `Gone quiet: ${live[0].o.n.name}` : live[0].o.n.name;
      const b = el('button', `nowline${tone}`, windowMark(), el('span', '', live.length > 1 ? words : one)); b.type = 'button'; b.onclick = () => this.go(live[0].o); hd.append(b);
    }
    const end = st.steps.at(-1), from = first && (first.live ? 'today' : day(first.t, V.P.now)), to = end && (end.live ? 'today' : day(end.t, V.P.now)), foot = el('div', 'sum', el('span', '', `${st.steps.length} ${st.steps.length === 1 ? 'step' : 'steps'}${first ? `, ${from}${from === to ? '' : ` to ${to}`}` : ''}`));
    if (more) { const b = el('button', 'btn', st.all ? 'Main ones only' : `Show all ${st.steps.length}`); b.type = 'button'; b.onclick = () => { st.all = !st.all; st.open.clear(); const o = V.sel; this.draw(); if (o) this.go(o); light(); }; foot.append(b); } hd.append(foot);

    if (V.view === 'full' && st.one && !st.back && look(st.of).length) { const p = look(st.of)[0], b = el('button', 'big', photo(p, 1, p.n.name)); b.type = 'button'; b.setAttribute('aria-label', `See ${p.n.name} full screen`); b.onclick = () => enlarge(p, b); ol.append(el('li', 'hero', b)); }
    let last = '', fold = null;
    st.steps.forEach((s, i) => {
      if (s.main || st.all || st.open.has(id(s))) { fold = null; const d = s.live ? 'Now' : longDay(s.t); if (d !== last) { ol.append(el('li', 'day', el('h3', s.live ? 'now' : '', d))); last = d; } ol.append(this.row(s, i)); return; }
      if (fold) { fold.l.push(s); fold.b.textContent = inFold(fold.l); return; }
      const b = el('button', 'fold', inFold([s])), f = (fold = { l: [s], b }); b.type = 'button'; b.dataset.fold = id(s); ol.append(el('li', 'folded', b));
      b.onclick = () => { for (const x of f.l) st.open.add(id(x)); const y = ol.scrollTop; this.draw(); ol.scrollTop = y; light(); $(`[data-i="${i}"]`, ol)?.focus({ preventScroll: true }); };
    });
    const none = (t) => ol.append(el('li', 'none', t));
    if (st.alone) none('Nothing written down says what led to this or what came of it.'); if (!st.steps.length && !st.untold) none('Nothing with a known day yet.'); if (st.steps.some((s) => s.vague)) none('Some decisions carry a day but no hour, so their place within that day isn’t known.'); if (st.untold) none(`${st.untold} more without a known day, so not in this order.`);
    ol.append(el('li', 'end'));
  },
  row(s, i) {
    const o = s.o, sel = o === V.sel && !s.self && !s.quote, kind = s.quote ? 'said' : o.kind, li = el('li', `at${s.hot ? ' ' + s.hot : ''}${s.self ? ' self' : ''}${sel ? ' sel' : ''}`), b = el('button', 'step'), body = el('span', 'body'), kick = el('small', '', s.what); if (s.done && isFresh(o)) kick.append(svg(ICON.tick));
    const name = kind === 'said' ? `“${sel || s.self ? o.n.words : clip(o.n.words, 90)}”` : o.kind === 'rule' && o.n.plain ? o.n.plain : o.n.name; body.append(kick, el('span', kind === 'said' ? 'hand' : 'txt', name)); if (s.why && !s.quote) body.append(el('em', '', s.why)); const r = replaced(o); if (r && !s.self && !s.quote) body.append(el('em', '', `Later ${r[1]} by: ${r[0].n.name}`));
    b.type = 'button'; b.append(s.hot ? windowMark() : svg(ICON[kind]), body); if (o.kind === 'pic' && !(s.self && V.view === 'full')) b.append(photo(o)); b.dataset.id = o.id; b.dataset.i = i; b.dataset.step = id(s); b.setAttribute('aria-expanded', sel); b.setAttribute('aria-label', `${s.live ? 'Now' : longDay(s.t)}. ${s.what}. ${name}`); li.append(b); if (sel) li.append(this.more(o));
    const mouse = (e) => e.pointerType === 'mouse' && !matchMedia('(hover: none)').matches; // a tap leaves a ghost of a mouse behind, which lit whatever came to lie under it
    b.onpointerenter = (e) => mouse(e) && this.point(o); b.onpointerleave = (e) => mouse(e) && this.point(null); b.onfocus = () => { this.quiet = performance.now() + 500; this.point(o); }; b.onclick = () => { this.raise(); if (s.self || V.sel === o) return open(o); this.go(o); };
    return li;
  },
  /* The step you chose, opened where it is: its picture, every word of it, and where to go from here. */
  more(o) {
    const d = el('div', 'more-in'), pics = look(o), act = (t, f) => { const b = el('button', 'btn', t); b.type = 'button'; b.onclick = f; return b; };
    if (pics.length) { const b = el('button', 'big', photo(pics[0], 1, pics[0].n.name)); b.type = 'button'; b.setAttribute('aria-label', `See ${pics[0].n.name} full screen`); b.onclick = () => enlarge(pics[0], b); d.append(b); if (pics[0] !== o) d.append(el('p', 'quiet', `Picture: ${pics[0].n.name}`)); }
    const n = o.n, full = o.kind === 'said' ? '' : o.kind === 'rule' ? (n.said && !o.heard ? `You: “${clip(n.words, 220)}”` : '') : o.kind === 'idea' ? n.words : o.kind === 'doc' ? n.line : n.words !== n.name ? n.words : ''; if (full && full !== n.name) d.append(el('p', n.said ? 'hand' : '', full));
    d.append(el('div', 'acts', act('Its own story', () => this.show(this.thing(o), 1)), act('Open', () => open(o)))); return d;
  },
  back() { const b = this.now.back; this.show(b); b.back = null; this.draw(); if (V.sel) this.go(V.sel); light(); },
  /* Go to the step of this thing: unfold it if it was folded, and choose it there and on the map. */
  go(o, scroll = true) {
    const st = this.now, e = V.ui.story; if (!st) return; const i = st.steps.findIndex((s) => s.o === o && !s.self && !s.quote); V.sel = o; if (i >= 0 && !st.steps[i].main && !st.all) st.open.add(id(st.steps[i])); const ol = $('ol', e), y = ol.scrollTop, held = e.contains(document.activeElement); this.draw(); ol.scrollTop = y; this.at = o; light(); keep(o);
    const step = $(`[data-i="${i}"]`, ol); if (held) (step || $('h2', e)).focus({ preventScroll: true });
    const li = step?.parentNode; if (li && scroll) { const top = ol.scrollTop + li.getBoundingClientRect().top - ol.getBoundingClientRect().top - (V.phone ? 34 : 80); this.quiet = performance.now() + 700; ol.scrollTo({ top, behavior: calm() ? 'auto' : 'smooth' }); } if (i >= 0) say(`${st.steps[i].what}: ${o.n.name}`);
  },
  /* Resting on a step lights its thing. The map slides to it only on a phone, where there is no room to show both. */
  point(o) { if (this.at === o && V.hover === o) return; this.at = o; V.hover = o; light(); if (o && (V.phone || V.view === 'simple')) keep(o); },
  /* The other way round: something on the map is pointed at, so its step shows it. */
  mark(o) { const e = V.ui.story; for (const b of $$('.pm-lit', e)) b.classList.remove('pm-lit'); if (o && this.now) for (const b of $$('.pm-step', e)) if (b.dataset.id === o.id) b.parentNode.classList.add('pm-lit'); },
  /* On a phone there is no pointing: the step that passes the top of the list is the one that lights up. */
  passing() {
    const ol = $('ol', V.ui.story); if (!V.phone || !this.now || this.low() || performance.now() < this.quiet || $(':focus-visible', ol)) return;
    const line = ol.getBoundingClientRect().top + 60, b = $$('.pm-step', ol).find((x) => x.parentNode.getBoundingClientRect().bottom > line); if (!b || ol.scrollTop <= 4) return; const o = V.P.by[b.dataset.id]; if (!o || o === this.at) return;
    if (V.sel && V.sel !== o && !this.now.one) { V.sel = null; const s = $('.pm-sel', ol); if (s) { const m = $('.pm-more-in', s), gone = m && s.offsetTop < b.parentNode.offsetTop ? m.offsetHeight : 0; m?.remove(); s.classList.remove('pm-sel'); if (gone) ol.scrollTop -= gone; } }
    this.point(o); this.mark(o);
  },

  /* New facts while it is open: told again, with your place in it, what you unfolded and the focus kept. */
  renew() {
    const st = this.now; if (!st) return; if (st.of && V.P.by[st.of.id] !== st.of) { this.hide(); return; }
    const next = st.again(), same = (a) => JSON.stringify(a.steps.map((s) => [id(s), s.what, s.main, s.o.n.name, s.o.n.plain])) + a.title + a.line + a.untold; if (same(next) === same(st)) return;
    const e = V.ui.story, ol = $('ol', e), y = ol.scrollTop, f = document.activeElement, was = e.contains(f) && (f.dataset.step || f.dataset.fold), inside = e.contains(f); Object.assign(st, { steps: next.steps, title: next.title, line: next.line, untold: next.untold, alone: next.alone });
    this.draw(); ol.scrollTop = y; if (inside) ([...$$('.pm-step', e), ...$$('.pm-fold', e)].find((b) => b.dataset.step === was || b.dataset.fold === was) || $('h2', e)).focus({ preventScroll: true });
  },
};
