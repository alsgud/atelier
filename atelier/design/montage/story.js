/* What happened, in order. Pick a subject, a thing, a search or nothing at all: the same panel tells its story, each step
   with its day, its kind and its picture. The map stays beside it and the two point at each other: rest on a step and its
   thing lights up where it stands; pick a thing on the map and the story goes to its step.
   Only times that are written down are used. A decision that carries a day but no hour says so. Steps you need to follow
   the story are shown; the smaller ones between them are folded, and the fold says how many. */
const Story = {
  now: null, // { of, title, line, steps, open: Set of folds, all }
  /* One step for one thing: when it counts, and what happened then, in plain words. */
  step(o) {
    const n = o.n, s = V.stateOf(o), live = ['working', 'review', 'stuck'].includes(s);
    switch (o.kind) {
      case 'idea': return n.open ? { t: n.asked || n.t, what: n.status === 'sent-back' ? 'You sent this back' : 'You want this' } : { t: n.t, what: { moved: 'Moved to a later list', dropped: 'You dropped this' }[n.status] || 'You said yes to this' };
      case 'rule': return { t: n.t, what: 'Decided', vague: n.dayOnly }; case 'said': return { t: n.t, what: 'You said', vague: n.dayOnly };
      case 'pic': return { t: n.t, what: 'Picture' }; case 'doc': return { t: n.t, what: 'Paper written' };
      default: return live ? { t: n.t, live: 1, hot: s === 'stuck' ? 'stuck' : 'work', what: `${ROLE[n.role] || 'Agent'}: ${s === 'stuck' ? 'stuck' : s === 'review' ? 'being checked' : 'working on it'}` } : { t: n.t, what: `${ROLE[n.role] || 'Agent'}: ${{ done: 'finished', paused: 'paused', next: 'next in line' }[s] || 'not started'}`, done: s === 'done' };
    }
  },
  sort(l) { const r = l.filter((s) => s.t).sort((a, b) => (a.live || 0) - (b.live || 0) || a.t - b.t || (a.o.id < b.o.id ? -1 : 1)); if (r.length) r[0].main = r.at(-1).main = 1; return r; }, // how it began and where it stands are never folded away
  of(list, main) { return this.sort(list.filter((o) => !o.main).map((o) => ({ o, main: main(o), ...this.step(o) }))); },
  subject(s) { const l = P.all.filter((o) => o.sub === s.id); return { of: s, title: s.n.name, line: s.n.line, steps: this.of(l, (o) => o.level < 2), untold: l.filter((o) => !this.step(o).t).length }; },
  list(name, l, note) { const few = l.length <= 16; return { of: null, title: name, line: note || 'In the order it happened', steps: this.of(l, (o) => few || o.level < 2) }; },
  whole() { const from = P.now - 3 * 24 * HOUR, l = P.all.filter((o) => !o.main); return { of: null, title: 'What happened', line: P.m.name, steps: this.of(l, (o) => o.level === 0 || (o.n.t > from && o.level < 2)) }; },
  /* One thing: what led to it, what it went through, and what came of it, along the links that are written down. */
  thing(o) {
    const steps = [], n = o.n, seen = new Set([o]), add = (x) => steps.push({ main: 1, ...x }), chain = (x) => ['pic', 'said'].includes(x.kind);
    /* Only pictures and words are followed further, back from what is earlier and on from what is later, never sideways. */
    const reach = [[o, 0, 0]]; while (reach.length) { const [x, d, way] = reach.shift(); for (const [b, l] of x.near) if (!b.main && !seen.has(b) && (d === 0 || (d < 4 && chain(x) && chain(b) && chain(o) && (b.n.t - x.n.t) * way > 0))) { seen.add(b); reach.push([b, d + 1, d ? way : Math.sign(b.n.t - o.n.t)]); add({ o: b, ...this.step(b), why: d === 0 ? words(o, b, l) : way < 0 ? 'Before that' : 'After that', main: d < 2 }); } }
    if (o.kind === 'idea') { if (n.asked && !n.open && n.asked < n.t) add({ o, self: 1, t: n.asked, what: 'You wanted this' }); add({ o, self: 1, ...this.step(o) }); }
    else if (n.life) { let last = ''; for (const [t, k] of n.life) if (['working', 'stuck', 'done', 'review'].includes(k) && k !== last && !(k === 'working' && last === 'review') && !(k === 'review' && steps.some((s) => s.self && s.k === 'review')) && !(k === 'working' && steps.some((s) => s.self && s.k === 'working'))) { last = k; add({ o, self: 1, k, t, what: { working: 'Work started', stuck: 'It got stuck', done: 'Finished', review: 'Being checked' }[k] }); } if (['working', 'review', 'stuck'].includes(V.stateOf(o))) add({ o, self: 1, ...this.step(o), t: P.now }); }
    else add({ o, self: 1, ...this.step(o) });
    const most = steps.filter((s) => !s.self).sort((a, b) => b.o.w - a.o.w); if (steps.length > 16) for (const s of most.slice(12)) s.main = false;
    return { of: o, one: 1, title: o.kind === 'said' ? 'Your words' : n.name, line: `${o.kind === 'said' ? 'About' : `${KIND[o.kind][0]} in`} ${P.by[o.sub].n.name}`, steps: this.sort(steps), alone: seen.size === 1 };
  },

  /* ── The panel ── */
  show(st, keep) { const e = $('#story'), fresh = e.hidden; st.open = new Set(); st.back = keep ? this.now : null; this.now = st; e.hidden = false; document.body.classList.add('told'); this.at = null; hover = null; this.draw(); const ol = $('ol', e); ol.scrollTop = 0; light(); if (fresh) { e.classList.remove('in'); e.getBoundingClientRect(); } e.classList.add('in'); },
  hide() { const e = $('#story'); if (e.hidden) return; this.now = null; this.at = null; document.body.classList.remove('told', 'tall'); e.classList.remove('in'); e.hidden = true; },
  draw() {
    const st = this.now, e = $('#story'), hd = $('header', e), ol = $('ol', e), main = st.steps.filter((s) => s.main).length, more = st.steps.length - main; hd.textContent = ''; ol.textContent = '';
    const btn = (icon, label, f, text) => { const b = el('button', 'btn', svg(ICON[icon]), text); b.setAttribute('aria-label', label); b.onclick = f; return b; };
    const top = el('div', 'acts', st.back ? btn('back', `Back to ${st.back.title}`, () => this.back(), st.back.title) : V.pick ? btn('whole', 'Back to the whole map', () => leave(), 'Whole map') : el('span'), el('span', 'grow')); if (st.of) { const b = el('button', 'btn', 'Open'); b.setAttribute('aria-label', `Open ${st.title}: everything about it`); b.onclick = () => open(st.of); top.append(b); }
    if (V.phone) { const b = btn('up', 'Taller story', () => { const tall = document.body.classList.toggle('tall'); b.setAttribute('aria-label', tall ? 'Shorter story' : 'Taller story'); }); b.classList.add('taller'); top.append(b); } top.append(btn('x', 'Close the story', () => leave())); hd.append(top);
    const h = el('h2', '', st.title); h.tabIndex = -1; const first = st.steps[0], days = first ? `${day(first.t, P.now)} to today` : ''; hd.append(h, el('p', '', st.line));
    const live = st.steps.filter((s) => s.live && !s.self); if (live.length) { const b = el('button', `nowline ${live[0].hot === 'stuck' && live.every((s) => s.hot === 'stuck') ? 'stuck' : ''}`, windowMark(), el('span', '', live.length > 1 ? [['stuck', 'stuck'], ['work', 'being worked on']].map(([h, t]) => [live.filter((s) => s.hot === h).length, t]).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ') : live[0].o.n.name)); b.onclick = () => this.go(live[0].o, 1); hd.append(b); }
    const foot = el('div', 'sum', el('span', '', `${st.steps.length} ${st.steps.length === 1 ? 'step' : 'steps'}${first ? ', ' + days : ''}`)); if (more) { const b = el('button', 'btn', st.all ? 'Main ones only' : `Show all ${st.steps.length}`); b.onclick = () => { st.all = !st.all; st.open.clear(); const o = V.sel; this.draw(); if (o) this.go(o); light(); }; foot.append(b); } hd.append(foot);
    let last = '', fold = null; const put = (s, i) => {
      const d = s.live ? 'Now' : longDay(s.t); if (d !== last) { ol.append(el('li', 'day', el('h3', s.live ? 'now' : '', d))); last = d; }
      ol.append(this.row(s, i));
    };
    st.steps.forEach((s, i) => {
      if (s.main || st.all || st.open.has(i)) { fold = null; put(s, i); return; }
      if (fold) { fold.n.push(i); fold.b.textContent = inFold(fold.n.map((j) => st.steps[j])); return; }
      const b = el('button', 'fold', inFold([s])), li = el('li', 'folded', b), f = (fold = { n: [i], b }); b.onclick = () => { for (const j of f.n) st.open.add(j); const y = ol.scrollTop; this.draw(); ol.scrollTop = y; light(); $(`[data-i="${f.n[0]}"]`, ol)?.focus({ preventScroll: true }); }; ol.append(li);
    });
    if (st.alone) ol.append(el('li', 'none', 'Nothing written down says what led to this or what came of it.')); if (!st.steps.length) ol.append(el('li', 'none', 'Nothing with a known day yet.')); if (st.steps.some((s) => s.vague)) ol.append(el('li', 'none', 'Some decisions carry a day but no hour, so their place within that day isn’t known.')); if (st.untold) ol.append(el('li', 'none', `${st.untold} more without a known day, so not in this order.`));
    ol.append(el('li', 'end'));
  },
  row(s, i) {
    const o = s.o, sel = o === V.sel && !s.self, li = el('li', `at${s.hot ? ' ' + s.hot : ''}${s.self ? ' self' : ''}`), b = el('button', 'step'), body = el('span', 'body'), kick = el('small', '', s.what); if (s.done && V.fresh(o)) kick.append(svg('<path d="m5 13 4 4L19 7"/>'));
    const name = o.kind === 'said' ? `“${sel ? o.n.words : clip(o.n.words, 90)}”` : o.kind === 'rule' && o.n.plain ? o.n.plain : o.n.name; body.append(kick, el('span', o.kind === 'said' ? 'hand' : 'txt', name)); if (s.why) body.append(el('em', '', s.why)); const r = replaced(o); if (r && !s.self) body.append(el('em', '', `Later ${r[1]} by: ${r[0].n.name}`));
    b.append(s.hot ? windowMark() : svg(ICON[o.kind]), body); if (o.kind === 'pic') b.append(Object.assign(new Image(), { src: src(o), alt: '' })); b.dataset.id = o.id; b.dataset.i = i; b.setAttribute('aria-expanded', sel); b.setAttribute('aria-label', `${s.live ? 'Now' : longDay(s.t)}. ${s.what}. ${name}`); li.append(b); if (sel) { li.classList.add('sel'); li.append(this.more(o)); }
    const mouse = (e) => e.pointerType === 'mouse' && !matchMedia('(hover: none)').matches; /* a tap leaves a ghost of a mouse behind, which lit whatever came to lie under it */ b.onpointerenter = (e) => mouse(e) && this.point(o); b.onpointerleave = (e) => mouse(e) && this.point(null); b.onfocus = () => { this.quiet = performance.now() + 500; this.point(o); }; b.onclick = () => { if (s.self) return open(o); if (V.sel === o) return open(o); this.go(o); };
    return li;
  },
  /* The step you chose, opened where it is: its picture, every word of it, and where to go from here. */
  more(o) {
    const d = el('div', 'more-in'), pics = look(o), act = (t, f, c = 'btn') => { const b = el('button', c, t); b.onclick = f; return b; }; if (pics.length) { const b = el('button', 'big', Object.assign(new Image(), { src: src(pics[0], 1), alt: pics[0].n.name })); b.setAttribute('aria-label', `Open ${pics[0].n.name}`); b.onclick = () => open(pics[0]); d.append(b); if (pics[0] !== o) d.append(el('p', 'quiet', `Picture: ${pics[0].n.name}`)); }
    const n = o.n, full = o.kind === 'said' ? '' : o.kind === 'rule' ? (n.said ? `You: “${clip(n.words, 220)}”` : '') : o.kind === 'idea' ? n.words : o.kind === 'doc' ? n.line : n.words !== n.name ? n.words : ''; if (full && full !== n.name) d.append(el('p', n.said ? 'hand' : '', full));
    d.append(el('div', 'acts', act('Its own story', () => this.show(this.thing(o), 1)), act('Open', () => open(o)))); return d;
  },
  back() { const b = this.now.back; this.show(b); b.back = null; this.draw(); V.sel ? this.go(V.sel) : 0; light(); },
  /* Go to the step of this thing: unfold it if it was folded, and choose it there and on the map. */
  go(o, scroll = 1) {
    const st = this.now; if (!st) return; const i = st.steps.findIndex((s) => s.o === o && !s.self); V.sel = o; if (i >= 0 && !st.steps[i].main && !st.all) st.open.add(i); const ol = $('#story ol'), y = ol.scrollTop, held = $('#story').contains(document.activeElement); this.draw(); ol.scrollTop = y; this.at = o; light(); keep(o); if (held) ($(`[data-i="${i}"]`, ol) || $('h2', $('#story'))).focus({ preventScroll: true });
    const li = $(`[data-i="${i}"]`, ol)?.parentNode; if (li && scroll) { const top = ol.scrollTop + li.getBoundingClientRect().top - ol.getBoundingClientRect().top - (V.phone ? 34 : 80); this.quiet = performance.now() + 700; ol.scrollTo({ top, behavior: calm() ? 'auto' : 'smooth' }); } if (i >= 0) say(`${st.steps[i].what}: ${o.n.name}`);
  },
  point(o) { if (this.at === o && hover === o) return; this.at = o; hover = o; light(); if (o) keep(o); },
  /* The other way round: something on the map is pointed at, so its step shows it. */
  mark(o) { for (const b of $$('#story .lit')) b.classList.remove('lit'); if (o && this.now) for (const b of $$('#story .step')) if (b.dataset.id === o.id) b.parentNode.classList.add('lit'); },
  /* On a phone there is no pointing: the step that passes the top of the list is the one that lights up. */
  passing() { if (!V.phone || !this.now || performance.now() < (this.quiet || 0) || $('#story ol :focus-visible')) return; const ol = $('#story ol'), line = ol.getBoundingClientRect().top + 60, b = $$('.step', ol).find((x) => x.parentNode.getBoundingClientRect().bottom > line); if (b && ol.scrollTop > 4) { const o = P.by[b.dataset.id]; if (o !== this.at) { if (V.sel && V.sel !== o) { V.sel = null; const s = $('li.sel', ol); if (s) { const gone = s.offsetTop < b.parentNode.offsetTop ? $('.more-in', s)?.offsetHeight || 0 : 0; $('.more-in', s)?.remove(); s.classList.remove('sel'); if (gone) ol.scrollTop -= gone; } } this.point(o); this.mark(o); } } },
};
/* What a fold holds, so you know whether to open it. */
const inFold = (l) => { const c = {}, k0 = l[0].o.kind; if (l.every((s) => s.o.kind === k0)) return k0 === 'said' ? `${l.length} more of your words` : `${l.length} more ${k0 === 'task' ? (l.length > 1 ? 'tasks' : 'task') : KIND[k0][l.length > 1 ? 1 : 0].toLowerCase()}`; for (const s of l) c[s.o.kind] = (c[s.o.kind] || 0) + 1; return `${l.length} more: ${Object.entries(c).map(([k, n]) => (k === 'said' ? 'your words' : `${n} ${k === 'task' ? (n > 1 ? 'tasks' : 'task') : KIND[k][n > 1 ? 1 : 0].toLowerCase()}`)).join(', ')}`; };
const longDay = (t) => { const d = day(t, P.now), w = new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); return d === 'today' || d === 'yesterday' ? d[0].toUpperCase() + d.slice(1) : w; };
const clip = (s, n) => (s.length > n ? s.slice(0, n - 3).replace(/[\s.,…]+\S*$/, '') + '…' : s);
/* A decision that was changed later must not read as if it still holds. Links run from the later one to the earlier. */
const replaced = (o) => { if (o.kind !== 'rule') return null; const l = o.near.find(([b, l]) => l.b === o && b.kind === 'rule' && /(replaces|changes|corrects) this earlier/.test(l.why)); return l && [l[0], /repl/.test(l[1].why) ? 'replaced' : /corr/.test(l[1].why) ? 'corrected' : 'changed']; };
