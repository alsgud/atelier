/* Working sample of talking with a project's lead. Everything here is made up and stays on the page: the lead's answers
   are a short script, files you add are only read by this browser, and speaking types sample words.
   Address options (for screenshots): ?state=<name>&theme=light&bar=0&kb=1&motion=reduce */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = new URLSearchParams(location.search);
  const PHONE = matchMedia('(max-width: 767px)'), CALM = matchMedia('(prefers-reduced-motion: reduce)');
  if (Q.get('theme') === 'light') document.documentElement.dataset.theme = 'light';
  if (Q.get('motion') === 'reduce') document.documentElement.dataset.motion = 'reduce';
  const calm = () => CALM.matches || document.documentElement.dataset.motion === 'reduce';
  const token = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ms = n => parseFloat(token(n)) || 0;

  /* ── Icons this design adds (24 grid, same stroke as icons.js) ── */
  const NEW = {
    talk: '<path d="M5.5 18.5 4 21l3.6-1.6c1.3.6 2.8 1 4.4 1 4.7 0 8.5-3.4 8.5-7.7S16.7 5 12 5 3.5 8.4 3.5 12.7c0 2.2 1 4.2 2 5.8z"/>',
    send: '<path d="M12 19V5.5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v13.5M6 13l6 6 6-6"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
    pause: '<path d="M9 6v12M15 6v12"/>',
    wide: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6"/>',
    side: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
  };
  document.body.insertAdjacentHTML('afterbegin', `<svg style="display:none">${Object.entries(NEW).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join('')}</svg>`);
  const I = window.icon;
  const win = s => `<svg class="tk-win" data-s="${s}" viewBox="0 0 18 22" aria-hidden="true"><path class="glass" d="M2 21V9a7 7 0 0 1 14 0v12z"/><path d="M2 21V9a7 7 0 0 1 14 0v12z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path class="bars" d="M9 2v19M2 11h14" stroke-width="1.25" fill="none"/></svg>`;
  const mark = n => `<svg width="${n}" height="${n}" viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 22V11.5a7.5 7.5 0 0 1 15 0V22z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M16 4v18" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M7 24.5h17l5 6.5H12z" style="fill:var(--brand-accent)"/></svg>`;

  /* ── The things you can talk about ── */
  const T = {
    night: { kind: 'picture', title: 'Shelf at night', sub: 'Home page, first try' },
    morning: { kind: 'picture', title: 'Morning table', sub: 'Home page, second try' },
    dusk: { kind: 'picture', title: 'Shelf at dusk', sub: 'Home page, lighter shelf' },
    mug: { kind: 'picture', title: 'IMG_2041.jpg', sub: 'From you', tall: true },
    glaze: { kind: 'video', title: 'Glaze turning', sub: 'Short film for the top of the page', len: '0:12' },
    words: { kind: 'doc', title: 'Words for the shop', sub: 'Document, 1 page' },
    home: { kind: 'ask', title: 'Which home page should the shop open with?', sub: 'Decision in your Inbox' },
    nameless: { kind: 'ask' }, // an item the server no longer knows: it comes without a title
  };
  const src = id => T[id]?.src || window.PICS[id];

  /* ── Sample conversations ── */
  const m = (id, from, at, text, x = {}) => ({ id, from, at, text, ...x });
  const START = () => [
    m('k1', 'owner', 'Yesterday 21:14', 'Can we have a home page that feels like walking into the studio, not a web shop?'),
    m('k2', 'lead', 'Yesterday 21:16', 'Yes. The designer is drawing two: the shelf in the studio at night, and a table set for the morning. You’ll have both tomorrow.'),
    m('k3', 'lead', 'Today 09:02', 'Both are ready. I think the shelf feels more like the studio, but the table is easier to read on a phone.', { files: [{ id: 'night', caption: 'Shelf at night' }, { id: 'morning', caption: 'Morning table' }] }),
  ];
  const LONG = 'Here is where the shop stands.\n\nThe home page has two versions ready, and one decision is waiting for you. The basket works from start to finish: I bought a bowl with a test card, changed the address halfway, and the order arrived once with the right total.\n\nTwo things are slower than I would like. Photos of the pots are large, so the shelf takes three seconds on a phone. A builder is making smaller copies now. The workshop calendar still shows last year’s dates, because the studio’s list hasn’t been updated. I need the new dates from you, any format is fine.\n\nNext I plan to finish the wording, then try the whole shop on an old phone, then ask you to look at it before anyone else does. Nothing goes public until you say so.';
  const longTalk = () => {
    const a = ['Morning. What happened overnight?', 'The basket is finished and tested. The builder found that an empty basket showed a total of “NaN”, and fixed it.', 'Good. And the calendar?', 'Waiting on the new dates from you.', 'I’ll find them tonight', 'No rush. Nothing else depends on them until Thursday.', 'Is the “See the shelf” button too small on my phone?', 'It was 38 pixels tall. It’s 48 now.', 'Better', 'Good. I’ve asked for the same on the workshop page.', 'What’s left before I can show my sister?', LONG];
    return [...START(), ...a.map((t, i) => m('l' + i, i % 2 ? 'lead' : 'owner', `Today ${String(9 + (i >> 2)).padStart(2, '0')}:${String(20 + i * 3)}`, t))];
  };
  const mk = (alias, messages, lead = { state: 'idle' }, x = {}) => ({ alias, messages, lead, draft: { text: '', files: [], about: null }, unread: 0, pos: null, ...x });
  const S = { cur: 'kiln', view: 'ask:home', back: 'project', talk: 'closed', net: 'ok', answered: null, hearing: false, menu: false, viewer: null, convs: {}, seq: 100, turn: 0, w: 400, loading: false };
  const reset = () => {
    S.convs = {
      kiln: mk('kiln', START()),
      tidewatch: mk('tidewatch', [m('t1', 'owner', 'Today 08:40', 'Are the tide times right for the south coast?'), m('t2', 'lead', 'Today 08:52', 'They were an hour out after the clocks changed. Fixed, and checked against the harbour’s own table for the next 30 days.')], { state: 'working', line: 'Checking the harbour tables', since: '6 min' }, { unread: 1 }),
      birdsong: mk('birdsong', [], { state: 'off' }),
    };
    Object.assign(S, { withdrawn: false, cur: 'kiln', view: 'ask:home', back: 'project', talk: 'closed', net: 'ok', answered: null, hearing: false, menu: false, viewer: null, turn: 0, loading: false });
  };
  const C = () => S.convs[S.cur];
  const now = () => 'Today ' + new Date().toTimeString().slice(0, 5);

  /* ── Drawing: keyed, so nothing that hasn't changed is redrawn or animates again ── */
  function patch(box, items) {
    const had = new Map([...box.children].map(el => [el.dataset.k, el]));
    let at = null;
    for (const [k, html] of items) {
      let el = had.get(k);
      if (!el || el._h !== html) {
        const t = document.createElement('template'); t.innerHTML = html.trim();
        const n = t.content.firstElementChild; n.dataset.k = k; n._h = html;
        if (el) { morph(el, n); el._h = html; } else el = n;
      }
      had.delete(k);
      const next = at ? at.nextElementSibling : box.firstElementChild;
      if (next !== el) box.insertBefore(el, next);
      at = el;
    }
    had.forEach(el => el.remove());
  }
  // Same message, new state: keep the node, swap only the parts that differ.
  function morph(a, b) {
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== 'data-k') a.removeAttribute(name);
    for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    const x = [...a.children], y = [...b.children];
    if (!y.length && !x.length) { if (a.textContent !== b.textContent) a.textContent = b.textContent; return; }
    if (x.length === y.length && x.every((e, i) => e.tagName === y[i].tagName)) x.forEach((e, i) => { if (e.outerHTML !== y[i].outerHTML) e.replaceWith(y[i]); });
    else a.replaceChildren(...b.childNodes);
  }

  const aboutChip = (id, tag = 'button') => { const t = T[id]; return `<${tag} class="tk-about"${tag === 'button' ? ` type="button" data-open="${id}" aria-label="About ${esc(t.title)}. Open it"` : ''}>${t.kind === 'picture' || t.kind === 'video' ? `<img class="th" src="${src(id)}" alt="">` : `<span class="th">${I(t.kind === 'doc' ? 'log' : 'inbox')}</span>`}<span>${esc(t.title)}<small>${esc(t.sub)}</small></span>`; };
  const picBtn = (f, alone) => {
    const t = T[f.id];
    if (t.kind === 'doc') return aboutChip(f.id) + '</button>';
    return `<button type="button" class="tk-pic${t.tall ? ' tall' : ''}" data-open="${f.id}" aria-label="${t.kind === 'video' ? 'Play' : 'Open'} ${esc(f.caption || t.title)}"><span class="im"><img src="${src(f.id)}" alt="">${t.kind === 'video' ? `<span class="play">${I('play')}${t.len || 'Play'}</span>` : ''}</span>${f.caption ? `<span class="cap">${esc(f.caption)}</span>` : ''}</button>`;
  };
  const askCard = id => !T[id].title ? `<button type="button" class="tk-text" data-open="${id}" style="justify-self:start">See it in the Inbox</button>`
    : S.withdrawn ? `<div class="tk-ask is-gone"><span class="k">No longer needed</span><b>${esc(T[id].title)}</b><button type="button" class="tk-text" data-open="${id}" style="justify-self:start">See it in the Inbox</button></div>`
    : S.answered ? `<div class="tk-ask is-done"><span class="k">${I('check')}You chose ${esc(S.answered)}</span><b>${esc(T[id].title)}</b><button type="button" class="tk-text" data-open="${id}" style="justify-self:start">See the decision</button></div>`
    : `<div class="tk-ask"><span class="k"><span class="dot dot-needs"></span>Needs your decision</span><b>${esc(T[id].title)}</b><button type="button" class="btn btn-secondary" data-open="${id}">Open in Inbox</button></div>`;

  const RC = { sending: 'Sending…', received: 'Received', read: 'Read', queued: 'Received. The lead reads it after this step.', kept: 'Received. Waits here until the lead starts.', waiting: 'Not sent yet. Goes when you’re back online.' };
  function msg(x, prev, last) {
    const more = prev && prev.from === x.from && !x.gap, me = x.from === 'owner';
    const cls = `tk-m ${me ? 'me' : 'lead'}${more ? ' is-more' : ''}${last ? ' is-last' : ''}${['sending', 'waiting'].includes(x.st) ? ' is-wait' : ''}${x.st === 'failed' ? ' is-bad' : ''}`;
    const long = !me && x.text.length > 420 && !x.open;
    const F = x.files || [], pics = F.filter(f => T[f.id].kind !== 'doc'), docs = F.filter(f => T[f.id].kind === 'doc');
    const files = (pics.length ? `<div class="tk-pics${pics.length > 1 ? ' n2' : ''}">${pics.map(f => picBtn(f)).join('')}</div>` : '') + docs.map(f => picBtn(f)).join('');
    const rc = me && x.st === 'failed' ? `<div class="tk-rc is-bad"><span>${I('alert')}Not sent</span><button type="button" class="tk-text" data-again="${x.id}">Send again</button><button type="button" class="tk-text" data-edit="${x.id}">Edit</button></div>`
      : me && last && RC[x.st] ? `<div class="tk-rc"><span>${RC[x.st]}</span></div>` : '';
    return `<div class="${cls}"><span class="sr-only">${me ? 'You' : `${S.cur} lead`}, ${esc(x.at)}</span>${x.about ? aboutChip(x.about) + '</button>' : ''}${x.text ? `<div class="tk-t${long ? ' is-long' : ''}">${esc(x.text)}</div>` : ''}${long ? `<button type="button" class="tk-text" data-more="${x.id}">Read the rest</button>` : ''}${files}${x.ask ? askCard(x.ask) : ''}${rc}</div>`;
  }

  const STATE = c => S.net === 'lost' ? ['No connection', ''] : { idle: ['Ready', ''], reading: ['Reading', 'is-active'], working: ['Working', 'is-active'], off: ['Off', ''] }[c.lead.state];
  const starts = ['What are you working on?', 'What do you need from me?', 'Show me the latest pictures'];
  function drawThread() {
    const c = C(), L = c.messages, out = [];
    if (S.loading) { patch($('thread'), [['sk', `<div role="status"><span class="sr-only">Loading the conversation</span>${[['55%', 0], ['80%', 0], ['64%', 0], ['40%', 1], ['72%', 0], ['50%', 0]].map(([w, r]) => `<div class="tk-sk" style="width:${w};${r ? 'margin:24px 0 24px auto;height:36px' : ''}"></div>`).join('')}</div>`]]); return; }
    if (!L.length) out.push(['empty', `<div class="tk-empty"><h2>This is where you and the ${S.cur} lead talk</h2><p>Ask anything, or say what you want changed. Add pictures and files as you go. It all stays here, on your PC and your phone.</p><div class="tk-starts">${starts.map(s => `<button type="button" data-start="${esc(s)}">${esc(s)}${I('chevron-right')}</button>`).join('')}</div></div>`]);
    if (c.earlier) out.push(['earlier', `<div class="tk-time" role="status">Loading earlier messages…</div>`]);
    const lastMe = L.map(x => x.from).lastIndexOf('owner'), answered = lastMe >= 0 && L.slice(lastMe + 1).some(x => x.from === 'lead');
    L.forEach((x, i) => {
      const p = L[i - 1], day = x.at.split(' ')[0], pd = p?.at.split(' ')[0];
      const mins = t => { const [h, n] = t.split(' ')[1].split(':'); return h * 60 + +n; };
      x.gap = !p || day !== pd || mins(x.at) - mins(p.at) > 15;
      if (c.newFrom === x.id) out.push(['new', '<div class="tk-newline">New</div>']);
      if (x.gap) out.push(['tm' + x.id, `<div class="tk-time">${esc(x.at)}</div>`]);
      out.push([x.id, msg(x, p, i === lastMe && !answered || (i === L.length - 1 && x.from === 'owner'))]);
    });
    if (S.net === 'ok' && ['reading', 'working'].includes(c.lead.state)) out.push(['now', `<div class="tk-now">${win(c.lead.state)}<span class="ln">${esc(c.lead.state === 'reading' ? 'Reading your message' : c.lead.line)}</span>${c.lead.since ? `<span class="tm">${c.lead.since}</span>` : ''}</div>`]);
    patch($('thread'), out);
  }
  const rowHTML = c => {
    const last = c.messages.at(-1), d = c.draft.text.trim() || (c.draft.files.length || c.draft.about ? 'something added' : '');
    const line = c.alias !== S.cur && d ? `<i>Draft:</i> ${esc(d)}` : last ? esc((last.from === 'owner' ? 'You: ' : '') + (last.text || 'Sent a picture')) : 'Nothing said yet';
    return `<button type="button" class="tk-row${c.unread ? ' is-new' : ''}" data-conv="${c.alias}"${c.alias === S.cur ? ' aria-current="true"' : ''}>${win(c.lead.state)}<span style="min-width:0"><b>${c.alias}</b><small>${line}</small></span>${c.unread ? `<span class="tk-new" role="img" aria-label="${c.unread} new"></span>` : ''}</button>`;
  };
  function drawHead() {
    const c = C(), [w, cls] = STATE(c), full = S.talk === 'full';
    const others = Object.values(S.convs).some(x => x.alias !== S.cur && x.unread);
    $('tkHead').innerHTML = `<button type="button" class="tk-ib tk-back" data-close aria-label="Back">${I('chevron-left')}</button>
      <button type="button" class="tk-who" id="who" aria-haspopup="true" aria-expanded="${S.menu}" aria-label="${S.cur} lead, ${w}. Switch to another project${others ? ', one has a new message' : ''}">${win(S.net === 'lost' ? 'off' : c.lead.state)}<span style="min-width:0"><span class="n"><span>${S.cur} lead</span><span class="sw">${I('chevron-down')}${others ? '<i class="tk-new"></i>' : ''}</span></span><span class="s ${cls}">${w}</span></span></button>
      <div class="end"><button type="button" class="tk-ib tk-full" data-full aria-label="${full ? 'Put it beside the page' : 'Full view'}" title="${full ? 'Put it beside the page' : 'Full view'}">${I(full ? 'side' : 'wide')}</button><button type="button" class="tk-ib tk-x" data-close aria-label="Close" title="Close (T)">${I('x')}</button></div>`;
    const rows = Object.values(S.convs).map(rowHTML).join('');
    $('tkMenu').innerHTML = `<div class="tk-list">${rows}</div>`; $('tkMenu').hidden = !S.menu;
    $('tkSide').innerHTML = `<h2>Leads</h2><div class="tk-list" style="padding:0">${rows}</div>`;
  }
  const tooLong = d => d.text.length > 20000;
  function drawFoot() {
    const c = C(), d = c.draft, ta = $('say');
    const note = S.hearing ? `<div class="tk-hear" role="status">Listening. Your words appear below.</div>`
      : S.net === 'lost' ? `<div class="tk-note" role="status"><span><b>No connection.</b> Trying again. What you write is kept.</span></div>`
      : c.lead.state === 'off' ? `<div class="tk-note"><span><b>The lead is off.</b> Your messages are kept for when it starts.</span><button type="button" class="btn btn-secondary btn-sm" data-start-lead>Start the lead</button></div>`
      : tooLong(d) ? `<div class="tk-note is-bad" role="status"><span><b>That’s too long to send.</b> Shorten it to 20,000 characters.</span></div>`
      : c.badFile ? `<div class="tk-note is-bad" role="alert"><span><b>${esc(c.badFile[0])}</b> ${esc(c.badFile[1])}</span><button type="button" class="tk-ib" data-nobad aria-label="Dismiss">${I('x')}</button></div>` : '';
    if ($('note')._h !== note) { $('note').innerHTML = note; $('note')._h = note; }
    const w = `${d.about ? aboutChip(d.about, 'div') + `<button type="button" class="tk-ib" data-noabout aria-label="Remove ${esc(T[d.about].title)}">${I('x')}</button></div>` : ''}${d.files.map((f, i) => `<div class="tk-file${f.up != null ? ' is-up' : ''}">${T[f.id].kind === 'doc' ? `<span class="pdf">${I('log')}PDF</span>` : T[f.id].blobVideo ? `<video src="${src(f.id)}" muted></video>` : `<img src="${src(f.id)}" alt="${esc(T[f.id].title)}">`}${f.up != null ? `<span class="up" role="progressbar" aria-label="Adding ${esc(T[f.id].title)}" aria-valuenow="${Math.round(f.up * 100)}"><i style="--v:${f.up}"></i></span>` : ''}<button type="button" data-nofile="${i}" aria-label="Remove ${esc(T[f.id].title)}"><i>${I('x')}</i></button></div>`).join('')}`;
    if ($('with')._h !== w) { $('with').innerHTML = w; $('with')._h = w; }
    if (ta.value !== d.text) ta.value = d.text;
    ta.placeholder = S.hearing ? 'Listening…' : `Message the ${S.cur} lead`;
    ta.setAttribute('aria-label', `Message the ${S.cur} lead`);
    $('send').hidden = !(d.text.trim() || d.files.length || d.about);
    const up = d.files.some(f => f.up != null); $('send').setAttribute('aria-disabled', up || tooLong(d)); $('send').title = up ? 'Ready when your files are added' : tooLong(d) ? 'Too long to send' : 'Send (Enter)';
    $('mic').classList.toggle('is-on', S.hearing); $('mic').innerHTML = I(S.hearing ? 'stop' : 'mic');
    $('mic').setAttribute('aria-label', S.hearing ? 'Stop listening' : 'Speak instead of typing'); $('mic').title = $('mic').getAttribute('aria-label');
    $('tk').classList.toggle('is-hearing', S.hearing);
  }

  /* ── The sample app ── */
  const pic = (id, a = '') => `<button type="button" class="frame" data-open="${id}"><span class="frame-img" style="display:block"><img src="${src(id)}" alt=""></span><span class="frame-cap"><b>${esc(T[id].title)}</b>${a}</span></button>`;
  const talkBtn = () => { const u = C().unread; return `<button type="button" class="btn btn-secondary btn-sm" data-talk aria-expanded="${S.talk === 'panel'}" aria-label="Talk with the ${S.cur} lead${u ? ', new message' : ''}">${I('talk')}Talk${u ? '<i class="tk-new"></i>' : ''}</button>`; };
  const talkThis = id => `<button type="button" class="btn btn-secondary btn-sm" data-this="${id}">${I('talk')}Talk about this</button>`;
  function drawPage() {
    const [k, id] = S.view.split(':'), done = S.answered, gone = S.withdrawn, over = done || gone; let h = '';
    if (k === 'ask') h = `<header class="hf-head"><h1>Inbox</h1><span class="sum">${over ? 'Nothing needs you' : '1 waiting <i>· 1 needs you now</i>'}</span><div class="end">${talkBtn()}</div></header>
      <div class="in"><section class="focus"><div class="focus-head"><div class="eyebrow">${done ? `<span class="kind" style="color:var(--done)">${I('check')}You chose ${esc(done)}</span>` : gone ? '<span>No longer needed</span>' : '<span class="is-needs"><span class="dot dot-needs"></span>Needs you now</span>'}<span class="sep">·</span><span>kiln</span></div><h2 class="title-display">Which home page should the shop open with?</h2></div>
      <div class="focus-body"><p class="lede">Both are finished. The shelf feels more like the studio; the table is easier to read on a phone.</p><div class="frames">${pic('night')}${pic('morning')}</div></div>
      <div class="dock">${done ? `<div class="dock-row"><span class="dock-msg is-done">${I('check')}The builder starts on ${esc(done)} now</span><button type="button" class="btn btn-ghost" data-undo>Undo</button></div>` : gone ? `<div class="dock-row"><span class="dock-msg">The lead took this question back. There’s nothing to decide.</span></div>` :`<div class="dock-row"><button type="button" class="btn btn-primary" data-pick="Shelf at night">Use the shelf</button><button type="button" class="btn btn-secondary" data-pick="Morning table">Use the table</button><button type="button" class="btn btn-ghost talk-this" data-this="home">${I('talk')}Talk about this</button></div>`}</div></section>
      <aside class="queue"><div class="queue-group"><div class="queue-head${over ? '' : ' is-needs'}">${done ? 'Decided today' : gone ? 'Closed today' : 'Needs you now'}<span class="n">1</span></div><div class="q" aria-current="true"><b>Which home page should the shop open with?</b><small>kiln, ${done ? 'you chose ' + esc(done) : gone ? 'no longer needed' : 'decision'}</small></div></div></aside></div>`;
    else if (k === 'project') h = `<header class="hf-head"><h1>${S.cur}</h1><span class="sum">Lead ${C().lead.state === 'off' ? 'off' : 'on'}</span><div class="end">${talkBtn()}</div></header><div class="pg">${S.cur === 'kiln' ? `<div><h2 class="title-display" style="font-weight:400">The shop works. Its front door is waiting for you.</h2></div><section><h2>Latest pictures</h2><div class="frames">${pic('night')}${pic('morning')}</div></section><section><h2>Documents</h2><button type="button" class="d-row" data-open="words">${I('log')}Words for the shop<small>Today</small></button></section>` : `<h2 class="title-display" style="font-weight:400">${S.cur === 'tidewatch' ? 'Tide times are being checked against the harbours.' : 'Nothing is running here yet.'}</h2>`}</div>`;
    else { const t = T[id]; h = `<header class="hf-head"><button type="button" class="back" data-back>${I('chevron-left')}Back</button><h1>${esc(t.title)}</h1><div class="end">${talkThis(id)}</div></header>${t.kind === 'doc' ? docHTML() : `<div class="vw-stage">${t.kind === 'video' ? vidHTML(id) : `<img src="${src(id)}" alt="${esc(t.title)}" data-stage>`}</div>`}`; }
    if ($('main')._h !== h) { $('main').innerHTML = h; $('main')._h = h; }
    const nav = [['ask:home', 'inbox', 'Inbox'], ['', 'office', 'Office'], ['', 'activity', 'Activity']], anyNew = Object.values(S.convs).some(c => c.unread);
    $('side').innerHTML = `<span class="brand"><span class="lockup">${mark(20)}Atelier</span></span><nav class="nav" aria-label="Places">${nav.map(([v, i, t]) => `<a class="nav-item" href="#" data-go="${v}"${k === 'ask' && t === 'Inbox' && S.talk !== 'full' ? ' aria-current="page"' : ''}>${I(i)}${t}${t === 'Inbox' && !over ? '<span class="count is-needs">1</span>' : ''}</a>`).join('')}</nav>
      <nav class="nav" aria-label="Projects">${Object.values(S.convs).map(c => `<a class="nav-item" href="#" data-proj="${c.alias}"${c.alias === S.cur && (k !== 'ask' || S.talk === 'full') ? ' aria-current="page"' : ''}><span class="dot${c.lead.state === 'off' ? '' : ' dot-active'}"></span>${c.alias}${c.unread ? `<span class="msg" role="img" aria-label="New message from the lead">${I('talk')}</span>` : ''}${c.alias === 'kiln' && !over ? `<span class="count is-needs">1</span>` : ''}</a>`).join('')}</nav>`;
    $('rail').innerHTML = `<a href="#" data-go="ask:home" aria-label="Atelier">${mark(22)}</a>${nav.map(([v, i, t]) => `<a href="#" data-go="${v}" aria-label="${t}"${k === 'ask' && t === 'Inbox' ? ' aria-current="page"' : ''}>${I(i)}</a>`).join('')}${Object.values(S.convs).map(c => `<a href="#" data-proj="${c.alias}" aria-label="${c.alias}${c.unread ? ', new message' : ''}">${c.alias.slice(0, 2)}${c.unread ? '<i class="tk-new"></i>' : ''}</a>`).join('')}`;
    $('top').innerHTML = `<span class="lockup">${mark(20)}Atelier</span>`;
    $('tabs').innerHTML = [['ask:home', 'inbox', 'Inbox'], ['', 'office', 'Office'], ['talk', 'talk', 'Talk'], ['project', 'projects', 'Projects'], ['', 'activity', 'Activity']].map(([v, i, t]) => `<button type="button" ${v === 'talk' ? 'data-talk' : `data-go="${v}"`}${(k === 'ask' && t === 'Inbox') || (k !== 'ask' && t === 'Projects') ? ' aria-current="page" style="color:var(--text)"' : ''} aria-label="${t}${v === 'talk' && anyNew ? ', new message' : ''}">${I(i)}${t}${v === 'talk' && anyNew ? '<i class="tk-new"></i>' : ''}</button>`).join('');
  }
  const docHTML = () => `<article class="doc"><h1>Words for the shop</h1><p>Short, warm and exact. We say what a pot is for before what it is made of.</p><h2>The front page</h2><p>“Made slowly, by the marsh.” One button: “See the shelf”.</p><h2>A pot’s page</h2><p>Start with the size of the hand that holds it. “Fits two hands and a lot of soup.” Then the clay, the glaze and the firing, in one line.</p><h2>When something is sold</h2><p>“This one has gone home with someone. The next firing is on the 14th.”</p></article>`;
  const vidHTML = id => T[id].blobVideo ? `<video src="${src(id)}" controls playsinline style="max-width:100%;max-height:70vh"></video>` : `<div class="vid"><div class="scr"><img src="${src(id)}" alt="${esc(T[id].title)}" data-stage><span class="sheen"></span></div><div class="ctl"><button type="button" class="tk-ib" data-play aria-label="Play">${I('play')}</button><span class="trk"><i></i></span><span class="len">0:00 / 0:12</span></div></div>`;
  function drawViewer() {
    const v = $('over'), id = S.viewer, over = PHONE.matches && S.talk !== 'closed';
    // Only the top layer can be reached: the picture, else the talk, else the page. The picture's screen shows at every width, so this holds when the phone is turned
    v.hidden = !id; $('tk').inert = !!id; $('main').inert = $('tabs').inert = !!id || over;
    if (!id) { v.innerHTML = ''; v._id = null; return; }
    if (v._id === id) return; v._id = id; // an answer arriving underneath never restarts a video
    const t = T[id];
    v.innerHTML = `<div class="bar"><b>${esc(t.title)}</b><button type="button" class="tk-ib" data-unview aria-label="Close">${I('x')}</button></div><div class="mid${t.kind === 'doc' ? ' is-doc' : ''}">${t.kind === 'doc' ? docHTML() : t.kind === 'video' ? vidHTML(id) : `<img src="${src(id)}" alt="${esc(t.title)}" data-stage>`}</div><div class="ft"><span>${esc(t.sub)}</span><button type="button" class="btn btn-secondary btn-lg" data-this="${id}">${I('talk')}Talk about this</button></div>`;
  }

  /* ── Scroll: stays at the foot when you are there, never moves when you are reading above ── */
  let rising = 0; // while the thread slides up, its shifted box makes the list look longer than it is: we are still at the foot
  const sc = $('scroll'), atFoot = () => rising > 0 || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 60;
  let missed = 0;
  const jump = () => { const j = $('jump'); if (S.loading || atFoot()) { missed = 0; j.hidden = true; return; } j.hidden = false; const h = `${I('down')}${missed ? `${missed} new` : 'Latest'}`; if (j.innerHTML !== h) j.innerHTML = h; };
  sc.addEventListener('scroll', jump, { passive: true });
  function draw({ arrive } = {}) {
    const foot = atFoot(), h0 = $('thread').offsetHeight;
    const t = S.talk, tk = $('tk'), was = tk.hidden;
    document.querySelector('.hf').dataset.talk = t; tk.hidden = t === 'closed'; tk.setAttribute('aria-label', `Talk with the ${S.cur} lead`);
    document.body.classList.toggle('is-talking', t !== 'closed');
    drawPage(); drawHead(); drawThread(); drawFoot(); drawViewer();
    if (tk.hidden) return;
    if (was) { tk.classList.add('is-in'); setTimeout(() => tk.classList.remove('is-in'), 800); }
    if (C().pos != null && (was || arrive === 'switch')) sc.scrollTop = C().pos;
    else if (foot || was || arrive === 'me' || arrive === 'switch') {
      sc.scrollTop = sc.scrollHeight;
      const dh = $('thread').offsetHeight - h0;   // the whole thread rises by what was added: one movement, not many
      if (arrive && arrive !== 'switch' && dh > 0 && !calm() && !was) { rising++; $('thread').animate([{ transform: `translateY(${Math.min(dh, 320)}px)` }, { transform: 'none' }], { duration: ms('--spring-glide-dur'), easing: token('--spring-glide') }).finished.finally(() => { rising--; sc.scrollTop = sc.scrollHeight; jump(); }); }
    } else if (arrive === 'lead') missed++;
    if (arrive && arrive !== 'switch' && !calm()) $('thread').querySelector(`[data-k="${C().messages.at(-1)?.id}"]`)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms('--dur-slow'), easing: token('--ease-enter') });
    jump();
  }

  /* ── A picture travels between where it was and where it goes ── */
  function fly(from, id, to, done) {
    const go = () => { const b = to(); if (!b || !from?.width || calm() || !src(id)) { done?.(); return; }
      const r = b.getBoundingClientRect(), g = new Image(); g.src = src(id); g.className = 'fly';
      Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); document.body.append(g);
      b.style.opacity = 0;
      g.animate([{ transform: `translate(${from.left - r.left}px,${from.top - r.top}px) scale(${from.width / r.width},${from.height / r.height})` }, { transform: 'none' }], { duration: 480, easing: token('--spring-glide') }).finished.finally(() => { b.style.opacity = ''; g.remove(); done?.(); }); };
    requestAnimationFrame(go);
  }
  const box = el => (el?.querySelector?.('img') || el)?.getBoundingClientRect();

  /* ── Talking ── */
  let timers = []; const later = (f, t) => timers.push(setTimeout(f, t)); const stopAll = () => { timers.forEach(clearTimeout); timers = []; };
  const keep = () => { try { localStorage.setItem('talk-demo-drafts', JSON.stringify(Object.fromEntries(Object.values(S.convs).map(c => [c.alias, c.draft.text])))); } catch { /* private mode: the draft lives as long as the page */ } };
  const lastMine = c => c.messages.filter(x => x.from === 'owner').slice(-1)[0];
  const say = (c, text, x = {}) => { const n = m('n' + ++S.seq, 'lead', now(), text, x); c.messages.push(n); const seen = c === C() && S.talk !== 'closed'; if (!seen) { c.unread++; c.newFrom ??= n.id; } c.lead = { state: 'idle' }; c.busy = false; draw(seen ? { arrive: 'lead' } : {}); if (seen) $('live').textContent = `${c.alias} lead: ${text}`; };
  const SCRIPT = [
    { line: 'Making the shelf lighter', text: 'Here it is at dusk. The pots stand out more now, and it’s still clearly the studio. The words are easier to read too.', x: { files: [{ id: 'dusk', caption: 'Shelf at dusk' }] } },
    { line: 'Checking both pages at phone size', text: 'I checked both on a small phone and they hold up. The choice is yours, and it’s in your Inbox.', x: { ask: 'home' } },
    { line: 'Filming the glaze on the wheel', text: 'A short film for the top of the page, if you like it. It stays still for anyone who has turned motion off.', x: { files: [{ id: 'glaze', caption: 'Glaze turning' }, { id: 'words', caption: '' }] } },
  ];
  function send() {
    const c = C(), d = c.draft; if (!(d.text.trim() || d.files.length || d.about)) return;
    if (d.files.some(f => f.up != null) || tooLong(d)) return;
    if (S.hearing) hear(false);
    const x = m('o' + ++S.seq, 'owner', now(), d.text.trim(), { files: d.files.map(f => ({ id: f.id })), about: d.about, st: S.net === 'lost' ? 'waiting' : 'sending' });
    c.messages.push(x); c.draft = { text: '', files: [], about: null }; c.newFrom = null; c.pos = null; keep();
    draw({ arrive: 'me' }); $('say').focus({ preventScroll: true });
    if (S.net === 'ok') deliver(c, x);
  }
  function deliver(c, x) {
    x.st = 'sending'; draw();
    later(() => { x.st = c.lead.state === 'off' ? 'kept' : c.lead.state === 'working' ? 'queued' : 'received'; draw(); if (c.lead.state !== 'off') answer(c); }, 500);
  }
  function answer(c) {
    if (c.busy) { c.again = true; return; }
    c.busy = true; const other = c.alias !== 'kiln', step = other ? null : SCRIPT[S.turn++];
    later(() => { c.lead = { state: 'reading' }; c.messages.forEach(x => { if (['received', 'queued', 'kept'].includes(x.st)) x.st = 'read'; }); draw(); }, 900);
    later(() => { c.lead = { state: 'working', line: step?.line || 'Writing to you' }; draw(); }, 2400);
    later(() => { say(c, step?.text || 'That’s the end of my sample answers. In Atelier, the real lead reads this and answers here.', step?.x); if (c.again) { c.again = false; answer(c); } }, step ? 5400 : 3800);
  }
  function open(id, el) {
    const t = T[id], from = box(el), keepPos = () => { if (S.talk !== 'closed') C().pos = atFoot() ? null : sc.scrollTop; };
    if (PHONE.matches && t.kind !== 'ask') { S.viewer = id; drawViewer(); S.from = el; fly(from, id, () => $('over').querySelector('[data-stage]')); $('over').querySelector('[data-unview]').focus({ preventScroll: true }); return; }
    keepPos(); if (!S.view.startsWith('see')) S.back = S.view;
    S.view = t.kind === 'ask' ? 'ask:home' : 'see:' + id;
    if (S.talk === 'full') S.talk = 'panel'; if (PHONE.matches) S.talk = 'closed';
    draw(); window.scrollTo(0, 0); if (t.kind !== 'ask') fly(from, id, () => $('main').querySelector('[data-stage]'));
  }
  function unview() {
    const id = S.viewer, st = $('over').querySelector('[data-stage]')?.getBoundingClientRect(), el = S.from; S.viewer = null; drawViewer();
    if (st && el?.isConnected) fly(st, id, () => el.querySelector('img')); (el?.isConnected ? el : $('who'))?.focus({ preventScroll: true });
  }
  function talkAbout(id, el) {
    const from = box(S.viewer ? $('over').querySelector('[data-stage]') : $('main').querySelector('[data-stage]') || el);
    S.viewer = null; if (S.talk !== 'full') S.talk = 'panel'; C().draft.about = id; seen(); draw();
    fly(T[id].kind === 'ask' ? null : from, id, () => $('with').querySelector('.th')); $('say').focus({ preventScroll: true });
  }
  const seen = () => { C().unread = 0; };
  let opener = null;
  function toggleTalk(on = S.talk === 'closed') { if (on) { opener = document.activeElement; S.talk = 'panel'; seen(); draw(); if (!PHONE.matches) $('say').focus({ preventScroll: true }); else $('who').focus({ preventScroll: true }); } else { if (S.hearing) hear(false); C().pos = atFoot() ? null : sc.scrollTop; C().newFrom = null; S.talk = 'closed'; S.menu = false; draw(); (opener?.isConnected ? opener : document.querySelector(PHONE.matches ? '#tabs [data-talk]' : '#main [data-talk]'))?.focus(); } }
  function switchTo(a) { if (S.hearing) hear(false); C().pos = atFoot() ? null : sc.scrollTop; C().newFrom = null; S.cur = a; S.menu = false; if (S.talk !== 'closed') seen(); draw({ arrive: 'switch' }); }

  /* Speaking: sample words, one at a time, with a moving level */
  const WORDS = 'Can the shelf be a little lighter, I want to see the glaze on the blue bottle'.split(' '); let hearT;
  function hear(on) {
    clearInterval(hearT); S.hearing = on; const d = C().draft; drawFoot(); if (!on) return;
    let i = 0; const base = d.text ? d.text.trimEnd() + ' ' : ''; $('say').focus({ preventScroll: true });
    hearT = setInterval(() => { $('mic').style.setProperty('--lvl', Math.random().toFixed(2)); if (i < WORDS.length * 2 && i % 2 === 0) { d.text = base + WORDS.slice(0, i / 2 + 1).join(' '); drawFoot(); $('say').scrollTop = 1e4; } if (++i > WORDS.length * 2 + 4) hear(false); }, 130);
  }
  /* Files: checked here first, so a wrong one is caught before it travels */
  function add(list) {
    const c = C(); c.badFile = null;
    for (const f of list) {
      if (c.draft.files.length >= 16) { c.badFile = ['16 files is the most in one message.', 'Send the rest in the next one.']; break; }
      const kind = /^image\/(png|jpeg|webp|gif)$/.test(f.type) ? 'picture' : f.type === 'application/pdf' ? 'doc' : /^video\/(mp4|quicktime|webm)$/.test(f.type) ? 'video' : null;
      if (!kind) { c.badFile = [`${f.name} can’t be sent.`, 'Pictures, PDFs and short videos can.']; continue; }
      if (f.size > 40 * 1048576) { c.badFile = [`${f.name} is too big.`, 'The limit is 40 MB.']; continue; }
      const id = 'f' + ++S.seq; T[id] = { kind, title: f.name, sub: 'From you', src: URL.createObjectURL(f), blobVideo: kind === 'video', len: '' };
      const e = { id, up: .15 }; c.draft.files.push(e); later(() => { e.up = .7; drawFoot(); }, 150); later(() => { delete e.up; drawFoot(); }, 500);
    }
    drawFoot();
  }

  /* ── Every state, on demand ── */
  const mine = (text, st, x = {}) => m('q' + ++S.seq, 'owner', 'Today 09:20', text, { st, ...x });
  const ASKED = 'Too dark for me. Same shelf, but a little lighter?';
  const talkTo = (fn) => () => { S.talk = 'panel'; S.view = 'see:night'; fn(C()); };
  const STATES = {
    'Start here': ['', () => {}],
    'Talk open beside the Inbox': ['open', () => { S.talk = 'panel'; }],
    'About a picture': ['about', talkTo(c => { c.draft.about = 'night'; c.draft.text = 'Too dark for me. Same shelf, but'; })],
    'Sending': ['sending', talkTo(c => c.messages.push(mine(ASKED, 'sending', { about: 'night' })))],
    'Received': ['received', talkTo(c => c.messages.push(mine(ASKED, 'received', { about: 'night' })))],
    'Received while the lead is busy': ['queued', talkTo(c => { c.messages.push(mine(ASKED, 'read', { about: 'night' }), mine('And can the button be bigger?', 'queued')); c.lead = { state: 'working', line: 'Making the shelf lighter', since: '3 min' }; })],
    'Reading': ['reading', talkTo(c => { c.messages.push(mine(ASKED, 'read', { about: 'night' })); c.lead = { state: 'reading' }; })],
    'Working': ['working', talkTo(c => { c.messages.push(mine(ASKED, 'read', { about: 'night' })); c.lead = { state: 'working', line: 'Making the shelf lighter', since: '3 min' }; })],
    'Answered with a picture': ['answered', talkTo(c => { c.messages.push(mine(ASKED, 'read', { about: 'night' }), m('a1', 'lead', 'Today 09:26', SCRIPT[0].text, SCRIPT[0].x)); S.view = 'see:dusk'; })],
    'You send a picture': ['mypicture', talkTo(c => { c.messages.push(mine('This light, from my kitchen this morning', 'read', { files: [{ id: 'mug' }] }), m('a1', 'lead', 'Today 09:26', 'That’s useful. The light comes from the left and stays cool, so I’ll ask the designer for the same on the shelf.')); S.view = 'ask:home'; })],
    'Adding files': ['adding', talkTo(c => { c.draft.files = [{ id: 'mug' }, { id: 'words' }, { id: 'morning', up: .55 }]; c.draft.text = 'Like this'; })],
    'File refused': ['toobig', talkTo(c => { c.badFile = ['studio-tour.mov is too big.', 'The limit is 40 MB.']; c.draft.text = 'Here’s the studio'; })],
    'Video from the lead': ['video', talkTo(c => { c.messages.push(mine('Could something move at the top?', 'read'), m('a1', 'lead', 'Today 09:26', SCRIPT[2].text, SCRIPT[2].x)); S.view = 'see:glaze'; })],
    'Decision waiting': ['decision', () => { S.talk = 'panel'; C().messages.push(mine('Do they both work on a small phone?', 'read'), m('a1', 'lead', 'Today 09:26', SCRIPT[1].text, SCRIPT[1].x)); }],
    'Decision made': ['decided', () => { STATES['Decision waiting'][1](); S.answered = 'Shelf at night'; }],
    'Decision withdrawn': ['withdrawn', () => { STATES['Decision waiting'][1](); S.withdrawn = true; }],
    'About an item with no name': ['nameless', () => { S.talk = 'panel'; S.view = 'project'; C().messages.push(m('a1', 'lead', 'Today 09:26', 'This one is settled now. Thank you.', { ask: 'nameless' })); }],
    'Message too long': ['toolong', talkTo(c => { c.draft.text = 'Here are all my notes from the studio. '.repeat(530); })],
    'Listening to you': ['listening', talkTo(c => { S.hearing = true; c.draft.text = 'Can the shelf be a little lighter, I want to'; })],
    'Lead is off': ['off', talkTo(c => { c.messages.push(mine(ASKED, 'kept', { about: 'night' })); c.lead = { state: 'off' }; })],
    'Connection lost': ['lost', talkTo(c => { S.net = 'lost'; c.messages.push(mine(ASKED, 'waiting', { about: 'night' })); })],
    'Message not sent': ['failed', talkTo(c => c.messages.push(mine(ASKED, 'failed', { about: 'night' })))],
    'First conversation': ['empty', () => { S.cur = 'birdsong'; C().lead = { state: 'idle' }; S.talk = 'panel'; S.view = 'project'; }],
    'Long conversation, scrolled up': ['long', () => { S.talk = 'panel'; C().messages = longTalk(); C().pos = 330; missed = 2; }],
    'New since you last looked': ['new', () => { S.talk = 'panel'; C().messages = longTalk(); C().newFrom = 'l11'; }],
    'Other leads, with a draft': ['leads', () => { S.talk = 'panel'; S.menu = true; S.cur = 'tidewatch'; S.view = 'project'; C().unread = 0; S.convs.kiln.draft.text = 'Too dark for me. Same shelf, but'; S.convs.birdsong.unread = 1; S.convs.birdsong.messages = [m('b1', 'lead', 'Today 08:10', 'The first ten recordings are in.')]; S.convs.birdsong.lead = { state: 'idle' }; }],
    'Full view': ['full', () => { S.talk = 'full'; C().messages.push(mine(ASKED, 'read', { about: 'night' }), m('a1', 'lead', 'Today 09:26', SCRIPT[0].text, SCRIPT[0].x)); S.convs.tidewatch.unread = 1; }],
    'Loading': ['loading', () => { S.talk = 'panel'; S.loading = true; }],
    'New message, talk closed': ['unread', () => { C().unread = 1; C().newFrom = 'k3'; }],
    'Picture over the talk (phone)': ['viewer', () => { STATES['Answered with a picture'][1](); if (PHONE.matches) S.viewer = 'dusk'; }],
  };
  function set(key) { stopAll(); clearInterval(hearT); reset(); missed = 0; $('tk').hidden = true; const s = Object.values(STATES).find(([k]) => k === key) || Object.values(STATES)[0]; s[1](); draw(); $('tk').classList.remove('is-in'); if (key === 'long') { missed = 2; jump(); } }

  /* ── Hands ── */
  document.addEventListener('click', e => {
    const q = s => e.target.closest(s); let b;
    if (S.menu && !q('#tkMenu') && !q('#who')) { S.menu = false; drawHead(); }
    if (q('a[href="#"]')) e.preventDefault();
    if ((b = q('[data-open]'))) open(b.dataset.open, b);
    else if ((b = q('[data-this]'))) talkAbout(b.dataset.this, b);
    else if ((b = q('[data-conv]'))) switchTo(b.dataset.conv);
    else if ((b = q('[data-proj]'))) { S.view = 'project'; if (S.talk === 'full') S.talk = 'panel'; switchTo(b.dataset.proj); }
    else if (q('#who') && !(S.talk === 'full' && !PHONE.matches)) { S.menu = !S.menu; drawHead(); (S.menu ? $('tkMenu').querySelector('button') : $('who')).focus(); }
    else if (q('button[data-talk]')) toggleTalk();
    else if (q('[data-close]')) toggleTalk(false);
    else if (q('[data-full]')) { C().pos = atFoot() ? null : sc.scrollTop; S.talk = S.talk === 'full' ? 'panel' : 'full'; draw({ arrive: 'switch' }); document.querySelector('[data-full]').focus(); }
    else if (q('[data-unview]')) unview();
    else if (q('[data-back]')) { S.view = S.back; draw(); }
    else if ((b = q('[data-go]'))) { if (b.dataset.go) { S.view = b.dataset.go; if (S.talk === 'full') S.talk = 'panel'; if (S.view === 'ask:home') S.cur = 'kiln'; draw({ arrive: 'switch' }); } }
    else if ((b = q('[data-pick]'))) { S.answered = b.dataset.pick; draw(); }
    else if (q('[data-undo]')) { S.answered = null; draw(); }
    else if ((b = q('[data-more]'))) { const y = sc.scrollTop; C().messages.find(x => x.id === b.dataset.more).open = true; draw(); sc.scrollTop = y; }
    else if ((b = q('[data-start]'))) { C().draft.text = b.dataset.start; drawFoot(); $('say').focus(); }
    else if ((b = q('[data-again]'))) { const x = C().messages.find(y => y.id === b.dataset.again); deliver(C(), x); $('say').focus({ preventScroll: true }); }
    else if ((b = q('[data-edit]'))) { const c = C(), i = c.messages.findIndex(y => y.id === b.dataset.edit), [x] = c.messages.splice(i, 1); c.draft = { text: [x.text, c.draft.text].filter(Boolean).join('\n'), files: [...(x.files || []), ...c.draft.files], about: x.about || c.draft.about }; draw(); $('say').focus(); }
    else if (q('[data-start-lead]')) { const c = C(); c.lead = { state: 'idle' }; draw(); if (['kept'].includes(lastMine(c)?.st)) answer(c); }
    else if (q('[data-noabout]')) { C().draft.about = null; drawFoot(); $('say').focus({ preventScroll: true }); }
    else if ((b = q('[data-nofile]'))) { C().draft.files.splice(b.dataset.nofile, 1); drawFoot(); $('say').focus({ preventScroll: true }); }
    else if (q('[data-nobad]')) { C().badFile = null; drawFoot(); $('say').focus({ preventScroll: true }); }
    else if (q('#jump')) { sc.scrollTo({ top: sc.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }); }
    else if ((b = q('[data-play]'))) play(b.closest('.vid'));
  });
  // The player you pressed: on the phone the same video can also be on the page behind.
  let vt; function play(v) { clearInterval(vt); const on = v.classList.toggle('is-play'); v.querySelector('[data-play]').innerHTML = I(on ? 'pause' : 'play'); v.querySelector('[data-play]').setAttribute('aria-label', on ? 'Pause' : 'Play'); if (on) vt = setInterval(() => { if (!v.isConnected) return clearInterval(vt); v.t = ((v.t || 0) + .25) % 12; v.querySelector('.trk i').style.setProperty('--v', v.t / 12); v.querySelector('.len').textContent = `0:${String(v.t | 0).padStart(2, '0')} / 0:12`; }, 250); }
  $('say').addEventListener('input', e => { C().draft.text = e.target.value; drawFoot(); keep(); });
  $('say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); } });
  $('send').addEventListener('click', send);
  $('send').addEventListener('pointerdown', e => e.preventDefault()); // the keyboard stays up while you send
  $('mic').addEventListener('click', () => hear(!S.hearing));
  $('plus').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => { add(e.target.files); e.target.value = ''; $('say').focus({ preventScroll: true }); });
  $('say').addEventListener('paste', e => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } });
  let drag = 0; const tk = $('tk');
  tk.addEventListener('dragenter', e => { e.preventDefault(); drag++; tk.classList.add('is-drop'); }); tk.addEventListener('dragover', e => e.preventDefault());
  tk.addEventListener('dragleave', () => { if (--drag <= 0) { drag = 0; tk.classList.remove('is-drop'); } }); tk.addEventListener('drop', e => { e.preventDefault(); drag = 0; tk.classList.remove('is-drop'); add(e.dataTransfer.files); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (S.hearing) hear(false); else if (S.menu) { S.menu = false; drawHead(); $('who').focus(); } else if (S.viewer) unview(); else if (PHONE.matches && S.talk !== 'closed') toggleTalk(false); else if (document.activeElement === $('say')) $('main').querySelector('button')?.focus(); }
    if (S.menu && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); const r = [...$('tkMenu').querySelectorAll('button')], i = r.indexOf(document.activeElement); r[(i + (e.key === 'ArrowDown' ? 1 : -1) + r.length) % r.length].focus(); }
    if (e.key.toLowerCase() === 't' && !S.viewer && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); toggleTalk(); }
  });
  /* Width of the sheet: drag its edge, arrow keys on it, double-click to go back */
  const grip = $('grip'), setW = w => { S.w = Math.max(340, Math.min(560, Math.min(w, innerWidth - 64 - 560))); document.documentElement.style.setProperty('--tk-w', S.w + 'px'); grip.setAttribute('aria-valuenow', Math.round(S.w)); };
  grip.addEventListener('pointerdown', e => { grip.setPointerCapture(e.pointerId); grip.classList.add('is-drag'); const x = e.clientX, w = S.w; const mv = v => setW(w + x - v.clientX); grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', () => { grip.removeEventListener('pointermove', mv); grip.classList.remove('is-drag'); }, { once: true }); });
  grip.addEventListener('dblclick', () => setW(400)); grip.addEventListener('keydown', e => { const d = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (d) { e.preventDefault(); setW(S.w + d); } });
  /* Phone: pull the picture down to close it */
  let py = null; $('over').addEventListener('pointerdown', e => { if (!e.target.closest('button') && !e.target.closest('.is-doc')) py = e.clientY; });
  $('over').addEventListener('pointermove', e => { if (py != null) { const d = Math.max(0, e.clientY - py), i = $('over').querySelector('.mid'); if (i) i.style.transform = `translateY(${d}px) scale(${1 - Math.min(d, 300) / 1500})`; } });
  addEventListener('pointerup', e => { if (py == null) return; const d = e.clientY - py; py = null; const i = $('over').querySelector('.mid'); if (d > 90) unview(); else if (i) i.style.transform = ''; });
  /* Phone keyboard: the screen is as tall as what is left above it */
  const vv = window.visualViewport, root = document.documentElement;
  const fit = () => { if (Q.has('kb') && PHONE.matches) return; const foot = atFoot(); root.style.setProperty('--vvh', vv.height + 'px'); root.style.setProperty('--vvt', (PHONE.matches ? vv.offsetTop : 0) + 'px'); tk.toggleAttribute('data-kb', innerHeight - vv.height > 120); if (foot) sc.scrollTop = sc.scrollHeight; };
  if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
  PHONE.addEventListener('change', () => draw({ arrive: 'switch' }));
  addEventListener('online', () => { if (S.net === 'lost') { S.net = 'ok'; draw(); Object.values(S.convs).forEach(c => c.messages.filter(x => x.st === 'waiting').forEach(x => deliver(c, x))); } });

  /* Demo bar */
  const bar = Q.get('bar') !== '0'; root.style.setProperty('--demo-h', bar ? (PHONE.matches ? '48px' : '44px') : '0px'); document.body.classList.toggle('has-bar', bar); $('demo').hidden = !bar; if (!bar) $('demo').style.display = 'none';
  $('pick').innerHTML = Object.entries(STATES).map(([t, [k]]) => `<option value="${k}">${t}</option>`).join(''); $('pick').value = Q.get('state') || '';
  $('pick').addEventListener('change', e => set(e.target.value));
  $('light').addEventListener('click', () => { const l = root.dataset.theme === 'light'; root.dataset.theme = l ? 'dark' : 'light'; $('light').textContent = l ? 'Light' : 'Dark'; });
  if (vv && !Q.has('kb')) fit();
  if (Q.has('kb') && PHONE.matches) { root.style.setProperty('--vvh', innerHeight - 336 + 'px'); tk.setAttribute('data-kb', ''); document.body.insertAdjacentHTML('beforeend', '<div class="fake-kb">Where the phone’s keyboard is</div>'); }
  set(Q.get('state') || '');
  if (!Q.has('state')) try { const d = JSON.parse(localStorage.getItem('talk-demo-drafts') || '{}'); for (const a in d) if (S.convs[a]) S.convs[a].draft.text = d[a]; drawFoot(); } catch { /* nothing kept */ }
  window.TALK = { S, set, STATES, draw };
})();
