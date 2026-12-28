// The owner marks a spot on a picture, writes what should change, and later sees before and after of that same spot (C-66;
// atelier/briefs/r9-areas-notes.md, piece 4). Two things live here: the owner's notes as this page knows them, and what
// lies over an opened picture. The server side is lib/picture-notes.mjs, wired in lib/dashboard.mjs.
//
// Why it lies over the dashboard's own viewer (Zoom in talk.js) and isn't one of its own: there is one way to look at a
// picture, and it zooms. Zoom keeps the hands and says where the picture is (place); this file draws on it.
//
// What must not go wrong:
//   - A note is about what the owner saw. Marking only starts once the picture on screen is the very version whose `seen`
//     is held: its address serves no other. A picture replaced meanwhile is refused by the server (409), then shown, and
//     the spot and the words stay.
//   - Words are never lost. What is half written is kept on the device with every letter, under its picture, so a phone
//     turned, a reload, or the picture closed costs nothing. A send whose answer got lost isn't sent twice.
//   - A decision is about the note as drawn: `again` and `close` carry the version of the note on screen, and one that
//     changes by itself makes its buttons wait a moment, since a press on its way was meant for the old one.
//   - The phone's keyboard lies over the page. The box stands above it, and the picture fits in what is left.
//
// Text goes in as text, never as HTML.
import { clamp } from './base.js';

export const HOLD = 1000, EVERY = 4000, MOST = 4000;
const enc = encodeURIComponent;

/* ════ The notes, per project ════ */
let io = null, asks = 0; const books = new Map(), ears = new Set();
/* get, post: the dashboard's own. url(port, path): the full address of a picture on the port for agents' files. */
export function start(x) { io = x; }
export const of = (a) => books.get(a)?.notes || [];
export function watch(f) { ears.add(f); return () => ears.delete(f); }
export async function load(a) {
  const mine = ++asks, had = books.get(a), r = await io.get(`/api/picture-notes/${enc(a)}${had ? `?v=${enc(had.v)}` : ''}`), now = books.get(a);
  if (r.same || (now && now.asked > mine)) return of(a); // an older answer that came late
  books.set(a, { v: r.v, asked: mine, notes: r.notes.map((n) => ({ ...n, before: io.url(r.viewPort, n.before), after: io.url(r.viewPort, n.after) })) });
  for (const f of ears) f(a); return of(a);
}
const about = async (a, pic) => { const r = await io.get(`/api/picture-notes/${enc(a)}?picture=${enc(pic)}`); return r.picture && { ...r.picture, src: io.url(r.viewPort, r.picture.src) }; };

export const word = (n) => ({ sent: n.thread.some((t) => t.from === 'owner') ? 'Sent again' : 'Sent', working: 'Being worked on', changed: 'Changed, have a look', closed: 'Closed' })[n.state];
/* The one that says most: what waits for the owner, then what somebody is at. */
export const first = (l) => ['changed', 'working', 'sent'].map((s) => l.findLast((n) => n.state === s)).find(Boolean) || null;

/* ════ Half-written words, on this device ════ */
const spare = new Map(), KEEP = 'atelier-note:';
const kept = (k) => { try { const t = localStorage.getItem(KEEP + k); if (t) return JSON.parse(t); } catch { /* private window: this tab remembers */ } return spare.get(k) || null; };
function keep(k, x) { if (x) spare.set(k, x); else spare.delete(k); try { if (x) localStorage.setItem(KEEP + k, JSON.stringify(x)); else localStorage.removeItem(KEEP + k); } catch { /* as above */ } }

/* ════ Spots ════ All in fractions of the picture. */
/* From one corner to the other, or, when the finger hardly moved, a small box around the point. w, h: the picture as shown, in px. */
export function boxOf(a, b, w, h) {
  const far = Math.hypot((b.x - a.x) * w, (b.y - a.y) * h) > 10, side = clamp(Math.min(w, h) * 0.09, 24, 72);
  if (!far) { const bw = Math.min(1, side / w), bh = Math.min(1, side / h); return { x: clamp(a.x - bw / 2, 0, 1 - bw), y: clamp(a.y - bh / 2, 0, 1 - bh), w: bw, h: bh }; }
  const [x0, x1] = [a.x, b.x].map((v) => clamp(v, 0, 1)).sort((p, q) => p - q), [y0, y1] = [a.y, b.y].map((v) => clamp(v, 0, 1)).sort((p, q) => p - q), bw = Math.min(1, Math.max(x1 - x0, 8 / w)), bh = Math.min(1, Math.max(y1 - y0, 8 / h));
  return { x: Math.min(x0, 1 - bw), y: Math.min(y0, 1 - bh), w: bw, h: bh };
}
/* How a picture of n.w by n.h lies in a frame of f.w by f.h so that the spot is seen large with some of what is around it.
   Never past the picture's edge where it could fill the frame. The same spot and size give the same crop, so before and
   after can be laid over each other. */
export function crop(spot, n, f) {
  const rw = Math.min(1, Math.max(spot.w * 1.7, 0.3)) * n.w, rh = Math.min(1, Math.max(spot.h * 1.7, 0.2)) * n.h, k = Math.min(f.w / rw, f.h / rh, 3), W = n.w * k, H = n.h * k;
  const at = (mid, all, room) => (all <= room ? (room - all) / 2 : clamp(room / 2 - mid * all, room - all, 0));
  return { x: at(spot.x + spot.w / 2, W, f.w), y: at(spot.y + spot.h / 2, H, f.h), w: W, h: H };
}

/* ════ Over an opened picture ════
   box: the viewer's element. zoom: Zoom. list: [{ a, pic, title }], pic being the picture's id on its project's map, or ''.
   note: the note to open at once. */
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null && k !== '') e.append(k); return e; };
const button = (cls, text, f) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = f; return b; };
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
const offline = (e) => !e.status && /fetch|network|load failed|timed? ?out/i.test(`${e.name} ${e.message}`);
const LOST = 'Couldn’t reach Atelier. Your words are kept here: send them again when you’re connected.';
const day = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const lay = (e, s) => { for (const [k, v] of [['left', s.x], ['top', s.y], ['width', s.w], ['height', s.h]]) e.style[k] = `${v * 100}%`; };

/* Before and after of a changed note, side by side; while the button is held, the second place shows the first picture
   too, so the eye sees what moved. It lies over an opened picture (below) and in the Inbox (app.js), whose pictures also
   open whole: onOpen('before' | 'after', button).
   The marked box says "this is the same place", which holds only while both pictures have the same shape. A new one of
   another shape, or one with nothing left to hold it against, is shown whole and without the box; so neither shows
   until both are here. */
export const sameShape = (a, b) => Math.abs((a.w / a.h) / (b.w / b.h) - 1) < 0.01;
export function compare(onOpen = null) {
  const fig = (name) => { const f = el('div', 'pn-frame'), c = el('figcaption', '', name); return { f, c, e: el('figure', '', c, f) }; }, a = fig('Before'), b = fig('After'), size = new Map(); let n = null, whole = false, keyed = '';
  const hold = button('btn btn-secondary pn-hold', 'Hold to see before', null), all = button('btn btn-ghost', 'Whole picture', () => { whole = !whole; put(all, whole ? 'Just the spot' : 'Whole picture'); fitAll(); }), other = el('p', 'pn-other', 'The new picture has another shape, so you see both whole.');
  const pair = el('div', 'pn-pair', a.e, b.e, el('div', 'pn-tools', hold, all, other)); other.hidden = true;
  const press = (e) => e.key === ' ' || e.key === 'Enter', flip = (x) => { b.f.classList.toggle('is-before', x); hold.classList.toggle('is-active', x); put(b.c, x ? 'Before' : 'After'); };
  hold.onpointerdown = (e) => { if (e.button) return; try { hold.setPointerCapture(e.pointerId); } catch { /* already lifted */ } flip(true); }; hold.onpointerup = hold.onpointercancel = hold.onblur = () => flip(false); hold.oncontextmenu = (e) => e.preventDefault();
  hold.onkeydown = (e) => { if (press(e)) { e.preventDefault(); if (!e.repeat) flip(true); } }; hold.onkeyup = (e) => { if (press(e)) flip(false); };
  const contain = (s, w, h) => { const k = Math.min(w / s.w, h / s.h), W = s.w * k, H = s.h * k; return { x: (w - W) / 2, y: (h - H) / 2, w: W, h: H }; };
  const set = (e, x, y, w, h) => { for (const [k, v] of [['left', x], ['top', y], ['width', w], ['height', h]]) e.style[k] = `${v}px`; };
  const fitAll = () => {
    if (!n) return; const [p, q] = [n.before, n.after].map((src) => (src ? size.get(src) : null)); pair.classList.toggle('is-wait', p === undefined || q === undefined);
    const differ = !!p && !!q && !sameShape(p, q), alone = !p && !!q; all.hidden = differ || alone; other.hidden = !differ;
    for (const { f } of [a, b]) for (const pic of f.querySelectorAll('.pn-pic')) {
      const s = size.get(pic.dataset.src), w = f.clientWidth, h = f.clientHeight; if (!s || !w || !h) continue;
      const c = whole || differ || alone ? contain(s, w, h) : crop(n.spot, s, { w, h }), [img, ring] = pic.children; set(img, c.x, c.y, c.w, c.h); ring.hidden = (differ || alone) && pic.dataset.src === n.after; set(ring, c.x + n.spot.x * c.w, c.y + n.spot.y * c.h, n.spot.w * c.w, n.spot.h * c.h);
    }
  };
  const picture = (src, name, cls) => {
    const p = el('div', `pn-pic ${cls}`), img = el('img'); p.dataset.src = src || ''; img.setAttribute('alt', name); img.setAttribute('draggable', 'false'); p.append(img, el('span', 'pn-ring'));
    const lost = () => { p.className = `pn-pic ${cls} is-lost`; }; img.onload = () => { size.set(src, { w: img.naturalWidth, h: img.naturalHeight }); fitAll(); }; img.onerror = () => { lost(); size.set(src, null); fitAll(); };
    if (src) img.src = src; else lost(); return p;
  };
  const opens = (which, src) => { if (!onOpen || !src) return null; const o = button('pn-open', '', () => onOpen(which, o)); o.dataset.which = which; o.setAttribute('aria-label', `The whole picture ${which}. Open large`); return o; };
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitAll).observe(a.f);
  return { fitAll, flip, hold, e: pair, show(x) {
    n = x; const k = `${x.before}|${x.after}`; if (k !== keyed) {
      keyed = k; size.clear(); a.f.replaceChildren(...[picture(x.before, 'The marked spot before', 'is-a'), opens('before', x.before)].filter(Boolean));
      b.f.replaceChildren(...[picture(x.after, 'The marked spot after', 'is-b'), picture(x.before, '', 'is-a'), opens('after', x.after)].filter(Boolean));
    } fitAll();
  } };
}

export function over({ box, zoom, list, i, note = '' }) {
  /* mode: see, write (marking and writing are one: either may come first) or note (an earlier note, opened). */
  let mode = 'see', at = i, item = list[i], can = null, info = null, draft = null, shown = null, rect = null, from = null, was = null, sending = false, unsure = 0, wait = 0, direct = !!note, over_ = false;
  const on = el('div', 'pn-on'), spot = el('button', 'pn-spot'), go = button('pn-go', '', () => begin()), live = el('span', 'sr-only'), card = el('section', 'pn-card'), look = el('section', 'pn-look');
  spot.type = 'button'; go.setAttribute('data-own', ''); live.setAttribute('aria-live', 'polite'); for (const e of [card, look]) { e.setAttribute('data-own', ''); e.hidden = true; e.tabIndex = -1; } go.hidden = true; on.hidden = true;
  box.append(on, go, card, look, live);
  const say = (t) => { live.textContent = t; }, mine = () => of(item.a), key = () => `${item.a}/${item.pic}`;

  // ---------- the layer's place in the viewer ----------
  const layer = {
    get busy() { return mode !== 'see'; }, mark: null,
    place(r) { rect = r; for (const [k, v] of [['left', r.x], ['top', r.y], ['width', r.w], ['height', r.h]]) on.style[k] = `${v}px`; on.hidden = false; },
    step(n) { if (n === at) return; at = n; item = list[n]; on.hidden = true; arrive(); },
    key(e) { return keys(e); },
    end() { over_ = true; clearInterval(timer); stop(); sizes?.disconnect(); window.visualViewport?.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('scroll', fit); box.removeEventListener('mousedown', held); for (const n of ['--pn-kb', '--pn-top']) box.style.removeProperty(n); box.removeAttribute('data-notes'); },
  };
  const pen = {
    start(p) { was = draft.spot; from = p.x < -0.02 || p.y < -0.02 || p.x > 1.02 || p.y > 1.02 ? null : p; },
    move(p) { if (!from) return; const b = boxOf(from, p, rect.w, rect.h); if (Math.hypot((p.x - from.x) * rect.w, (p.y - from.y) * rect.h) > 10) { draft.spot = b; drawSpot(); } },
    end(ok) { if (!from) return; const p = from; from = null; if (!ok) { draft.spot = was; return drawSpot(); } if (draft.spot === was) draft.spot = boxOf(p, p, rect.w, rect.h); save(); drawSpot(); write(); $('textarea', card)?.focus({ preventScroll: true }); },
    cancel() { if (!from) return; from = null; draft.spot = was; drawSpot(); },
  };
  const $ = (s, e = box) => e.querySelector(s);

  // ---------- a picture comes on screen ----------
  function arrive() {
    can = info = shown = null; from = null; unsure = 0; draft = item.pic ? kept(key()) : null; set('see'); pins(); face();
    if (!item.pic || !item.a) return; const it = item;
    about(it.a, it.pic).then((p) => { if (!over_ && item === it) { can = p; face(); pins(); } }, () => { /* an older server, or no connection: it is a picture as before */ });
    load(it.a).catch(() => {});
  }
  function set(m) {
    mode = m; layer.mark = m === 'write' ? pen : null; card.hidden = m !== 'write' && !(m === 'note' && !shown?.after); look.hidden = m !== 'note' || !shown?.after; box.setAttribute('data-notes', m);
    const row = $('.zm-row'); if (row) row.hidden = m !== 'see'; face(); drawSpot(); pins(); fit(); zoom.wake();
  }
  function face() { go.hidden = mode !== 'see' || !can; put(go, draft ? 'Go on with your note' : 'Mark a spot'); }

  // ---------- the notes on it ----------
  let drawn = '';
  function pins() {
    const l = mode === 'see' && item.pic ? mine().filter((n) => n.picture === item.pic && n.state !== 'closed') : [], half = mode === 'see' && can && draft?.spot, k = JSON.stringify([l.map((n) => [n.id, n.version]), half]); if (k === drawn) return; drawn = k;
    const one = (s, state, text, f) => { const chip = el('span', 'pn-chip', state === 'changed' ? red(text) : text), b = el('button', `pn-pin is-${state}${s.y + s.h > 0.88 ? ' is-low' : ''}${s.x > 0.6 ? ' is-right' : ''}`, chip); b.type = 'button'; b.setAttribute('data-own', ''); b.onclick = f; lay(b, s); return b; };
    const focus = document.activeElement?.dataset?.note; on.replaceChildren(...l.map((n) => { const b = one(n.spot, n.state, word(n), () => openNote(n)); b.dataset.note = n.id; b.setAttribute('aria-label', `Your note: ${n.text}. ${word(n)}`); return b; }), ...(half ? [one(half, 'half', 'Not sent yet', () => begin())] : []), spot);
    if (focus) [...on.children].find((b) => b.dataset.note === focus)?.focus({ preventScroll: true });
  }
  const red = (text) => { const r = el('span', 'pm-ar-red', text); r.dataset.n = text; return r; };
  function drawSpot() { spot.hidden = mode !== 'write' || !draft?.spot; if (spot.hidden) return; lay(spot, draft.spot); spot.setAttribute('aria-label', 'The marked spot. Arrow keys move it, with Shift they size it'); }

  // ---------- marking and writing ----------
  /* The version on screen is the one whose `seen` is held, or nothing starts. */
  async function pinned() {
    for (let n = 0; n < 2; n++) { const it = item, p = await about(it.a, it.pic); if (over_ || item !== it) return undefined; if (!p) return null; const ok = await zoom.put(p.src); if (over_ || item !== it) return undefined; if (ok) return p; }
    return null;
  }
  async function begin() {
    if (go.getAttribute('aria-busy')) return; go.setAttribute('aria-busy', 'true'); let p, sorry = '';
    try { p = await pinned(); } catch { sorry = 'Couldn’t reach Atelier, so nothing can be marked right now. Try again in a moment.'; } finally { go.removeAttribute('aria-busy'); }
    if (p === undefined && !sorry) return; if (!p) { put(go, sorry ? 'Can’t reach Atelier. Try again' : 'This picture can’t be marked now'); return say(sorry || 'This picture can’t be marked right now.'); }
    info = p; const old = draft?.seen && draft.seen !== p.seen; draft ||= { spot: null, text: '' }; draft.seen = p.seen; write(old ? NEWER : '', true); set('write'); (draft.spot && matchMedia('(hover: hover)').matches ? $('textarea', card) : card).focus({ preventScroll: true }); say(draft.spot ? 'Your note, as you left it' : 'Tap the spot, or drag a box around it. With the keyboard, use the arrow keys.');
  }
  const NEWER = 'This picture was replaced since you marked it. This is the new one. Your words and your spot are kept: move the spot if it is elsewhere now, then send.';
  const save = () => { const { spot: s, text, seen } = draft; keep(key(), s || text.trim() ? { spot: s, text, seen } : null); };
  /* Drawn once per start: news never touches the box being written in. */
  function write(msg, anew) {
    if (anew) {
      const ta = area('What should change here?', draft.text, () => { draft.text = ta.value; unsure = 0; save(); ready(); });
      const h = el('h2', 'pn-h'), hint = el('p', 'pn-hint'), m = el('p', 'pn-msg'), send_ = button('btn btn-primary', 'Send', send); m.setAttribute('role', 'status'); card.setAttribute('aria-label', 'Your note on this picture');
      card.replaceChildren(h, hint, el('div', 'pn-ta', ta), m, el('div', 'pn-acts', button('btn btn-ghost', 'Throw away', drop), send_));
    }
    put($('.pn-h', card), draft.spot ? 'What should change here?' : 'Tap the spot, or drag a box around it'); put($('.pn-hint', card), draft.spot ? 'Tap or drag again to move the spot.' : 'Then write what should change.'); if (msg !== undefined) put($('.pn-msg', card), msg); ready();
  }
  const ready = () => { const b = $('.btn-primary', card); b.setAttribute('aria-disabled', String(sending || !draft.spot || !draft.text.trim())); if (sending) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); };
  function area(name, text, f) { const t = el('textarea', 'input'); t.rows = 3; t.value = text; t.setAttribute('maxlength', MOST); t.setAttribute('aria-label', name); t.setAttribute('placeholder', name); t.addEventListener('input', f); return t; }
  function drop() { if (sending) return; keep(key(), null); draft = null; back(); say('Thrown away'); }
  async function send() {
    if (sending) return; const it = item, d = draft, { seen, area: where } = info; if (!d.spot) return write('Mark the spot on the picture first.'); if (!d.text.trim()) return write('Write what should change, then send.');
    sending = true; write(''); let msg = null, said = null; const s = d.spot;
    try {
      // The last try may have arrived although its answer didn't: then it is there already.
      if (unsure) { const l = await load(it.a); if (l.some((n) => n.picture === it.pic && n.text === d.text.trim() && Date.parse(n.at) >= unsure - 5000 && ['x', 'y', 'w', 'h'].every((k) => Math.abs(n.spot[k] - s[k]) < 0.001))) said = 1; }
      if (!said) { unsure ||= Date.now(); await io.post({ action: 'picture-note', project: it.a, area: where, picture: it.pic, spot: { x: s.x, y: s.y, w: s.w, h: s.h }, text: d.text, seen }); said = 1; }
    } catch (e) { if (offline(e)) msg = LOST; else { unsure = 0; msg = e.message; if (e.code === 'changed') msg = null; } }
    sending = false; if (said) { keep(`${it.a}/${it.pic}`, null); unsure = 0; await load(it.a).catch(() => {}); if (over_ || item !== it) return; draft = null; back(); return say('Sent to the lead'); }
    if (over_ || item !== it || mode !== 'write') return; if (msg) return write(msg);
    try { const p = await pinned(); if (p === undefined) return; if (p) { info = p; draft.seen = p.seen; save(); write(NEWER); } else write('This picture isn’t there any more, so the note wasn’t sent. Your words are kept here.'); } catch { write(LOST); }
  }

  // ---------- an earlier note, opened ----------
  /* Without a changed picture it is a card beside the spot; with one it is before and after over the whole window. */
  let pair = null, answer = null;
  function openNote(n) { shown = n; answer = kept(`${item.a}/${n.id}`)?.text ?? null; pair = null; look.textContent = card.textContent = ''; set('note'); drawNote(); (n.after ? look : card).focus({ preventScroll: true }); say(`${word(n)}. ${n.text}`); }
  function drawNote(msg = '') {
    const n = shown, host = n.after ? look : card; host.setAttribute('aria-label', 'Your note on this picture'); let side = $('.pn-side', host);
    if (!side) { const m = el('p', 'pn-msg'); m.setAttribute('role', 'status'); side = el('div', 'pn-side', el('p', 'pn-state'), el('div', 'pn-told'), m, el('div', 'pn-do')); if (n.after) { pair = compare(); host.replaceChildren(pair.e, side); } else host.replaceChildren(side); }
    const st = $('.pn-state', side); st.className = `pn-state is-${n.state}`; st.replaceChildren(n.state === 'changed' ? red(word(n)) : word(n));
    $('.pn-told', side).replaceChildren(told('You', n.at, n.text), ...n.thread.map((t) => told(t.from === 'owner' ? 'You' : 'The lead', t.at, t.text))); put($('.pn-msg', side), msg); pair?.show(n); doing(side);
  }
  const told = (who, t, text) => el('div', 'pn-line', el('small', '', `${who}, ${day(t)}`), el('p', '', text));
  function doing(side = $('.pn-side', shown.after ? look : card)) {
    const n = shown, d = $('.pn-do', side), k = `${n.state} ${answer !== null}`; if (d.dataset.k !== k) {
      d.dataset.k = k; const acts = (...l) => el('div', 'pn-acts', direct ? null : answer === null ? button('btn btn-ghost', 'Back', back) : null, ...l), close = (t, cls = 'btn-secondary') => button(`btn ${cls}`, t, () => decide('picture-note-close'));
      if (n.state === 'changed' && answer !== null) { const ta = area('What is still wrong?', answer, () => { answer = ta.value; keep(`${item.a}/${n.id}`, { text: answer }); busy(); }); d.replaceChildren(el('div', 'pn-ta', ta), acts(button('btn btn-ghost', 'Back', () => { answer = null; keep(`${item.a}/${n.id}`, null); doing(); $('.btn', d).focus({ preventScroll: true }); }), button('btn btn-primary', 'Send', () => decide('picture-note-again')))); }
      else if (n.state === 'changed') d.replaceChildren(acts(button('btn btn-secondary', 'Not yet', () => { answer = ''; doing(); $('textarea', d).focus({ preventScroll: true }); }), close('Close the note', 'btn-primary'))); else d.replaceChildren(n.state === 'closed' ? acts() : acts(close('Take the note back')));
    } busy();
  }
  const busy = () => { for (const b of (shown.after ? look : card).querySelectorAll('.pn-do .btn')) b.setAttribute('aria-disabled', String(sending || (b.textContent === 'Send' && !answer?.trim()))); };
  async function decide(action) {
    if (sending || performance.now() < wait) return; const it = item, n = shown, text = answer; if (action === 'picture-note-again' && !text?.trim()) return put($('.pn-msg', look), 'Write what is still wrong, then send.');
    sending = true; busy(); let msg = '', done = false;
    try { await io.post({ action, project: it.a, id: n.id, version: n.version, ...(action === 'picture-note-again' && { text }) }); done = true; } catch (e) { msg = offline(e) ? LOST : e.code === 'gone' ? 'This note was already closed, so nothing was done.' : e.code === 'changed' ? 'This changed since you opened it, so nothing was done. This is how it is now.' : e.message; }
    if (done) keep(`${it.a}/${n.id}`, null); await load(it.a).catch(() => {}); sending = false; if (over_ || item !== it || shown?.id !== n.id) return;
    if (done) { say(action === 'picture-note-again' ? 'Sent to the lead again' : 'Closed'); return direct ? zoom.close() : back(); } const now = mine().find((x) => x.id === n.id); if (now && now.version !== n.version) renew(now, msg); else drawNote(msg);
  }
  /* The note as it is now, in place of the one on screen. */
  function renew(n, msg) { const other = !!n.after !== !!shown.after; shown = n; wait = performance.now() + HOLD; if (other) { look.textContent = card.textContent = ''; pair = null; set('note'); } drawNote(msg); }

  // ---------- one step back ----------
  function back() { draft = item.pic ? kept(key()) : null; shown = null; pair = null; set('see'); (go.hidden ? box : go).focus({ preventScroll: true }); }
  function keys(e) {
    const t = e.target, k = e.key, typing = t.tagName === 'TEXTAREA'; if (mode === 'see' || e.isComposing) return mode !== 'see';
    if (k === 'Escape') { if (mode === 'note' && direct) return false; e.preventDefault(); back(); return true; } if (k === 'Tab') return false;
    if (typing) { if (k === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (mode === 'write') send(); else decide('picture-note-again'); } return true; }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (way && mode === 'write' && !sending) { e.preventDefault(); const s = draft.spot || boxOf({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, rect.w, rect.h), [dx, dy] = way.map((v) => v * 0.02); draft.spot = !draft.spot ? s : e.shiftKey ? { ...s, w: clamp(s.w + dx, 0.02, 1 - s.x), h: clamp(s.h + dy, 0.02, 1 - s.y) } : { ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) }; save(); drawSpot(); write(); say(`${Math.round((draft.spot.x + draft.spot.w / 2) * 100)}% from the left, ${Math.round((draft.spot.y + draft.spot.h / 2) * 100)}% from the top`); return true; }
    if (pair && t === pair.hold && (k === ' ' || k === 'Enter')) { e.preventDefault(); if (!e.repeat) pair.flip(true); return true; }
    return !(shown?.after ? false : ['+', '=', '-', '_', '0'].includes(k));
  }

  // ---------- room: the box above the keyboard, the picture in what is left ----------
  function fit() {
    if (over_) return; const v = window.visualViewport, r = box.getBoundingClientRect(), top = Math.max(0, Math.round(v?.offsetTop || 0)), kb = v ? Math.max(0, Math.round(r.height - v.height - v.offsetTop)) : 0;
    box.style.setProperty('--pn-kb', `${kb}px`); box.style.setProperty('--pn-top', `${top}px`); let room = { top: 0, right: 0, bottom: 0 };
    if (!card.hidden) { const c = card.getBoundingClientRect(); room = c.left - r.left > r.width / 3 ? { top, right: Math.round(r.right - c.left), bottom: kb } : { top, right: 0, bottom: Math.round(r.bottom - c.top) }; } zoom.room(room); pair?.fitAll();
  }
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit()) : null; sizes?.observe(card); sizes?.observe(box);
  window.visualViewport?.addEventListener('resize', fit); window.visualViewport?.addEventListener('scroll', fit);
  /* A press on the picture mustn't take the keyboard away from the words: it would drop, and everything would move. */
  const held = (e) => { if (mode === 'write' && !e.target.closest?.('[data-own], .zm-x')) e.preventDefault(); }; box.addEventListener('mousedown', held);

  // ---------- news ----------
  const stop = watch((a) => {
    if (over_ || a !== item.a) return; pins(); if (mode !== 'note' || sending) return; const n = mine().find((x) => x.id === shown.id); if (!n || n.version === shown.version) { if (n) { shown = n; pair?.show(n); } return; }
    renew(n, n.state === 'changed' ? 'A newer change came in. You’re looking at it now.' : ''); say(word(n));
  }), timer = setInterval(() => { if (item.a && item.pic && !document.hidden) load(item.a).catch(() => {}); }, EVERY);

  zoom.lay(layer); arrive();
  if (note) { const see = () => { const n = mine().find((x) => x.id === note); if (n) openNote(n); return !!n; }; if (!see()) load(item.a).then(() => over_ || see(), () => {}); }
  return layer;
}
