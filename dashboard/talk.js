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
  let menu = false, viewer = null, viewerFrom = null, opener = null, started = false;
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
  function take(c, j, { older = false, whole = false } = {}) {
    const got = (j.messages || []).map(m => ({ ...m, files: (m.files || []).map(f => ({ ...f, src: src(j.viewPort, f.url) })), ...(m.about?.url && { about: { ...m.about, src: src(j.viewPort, m.about.url) } }) }));
    const have = new Map(c.list.map(m => [m.id, m]));
    // The newest page again after a long time away, with messages missing between: start from it, and scroll back for the rest.
    if (whole && c.list.length && got.length && num(got[0].id) > num(c.list.at(-1).id) + 1) { c.list = []; have.clear(); }
    let news = 0;
    for (const m of got) {
      if (have.has(m.id)) { Object.assign(have.get(m.id), { files: m.files, about: m.about }); continue; }
      c.list.push(m);
      if (m.from === 'lead' && !older) news++;
    }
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
  // A picture's address: from this page's own memory, the conversation's files, an item waiting in the Inbox (which
  // has its caption), or what the server said a message is about (which is what survives a reload).
  function findPicture(a, id) {
    const at = things.get(`${a}/${id}`);
    if (at) return at;
    const files = (convs.get(a)?.list || []).flatMap(m => m.files);
    // The lead may name the file as it knows it (shot.png); it was stored as shot-3f9a1c2b.png.
    const f = files.findLast(x => x.name === id) || (!id.includes('/') && files.findLast(x => plainName(x.name) === id));
    if (f) return { src: local.get(f.name) || f.src, title: f.caption || pretty(f.name) };
    const [ask, name] = id.split('/');
    const q = name && (state?.queue || []).find(x => x.project === a && x.ask?.id === ask)?.ask;
    const g = q && (q.files || []).find(x => x.name === name);
    if (g) return { src: src(q.viewPort, g.url), title: q.captions?.[name] || pretty(name) };
    const on = (convs.get(a)?.list || []).findLast(m => m.about?.id === id && m.about.src)?.about;
    return on ? { src: on.src, title: pretty(id) } : null;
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
      return `<button type="button" class="tk-row${n ? ' is-new' : ''}" data-tk="switch" data-id="${esc(a)}"${a === cur ? ' aria-current="true"' : ''}>${win(leadOf(a).state)}<span style="min-width:0"><b>${esc(a)}</b><small>${line}</small></span>${n ? `<span class="tk-new" role="img" aria-label="${n} new"></span>` : ''}</button>`;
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
    const c = C(), l = leadOf(cur), isFull = mode === 'full', others = leads().some(p => p.alias !== cur && unread(p.alias));
    const [w, cls] = net === 'lost' ? ['No connection', ''] : { idle: ['Ready', ''], reading: ['Reading', ' is-active'], working: ['Working', ' is-active'], off: ['Off', ''] }[l.state] || ['', ''];
    const name = `${esc(c.alias)} lead`, side = isFull ? 'Put it beside the page' : 'Full view';
    fill(el('tkHead'), `<button type="button" class="tk-ib tk-back" data-tk="close" aria-label="Back">${I('chevron-left')}</button>
      <button type="button" class="tk-who" id="tkWho" data-tk="menu" aria-haspopup="true" aria-expanded="${menu}" aria-label="${name}, ${w}. Switch to another project${others ? ', one has a new message' : ''}">${win(net === 'lost' ? 'off' : l.state)}<span style="min-width:0"><span class="n"><span>${name}</span><span class="sw">${I('chevron-down')}${others ? '<i class="tk-new"></i>' : ''}</span></span><span class="s${cls}">${w}</span></span></button>
      <div class="end"><button type="button" class="tk-ib tk-full" data-tk="full" aria-label="${side}" title="${side}">${I(isFull ? 'side' : 'wide')}</button><button type="button" class="tk-ib tk-x" data-tk="close" aria-label="Close" title="Close (T)">${I('x')}</button></div>`);
    el('tkMenu').hidden = !menu;
    fill(el('tkMenu'), menu ? `<div class="tk-list">${rows()}</div>` : '');
    fill(el('tkSide'), isFull ? `<h2>Leads</h2><div class="tk-list" style="padding:0">${rows()}</div>` : '');
    el('tk').setAttribute('aria-label', `Talk with the ${c.alias} lead`);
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
  const fullSize = t => `<a class="link" href="${esc(t.src)}" target="_blank" rel="noopener">Full size ${I('external')}</a>`;
  function look(a, id, t, from) {
    things.set(`${a}/${id}`, t);
    if (!asScreen()) {
      beside();
      camefrom = true;
      if (location.hash !== seeHash(a, id)) location.hash = seeHash(a, id);
      return fly(from, t, id, () => document.querySelector('#view [data-stage]'));
    }
    viewer = { a, id, t }; viewerFrom = from;
    const doc = ['doc', 'page'].includes(kindOf(id));
    el('tkOver').innerHTML = `<div class="bar"><b>${esc(t.title)}</b><button type="button" class="tk-ib" data-tk="unview" aria-label="Close">${I('x')}</button></div><div class="mid${doc ? ' is-doc' : ''}">${media(t, id)}</div><div class="ft">${fullSize(t)}${thisBtn(a, doc ? 'doc' : 'picture', id, t.title, 'btn-secondary btn-lg')}</div>`;
    history.pushState({ tk: 'see' }, '', location.href);
    layers();
    fly(from, t, id, () => el('tkOver').querySelector('[data-stage]'));
    el('tkOver').querySelector('[data-tk="unview"]').focus({ preventScroll: true });
  }
  let camefrom = false; // this page's own link brought you to #/see, so Back can use the history
  function unview() {
    if (!viewer) return;
    const { t, id } = viewer, stage = el('tkOver').querySelector('[data-stage]')?.getBoundingClientRect(), back = viewerFrom;
    viewer = null; viewerFrom = null;
    el('tkOver').innerHTML = '';
    layers();
    if (stage && back?.isConnected) fly(stage, t, id, () => back.querySelector('img, video') || back);
    (back?.isConnected ? back : mode !== 'closed' ? el('tkWho') : el('view'))?.focus({ preventScroll: true });
  }
  const closeView = () => { if (history.state?.tk === 'see') history.back(); else unview(); };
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
    const head = `<header class="hf-head"><a class="back" href="#/p/${enc(a)}/overview" data-tk="back">${I('chevron-left')}<span>Back</span></a><h1>${esc(title)}</h1><span class="end">${t?.src ? fullSize(t) + thisBtn(a, doc ? 'doc' : 'picture', id, title) : ''}${button(a)}</span></header>`;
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
  async function about(a, x, from) {
    if (!known(a)) return;
    const rect = viewer ? el('tkOver').querySelector('[data-stage]')?.getBoundingClientRect() : boxOf(document.querySelector('#view .vw [data-stage]') || from);
    const seeing = viewer;
    if (seeing) {
      viewer = null; viewerFrom = null;
      el('tkOver').innerHTML = '';
      if (mode === 'closed') history.replaceState({ tk: 'talk' }, '', location.href); // the picture's place in the history becomes the talk's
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
      const a = b.dataset.talk, news = a ? !!unread(a) : leads().some(p => unread(p.alias)), had = b.querySelector('.tk-new');
      const label = `Talk with ${a ? `the ${a} lead` : 'a lead'}${news ? ', new message' : ''}`, on = String(mode !== 'closed' && !asScreen() && (!a || a === cur));
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      if (b.getAttribute('aria-expanded') !== on) b.setAttribute('aria-expanded', on);
      if (news && !had) b.insertAdjacentHTML('beforeend', '<i class="tk-new"></i>'); else if (!news && had) had.remove();
    });
  }
  // The quiet marks in the sidebar, the rail and the phone's tabs, put in after app.js has drawn them.
  function marks() {
    if (!started) return;
    let any = false;
    for (const { alias } of leads()) {
      const n = unread(alias);
      any ||= !!n;
      for (const [bar, html] of [['side', `<span class="msg" role="img" aria-label="New message from the lead">${I('talk')}</span>`], ['rail', '<i class="tk-new"></i>']]) {
        const a = el(bar)?.querySelector(`a[href="#/p/${alias}/overview"]`), had = a?.querySelector('.msg, .tk-new');
        if (!a || !!had === !!n) continue;
        const label = (a.getAttribute('aria-label') || alias).replace(', new message from the lead', '');
        a.setAttribute('aria-label', n ? `${label}, new message from the lead` : label);
        if (had) had.remove(); else if (bar === 'side') a.querySelector('.count')?.insertAdjacentHTML('beforebegin', html); else a.insertAdjacentHTML('beforeend', html);
      }
    }
    const tabs = el('tabs');
    if (tabs && leads().length) {
      const html = `<button type="button" class="tk-tab" data-talk="" aria-label="Talk${any ? ', new message' : ''}">${I('talk')}Talk${any ? '<i class="tk-new"></i>' : ''}</button>`;
      tabs.querySelector('.tk-tab')?.remove();
      tabs.children[1]?.insertAdjacentHTML('afterend', html);
    }
    dress();
    if (mode !== 'closed') drawHead();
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
    file: b => { const t = findPicture(cur, b.dataset.id); if (t?.src) look(cur, b.dataset.id, t, b); },
    this: b => {
      const d = b.dataset, box = b.closest('dialog'), from = box?.querySelector('img, video')?.getBoundingClientRect();
      if (d.src) things.set(`${d.project}/${d.id}`, { src: d.src, title: d.label });
      box?.close(); // a task's picture viewer: the conversation can't be reached under it
      about(d.project, { kind: d.kind, id: d.id, label: d.label || '' }, from);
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
  // A picture or recording shown anywhere on a page (an Inbox item, a thread in Messages): it opens in Atelier, where
  // it can be talked about, instead of a new tab. Its address says what it belongs to. Ctrl or a middle click still
  // opens a tab, and so does "Full size".
  function pictureLink(e) {
    const a = e.target.closest?.('#view a.frame[target="_blank"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return false;
    let u; try { u = new URL(a.href); } catch { return false; }
    const [, kind, , ...p] = u.pathname.split('/').map(decodeURIComponent), name = p.at(-1);
    if (!['ask', 'round', 'evidence'].includes(kind) || !['picture', 'video'].includes(kindOf(name || ''))) return false;
    const [alias, of] = kind === 'evidence' ? [(state?.projects || []).find(x => (x.tasks || []).some(t => t.id === p[0]))?.alias, p[0]] : [p[0], p[1]];
    if (!known(alias)) return false;
    e.preventDefault();
    look(alias, `${of}/${name}`, { src: a.href, title: a.querySelector('.frame-cap b')?.textContent || pretty(name) }, a);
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

    // Pull an open picture down to close it.
    let py = null;
    const over = el('tkOver'), mid = () => over.querySelector('.mid');
    over.addEventListener('pointerdown', e => { if (!e.target.closest('button, a, video, .is-doc')) py = e.clientY; });
    over.addEventListener('pointermove', e => { if (py == null || !mid()) return; const d = Math.max(0, e.clientY - py); mid().style.transform = `translateY(${d}px) scale(${1 - Math.min(d, 300) / 1500})`; });
    const drop = e => { if (py == null) return; const d = e.clientY - py; py = null; if (d > 90 && e.type === 'pointerup') closeView(); else if (mid()) mid().style.transform = ''; };
    addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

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

  return { start, resume, marks, open, button, about: thisBtn, show, holds: n => !!n?.closest?.('#tk') };
})();
