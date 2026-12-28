// A picture or video over the whole window, and nothing else on it (atelier/briefs/r8-full-screen.md, C-54).
//
// Why it exists: seeing one of the lead's pictures at full size meant another window on the PC, "just an extra step",
// and it couldn't be zoomed. The owner judges skin, hair edges and sleeves in these, so it always shows the original file.
//
// How it holds together:
//   - it owns every wheel, touch and key while it is open. The phone's own zoom stays blocked (index.html, phone.css);
//     the pinch here only ever moves the picture;
//   - it is drawn once per picture. News and refreshes don't come in here, so they can't restart a video or the zoom;
//   - a place is { k, x, y }: shown pixels per real pixel, and how far the picture's middle is from the window's.
//     The picture always covers the area it had when it fitted, so it can't be lost, and zooming in around a point
//     never has to give way to that rule.
// What lies over the picture (a spot marked on it, C-66) is map/notes.js. It gets a layer: { place(rect), busy, mark, key(e),
// step(i), end() }. The hands stay here: while it has a mark, one finger draws and two still zoom. Anything in it that is
// pressed or typed in carries data-own, and is left alone.
// Talk (below) opens and closes it: the browser's Back, what lies behind, and where the focus returns are its part.
const Zoom = (() => {
  const REST_MS = 2500, MAX = 4, PULL = 90;
  const root = () => document.documentElement, calm = () => root().dataset.motion === 'reduce';
  const between = (n, low, high) => Math.min(high, Math.max(low, n));
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let z = null, muted = false;

  const btn = (act, icon, label, key = '') => `<button type="button" class="zm-b" data-zm="${act}" aria-label="${label}" title="${label}${key ? ` (${key})` : ''}">${I(icon)}</button>`;
  // list: [{ src, title, video, talk, cap }]; cap: its title and place in the list are written over the controls. from: where the picture is on the page now; at: seconds into a video.
  function open(box, list, i, { from = null, at = 0, onStep, onClose, onTalk, onFail }) {
    z = { box, list, i: -1, el: null, n: null, fit: 1, v: { k: 1, x: 0, y: 0, p: 0 }, to: { k: 1, x: 0, y: 0, p: 0 }, pts: new Map(), from, onStep, onClose, onTalk, onFail };
    box.classList.add('is-zoom');
    box.innerHTML = `<div class="zm-bg"></div><div class="zm-st"></div><p class="zm-note" role="status" hidden></p><span class="sr-only" aria-live="polite" data-say></span>
      <div class="zm-row" role="group" aria-label="Picture controls"><p class="zm-cap" aria-hidden="true" hidden><span></span><span class="num"></span></p><div class="zm-v" hidden>${btn('play', 'pause', 'Pause', 'Space')}<input type="range" min="0" max="0" step="0.01" value="0" aria-label="Place in the video"><span class="zm-t"></span>${btn('sound', 'sound', 'Sound off')}</div>
      <div class="zm-z">${list.length > 1 ? btn('prev', 'chevron-left', 'Previous', 'Left arrow') + btn('next', 'chevron-right', 'Next', 'Right arrow') : ''}${btn('out', 'minus', 'Zoom out', '-')}<button type="button" class="zm-b zm-k" data-zm="fit" title="Fit to the window (0)"></button>${btn('in', 'plus', 'Zoom in', '+')}${btn('talk', 'talk', 'Talk about this')}</div></div>
      <div class="zm-x">${btn('close', 'x', 'Close', 'Esc')}</div>`;
    const seek = $('input');
    seek.addEventListener('input', () => { if (z.el?.duration) { z.el.currentTime = Number(seek.value); time(); } });
    show(i, at);
    wake();
  }
  const $ = sel => z.box.querySelector(sel);
  // Called by Talk when it goes: a video taken off the page would go on being heard.
  function end() {
    if (!z) return;
    z.lay?.end();
    clearTimeout(z.timer); clearTimeout(z.slow); cancelAnimationFrame(z.raf);
    for (const el of [z.el, z.next]) if (el?.tagName === 'VIDEO') el.pause();
    z.box.classList.remove('is-zoom');
    z.box.removeAttribute('data-rest');
    z.box.innerHTML = '';
    z = null;
  }

  // ---------- what is on it ----------
  // The one before stays until the new one can be drawn, so a before and an after swap without a blank between them.
  function show(i, at = 0, done = null) {
    const x = z.list[i], el = document.createElement(x.video ? 'video' : 'img');
    if (z.next && z.next !== z.el) { if (z.next.tagName === 'VIDEO') z.next.pause(); z.next.remove(); }
    if (z.el?.tagName === 'VIDEO') z.el.pause();
    z.i = i; z.next = el; z.done = done;
    el.classList.add('zm-it');
    el.setAttribute('data-stage', '');
    el.setAttribute('draggable', 'false');
    el.style.visibility = 'hidden';
    z.box.setAttribute('aria-label', x.title);
    const cap = $('.zm-cap');
    cap.hidden = !x.cap;
    cap.children[0].textContent = x.title; cap.children[1].textContent = z.list.length > 1 ? `${i + 1} of ${z.list.length}` : '';
    if (z.list.length > 1) $('[data-say]').textContent = `${x.title}, ${i + 1} of ${z.list.length}`;
    note('');
    clearTimeout(z.slow);
    z.slow = setTimeout(() => { if (z?.next === el && z.el !== el) note('Loading…'); }, 400);
    // Its link may have run out while the page stood open: Talk asks for a new one. The same link again means it is gone.
    const fail = async () => {
      if (z?.next !== el) return;
      const src = await z.onFail?.(i);
      if (z?.next !== el) return;
      if (src && src !== x.src) { x.src = src; return show(i, el.currentTime || at, done); }
      clearTimeout(z.slow); // or it would write "Loading…" over the words below
      z.el?.remove(); el.remove(); z.el = z.n = null;
      note('This can’t be shown right now. Close it and open it again.');
      face();
    };
    el.addEventListener('error', fail);
    if (x.video) {
      el.setAttribute('playsinline', ''); el.setAttribute('aria-label', x.title); el.setAttribute('preload', 'auto');
      el.muted = muted;
      el.addEventListener('loadedmetadata', () => { if (at) el.currentTime = at; ready(el); });
      for (const t of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange']) el.addEventListener(t, () => { if (z?.el === el) time(); });
    } else {
      el.setAttribute('alt', x.title); el.setAttribute('decoding', 'sync');
      el.addEventListener('load', () => ready(el));
    }
    $('.zm-st').append(el);
    el.src = x.src;
    if (x.video) el.play()?.catch?.(() => { /* the browser wants another press: the play button is there */ });
    else if (el.complete && el.naturalWidth) ready(el);
    face();
    z.onStep?.(i);
    z.lay?.step(i);
  }
  // The same place in the list, from another address: a newer version of the picture. false: it can't be shown.
  function put(src) {
    const mine = z, i = z?.i, t = document.createElement('img');
    if (!z) return Promise.resolve(false);
    if (z.el?.src === src) return Promise.resolve(true);
    return new Promise(ok => {
      t.onerror = () => ok(false);
      t.onload = () => { if (z !== mine || z.i !== i) return ok(false); z.list[i].src = src; show(i, 0, () => ok(true)); };
      t.src = src;
    });
  }
  function ready(el) {
    if (!z || z.next !== el || z.el === el) return;
    const old = z.n && { w: z.n.w * z.to.k, x: z.to.x, y: z.to.y, r: z.n.w / z.n.h, moved: !fits() };
    clearTimeout(z.slow); note('');
    z.el?.remove();
    // A drawing without a size of its own (an SVG) is given one.
    z.el = el; z.n = { w: el.videoWidth || el.naturalWidth || 1200, h: el.videoHeight || el.naturalHeight || 900 };
    cancelAnimationFrame(z.raf);
    measure();
    // The same shape as the one before: it takes exactly its place, so one detail can be compared.
    const same = old?.moved && Math.abs(old.r / (z.n.w / z.n.h) - 1) < 0.01;
    z.v = z.to = same ? hold({ k: Math.max(z.fit, old.w / z.n.w), x: old.x, y: old.y, p: 0 }) : { k: z.fit, x: 0, y: 0, p: 0 };
    el.style.visibility = '';
    const f = z.from; z.from = null;
    // It grows out of where it was on the page. Taking hold of it on the way works: it is the picture itself that moves.
    if (f?.width && !calm()) { z.v = { k: Math.max(f.width / z.n.w, 0.01), x: f.left + f.width / 2 - z.W / 2, y: f.top + f.height / 2 - z.T - z.H / 2, p: 0 }; paint(); move(z.to, 260); } else paint();
    face(); time();
    const done = z.done; z.done = null; done?.();
    for (const j of [z.i + 1, z.i - 1]) { const n = z.list[j]; if (n && !n.video && !n.warm) { n.warm = document.createElement('img'); n.warm.src = n.src; } }
  }
  const note = words => { const n = $('.zm-note'); n.textContent = words; n.hidden = !words; };
  const step = by => { const i = z.i + by; if (z.list[i]) show(i); };

  // ---------- where it is ----------
  function measure() {
    const r = z.box.getBoundingClientRect();
    // Less what lies over its edges: the box a note is written in, and the phone's keyboard under it.
    const { top = 0, right = 0, bottom = 0 } = z.room || {};
    z.T = top; z.W = Math.max(80, (r.width || innerWidth) - right); z.H = Math.max(80, (r.height || innerHeight) - top - bottom);
    // The whole window, but a small picture isn't blown up into a blur: from there on, zooming is up to you.
    z.fit = Math.min(z.W / z.n.w, z.H / z.n.h, 2);
    z.max = Math.max(MAX, z.fit * MAX);
    Object.assign(z.el.style, { width: `${z.n.w * z.fit}px`, height: `${z.n.h * z.fit}px` });
  }
  const fits = () => !z.n || z.to.k <= z.fit * 1.001;
  function hold(v) {
    const mx = Math.max(0, z.n.w * (v.k - z.fit) / 2), my = Math.max(0, z.n.h * (v.k - z.fit) / 2);
    return { ...v, x: between(v.x, -mx, mx), y: between(v.y, -my, my) };
  }
  function paint() {
    const { k, x, y, p } = z.v;
    z.el.style.transform = `translate(${z.W / 2 + x - z.n.w * k / 2}px, ${z.T + z.H / 2 + y + p - z.n.h * k / 2}px) scale(${k / z.fit})`;
    z.lay?.place({ x: z.W / 2 + x - z.n.w * k / 2, y: z.T + z.H / 2 + y + p - z.n.h * k / 2, w: z.n.w * k, h: z.n.h * k });
    $('.zm-bg').style.opacity = String(1 - Math.min(p, 400) / 500);
  }
  function move(to, ms = 0) {
    cancelAnimationFrame(z.raf);
    z.to = to;
    face();
    if (!ms || calm()) { z.v = to; return paint(); }
    const a = z.v; let t0 = 0;
    const go = now => {
      if (!z) return;
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
      // All in the same proportion, so the point it zooms around stands still on the way too.
      z.v = t === 1 ? to : { k: a.k + (to.k - a.k) * e, x: a.x + (to.x - a.x) * e, y: a.y + (to.y - a.y) * e, p: a.p + (to.p - a.p) * e };
      paint();
      if (t < 1) z.raf = requestAnimationFrame(go);
    };
    z.raf = requestAnimationFrame(go);
  }
  // The point at (px, py), measured from the window's middle, stays under the pointer.
  function zoom(k, px = 0, py = 0, ms = 0) {
    if (!z.n) return;
    const a = z.to, to = between(k, z.fit, Math.max(z.max, a.k)), r = to / a.k;
    move(hold({ k: to, x: px - (px - a.x) * r, y: py - (py - a.y) * r, p: 0 }), ms);
  }
  const near = () => between(1, z.fit * 2.5, z.fit * MAX); // the close-up: real size where that is a sensible step
  function face() {
    if (!z) return;
    const set = (act, off) => $(`[data-zm="${act}"]`)?.setAttribute('aria-disabled', String(!!off));
    const pc = z.n ? `${Math.round(z.to.k * 100)}%` : '–', b = $('[data-zm="fit"]');
    if (b.textContent !== pc) { b.textContent = pc; b.setAttribute('aria-label', `Zoom ${pc}. Fit to the window`); }
    set('out', fits()); set('fit', fits()); set('in', !z.n || z.to.k >= z.max * 0.999);
    set('prev', !z.list[z.i - 1]); set('next', !z.list[z.i + 1]);
    $('[data-zm="talk"]').hidden = !z.list[z.i].talk;
    $('.zm-v').hidden = !z.list[z.i].video;
    z.box.toggleAttribute('data-near', !fits());
  }
  function time() {
    const v = z?.el;
    if (v?.tagName !== 'VIDEO') return;
    const s = $('input'), all = Number.isFinite(v.duration) ? v.duration : 0, on = v.currentTime || 0;
    const say = (act, icon, label, key) => { const b = $(`[data-zm="${act}"]`); if (b.getAttribute('aria-label') === label) return; b.setAttribute('aria-label', label); b.setAttribute('title', label + key); b.innerHTML = I(icon); };
    say('play', v.paused ? 'play' : 'pause', v.paused ? 'Play' : 'Pause', ' (Space)');
    say('sound', v.muted ? 'muted' : 'sound', v.muted ? 'Sound on' : 'Sound off', '');
    s.max = String(all); s.value = String(on);
    s.setAttribute('aria-valuetext', `${clock(on)} of ${clock(all)}`);
    s.style.setProperty('--at', `${all ? 100 * on / all : 0}%`);
    $('.zm-t').textContent = `${clock(on)} / ${clock(all)}`;
  }

  // ---------- the controls come and go ----------
  function wake() {
    if (!z) return;
    z.box.removeAttribute('data-rest');
    clearTimeout(z.timer);
    z.timer = setTimeout(function rest() {
      if (!z) return;
      // Not from under the pointer, nor while the keyboard is on them.
      if (z.tabbed || z.lay?.busy || (matchMedia('(hover: hover)').matches && $('.zm-row:hover, .zm-x:hover'))) z.timer = setTimeout(rest, REST_MS);
      else z.box.setAttribute('data-rest', '');
    }, REST_MS);
  }
  const DO = {
    close: () => z.onClose(),
    prev: () => step(-1), next: () => step(1),
    in: () => zoom(z.to.k * 1.5, 0, 0, 200), out: () => zoom(z.to.k / 1.5, 0, 0, 200), fit: () => zoom(z.fit, 0, 0, 200),
    play: () => { const v = z.el; if (v?.tagName === 'VIDEO') { if (v.paused) v.play()?.catch?.(() => {}); else v.pause(); } },
    sound: () => { muted = !muted; if (z.el?.tagName === 'VIDEO') z.el.muted = muted; time(); },
    talk: () => z.onTalk(z.i),
  };

  // ---------- hands ----------
  const spot = e => ({ x: e.clientX - z.W / 2, y: e.clientY - z.T - z.H / 2 });
  const OWN = '.zm-row, .zm-x, [data-own]';
  // Where that is on the picture itself, as fractions of it.
  const part = p => ({ x: (p.x - z.v.x) / (z.n.w * z.v.k) + 0.5, y: (p.y - z.v.y) / (z.n.h * z.v.k) + 0.5 });
  const on = e => { const p = spot(e), { k, x, y } = z.v; return !!z.n && Math.abs(p.x - x) <= z.n.w * k / 2 && Math.abs(p.y - y) <= z.n.h * k / 2; };
  // Where the fingers and the picture are now: what follows is measured from here, also when a finger comes or goes.
  function grip() {
    const [a, b] = [...z.pts.values()];
    z.hold = a && { v: z.to, x: b ? (a.x + b.x) / 2 : a.x, y: b ? (a.y + b.y) / 2 : a.y, d: b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 0 };
  }
  function down(e) {
    if (!z) return;
    // On a phone the first tap brings the controls back; it doesn't press one that couldn't be seen.
    z.unseen = e.pointerType !== 'mouse' && z.box.hasAttribute('data-rest');
    z.tabbed = false;
    wake();
    if (!z.n || e.button || e.target.closest(OWN)) return;
    if (!z.pts.size) z.moved = false;
    if (z.pts.size > 1) return;
    try { z.box.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    if (z.v.k >= z.fit) { cancelAnimationFrame(z.raf); z.to = z.v; } // still growing out of the page: let it arrive
    z.pts.set(e.pointerId, spot(e));
    if (z.pts.size > 1 || z.lay?.mark) z.moved = true;
    if (z.lay?.mark) { if (z.pts.size > 1) z.lay.mark.cancel(); else z.lay.mark.start(part(spot(e))); }
    grip();
  }
  function drag(e) {
    if (!z) return;
    if (e.pointerType === 'mouse') { z.tabbed = false; wake(); }
    if (!z.pts.has(e.pointerId)) return;
    z.pts.set(e.pointerId, spot(e));
    const h = z.hold, was = h.v, [a, b] = [...z.pts.values()];
    wake();
    if (z.lay?.mark && !b) return z.lay.mark.move(part(a));
    if (b) {
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, k = between(was.k * Math.hypot(a.x - b.x, a.y - b.y) / h.d, z.fit, Math.max(z.max, was.k)), r = k / was.k;
      return move(hold({ k, x: x - (h.x - was.x) * r, y: y - (h.y - was.y) * r, p: 0 }));
    }
    const dx = a.x - h.x, dy = a.y - h.y;
    if (!z.moved) {
      if (Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 4 : 8)) return;
      z.moved = true;
      z.pull = fits() && e.pointerType !== 'mouse' && dy > Math.abs(dx);
    }
    if (!fits()) move(hold({ ...was, x: was.x + dx, y: was.y + dy }));
    else if (z.pull) move({ ...was, p: Math.max(0, dy) });
  }
  function up(e) {
    if (!z?.pts.delete(e.pointerId)) return;
    if (z.pts.size) return grip();
    if (z.lay?.mark) return z.lay.mark.end(e.type === 'pointerup');
    const pulled = z.pull; z.pull = false;
    if (!pulled) { if (z.to.p) move({ ...z.to, p: 0 }, 200); return; }
    if (z.v.p > PULL && e.type === 'pointerup') z.onClose(); else move({ ...z.to, p: 0 }, 200);
  }
  // Taps are read from the click, which comes last: closing any sooner would let it land on the page behind.
  function click(e) {
    if (!z) return;
    const b = e.target.closest('[data-zm]');
    if (b) { if (z.unseen) z.unseen = false; else if (b.getAttribute('aria-disabled') !== 'true') DO[b.dataset.zm](); return; }
    // A button that its own press replaced is out of the page by now, so it has nothing round it that says whose it is.
    if (z.moved || e.target.isConnected === false || e.target.closest(OWN)) return;
    if (!on(e)) return z.onClose();
    const p = spot(e), t = z.tap;
    if (t && e.timeStamp - t.at < 350 && Math.hypot(p.x - t.x, p.y - t.y) < 30) { z.tap = null; if (fits()) zoom(near(), p.x, p.y, 240); else zoom(z.fit, 0, 0, 240); } else z.tap = { ...p, at: e.timeStamp };
  }
  function wheel(e) {
    if (!z || (!e.ctrlKey && e.target.closest('[data-own]'))) return;
    e.preventDefault(); // also Ctrl and wheel, which is a trackpad's pinch: the page never zooms
    wake();
    const d = between(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), -300, 300), notch = Math.abs(d) >= 50, p = spot(e);
    if (d && z.n) zoom(z.to.k * Math.exp(-d * (e.ctrlKey && !notch ? 0.01 : 0.002)), p.x, p.y, notch ? 140 : 0);
  }
  function key(e) {
    const range = e.target?.tagName === 'INPUT', video = z.el?.tagName === 'VIDEO', act = { '+': 'in', '=': 'in', '-': 'out', _: 'out', 0: 'fit' }[e.key];
    wake();
    if (z.lay?.key(e)) return;
    if (act) DO[act](); // with Ctrl too, or the page would zoom
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === 'Escape') z.onClose();
    else if (e.key === 'Tab') {
      z.tabbed = true;
      const all = [...z.box.querySelectorAll('button, input, textarea')].filter(n => !n.closest('[hidden]') && !n.disabled), i = all.indexOf(document.activeElement);
      all[i < 0 ? (e.shiftKey ? all.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    } else if (/^Arrow(Left|Right)$/.test(e.key) && !range) step(e.key === 'ArrowLeft' ? -1 : 1);
    else if (e.key === ' ' && video && e.target?.tagName !== 'BUTTON') DO.play();
    else if (range || !/^(Arrow|Page|Home|End| $)/.test(e.key) || (e.key === ' ' && e.target?.tagName === 'BUTTON')) return;
    e.preventDefault();
  }
  function resize() {
    if (!z?.n) return;
    const fit = fits();
    measure();
    z.pts.clear(); z.lay?.mark?.cancel();
    move(fit ? { k: z.fit, x: 0, y: 0, p: 0 } : hold({ ...z.to, k: Math.max(z.fit, z.to.k), p: 0 }));
  }
  // Once, on the element it is drawn in.
  function wire(box) {
    box.addEventListener('pointerdown', down); box.addEventListener('pointermove', drag);
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    box.addEventListener('click', click);
    box.addEventListener('wheel', wheel, { passive: false });
    // Safari can still scroll or zoom a page that says touch-action: none; a move refused here goes nowhere.
    box.addEventListener('touchmove', e => { if (z && !e.target.closest('input, [data-own]')) e.preventDefault(); }, { passive: false });
    addEventListener('resize', resize);
  }
  function lay(l) { if (!z) return; z.lay = l; if (z.n) paint(); wake(); }
  // room: { top, right, bottom } in px that something lies over. The picture fits, and zooms, in what is left.
  function room(r) {
    if (!z || JSON.stringify(z.room || { top: 0, right: 0, bottom: 0 }) === JSON.stringify(r)) return;
    z.room = r;
    if (z.n) resize();
  }
  return { open, end, wire, key, lay, room, put, wake, close: () => z?.onClose(), at: () => (z ? z.i : -1) };
})();

// Talking with a project's lead (C-49; atelier/briefs/r8-talk.md, design in atelier/design/talk).
//
// Why it exists: the owner had to leave Atelier for the Claude app to talk with a lead. Notes were separate threads,
// their answers had to be cleared from the Inbox, and the page stopped asking for news while a text box had focus, so
// an answer never appeared while the owner was typing. Here the conversation is one thread per project, asked for
// every 2 seconds while it is open, and news is patched in by message id: it never touches the box, the caret, or
// (when you have scrolled up) the scroll.
//
// What keeps that true:
//   - the writing box (#tkSay) is written once in index.html and never drawn again. Its words live in the draft;
//   - drafts and unsent messages are kept per project on this device, so a reload or another project loses nothing;
//   - every message carries a clientId made here. Sending again (by hand, or by itself after a lost connection)
//     reuses it, so the server never stores it twice, and the copy from the server takes the place of the one on
//     screen instead of appearing beside it.
//
// Loaded before app.js, whose helpers (esc, I, get, post, state…) it uses once the page runs. The server side is
// lib/chat.mjs and GET /api/chat, POST /api/chat-file and the 'chat' action in lib/dashboard.mjs.
// Everything the lead writes is untrusted: it goes through esc(), and files are shown only from the view port.
const Talk = (() => {
  const POLL_MS = 2000, RETRY_MS = 5000, MAX_TEXT = 20_000, MAX_FILE = 40 * 1024 * 1024, MAX_FILES = 16, KEEP = 'atelier-talk:';
  // GET /api/chat marks what it returns as read, except when asked for a page before a message. Looking at another
  // lead's last line must not mark it read, so the list asks for the page before a message that can't exist yet.
  const NEWEST_UNREAD = 't999999999';
  const AS_SCREEN = matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)');
  const TOUCH = matchMedia('(pointer: coarse)');
  const el = id => document.getElementById(id);
  const root = () => document.documentElement;
  const enc = encodeURIComponent;
  const calm = () => root().dataset.motion === 'reduce';
  const token = n => getComputedStyle(root()).getPropertyValue(n).trim();
  const ms = n => parseFloat(token(n)) || 0;

  const convs = new Map(); // project → its conversation as this page knows it
  let cur = '';            // the project whose lead is on screen
  let mode = 'closed';     // closed | panel | full (a phone shows either as its own screen)
  let net = 'ok';          // ok | lost
  let menu = false, viewer = null, viewerFrom = null, behind = null, opener = null, started = false;
  let stick = true, missed = 0, rise = null; // the thread's scroll: at the foot, answers not seen below, the slide up that is running
  const local = new Map(), tall = new Set(), lengths = new Map(); // stored file name → this page's own copy; upright pictures; a video's length
  const things = new Map(); // pictures opened or talked about on this page, so their address is known: `project/id`

  // ---------- what is kept on this device ----------
  function conv(a) {
    if (!convs.has(a)) {
      let k = {};
      try { k = JSON.parse(store.get(KEEP + a)) || {}; } catch { /* nothing kept */ }
      const d = k.draft || {};
      convs.set(a, { alias: a, list: [], more: false, loaded: false, fresh: false, lead: null, asks: {}, newFrom: '', pos: null, open: new Set(), bad: null, older: false,
        draft: { text: String(d.text || ''), files: Array.isArray(d.files) ? d.files : [], about: d.about || null },
        // Whether an unsent one arrived before the page closed isn't known; its clientId makes sending it again safe.
        out: (Array.isArray(k.out) ? k.out : []).map(x => ({ ...x, st: x.st === 'failed' ? 'failed' : 'waiting' })) });
    }
    return convs.get(a);
  }
  const C = () => conv(cur);
  function keep(c) {
    const files = c.draft.files.filter(f => f.name).map(({ name, label }) => ({ name, label }));
    const out = c.out.filter(x => x.st !== 'sent').map(({ clientId, at, text, files, about, st, why }) => ({ clientId, at, text, files, about, st, why }));
    const any = c.draft.text || files.length || c.draft.about || out.length;
    store.set(KEEP + c.alias, any ? JSON.stringify({ draft: { text: c.draft.text, files, about: c.draft.about }, out }) : '');
  }

  // ---------- projects ----------
  const leads = () => (state?.projects || []).filter(p => !p.error && !p.closed);
  const known = a => (state?.projects || []).some(p => p.alias === a);
  // The project you are looking at: its page, its task, the open Inbox item's, or the last one you talked with.
  function here() {
    const on = document.querySelector('#view [data-talk]')?.dataset.talk || '';
    if (known(on)) return on;
    if (known(place())) return place();
    const last = cur || store.get('atelier-talk-last') || '';
    return known(last) ? last : byRecent(leads())[0]?.alias || '';
  }
  // What a lead is doing: from the open conversation when it is this one, else from the overview.
  function leadOf(a) {
    const c = convs.get(a);
    if (a === cur && mode !== 'closed' && c?.lead) return c.lead;
    const p = (state?.projects || []).find(x => x.alias === a);
    if (!p?.lead?.running) return { state: 'off', line: '' };
    return { state: (p.team?.agents || []).some(x => x.kind === 'lead' && x.state === 'working') ? 'working' : 'idle', line: '' };
  }
  const unread = a => (a === cur && mode !== 'closed' && !document.hidden ? 0 : state?.chatUnread?.[a] || 0);

  // ---------- the server ----------
  // A request that never answers is a lost connection too: without this a phone that changed network says "Sending…"
  // for as long as the browser likes.
  const soon = (p, wait) => Promise.race([p, new Promise((_, no) => { const t = setTimeout(() => no(new TypeError('no answer')), wait); Promise.resolve(p).finally(() => clearTimeout(t)).catch(() => {}); })]);
  const read = (a, q = '') => soon(get(`/api/chat?project=${enc(a)}${q}`), 15_000);

  const num = id => Number(String(id || '').slice(1)) || 0;
  const src = (port, url) => port && url ? `${location.protocol}//${location.hostname}:${vport(port)}${url}` : '';
  // Puts what the server sent into the conversation. Returns how many new messages came from the lead.
  // `links`: only new links for the messages already here.
  function take(c, j, { older = false, whole = false, links = false } = {}) {
    const got = (j.messages || []).map(m => ({ ...m, files: (m.files || []).map(f => ({ ...f, src: src(j.viewPort, f.url) })), ...(m.about?.url && { about: { ...m.about, src: src(j.viewPort, m.about.url) } }) }));
    const have = new Map(c.list.map(m => [m.id, m]));
    // The newest page again after a long time away, with messages missing between: start from it, and scroll back for the rest.
    if (whole && c.list.length && got.length && num(got[0].id) > num(c.list.at(-1).id) + 1) { c.list = []; have.clear(); }
    let news = 0;
    for (const m of got) {
      if (have.has(m.id)) { Object.assign(have.get(m.id), { files: m.files, about: m.about }); continue; }
      if (links) continue;
      c.list.push(m);
      if (m.from === 'lead' && !older) news++;
    }
    if (links) return 0;
    c.list.sort((a, b) => num(a.id) - num(b.id));
    if (older || (whole && c.list.length <= got.length)) c.more = !!j.more;
    const mine = new Set(c.list.map(m => m.clientId).filter(Boolean)), n = c.out.length;
    c.out = c.out.filter(x => !mine.has(x.clientId) && !(x.st === 'sent' && num(x.id) <= num(c.list.at(-1)?.id)));
    if (c.out.length !== n) keep(c);
    if (!older) { c.lead = j.lead || c.lead; c.loaded = true; }
    Object.assign(c.asks, j.asks || {});
    return news;
  }

  // ---------- asking for news ----------
  let turn = 0, timer = 0;
  async function tick() {
    clearTimeout(timer);
    if (mode === 'closed' || document.hidden || !el('tk')) return;
    const mine = ++turn, c = C(), was = seenNow(c);
    let next = POLL_MS;
    try {
      const last = c.fresh ? c.list.at(-1)?.id : '';
      const j = await read(c.alias, last ? `&after=${last}` : '');
      const news = take(c, j, { whole: !last });
      if (!last) {
        // The first look since it was opened: a line above what the lead wrote while you were away.
        c.newFrom = (j.messages || []).find(m => m.from === 'lead' && !m.seenAt)?.id || '';
        if (c.newFrom === c.list[0]?.id) c.newFrom = '';
        c.fresh = true;
      }
      if (state?.chatUnread?.[c.alias]) { delete state.chatUnread[c.alias]; marks(); }
      online();
      if (last && j.more) next = 0;
      freshen(c);
      if (c === C() && mode !== 'closed' && (was !== seenNow(c) || !last)) {
        draw({ arrive: last && news ? 'lead' : !last ? 'first' : '', news });
        if (last) for (const m of c.list.slice(-news || c.list.length)) if (m.from === 'lead') say(`${c.alias} lead: ${m.text || 'sent something to look at'}`);
      }
    } catch (e) {
      if (e.message === 'signed out') return;
      if (e.message === 'HTTP 400') c.fresh = false; // our place in it isn't known there any more: start from its newest page
      else if (e.message === 'HTTP 404') { close(); toast(`There’s no project called ${c.alias} any more.`, { error: true }); return; }
      else lost();
    }
    if (mine === turn) timer = setTimeout(tick, next);
  }
  // A decision the lead has just asked for is in the conversation at once, but the page reads its Inbox every 15 s, and
  // the server answers that from a copy up to 10 s old. Read it again until it is there, so "Open in Inbox" doesn't
  // open an Inbox without it. A few times only: one that is settled elsewhere meanwhile never comes.
  const tried = new Map(); // `project/A-12` → how often
  const queued = (a, id) => (state?.queue || []).some(q => q.project === a && q.ask?.id === id);
  function freshen(c) {
    const late = Object.keys(c.asks).filter(id => c.asks[id].state === 'waiting' && !queued(c.alias, id)).map(id => `${c.alias}/${id}`).filter(k => (tried.get(k) || 0) < 6);
    if (!late.length) return;
    late.forEach(k => tried.set(k, (tried.get(k) || 0) + 1));
    refresh(true).catch(() => {});
  }
  // Everything a poll can change, so nothing is drawn when nothing did. The minutes are in it: "3 min" has to move on.
  const seenNow = c => JSON.stringify([c.list.length, c.list.at(-1)?.id, c.out.map(x => x.clientId + x.st), c.lead, since(c.lead), c.asks, net, c.loaded]);
  const say = text => { const live = el('tkLive'); if (live) live.textContent = text; };

  function lost() {
    if (net !== 'lost') { net = 'lost'; if (mode !== 'closed') draw(); }
    if (mode === 'closed') { clearTimeout(timer); timer = setTimeout(flushAll, RETRY_MS); }
  }
  function online() {
    const back = net === 'lost';
    net = 'ok';
    if (back && mode !== 'closed') draw();
    flushAll();
  }

  // ---------- sending ----------
  const flushAll = () => { for (const c of convs.values()) flush(c); };
  // One at a time, in the order they were written.
  async function flush(c) {
    if (c.flushing) return;
    c.flushing = true;
    const redraw = () => { keep(c); if (c.alias === cur && mode !== 'closed') draw(); };
    let sent = false;
    try {
      for (let x; (x = c.out.find(y => y.st === 'waiting'));) {
        x.st = 'sending'; redraw();
        try {
          x.id = await soon(post({ action: 'chat', project: c.alias, text: x.text, files: x.files.map(f => ({ name: f.name })), about: x.about ? { kind: x.about.kind, id: x.about.id } : undefined, clientId: x.clientId }), 20_000);
          x.st = 'sent'; sent = true; net = 'ok'; redraw();
        } catch (e) {
          // Refused, with the server's reason (it answers 500 for those too): it won't go by itself. 502-504 come from
          // what stands between a phone and this PC, so they are no answer.
          if (e.status && e.status !== 401 && !(e.status > 501 && e.status < 505)) { x.st = 'failed'; x.why = e.message; redraw(); continue; }
          // No answer. While the rest of the conversation still loads, three goes are enough to say it isn't getting there.
          x.tries = (x.tries || 0) + (net === 'ok' ? 1 : 0);
          x.st = x.tries >= 3 ? 'failed' : 'waiting'; x.why = '';
          redraw();
          if (e.status === 401) return void renderLogin();
          lost();
          break;
        }
      }
    } finally { c.flushing = false; }
    if (sent && c.alias === cur && mode !== 'closed') tick();
  }
  const newId = () => `c${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('')}`;
  const full = d => !!(d.text.trim() || d.files.length);
  const waitsFor = d => d.files.some(f => !f.name) ? 'Ready when your files are added' : d.text.length > MAX_TEXT ? 'Too long to send' : '';
  async function send() {
    await micDone();
    const c = C(), d = c.draft;
    if (!full(d) || waitsFor(d)) return;
    c.out.push({ clientId: newId(), at: new Date().toISOString(), from: 'owner', text: d.text.trim(), files: d.files.map(({ name, label }) => ({ name, label })), about: d.about, st: 'waiting' });
    c.draft = { text: '', files: [], about: null };
    Object.assign(c, { newFrom: '', pos: null, bad: null });
    keep(c);
    draw({ arrive: 'me' });
    el('tkSay').focus({ preventScroll: true });
    if (net === 'ok') flush(c);
  }
  function again(id) {
    const c = C(), x = c.out.find(y => y.clientId === id);
    if (!x) return;
    x.st = 'waiting'; x.tries = 0; x.why = '';
    draw();
    el('tkSay').focus({ preventScroll: true });
    flush(c);
  }
  function edit(id) {
    const c = C(), x = c.out.find(y => y.clientId === id);
    if (!x) return;
    c.out = c.out.filter(y => y !== x);
    c.draft = { text: [x.text, c.draft.text].filter(Boolean).join('\n'), files: [...x.files, ...c.draft.files].slice(0, MAX_FILES), about: x.about || c.draft.about };
    keep(c); draw();
    el('tkSay').focus();
  }

  // Your speech is written into the box by app.js's Mic, which finishes a moment after it is stopped. Sending or
  // changing project before that would put the words in the wrong place.
  const listening = () => !!el('tkSay')?.classList.contains('is-dictating');
  async function micDone() {
    if (!listening()) return;
    Mic.stop();
    await new Promise(done => { const look = () => listening() ? setTimeout(look, 60) : done(); look(); });
  }

  // ---------- files ----------
  const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };
  const OK_NAME = /\.(png|jpe?g|webp|gif|pdf|mp4|mov|webm)$/i;
  const kindOf = name => /\.(png|jpe?g|webp|gif|svg)$/i.test(name) ? 'picture' : /\.(mp4|mov|webm)$/i.test(name) ? 'video' : /\.(wav|mp3|ogg|flac|m4a)$/i.test(name) ? 'sound' : /\.html?$/i.test(name) ? 'page' : 'doc';
  // A stored name without the part that keeps it unique: IMG_2041-3f9a1c2b.jpg is IMG_2041.jpg.
  const plainName = name => String(name).split('/').at(-1).replace(/-[0-9a-f]{8}(?=\.\w+$)/, '');
  const pretty = name => cap1(plainName(name).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim()) || plainName(name);
  function add(list) {
    const c = C();
    c.bad = null;
    for (const f of list) {
      if (c.draft.files.length >= MAX_FILES) { c.bad = ['16 files is the most in one message.', 'Send the rest in the next one.']; break; }
      const name = OK_NAME.test(f.name || '') ? f.name : EXT[f.type] ? `${(f.name || 'picture').replace(/\.\w*$/, '')}${EXT[f.type]}` : '';
      if (!name) { c.bad = [`${f.name || 'That file'} can’t be sent.`, 'Pictures, PDFs and short videos can.']; continue; }
      if (f.size > MAX_FILE) { c.bad = [`${name} is too big.`, 'The limit is 40 MB.']; continue; }
      const e = { label: name, up: 0.05, url: URL.createObjectURL(f) };
      c.draft.files.push(e);
      upload(c, e, f);
    }
    drawFoot();
  }
  function upload(c, e, file) {
    const r = e.xhr = new XMLHttpRequest(), show = () => { if (c.alias === cur) drawFoot(); };
    const fail = why => { c.draft.files = c.draft.files.filter(x => x !== e); c.bad = [`${e.label} wasn’t added.`, why]; show(); };
    r.open('POST', `/api/chat-file?project=${enc(c.alias)}&name=${enc(e.label)}`);
    r.setRequestHeader('X-Atelier', '1');
    r.upload.onprogress = p => { if (p.lengthComputable) { e.up = Math.max(0.05, p.loaded / p.total); show(); } };
    r.onload = () => {
      let j = {};
      try { j = JSON.parse(r.responseText); } catch { /* said below */ }
      if (r.status !== 200 || !j.name) return fail(j.error || 'Something went wrong. Try it again.');
      e.name = j.name; delete e.up; delete e.xhr;
      local.set(j.name, e.url);
      keep(c); show();
    };
    r.onerror = () => fail('The connection dropped. Add it again when you’re back.');
    r.send(file);
  }

  // ---------- what a message is about ----------
  const DOCS = { 'charter.md': ['Charter', 'charter'], 'rulings.md': ['Rulings', 'rulings'], 'brief.md': ['Brief', 'brief'], 'spec.md': ['Spec', 'spec'], 'design.md': ['Design', 'design'], contracts: ['Contracts', 'contracts'], 'plan.md': ['Lead’s plan', 'plan'], 'ledger.md': ['Lead’s ledger', 'ledger'] };
  const docOf = id => DOCS[String(id).replace(/^atelier[/\\]/, '').toLowerCase()];
  // The message a picture came with, or else the last one that is about it. The lead may name the file as it knows it
  // (shot.png); it was stored as shot-3f9a1c2b.png.
  function cameWith(a, id) {
    const list = convs.get(a)?.list || [], has = same => list.findLast(m => m.files.some(same));
    return has(f => f.name === id) || (!id.includes('/') && has(f => plainName(f.name) === id)) || list.findLast(m => m.about?.id === id && m.about.src);
  }
  // A link is /<kind>/<when it runs out>.<signature>/… (viewSig in lib/dashboard.mjs) and lasts 12 to 24 hours.
  const lasts = at => (at?.startsWith('blob:') ? Infinity : parseInt(String(at || '').split('/')[4], 36) || 0);
  // A picture's address: from the conversation's files, an item waiting in the Inbox (which has its caption), what the
  // server said a message is about (which is what survives a reload), or this page's own memory. Of several, the one
  // that lasts longest: a page left open for a day holds links that have run out beside ones that work.
  function findPicture(a, id) {
    const m = cameWith(a, id), kept = things.get(`${a}/${id}`), [ask, name] = id.split('/');
    const f = m?.files.findLast(x => x.name === id) || (!id.includes('/') && m?.files.findLast(x => plainName(x.name) === id));
    const q = name && (state?.queue || []).find(x => x.project === a && x.ask?.id === ask)?.ask, g = q && (q.files || []).find(x => x.name === name);
    const all = [
      f && { src: local.get(f.name) || f.src, title: f.caption || pretty(f.name) },
      g && { src: src(q.viewPort, g.url), title: q.captions?.[name] || pretty(name) },
      m && !f && { src: m.about.src, title: kept?.title || pretty(id) },
      kept,
    ].filter(Boolean);
    return all.length ? { src: all.reduce((best, x) => (lasts(x.src) > lasts(best.src) ? x : best)).src, title: all[0].title } : null;
  }
  // It couldn't be loaded. News only brings new messages, so what came earlier keeps the link it had: ask for that part
  // of the conversation again.
  async function newLink(a, id) {
    const m = a && cameWith(a, id);
    if (m) try { take(conv(a), await read(a, `&before=t${num(m.id) + 1}`), { links: true }); } catch { /* what is known has to do */ }
    return a ? findPicture(a, id)?.src : '';
  }
  const answered = x => {
    const t = String(x?.text || '').replace(/\s+/g, ' ').trim(), short = t.length > 90 ? `${t.slice(0, 88).replace(/\s+\S*$/, '')}…` : t;
    return x?.verdict === 'approve' ? 'You approved it' : x?.verdict === 'decline' ? 'You said not yet' : short ? `You answered: ${short}` : 'You read it';
  };
  function thing(a, about) {
    const { kind, id } = about;
    if (kind === 'ask') {
      const k = convs.get(a)?.asks[id] || about;
      return { kind, icon: 'inbox', title: k.title || about.label || 'An Inbox item', sub: k.state === 'answered' ? answered(k.answer) : k.state === 'withdrawn' ? 'No longer needed' : 'Waiting in your Inbox' };
    }
    if (kind === 'task') { const t = (state?.projects || []).flatMap(p => p.tasks || []).find(x => x.id === id); return { kind, icon: 'plan', title: titleWords(t?.title || about.label || '') || 'A task', sub: 'Task' }; }
    if (kind === 'doc') return { kind, icon: 'log', title: docOf(id)?.[0] || about.label || pretty(id), sub: 'Document' };
    const p = findPicture(a, id), video = kindOf(id) === 'video';
    return { kind, icon: video ? 'play' : 'design', title: p?.title || about.label || pretty(id), sub: video ? 'Video' : 'Picture', src: video ? '' : p?.src || '' };
  }

  // ---------- words ----------
  const BUSY = /\. It gets to your message when this is done\.$/; // lib/chat.mjs lead(): it hasn't seen your message yet
  const since = lead => { const m = lead?.since ? Math.floor((Date.now() - Date.parse(lead.since)) / 60_000) : 0; return m < 1 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  // Only the server knows whether the lead has been handed your message, and says so in lead.line.
  function receipt(x, lead) {
    if (x.st === 'waiting' && net === 'lost') return 'Not sent yet. Goes when you’re back online.';
    if (x.st === 'waiting' || x.st === 'sending') return 'Sending…';
    if (x.st === 'sent' || !lead) return 'Received';
    if (lead.state === 'off') return 'Received. Waits here until the lead starts.';
    if (lead.state === 'working' && BUSY.test(lead.line)) return 'Received. The lead reads it after this step.';
    return lead.state === 'idle' && /on its way/.test(lead.line) ? 'Received' : 'Read';
  }
  function whenLine(iso) {
    const d = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${hhmm(d)}`;
  }

  // ---------- drawing: only what differs is touched ----------
  // Updates an element's inside to match html, keeping every node that still fits: focus, a video's place and a
  // picture already loaded stay. data-v on a node says "a new one, don't change the old" (so it animates again).
  function fill(box, html) {
    if (box._h === html) return;
    box._h = html;
    const t = document.createElement('template');
    t.innerHTML = html;
    morphKids(box, t.content);
  }
  function morphKids(a, b) {
    const x = [...a.childNodes], y = [...b.childNodes];
    if (x.length !== y.length || x.some((n, i) => n.nodeName !== y[i].nodeName || n.dataset?.v !== y[i].dataset?.v)) { a.replaceChildren(...y); return; }
    x.forEach((n, i) => { if (n.nodeType !== 1) { if (n.nodeValue !== y[i].nodeValue) n.nodeValue = y[i].nodeValue; } else { attrs(n, y[i]); morphKids(n, y[i]); } });
  }
  function attrs(a, b) {
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== 'data-k') a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
  // The thread: [key, html] in order. A key keeps its element for as long as it is there.
  function patch(box, items) {
    const had = new Map([...box.children].map(n => [n.dataset.k, n]));
    let at = null;
    for (const [k, html] of items) {
      let n = had.get(k);
      had.delete(k);
      if (!n || n._h !== html) {
        const t = document.createElement('template');
        t.innerHTML = html.trim();
        const fresh = t.content.firstElementChild;
        if (n) { attrs(n, fresh); morphKids(n, fresh); } else { n = fresh; n.dataset.k = k; }
        n._h = html;
      }
      const next = at ? at.nextElementSibling : box.firstElementChild;
      if (next !== n) box.insertBefore(n, next);
      at = n;
    }
    had.forEach(n => n.remove());
  }

  const win = s => `<svg class="tk-win" data-s="${s}" viewBox="0 0 18 22" aria-hidden="true"><path class="glass" d="M2 21V9a7 7 0 0 1 14 0v12z"></path><path d="M2 21V9a7 7 0 0 1 14 0v12z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"></path><path class="bars" d="M9 2v19M2 11h14" stroke-width="1.25" fill="none"></path></svg>`;
  const aboutInner = t => `${t.src ? `<img class="th" src="${esc(t.src)}" alt="">` : `<span class="th">${I(t.icon)}</span>`}<span>${esc(t.title)}<small>${esc(t.sub)}</small></span>`;
  const aboutChip = (a, about) => { const t = thing(a, about); return `<button type="button" class="tk-about" data-tk="about" data-kind="${esc(about.kind)}" data-id="${esc(about.id)}" aria-label="About ${esc(t.title)}. Open it">${aboutInner(t)}</button>`; };
  const linkTo = (id, words) => `<button type="button" class="tk-text" data-tk="about" data-kind="ask" data-id="${esc(id)}">${words}</button>`;
  // A decision is shown here and taken in the Inbox. An item the server doesn't know comes without a title.
  function askCard(c, about) {
    const k = c.asks[about.id] || about, b = `<b>${esc(k.title)}</b>`;
    if (!k.title) return linkTo(about.id, 'See it in the Inbox');
    if (k.state === 'withdrawn') return `<div class="tk-ask is-gone"><span class="k">No longer needed</span>${b}${linkTo(about.id, 'See it in the Inbox')}</div>`;
    if (k.state === 'answered') return `<div class="tk-ask is-done"><span class="k">${I('check')}<span>${esc(answered(k.answer))}</span></span>${b}${linkTo(about.id, 'See the decision')}</div>`;
    return `<div class="tk-ask"><span class="k"><span class="dot dot-needs"></span>Needs your decision</span>${b}<button type="button" class="btn btn-secondary" data-tk="about" data-kind="ask" data-id="${esc(about.id)}"${c.opening === about.id ? ' aria-busy="true"' : ''}>${c.opening === about.id ? 'Opening…' : 'Open in Inbox'}</button></div>`;
  }
  function fileHTML(f, me) {
    const kind = kindOf(f.name), at = local.get(f.name) || f.src || '', title = f.caption || (me ? '' : pretty(f.name)), name = title || f.label || plainName(f.name);
    if (kind === 'sound' && at) return `<audio src="${esc(at)}" controls preload="none" aria-label="${esc(name)}"></audio>`;
    if (!at || kind === 'doc' || kind === 'page' || kind === 'sound') {
      const inner = aboutInner({ icon: kind === 'picture' ? 'design' : kind === 'video' ? 'play' : 'log', title: name, sub: !at ? 'Can’t be shown right now' : /\.pdf$/i.test(f.name) ? 'PDF' : kind === 'page' ? 'Page' : 'Document' });
      return at ? `<button type="button" class="tk-about" data-tk="file" data-id="${esc(f.name)}" aria-label="Open ${esc(name)}">${inner}</button>` : `<div class="tk-about">${inner}</div>`;
    }
    const pic = kind === 'video' ? `<video src="${esc(at)}#t=0.1" preload="metadata" muted playsinline tabindex="-1" data-name="${esc(f.name)}"></video><span class="play">${I('play')}${lengths.get(f.name) || 'Play'}</span>` : `<img src="${esc(at)}" alt="" decoding="async" data-name="${esc(f.name)}">`;
    return `<button type="button" class="tk-pic${me && tall.has(f.name) ? ' tall' : ''}" data-tk="file" data-id="${esc(f.name)}" aria-label="${kind === 'video' ? 'Play' : 'Open'} ${esc(name)}"><span class="im">${pic}</span>${title ? `<span class="cap">${esc(title)}</span>` : ''}</button>`;
  }
  const isPic = f => ['picture', 'video'].includes(kindOf(f.name)) && (local.get(f.name) || f.src);
  function message(c, x, { more, last }) {
    const me = x.from === 'owner', waits = x.st === 'waiting' || x.st === 'sending';
    const long = !me && !c.open.has(x.id) && (x.text.length > 420 || x.text.split('\n').length > 10);
    const pics = x.files.filter(isPic), rest = x.files.filter(f => !isPic(f));
    const files = `${pics.length ? `<div class="tk-pics${pics.length > 1 ? ' n2' : ''}">${pics.map(f => fileHTML(f, me)).join('')}</div>` : ''}${rest.map(f => fileHTML(f, me)).join('')}`;
    const rc = x.st === 'failed' ? `<div class="tk-rc is-bad"><span>${I('alert')}Not sent${x.why ? `. ${esc(x.why)}` : ''}</span><button type="button" class="tk-text" data-tk="again" data-id="${esc(x.clientId)}">Send again</button><button type="button" class="tk-text" data-tk="edit" data-id="${esc(x.clientId)}">Edit</button></div>`
      : me && last ? (w => `<div class="tk-rc"><span data-v="${esc(w)}">${esc(w)}</span></div>`)(receipt(x, c.lead)) : '';
    const card = !me && x.about?.kind === 'ask';
    return `<div class="tk-m ${me ? 'me' : 'lead'}${more ? ' is-more' : ''}${last ? ' is-last' : ''}${waits ? ' is-wait' : ''}${x.st === 'failed' ? ' is-bad' : ''}"><span class="sr-only">${me ? 'You' : `${esc(c.alias)} lead`}, ${esc(whenLine(x.at))}</span>${x.about && !card ? aboutChip(c.alias, x.about) : ''}${x.text ? `<div class="tk-t${long ? ' is-long' : ''}">${esc(x.text)}</div>` : ''}${long ? `<button type="button" class="tk-text" data-tk="more" data-id="${esc(x.id)}">Read the rest</button>` : ''}${files}${card ? askCard(c, x.about) : ''}${rc}</div>`;
  }

  const STARTS = ['What are you working on?', 'What do you need from me?', 'Show me the latest pictures'];
  const skeleton = `<div role="status"><span class="sr-only">Loading the conversation</span>${[['55%'], ['80%'], ['64%'], ['40%', 1], ['72%'], ['50%']].map(([w, r]) => `<div class="tk-sk" style="width:${w}${r ? ';margin:24px 0 24px auto;height:36px' : ''}"></div>`).join('')}</div>`;
  function drawThread() {
    const c = C(), L = [...c.list, ...c.out], out = [];
    if (!c.loaded && !L.length) return patch(el('tkThread'), [['loading', skeleton]]);
    if (!L.length) out.push(['empty', `<div class="tk-empty"><h2>This is where you and the ${esc(c.alias)} lead talk</h2><p>Ask anything, or say what you want changed. Add pictures and files as you go. It all stays here, on your PC and your phone.</p><div class="tk-starts">${STARTS.map(s => `<button type="button" data-tk="start" data-id="${esc(s)}">${esc(s)}${I('chevron-right')}</button>`).join('')}</div></div>`]);
    if (c.older) out.push(['older', '<div class="tk-time" role="status">Loading earlier messages…</div>']);
    const lastMe = L.findLastIndex(x => x.from === 'owner');
    L.forEach((x, i) => {
      const p = L[i - 1], k = x.clientId || x.id; // the same element from "Sending…" to the server's copy
      const gap = !p || new Date(x.at).toDateString() !== new Date(p.at).toDateString() || Date.parse(x.at) - Date.parse(p.at) > 15 * 60_000;
      if (c.newFrom === x.id) out.push(['new', '<div class="tk-newline">New</div>']);
      if (gap) out.push([`t-${k}`, `<div class="tk-time">${esc(whenLine(x.at))}</div>`]);
      out.push([k, message(c, x, { more: !gap && p.from === x.from, last: i === lastMe && i === L.length - 1 })]);
    });
    if (net === 'ok' && ['reading', 'working'].includes(c.lead?.state)) {
      const line = c.lead.state === 'reading' ? 'Reading your message' : c.lead.line.replace(BUSY, ''), t = since(c.lead);
      out.push(['now', `<div class="tk-now">${win(c.lead.state)}<span class="ln" data-v="${esc(line)}">${esc(line)}</span>${t ? `<span class="tm">${t}</span>` : ''}</div>`]);
    }
    patch(el('tkThread'), out);
  }

  function rows() {
    return byRecent([...leads(), ...(state?.projects || []).filter(p => p.closed && p.alias === cur)]).map(p => {
      const a = p.alias, c = conv(a), last = [...c.list, ...c.out].at(-1), d = c.draft, n = unread(a);
      const draft = d.text.trim() || (d.files.length || d.about ? 'something added' : '');
      const line = a !== cur && draft ? `<i>Draft:</i> ${esc(draft.slice(0, 120))}` : last ? esc(`${last.from === 'owner' ? 'You: ' : ''}${last.text.slice(0, 120) || 'Sent something to look at'}`) : c.loaded || c.peeked ? 'Nothing said yet' : n ? 'New message' : '';
      return `<button type="button" class="tk-row${n ? ' is-new' : ''}" data-tk="switch" data-id="${esc(a)}"${a === cur ? ' aria-current="true"' : ''}>${win(leadOf(a).state)}<span style="min-width:0"><b>${esc(a)}</b><small>${line}</small></span>${n ? `<span class="tk-bub" role="img" aria-label="${unreadWords(n)}">${short(n)}</span>` : ''}</button>`;
    }).join('');
  }
  // The other leads' last lines, read once when the list is shown and without marking anything read.
  async function peek() {
    for (const { alias } of leads()) {
      const c = conv(alias);
      if (c.loaded || c.peeked && Date.now() - c.peeked < 60_000) continue;
      c.peeked = Date.now();
      try { take(c, await read(alias, `&before=${NEWEST_UNREAD}`), { older: true }); c.lead = null; } catch { return; }
      if (menu || mode === 'full') drawHead();
    }
  }
  function drawHead() {
    const c = C(), l = leadOf(cur), isFull = mode === 'full', others = leads().reduce((n, p) => n + (p.alias !== cur ? unread(p.alias) : 0), 0);
    const [w, cls] = net === 'lost' ? ['No connection', ''] : { idle: ['Ready', ''], reading: ['Reading', ' is-active'], working: ['Working', ' is-active'], off: ['Off', ''] }[l.state] || ['', ''];
    const name = `${esc(c.alias)} lead`, side = isFull ? 'Put it beside the page' : 'Full view';
    fill(el('tkHead'), `<button type="button" class="tk-ib tk-back" data-tk="close" aria-label="Back">${I('chevron-left')}</button>
      <button type="button" class="tk-who" id="tkWho" data-tk="menu" aria-haspopup="true" aria-expanded="${menu}" aria-label="${name}, ${w}. Switch to another project${others ? ', one has a new message' : ''}">${win(net === 'lost' ? 'off' : l.state)}<span style="min-width:0"><span class="n"><span>${name}</span><span class="sw">${I('chevron-down')}${others ? bubble(others) : ''}</span></span><span class="s${cls}">${w}</span></span></button>
      <div class="end"><button type="button" class="tk-ib tk-full" data-tk="full" aria-label="${side}" title="${side}">${I(isFull ? 'side' : 'wide')}</button><button type="button" class="tk-ib tk-x" data-tk="close" aria-label="Close" title="Close (T)">${I('x')}</button></div>`);
    el('tkMenu').hidden = !menu;
    fill(el('tkMenu'), menu ? `<div class="tk-list">${rows()}</div>` : '');
    fill(el('tkSide'), isFull ? `<h2>Leads</h2><div class="tk-list" style="padding:0">${rows()}</div>` : '');
    el('tk').setAttribute('aria-label', `Talk with the ${c.alias} lead`);
    glow();
  }

  function drawFoot() {
    const c = C(), d = c.draft, ta = el('tkSay'), on = listening();
    fill(el('tkNotes'), on ? '<div class="tk-hear" role="status">Listening. Your words appear below.</div>'
      : net === 'lost' ? '<div class="tk-note" role="status"><span><b>No connection.</b> Trying again. What you write is kept.</span></div>'
      : d.text.length > MAX_TEXT ? '<div class="tk-note is-bad" role="status"><span><b>That’s too long to send.</b> Shorten it to 20,000 characters.</span></div>'
      : c.bad ? `<div class="tk-note is-bad" role="alert"><span><b>${esc(c.bad[0])}</b> ${esc(c.bad[1])}</span><button type="button" class="tk-ib" data-tk="nobad" aria-label="Dismiss">${I('x')}</button></div>`
      : c.lead?.state === 'off' ? `<div class="tk-note"><span><b>The lead is off.</b> Your messages are kept for when it starts.</span><button type="button" class="btn btn-secondary btn-sm" data-tk="lead"${c.starting ? ' disabled aria-busy="true"' : ''}>${c.starting ? 'Starting…' : 'Start the lead'}</button></div>` : '');
    const t = d.about && thing(c.alias, d.about);
    fill(el('tkWith'), `${t ? `<div class="tk-about" data-v="${esc(d.about.id)}">${aboutInner(t)}<button type="button" class="tk-ib" data-tk="noabout" aria-label="Remove ${esc(t.title)}">${I('x')}</button></div>` : ''}${d.files.map((f, i) => {
      const kind = kindOf(f.name || f.label), at = f.url || local.get(f.name), up = !f.name;
      return `<div class="tk-file${up ? ' is-up' : ''}" data-v="${esc(f.url || f.name)}">${!at || kind === 'doc' ? `<span class="pdf">${I(kind === 'doc' ? 'log' : 'design')}${kind === 'doc' ? 'PDF' : 'Added'}</span>` : kind === 'video' ? `<video src="${esc(at)}#t=0.1" muted playsinline preload="metadata" tabindex="-1"></video>` : `<img src="${esc(at)}" alt="${esc(f.label)}">`}${up ? `<span class="up" role="progressbar" aria-label="Adding ${esc(f.label)}" aria-valuenow="${Math.round(f.up * 100)}"><i style="--v:${f.up.toFixed(2)}"></i></span>` : ''}<button type="button" data-tk="nofile" data-id="${i}" aria-label="Remove ${esc(f.label)}"><i>${I('x')}</i></button></div>`;
    }).join('')}`);
    // The owner's words: written here only when they aren't already what the box says (another project, a sent message).
    if (!on && ta.value !== d.text) { ta.value = d.text; grow(); }
    const ask = `Message the ${c.alias} lead`;
    if (!on && ta.placeholder !== ask) { ta.placeholder = ask; ta.setAttribute('aria-label', ask); }
    const no = waitsFor(d), b = el('tkSend');
    b.hidden = !full(d);
    b.setAttribute('aria-disabled', String(!!no));
    b.title = no || 'Send (Enter)';
  }
  // The box grows with its text by itself (field-sizing); a browser without it is measured.
  const grows = () => !window.CSS?.supports?.('field-sizing', 'content');
  function grow() { if (!grows()) return; const ta = el('tkSay'); ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; }

  // ---------- the thread's scroll ----------
  // At the foot (within 60 px) it follows; when you are reading above, nothing moves and a button counts what came.
  const sc = () => el('tkScroll');
  const atFoot = () => !!rise || sc().scrollHeight - sc().scrollTop - sc().clientHeight < 60;
  function toFoot() { stick = true; sc().scrollTop = sc().scrollHeight; }
  function jump() {
    if (stick || atFoot()) { missed = 0; el('tkJump').hidden = true; return; }
    el('tkJump').hidden = false;
    fill(el('tkJump'), `${I('down')}${missed ? `${missed} new` : 'Latest'}`);
  }
  // arrive: '' an update in place, 'me' you sent, 'lead' an answer came, 'first' the first page, 'open' another conversation
  function draw({ arrive = '', news = 0 } = {}) {
    if (!el('tk') || mode === 'closed') return;
    const c = C(), h0 = el('tkThread').offsetHeight;
    drawHead(); drawThread(); drawFoot();
    if ((arrive === 'open' || arrive === 'first') && c.pos != null) { stick = false; sc().scrollTop = c.pos; }
    else if (stick || arrive === 'me' || arrive === 'open') {
      toFoot();
      const dh = el('tkThread').offsetHeight - h0; // the whole thread rises by what was added: one movement, not many
      if ((arrive === 'me' || arrive === 'lead') && dh > 0 && !calm()) {
        const mine = rise = el('tkThread').animate([{ transform: `translateY(${Math.min(dh, 320)}px)` }, { transform: 'none' }], { duration: ms('--spring-glide-dur'), easing: token('--spring-glide') });
        mine.finished.catch(() => {}).finally(() => { if (rise !== mine) return; rise = null; if (stick) toFoot(); jump(); });
      }
    } else if (arrive === 'lead') missed += news;
    if (arrive === 'first' && c.loaded) c.pos = null;
    if ((arrive === 'me' || arrive === 'lead') && !calm()) [...el('tkThread').children].findLast(n => n.classList.contains('tk-m'))?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms('--dur-slow'), easing: token('--ease-enter') });
    jump();
    if (c.more && sc().scrollHeight <= sc().clientHeight + 40) older();
  }
  async function older() {
    const c = C();
    if (c.older || !c.more || !c.fresh || !c.list.length) return;
    c.older = true;
    const put = () => { // the words you are reading stay where they are while the page above them grows
      const h = sc().scrollHeight, y = sc().scrollTop;
      drawThread();
      if (!stick) sc().scrollTop = y + sc().scrollHeight - h; else toFoot();
    };
    put();
    try { take(c, await read(c.alias, `&before=${c.list[0].id}`), { older: true }); } catch { /* scrolling up again asks again */ }
    c.older = false;
    if (c === C() && mode !== 'closed') { put(); jump(); }
  }

  // ---------- opening, closing, moving between leads ----------
  const asScreen = () => AS_SCREEN.matches;
  // What can be reached: the picture when one is open, else the talk when it covers the page, else everything. Tied to
  // what is showing, never to the width alone, so a phone turned on its side never leaves something visible dead.
  function layers() {
    const hf = document.querySelector('.hf'), open = mode !== 'closed', over = open && asScreen();
    if (!hf) return;
    if (open) hf.dataset.talk = over ? 'screen' : mode; else delete hf.dataset.talk;
    el('tk').hidden = !open;
    el('tk').inert = !!viewer;
    el('tkOver').hidden = !viewer;
    for (const id of ['view', 'side', 'rail', 'top', 'tabs']) if (el(id)) el(id).inert = !!viewer || over;
    root().classList.toggle('is-talking', !!viewer || over);
    dress();
    try { sessionStorage.setItem('atelier-talk-open', open ? JSON.stringify({ mode, cur }) : ''); } catch { /* a reload then starts closed */ }
  }
  const remember = () => { const c = convs.get(cur); if (c && mode !== 'closed') c.pos = stick ? null : sc().scrollTop; };
  function leave() { // this conversation goes off screen
    const c = convs.get(cur);
    remember();
    if (c) { c.newFrom = ''; c.fresh = false; }
    missed = 0; menu = false;
  }
  function enter(a) {
    cur = a;
    store.set('atelier-talk-last', a);
    stick = C().pos == null;
    layers(); draw({ arrive: 'open' }); fit(); marks();
    if (mode === 'full') peek();
    tick();
  }
  async function open(a = '', { push = true, focus = true, as = '' } = {}) {
    a = known(a) ? a : here();
    if (!a || !el('tk')) return false;
    const was = mode;
    if (was !== 'closed' && a !== cur) { await micDone(); leave(); }
    if (was === 'closed') opener = document.activeElement;
    mode = as || (was === 'closed' ? 'panel' : was);
    if (was === 'closed' || a !== cur) enter(a); else { layers(); draw(); }
    if (was === 'closed') {
      el('tk').classList.add('is-in');
      setTimeout(() => el('tk')?.classList.remove('is-in'), 800);
      // On a phone the conversation is a place you can go back from: the edge swipe closes it.
      if (push && asScreen()) history.pushState({ tk: 'talk' }, '', location.href);
    }
    // Not the box on a phone: that would bring up the keyboard over what you came to read.
    if (focus) (asScreen() ? el('tkWho') : el('tkSay')).focus({ preventScroll: true });
    return true;
  }
  function hide() {
    if (mode === 'closed') return;
    if (listening()) Mic.stop();
    leave();
    mode = 'closed';
    clearTimeout(timer); turn++;
    layers(); marks();
    if (net === 'lost') lost(); // what is waiting still goes when the connection is back
    const back = opener?.isConnected && opener !== document.body ? opener : document.querySelector(asScreen() ? '#tabs [data-talk]' : '#view [data-talk]') || el('view');
    opener = null;
    back?.focus({ preventScroll: true });
  }
  function close() { if (asScreen() && history.state?.tk === 'talk') history.back(); else hide(); }
  const toggle = a => { if (mode !== 'closed' && (!a || a === cur)) close(); else open(a); };

  // ---------- looking at something: the page's own place on a PC, over everything on a phone ----------
  const seeHash = (a, id) => `#/see/${enc(a)}/${enc(id)}`;
  const media = (t, id) => { const k = kindOf(id), at = esc(t.src), n = esc(t.title); return k === 'video' ? `<video src="${at}" controls playsinline preload="metadata" aria-label="${n}" data-stage></video>` : k === 'sound' ? `<audio src="${at}" controls aria-label="${n}"></audio>` : k === 'picture' ? `<img src="${at}" alt="${n}" data-stage>` : `<iframe src="${at}" title="${n}"></iframe>`; };
  const thisBtn = (a, kind, id, label = '', cls = 'btn-secondary btn-sm') => `<button type="button" class="btn ${cls} tk-this" data-tk="this" data-project="${esc(a)}" data-kind="${esc(kind)}" data-id="${esc(id)}"${label ? ` data-label="${esc(label)}"` : ''}>${I('talk')}Talk about this</button>`;
  const seen = id => ['picture', 'video'].includes(kindOf(id)); // what opens over the window; the rest keeps its own tab
  const fullSize = (t, id) => seen(id) ? `<button type="button" class="link" data-tk="zoom">Full size ${I('wide')}</button>` : `<a class="link" href="${esc(t.src)}" target="_blank" rel="noopener">Full size ${I('external')}</a>`;
  // Pictures and videos over the whole window. list: [{ a, id, src, title, on, cap }], on = where it is shown (SPOTS),
  // cap = its title is written on it too; without a project there is no lead to talk about it with.
  // note: the owner's own note on it to open at once (N-3). pic: the picture's id on the project's map, which a note names.
  const onMap = x => x.pic || (x.a && kindOf(x.id) === 'picture' && /^\w+\/[^/]+$/.test(x.id) ? `p:${x.id.replace('/', ':')}` : '');
  function cover(list, i, from, at = 0, note = '') {
    if (viewer) return;
    for (const x of list) if (x.a) things.set(`${x.a}/${x.id}`, { src: x.src, title: x.title });
    const over = el('tkOver'), set = n => { viewer = { a: list[n].a, id: list[n].id, t: list[n], first: list[i] }; };
    set(i); viewerFrom = from; behind = { hash: location.hash, y: scrollY };
    // The conversation behind stays exactly where it is, also at its foot, where news would carry it along.
    const r = rise; rise = null; r?.cancel(); stick = false;
    history.pushState({ tk: 'see' }, '', location.href);
    layers();
    Zoom.open(over, list.map(x => ({ src: x.src, title: x.title, video: kindOf(x.id) === 'video', talk: !!x.a, cap: x.cap })), i, {
      from: boxOf(from?.matches?.('.link') ? document.querySelector('#view [data-stage]') : from), at, onStep: set, onClose: closeView,
      // An item with its own say() answers for itself. It runs once the picture's step in the history is really gone
      // (added after Talk's own popstate, so that one closes it first): any sooner, a talk that say() opens on a phone
      // would be closed by that same Back, and the focus returning would take the message box's.
      onTalk: n => {
        const x = list[n];
        if (!x.say) return about(x.a, { kind: 'picture', id: x.id, label: x.title });
        if (viewer.going) return; // pressed again before it had gone
        addEventListener('popstate', () => x.say(), { once: true });
        closeView();
      },
      onFail: async n => { const x = list[n], at = await newLink(x.a, x.id); if (at) x.src = at; return at; },
    });
    over.focus({ preventScroll: true });
    const opened = behind, on = m => { if (behind === opened) m.over({ box: over, zoom: Zoom, list: list.map(x => ({ a: x.a, pic: onMap(x), title: x.title })), i: Zoom.at(), note }); };
    if (typeof PicNotes === 'undefined') return;
    if (PicNotes.now) on(PicNotes.now); else PicNotes.code().then(on, () => { /* the picture is there; only marking it isn't */ });
  }
  // The page may have drawn itself again meanwhile: the same picture's place on it.
  const SPOTS = {
    chat: x => [...document.querySelectorAll('#tkThread [data-tk="file"], #tkThread [data-tk="about"]')].find(b => b.dataset.id === x.id),
    page: x => [...document.querySelectorAll('#view a.frame')].find(n => linked(n)?.id === x.id),
    stage: () => document.querySelector('#view [data-tk="zoom"]'),
    map: () => document.querySelector('#view .pm-canvas'),
    task: x => [...document.querySelectorAll('#view .t-proof [data-shot]')].find(b => b.dataset.shot === x.id),
    note: x => document.querySelector(`#view .pn-in .pn-frame .pn-open[data-which="${x.which}"]`),
  };
  function look(a, id, t, from) {
    things.set(`${a}/${id}`, t);
    if (asScreen() && seen(id)) return cover([{ a, id, src: t.src, title: t.title, on: 'chat' }], 0, from);
    if (!asScreen()) {
      beside();
      camefrom = true;
      if (location.hash !== seeHash(a, id)) location.hash = seeHash(a, id);
      return fly(from, t, id, () => document.querySelector('#view [data-stage]'));
    }
    viewer = { a, id, t }; viewerFrom = from;
    const doc = ['doc', 'page'].includes(kindOf(id));
    el('tkOver').innerHTML = `<div class="bar"><b>${esc(t.title)}</b><button type="button" class="tk-ib" data-tk="unview" aria-label="Close">${I('x')}</button></div><div class="mid${doc ? ' is-doc' : ''}">${media(t, id)}</div><div class="ft">${fullSize(t, id)}${thisBtn(a, doc ? 'doc' : 'picture', id, t.title, 'btn-secondary btn-lg')}</div>`;
    el('tkOver').setAttribute('aria-label', t.title);
    history.pushState({ tk: 'see' }, '', location.href);
    layers();
    el('tkOver').querySelector('[data-tk="unview"]').focus({ preventScroll: true });
  }
  // Where the open picture is, if it is all on screen: one zoomed far in would sweep across the page as it leaves.
  const seenAt = () => { const r = el('tkOver').querySelector('[data-stage]')?.getBoundingClientRect(); return r && r.width <= innerWidth + 1 && r.height <= innerHeight + 1 ? r : null; };
  function gone() {
    Zoom.end(); viewer = null; viewerFrom = null;
    el('tkOver').innerHTML = '';
    // The page may have drawn itself anew under the picture (a project moving on a step), which can lose its place.
    if (behind?.hash === location.hash && Math.abs(scrollY - behind.y) > 1) scrollTo({ top: behind.y });
    behind = null;
    if (mode !== 'closed') { stick = sc().scrollHeight - sc().scrollTop - sc().clientHeight < 2; jump(); }
  }
  let camefrom = false; // this page's own link brought you to #/see, so Back can use the history
  function unview() {
    if (!viewer) return;
    const { t, id, first } = viewer, stage = seenAt(), onPage = x => x && SPOTS[x.on]?.(x);
    const back = viewerFrom?.isConnected ? viewerFrom : onPage(first), to = !first || first.id === id ? back : onPage(t);
    gone();
    layers();
    if (stage && to?.querySelector('img, video')) fly(stage, t, id, () => to.querySelector('img, video'));
    (back?.isConnected ? back : mode !== 'closed' ? el('tkWho') : el('view'))?.focus({ preventScroll: true });
  }
  const closeView = () => { if (!viewer || viewer.going) return; if (history.state?.tk === 'see') { viewer.going = true; history.back(); } else unview(); };
  // #/see/<project>/<file>: drawn once, so a refresh of the page never restarts a video.
  async function show(a, id, refreshing) {
    const box = el('view'), key = `${a}/${id}`, on = box.querySelector(':scope > .vw');
    if (on?.dataset.see === key && (refreshing || !on.hasAttribute('data-none'))) return;
    let t = findPicture(a, id);
    if (!t?.src && known(a)) { // opened from a link or after a reload: the conversation knows its files and what it is about
      try { take(conv(a), await read(a, `&before=${NEWEST_UNREAD}`), { older: true }); } catch { /* said below */ }
      if (location.hash !== seeHash(a, id)) return;
      t = findPicture(a, id);
    }
    const doc = ['doc', 'page'].includes(kindOf(id)), title = t?.title || pretty(id);
    const head = `<header class="hf-head"><a class="back" href="#/p/${enc(a)}/overview" data-tk="back">${I('chevron-left')}<span>Back</span></a><h1>${esc(title)}</h1><span class="end">${t?.src ? fullSize(t, id) + thisBtn(a, doc ? 'doc' : 'picture', id, title) : ''}${button(a)}</span></header>`;
    box.innerHTML = `<div class="vw" data-see="${esc(key)}"${t?.src ? '' : ' data-none'}>${head}${t?.src ? `<div class="vw-stage">${media(t, id)}</div>` : '<div class="hf-body"><p class="p-empty"><b>This can’t be opened from here any more.</b><span>Go back and open it from where you first saw it.</span></p></div>'}</div>`;
  }

  // A picture travels between where it was and where it goes: the moment that says "this is what we're talking about".
  const boxOf = n => (n?.getBoundingClientRect ? (n.querySelector?.('img, video') || n).getBoundingClientRect() : n);
  function fly(from, t, id, to) {
    const a = boxOf(from);
    if (!a?.width || calm() || kindOf(id) !== 'picture' || !t.src) return;
    let left = 30; // the page it lands on may draw a few frames from now
    const go = () => {
      const b = to(), r = b?.getBoundingClientRect();
      if (!r?.width || !r.height) { if (left--) requestAnimationFrame(go); return; }
      const g = new Image();
      g.src = t.src; g.className = 'fly'; g.alt = '';
      Object.assign(g.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      document.body.append(g);
      b.style.opacity = 0;
      g.animate([{ transform: `translate(${a.left - r.left}px,${a.top - r.top}px) scale(${a.width / r.width},${a.height / r.height})` }, { transform: 'none' }], { duration: 480, easing: token('--spring-glide') })
        .finished.catch(() => {}).finally(() => { b.style.opacity = ''; g.remove(); });
    };
    requestAnimationFrame(go);
  }

  // "Talk about this": puts it in the message you are writing to that project's lead.
  async function about(a, x) {
    if (!known(a)) return;
    const rect = viewer ? seenAt() : boxOf(document.querySelector('#view .vw [data-stage]'));
    const seeing = viewer;
    if (seeing) {
      gone();
      if (mode === 'closed' && asScreen()) history.replaceState({ tk: 'talk' }, '', location.href); // the picture's place in the history becomes the talk's
      else history.back();
    }
    await open(a, { push: !seeing, focus: false });
    const c = conv(a);
    c.draft.about = { kind: x.kind, id: x.id, ...(x.label && { label: x.label }) };
    keep(c); drawFoot();
    if (x.kind === 'picture') fly(rect, { src: thing(a, c.draft.about).src }, x.id, () => el('tkWith').querySelector('.th'));
    el('tkSay').focus({ preventScroll: true });
  }
  // The full view makes room for the page.
  function beside() { if (mode === 'full') { remember(); mode = 'panel'; layers(); draw({ arrive: 'open' }); } }
  function go(hash) {
    beside();
    if (location.hash !== hash) location.hash = hash; // on a phone the new page comes with the talk closed; Back returns to it
    else if (asScreen()) close();
  }
  // Pressed before the page's Inbox has the item, it would open on whatever else is there, or on "Nothing needs you".
  // On a phone nothing would put that right either, as opening the Inbox closes the talk and its asking for news.
  // So the item is fetched first, a few times at most, and the button says so.
  async function openAsk(id) {
    const c = C(), a = cur, waits = () => (c.asks[id] || c.list.findLast(m => m.about?.kind === 'ask' && m.about.id === id)?.about)?.state === 'waiting';
    if (c.opening) return;
    if (waits() && !queued(a, id)) {
      c.opening = id; drawThread();
      for (let i = 0; i < 5 && waits() && !queued(a, id); i++) {
        if (i) await new Promise(done => setTimeout(done, 500));
        try { await refresh(true); } catch { break; }
      }
      c.opening = '';
      if (mode === 'closed' || a !== cur) return; // gone somewhere else meanwhile
      drawThread();
    }
    go(waits() ? `#/inbox/${enc(`ask:${a}:${id}`)}` : `#/p/${enc(a)}/messages`);
  }
  function openAbout(kind, id, from) {
    const a = cur, P = `#/p/${enc(a)}`;
    if (kind === 'ask') return openAsk(id);
    if (kind === 'task') return go(`#/t/${enc(id)}`);
    if (kind === 'doc') { const d = docOf(id), f = findPicture(a, id); return f?.src && !d ? look(a, id, f, from) : go(`${P}/docs${d ? `/${d[1]}` : ''}`); }
    const t = findPicture(a, id), [first, name] = id.split('/');
    if (t?.src) return look(a, id, t, from);
    go(!name ? `${P}/overview` : /^A-\d+$/.test(first) ? `${P}/messages` : `#/t/${enc(first)}`);
  }

  // ---------- the ways in, drawn by the pages ----------
  // The same markup whatever the state: the Inbox draws itself again when its markup changes, and that would take the
  // caret out of a note you are writing there. dress() shows what is new and what is open. `always`: also with no project.
  function button(a, always = false) {
    return a || always ? `<button type="button" class="btn btn-secondary btn-sm tk-open" data-talk="${esc(a || '')}" aria-expanded="false" title="Talk (T)">${I('talk')}Talk</button>` : '';
  }
  function dress() {
    document.querySelectorAll('#view .tk-open').forEach(b => {
      const a = b.dataset.talk, n = a ? unread(a) : total();
      const label = `Talk with ${a ? `the ${a} lead` : 'a lead'}${n ? `, ${unreadWords(n)}` : ''}`, on = String(mode !== 'closed' && !asScreen() && (!a || a === cur));
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      if (b.getAttribute('aria-expanded') !== on) b.setAttribute('aria-expanded', on);
      mark(b, n);
    });
    // The Projects screen's rows: on a phone, where there is no sidebar, this is what says which project it is from.
    document.querySelectorAll('#view .pj[data-id]').forEach(row => {
      const n = unread(row.dataset.id), name = row.querySelector('.pj-name');
      if (!name) return;
      labelled(row, n);
      mark(name, n);
    });
    glow();
  }

  // ---------- the marks for an unread message ----------
  // A speech bubble with the number: its shape, not only its colour, tells it from the red count (C-57).
  const short = n => (n > 99 ? '99+' : String(n));
  const unreadWords = n => `${n} unread message${n === 1 ? '' : 's'}`;
  const bubble = (n, cls = '') => `<span class="tk-bub${cls}" aria-hidden="true">${short(n)}</span>`;
  const total = () => leads().reduce((n, p) => n + unread(p.alias), 0);
  // Writes only what changed: this runs from the view's own MutationObserver.
  function mark(box, n, cls = '', before = null) {
    const had = box.querySelector('.tk-bub');
    if (!n) had?.remove();
    else if (had) { if (had.textContent !== short(n)) had.textContent = short(n); }
    else if (before) before.insertAdjacentHTML('beforebegin', bubble(n, cls));
    else box.insertAdjacentHTML('beforeend', bubble(n, cls));
  }
  function labelled(link, n) {
    const had = link.getAttribute('aria-label') || '', base = had.replace(/, \d+ unread messages? from the lead$/, '');
    const next = n ? `${base}, ${unreadWords(n)} from the lead` : base;
    if (next !== had) link.setAttribute('aria-label', next);
  }
  // The browser tab, beside the red count app.js puts there.
  function titled(n) {
    const next = String(document.title || '').replace(/💬\d+\+? /, '').replace(/^(\(\d+\) )?/, at => `${at}${n ? `💬${short(n)} ` : ''}`);
    if (next !== document.title) document.title = next;
  }
  // app.js writes a project's name in the sidebar as bare words, which can only wrap. In a box of its own it can end in
  // an ellipsis instead, so a mark beside it never makes it two lines.
  function oneLine(a) {
    const words = [...a.childNodes].find(x => x.nodeType === 3 && x.nodeValue.trim());
    if (!words) return;
    const box = document.createElement('span');
    box.classList.add('tk-name');
    a.insertBefore(box, words);
    box.append(words);
  }
  // The quiet marks in the sidebar, the rail and the phone's tabs, put in after app.js has drawn them.
  function marks() {
    if (!started) return;
    for (const { alias } of leads()) {
      const n = unread(alias);
      for (const bar of ['side', 'rail']) {
        const a = el(bar)?.querySelector(`a[href="#/p/${alias}/overview"]`);
        if (!a) continue;
        labelled(a, n);
        if (bar === 'side') oneLine(a);
        mark(a, n, bar === 'side' ? ' msg' : '', bar === 'side' ? a.querySelector('.count') : null);
      }
    }
    const tabs = el('tabs'), n = total();
    if (tabs && leads().length) {
      const html = `<button type="button" class="tk-tab" data-talk="" aria-label="Talk${n ? `, ${unreadWords(n)} from your leads` : ''}">${I('talk')}Talk${n ? bubble(n) : ''}</button>`;
      tabs.querySelector('.tk-tab')?.remove();
      tabs.children[1]?.insertAdjacentHTML('afterend', html);
    }
    dress();
    titled(n);
    arrivals();
    if (mode !== 'closed') drawHead();
    glow();
  }

  // ---------- the light of a mark that waits (R-32, R-33) ----------
  // talk.css draws it, for as long as the mark is there: a bubble's own shape, or a red number's own digits. The pages and bars are drawn again on every screen and refresh,
  // so each new mark is told how far into the breath it is: by the clock, the same for all of them and after a reload.
  const GLOWS = '.tk-bub, .nav-item .count.is-needs, .hf-rail .rc.is-needs, .tabbar .badge-n';
  function glow() {
    const breath = ms('--dur-pulse'), at = breath ? `${-(Date.now() % breath)}ms` : ''; // 0 with reduced motion: a steady light
    // Every number's width in whole pixels (talk.css), also a grey count's: a message mark sits where that one ends.
    document.querySelectorAll(`${GLOWS}, .nav-item .count`).forEach(m => {
      const len = String(m.textContent.length);
      if (m.dataset.len !== len) m.dataset.len = len;
    });
    document.querySelectorAll(GLOWS).forEach(m => {
      if (!m.classList.contains('tk-bub') && m.dataset.n !== m.textContent) m.dataset.n = m.textContent; // the digits its light is drawn from
      // Kept on the mark too: fill() drops a style it did not write, and a second answer would make it jump.
      m._glow ||= at;
      if (m._glow && m.style.getPropertyValue('--glow-at') !== m._glow) m.style.setProperty('--glow-at', m._glow);
    });
  }
  // Says a new message to a screen reader, once: this device keeps the newest one it spoke of, so a reload or another
  // screen says nothing. A hidden tab keeps nothing, so it speaks when you come back.
  const TOLD = 'atelier-marks-rung';
  let told = ''; // the same as stored, for a browser that blocks storage: every screen switch would say it again
  function arrivals() {
    if (!state?.queue || document.hidden) return;
    let kept = {};
    try { kept = JSON.parse(store.get(TOLD) || told) || {}; } catch { /* nothing kept */ }
    const newest = { ...kept.msg };
    let message = false;
    for (const { alias } of leads()) {
      const id = num(state.chatNewest?.[alias]);
      if (id <= (newest[alias] || 0)) continue;
      newest[alias] = id;
      if (unread(alias)) message = true;
    }
    told = JSON.stringify({ msg: newest });
    store.set(TOLD, told);
    const live = el('msgLive');
    if (live && message) live.textContent = `${unreadWords(total())} from your leads`;
    else if (live && !total()) live.textContent = '';
  }

  // ---------- hands ----------
  const ACTS = {
    close: () => close(),
    full: () => { remember(); mode = mode === 'full' ? 'panel' : 'full'; menu = false; layers(); draw({ arrive: 'open' }); if (mode === 'full') peek(); el('tkHead').querySelector('[data-tk="full"]')?.focus(); },
    menu: () => { menu = !menu; drawHead(); if (menu) { peek(); el('tkMenu').querySelector('button')?.focus(); } },
    switch: async b => { const a = b.dataset.id; menu = false; if (a === cur) { drawHead(); return el('tkWho').focus(); } await open(a); },
    more: b => { const y = sc().scrollTop; C().open.add(b.dataset.id); stick = false; drawThread(); sc().scrollTop = y; stick = atFoot(); jump(); },
    start: b => { C().draft.text = b.dataset.id; keep(C()); drawFoot(); el('tkSay').focus(); },
    again: b => again(b.dataset.id),
    edit: b => edit(b.dataset.id),
    about: b => openAbout(b.dataset.kind, b.dataset.id, b),
    // Every picture and video of the message, so next and previous go through them; anything else opens beside.
    file: b => {
      const id = b.dataset.id, t = findPicture(cur, id), k = b.closest('.tk-m')?.dataset.k;
      if (!t?.src) return;
      if (!seen(id)) return look(cur, id, t, b);
      const m = [...C().list, ...C().out].find(x => (x.clientId || x.id) === k);
      const list = (m?.files || []).filter(isPic).map(f => ({ a: cur, id: f.name, ...findPicture(cur, f.name), on: 'chat' })), i = list.findIndex(x => x.id === id);
      cover(i < 0 ? [{ a: cur, id, ...t, on: 'chat' }] : list, Math.max(0, i), b);
    },
    zoom: b => {
      const key = b.closest('.vw')?.dataset.see || '', a = key.slice(0, key.indexOf('/')), id = key.slice(a.length + 1), t = findPicture(a, id), v = document.querySelector('#view video[data-stage]');
      v?.pause();
      if (t?.src) cover([{ a, id, ...t, on: 'stage' }], 0, b, v?.currentTime || 0);
    },
    this: b => {
      const d = b.dataset;
      about(d.project, { kind: d.kind, id: d.id, label: d.label || '' });
    },
    noabout: () => { C().draft.about = null; keep(C()); drawFoot(); el('tkSay').focus({ preventScroll: true }); },
    nofile: b => { const [f] = C().draft.files.splice(Number(b.dataset.id), 1); f?.xhr?.abort(); keep(C()); drawFoot(); el('tkSay').focus({ preventScroll: true }); },
    nobad: () => { C().bad = null; drawFoot(); el('tkSay').focus({ preventScroll: true }); },
    lead: async () => { const c = C(); c.starting = true; drawFoot(); await act({ action: 'lead-start', project: c.alias }, `Starting the lead for ${c.alias} in a terminal on this PC`); c.starting = false; drawFoot(); tick(); },
    jump: () => { sc().scrollTo({ top: sc().scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); },
    send: () => send(),
    add: () => el('tkFile').click(),
    unview: () => closeView(),
    back: (b, e) => { if (camefrom) { e.preventDefault(); camefrom = false; history.back(); } },
  };
  // A picture or recording shown anywhere on a page (an Inbox item, a thread in Messages): it opens over the window,
  // with the others shown beside it a step away. Its address says what it belongs to; one that names nothing a lead
  // knows (a gate's own pictures) opens the same, without "Talk about this". Ctrl or a middle click still does what the
  // browser does with a link.
  function linked(n) {
    let u; try { u = new URL(n.href || n.getAttribute('href')); } catch { return null; }
    const [, kind, , ...p] = u.pathname.split('/').map(decodeURIComponent), name = p.at(-1) || '', title = n.querySelector('.frame-cap b')?.textContent || pretty(name);
    if (!seen(name)) return null;
    const task = kind === 'evidence', a = task ? (state?.projects || []).find(x => (x.tasks || []).some(t => t.id === p[0]))?.alias : p[0], of = task ? p[0] : p[1];
    return { ...(['ask', 'round', 'evidence'].includes(kind) && known(a) ? { a, id: `${of}/${name}` } : { a: '', id: p.join('/') }), src: u.href, title, on: 'page' };
  }
  function pictureLink(e) {
    const a = e.target.closest?.('#view a.frame[target="_blank"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return false;
    const x = linked(a);
    if (!x) return false;
    e.preventDefault();
    const list = [...(a.closest('.frames')?.querySelectorAll('a.frame') || [])].map(linked).filter(Boolean), i = list.findIndex(y => y.src === x.src);
    cover(i < 0 ? [x] : list, Math.max(0, i), a);
    return true;
  }
  const typing = () => /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName || '');

  // The phone's keyboard lies over the page: the conversation is as tall as what is left above it.
  function fit() {
    const v = window.visualViewport;
    if (!v || !el('tk')) return;
    const on = asScreen();
    root().style.setProperty('--vvh', `${v.height}px`);
    root().style.setProperty('--vvt', `${on ? v.offsetTop : 0}px`);
    el('tk').toggleAttribute('data-kb', on && window.innerHeight - v.height > 120);
    if (mode !== 'closed' && stick) toFoot();
  }
  function width(w) {
    const n = Math.round(Math.max(340, Math.min(560, w, window.innerWidth - 64 - 560)));
    root().style.setProperty('--tk-w', `${n}px`);
    el('tkGrip').setAttribute('aria-valuenow', String(n));
    store.set('atelier-talk-w', String(n));
    return n;
  }

  // Called once by app.js, when the page is signed in and before it first draws.
  function start() {
    const tk = el('tk');
    if (started || !tk) return;
    started = true;
    const ta = el('tkSay');
    document.addEventListener('click', e => {
      if (menu && !e.target.closest('#tkMenu, #tkWho')) { menu = false; drawHead(); }
      const b = e.target.closest('[data-tk]');
      if (b) { if (b.tagName !== 'A') e.preventDefault(); return void ACTS[b.dataset.tk]?.(b, e); }
      const t = e.target.closest('button[data-talk]');
      if (t) return toggle(t.dataset.talk);
      if (pictureLink(e)) return;
      if (e.target.closest('a[href^="#/"]')) beside(); // also a link to the page already behind it, which changes no address
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return; // that is what Escape closes
        if (menu) { menu = false; drawHead(); el('tkWho').focus(); }
        else if (viewer) closeView();
        else if (mode !== 'closed' && asScreen()) close();
        else if (document.activeElement === ta) el('view')?.focus({ preventScroll: true });
        return;
      }
      if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const r = [...el('tkMenu').querySelectorAll('button')], i = r.indexOf(document.activeElement);
        r[(i + (e.key === 'ArrowDown' ? 1 : -1) + r.length) % r.length]?.focus();
        return;
      }
      if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey && !e.altKey && !viewer && !typing() && !document.querySelector('dialog[open]') && el('tk')) { e.preventDefault(); toggle(''); }
    });
    ta.addEventListener('input', () => { const c = C(); c.draft.text = ta.value; keep(c); drawFoot(); grow(); });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !TOUCH.matches) { e.preventDefault(); send(); } });
    ta.addEventListener('paste', e => { if (e.clipboardData?.files.length) { e.preventDefault(); add(e.clipboardData.files); } });
    el('tkSend').addEventListener('pointerdown', e => e.preventDefault()); // the keyboard stays up while you send
    el('tkFile').addEventListener('change', e => { add([...e.target.files]); e.target.value = ''; ta.focus({ preventScroll: true }); });
    new MutationObserver(() => { if (mode !== 'closed') drawFoot(); }).observe(ta, { attributes: true, attributeFilter: ['class'] }); // Mic started or finished
    new MutationObserver(dress).observe(el('view'), { childList: true, subtree: true }); // a page drew itself, with its button bare
    let depth = 0;
    const isFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
    tk.addEventListener('dragenter', e => { if (!isFile(e)) return; e.preventDefault(); depth++; tk.classList.add('is-drop'); });
    tk.addEventListener('dragover', e => { if (isFile(e)) e.preventDefault(); });
    tk.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; tk.classList.remove('is-drop'); } });
    tk.addEventListener('drop', e => { if (!isFile(e)) return; e.preventDefault(); depth = 0; tk.classList.remove('is-drop'); add([...e.dataTransfer.files]); });

    // Your hand on the thread wins: a rise still running ends there and then, or it would pull you back to the foot.
    for (const by of ['wheel', 'touchstart', 'pointerdown', 'keydown']) sc().addEventListener(by, () => { const r = rise; rise = null; r?.cancel(); }, { passive: true });
    sc().addEventListener('scroll', () => { if (!rise) stick = atFoot(); jump(); if (sc().scrollTop < 400 && !stick) older(); }, { passive: true });
    // The box growing, a picture turning out to be upright: at the foot you stay at the foot.
    if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { if (mode !== 'closed' && stick && !rise) toFoot(); }); ro.observe(sc()); ro.observe(el('tkThread')); }
    tk.addEventListener('load', e => { const n = e.target, name = n.dataset?.name; if (n.tagName === 'IMG' && name && n.naturalHeight > n.naturalWidth && !tall.has(name)) { tall.add(name); drawThread(); } }, true);
    tk.addEventListener('loadedmetadata', e => { const n = e.target, name = n.dataset?.name, s = Math.round(n.duration); if (name && Number.isFinite(s) && !lengths.has(name)) { lengths.set(name, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); drawThread(); } }, true);
    // The addresses of pictures run out after half a day: ask for the page again, but not over and over.
    let asked = 0;
    tk.addEventListener('error', e => { if (e.target.dataset?.name && net === 'ok' && Date.now() - asked > 60_000) { asked = Date.now(); C().fresh = false; } }, true);

    const grip = el('tkGrip');
    let w = width(Number(store.get('atelier-talk-w')) || 400);
    grip.addEventListener('pointerdown', e => {
      grip.setPointerCapture(e.pointerId); grip.classList.add('is-drag');
      const x = e.clientX, from = w, move = v => { w = width(from + x - v.clientX); };
      const end = () => { grip.removeEventListener('pointermove', move); grip.classList.remove('is-drag'); };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end, { once: true }); grip.addEventListener('pointercancel', end, { once: true });
    });
    grip.addEventListener('dblclick', () => { w = width(400); });
    grip.addEventListener('keydown', e => { const d = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (d) { e.preventDefault(); w = width(w + d); } });

    Zoom.wire(el('tkOver'));
    // A reload under an open picture: the browser still says one lies over the page, and an area would wait for it to go.
    if (history.state?.tk === 'see') history.replaceState(null, '', location.href);
    // While a picture is open every key is its own: the page behind has J, K, T, arrows and more of the same.
    document.addEventListener('keydown', e => { if (Zoom.at() >= 0) { e.stopPropagation(); Zoom.key(e); } }, true);

    // Back on a phone closes the picture first, then the conversation; going on to a page and back finds it open.
    addEventListener('popstate', e => {
      const at = e.state?.tk;
      if (viewer && at !== 'see') unview();
      if (mode !== 'closed' && asScreen() && !at) hide();
      else if (mode === 'closed' && asScreen() && at === 'talk' && cur) open(cur, { push: false });
    });
    addEventListener('hashchange', () => {
      if (!location.hash.startsWith('#/see/')) camefrom = false;
      beside(); // gone to another page (a key, the palette, Back): it has to be seen
    });
    AS_SCREEN.addEventListener('change', () => { layers(); fit(); draw(); });
    addEventListener('resize', () => { if (mode !== 'closed') jump(); });
    window.visualViewport?.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('scroll', fit);
    addEventListener('online', () => { if (mode === 'closed') flushAll(); else tick(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); else clearTimeout(timer); });
  }
  // After the first overview: what was open before a reload opens again, and what was never sent goes.
  let resumed = false;
  function resume() {
    if (resumed || !started || !state) return;
    resumed = true;
    for (const { alias } of leads()) if (conv(alias).out.some(x => x.st === 'waiting')) flush(conv(alias));
    let was = null;
    try { was = JSON.parse(sessionStorage.getItem('atelier-talk-open') || 'null'); } catch { /* closed */ }
    if (was && known(was.cur) && (!asScreen() || history.state?.tk === 'talk')) open(was.cur, { push: false, focus: false, as: was.mode === 'full' ? 'full' : 'panel' });
  }

  return { start, resume, marks, open, button, about: thisBtn, show, look: cover, // An open picture counts too: the page must not reload itself for a new version under it.
    holds: n => !!viewer || !!n?.closest?.('#tk') };
})();
