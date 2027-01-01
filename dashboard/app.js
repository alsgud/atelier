// Atelier dashboard. Plain JS, no build step, hash routes:
//   #/inbox[/<key>]  #/office  #/activity  #/projects  #/new  #/settings
//   #/p/<project>/<tab>[/<part>]   tabs: overview map tasks outcomes docs settings, and activity (a page under overview)
//   Older addresses (…/messages, …/audits, …/criteria, #/activity?p=, #/settings?p=) still open: Project.newAddress
//   #/t/<task>   #/see/<project>/<file>: a picture, video or page to look at beside the talk (talk.js)
// The shell (sidebar ≥ 1280, 64 px rail 768–1279, top bar + tab bar < 768), the sign in page and the Inbox follow
// atelier/design/screens2 (D6) and the Flow feel (design/feel/shared/inbox.js); the other screens are the old ones
// inside the new shell until slices 2 and 3 rebuild them. Every count and money figure comes from the server's one
// summary (overview.summary); screens never add lists up themselves.
// Everything agents write is untrusted text: esc() it, or render it through md() (which escapes first).
const $ = id => document.getElementById(id);
// Agent-made pages are served on the port after the dashboard's. Over https (Tailscale serve: 4443 → 4747) that
// is the https port after this one (4444 → 4748), since the plain port can't be reached from an https page.
const vport = p => location.protocol === 'https:' ? Number(location.port || 443) + 1 : p;
let state = null;          // the last /api/overview
let loadedVersion = null;
let failedAt = 0;          // the last refresh that failed (the page is stale until one succeeds)
let lastOk = 0;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = iso => {
  const t = Date.parse(iso); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};
// Ages in words, for the eyebrow, desks and pages ("4 min ago", "yesterday").
const longAgo = iso => {
  const t = Date.parse(iso); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  const d = new Date(t);
  return m < 2880 ? 'yesterday' : m < 7 * 1440 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s;
// A title in plain words (F-18): codes like R-31, AC-1, F-14 or M2-A7 are for agents, so a bracket that holds only
// codes goes, and so do codes leading the title. Everything else stays as written.
const CODE = '[A-Z][A-Z0-9]{0,3}-?[A-Z]{0,2}\\d+[a-z]?(?:/\\d+)*';
const CODES_IN_BRACKETS = new RegExp(`\\s*[(\\[]\\s*${CODE}(?:\\s*(?:[,;/&]|and)\\s*${CODE})*\\s*[)\\]]`, 'g');
// A leading code has a hyphen (M2-A7, AC-14) or a colon after it (D6:), so a label like "V1 Quiet" stays.
const HCODE = '[A-Z][A-Z0-9]{0,3}-[A-Z]{0,2}\\d+[a-z]?(?:/\\d+)*';
const CODES_LEADING = new RegExp(`^(?:${HCODE}(?:\\s*[:—–]\\s*|\\s+)|${CODE}\\s*[:—–]\\s*)+(?=\\S)`);
const HCODES_LEADING = new RegExp(`^(?:${HCODE}\\s+)+(?=\\S)`);
// also after a short lead-in such as "Request: AC-14 verifier…"
const plainTitle = s => cap1(String(s || '').replace(CODES_IN_BRACKETS, '').replace(/\s*\((?=[a-z0-9]*\d)[a-z0-9]{4}\)/g, '').replace(CODES_LEADING, '')
  .replace(/^(\w[\w ]{0,20}:\s+)(.+)$/, (_, a, b) => a + b.replace(HCODES_LEADING, '')).trim()) || String(s || '');
const PHASES = ['brief', 'spec', 'design', 'contracts', 'build'];
const resetIn = sec => { const m = Math.round((sec * 1000 - Date.now()) / 60000); return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60} min`; };
// The one money formatter (F-9): $250 for whole dollars, $72.02 otherwise.
const money = n => { const c = Math.round((Number(n) || 0) * 100); return `$${c % 100 ? (c / 100).toFixed(2) : c / 100}`; };
const HHMM = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' }); // one formatter: building one per call is slow on a phone
const hhmm = t => HHMM.format(new Date(t));
const DMY_ = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const DMY = { format: d => DMY_.format(d).replace(/ /g, ' ') }; // "Tue 3 Nov" never breaks across lines
// A reset time (epoch seconds) that can't be misread (F-13): "today 14:00", "tomorrow 02:00", or "Tue 3 Nov, 02:00".
const resetAt = sec => {
  const t = sec * 1000, d = new Date(t), now = new Date();
  if (t - now > 864e5) return `${DMY.format(d)}, ${hhmm(t)}`;
  return `${d.toDateString() === now.toDateString() ? 'today' : 'tomorrow'} ${hhmm(t)}`;
};
// The 5-hour window keeps its countdown after the time: "today 14:00, in 25 min".
const resetSoon = sec => `${resetAt(sec)}${resetIn(sec) === 'now' ? '' : `, ${resetIn(sec)}`}`;
// The Claude plan in words, the same on every screen (F-4, F-16): each window always says "used", where Atelier stops
// (Settings › pause at), so how much at least stays the owner's, and when it resets:
// "Week: 44% used. Atelier stops at 90%, so at least 10% stays yours. Resets Tue 3 Nov, 02:00."
// `rest` is that line after "Week: 44% used." for a meter that already shows the figure; `brief` is the sidebar's
// one line, "Week 44% · resets Tue 3 Nov, 02:00", with the full sentence on hover (owner's call, replacing F-16 there).
const planWords = (plan, pace) => {
  const one = (name, x, stop, when) => {
    if (!x) return null;
    const used = `${x.used}% used`;
    const mid = !stop ? '' : x.used < stop ? `Atelier stops at ${stop}%, so at least ${100 - stop}% stays yours. ` : `Atelier has stopped at ${stop}%, so the rest is yours. `;
    // Claude reports no 5-hour window on this plan: Atelier measures it, and it rolls rather than resets.
    const rest = x.measured ? `${mid}Measured by Atelier: $${Math.round(x.spent)} of $${x.window} in the last 5 hours. It rolls, so room comes back as older work drops out.` : `${mid}Resets ${when(x.resetsAt)}.`;
    const p = weekPace(x), paceWords = !p ? '' : ` At an even pace you'd be at ${p.at}% by now${p.projected != null ? `; at this rate the week ends near ${p.projected}%` : ''}.`;
    return { used, rest: rest + paceWords, line: `${name}: ${used}. ${rest}${paceWords}`, brief: x.measured ? `${name} ${x.used}% · last 5 hours` : `${name} ${x.used}%${p ? ` · ${evenWords(p)}` : ''} · resets ${when(x.resetsAt)}` };
  };
  // A bare "pace 70%" read as plan used or plan left (F-38): the short forms say what the figure is, the usage
  // expected by now if the week were spread evenly ("70% expected by now"; the phone's top bar drops "by now" to fit
  // one line). The full sentence, with "at an even pace", stays on hover and in Settings.
  const evenWords = p => `${p.at}% expected by now`;
  // Only the week is shown (the owner's call, 19 Dec): the 5-hour pause still works, out of sight.
  const five = null, week = one('Week', plan?.sevenDay, Number(pace?.sevenDay) || 0, resetAt);
  const short = [week && `week ${plan.sevenDay.used}%${weekPace(plan.sevenDay) ? ` · ${weekPace(plan.sevenDay).at}% expected` : ''}`].filter(Boolean);
  return { five, week, short, lines: [week].filter(Boolean).map(x => x.line) };
};
// How far through the week we are, as a percentage: where usage would be if it were spread evenly. And where the
// week ends up at the rate so far (only once a day of it has passed, so one busy hour doesn't read as a forecast).
function weekPace(w) {
  if (!w?.resetsAt) return null;
  const left = w.resetsAt * 1000 - Date.now(), span = 7 * 86_400_000;
  if (left <= 0 || left > span) return null;
  const at = Math.round(100 * (1 - left / span));
  return { at, projected: span - left >= 86_400_000 && at ? Math.round(w.used / (at / 100)) : null };
}
const paceTick = w => { const p = weekPace(w); return p ? `<b class="meter-pace" style="--at:${Math.min(100, p.at)}%" title="Even pace: ${p.at}% by now"></b>` : ''; };

// ---------- icons (the design's set, atelier/design/icons.js, as one inline sprite) ----------
const ICON = {
  inbox: '<path d="M3.5 13h4.2l1.6 2.6h5.4l1.6-2.6h4.2"/><path d="M5.8 5.6h12.4l2.3 7.4v5.2a1.3 1.3 0 0 1-1.3 1.3H4.8a1.3 1.3 0 0 1-1.3-1.3V13z"/>',
  office: '<path d="M4 20V9.5L12 4l8 5.5V20"/><path d="M9.5 20v-5.5h5V20"/><path d="M3 20h18"/>',
  projects: '<path d="M3.5 7.2c0-.9.7-1.7 1.7-1.7h4l2 2.2h7.6c.9 0 1.7.7 1.7 1.7v8.4c0 .9-.7 1.7-1.7 1.7H5.2c-.9 0-1.7-.7-1.7-1.7z"/>',
  activity: '<path d="M3 12h4l2.5-6.5 5 13 2.5-6.5h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6"/>',
  'chevron-left': '<path d="M14.5 6 8.5 12l6 6"/>',
  'chevron-right': '<path d="m9.5 6 6 6-6 6"/>',
  'chevron-down': '<path d="m6 9.5 6 6 6-6"/>',
  external: '<path d="M14 4.5h5.5V10"/><path d="M19.5 4.5 11 13"/><path d="M17.5 14v4.2c0 .7-.6 1.3-1.3 1.3H5.8c-.7 0-1.3-.6-1.3-1.3V7.8c0-.7.6-1.3 1.3-1.3H10"/>',
  play: '<path d="M8 5.8v12.4c0 .6.7 1 1.2.7l9.6-6.2c.5-.3.5-1 0-1.3L9.2 5.1c-.5-.3-1.2.1-1.2.7z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  alert: '<path d="M12 4.2 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 17h.01"/>',
  design: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9h17M9 9v10.5"/>',
  question: '<path d="M5.5 18.5 4 21l3.6-1.6c1.3.6 2.8 1 4.4 1 4.7 0 8.5-3.4 8.5-7.7S16.7 5 12 5 3.5 8.4 3.5 12.7c0 2.2 1 4.2 2 5.8z"/><path d="M10 10.6a2 2 0 1 1 2.9 1.8c-.6.3-.9.8-.9 1.4v.3M12 16.6h.01"/>',
  proof: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.8-5"/>',
  finding: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/><path d="M10.5 7.8v3M10.5 13.2h.01"/>',
  budget: '<circle cx="12" cy="12" r="8.5"/><path d="M14.6 9.2c-.4-.9-1.4-1.4-2.6-1.4-1.6 0-2.7.8-2.7 2s1 1.7 2.7 2.1c1.8.4 2.8 1 2.8 2.2s-1.2 2.1-2.8 2.1c-1.3 0-2.4-.6-2.8-1.6M12 6.2v1.6M12 16.2v1.6"/>',
  plan: '<path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10"/><path d="m4 6.5 1.2 1.2L7.4 5.4M4 12l1.2 1.2 2.2-2.3"/><circle cx="5.5" cy="17.5" r="1.2"/>',
  outcome: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M9 20h6M12 16.5V20"/>',
  blocked: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  log: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9 12h7M9 15.5h7M9 19h4"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 4.5v4.2h-4.2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/>',
  // the old screens' extra glyphs, until slices 2 and 3 replace them
  gate: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  doc: '<path d="M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 16h6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .9-1 1.6v.5M12 16.8v.3"/>',
  dial: '<path d="M5 7h9M18 7h1M5 17h3M12 17h7"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  back: '<path d="M14.5 6 8.5 12l6 6"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  // the talk with a lead (atelier/design/talk)
  talk: '<path d="M5.5 18.5 4 21l3.6-1.6c1.3.6 2.8 1 4.4 1 4.7 0 8.5-3.4 8.5-7.7S16.7 5 12 5 3.5 8.4 3.5 12.7c0 2.2 1 4.2 2 5.8z"/>',
  send: '<path d="M12 19V5.5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v13.5M6 13l6 6 6-6"/>',
  wide: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6"/>',
  side: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
  // a picture or video over the window (talk.js, Zoom)
  minus: '<path d="M5 12h14"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  sound: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6"/>',
  muted: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
};
document.body.insertAdjacentHTML('afterbegin', `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${Object.entries(ICON).map(([k, v]) =>
  `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join('')}</svg>`);
const I = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
// The ways into the talk with a lead, drawn by talk.js (a page still draws where that file isn't loaded).
const talkBtn = (...of) => (typeof Talk === 'undefined' ? '' : Talk.button(...of));
const talkAbout = (...of) => (typeof Talk === 'undefined' ? '' : Talk.about(...of));
const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
// Audio proof (voice projects): a player in a proof frame's box, captioned Clip 1, Clip 2… in the order given (F-18:
// file names like t10_A.wav are the agent's, not the owner's). src is a view-port URL.
const sounds = (list, src) => list.length ? `<div class="sounds">${list.map((f, i) => `<figure class="sound"><span class="sound-box"><audio src="${esc(src(f))}" controls preload="none" aria-label="Clip ${i + 1}"></audio></span>
    <figcaption class="frame-cap"><b>Clip ${i + 1}</b><span>Sound</span></figcaption></figure>`).join('')}</div>` : '';
// What the lead attached to a message (lib/asks.mjs): pictures and recordings as frames, sound as players, pages,
// PDFs and links as links. Everything opens on the view port, never the dashboard's own origin.
function askMedia(a, { hero = true } = {}) {
  const url = f => a.viewPort && f.url ? `${location.protocol}//${location.hostname}:${vport(a.viewPort)}${f.url}` : '';
  const files = (a.files || []).filter(f => url(f));
  const cap = f => a.captions?.[f.name] || f.name.replace(/\.\w+$/, '').replace(/^[a-z0-9]{4}-/, '').replace(/[-_]+/g, ' ');
  const pics = files.filter(f => f.image || f.video), heard = files.filter(f => f.audio), other = files.filter(f => !f.image && !f.video && !f.audio);
  const frame = f => `<a href="${esc(url(f))}" target="_blank" rel="noopener" class="frame${/(390|360|phone)/i.test(f.name) ? ' is-phone' : ''}" aria-label="${esc(cap(f))}, opens full size">
      <span class="frame-img">${f.video ? `<video src="${esc(url(f))}" preload="metadata" muted playsinline style="width:100%;height:100%;object-fit:cover"></video><span class="play">${I('play')}Recording</span>` : `<img src="${esc(url(f))}" alt="" decoding="async" loading="lazy">`}</span>
      <span class="frame-cap"><b>${esc(cap(f))}</b><span>Open</span></span></a>`;
  // Pages, and the team's servers on this PC, open inside the item: trying something never needs a new browser tab.
  // A server an approval starts shows once it has run (its address from --link, or from what the run printed).
  const live = !a.run || a.run.state === 'done';
  const printed = a.run?.state === 'done' ? (a.run.output || '').match(/https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?[^\s'"<>)]*/gi) || [] : [];
  const web = [...new Set([...(a.links || []).filter(l => /^https?:\/\//.test(l)), ...printed])];
  const local = web.filter(l => LOCAL.test(l)), away = web.filter(l => !LOCAL.test(l));
  const tries = [...other.filter(f => f.page).map(f => tryFrame(url(f), cap(f))), ...(live ? local.map((l, i) => tryFrame(here(l), local.length > 1 ? `Try it · ${i + 1}` : 'Try it')) : [])];
  const links = [...other.filter(f => !f.page).map(f => `<a href="${esc(url(f))}" target="_blank" rel="noopener">${I('log')}Open: ${esc(cap(f))}</a>`),
    ...away.map(l => `<a href="${esc(l)}" target="_blank" rel="noopener">${I('external')}${esc(l.replace(/^https?:\/\//, ''))}</a>`)];
  return `${pics.length ? `<div class="frames${hero ? ' is-hero' : ''}">${pics.map(frame).join('')}</div>` : ''}${sounds(heard, url)}${tries.join('')}${!live && local.length ? `<p class="faint" style="margin:0;font-size:var(--text-sm)">Approve it and the page shows here, ready to try.</p>` : ''}${links.length ? `<div class="links">${links.join('')}</div>` : ''}`;
}
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i;
// On the phone (over Tailscale) "localhost" is the phone itself: point at this PC instead.
const here = u => ['localhost', '127.0.0.1'].includes(location.hostname) ? u : u.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)/i, `$1${location.hostname}`);
const tryFrame = (src, label) => `<figure class="tryframe" data-w="wide"><figcaption class="tryframe-bar"><b>${esc(label)}</b>
    <span class="tryframe-w" role="group" aria-label="Width"><button type="button" class="btn btn-ghost btn-sm" data-frame-w="wide" aria-pressed="true">Desktop</button><button type="button" class="btn btn-ghost btn-sm" data-frame-w="phone" aria-pressed="false">Phone</button></span>
    <a class="link" href="${esc(src)}" target="_blank" rel="noopener">Full screen${I('external')}</a></figcaption>
    <div class="tryframe-box"><iframe src="${esc(src)}" title="${esc(label)}" loading="lazy" allow="microphone; camera; autoplay; clipboard-write; fullscreen"></iframe></div></figure>`;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-frame-w]');
  if (!b) return;
  const f = b.closest('.tryframe');
  f.dataset.w = b.dataset.frameW;
  f.querySelectorAll('[data-frame-w]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
});
// Each project's own colour on its Inbox items, so where an item comes from reads at a glance (a hue from its name).
const hueOf = a => [...String(a)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const pchip = (a, cls = '') => `<span class="pchip${cls}" style="--ph:${hueOf(a)}">${esc(a)}</span>`;
// What an Inbox item is, said the same way everywhere: its type (icon, colour and word) and what the owner does with it.
const ITEM_TYPE = {
  decide: { word: 'Decision needed', icon: 'outcome', todo: 'Approve it, or say what to change.' },
  answer: { word: 'Question for you', icon: 'question', todo: 'Choose an answer, or write your own.' },
  review: { word: 'Review this', icon: 'design', todo: 'Look at it and say what you think.' },
  problem: { word: 'Problem', icon: 'alert', todo: 'Read what’s wrong and what it needs.' },
  fyi: { word: 'Just so you know', icon: 'log', todo: 'Nothing to decide. Read it when you like.' },
};
const typeOf = q => {
  if (q.kind === 'ask') return q.ask?.reply ? (q.ask.run?.state === 'done' ? 'review' : 'fyi') : { approval: 'decide', question: 'answer', feedback: 'review' }[q.ask?.kind] || 'fyi';
  // A change still waiting on Accept or Decline is a decision; an older one already made is only news.
  if (q.kind === 'run-change' && q.pending) return 'decide';
  return { gate: 'decide', charter: 'decide', 'charter-tampered': 'problem', criterion: 'decide', criteria: 'decide', plan: 'decide', dial: 'decide', screen: 'decide', checklist: 'decide',
    question: 'answer', 'owner-criterion': 'review', 'checklist-item': 'review', 'picture-note': 'review', finding: 'problem', budget: 'problem', github: 'problem', 'claude-app': 'problem', 'agent-signin': 'problem', 'team-idle': 'problem', 'screen-notice': 'fyi', 'gate-reopen': 'decide', holdout: 'decide', 'run-change': 'fyi' }[q.kind] || 'fyi';
};
// Lines still in the round: one dropped, or moved to the next, isn't counted anywhere.
const roundLines = r => r.items.filter(i => i.status !== 'dropped' && i.status !== 'moved');
const tokenWords = n => n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')} million tokens` : n >= 1000 ? `${Math.round(n / 1000)} thousand tokens` : `${n} tokens`;
// How far along a round is and what it costs. Never a date (R-31), also for an old round that still carries some.
function roundFacts(r) {
  const L = roundLines(r), ok = L.filter(i => i.status === 'accepted').length, built = ok + L.filter(i => i.status === 'ready').length;
  const used = [r.spent > 0 && money(r.spent), r.tokens > 0 && tokenWords(r.tokens)].filter(Boolean).join(' and ');
  return `<dl class="m-facts"><div><dt>How far along</dt><dd class="num">${built} of ${L.length} built · ${ok} accepted</dd></div>
    ${r.cost > 0 ? `<div><dt>${r.status === 'proposed' ? 'Costs about' : 'Cost agreed'}</dt><dd class="num">${r.status === 'proposed' ? '' : 'about '}${money(r.cost)}</dd></div>` : ''}${used ? `<div><dt>Spent so far</dt><dd class="num">${used}</dd></div>` : ''}</dl>`;
}
// ---------- a project in rows (atelier/design/pages) ----------
// One row, one word and one line for a task, a line of the round, an outcome or something that waits: the same on every
// page of a project. It exists because the old Overview said each thing up to four times, in four shapes, and because an
// open task could fall between its lists and be nowhere (the rule in otherOpen). Pure: from the read to words, no page.
const Rows = (() => {
  const to = (a, tab, sub) => `#/p/${encodeURIComponent(a)}/${tab}${sub ? `/${encodeURIComponent(sub)}` : ''}`, inbox = q => `#/inbox/${encodeURIComponent(q.key)}`;
  const many = (n, one, all = `${one}s`) => `${n} ${n === 1 ? one : all}`, stop = s => String(s || '').trim().replace(/([^.?!…”])$/, '$1.');
  const and = l => l.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const dot = k => `<span class="dot${k ? ` dot-${k}` : ''}" aria-hidden="true"></span>`;
  // The Office's window at text size: lit while working, dark with a lilac edge when gone quiet, a red edge when stuck.
  const win = k => `<span class="p-win" data-k="${k}" aria-hidden="true"><svg viewBox="0 0 12 16"><path d="M1 15V6a5 5 0 0 1 10 0v9z"/><path class="t" d="M3.4 9.6 5.3 11.5 8.8 7.6"/></svg></span>`;
  const row = ({ k, glyph, title, href, sub, meta = '', cls }) => `<li${cls ? ` class="${cls}"` : ''}><div class="row"><span class="g">${glyph || win(k)}</span><span class="t">${href ? `<a class="hit" href="${esc(href)}"><b>${esc(title)}</b></a>` : `<b>${esc(title)}</b>`}${sub ? `<span class="s">${sub}</span>` : ''}</span>${meta ? `<span class="m num">${meta}</span>` : ''}</div></li>`;
  // A closed fold is one quiet line; an opened row shows the rest of itself in place.
  const fold = (key, words, inner, open = false) => `<details class="fold" data-key="${esc(key)}"${open ? ' open' : ''}><summary>${I('chevron-right')}<span>${words}</span></summary><div class="in">${inner}</div></details>`;
  const openRow = (key, glyph, title, sub, inner, open = false) => `<details class="open" data-key="${esc(key)}"${open ? ' open' : ''}><summary class="row"><span class="g">${glyph}</span><span class="t"><b>${esc(title)}</b><span class="s">${sub}</span></span>${I('chevron-down', 'chev')}</summary><div class="in">${inner}</div></details>`;

  // What waits on the owner in this project: what needs them now first.
  const own = p => (state?.queue || []).filter(q => q.project === p.alias && !Inbox.isHidden(q.key)).sort((a, b) => !!b.needs - !!a.needs);
  // A task's `for` and `criteria` are lists, written with commas, spaces or both: "C-11,C-17".
  const ids = v => String(v || '').toUpperCase().split(/[\s,;]+/).filter(Boolean);

  // ── A task: what it is really doing, in a word and a line ──
  const ROLE = { builder: 'Builder', backend: 'Server builder', frontend: 'Screen builder', designer: 'Designer', researcher: 'Researcher', reviewer: 'Reviewer', lead: 'Lead', auditor: 'Auditor' };
  const roleOf = r => ROLE[r] || cap1(String(r || 'builder').replace(/-/g, ' '));
  const agentOf = (p, t) => (p.team?.agents || []).find(a => a.id === t.id) || {};
  const isOver = t => ['done', 'failed'].includes(t.status);
  // Its status, corrected by what its agent and the Inbox say.
  function stateOf(p, t) {
    const x = agentOf(p, t), s = taskStatus(t);
    if (s === 'cancelled') return s;
    if (!isOver(t) && screenAsk(t.title)) return 'screen';
    if (s === 'needs-you') return askOf(t.id).needs ? 'asked' : (state?.queue || []).some(q => q.kind === 'question' && q.id === t.id) ? 'asked-later' : 'asked-lead';
    if (isOver(t)) return s;
    if (x.state === 'paced' && !['stalled', 'paused'].includes(s)) return 'paced';
    // After 45 minutes without a word the server calls a reviewer 'quiet' instead of 'reviewing' (lib/team.mjs): it is
    // still the one at work, so the task is not merely built and waiting.
    if (s === 'review' || (s === 'running' && x.kind === 'reviewer')) return !['reviewing', 'quiet'].includes(x.state) ? 'to-check' : x.quietMin ? 'quiet' : 'review';
    return s === 'running' && x.quietMin ? 'quiet' : s;
  }
  // The tasks that are "Gone quiet" here, for the map: its stored copy can't know, and the two screens must say the same.
  const quietNow = p => (p.tasks || []).filter(t => stateOf(p, t) === 'quiet').map(t => t.id);
  // [what its window shows, the word, the line under it]
  function taskWords(p, t) {
    const x = agentOf(p, t), s = stateOf(p, t), y = reasonWords(t);
    return { running: ['active', 'Working', x.step || 'Getting started'], review: ['active', 'Being checked', x.step || 'The reviewer is on it'], quiet: ['quiet', 'Gone quiet', `Nothing for ${x.quietMin} min, longer than usual`],
      'to-check': ['off', 'Built', y && y !== 'In review' ? y : 'Waits for the reviewer'], paced: ['off', 'Waiting for your plan window', x.resumesAt ? `Carries on at ${x.resumesAt}` : 'Carries on by itself'],
      screen: ['stuck', 'Needs you', 'It asks to open a window on your screen'], asked: ['stuck', 'Asked you a question', 'Answer it in your Inbox'], 'asked-later': ['off', 'Asked you a question', 'It’s in your Inbox for when you have a minute'], 'asked-lead': ['off', 'Asked a question', 'The lead answers it first'],
      stalled: ['stuck', 'Stuck', `${y ? `${stop(y)} ` : ''}The lead decides what happens next`], planned: ['off', 'Waits for your OK', 'Its plan is in your Inbox'], requested: ['off', 'Request', 'A teammate asked for it. The lead plans it'],
      queued: ['off', 'Next', y || 'Starts when a teammate is free'], paused: ['off', 'Paused', y || 'The lead decides what happens next'], done: ['done', 'Finished', y], cancelled: ['off', 'Cancelled', y], failed: ['off', 'Failed', y] }[s] || ['off', cap1(String(s)), y];
  }
  const INK = { active: 'is-active', stuck: 'is-needs', done: 'is-done' }, RANK = { stuck: 0, quiet: 1, active: 2, off: 3, done: 4 };
  const byRank = (p, l) => l.map(t => [RANK[taskWords(p, t)[0]], t]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  // Whoever has gone quiet promises no time left, as on the server (F-33).
  const left = (p, t) => (t.eta && stateOf(p, t) === 'running' ? `${t.eta.low}–${t.eta.high} min left` : '');
  // A stuck task says since when. Any other says when it last did something: a held task's card is touched every minute,
  // so there its agent's own time counts.
  const time = (p, t) => { const s = stateOf(p, t); return ['stalled', 'asked', 'screen'].includes(s) ? `since ${when(t.updated)}` : when((['running', 'quiet', 'review', 'paced'].includes(s) && agentOf(p, t).lastAt) || t.updated); };
  const placeOf = (p, t) => (t.place ? `<a class="place" href="${esc(to(p.alias, 'map', t.place[0]))}" aria-label="${esc(t.place[1])}, on the map">${esc(t.place[1])}</a>` : '');
  const link = t => `#/t/${encodeURIComponent(t.id)}`;
  const taskRow = (p, t) => {
    const [k, w, step] = taskWords(p, t), who = roleOf(t.role), l = left(p, t);
    return row({ k, title: titleWords(t.title), href: link(t), sub: `${k === 'done' ? who : `<b class="${INK[k] || ''}">${esc(w)}</b> · ${esc(who)}`}${step ? ` · ${esc(step)}` : ''}`, meta: `${placeOf(p, t)}<span>${l ? `${l} · ` : ''}${esc(time(p, t))}</span>` });
  };

  // ── The round: a row a line, with the task working on it ──
  // The tasks on a line, the one that says most first: stuck, quiet, working.
  const servesOf = (p, i) => byRank(p, (p.tasks || []).filter(t => ids(t.for).includes(String(i.id).toUpperCase()) && !['failed', 'cancelled'].includes(stateOf(p, t))));
  const live = r => r.items.filter(i => !['accepted', 'moved', 'dropped'].includes(i.status));
  const said = i => (i.feedback ? `<br>You said “${esc(i.feedback)}”` : '');
  // shownBy (task id → line id) collects which tasks got a row here; otherOpen takes away those, and no others.
  function lineRow(p, i, shownBy, mine) {
    const l = servesOf(p, i), t = l[0], q = mine.find(x => x.item?.id === i.id);
    if (i.status === 'ready') {
      const open = l.filter(x => !isOver(x)).length;
      return row({ k: 'done', title: i.text, href: q ? inbox(q) : t && isOver(t) ? link(t) : '', sub: `<b class="is-done">Ready</b> · Waiting for you to look${open ? ` · ${many(open, 'task')} still open on it` : ''}`, meta: t ? placeOf(p, t) : '' });
    }
    if (!t || isOver(t)) return row({ k: 'off', title: i.text, href: t ? link(t) : '', sub: i.status === 'sent-back' ? `<b>Sent back</b> · Nobody is on it yet${said(i)}` : t ? '<b>Not ready yet</b> · Its last task is finished' : `Not started${said(i)}` });
    const [k, w, step] = taskWords(p, t), more = l.filter(x => x !== t && !isOver(x)).length, twin = shownBy.has(t.id);
    shownBy.set(t.id, i.id);
    return row({ k, title: i.text, href: link(t), sub: `<b class="${INK[k] || ''}">${esc(w)}</b> · ${esc(twin ? `Same task: ${titleWords(t.title)}` : step)}${more ? ` · ${many(more, 'more task')} on it` : ''}${said(i)}`, meta: `${placeOf(p, t)}${twin ? '' : `<span>${left(p, t) || (k === 'stuck' ? esc(time(p, t)) : '')}</span>`}` });
  }
  // The round's rows in the order that says most, and which tasks they show.
  function lines(p) {
    const r = p.checklist, shownBy = new Map();
    if (!r || r.status === 'proposed') return { rows: r ? live(r).map(i => row({ k: 'off', title: i.text, sub: said(i).slice(4) })).join('') : '', shownBy };
    const mine = own(p), mark = i => { const t = servesOf(p, i)[0]; return i.status === 'ready' ? 2.5 : t ? RANK[taskWords(p, t)[0]] : 3; };
    return { rows: live(r).map(i => [mark(i), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => lineRow(p, i, shownBy, mine)).join(''), shownBy };
  }
  // The lines that are over: accepted, moved or dropped, each with its word and what the owner said.
  function settled(r) {
    const is = s => r.items.filter(i => i.status === s), ok = is('accepted'), moved = is('moved'), gone = is('dropped');
    const ENDED = { accepted: () => 'You accepted it', moved: i => `<b>Next round</b>${i.ownerMoved ? ` · You said “${esc(i.ownerMoved)}”` : ''}`, dropped: i => `<b>Dropped</b>${i.ownerDropped ? ` · You said “${esc(i.ownerDropped)}”` : ''}` };
    const words = and([ok.length && `the ${ok.length} you accepted`, moved.length && `${moved.length} moved to the next round`, gone.length && `${gone.length} dropped`].filter(Boolean));
    return words && fold('settled', `Show ${words}`, `<ul class="rows">${[...ok, ...moved, ...gone].map(i => row({ k: i.status === 'accepted' ? 'done' : 'off', title: i.text, sub: ENDED[i.status](i) })).join('')}</ul>`);
  }

  // ── Every other open task ──
  // Why a task stands apart from the lines: the lead's reason, or the line it works on and what became of that line.
  const BECAME = { accepted: ', which you accepted', moved: ', moved to the next round', dropped: ', which was dropped', ready: ', which waits for you to look' };
  const apart = (p, t) => {
    const r = p.checklist, o = r?.outside?.find(x => x.id === t.id), i = r?.items.find(x => ids(t.for).includes(String(x.id).toUpperCase()));
    return o ? `<br>Added because ${esc(o.why)}` : i ? `<br>For “${esc(i.text)}”${BECAME[i.status] || ''}` : '';
  };
  const outRow = (p, t) => { const [k, w, step] = taskWords(p, t); return row({ k, title: titleWords(t.title), href: link(t), sub: `<b class="${INK[k] || ''}">${esc(w)}</b>${step ? ` · ${esc(step)}` : ''}${apart(p, t)}`, meta: `${placeOf(p, t)}<span>${isOver(t) ? esc(when(t.updated)) : left(p, t) || (k === 'stuck' ? esc(time(p, t)) : '')}</span>` }); };
  // The rule that keeps Overview whole: start from every open task and take away only those that have a row on a line. It
  // never asks what became of the line, so a new kind of line can't hide a task. Stuck, asking, gone quiet or working
  // always has a row of its own; the calm ones fill up to five rows and the rest are counted.
  const CALM = [['paced', 'waiting for your plan window'], ['planned', 'waiting for your OK'], ['to-check', 'built'], ['queued', 'next'], ['requested', 'requested'], ['paused', 'paused']];
  function otherOpen(p) {
    const { shownBy } = lines(p), r = p.checklist, calmAt = t => CALM.findIndex(c => c[0] === stateOf(p, t)), told = t => (r?.outside || []).some(o => o.id === t.id);
    const l = byRank(p, (p.tasks || []).filter(t => !isOver(t) && !shownBy.has(t.id)));
    const loud = l.filter(t => calmAt(t) < 0), calm = l.filter(t => calmAt(t) >= 0).sort((a, b) => told(b) - told(a) || calmAt(a) - calmAt(b));
    const room = Math.max(0, 5 - loud.length), fit = calm.length <= room + 1 ? calm.length : room, rest = calm.slice(fit); // a count of one would take the room of its row
    const done = (p.tasks || []).filter(t => isOver(t) && told(t));
    if (!l.length && !done.length) return '';
    return `${l.length ? `<h3 class="p-h">${r ? 'Other open tasks' : 'Open tasks'} <span class="n">${l.length}</span></h3>` : ''}
      ${rest.length < l.length ? `<ul class="rows">${[...loud, ...calm.slice(0, fit)].map(t => outRow(p, t)).join('')}</ul>` : ''}
      ${rest.length ? `<a class="link p-more" data-more="${rest.length}" href="${esc(to(p.alias, 'tasks'))}">${rest.length} more in Tasks: ${CALM.map(([s, w]) => [rest.filter(t => stateOf(p, t) === s).length, w]).filter(x => x[0]).map(([n, w]) => `${n} ${w}`).join(', ')}</a>` : ''}
      ${done.length ? fold('out-done', `Show ${done.length} finished outside this round`, `<ul class="rows">${done.map(t => outRow(p, t)).join('')}</ul>`) : ''}`;
  }

  // ── The first sentence, and one on what happens meanwhile. The second never says work goes on when it doesn't. ──
  function say(p, S) {
    const tasks = p.tasks || [], agents = p.team?.agents || [], at = new Map(tasks.map(t => [t, stateOf(p, t)])), of = (...s) => tasks.filter(t => s.includes(at.get(t)));
    const n = S.needsNow, busy = of('running', 'review'), hush = of('quiet'), wait = of('paced').length, next = of('queued').length, going = busy.length + hush.length, lead = S.lead ?? p.lead?.running;
    const meanwhile = S.atLimit ? 'New work waits. The work already started carries on.' : !lead ? (going ? 'The lead is off. The work already started carries on.' : 'The lead is off, so nothing new starts.') : busy.length ? `The team keeps building${n ? ' meanwhile' : ''}.` : going ? 'The team has gone quiet.' : wait ? 'The team waits for your plan window.' : 'Nothing is being built right now.';
    const things = (n, one, all) => (n === 1 ? `One thing ${one}` : `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] || n} things ${all}`);
    if (n) return [`${things(n, 'needs', 'need')} you now.`, meanwhile];
    if (S.waiting) return [`${things(S.waiting, 'waits', 'wait')} for you.`, `No rush. ${meanwhile}`];
    if (p.closed) return ['This project is closed.', 'Its history stays here. You can reopen it in Settings.'];
    if (!lead) return going ? ['The lead is off. The work already started carries on.', 'Nothing new starts until you start it again.'] : ['The lead is off.', 'Nothing new starts until you start it. The button is at the top.'];
    if (p.phase === 'brief' && !p.charter) return ['The lead is reading your description.', 'It writes a charter next, and that comes to your Inbox. Nothing to do now.'];
    const PHASE = { brief: 'The lead is shaping the brief.', spec: 'The spec is being written.', design: 'The design is being drawn.', contracts: 'The contracts are being drafted.' }[p.phase];
    if (PHASE) return [PHASE, 'It comes to your Inbox when it is ready for your OK.'];
    const calm = 'Nothing needs you right now.', doing = (kind, s) => agents.some(a => a.kind === kind && a.state === s);
    if (busy.length) return [of('running').length ? 'The team is building.' : 'Finished work is being checked.', calm];
    if (hush.length) return ['The team has gone quiet.', `Nothing for ${Math.max(...hush.map(t => agentOf(p, t).quietMin))} min, longer than usual.`];
    const stuck = of('stalled').length;
    if (stuck) return [`${many(stuck, 'task is', 'tasks are')} stuck.`, 'The lead decides what happens next.'];
    if (p.checklist?.status === 'done') return [`Round ${p.checklist.n} is finished.`, 'The lead proposes the next one. It comes to your Inbox.'];
    if (doing('auditor', 'auditing')) return ['The auditor is checking the work.', calm];
    if (doing('lead', 'working')) return ['The lead is planning.', calm];
    if (wait) return ['The team waits for your plan window.', 'It carries on by itself.'];
    if (next) return [`${many(next, 'task starts', 'tasks start')} as soon as a teammate is free.`, calm];
    const held = of('paused').length, built = of('to-check').length;
    if (held) return ['Work is paused.', 'The lead decides what happens next.'];
    if (built) return [`${many(built, 'task is', 'tasks are')} built.`, 'Nothing else is being built right now.'];
    return tasks.some(t => !isOver(t)) ? ['Nothing is being built right now.', 'The lead decides what happens next.'] : tasks.length ? ['All current work is finished.', 'Tell the lead what’s next with Talk.'] : ['The lead is planning the build.', 'Its plans come to your Inbox.'];
  }

  // ── Where the work is: the map's subjects in words, in the map's own order. No map, nothing here. ──
  function mini(p) {
    const parts = p.map?.parts || [];
    if (!parts.length) return '';
    const inRoom = id => { const l = (p.tasks || []).filter(t => t.place?.[0] === id && !isOver(t)).map(t => stateOf(p, t)), any = (...s) => l.some(x => s.includes(x)); return any('running', 'review') ? 'active' : any('stalled', 'asked', 'screen') ? 'stuck' : any('quiet') ? 'quiet' : ''; };
    const lit = parts.map(x => [x, inRoom(x.id)]), names = k => lit.filter(x => x[1] === k).map(x => x[0].name), on = names('active'), bad = names('stuck'), hush = names('quiet');
    const WORD = { active: 'being worked on', stuck: 'stuck or waiting for you', quiet: 'gone quiet' };
    return `<section class="mini" aria-labelledby="where-h"><header><h2 class="p-h" id="where-h">Where the work is</h2><a class="link" href="${esc(to(p.alias, 'map'))}">Open the map</a></header>
      <div class="mini-plan">${lit.map(([x, k]) => `<a href="${esc(to(p.alias, 'map', x.id))}" data-k="${k}"${k ? ` aria-label="${esc(x.name)}, ${WORD[k]}"` : ''}><span>${esc(x.name)}</span></a>`).join('')}</div>
      <p>${[on.length ? 'Lit: being worked on now.' : hush.length ? '' : 'Nobody is working right now.', bad.length && 'Red edge: stuck or waiting for you.', hush.length && 'Lilac edge: gone quiet.'].filter(Boolean).join(' ')}</p>
      <a class="mini-line" href="${esc(to(p.alias, 'map'))}"><span class="gl" aria-hidden="true">${lit.slice(0, 16).map(([, k]) => `<i data-k="${k}"></i>`).join('')}</span><span><b>Map</b><span class="s">${[on.length ? `Work in ${esc(and(on))}.` : hush.length ? '' : 'Nobody is working right now.', bad.length && `<em>${esc(and(bad))}: stuck or waiting for you.</em>`, hush.length && `${esc(and(hush))}: gone quiet.`].filter(Boolean).join(' ')}</span></span>${I('chevron-right')}</a></section>`;
  }

  return { to, inbox, many, stop, and, dot, win, row, fold, openRow, own, ids, roleOf, isOver, stateOf, quietNow, taskWords, byRank, taskRow, INK, live, lines, settled, otherOpen, say, mini, placeOf, link };
})();
// The round the team is working from, or the one waiting for a yes, high on the project's Overview: its lines with the
// task on each, how far along it is, what was agreed and what is spent. Never a date (R-31).
function roundCard(p) {
  const r = p.checklist;
  if (!r) return `<section class="p-sec m-round" data-r="round"><h2 class="p-h">This round</h2><p class="p-quiet">There is no list yet. The lead proposes a short one, and nothing new starts until you approve it.</p></section>`;
  const next = r.status === 'proposed', live = Rows.live(r), look = live.filter(i => i.status === 'ready').length, { rows } = Rows.lines(p);
  const how = next ? 'Waits for your OK' : r.status === 'done' ? 'Finished. The lead proposes the next one' : look && look === live.length ? `Everything is built. ${look === 1 ? 'One line waits' : `${look} lines wait`} for you to look` : '';
  const q = next && Rows.own(p).find(x => x.kind === 'checklist');
  return `<section class="p-sec m-round" data-r="round"><h2 class="p-h">${next ? 'Next round' : 'This round'}${how ? ` <span class="n">${how}</span>` : ''}</h2>
    <p class="m-goal">${esc(Rows.stop(r.goal))}</p>${roundFacts(r)}
    ${rows ? `<ul class="rows">${rows}</ul>` : ''}${next ? `<a class="link p-more" href="${q ? Rows.inbox(q) : '#/inbox'}">Approve it in the Inbox</a>` : Rows.settled(r)}</section>`;
}
const ASK_KIND = { approval: 'Approval', question: 'Question', feedback: 'Feedback wanted', update: 'Update', note: 'You wrote' };
// A command the lead wants run on this PC (atelier ask … --run): shown word for word before approving, its output after.
const RUN_STATE = { waiting: 'Runs when you approve', running: 'Running now', done: 'Ran fine', failed: 'Ran, and it failed', 'not-run': 'Not run' };
function askRun(a, says) {
  const r = a.run;
  if (!r) return '';
  const out = [r.error, (r.output || '').trim().split('\n').slice(-12).join('\n')].filter(Boolean).join('\n');
  return `<div class="m-run"><p class="section-label" style="margin:0">${esc(says || RUN_STATE[r.state] || r.state)} · on this PC${r.cwd ? ` in ${esc(r.cwd)}` : ''} · ${esc(r.shell)}</p>
    <pre class="m-cmd"><code>${esc(r.command)}</code></pre>${out ? `<details class="details"><summary>What it printed</summary><pre class="m-cmd"><code>${esc(out)}</code></pre></details>` : ''}</div>`;
}
// Approving this runs a command or starts plans. With a note typed, the page asks first (C-68: a note beginning "no ..."
// was sent with Approve, and the command ran). The server holds the same rule (lib/dashboard.mjs, 'note-first').
const askStarts = a => !!a && a.kind === 'approval' && !a.reply && !!(a.run || a.plans?.length);
const noteFirst = (b, a) => b.action === 'ask-answer' && b.verdict === 'approve' && !!b.text && askStarts(a);

// The N1 mark (design/brand/r2/marks.js): the arched window and the patch of light it throws. Its small cut is used at 20 px and under.
const markN1 = (size = 20) => {
  const W1 = 'M8.5 22V11.5a7.5 7.5 0 0 1 15 0V22z';
  const body = size <= 20
    ? `<path d="${W1}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M16 4v18" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M7 24.5h17l5 6.5H12z" style="fill:var(--brand-accent)"/>`
    : `<path d="${W1}" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round"/><path d="M16 4v18M8.5 13.5h15" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.5 24.5h15l5 6h-15z" style="fill:var(--brand-accent)"/>`;
  return `<svg class="lg" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">${body}</svg>`;
};
const lockup = (size = 20) => `<span class="lockup">${markN1(size)}<span class="wm">Atelier</span></span>`;

// ---------- theme and motion ----------
// Dark on first run everywhere (ruling R-7). After that a phone follows the device's setting; a desktop stays dark.
// The owner's own pick in Settings (dark, light, follow the device) overrides both. The tokens never guess.
const ROOT = document.documentElement;
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const firstRun = !store.get('atelier-seen');
store.set('atelier-seen', '1');
const isPhone = () => matchMedia('(max-width: 767px)').matches;
function applyTheme() {
  const pick = store.get('atelier-theme'); // dark | light | device | null
  const device = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  const theme = pick === 'dark' || pick === 'light' ? pick : pick === 'device' ? device : !firstRun && isPhone() ? device : 'dark';
  ROOT.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#edf0f3' : '#0b0e12');
}
applyTheme();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (RM) ROOT.dataset.motion = 'reduce';
const shot = new URLSearchParams(location.search).has('shot'); // full-page screenshots: sticky bars sit in flow
if (shot) ROOT.classList.add('is-shot');

// Linear-style status glyphs for the old screens: outline = not started, half = in progress, filled = finished.
function st(status, title = status) {
  const c = { lilac: 'var(--lilac)', red: 'var(--red)', green: 'var(--green)', muted: 'var(--faint)', fg: 'var(--fg2)', on: 'var(--surface)' };
  const svg = inner => `<svg class="st" viewBox="0 0 14 14" aria-label="${esc(title)}" role="img">${inner}</svg>`;
  switch (status) {
    case 'planned': case 'draft': case 'requested': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.muted}" stroke-width="1.5" stroke-dasharray="1.6 1.8"/>`);
    case 'queued': case 'approved': case 'open': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.fg}" stroke-width="1.5"/>`);
    case 'running': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.lilac}" stroke-width="1.5"/><path d="M7 3.5a3.5 3.5 0 0 1 0 7z" fill="${c.lilac}"/>`);
    case 'review': case 'awaiting-owner': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.lilac}" stroke-width="1.5"/><path d="M7 3.5a3.5 3.5 0 1 1-3.5 3.5H7z" fill="${c.lilac}"/>`);
    case 'done': case 'pass': case 'accepted': case 'confirmed': return svg(`<circle cx="7" cy="7" r="6.2" fill="${c.green}"/><path d="M4.3 7.2l1.9 1.9 3.6-3.8" fill="none" stroke="${c.on}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`);
    case 'needs-you': case 'fail': case 'stalled': case 'high': return svg(`<circle cx="7" cy="7" r="6.2" fill="${c.red}"/><path d="M7 3.8v3.6M7 9.8v.2" stroke="${c.on}" stroke-width="1.6" stroke-linecap="round"/>`);
    case 'failed': case 'rejected': case 'retired': case 'dismissed': case 'cancelled': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.muted}" stroke-width="1.5"/><path d="M5 5l4 4M9 5l-4 4" stroke="${c.muted}" stroke-width="1.4" stroke-linecap="round"/>`);
    case 'paused': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.muted}" stroke-width="1.5"/><path d="M5.8 5v4M8.2 5v4" stroke="${c.muted}" stroke-width="1.4" stroke-linecap="round"/>`);
    case 'medium': case 'low': return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.fg}" stroke-width="1.5"/><path d="M7 4.2v3.4M7 9.6v.2" stroke="${c.fg}" stroke-width="1.5" stroke-linecap="round"/>`);
    default: return svg(`<circle cx="7" cy="7" r="5.5" fill="none" stroke="${c.muted}" stroke-width="1.5"/>`);
  }
}
// A task closed because it was cancelled, replaced or a duplicate is cancelled, never a green "Done" (C-2; the server's
// NOT_DONE in lib/dashboard.mjs is the same rule).
const NOT_DONE = /\b(?:cancelled|superseded|duplicate of|folded into)\b/i;
const taskStatus = t => /^(?:failed|done)$/.test(t.status) && NOT_DONE.test(t.reason || '') ? 'cancelled' : t.status;
// A running task the runner holds for the plan window (the server's 'paced' state): waiting, not working, never quiet.
const pacedWords = x => `Waiting for your plan window${x?.resumesAt ? `, carries on at ${x.resumesAt}` : ''}`;
// The server writes a real stop as exactly this; an agent's or the runner's text can merely mention the owner.
const stoppedByYou = s => String(s || '').trim() === 'stopped by owner';
// A task's reason as one plain sentence (F-6, SPEC R3). The runner's raw note (prefixes, commands, hashes, branch names)
// stays on the task page under Details; rows and steps show only this.
function reasonWords(t) {
  const r = String(t?.reason || '').trim();
  if (!r) return '';
  if (/^paced:/.test(r)) return 'Waiting for your plan window';
  if (/cancelled by (the )?owner/i.test(r)) return 'You cancelled it';
  if (/cancelled/i.test(r)) return 'The lead cancelled it';
  if (/superseded|duplicate of|folded into/i.test(r)) return 'Replaced by later work';
  if (/^(merged|landed|in main)\b/i.test(r)) { const b = r.match(/\b(?:into|on|in) (main|v\d+)\b/i)?.[1]; return b ? `Merged into ${b}` : 'Merged'; }
  if (/^ready on (local )?branch/i.test(r)) return 'Ready on its branch for you to merge';
  if (/^(waiting on request|request:)/i.test(r)) return 'Waiting on another teammate';
  if (/in review/i.test(r)) return 'In review';
  if (t.status === 'paused' && stoppedByYou(r)) return 'You stopped it';
  // Anything else: keep it only if it already reads as a short plain sentence.
  const s = r.replace(/^for the lead:\s*/i, '').replace(/^[a-z-]+:\s*/i, '').replace(/\s*\([0-9a-f]{7,40}\)/g, '').trim();
  return s.length <= 70 && !/[`/\\#{}<>=]|\b[0-9a-f]{7,40}\b|\b[a-z]+\/[a-z0-9-]+\b|\.(md|mjs|js|json)\b/i.test(s) ? titleWords(s) : '';
}
const STATUS_WORD = { 'needs-you': 'Needs you', running: 'Working', queued: 'Queued', planned: 'Waiting for your OK', requested: 'Request', review: 'In review', done: 'Done', stalled: 'Stalled', failed: 'Failed', cancelled: 'Cancelled', paused: 'Paused' };

// ---------- data ----------
// A read that never comes back is given up after this long, and counts as one that failed, so whoever waits for it asks
// again. Without an end, one lost answer left a link on "Looking for this item" for good while the page's other reads
// went on, and one lost while the page loaded left it on its skeleton (e554). Far longer than a real answer takes: the
// server gives an old copy after 4 s, and asked again while it is still building, it answers with that same build.
// no-store: the browser otherwise sends reads of one address one after another, each waiting for the last one's answer, so
// two that were meant to listen at once queued instead, for up to 30 s (2jxz). Nothing is lost: the server allows no copy.
const READ_LONGEST = 30_000;
async function get(path, opts) {
  const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: globalThis.AbortSignal?.timeout?.(READ_LONGEST), ...opts });
  if (r.status === 401) { renderLogin(); throw new Error('signed out'); }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j?.stale) refreshSoon();
  return j;
}

// The server answered from an old build and is rebuilding it: ask again now, and the server answers when
// the rebuild is ready (not on the next 15 s tick).
function refreshSoon() {
  if (refreshSoon.timer || refreshSoon.tries >= 5) return; // a few tries per 15 s refresh, in case a rebuild keeps failing
  refreshSoon.tries = (refreshSoon.tries || 0) + 1;
  refreshSoon.timer = setTimeout(() => {
    refreshSoon.timer = null;
    if (document.hidden || !state) return;
    if (busy()) return refreshSoon(); // don't redraw under the owner; check again later
    refresh(true).catch(() => {});
  }, 300);
}

// POST an action exactly as today: same names and arguments, X-Atelier on every POST.
async function postRaw(body, keepalive) {
  const r = await fetch('/api/action', { method: 'POST', credentials: 'same-origin', keepalive: !!keepalive, headers: { 'Content-Type': 'application/json', 'X-Atelier': '1' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: 'Something went wrong' }));
  graceSaw(j);
  return { r, j };
}
async function post(body, opts = {}) {
  let { r, j } = await postRaw(body, opts.keepalive);
  // Refused for want of Face ID while this device's window is open (the owner already sent this on purpose; it isn't
  // a probe): send it once more under the window, at the version it was drawn with, with no prompt. A window that
  // closed meanwhile answers needs-face-id again and falls through to the Face ID below. Its length is never covered.
  if (r.status === 403 && j.signWith && FACE_AGAIN.has(j.code) && graceOpen() && !body.useGrace && body.action !== 'owner-grace') {
    asDrawn(j.signWith, body);
    ({ r, j } = await postRaw({ ...body, useGrace: true }, opts.keepalive));
  }
  // A risky decision the server refused for want of Face ID (nothing was done): confirm it now and send it once more.
  // This is how screens that send at once get Face ID; the Inbox and the task dock sign at the tap (faceFirst).
  // Sent under a window that has just closed, it lands here too, and simply asks for Face ID as it would have.
  if (r.status === 403 && j.signWith && FACE_AGAIN.has(j.code) && !opts.keepalive && faceOn() && pkCould()) {
    body = { ...body }; delete body.useGrace;
    asDrawn(j.signWith, body);
    const faceId = await faceAssert(j.signWith, body);
    if (faceId) ({ r, j } = await postRaw({ ...body, faceId }));
  }
  // code 'changed' or 'gone' (409): the item isn't what the owner saw any more, and nothing was done.
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status, code: j.code || '' });
  opts.reply?.(j); // a setting or charter just saved comes back with its new version
  return j.result ?? true;
}

// A decision refused because the item isn't what was drawn any more (audit finding 5): say so in one sentence, and
// draw it as it is now. The read in flight may be from before the change, so wait for it and read again.
const isChanged = e => e.status === 409 && (e.code === 'changed' || e.code === 'gone');
const saidChanged = e => e.code === 'gone' ? 'This was already decided or has gone, so nothing was done.' : 'This changed since you opened it, so nothing was done: look at the new version.';
const redraw = async () => { await refreshing?.catch(() => {}); await refresh().catch(() => {}); };
// The server names the item to sign as it is now (signWith). Only the version that was on screen is ever signed or sent
// under the open window: taking the server's instead approved words the owner had not seen (found by 5dte).
function asDrawn(item, body) {
  if (item.version == null || String(item.version) === String(body.version)) return;
  const code = body.version === undefined ? 'no-version' : 'changed';
  throw Object.assign(new Error(code === 'changed' ? saidChanged({ code }) : 'This page didn’t say which version you were looking at, so nothing was done. Reload it, look again, then decide.'), { status: 409, code });
}
// An item that changed while it was open is drawn again with this line by its buttons, and for a moment its buttons do
// nothing: a press already on its way was meant for the old words.
const CHANGED_HOLD = 1000;
const changedNote = (text, at = Date.now()) => `<p class="dock-msg is-changed" role="status" data-said="${at}">${I('refresh')}<span>${esc(text)}</span></p>`;
const CHANGED = 'This changed since you opened it. You’re looking at the new version now.';
// The version a screen drew, as its attribute. None from a server not yet restarted: then none is sent.
const vAttr = v => v ? ` data-v="${esc(v)}"` : '';

// The old screens' actions: send at once, say so in a toast, redraw.
// `refused` may take over a server's refusal (return true) to show it somewhere that stays, instead of a toast.
async function act(body, done = 'Done', refused, opts) {
  try {
    const r = await post(body, opts);
    toast(faceRisky(body) && !faceOn() ? `${done}. ${FACE_NUDGE}` : done);
    await refresh().catch(() => {}); // it was sent: a read that fails after it is no reason to say it wasn't
    return r;
  } catch (e) {
    const offline = /fetch|network/i.test(e.message);
    if (!offline && refused?.(e)) return null;
    toast(offline ? 'Couldn’t reach Atelier. Nothing was sent.' : e.message, { error: true });
    return null;
  }
}

let refreshing = null;
async function refresh(wait) {
  if (refreshing && !wait) return refreshing;
  refreshing = (async () => {
    try {
      const s = await get(`/api/overview${wait ? '?wait' : ''}`);
      if (wait && busy() && place() !== 'inbox') return refreshSoon(); // the owner started typing while we waited (the Inbox keeps what they type)
      state = s; failedAt = 0; lastOk = Date.now(); graceSaw(s);
      // A new version of the dashboard was installed: reload so the owner always sees the latest.
      // (not while they write, a note or to a lead: that would drop the words; the next refresh after it does).
      const writing = busy() || (typeof Talk !== 'undefined' && Talk.holds(document.activeElement));
      if (loadedVersion && state.version && state.version !== loadedVersion && !Inbox.pending() && !writing) return location.reload();
      loadedVersion = loadedVersion || state.version;
      await route({ refreshing: true, wait });
      if (typeof Talk !== 'undefined') Talk.resume();
    } catch (e) {
      if (e.message === 'signed out') throw e;
      failedAt = Date.now();
      await route({ refreshing: true });
      throw e;
    } finally { refreshing = null; }
  })();
  return refreshing;
}

// ---------- the one summary, as the screens show it ----------
// Everything here is read from overview.summary. The one adjustment is the Inbox's own: a decision you just made
// (still inside its Undo window) has left the list, so it has left the counts too, on every screen at once.
function counts() {
  const s = state?.summary;
  if (!s) return null;
  const gone = Inbox.hiddenItems();
  const projects = {};
  for (const [a, p] of Object.entries(s.projects)) {
    const mine = gone.filter(x => x.project === a);
    projects[a] = { ...p, waiting: p.waiting - mine.length, needsNow: p.needsNow - mine.filter(x => x.needs).length };
  }
  return { ...s, waiting: s.waiting - gone.length, needsNow: s.needsNow - gone.filter(x => x.needs).length, decidedToday: s.decidedToday + Inbox.localDecided(), projects };
}

// ---------- shell: sidebar, rail, top bar, tab bar ----------
function place() {
  const [, kind, a] = (location.hash || '#/inbox').split('?')[0].split('/');
  if ((kind === 'p' || kind === 'see') && a) return decodeURIComponent(a);
  const sp = kind === 'settings' && new URLSearchParams(location.hash.split('?')[1] || '').get('p');
  if (sp) return sp; // one project's settings sit under that project in the sidebar (D6)
  return kind || 'inbox';
}

// The owner's order for projects everywhere they're listed: lead on first, then the most recently active (its newest
// event or task change), so what's live sits at the top and long-idle projects sink.
const lastAt = p => Math.max(0, ...[p.events?.[0]?.ts, ...(p.tasks || []).map(t => t.updated)].map(t => Date.parse(t) || 0));
// Closed projects go last, wherever they still show.
const byRecent = list => [...list].sort((a, b) => (+!!a.closed - +!!b.closed) || (+!!b.lead?.running - +!!a.lead?.running) || (lastAt(b) - lastAt(a)));

function renderChrome() {
  const cur = place();
  const C = counts(), k = !!C;
  const P = byRecent((state?.projects || []).filter(p => !p.error && !p.closed));
  const n = v => (k && v ? v : '');
  const now = C ? { waiting: C.waiting, needs: C.needsNow, working: C.working } : {};
  const aria = c => (cur === c ? ' aria-current="page"' : '');
  const inboxLabel = k ? `Inbox, ${now.waiting} waiting${now.needs ? `, ${now.needs} need${now.needs === 1 ? 's' : ''} you now` : ''}` : 'Inbox';
  // Next to each project: how many items wait on you there (the inventory's line, F-35), red when one needs you now,
  // so the rows add up to the Inbox's figure. Who is working there is said only where it is labelled (Office, project page).
  const pw = a => C?.projects[a]?.waiting || 0, pn = a => C?.projects[a]?.needsNow || 0;
  const pk = a => C?.projects[a]?.working || 0;
  const plan = C?.plan?.sevenDay, pw4 = planWords(C?.plan, state?.pace);
  const atLimit = C?.atLimit || [];
  const limitLine = !P.length ? 'No projects yet' : atLimit.length ? `${atLimit.join(', ')} ${atLimit.length === 1 ? 'is' : 'are'} at ${atLimit.length === 1 ? 'its' : 'their'} daily limit` : 'Every project within its budget';
  const spent = k ? money(C.spentToday) : '–';
  $('side').innerHTML = `
    <a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${lockup()}</a>
    <nav class="nav" aria-label="Places">
      <a class="nav-item" href="#/inbox"${aria('inbox')} aria-label="${inboxLabel}">${I('inbox')}Inbox<span class="count${now.needs ? ' is-needs' : ''}" data-count="waiting">${n(now.waiting)}</span></a>
      <a class="nav-item" href="#/office"${aria('office')} aria-label="Office${n(now.working) && `, ${now.working} working`}">${I('office')}Office<span class="count is-active">${n(now.working) && `${now.working} working`}</span></a>
      <a class="nav-item" href="#/activity"${aria('activity')}>${I('activity')}Activity</a>
      <a class="nav-item" href="#/effectiveness"${aria('effectiveness')}>${I('outcome')}Effectiveness</a>
    </nav>
    <nav class="nav" aria-label="Projects">
      <a class="nav-item" href="#/projects"${aria('projects')}>${I('projects')}Projects</a>
      ${P.map(p => `<a class="nav-item" href="#/p/${esc(p.alias)}/overview"${aria(p.alias)} aria-label="${esc(p.alias)}${n(pk(p.alias)) && `, ${pk(p.alias)} working`}${n(pw(p.alias)) && `, ${pw(p.alias)} waiting in the Inbox`}, lead ${p.lead?.running ? 'on' : 'off'}"><span class="dot${p.lead?.running ? ' dot-active' : ''}" role="img" aria-label="${p.lead?.running ? 'Lead on' : 'Lead off'}"></span>${esc(p.alias)}<span class="count${pn(p.alias) ? ' is-needs' : ''}" data-count="waiting">${n(pw(p.alias))}</span></a>`).join('')}
      <a class="nav-item" href="#/new"${aria('new')}>${I('plus')}New project</a>
    </nav>
    <div class="sidebar-foot">
      <div class="meter" title="Your whole Claude plan: this includes your own chats and Claude Code sessions, not just Atelier."><div class="meter-head"><span>Claude plan</span></div>${k && pw4.lines.length ? [[pw4.week, C.plan.sevenDay, 'week', state?.pace?.sevenDay]].filter(([x]) => x).map(([x, w, name, stop]) => `<div class="meter-win"><span class="meter-foot" title="${esc(x.line)}">${esc(x.brief)}</span><div class="meter-track${w.used >= 100 ? ' is-full' : ''}" role="img" aria-label="${esc(`${w.used}% of the ${name} used`)}"><i style="--value:${Math.min(100, w.used)}%"></i>${paceTick(w)}${Number(stop) ? `<b class="meter-stop" style="--at:${Number(stop)}%" title="Atelier stops here"></b>` : ''}</div></div>`).join('') : '<span class="meter-foot">Shows after the first run</span>'}</div>
      <div class="meter"><div class="meter-head"><span>Spent today</span><b class="num">${spent}</b></div><span class="meter-foot">${esc(limitLine)}</span></div>
      <a class="nav-item" href="#/settings"${aria('settings')} style="margin:0 calc(-1 * var(--space-2))">${I('settings')}Settings</a>
    </div>`;
  $('rail').innerHTML = `
    <a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${markN1(22)}</a>
    <a href="#/inbox" aria-label="${inboxLabel}"${aria('inbox')}>${I('inbox')}${n(now.waiting) && `<span class="rc${now.needs ? ' is-needs' : ''}">${now.waiting}</span>`}</a>
    <a href="#/office" aria-label="Office${k ? `, ${now.working} working` : ''}"${aria('office')}>${I('office')}${n(now.working) && `<span class="rc is-active">${now.working}</span>`}</a>
    <a href="#/activity" aria-label="Activity"${aria('activity')}>${I('activity')}</a>
    <a href="#/effectiveness" aria-label="Effectiveness"${aria('effectiveness')}>${I('outcome')}</a>
    <hr>
    <a href="#/projects" aria-label="Projects"${aria('projects')}>${I('projects')}</a>
    ${P.map(p => `<a href="#/p/${esc(p.alias)}/overview" aria-label="${esc(p.alias)}${n(pw(p.alias)) && `, ${pw(p.alias)} waiting`}, lead ${p.lead?.running ? 'on' : 'off'}"${aria(p.alias)}><span class="ini">${esc(p.alias.slice(0, 2))}</span><span class="dot${p.lead?.running ? ' dot-active' : ''}"></span></a>`).join('')}
    <a href="#/new" aria-label="New project"${aria('new')}>${I('plus')}</a>
    <a class="push" href="#/settings" aria-label="Settings${k && plan ? `, plan ${plan.used}% used` : ''}${k ? `, ${spent} spent today` : ''}"${aria('settings')}>${I('settings')}</a>`;
  $('top').innerHTML = `
    <a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${lockup(20)}</a>
    <a class="spend" href="#/settings" aria-label="Spent today on all projects ${k ? spent : 'not known yet'}.${k && pw4.lines.length ? ` Claude plan: ${pw4.lines.join(' ')}` : ''} Plan settings"><span class="spend-l">Today, all projects<b class="num">${spent}</b></span>${k && pw4.short.length ? `<span class="spend-p num" title="${esc(pw4.lines.join(' '))}">Plan used: ${pw4.short.map(x => `<span class="nw">${esc(x)}</span>`).join(', ')}</span>` : ''}</a>
    <a class="gear" href="#/settings" aria-label="Settings">${I('settings')}</a>`;
  const tabIs = t => ((t === 'projects' ? ['projects', 'new', 't', ...P.map(p => p.alias)] : t === 'activity' ? ['activity', 'effectiveness'] : [t]).includes(cur) ? ' aria-current="page"' : '');
  $('tabs').innerHTML = `
    <a href="#/inbox"${tabIs('inbox')} aria-label="${inboxLabel}">${I('inbox')}Inbox${n(now.waiting) && `<span class="badge-n${now.needs ? '' : ' is-quiet'}" aria-hidden="true">${now.waiting}</span>`}</a>
    <a href="#/office"${tabIs('office')}>${I('office')}Office</a>
    <a href="#/projects"${tabIs('projects')}>${I('projects')}Projects</a>
    <a href="#/activity"${tabIs('activity')}>${I('activity')}Activity</a>`;
  const title = { inbox: 'Inbox', office: 'Office', activity: 'Activity', effectiveness: 'Effectiveness', projects: 'Projects', new: 'New project', settings: 'Settings', t: 'Task' }[cur] || cur;
  document.title = `${k && now.waiting ? `(${now.waiting}) ` : ''}${title} · Atelier`; // the waiting count in the browser tab, as today
  if (typeof Talk !== 'undefined') Talk.marks(); // new messages from leads (their mark in the title too), the phone's Talk tab, and the rings for what is new
}

// The live line in the page head: how fresh the page is. Neutral always (DESIGN §5 states).
function liveLine() {
  if (!state) return '';
  if (failedAt) return `<span class="hf-live" role="status">${I('refresh')}Last updated ${hhmm(lastOk)} · Retrying</span>`;
  return `<span class="hf-live" data-live>Updated ${Date.now() - lastOk < 60_000 ? 'just now' : `at ${hhmm(lastOk)}`}</span>`;
}
setInterval(() => document.querySelectorAll('[data-live]').forEach(el => { el.textContent = `Updated ${Date.now() - lastOk < 60_000 ? 'just now' : `at ${hhmm(lastOk)}`}`; }), 30_000);

// A neutral, self-retrying error inside the page (never red: there is nothing for the owner to do).
const loadError = what => `<div class="hf-notice" role="alert">${I('refresh')}<span class="t">${esc(what)} didn’t load. Trying again in 15 s.<small>Your agents keep working while this page is away.</small></span><button class="btn btn-secondary btn-sm" type="button" data-try>Try now</button></div>`;

// ---------- routing ----------
const TAB_ORDER = ['inbox', 'office', 'projects', 'activity', 'effectiveness', 'settings'];
const tabOf = c => (TAB_ORDER.includes(c) ? c : c === 'new' || c === 't' || (state?.projects || []).some(p => p.alias === c) ? 'projects' : 'inbox');
let shownTab = null;
let vtSeq = 0; // the newest view transition owns ROOT's data-vt/data-dir
// Scroll per screen: a new screen opens at its top; Back/Forward returns to where you were on it. A project's
// sub-tabs are one screen (they keep the scroll), and the Inbox keeps its own (it scrolls an opened item to the top).
history.scrollRestoration = 'manual';
const screenOf = h => { const [p, q] = (h || '#/inbox').split('?'), [, kind, a] = p.split('/'); return kind === 'p' || kind === 't' ? `#/${kind}/${a}` : !kind || kind === 'inbox' ? '#/inbox' : q ? `${p}?${q}` : p; };
const scrollAt = new Map();
let shownScreen = null, traverse = false;
window.navigation?.addEventListener('navigate', e => { traverse = e.navigationType === 'traverse'; });
// A screen's live data can land well after its first draw and grow the page (the Office on real history), and scroll
// anchoring then carries the view past the spot. Keep putting it back as the page grows, until the owner scrolls or
// leaves, or the data has had 3 s to land.
let unhold = null;
// Every screen redraws itself when news arrives, and whatever it adds or takes away above what the owner is reading
// pushes that out from under them: a new item moved the Inbox by a row, a new task moved a project's lists, and the
// Office jumped to the top (26 Dec). So every such redraw goes through here: note where the rows on screen are, draw,
// and scroll by however far they moved. At the very top the owner stays at the top, so what is new shows.
const ROWS = '.focus, .qitem, .ledger-row, .dk, .pj, li, .p-row, .p-task, details, .p-sec, .s-sec, .eff-sec';
// The rows on the page by a name only one of them has, in page order; a name two rows share tells nothing.
function placedRows() {
  const rows = new Map(), stuck = new Map();
  // A row in a column that sticks to the window stays put whatever moves around it, so it says nothing.
  const sticks = e => !!e && e.id !== 'view' && (stuck.get(e) ?? stuck.set(e, /sticky|fixed/.test(getComputedStyle(e).position) || sticks(e.parentElement)).get(e));
  [...document.querySelectorAll(`#view :is(${ROWS})`)].forEach((el, i) => {
    const r = el.getBoundingClientRect();
    // Rows in a closed fold still report a place and a height, over rows the owner can see: held, they would let those move.
    if (!r.height || el.parentElement.closest('details:not([open])') || sticks(el)) return;
    const d = el.dataset, name = el.matches('.focus') ? 'focus' : d.id || d.lid || d.key || d.doc || d.r || el.getAttribute('href') || el.textContent.trim().slice(0, 160);
    const key = `${el.tagName} ${el.closest('[data-floor]')?.dataset.floor || ''} ${name}`;
    rows.set(key, rows.has(key) ? null : { key, el, i, top: r.top, bottom: r.bottom });
  });
  return [...rows.values()].filter(Boolean);
}
// The rows to hold on to, best first: what is on screen from the top down, single rows before the boxes around them
// (a box's top can stay while everything in it moves) and rows clear of the bar at the top before one partly under it,
// then the nearest ones off the screen. The open Inbox item leads
// only when it is most of what is on screen.
function anchors(rows) {
  const bar = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0; // what shell.css keeps clear
  const rank = r => {
    if (r.bottom <= 0 || r.top >= innerHeight) return 4;
    if (r.el.matches('.focus')) return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) > innerHeight / 2 ? 0 : 3;
    return r.top < bar || rows.some(o => o !== r && r.el.contains(o.el)) ? 2 : 1;
  };
  return rows.map(r => [rank(r), r]).sort((a, b) => a[0] - b[0] || Math.abs(a[1].top) - Math.abs(b[1].top)).map(x => x[1]);
}
let keeping = false;
function keepPlace(draw) {
  const view = $('view');
  // Already inside one, or Back is still putting the old position back (holdY).
  if (keeping || unhold) return draw();
  if (scrollY < 4) { view.style.removeProperty('--hold'); return draw(); }
  const rows = placedRows(), order = anchors(rows), y0 = scrollY;
  // Ours is the only correction: left on, the browser's own scroll anchoring would move the page a second time.
  const root = document.documentElement;
  root.style.overflowAnchor = 'none';
  keeping = true;
  try { draw(); } finally { keeping = false; }
  view.style.removeProperty('--hold');
  const now = new Map(placedRows().map(r => [r.key, r]));
  const left = rows.filter(r => now.has(r.key));
  // A row that changed places with most of the others (a project that moved to the top of its list) is not followed.
  const stayed = a => left.filter(b => (a.i - b.i) * (now.get(a.key).i - now.get(b.key).i) < 0).length * 2 < left.length;
  const was = order.find(r => now.has(r.key) && stayed(r));
  const restore = () => { root.style.overflowAnchor = ''; };
  if (!was) { scrollTo({ top: y0, behavior: 'instant' }); return restore(); }
  const put = () => {
    // Held room is worked out afresh each time: the Office's rooms first stand at a guessed height, and room held
    // against that too-short page stayed under it once they took their real one, up to a screen and a half of blank.
    view.style.removeProperty('--hold');
    const by = was.el.isConnected ? was.el.getBoundingClientRect().top - was.top : now.get(was.key).el.getBoundingClientRect().top - was.top;
    if (Math.abs(by) < 0.5) return;
    const to = scrollY + by;
    // Something below went and the page is now too short to stay there: hold room under the content (shell.css). Not a
    // min-height on the screen: the Inbox's rows share that out and pushed the list down (22px, a task finishing).
    const short = () => to - (root.scrollHeight - innerHeight);
    if (short() > 0) {
      // A short screen first swallows the room into its own stretch, so ask for too much and give the rest back.
      const hold = h => view.style.setProperty('--hold', `${Math.ceil(h)}px`);
      const much = view.offsetHeight + short();
      hold(much);
      hold(much + short());
    }
    scrollTo({ top: to, behavior: 'instant' });
  };
  put();
  // A section drawn afresh takes its real height only once drawn: look once more, unless the owner has scrolled since.
  // A page that got shorter meanwhile moves scrollY by itself, to its new end: that is not the owner (the Overview's
  // "work" section went 1328px to 1224px a frame after a task finished, and the rows stayed 38px out).
  // Two frames: that height comes in the layout after the first frame's callbacks, and with the browser's anchoring
  // handed back by then it pulls the page down with the growth (the Overview at 390 moved 164px).
  const y1 = scrollY;
  requestAnimationFrame(() => requestAnimationFrame(() => { if (Math.abs(scrollY - Math.min(y1, root.scrollHeight - innerHeight)) < 1 && now.get(was.key).el.isConnected) { was.el = now.get(was.key).el; put(); } restore(); }));
}
function holdY(y) {
  unhold?.();
  if (!y) return;
  const screen = screenOf(location.hash), ro = new ResizeObserver(() => {
    if (screenOf(location.hash) !== screen) return unhold();
    if (Math.abs(scrollY - y) > 1) scrollTo({ top: y });
  });
  const stop = () => unhold?.(), ev = ['wheel', 'touchstart', 'pointerdown', 'keydown'], timer = setTimeout(stop, 3000);
  ro.observe(document.body);
  ev.forEach(n => addEventListener(n, stop, { capture: true, passive: true }));
  unhold = () => { ro.disconnect(); clearTimeout(timer); ev.forEach(n => removeEventListener(n, stop, { capture: true })); unhold = null; };
}
async function route({ refreshing = false, wait = false } = {}) {
  const newer = Project.newAddress(location.hash || '');
  if (newer) history.replaceState(null, '', newer);
  if (!state && !failedAt) return renderLoading();
  renderChrome();
  const [, kind, a, b, c] = (location.hash || '#/inbox').split('?')[0].split('/');
  const tab = tabOf(place());
  const prev = shownTab;
  const moved = prev && prev !== tab && !refreshing && kind !== 'see'; // a picture flies to its place; the page doesn't slide as well
  const screen = screenOf(location.hash), y0 = scrollY;
  const newScreen = !refreshing && shownScreen !== null && screen !== shownScreen;
  const wantY = newScreen ? (traverse && scrollAt.get(screen)) || (Project.lands(location.hash) ? null : 0) : null; // one that names a part of a tab opens there
  if (!refreshing && shownScreen) scrollAt.set(shownScreen, y0);
  // The first draw after a page load comes from refresh(): it still names the screen, so the first switch counts.
  if (!refreshing || shownScreen === null) { shownScreen = screen; traverse = false; }
  if (newScreen) { $('view').style.removeProperty('--hold'); holdY(wantY); }
  // Called once the new screen has drawn: it can only scroll as far as the page is tall so far (holdY does the rest).
  const toY = () => { if (wantY !== null && screenOf(location.hash) === screen && Math.abs(scrollY - wantY) > 1) scrollTo({ top: wantY }); };
  const draw = async () => {
    try {
      if (kind !== 'p' || b !== 'map') MapTab.leave();
      if (kind === 'inbox' || !kind) return Inbox.show(a ? decodeURIComponent(a) : null, { refreshing });
      Inbox.leave();
      if (!state) return renderPageError();
      if (kind === 'p' && a) return await Project.show(decodeURIComponent(a), b || 'overview', c ? decodeURIComponent(c) : c, refreshing, wait);
      if (kind === 'see' && a && b) return await Talk.show(decodeURIComponent(a), decodeURIComponent(b), refreshing);
      if (kind === 't' && a) return await Task.show(decodeURIComponent(a), refreshing);
      if (kind === 'new') return New.show();
      if (kind === 'projects') return Projects.show();
      if (kind === 'activity') return await Activity.show(refreshing, wait);
      if (kind === 'effectiveness') return await Effect.show(refreshing, wait);
      if (kind === 'office') return Office.show();
      if (kind === 'settings') return Settings.show();
      return Inbox.show(null, { refreshing });
    } catch (e) {
      if (e.message !== 'signed out') legacy(`${topbar('<b>Error</b>')}<div class="page">${loadError('This page')}</div>`);
    }
  };
  shownTab = tab;
  // Leaving the Office (F-24): a view transition first paints a picture of the old screen, and the Office's live scenes
  // made that take 60-150 ms. The new screen draws at once and arrives with the same slide on its own; the Office's
  // observers stop after that first paint, not before it.
  if (moved && prev === 'office' && !document.hidden) {
    const dir = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(prev) ? 'fwd' : 'back';
    if (!RM) {
      const v = $('view');
      ROOT.dataset.arrive = dir;
      const done = e => { if (e.target !== v) return; v.removeEventListener('animationend', done); v.removeEventListener('animationcancel', done); delete ROOT.dataset.arrive; };
      v?.addEventListener('animationend', done); v?.addEventListener('animationcancel', done);
    }
    const p = draw(); toY(); p.then(toY);
    requestAnimationFrame(() => setTimeout(Office.stop));
    return p;
  }
  // Switching screens: the new one slides in the way you went (Flow); reduced motion cross-fades once.
  if (moved && document.startViewTransition && !document.hidden) {
    const dir = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(prev) ? 'fwd' : 'back';
    ROOT.dataset.vt = 'tab'; ROOT.dataset.dir = dir;
    const view = $('view'); if (view && !RM) view.style.viewTransitionName = 'page';
    // The slide waits for what draws at once (cached data or a skeleton), never for a read: the new view stays live.
    // The old page's picture stays where it was on screen while the new one opens at its own scroll (shell.css --vt-dy).
    const t = document.startViewTransition(async () => {
      const p = draw(); p.then(toY);
      await Promise.race([p, new Promise(r => setTimeout(r, 50))]);
      toY(); ROOT.style.setProperty('--vt-dy', `${scrollY - y0}px`);
      const v = $('view'); if (v && !RM) v.style.viewTransitionName = 'page';
    });
    t.ready.catch(() => {}); // another switch started before this one could slide: nothing went wrong
    // Only clear our own marks: a later transition (the Inbox's own, or the next switch) may have set its own.
    const mine = ++vtSeq;
    t.finished.catch(() => {}).finally(() => { if (vtSeq !== mine) return; delete ROOT.dataset.vt; delete ROOT.dataset.dir; ROOT.style.removeProperty('--vt-dy'); $('view')?.style.removeProperty('view-transition-name'); });
    return t.updateCallbackDone.catch(() => {});
  }
  const p = draw(); toY(); p.then(toY);
  return p;
}
window.addEventListener('hashchange', () => { if (!Inbox.ownsHash()) route(); });

// The page body: the Inbox draws into #view itself; the old screens draw into a .legacy wrapper.
function legacy(html) {
  let el = $('app');
  if (!el || !el.classList.contains('legacy')) { $('view').innerHTML = '<div class="legacy" id="app"></div>'; el = $('app'); }
  el.innerHTML = html;
}

function renderLoading() {
  renderChrome();
  if (!$('view')) return;
  if (place() === 'office') return Office.loading();
  if (place() === 'projects') return Projects.loading();
  if (place() === 'activity') return Activity.loading();
  if (place() === 'effectiveness') return Effect.loading();
  if (Settings.here()) return Settings.loading();
  // First load only: skeletons where the Inbox will be, counts hidden in the chrome (DESIGN §5).
  const sk = (w, h = 12) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`;
  $('view').innerHTML = `<header class="page-head"><h1>${place() === 'inbox' ? 'Inbox' : 'Atelier'}</h1><span class="summary">Loading…</span></header>
    <div class="inbox" aria-busy="true"><section class="focus"><div class="focus-head">${sk('40%')}${sk('70%', 28)}${sk('55%', 28)}</div><div class="focus-body">${sk('90%', 14)}${sk('75%', 14)}<div class="frames is-hero"><div class="frame is-loading"><span class="frame-img"></span></div><div class="frame is-loading"><span class="frame-img"></span></div><div class="frame is-loading"><span class="frame-img"></span></div></div></div></section>
    <aside class="queue" aria-label="Waiting on you"><div class="queue-group">${Array.from({ length: 5 }, () => `<div class="qitem is-skeleton"><span class="skeleton" style="width:28px;height:28px"></span><span class="skeleton" style="height:12px;width:85%;margin-top:4px"></span><span></span><span class="qitem-meta"><span class="skeleton" style="height:10px;width:45%;margin-top:6px"></span></span></div>`).join('')}</div></aside></div>`;
}
// A project or task page before its first read arrives: Now, facts and two sections as skeletons (DESIGN, project
// and task States), so the switch shows the new screen at once and a slow read never holds the old one.
function pageLoading(crumbs) {
  const sk = (w, h = 12) => `<span class="skeleton" style="display:block;width:${w};height:${h}px;margin-top:var(--space-2)"></span>`;
  legacy(`${topbar(crumbs)}<div class="page" aria-busy="true"><span class="sr-only">Loading…</span>
    ${sk('30%')}${sk('60%', 24)}<div class="box" style="margin-top:var(--space-4)">${sk('90%', 14)}${sk('70%', 14)}</div>
    ${[0, 1].map(() => `<div class="sec">${sk('120px')}</div><div class="box">${sk('80%', 14)}${sk('55%', 14)}</div>`).join('')}</div>`);
  delete $('app').dataset.task;
}
function renderPageError() {
  if (place() === 'projects') return Projects.error();
  if (Settings.here()) return Settings.error();
  if (place() === 'activity') return void ($('view').innerHTML = `<div class="scr acts"><header class="hf-head"><h1>Activity</h1><span class="end">${liveLine()}</span></header><div class="hf-body">${loadError('Activity')}</div></div>`);
  if (place() === 'office') return void ($('view').innerHTML = `<header class="hf-head"><h1>Office</h1><span class="end">${liveLine()}</span></header><div class="hf-body">${loadError('The Office')}</div>`);
  legacy(`<div class="top"><div class="crumbs"><b>Atelier</b></div></div><div class="page">${loadError('This page')}</div>`);
}

const topbar = (crumbs, right = '') => `<div class="top"><div class="crumbs">${crumbs}</div><div class="spacer"></div>${right}${liveLine()}</div>`;

// =====================================================================================================
// Inbox: the Flow engine (design/feel/shared/inbox.js) on real data. One item large, the dock at the foot of the
// focus column, the queue in a quiet side column. Deciding: the dock shows it done in place (the hold), the item
// leaves and the next one arrives in one view transition, then a toast with Undo (6 s, paused while hovered or
// focused; Z). The decision is sent when that window closes, so Undo never needs a reverse action on the server.
// =====================================================================================================
// A link to an Inbox item (a phone notification, a chat message) names it by key. A key that isn't waiting any
// more (decided, withdrawn, or rebuilt under a new key) gets a notice with nothing to tap: before, the Inbox fell
// back to the first item, so one tap on a stale link approved something else (audit 2026-12-20, finding 4).
// Plain #/inbox, with no key, still opens the first item. Kept self-contained: test/owner-path.test.mjs runs both.
function inboxPick(list, key) {
  if (!key) return list[0] || null;
  return list.find(x => x.id === key) || null;
}
function staleNotice() {
  return `<div class="zero"><div class="empty" role="status"><span class="empty-mark"><span class="tick">${I('check')}</span>Nothing to decide here</span>`
    + '<h2 class="empty-title" id="ttl" tabindex="-1">Already decided, or changed since this link was sent.</h2>'
    + '<p>This item isn’t waiting on you any more, so nothing can be approved from this link. Anything that still needs you is in your Inbox.</p>'
    + `<div class="links"><a href="#/inbox">${I('inbox')}Open your Inbox</a></div></div></div>`;
}

// A link can also be opened before this page has heard of its item: it says so until a fresh read has looked (C-79).
function lookingNotice() {
  return `<div class="zero"><div class="empty" role="status"><span class="empty-mark is-looking">${I('refresh')}Looking</span>`
    + '<h2 class="empty-title" id="ttl" tabindex="-1">Looking for this item.</h2>'
    + '<p>It can take a few seconds to arrive. It opens here by itself as soon as it does.</p></div></div>';
}

const Inbox = (() => {
  const vt = (name, cls = '') => RM ? '' : ` style="view-transition-name:${name}${cls ? `;view-transition-class:${cls}` : ''}"`;
  const wide = () => matchMedia('(min-width: 1024px)').matches;
  const rowsMove = () => wide();
  const tok = v => parseFloat(getComputedStyle(ROOT).getPropertyValue(v)) || 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const S = { open: null, dock: 'ready', which: '', note: '', choice: '', items: [], hidden: new Map(), decided: [], ghost: null, active: false, each: new Set(), stale: null, shown: null, gone: false, changed: null, kept: new Map(), wrong: '', seek: null, seen: new Set(), came: 0 };
  // shown: the item exactly as it is drawn, and the only one a press may decide: S.items moves on with every refresh
  // gone: it was drawn as decided elsewhere; changed: { id, at } of the open item once it has been redrawn with new words
  // wrong: why the note being written stops the button that was pressed, when it isn't the dock's usual reason
  // kept: key → the note of a decision that came back while the owner was busy with another item
  // stale: the key of a link whose item isn't listed, with its notice on screen, until the item comes or the owner picks something
  // seek: { key, done } while that notice is up; done once a read made after the link was opened hasn't got it either
  // seen: every key this page has had in its list; one of those that isn't there now has gone, so there is no looking for it
  // came: when an item opened by itself, on that notice
  // each: projects whose batch of outcomes the owner chose to decide one at a time (Decide each)
  // hidden: key → { x, i, body, r, committed } for decisions inside their Undo window or sent and not yet gone from the server's list
  let ownHash = false;

  const nums = ['no', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const viewUrl = (port, p) => port && p ? `${location.protocol}//${location.hostname}:${vport(port)}${p}` : '';
  const frame = (url, cap, cls = '', play = '') => url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="frame ${cls}" aria-label="${esc(cap)}, opens full size">
        <span class="frame-img"><img src="${esc(url)}" alt="" decoding="async" loading="lazy" onerror="this.closest('.frame').classList.add('is-broken');this.parentNode.innerHTML='Couldn’t load this picture. Open it instead'">${play ? `<span class="play">${I('play')}${esc(play)}</span>` : ''}</span>
        <span class="frame-cap"><b>${esc(cap)}</b><span>Open</span></span></a>` : '';
  const quote = (text, who) => `<blockquote class="quote" style="margin:0">${text}${who ? `<footer>${who}</footer>` : ''}</blockquote>`;
  const para = s => String(s || '').split(/\n\s*\n/)[0];
  // The thing itself, inline (AC-15, F-8): a document through md(), folded to about 8 lines with Show all when longer.
  const shownAll = new Set(); // item ids whose document the owner opened in full
  const inlineDoc = (id, text, closed = false) => {
    const long = String(text).split('\n').filter(l => l.trim()).length > 8 || text.length > 700, open = (!closed && !long) || shownAll.has(id);
    // A plan's brief is written for its agent: all of it stays behind Show all (F-18)
    if (closed && !open) return `<div class="doc" id="doc-${cssId(id)}" tabindex="-1" hidden>${md(text)}</div><button class="btn btn-secondary doc-all" type="button" data-act="show-all" data-for="${esc(id)}" aria-controls="doc-${cssId(id)}">Show all</button>`;
    return `<div class="doc${open ? '' : ' is-clamped'}" id="doc-${cssId(id)}" tabindex="-1">${md(text)}</div>${open ? '' : `<button class="btn btn-secondary doc-all" type="button" data-act="show-all" data-for="${esc(id)}" aria-controls="doc-${cssId(id)}">Show all</button>`}`;
  };

  // A plan's plain lede (F-18): the first plain sentence of its brief's goal (else of the brief), skipping headings,
  // list fragments and any sentence that points at a file, a path or a command. `lists` also reads list items (proof
  // notes are often all bullets).
  // A sentence ends at punctuation and a space, never after an abbreviation ("e.g.") or inside quotes or brackets.
  const ABBR = /(?:^|[\s(\[“"'‘])(?:e\.g|eg|i\.e|ie|incl|vs|approx|cf|esp|resp|etc)\.[*_]*$/i;
  const count = (s, re) => (s.match(re) || []).length;
  const closed = s => count(s, /"/g) % 2 === 0 && count(s, /“/g) <= count(s, /”/g) && count(s, /‘/g) <= count(s, /’/g) && count(s, /\(/g) <= count(s, /\)/g)
    && count(s, /(?:^|[\s(\[])'(?=\S)/g) <= count(s, /(?<=\S)'(?=[\s.,;:!?)\]]|$)/g);
  const sentences = text => {
    const out = [];
    let from = 0;
    for (const m of text.matchAll(/(?<=[.!?][*_`"'’”)\]]*) /g)) {
      const s = text.slice(from, m.index);
      if (ABBR.test(s) || !closed(s)) continue;
      out.push(s);
      from = m.index + 1;
    }
    out.push(text.slice(from));
    return out;
  };
  const planLede = (brief, lists = false) => {
    const text = String(brief || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '');
    const goal = (text.match(/^#+\s*Goal\b[^\n]*\n([\s\S]*?)(?=^#{1,2}\s|(?![\s\S]))/mi) || [])[1] || '';
    for (const part of [goal, text]) {
      const prose = part.split('\n').filter(l => l.trim() && !(lists ? /^\s*(#|>|\||```)/ : /^\s*(#|[-*+]\s|\d+[.)]\s|>|\||```)/).test(l))
        .map(l => {
          if (!lists) return l;
          const item = l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trimEnd();
          return /[.!?:][*_]*$/.test(item) ? item : `${item}.`;
        }).join(' ');
      // A sentence ends only at punctuation followed by a space, so none starts inside a file name
      for (const s of sentences(prose.replace(/\s+/g, ' ').trim())) {
        if (!/[.!?][*_`"'’”)\]]*$/.test(s)) continue;
        if (unpath(s, true) !== s.trim() || CODEY.test(s) || /\w_\w/.test(s)) continue; // a path, file name, command, code or id, as written
        // markdown emphasis only (also after the full stop: "scroll._"), and no leading task id
        const t = dropIds(s.replace(/\*+/g, '').replace(/(^|[^\w])_+(?=[^\s_])|(?<=[^\s_])_+(?=[^\w]|$)/g, '$1').trim().replace(/^(\S{4})[:,]\s+/, (all, w) => isTaskId(w) ? '' : all));
        const first = s.replace(/^[*_]+/, '').match(/^(\w{4})(?![\w:,])/);
        if (first && isTaskId(first[1])) continue;
        if (t.split(' ').length < 5 || /:$/.test(t) || /\b(read it first|binding)\b/i.test(t) || /^(npm|npx|node|git|cargo|pytest|python|pwsh|powershell|atelier)\b/i.test(t)) continue;
        return t.length > 220 ? `${t.slice(0, 217).replace(/\s+\S*$/, '')}…` : t;
      }
    }
    return '';
  };
  // What a plan will be checked against: each outcome in its own words, not its code.
  const planChecks = (a, ids) => {
    const list = String(ids || '').split(/[\s,;]+/).filter(Boolean);
    if (!list.length) return '<span>No outcomes cited yet.</span>';
    const said = list.map(id => critText(a, id.toUpperCase())).filter(Boolean);
    return said.length ? `<ul class="olist">${said.map(s => `<li>${esc(s)}</li>`).join('')}</ul>${said.length < list.length ? `<span>And ${list.length - said.length} more of the team’s own checks.</span>` : ''}` : `<span>${list.length} of the team’s own checks.</span>`;
  };

  // One Inbox item, from the server's queue entry: its words, the thing itself, and its dock. The dock's
  // actions are today's, with today's arguments (contracts rule 1).
  function item(q) {
    const a = q.project, A = esc(a);
    const base = { id: q.key, needs: !!q.needs, project: a, age: ago(q.at), ageLong: longAgo(q.at), title: titleWords(q.title), q };
    const P = `#/p/${encodeURIComponent(a)}`;
    switch (q.kind) {
      case 'gate': {
        const r = q.review || {};
        const imgs = (r.images || []).map(im => ({ ...im, url: viewUrl(r.viewPort, im.url) })).filter(im => im.url);
        const more = Math.max(0, (r.imageCount || 0) - imgs.length);
        const docTab = PHASES.includes(q.phase) ? q.phase : 'brief';
        return { ...base, glyph: q.phase === 'design' ? 'design' : 'log', kind: `${cap1(q.phase)} gate`, short: `${q.phase} gate`,
          title: `The ${q.phase} for ${a} is ready for your OK`,
          body: () => `${q.detail ? `<p class="lede">${esc(para(q.detail).replace(/[*`]/g, ''))}</p>` : ''}
            ${imgs.length ? `<div class="frames is-hero">${imgs.map((im, i) => frame(im.url, im.caption, im.phone && i ? 'is-phone' : '')).join('')}${more && r.open ? `<a href="${esc(viewUrl(r.viewPort, r.open))}" target="_blank" rel="noopener" class="frame frame-more" aria-label="See all ${r.imageCount} pictures, opens in a new tab"><span class="frame-img"><b>+${more}</b>more</span><span class="frame-cap"><b>Everything else</b><span>Open ${I('external')}</span></span></a>` : ''}</div>` : ''}
            <div class="links">${r.open ? `<a href="${esc(viewUrl(r.viewPort, r.open))}" target="_blank" rel="noopener">${I('external')}Open the clickable screens</a>` : ''}${r.doc ? '' : `<a href="${P}/docs/${docTab}">${I('log')}Read the ${esc(q.phase)} document</a>`}</div>
            ${r.doc ? inlineDoc(base.id, r.doc) : ''}
            <details class="details"><summary>${I('chevron-down')}What’s in it</summary><div class="details-body">
              <span>${r.files || 0} file${r.files === 1 ? '' : 's'} for this phase${r.docName ? `, with <code>${esc(r.docName)}</code>` : ''}. ${r.merged ? 'They are on the main branch.' : 'Nothing is merged until you approve.'}</span>
              ${q.detail && q.detail.split(/\n\s*\n/).length > 1 ? `<div>${md(q.detail.split(/\n\s*\n/).slice(1).join('\n\n'))}</div>` : ''}</div></details>`,
          dock: { note: 'Approve in your own words, or say why you skip it', required: 'Say in a few words what you approve, or why you skip it. It goes to the team.', rejectNeedsNote: true,
            primary: `Approve ${q.phase}`, secondary: 'Skip this phase',
            send: (w, note) => w === 'secondary' ? { action: 'gate-skip', project: a, phase: q.phase, quote: note } : { action: 'gate-approve', project: a, phase: q.phase, quote: note },
            done: 'Approved. The lead carries on from here.', toast: `Approved the ${q.phase} for ${a}.`, log: `Approved the ${q.phase} for ${a}`,
            alt: { done: 'Skipped. The lead carries on without it.', toast: `Skipped the ${q.phase} phase for ${a}.`, log: `Skipped the ${q.phase} phase for ${a}` } } };
      }
      case 'budget': {
        const sp = q.split || {};
        const rows = [...(sp.tasks || []).map(t => [titleWords(t.title), t.spent]), ['The lead', sp.lead], ['Audits', sp.audits]].filter(([, v]) => v > 0);
        const plan = state?.summary?.plan?.sevenDay;
        return { ...base, glyph: 'budget', kind: 'Budget', short: 'budget',
          title: `${a} used today’s ${money(q.limit)}, so new work is paused`,
          body: () => `<p class="lede">The work already running finishes its current try. Nothing new starts until you raise the limit, or until midnight.</p>
            <div class="meter" style="max-width:var(--measure)"><div class="meter-head"><span>Spent today on ${A}</span><b>${money(q.spent)} of ${money(q.limit)}</b></div><div class="meter-track is-full"><i style="--value:100%"></i></div></div>
            ${rows.length ? `<dl class="facts is-money">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="num">${money(v)}</dd>`).join('')}</dl>` : ''}
            <p class="faint" style="margin:0;font-size:var(--text-sm)">API‑equivalent cost, not a bill.${plan ? ` Your Claude plan is ${plan.used}% used this week.` : ''}</p>`,
          dock: { primary: `Raise today to $${q.to}`, ghost: 'Budget settings', ghostHref: `${P}/settings`, hint: 'Or do nothing: work starts again at midnight',
            send: () => ({ action: 'dial', project: a, dial: 'budgetDay', value: q.to }),
            done: `Raised to $${q.to}. Work starts again.`, toast: `Raised ${a}’s limit to $${q.to} for today.`, log: `Raised ${a}’s limit to $${q.to} for today` } };
      }
      case 'question': {
        const words = [q.context, q.rest].filter(Boolean).join('\n\n') || q.detail;
        return { ...base, glyph: 'question', kind: `Question from the ${q.role || 'team'}`, short: 'question',
          body: () => `${quote(md(words.replace(/\n\n\*From the .*\*$/, '')), `The ${esc(q.role || 'builder')}, working on: ${esc(titleWords(q.taskTitle))}`)}
            ${q.options?.length ? `<fieldset class="choices" style="max-width:var(--measure)"><legend class="section-label" style="margin-bottom:var(--space-2)">Suggested answers</legend>${q.options.map((o, i) => `<label class="choice"><input type="radio" name="ans" value="${i}"${S.choice === String(i) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</fieldset>` : ''}
            ${q.suggested ? `<p class="faint" style="margin:0;font-size:var(--text-sm)">What it will do if you don’t mind: ${esc(q.suggested)}</p>` : ''}`,
          dock: { note: q.options?.length ? 'Or write your own answer' : 'Your answer', required: 'Pick an answer or write your own. It goes to the agent.', needsAnswer: true,
            primary: 'Send answer', ghost: 'Open the task', ghostHref: `#/t/${encodeURIComponent(q.id)}`,
            send: (w, note, choice) => ({ action: 'answer', id: q.id, text: note || (q.options || [])[Number(choice)] || '' }),
            done: `Answered. The ${q.role || 'team'} carries on.`, toast: `Answered the ${q.role || 'team'}.`, log: `Answered: ${q.title}` } };
      }
      case 'owner-criterion': {
        const pr = q.proof;
        // A file swapped under the same name gets a new address, so the picture on screen is the one judged.
        const files = (pr?.files || []).map(f => ({ ...f, url: viewUrl(pr.viewPort, f.url) && `${viewUrl(pr.viewPort, f.url)}${f.stamp ? `?v=${f.stamp}` : ''}` })).filter(f => f.url);
        const pics = files.filter(f => !f.audio), heard = files.filter(f => f.audio);
        return { ...base, glyph: 'proof', kind: 'Your judgement', short: 'your judgement',
          // the proof's first plain sentence leads; the agent's own notes (commands, ports, paths) wait under Details (F-18)
          body: () => `<p class="lede">${(s => s ? `Shown working: ${esc(s)} ` : pr?.notes ? 'The team showed it working; its notes are below. ' : '')(planLede(pr?.notes, true))}Try it yourself, then say whether it holds.</p>
            ${pr?.notes ? `<details class="details"><summary>${I('chevron-down')}How it was shown</summary><div class="details-body">${md(pr.notes)}</div></details>` : ''}
            ${pics.length ? `<div class="frames is-hero">${pics.slice(0, 3).map((f, i) => f.video ? `<a href="${esc(f.url)}" target="_blank" rel="noopener" class="frame" aria-label="Recording ${esc(f.name)}, opens full size"><span class="frame-img"><video src="${esc(f.url)}" preload="metadata" muted playsinline style="width:100%;height:100%;object-fit:cover"></video><span class="play">${I('play')}Recording</span></span><span class="frame-cap"><b>Recording</b><span>Open</span></span></a>` : frame(f.url, f.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '), /(390|360|phone)/i.test(f.name) && i ? 'is-phone' : '')).join('')}</div>` : ''}
            ${sounds(heard, f => f.url)}
            ${pr ? `<div class="links"><a href="#/t/${encodeURIComponent(pr.task)}">${I('log')}Open the task</a></div>` : ''}`,
          dock: { note: 'If you reject it, say what’s wrong', rejectNeedsNote: true, primaryNoNote: true, required: 'Say what’s wrong so the team can fix it.', primary: 'Accept', secondary: 'Reject',
            send: (w, note) => ({ action: 'criterion', project: a, id: q.id, verb: w === 'secondary' ? 'reject' : 'accept', note }),
            done: 'Accepted. Marked as met.', toast: 'Accepted the outcome.', log: `Accepted: ${q.title}`,
            alt: { done: 'Rejected. The team fixes it and asks again.', toast: 'Rejected the outcome.', log: `Rejected: ${q.title}` } } };
      }
      case 'finding':
        return { ...base, glyph: 'finding', kind: 'From the auditor', short: 'auditor finding',
          body: () => `<dl class="facts">
              ${q.impact ? `<dt>If nobody fixes it</dt><dd>${esc(q.impact)}</dd>` : ''}
              <dt>To change later</dt><dd>${q.reversibility === 'hard' ? 'Costly: it gets harder once more is built on it.' : 'Cheap: it can be changed later without much rework.'}</dd>
              <dt>How sure</dt><dd>${q.severity === 'high' ? 'Important: it goes against your own words.' : 'Worth a look.'}</dd>
            </dl>
            <details class="details"><summary>${I('chevron-down')}Technical details</summary><div class="details-body">${md(`**What you asked for:** ${q.expected || ''}\n\n**What the auditor found:** ${q.observed || ''}\n\n**Evidence:** ${q.evidence || ''}`)}</div></details>`,
          dock: { note: 'Add a note for the lead (optional)', primary: 'Yes, fix it', secondary: 'No, it’s fine',
            send: (w, note) => ({ action: 'finding', project: a, id: q.id, verdict: w === 'secondary' ? 'dismiss' : 'confirm', note }),
            done: 'Sent. The lead plans the fix.', toast: 'Asked the team to fix it.', log: `Asked the team to fix: ${q.title}`,
            alt: { done: 'Sent. The lead leaves it as it is.', toast: 'Told the lead it can stay.', log: `Kept as it is: ${q.title}` } } };
      case 'charter-tampered': {
        const ch = q.changes;
        return { ...base, glyph: 'log', kind: 'Charter changed', short: 'charter', title: `${a}’s charter changed after you approved it`,
          body: () => `<p class="lede">${A}’s charter was edited ${esc(longAgo(q.changedAt) || 'recently')}, after you approved it${q.approvedAt ? ` on ${esc(new Date(q.approvedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}` : ''}. The team works from the new wording until you decide.</p>
            ${ch?.length ? ch.map(c => `<div class="diff" role="group" aria-label="What changed, under ${esc(c.section)}"><span class="diff-sec">${esc(c.section)}</span>${c.removed.map(l => `<p class="diff-old"><span class="sr-only">Removed: </span>${esc(l.replace(/^[-*]\s+/, ''))}</p>`).join('')}${c.added.map(l => `<p class="diff-new"><span class="sr-only">Added: </span>${esc(l.replace(/^[-*]\s+/, ''))}</p>`).join('')}</div>`).join('')
              : `<p class="faint" style="margin:0;font-size:var(--text-sm)">The wording you approved isn’t in the project’s history, so only the new text can be shown. Open the charter to read it.</p>`}
            ${ch?.length ? `<p class="faint" style="margin:0;font-size:var(--text-sm)">Changed ${esc(q.changedAt ? new Date(q.changedAt).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : '')} in the project’s charter file. ${q.sectionsChanged === 1 ? 'One section changed' : `${q.sectionsChanged} sections changed`}; the rest is as you approved it.</p>` : ''}`,
          dock: { note: 'Approve in your own words', required: 'Say in a few words what you approve. It goes to the lead.', primary: 'Approve the new wording', ghost: 'Open the charter', ghostHref: `${P}/docs/charter`,
            send: (w, note) => ({ action: 'charter-approve', project: a, quote: note }),
            done: 'Approved. The charter stands as it is now.', toast: `Approved ${a}’s changed charter.`, log: `Approved ${a}’s changed charter` } };
      }
      case 'charter':
        // The charter is still blank and the lead's draft waits beside it (F-2): approving saves the draft as written
        // (charter-save), then approves it (charter-approve), in that order; Edit first opens it in Docs, prefilled.
        if (q.draft) return { ...base, glyph: 'log', kind: 'Charter to approve', short: 'charter', title: 'Approve your charter',
          body: () => `<p class="lede">The lead drafted ${A}’s charter from your brief. Until you approve it, the team has no charter in your words to work from. Approve it as written, or edit it first.</p>
            ${q.text ? `<div class="doc">${md(q.text.replace(/^# .*\n/, ''))}</div>` : ''}`,
          dock: { note: 'Approve in your own words', required: 'Say in a few words what you approve. It goes to the lead.', primary: 'Approve as written', ghost: 'Edit first', ghostHref: `${P}/docs/charter`,
            send: (w, note) => [{ action: 'charter-save', project: a, text: q.draft, base: q.base }, { action: 'charter-approve', project: a, quote: note }],
            done: 'Approved. The lead plans the next step.', toast: 'Approved the charter as written.', log: `Approved the charter for ${a}` } };
        return { ...base, glyph: 'log', kind: 'Charter to approve', short: 'charter', title: `${a}’s charter is ready for you to approve`,
          body: () => `<p class="lede">The lead drafted it from your brief. Read it here; approve it in your own words, or open it to change anything that isn’t in your words.</p>
            ${q.text ? `<div class="doc">${md(q.text.replace(/^# .*\n/, ''))}</div>` : ''}`,
          dock: { note: 'Approve in your own words', required: 'Say in a few words what you approve. It goes to the lead.', primary: 'Approve charter', ghost: 'Edit it', ghostHref: `${P}/docs/charter`,
            send: (w, note) => ({ action: 'charter-approve', project: a, quote: note }),
            done: 'Approved. The lead plans the next step.', toast: 'Approved the charter.', log: `Approved the charter for ${a}` } };
      case 'team-idle':
        return { ...base, glyph: 'blocked', kind: 'Team idle', short: 'team idle', title: `${a}’s team has stopped, and nothing is waiting on you`,
          body: () => `<p class="lede">Nothing has run on ${A} since ${esc(new Date(q.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))} (${esc(longAgo(q.at))}), the lead isn’t working, and there was nothing for you in the Inbox. Atelier told the lead ${esc(longAgo(q.nudged) || '')} and it still hasn’t moved. What’s left unfinished:</p>
            <ul class="olist">${(q.why || []).map(w => `<li>${esc(w.text)}</li>`).join('')}</ul>`,
          dock: { primary: 'Wake the lead', ghost: 'Open the project', ghostHref: `${P}/overview`, hint: 'The lead gets this list and must act or ask you. If it doesn’t answer, Atelier restarts it.',
            send: () => ({ action: 'lead-wake', project: a }),
            done: 'Woken. The lead has the list.', toast: `Woke ${a}’s lead.`, log: `Woke ${a}’s lead` } };
      case 'agent-signin':
        return { ...base, glyph: 'blocked', kind: 'Agents’ sign-in', short: 'agents’ sign-in',
          body: () => `<p class="lede">It stopped working ${esc(longAgo(q.since) || 'a while ago')}. Running tasks are waiting and no new ones start until you sign in again. They then carry on by themselves.</p>`,
          dock: { ghost: 'Open Settings', ghostHref: '#/settings', hint: 'Signing in is done on your PC.' } };
      case 'claude-app':
        return { ...base, glyph: 'blocked', kind: 'Claude app', short: 'Claude app',
          body: () => `<p class="lede">${esc(cap1(longAgo(q.since) || 'a while ago'))}, the Claude app closed itself to install an update and never came back. It’s still running with no window, so clicking its icon does nothing.</p>
            <p class="lede">Your leads are fine: they keep working, and their questions still reach this Inbox. You just can’t see or talk to them in the app until it restarts.</p>
            <details class="details"><summary>${I('chevron-down')}Stopping it for good</summary><div class="details-body"><span>The update it keeps trying to install can’t install on this kind of install (from the Microsoft Store), so it gets stuck each time. Update Claude yourself in the Microsoft Store (Library, then Get updates) and it stops.</span></div></details>`,
          dock: { primary: 'Restart the Claude app', hint: 'Ends only the Claude app, then opens it again. Leads and tasks keep running.',
            send: () => ({ action: 'claude-app-fix' }),
            done: 'Restarted. The app opens in a few seconds.', toast: 'Restarted the Claude app.', log: 'Restarted the stuck Claude app' } };
      // Only the owner reopens an approved phase or replaces the hidden tests; an agent's request waits here (audit 2026-12-20, finding 3).
      case 'gate-reopen':
        return { ...base, glyph: 'log', kind: `${cap1(q.phase)} gate`, short: `reopen ${q.phase}`, title: `${cap1(q.by || 'The lead')} asks to reopen the ${q.phase} for ${a}`,
          body: () => `${quote(esc(q.why || ''), esc(cap1(q.by || 'the lead')))}
            <p class="lede">You approved the ${esc(q.phase)}, so its documents are frozen and the team builds on them. Reopening lets the lead change them again. It stays approved until you decide.</p>`,
          dock: { note: 'Say why, in your own words', required: 'Say in a few words why you reopen it. It goes to the lead.', primary: `Reopen ${q.phase}`, secondary: 'Keep it approved',
            send: (w, note) => w === 'secondary' ? { action: 'gate-reopen', project: a, phase: q.phase, verdict: 'keep', note } : { action: 'gate-reopen', project: a, phase: q.phase, verdict: 'reopen', quote: note },
            done: `Reopened. The lead can change the ${q.phase} again.`, toast: `Reopened the ${q.phase} for ${a}.`, log: `Reopened the ${q.phase} for ${a}`,
            alt: { done: 'Kept. It stays approved and frozen.', toast: `Kept the ${q.phase} approved.`, log: `Kept the ${q.phase} for ${a} approved` } } };
      case 'holdout':
        return { ...base, glyph: 'proof', kind: 'Hidden tests', short: 'hidden tests', title: `${cap1(q.by || 'The lead')} asks to ${q.replaces ? 'replace' : 'set'} ${a}’s hidden tests`,
          body: () => `<p class="lede">Hidden tests check the team’s work, and no specialist can read them. ${q.replaces ? 'These replace the ones you have now.' : 'There are none yet.'} What you approve is stored exactly as listed; if a file changes first, you’re asked again.</p>
            <dl class="facts"><dt>Who asked</dt><dd>${esc(cap1(q.by || 'the lead'))}</dd><dt>Files</dt><dd>${esc(String((q.files || []).length))}</dd><dt>When</dt><dd>${esc(longAgo(q.at))}</dd></dl>
            <details class="details"><summary>${I('chevron-down')}The files and how they run</summary><div class="details-body"><ul class="olist">${(q.files || []).map(f => `<li><code>${esc(f)}</code></li>`).join('')}</ul><span>Runs as <code>${esc(q.command || '')}</code></span></div></details>`,
          dock: { primary: q.replaces ? 'Replace the hidden tests' : 'Store the hidden tests', secondary: 'Keep what’s there',
            send: w => ({ action: 'holdout', project: a, verdict: w === 'secondary' ? 'decline' : 'approve' }),
            done: 'Stored. They check the team’s work from now on.', toast: `Stored ${a}’s hidden tests.`, log: `Stored ${a}’s hidden tests`,
            alt: { done: 'Kept. Nothing changed.', toast: 'Kept the hidden tests as they are.', log: `Kept ${a}’s hidden tests` } } };
      case 'run-change': {
        const none = '<span class="faint">nothing</span>';
        const faint = `<p class="faint" style="margin:0;font-size:var(--text-sm)">${esc(cap1(longAgo(q.at) || ''))}</p>`;
        // A request from anyone but the owner: nothing has changed yet, so old and new are both shown in full
        // (they are what Accept runs) and the answer is Accept or Decline (C-39b).
        if (q.pending) {
          const what = q.what === 'role' && q.role
            ? (!q.from ? `the ${q.role} joins ${a}’s team` : !q.to ? `the ${q.role} leaves ${a}’s team` : `the ${q.role}’s files or model change in ${a}`)
            : `${({ suite: 'the tests that decide when work is done change', setup: 'the command each new task runs first changes', runenv: 'the settings every task gets change' })[q.what] || 'how tasks run changes'} for ${a}`;
          const side = (head, cls, v) => `<span class="diff-sec">${head}</span><p class="${cls}">${v ? `<code>${esc(v)}</code>` : none}</p>`;
          const verdict = w => w === 'secondary' ? 'decline' : 'accept';
          return { ...base, glyph: 'log', kind: q.what === 'role' ? 'Who can change what' : 'How tasks run', short: 'change', todo: 'Accept it, or decline it.',
            body: () => `<p class="lede">If you accept, ${esc(what)}.</p>
              <div class="diff" role="group" aria-label="What would change">${side('Now', 'diff-old', q.from)}${side('If you accept', 'diff-new', q.to)}</div>
              ${faint}`,
            dock: { note: 'Add a note for the lead (optional)', primary: 'Accept', secondary: 'Decline',
              send: (w, note) => ({ action: 'run-change-decide', project: a, id: q.id, verdict: verdict(w), note }),
              done: 'Accepted. The change is made.', toast: `Accepted the change for ${a}.`, log: `Accepted a change to how tasks run in ${a}`,
              alt: { done: 'Declined. Nothing changed.', toast: `Declined the change for ${a}.`, log: `Declined a change to how tasks run in ${a}` } } };
        }
        const diff = (from, to) => `<div class="diff" role="group" aria-label="What changed"><p class="diff-old"><span class="sr-only">Before: </span>${from ? `<code>${esc(from)}</code>` : none}</p><p class="diff-new"><span class="sr-only">Now: </span>${to ? `<code>${esc(to)}</code>` : none}</p></div>`;
        // A role change names the one role in its title; its files are detail, one click away.
        if (q.what === 'role' && q.role) return { ...base, glyph: 'log', kind: 'Who can change what', short: 'change',
          body: () => `<p class="lede">${q.to ? `This decides which files the ${esc(q.role)} may change in ${A}.` : `The ${esc(q.role)} is no longer on ${A}’s team.`} Nothing to decide; undo it with the lead if it’s wrong.</p>
            <details class="details"><summary>${I('chevron-down')}The ${esc(q.role)}’s files, before and now</summary><div class="details-body">${diff(q.from, q.to)}</div></details>
            <p class="faint" style="margin:0;font-size:var(--text-sm)">${esc(cap1(longAgo(q.at) || ''))}</p>`,
          dock: { primary: 'Got it', send: () => ({ action: 'run-change-seen', project: a, id: q.id }), done: 'Noted.', toast: 'Noted.', log: `Noted: ${q.title}` } };
        return { ...base, glyph: 'log', kind: 'How tasks run', short: 'change',
          body: () => `<p class="lede">${esc(cap1(q.byLabel || 'the lead'))} changed ${esc({ suite: 'the tests that decide when work is done', setup: 'the command each new task runs first', runenv: 'the settings every task gets', role: 'which files each role may change' }[q.what] || 'how tasks run')} for ${A}. Nothing to decide; undo it with the lead if it’s wrong.</p>
            <div class="diff" role="group" aria-label="What changed"><p class="diff-old"><span class="sr-only">Before: </span>${q.from ? `<code>${esc(q.from)}</code>` : none}</p><p class="diff-new"><span class="sr-only">Now: </span>${q.to ? `<code>${esc(q.to)}</code>` : none}</p></div>
            <p class="faint" style="margin:0;font-size:var(--text-sm)">${esc(cap1(longAgo(q.at) || ''))}</p>`,
          dock: { primary: 'Got it', send: () => ({ action: 'run-change-seen', project: a, id: q.id }), done: 'Noted.', toast: 'Noted.', log: `Noted: ${q.title}` } };
      }
      case 'screen-notice':
        return { ...base, glyph: 'screen', kind: 'Notice', short: 'notice',
          body: () => `<p class="lede">${q.closed ? `The ${esc(q.role)} opened a window on your screen without asking. Atelier closed it straight away and told the agent to work without the screen.` : `The ${esc(q.role)} opened a window on your screen, as you allowed.`}</p>
            <dl class="facts"><dt>Who</dt><dd>The ${esc(q.role)}, ${A}</dd><dt>What it showed</dt><dd>${esc(q.app)}${q.windowTitle ? ` (“${esc(q.windowTitle)}”)` : ''}</dd>${q.count > 1 ? `<dt>How often</dt><dd>${esc(q.count)} times</dd>` : ''}<dt>When</dt><dd>${esc(longAgo(q.at))}</dd></dl>`,
          dock: { primary: 'Got it', send: () => ({ action: 'screen-seen', project: a, id: q.id }), done: 'Noted.', toast: 'Noted.', log: `Noted: ${q.title}` } };
      case 'screen':
        return { ...base, glyph: 'screen', kind: 'Screen use', short: 'screen use', title: `The ${q.role} asks to open a window on your screen`,
          body: () => `${quote(esc(q.why || ''), `The ${esc(q.role)}, working on: ${esc(titleWords(q.taskTitle))}`)}
            <p class="lede">For about ${esc(q.minutes)} minute${q.minutes === 1 ? '' : 's'}. Nothing opens until you allow it, and Atelier closes the window when the time is up, whatever the agent is doing.</p>`,
          dock: { primary: `Allow for ${q.minutes} min`, secondary: 'Not now',
            send: w => ({ action: 'screen', project: a, id: q.id, verdict: w === 'secondary' ? 'decline' : 'allow' }),
            done: `Allowed for ${q.minutes} min.`, toast: `Allowed the ${q.role} your screen for ${q.minutes} min.`, log: 'Allowed screen use',
            alt: { done: `Declined. The ${q.role} works off screen.`, toast: 'Said not now.', log: 'Declined screen use' } } };
      case 'criterion':
        return { ...base, glyph: 'outcome', kind: 'Outcome to approve', short: 'outcome', title: `Approve an outcome: ${q.statement || q.title}`,
          body: () => `${quote(esc(q.statement || q.title), 'An outcome the lead wrote from your brief')}<p class="lede">If you approve it, the lead checks the work against it before calling anything done.</p>`,
          dock: { primary: 'Approve', secondary: 'Retire it',
            send: w => ({ action: 'criterion', project: a, id: q.id, verb: w === 'secondary' ? 'retire' : 'approve' }),
            done: 'Approved. The lead adds it to the checks.', toast: 'Approved the outcome.', log: `Approved an outcome: ${q.statement || q.title}`,
            alt: { done: 'Retired. The lead drops it from the checks.', toast: 'Retired the outcome.', log: `Retired an outcome: ${q.statement || q.title}` } } };
      case 'criteria': {
        const list = q.statements || [];
        return { ...base, glyph: 'outcome', kind: 'Outcomes to approve', short: 'outcomes', title: `Approve ${list.length} outcomes the lead wrote from your brief`,
          body: () => `<p class="lede">Each one is a sentence the lead checks before it calls the work done. Approve them together, or decide each one here.</p><ol class="olist">${list.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`,
          dock: { primary: `Approve all ${list.length}`, ghost: 'Decide each', ghostAct: 'each',
            send: () => ({ action: 'criteria-approve-all', project: a, ids: q.id }),
            done: `Approved. The lead adds all ${list.length} to the checks.`, toast: `Approved ${list.length} outcomes.`, log: `Approved ${list.length} outcomes for ${a}` } };
      }
      case 'plan':
        return { ...base, glyph: 'plan', kind: 'Task plan', short: 'task plan', title: `Start a task: ${base.title}`,
          body: () => `<p class="lede">${esc(planLede(q.brief) || 'Its brief says what it will change.')} The ${esc(q.role)} works on it: up to ${esc(q.iterations)} tries${q.budgetLimit ? `, at most ${money(q.budgetLimit)}` : ''}.</p>
            ${q.brief ? inlineDoc(base.id, q.brief, true) : ''}
            <details class="details"><summary>${I('chevron-down')}What it will be checked against</summary><div class="details-body">${planChecks(a, q.criteria)}</div></details>`,
          dock: { primary: 'Approve plan', ghost: 'Open the task', ghostHref: `#/t/${encodeURIComponent(q.id)}`,
            send: () => ({ action: 'plan-approve', id: q.id }),
            done: `Approved. The ${q.role} starts within a minute.`, toast: 'Approved the plan.', log: `Approved the plan: ${q.title}` } };
      case 'github':
        return { ...base, glyph: 'blocked', kind: 'Blocked', short: 'blocked', title: `${a}’s work isn’t reaching GitHub`,
          body: () => `<p class="lede">Atelier pushes finished work to GitHub on its own every couple of minutes, and it can’t right now, so the work stays on this PC. The lead has been told; if it’s about signing in to GitHub, that one is yours.</p>
            <details class="details"><summary>${I('chevron-down')}Technical details</summary><div class="details-body"><span>${esc(q.problem || '')}</span></div></details>`,
          dock: { hint: 'Nothing to decide here. This goes away by itself once a push works.' } };
      case 'dial':
        return { ...base, glyph: 'outcome', kind: 'Earned trust', short: 'gating', title: `${a}’s team has earned looser ${q.dial}`,
          body: () => `<p class="lede">The team has earned it: ${esc(q.why || '')}.</p>
            <dl class="facts"><dt>Now</dt><dd>${esc(cap1(String(q.current || '')))}</dd><dt>Would be</dt><dd>${esc(cap1(String(q.to || '')))}</dd><dt>Change back</dt><dd>Any time, in the project’s Settings</dd></dl>`,
          dock: { primary: `Loosen to ${q.to}`, ghost: 'Project settings', ghostHref: `${P}/settings`,
            send: () => ({ action: 'dial', project: a, dial: q.dial, value: q.to }),
            done: 'Loosened.', toast: `${a} is on ${q.to} ${q.dial} now.`, log: `Loosened ${a} to ${q.to} ${q.dial}` } };
      case 'ask': {
        // The lead writing to the owner (atelier ask): its words, what it attached, and one dock per kind.
        const k = q.ask || {}, M = `${P}/docs/questions`;
        const opts = k.options || [];
        const send = (verdict, text) => ({ action: 'ask-answer', project: a, id: k.id, verdict, text });
        const words = `${k.body ? `<div class="doc">${md(k.body)}</div>` : ''}${askMedia(k)}`;
        const thread = (k.thread || []).length ? `<p class="faint" style="margin:0;font-size:var(--text-sm)"><a class="link" href="${M}">${k.thread.length} earlier ${k.thread.length === 1 ? 'reply' : 'replies'} in this thread</a></p>` : '';
        const common = { ...base, todo: k.todo, glyph: { approval: 'outcome', question: 'question', feedback: 'design', update: 'log' }[k.kind] || 'log', kind: `${ASK_KIND[k.kind] || 'Message'} from the lead`, short: k.kind === 'update' ? 'update' : `lead ${k.kind}` };
        // The lead answering in a thread (a note the owner wrote, or a follow-up): its reply first, what the owner said under it.
        // An approval that started something to try: it comes back with the page inside, ready.
        if (k.reply && k.run?.state === 'done') return { ...common, kind: 'Ready to try', short: 'ready to try', title: `Ready to try: ${base.title}`, todo: 'Try it here, then tell the lead what you found.',
          body: () => words,
          dock: { note: 'What you found (it goes to the lead)', primary: 'Done', ghost: 'All messages', ghostHref: M,
            send: (w, note) => send(note ? 'answer' : 'seen', note),
            done: 'Sent to the lead.', toast: 'Done.', log: `Tried: ${q.title}` } };
        if (k.reply) {
          const T = k.thread || [], mine = T.map(t => t.from).lastIndexOf('owner');
          const said = T.slice(mine + 1).filter(t => t.from === 'lead').map(t => t.text).join('\n\n');
          const you = mine >= 0 ? T[mine] : { text: k.body };
          const youWords = you.text ? md(you.text) : `<p>${esc({ approve: 'You approved it.', decline: 'You said not yet.', seen: 'You marked it read.', answer: 'You answered.' }[you.verdict] || '')}</p>`;
          return { ...common, kind: 'Reply from the lead', short: 'lead reply', title: `Reply: ${base.title}`, todo: 'Read the lead’s reply, and write back if you want to.',
            body: () => `<div class="doc">${md(said)}</div><blockquote class="m-you"><span class="section-label">You wrote</span>${youWords}</blockquote>${askMedia(k)}`,
            dock: { note: 'Write back to the lead (optional)', primary: 'Got it', ghost: 'All messages', ghostHref: M,
              send: (w, note) => send(note ? 'answer' : 'seen', note),
              done: 'Noted.', toast: 'Noted.', log: `Read the reply: ${q.title}` } };
        }
        // Plans the lead explains here are approved here, with the item: they aren't listed again on their own.
        const plans = k.plans || [], np = plans.length;
        const planList = np ? `<section class="m-how"><h3 class="section-label">${np === 1 ? 'The plan you’re approving' : `The ${np} plans you’re approving`}</h3><ol class="m-lines">${plans.map(p => `<li><a class="link" href="#/t/${encodeURIComponent(p.id)}">${esc(titleWords(p.title))}</a><span class="faint"> · the ${esc(p.role || 'builder')}${p.iterations ? `, up to ${esc(p.iterations)} tries` : ''}${p.budget ? `, at most ${money(p.budget)}` : ''}${p.status && p.status !== 'planned' ? `, ${esc(STATUS_WORD[p.status] || p.status)}` : ''}</span>${planLede(p.brief) ? `<br><span class="p-quiet">${esc(planLede(p.brief))}</span>` : ''}</li>`).join('')}</ol></section>` : '';
        if (k.kind === 'approval') return { ...common, body: () => words + planList + askRun(k) + thread,
          dock: { note: 'Add a note, or say what to change', rejectNeedsNote: true, primaryNoNote: true, required: 'Say what to change, so the lead can rework it.', primary: np ? (np === 1 ? 'Approve plan' : `Approve ${np} plans`) : 'Approve', secondary: 'Not yet', ghost: 'All messages', ghostHref: M,
            send: (w, note) => send(w === 'secondary' ? 'decline' : 'approve', note),
            done: k.run ? 'Approved. It’s running on your PC; the lead gets the result.' : np ? 'Approved. The team starts within a minute.' : 'Approved. The lead carries on.', toast: `Approved: ${q.title}`, log: `Approved: ${q.title}`,
            alt: { done: 'Sent back with your note.', toast: 'Sent it back to the lead.', log: `Not yet: ${q.title}` } } };
        if (k.kind === 'question') return { ...common, body: () => `${words}
            ${opts.length ? `<fieldset class="choices" style="max-width:var(--measure)"><legend class="section-label" style="margin-bottom:var(--space-2)">Choose one</legend>${opts.map((o, i) => `<label class="choice"><input type="radio" name="ans" value="${i}"${S.choice === String(i) ? ' checked' : ''}> ${esc(o)}${k.recommend && o.toLowerCase() === k.recommend.toLowerCase() ? ' <span class="faint">(the lead’s pick)</span>' : ''}</label>`).join('')}</fieldset>` : ''}
            ${k.recommend && !opts.some(o => o.toLowerCase() === k.recommend.toLowerCase()) ? `<p class="faint" style="margin:0;font-size:var(--text-sm)">The lead suggests: ${esc(k.recommend)}</p>` : ''}${thread}`,
          dock: { note: opts.length ? 'Add to it, or write your own answer' : 'Your answer', required: 'Pick an answer or write your own. It goes to the lead.', needsAnswer: true, primary: 'Send answer', ghost: 'All messages', ghostHref: M,
            send: (w, note, choice) => send('answer', [opts[Number(choice)], note].filter(Boolean).join(': ') || k.recommend || ''),
            done: 'Answered. The lead carries on.', toast: 'Answered the lead.', log: `Answered: ${q.title}` } };
        if (k.kind === 'feedback') return { ...common, body: () => words + thread,
          dock: { note: 'What works, what doesn’t', required: 'Say what you think, even in a few words. It goes to the lead.', primary: 'Send feedback', secondary: 'Looks good', ghost: 'All messages', ghostHref: M,
            send: (w, note) => send('answer', w === 'secondary' ? (note ? `Looks good. ${note}` : 'Looks good') : note),
            done: 'Sent to the lead.', toast: 'Sent your feedback.', log: `Feedback: ${q.title}`,
            alt: { done: 'Told the lead it looks good.', toast: 'Said it looks good.', log: `Looks good: ${q.title}` } } };
        return { ...common, body: () => words + thread,
          dock: { note: 'Reply to the lead (optional)', primary: 'Got it', ghost: 'All messages', ghostHref: M,
            send: (w, note) => send(note ? 'answer' : 'seen', note),
            done: 'Noted.', toast: 'Noted.', log: `Read: ${q.title}` } };
      }
      case 'checklist': {
        const r = q.round;
        return { ...base, glyph: 'plan', kind: `Next checklist · round ${r.n}`, short: 'next checklist', todo: 'Approve this checklist, or say what to change. Nothing on it starts until you do.',
          body: () => `${r.why ? `<div class="doc">${md(r.why)}</div>` : ''}${roundFacts(r)}<ol class="m-lines">${r.items.map(i => `<li>${esc(i.text)}</li>`).join('')}</ol>${r.research ? `<section class="m-how"><h3 class="section-label">What the research found</h3><div class="doc">${md(r.research.recommendation)}</div>${r.research.best ? `<details class="details"><summary>The best that exists today</summary><div class="doc">${md(r.research.best)}</div></details>` : ''}<p class="p-quiet" style="margin:0">Full report with sources: ${esc(r.research.path)}</p></section>` : r.noResearch ? `<p class="p-quiet" style="margin:0">No research for this round: ${esc(r.noResearch)}</p>` : ''}`,
          dock: { note: 'Add a note, or say what to change', rejectNeedsNote: true, primaryNoNote: true, required: 'Say what to change, so the lead can rewrite it.', primary: 'Approve checklist', secondary: 'Not yet',
            send: (w, note) => ({ action: 'round-decide', project: a, n: r.n, verdict: w === 'secondary' ? 'decline' : 'approve', note }),
            done: 'Approved. The team starts on it.', toast: `Approved round ${r.n}.`, log: `Approved checklist: ${q.title}`,
            alt: { done: 'Sent back with your note.', toast: 'Sent the checklist back.', log: `Not yet: ${q.title}` } } };
      }
      case 'checklist-item': {
        const r = q.round, it = q.item, done = r.items.filter(i => i.status === 'accepted').length;
        const lines = roundLines(r);
        return { ...base, glyph: 'proof', kind: `Checklist review · round ${r.n}`, short: 'checklist review', todo: 'Try it, then accept it or send it back.',
          body: () => `<p class="p-quiet" style="margin:0">Line ${lines.findIndex(i => i.id === it.id) + 1} of ${lines.length} · ${done} accepted so far · ${esc(r.goal)}</p>${(it.said || []).length ? `<blockquote class="m-you"><span class="section-label">You already said, ${esc(longAgo(it.said.at(-1).at))}</span>${it.said.map(s => md(s.text)).join('')}<p class="faint" style="margin:0;font-size:var(--text-sm)">If that still holds, accept it.</p></blockquote>` : ''}${it.how ? `<section class="m-how"><h3 class="section-label">How to try it</h3><div class="doc">${md(it.how)}</div></section>` : ''}${askMedia(it)}`,
          dock: { note: 'If you send it back, say what’s wrong', rejectNeedsNote: true, primaryNoNote: true, required: 'Say what’s wrong so the team can fix it.', primary: 'Accept', secondary: 'Send back',
            send: (w, note) => ({ action: 'line-judge', project: a, id: it.id, verdict: w === 'secondary' ? 'back' : 'accept', note }),
            done: 'Accepted.', toast: 'Accepted that line.', log: `Accepted: ${q.title}`,
            alt: { done: 'Sent back with your note.', toast: 'Sent it back to the team.', log: `Sent back: ${q.title}` } } };
      }
      case 'picture-note': {
        // The owner marked a spot on a picture, and the lead sent a changed one (C-71). Told from the thread: the remark
        // it answers is the owner's last one, and an older reply never stands under a newer remark. The pictures are put
        // in by drawPair below, and nothing here says area: the picture may be under none.
        const T = q.thread || [], mine = T.map(t => t.from).lastIndexOf('owner'), said = T.slice(mine + 1).map(t => t.text).join('\n\n');
        const line = (who, text) => `<${who === 'The lead says' ? 'div class="pn-from"' : 'blockquote class="m-you"'}><span class="section-label">${who}</span><p class="pn-words">${esc(text)}</p></${who === 'The lead says' ? 'div' : 'blockquote'}>`;
        const before = T.slice(0, Math.max(0, mine));
        return { ...base, glyph: 'design', kind: 'Your note on a picture', short: 'your note', todo: 'Close it, or say what’s still wrong.',
          body: () => `${line('You asked', q.text)}${mine >= 0 ? line('Then you wrote', T[mine].text) : ''}
            ${said ? line('The lead says', said) : '<p class="p-quiet">The lead sent this new picture without a word about it.</p>'}<div class="pn-in"></div>${before.length ? `<details class="details"><summary>${I('chevron-down')}Earlier in this note</summary><div class="details-body">${before.map(t => line(t.from === 'owner' ? 'You wrote' : 'The lead says', t.text)).join('')}</div></details>` : ''}`,
          dock: { note: 'If it isn’t right yet, say what’s wrong', noteSends: 'secondary', rejectNeedsNote: true, primaryNoNote: true, required: 'Say what’s still wrong, so the lead can fix it.',
            primaryDrops: 'Closing the note doesn’t send these words. Press “Not yet” to send them, or clear them to close it.', primary: 'Close the note', secondary: 'Not yet',
            send: (w, note) => ({ project: a, id: q.id, ...(w === 'secondary' ? { action: 'picture-note-again', text: note } : { action: 'picture-note-close' }) }),
            done: 'Closed.', toast: 'Closed the note.', log: 'Closed a picture note',
            alt: { done: 'Sent back with your words.', toast: 'Sent it back to the lead.', log: 'Sent a picture note back' } } };
      }
      default:
        return { ...base, glyph: 'log', kind: cap1(q.kind), short: q.kind, body: () => md(q.detail || ''), dock: { hint: 'Open the project to act on this.' } };
    }
  }

  // Working now: the same busy agents the Office and the sidebar count (the server's team lists).
  function working() {
    const out = [];
    for (const p of state?.projects || []) for (const x of p.team?.agents || []) {
      if (!['working', 'reviewing', 'auditing'].includes(x.state)) continue;
      const c = x.live?.current;
      const who = x.kind === 'lead' ? 'lead' : x.reviewingFor ? 'reviewer' : x.who;
      // A task says its stage and latest step in words, its bar filled by stage (F-3); tries live on the task page.
      const stage = x.state === 'reviewing' || x.kind === 'reviewer' ? 3 : 1;
      const fig = x.audit?.checkers ? { n: x.audit.finished, of: x.audit.checkers, unit: 'checks' } : x.id ? { n: stage + 1, of: STAGES.length, unit: 'stage', words: [STAGES[stage], x.quietMin ? `Quiet for ${x.quietMin} min` : x.step].filter(Boolean).join(' · ') } : null;
      out.push({ id: `${p.alias}-${x.id || x.kind}`, what: x.id ? titleWords(x.what) : x.what, meta: `${p.alias} · ${who}`, when: x.id && x.lastAt ? longAgo(x.lastAt) : c ? `${c.minutes} min in` : x.kind === 'auditor' ? (x.meta || '').replace(/ · .*/, '') : 'now', href: x.href || '', ...(fig || {}) });
    }
    return out;
  }
  const figure = a => a.unit === 'stage' ? a.words : `${a.n} of ${a.of} ${a.unit}`;

  // The list as the owner sees it: the server's queue, minus decisions made here that the server still lists.
  // Decide each: a batch of outcomes becomes one Outcome item per draft, as the server lists a single draft
  // (same kind, same key), so each is approved or retired with that item's own dock and Undo.
  const expand = q => q.flatMap(x => x.kind !== 'criteria' || !S.each.has(x.project) ? [x]
    : String(x.id).split(',').map((id, i) => ({ ...x, kind: 'criterion', id, title: x.statements?.[i] || id, statement: x.statements?.[i] || id, key: `criterion:${x.project}:${id}`, from: x.key, version: x.versions?.[i] })));
  function decideEach() {
    const x = list().find(y => y.id === S.open);
    if (!x || x.q.kind !== 'criteria') return;
    S.each.add(x.project);
    const first = `criterion:${x.project}:${String(x.q.id).split(',')[0]}`;
    transition('open', () => { S.open = first; sync(); S.dock = 'ready'; S.note = ''; S.choice = ''; setHash(first); toTop(); }, 1, () => [first]).then(focusTitle);
  }
  function sync() {
    const q = expand(state?.queue || []);
    const keys = new Set(q.map(x => x.key));
    keys.forEach(k => S.seen.add(k));
    // A picture note sent back comes again under the same key, and maybe before this page saw it gone: one at another
    // version than was decided on is a new change to look at.
    for (const x of q) { const h = S.hidden.get(x.key); if (x.kind === 'picture-note' && h?.committed && h.x.q.version !== x.version) keys.delete(x.key); }
    for (const [k, h] of S.hidden) if (h.committed && !keys.has(k)) S.hidden.delete(k); // the server has caught up
    S.decided = S.decided.filter(d => !(d.committed && !keys.has(d.id))); // from here on the server's own ledger lists it
    const prev = S.items;
    S.items = q.filter(x => !S.hidden.has(x.key)).map(item);
    // The open item is never swapped under you: if it went away elsewhere, it stays until you move on.
    if (S.open && !S.items.some(x => x.id === S.open) && !S.hidden.has(S.open)) {
      const was = (S.ghost?.id === S.open ? S.ghost : prev.find(x => x.id === S.open));
      // A key that was never listed (an old link) stays too: dropping it made the next refresh open the first item.
      if (!was) S.ghost = null; else if (S.active) S.ghost = was; else { S.ghost = null; S.open = null; }
    }
  }
  const list = () => S.ghost && !S.items.some(x => x.id === S.ghost.id) ? [...S.items, S.ghost] : S.items;
  const needsN = () => counts()?.needsNow ?? 0;
  const isGhost = x => !!S.ghost && x.id === S.ghost.id;
  // What the owner judges by: the version, and the words and proof on the item that its version leaves out. Not the
  // figures that move by themselves (ages, money spent), which would cry "changed" all day.
  const look = q => JSON.stringify([q.version, q.kind === 'gate' ? q.detail : '', q.review?.doc, q.review?.images?.map(i => i.caption), q.proof?.notes, q.proof?.files?.map(f => f.name), q.reversibility, q.to]);
  const isNew = (was, x) => was !== x && look(was.q) !== look(x.q);
  // Drawing an item is what pins it. New words in the open item are said, and a picked answer stays only if it still
  // reads the same; the question about a note (Run it?) was about the old words, so it closes and the note stays.
  function pin(x) {
    const was = S.shown;
    if (S.changed && S.changed.id !== x.id) S.changed = null;
    if (was?.id === x.id && isNew(was, x)) {
      S.changed = { id: x.id, at: Date.now() };
      const opts = q => q.options || q.ask?.options || [], i = S.choice === '' ? -1 : opts(x.q).indexOf(opts(was.q)[Number(S.choice)]);
      S.choice = i < 0 ? '' : String(i);
      if (S.dock === 'confirm' || S.dock === 'invalid') S.dock = 'ready';
      S.asked = null;
    }
    S.shown = x; S.gone = isGhost(x);
  }
  const ledger = () => [...S.decided, ...(state?.decidedToday || []).map((d, i) => ({ what: d.what, project: d.project, age: ago(d.at), key: `s-${i}-${d.at}` }))];

  // ── markup ──
  function qitem(x) {
    const cur = x.id === S.open && x.id !== S.stale, t = !cur && tname(x.id);
    return `<a href="#/inbox/${encodeURIComponent(x.id)}" class="qitem" data-id="${esc(x.id)}" ${cur ? 'aria-current="true"' : ''}${rowsMove() ? vt(`q-${cssId(x.id)}`, 'row') : ''} aria-label="${esc(x.title)}. ${esc(x.project)}, ${esc(x.short)}${x.ageLong ? `, ${esc(x.ageLong)}` : ''}${x.needs ? '. Needs you now' : ''}">
      <span class="qitem-glyph is-${typeOf(x.q)}">${I(ITEM_TYPE[typeOf(x.q)].icon)}</span><span class="qitem-title"${t ? vt(t, 'title') : ''}>${esc(x.title)}</span>
      <span class="qitem-side">${x.needs ? '<span class="dot dot-needs" role="img" aria-label="Needs you now"></span>' : ''}<span class="qitem-age">${esc(x.age)}</span></span>
      <span class="qitem-meta">${pchip(x.project, ' is-sm')}<b class="qitem-type is-${typeOf(x.q)}">${esc(ITEM_TYPE[typeOf(x.q)].word)}</b></span></a>`;
  }
  function agent(a, named) {
    const fig = a.of ? figure(a) : '';
    return `<a href="${esc(a.href || '#/office')}" class="agent" data-agent="${esc(a.id)}"${named && rowsMove() ? vt(`w-${cssId(a.id)}`, 'row') : ''} aria-label="${esc(a.what)}. ${esc(a.meta)}${fig ? `. ${fig}` : ''}"><span class="agent-dot"><span class="dot dot-active${failedAt ? '' : ' is-live'}" role="img" aria-label="Working"></span></span><span class="agent-what">${esc(a.what)}</span><span class="agent-meta">${esc(a.meta)} · <span class="when">${esc(a.when)}</span></span>${a.of ? `<span class="agent-progress"><span class="track"><i style="--v:${Math.min(1, a.n / a.of).toFixed(4)}"></i></span><span class="fig">${esc(fig)}</span></span>` : ''}</a>`;
  }
  function ledgerRows(rows) {
    return rows.map(r => { const t = r.id && tname(r.id), what = titleWords(r.what); return `<a href="#/p/${encodeURIComponent(r.project)}/overview" class="ledger-row"${r.id ? ` data-lid="${esc(r.id)}"` : ''} aria-label="${esc(what)}. ${esc(r.project)}, ${r.age === 'now' ? 'just now' : `${esc(r.age)} ago`}"${(r.id || r.key) && rowsMove() ? vt(`l-${cssId(r.id || r.key)}`, 'row') : ''}>${I('check')}<span class="what"${t ? vt(t, 'title') : ''}>${esc(what)}</span><span class="qitem-age">${esc(r.age)}</span><span class="meta">${esc(r.project)}</span></a>`; }).join('');
  }
  function queue() {
    const L = list(), now = L.filter(x => x.needs), later = L.filter(x => !x.needs), D = ledger(), W = working(), C = counts();
    const g = n => rowsMove() ? vt(n, 'row') : '';
    // Group counts are decisions, as the header's summary counts them: a batch split by "Decide each" lists its items but stays one (F-20).
    const nd = rows => new Set(rows.map(x => x.q?.from || x.id)).size;
    return `<aside class="queue" aria-label="Waiting on you">
      ${now.length ? `<div class="queue-group"><div class="queue-head is-needs"${g('h-now')}><span>Needs you now</span><span class="n">${nd(now)}</span></div>${now.map(qitem).join('')}</div>` : ''}
      ${later.length ? `<div class="queue-group"><div class="queue-head"${g('h-later')}><span>When you have a minute</span><span class="n">${nd(later)}</span></div>${later.map(qitem).join('')}</div>` : ''}
      ${D.length ? `<div class="queue-group is-ledger"><div class="queue-head"${g('h-done')}><span>Decided today</span><span class="n">${C.decidedToday}</span></div><div class="ledger">${ledgerRows(D.slice(0, 3))}</div>${D.length > 3 ? `<a href="#/activity" class="ledger-more"${g('l-more')}>${D.length - 3} more today</a>` : ''}</div>` : ''}
      ${W.length ? `<div class="queue-group"><div class="queue-head"${g('h-work')}><span>Working now</span><span class="n">${C.working}</span></div>${W.map(a => agent(a, true)).join('')}</div>` : ''}
    </aside>`;
  }
  // What "Talk about this" puts in your message to the lead: the item, the task it is about, or the document.
  const talkOf = q => (q.kind === 'ask' ? ['ask', q.ask.id, q.title] : q.kind === 'question' || q.kind === 'plan' ? ['task', q.id, q.taskTitle || q.title]
    : /^gate/.test(q.kind) && q.phase && q.phase !== 'build' ? ['doc', q.phase === 'contracts' ? 'atelier/contracts' : `atelier/${q.phase.toUpperCase()}.md`]
    : /^charter/.test(q.kind) ? ['doc', 'atelier/CHARTER.md'] : null);
  // It sits with the item's title, not in the dock: the dock is for deciding, and on a phone its buttons need the room.
  const talkItem = x => { const of = talkOf(x.q); return of ? talkAbout(x.project, of[0], of[1], of[2] || '', 'btn-ghost btn-sm') : ''; };
  function dock(x) {
    const d = x.dock, st = S.dock, alt = S.which === 'secondary';
    if (isGhost(x)) return `<div class="dock is-sent" role="status"${vt('dock')}><div class="dock-row"><span class="dock-msg is-done"><span class="tick">${I('check')}</span>You decided this on another device.</span></div>${S.note ? `<blockquote class="m-you"><span class="section-label">Your note, not sent</span><p class="dock-ask-note">${esc(S.note)}</p></blockquote>` : ''}</div>`;
    if (st === 'sent') return `<div class="dock is-sent" role="status"${vt('dock')}><div class="dock-row"><span class="dock-msg is-done"><span class="tick">${I('check')}</span>${esc((alt && d.alt || d).done)}</span></div></div>`;
    const offline = !!failedAt, invalid = st === 'invalid';
    const dis = offline ? ' disabled' : '';
    const faceErr = S.faceErr && S.faceErr.id === x.id ? `<p class="dock-msg is-error" role="alert">${I('alert')}<span>${esc(S.faceErr.text)}</span></p>` : '';
    if (st === 'confirm') return confirmDock((S.asked || x).q.ask, dis, faceErr);
    const field = d.note ? `<textarea class="input" id="note" rows="1" aria-label="${esc(d.note)}" placeholder="${esc(d.note)}"${invalid ? ' aria-invalid="true" aria-describedby="noteErr"' : ''}>${esc(S.note)}</textarea>` : '';
    const err = invalid ? `<span class="field-error" id="noteErr">${I('alert')}${esc(S.wrong || d.required || 'Say what’s wrong so the team can fix it.')}</span>` : '';
    const primary = d.primary ? `<button class="btn btn-primary" data-act="primary"${dis}><span class="lbl">${esc(d.primary)}</span></button>` : '';
    const second = d.secondary ? `<button class="btn btn-secondary" data-act="secondary"${dis}><span class="lbl">${esc(d.secondary)}</span></button>` : '';
    const ghost = !d.ghost ? '' : d.ghostAct ? `<button class="btn btn-ghost" data-act="${esc(d.ghostAct)}"${dis}>${esc(d.ghost)}</button>`
      : `<a class="btn btn-ghost" href="${esc(d.ghostHref || '#/inbox')}">${esc(d.ghost)}</a>`;
    const msg = offline ? `<span class="dock-hint" style="white-space:normal">Waiting for Atelier to answer; decide once it’s back.</span>`
      : d.hint ? `<span class="dock-hint">${esc(d.hint)}</span>` : d.note ? `<span class="dock-hint"><span class="kbd">Ctrl</span><span class="kbd">↵</span> to send</span>` : '';
    // Face ID: what went wrong at the last tap, or (no passkey on this PC yet) a quiet pointer to adding one.
    const risky = !!d.send && ['primary', 'secondary'].some(w => (w === 'primary' ? d.primary : d.secondary) && [].concat(d.send(w, '', '')).some(b => faceRisky(b, x.q.ask)));
    const face = faceErr || (risky && !faceOn() && !offline ? `<p class="dock-face">Protect approvals with Face ID in <a class="link" href="#/settings">Settings &gt; Devices</a>.</p>` : '');
    return `<div class="dock${x.q.kind === 'ask' && askStarts(x.q.ask) ? ' is-starting' : ''}" aria-label="Your decision" role="group"${vt('dock')}>${S.changed?.id === x.id && !faceErr ? changedNote(CHANGED, S.changed.at) : ''}${field ? `<div class="field">${field}${err}</div>` : ''}<div class="dock-row">${primary}${second}${ghost}${msg}</div>${face}</div>`;
  }
  // Approve pressed with a note typed: the note, what would start, and two equal choices, in the dock's own place.
  function confirmDock(k, dis, faceErr) {
    const plans = k.plans || [];
    return `<div class="dock dock-ask" role="group" aria-labelledby="ask-first"${vt('dock')}>
      <p class="dock-ask-t" id="ask-first" tabindex="-1">You wrote a note. ${k.run ? 'Run the command anyway?' : plans.length === 1 ? 'Start the plan anyway?' : `Start the ${plans.length} plans anyway?`}</p>
      <blockquote class="m-you"><span class="section-label">Your note</span><p class="dock-ask-note">${esc(S.note)}</p></blockquote>
      ${k.run ? askRun(k, 'What would run') : `<ul class="dock-ask-plans">${plans.map(p => `<li>${esc(titleWords(p.title))}</li>`).join('')}</ul>`}
      <div class="dock-row"><button class="btn btn-secondary" data-act="primary"${dis}>Run it</button><button class="btn btn-secondary" data-act="secondary"${dis}>Don’t run it</button><button class="btn btn-ghost" data-act="edit-note">Edit note</button></div>
      ${faceErr || '<p class="dock-face">Nothing has started. “Don’t run it” sends your note to the lead as Not yet.</p>'}</div>`;
  }
  function askFirst(x) {
    S.dock = 'confirm'; S.asked = x; S.askedAt = Date.now(); S.faceErr = null;
    render(); $('ask-first')?.focus({ preventScroll: true });
  }
  function editNote() {
    if (deciding) return;
    S.dock = 'ready'; S.faceErr = null; render();
    const n = $('note'); if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(n.value.length, n.value.length); }
  }
  function head() {
    const C = counts(), L = list(), n = C ? C.waiting : 0, u = C ? C.needsNow : 0;
    // The pager counts the server's items, as the summary does: the outcomes split out of one batch are one item.
    const src = L.map(x => x.q?.from || x.id), i = src.indexOf(src[L.findIndex(x => x.id === S.open)]);
    const pos = new Set(src.slice(0, i + 1)).size, of = new Set(src).size;
    const pager = L.length > 1 ? `<div class="pager"><span class="of num">${i < 0 ? '' : `${pos} of ${of}`}</span>
      <button class="btn btn-ghost btn-icon btn-sm" data-go="-1" aria-label="Previous item">${I('chevron-left')}</button>
      <button class="btn btn-ghost btn-icon btn-sm" data-go="1" aria-label="Next item">${I('chevron-right')}</button>
      <span class="hint"><span class="kbd">J</span><span class="kbd">K</span> to move</span></div>` : '';
    const summary = !state ? '' : n ? `${n} waiting${u ? ` · <span class="is-needs">${u} need${u === 1 ? 's' : ''} you now</span>` : ''}` : 'Nothing waiting';
    const to = L.find(x => x.id === S.open)?.project || '';
    return `<header class="page-head"${vt('head')}><h1>Inbox</h1><span class="summary num">${summary}</span>${pager}${liveLine()}${talkBtn(to, true)}</header>`;
  }
  function draw() {
    if (!state) { return `<header class="page-head"><h1>Inbox</h1>${liveLine()}</header><div class="hf-body">${loadError('The Inbox')}<aside class="faint" style="font-size:var(--text-sm)">The list comes back when the Inbox loads.</aside></div>`; }
    if (S.stale !== S.open) S.stale = S.seek = null; // the owner moved on from the notice
    const L = list();
    // The first-run page only while there is nothing to show: the sign-in and Claude app items belong to no project.
    if (!(state.projects || []).length && !L.length) {
      return head() + `<div class="hf-body"><div class="hf-empty"><h2 id="ttl" tabindex="-1">Nothing needs you yet.</h2><p>Start a project, and everything that needs your say lands here: designs to approve, questions, proof to judge.</p><a class="btn btn-primary" href="#/new">${I('plus')}New project</a></div></div>`;
    }
    if (!L.length && !S.open) {
      const W = working(), C = counts(), D = ledger();
      return head() + `<div class="inbox"><section class="focus"><div class="zero">
        <div class="empty"${vt('empty')}><span class="empty-mark"><span class="tick">${I('check')}</span>All caught up</span><h2 class="empty-title" tabindex="-1" id="ttl">Nothing needs you.</h2><p>${C.working ? `${C.working <= 10 ? nums[C.working] : C.working} agent${C.working === 1 ? ' is' : 's are'} working on ${C.working === 1 ? 'its' : 'their'} own.` : 'Nobody is working right now.'} Anything that needs you will show up here.</p></div>
        ${W.length ? `<div class="queue-group zero-group"${vt('zero-work')}><div class="queue-head" style="padding:0"><span>Working now</span><span class="n">${C.working}</span></div><div class="zero-working">${W.map(a => agent(a)).join('')}</div></div>` : ''}</div></section>
        <aside class="queue" aria-label="Today"><div class="queue-group"><div class="queue-head"${rowsMove() ? vt('h-done', 'row') : ''}><span>You decided today</span><span class="n">${C.decidedToday}</span></div>${D.length ? `<div class="ledger">${ledgerRows(D)}</div>` : '<p class="faint" style="padding:0 var(--space-3);font-size:var(--text-sm);margin:0">Nothing yet today.</p>'}</div></aside></div>`;
    }
    // While a decision is on its way (Face ID, the hold) the item stays as it was pressed.
    if (deciding && S.shown?.id === S.open) {
      const i = L.findIndex(y => y.id === S.open);
      if (i < 0) L.push(S.shown); else L[i] = S.shown;
    }
    const x = inboxPick(L, S.open);
    if (!x) return (S.stale = S.open), seek(S.open), head() + `<div class="inbox"><section class="focus" aria-labelledby="ttl">${S.seek.done ? staleNotice() : lookingNotice()}</section>${queue()}</div>`;
    S.open = x.id; S.stale = S.seek = null;
    pin(x);
    const t = tname(x.id);
    return head() + `<div class="inbox">
      <section class="focus" aria-labelledby="ttl">
        <div class="focus-head"${vt('ih')}>
          <a class="pchip" href="#/p/${encodeURIComponent(x.project)}/overview" style="--ph:${hueOf(x.project)}" aria-label="From ${esc(x.project)}">${esc(x.project)}</a>
          ${(T => `<p class="typebar is-${typeOf(x.q)}"><b class="typebar-word">${esc(T.word)}</b><span class="typebar-do">${esc(x.todo || T.todo)}</span></p>`)(ITEM_TYPE[typeOf(x.q)])}
          <div class="eyebrow">${x.needs ? `<span class="is-needs"><span class="dot dot-needs"></span>Needs you now</span>` : ''}<span class="grp">${x.needs ? '<span class="sep">·</span>' : ''}<span class="kind">${esc(x.kind)}</span></span>${x.ageLong ? `<span class="grp"><span class="sep">·</span><span>${esc(x.ageLong)}</span></span>` : ''}</div>
          <h2 class="title-display" id="ttl" tabindex="-1"${t ? vt(t, 'title') : ''}>${esc(x.title)}</h2>
          ${talkItem(x)}
        </div>
        <div class="focus-body"${vt('ib')}>${x.body()}</div>
        ${dock(x)}
      </section>
      ${queue()}
    </div>`;
  }
  const cssId = id => String(id).replace(/[^\w-]/g, '_');
  // The link's item isn't listed: read again, now and once more when any copy the server had from before the link was
  // opened is too old for it to answer with (READ_FRESH_MS in lib/dashboard.mjs). Only then is it gone. Without an
  // answer it goes on looking. An answer marked stale means the server is still reading, as it is for long on a busy PC:
  // ask again at once and it answers with that very read. Asked again only later, that read was too old in its turn, and
  // so was every one after it: the page looked for ever. Two ask in turn, the second a little behind, because one alone
  // still could (e554): the server's reads can keep ending in the moment between two asks, each too old by the next one,
  // and an ask that never comes back would hold up the rest. While one waits to ask again, the other is listening.
  const SEEK_AGAIN = 5200, SEEK_SOON = 250, SEEK_SECOND = 1000;
  function seek(key) {
    if (S.seek?.key === key) return;
    const mine = S.seek = { key, done: S.seen.has(key) };
    if (mine.done) return;
    const on = () => S.active && S.seek === mine && S.stale === key && S.open === key;
    (async () => {
      await wait(0); // not from inside the drawing that found it missing
      const none = () => failedAt || !state;
      const read = async () => {
        let got = false;
        const ask = async () => {
          while (on() && !got) {
            const came = await refresh(true).then(() => true, () => false);
            if (came && !none() && !state.stale) got = true;
            else await wait(none() ? SEEK_AGAIN : SEEK_SOON);
          }
        };
        await Promise.race([ask(), wait(SEEK_SECOND).then(ask)]);
      };
      await read();
      await wait(SEEK_AGAIN);
      await read();
      if (!on()) return;
      mine.done = true;
      keepPlace(render);
    })();
  }
  // It came: open it where the notice was. The owner asked for it by opening the link, and has opened nothing since (that
  // clears S.stale). What they are typing beside the Inbox, to a lead, keeps the focus.
  function arrived() {
    const at = document.activeElement, free = !at || at === document.body || !!at.closest?.('.focus');
    S.dock = 'ready'; S.note = S.kept.get(S.open) || ''; S.choice = ''; S.came = Date.now();
    keepPlace(render);
    if (free) focusTitle();
  }
  // Only touch the DOM when the markup changed, so a live refresh never resets what didn't.
  function render(force) {
    // Room held for the last item (keepPlace) would sit blank under another one.
    if (S.open !== S.drawn) { $('view').style.removeProperty('--hold'); S.drawn = S.open; }
    const html = draw();
    if (force || html !== S.last || !$('view').querySelector('.page-head')) { $('view').innerHTML = html; S.last = html; }
    drawPair();
  }
  // A changed picture note's before and after, by map/notes.js, which also lays them over an opened picture. The same
  // drawing is put back after each redraw of its item, so news neither loads the pictures again nor lets go of "Whole picture".
  let pair = null; // { id, now: what compare() gave }
  function drawPair() {
    const box = document.querySelector('.focus-body .pn-in'), x = S.shown;
    if (!box) { pair = null; return; }
    if (box.firstChild && pair?.v === x.q.version) return;
    const q = x.q, src = { before: viewUrl(q.viewPort, q.before), after: viewUrl(q.viewPort, q.after) };
    const put = m => {
      if (!box.isConnected) return;
      if (pair?.id !== x.id) {
        const now = m.compare((which, from) => openPair(pair.src, which, from));
        pair = { id: x.id, now };
      }
      pair.v = q.version; pair.src = src;
      box.replaceChildren(pair.now.e);
      pair.now.show({ spot: q.spot, before: src.before || null, after: src.after || null });
    };
    if (PicNotes.now) put(PicNotes.now);
    else PicNotes.code().then(put).catch(() => { if (box.isConnected && !box.firstChild) box.innerHTML = '<p class="p-quiet">Before and after can’t be shown right now. Reload the page to try again.</p>'; });
  }
  function openPair(src, which, from) {
    if (typeof Talk === 'undefined') return;
    const both = ['before', 'after'].filter(w => src[w]).map(w => ({ a: '', id: decodeURIComponent(src[w].split('/').pop()), src: src[w], title: cap1(w), cap: true, on: 'note', which: w }));
    Talk.look(both, both.findIndex(p => p.which === which), from);
  }

  // ── transitions (Flow): only the titles that travel are named, and only at ≥ 1024 ──
  const FLY = new Set();
  const tname = id => wide() && FLY.has(id) ? `t-${cssId(id)}` : '';
  let chain = Promise.resolve();
  function nameFlying() {
    if (RM) return;
    for (const id of FLY) {
      const n = tname(id); if (!n) continue;
      const el = S.open === id ? $('ttl') : document.querySelector(`.qitem[data-id="${CSS.escape(id)}"] .qitem-title, .ledger-row[data-lid="${CSS.escape(id)}"] .what`);
      if (el) { el.style.viewTransitionName = n; el.style.viewTransitionClass = 'title'; }
    }
  }
  function transition(kind, update, dir = 0, fly = () => []) {
    const run = () => {
      // Left the Inbox while this waited (the hold after deciding, or a queued move): keep the state change,
      // never draw the Inbox over the screen the owner went to.
      if (!S.active) { update(); return Promise.resolve(); }
      if (!document.startViewTransition || document.hidden) { update(); render(); return Promise.resolve(); }
      const mine = ++vtSeq;
      ROOT.dataset.vt = kind; ROOT.dataset.dir = dir > 0 ? 'fwd' : dir < 0 ? 'back' : '';
      $('view').style.removeProperty('view-transition-name'); // a screen switch still finishing must not wrap the item
      FLY.clear(); fly().forEach(id => id && FLY.add(id)); nameFlying();
      const t = document.startViewTransition(() => { update(); if (S.active) render(); });
      t.ready.catch(() => {}); // interrupted by a screen switch: nothing went wrong
      return t.finished.catch(() => {}).finally(() => {
        if (vtSeq === mine) { delete ROOT.dataset.vt; delete ROOT.dataset.dir; }
        FLY.clear(); document.querySelectorAll('#ttl, .qitem-title, .ledger-row .what').forEach(e => { e.style.removeProperty('view-transition-name'); e.style.removeProperty('view-transition-class'); });
      });
    };
    chain = chain.then(run);
    return chain;
  }
  const focusTitle = () => { if (S.active) $('ttl')?.focus({ preventScroll: true }); };
  const toTop = () => { if (S.active) scrollTo({ top: 0 }); };
  function setHash(id) {
    const h = id ? `#/inbox/${encodeURIComponent(id)}` : '#/inbox';
    if (S.active && location.hash !== h) { ownHash = true; history.replaceState(null, '', h); ownHash = false; }
  }
  function go(d) {
    const L = list(); if (L.length < 2) return;
    const i = L.findIndex(x => x.id === S.open);
    const next = L[(i + d + L.length) % L.length].id;
    transition(d > 0 ? 'next' : 'prev', () => { dropGhost(next); S.stale = null; S.open = next; S.dock = 'ready'; S.note = S.kept?.get(next) || ''; S.choice = ''; setHash(next); toTop(); }, d, () => [next]).then(focusTitle);
  }
  function openItem(id) {
    if (id === S.open && id !== S.stale) return;
    const L = list();
    const i = L.findIndex(x => x.id === S.open), j = L.findIndex(x => x.id === id);
    transition('open', () => { dropGhost(id); S.stale = null; S.open = id; S.dock = 'ready'; S.note = S.kept.get(id) || ''; S.choice = ''; setHash(id); toTop(); }, j - i, () => [id]).then(focusTitle);
  }
  function dropGhost(next) { if (S.ghost && S.ghost.id !== next) S.ghost = null; }

  // ── toast ──
  let toastTimer;
  function showToast(text, { undo, retry, error } = {}) {
    const t = document.createElement('div');
    t.className = `toast ${error ? 'toast-error' : 'toast-success'}`; t.setAttribute('role', 'status');
    t.innerHTML = `<span class="tick">${I(error ? 'alert' : 'check')}</span><span class="toast-text">${esc(text)}</span>${undo ? '<button class="toast-action" data-act="toast-undo">Undo<span class="kbd">Z</span></button>' : ''}${retry ? '<button class="toast-action" data-act="toast-retry">Try again</button>' : ''}<span class="toast-life" aria-hidden="true"></span>`;
    const box = $('toasts'); box.innerHTML = ''; box.append(t);
    toastKit(t, () => closeToast());
    // The 6 s window waits while the pointer is on the toast or focus is in it (WCAG 2.2.1), then resumes.
    let left = 6000, started = Date.now();
    const life = t.querySelector('.toast-life');
    const run = () => { started = Date.now(); clearTimeout(toastTimer); toastTimer = setTimeout(() => closeToast(), left); if (life) life.style.animationPlayState = 'running'; };
    const hold = () => { clearTimeout(toastTimer); left = Math.max(1500, left - (Date.now() - started)); if (life) life.style.animationPlayState = 'paused'; };
    t.addEventListener('pointerenter', hold); t.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) hold(); });
    t.addEventListener('pointerleave', () => { if (!t.contains(document.activeElement)) run(); });
    t.addEventListener('focusout', e => { if (!t.contains(e.relatedTarget) && !t.matches(':hover')) run(); });
    run();
  }
  // Closing the toast ends the Undo window: the decision goes to Atelier now.
  function closeToast(now) {
    const box = $('toasts'), t = box.firstChild;
    clearTimeout(toastTimer);
    commit();
    if (!t) return;
    if (now || RM) { box.innerHTML = ''; return; }
    t.classList.add('is-leaving');
    setTimeout(() => { if (t.parentNode) t.remove(); }, tok('--dur-base') || 200);
  }

  // ── deciding: press → shown done in place (the hold) → the item goes, the next arrives (one transition) →
  // the toast with Undo. The action is sent when the toast closes (or you decide the next one, or leave). ──
  let last = null, deciding = false;
  async function decide(which) {
    // Answering the question about a note: the item, note and version are the ones it showed, whatever a refresh brought.
    const asking = S.dock === 'confirm';
    // Otherwise it is the item as drawn (S.shown), never the newer one a refresh put in the list: taking that approved
    // words the owner had not seen (5dte). Nothing is decided when the drawn item isn't the open one, or in the moment
    // after its words changed.
    const x = asking && S.asked?.id === S.open ? S.asked : S.shown;
    if (!x || x.id !== S.open || deciding || failedAt || !x.dock.send || (S.ghost && x.id === S.ghost.id)) return;
    if (S.changed?.id === x.id && Date.now() - S.changed.at < CHANGED_HOLD) return;
    if (S.came && Date.now() - S.came < CHANGED_HOLD) return; // it has just opened by itself: that press was meant for the notice
    // Its buttons land where Approve was: the second tap of a double tap is not an answer.
    if (asking && Date.now() - S.askedAt < 600) return;
    const note = asking ? S.note : $('note')?.value.trim() || '';
    S.note = note;
    closeToast(true); // the previous decision's window closes: it is sent now
    const d = x.dock;
    S.wrong = which === 'primary' && note && d.primaryDrops || '';
    if (S.wrong || (d.required && which === 'primary' && !d.primaryNoNote && !note && !(d.needsAnswer && S.choice !== '')) || (d.rejectNeedsNote && which === 'secondary' && !note)) {
      S.dock = 'invalid'; render(); $('note')?.focus(); return;
    }
    let sent = d.send(which, note, S.choice);
    if (noteFirst(sent, x.q.ask)) {
      if (!asking) { askFirst(x); return; }
      sent = { ...sent, confirmed: true };
    }
    deciding = true;
    // The item's version goes with the decision: the server refuses it if the item changed since it was drawn.
    const v = x.q.version, stamp = b => v === undefined ? b : { ...b, version: v };
    let body = Array.isArray(sent) ? sent.map(stamp) : stamp(sent), done = false;
    // A risky decision asks for Face ID here, from the tap; the button stays as it is meanwhile.
    S.faceErr = null;
    if ((Array.isArray(body) ? body : [body]).some(b => faceRisky(b, x.q.ask)) && faceOn()) {
      const btn = document.querySelector(`.dock [data-act="${which}"]`);
      document.querySelectorAll('.dock [data-act]').forEach(b => { b.disabled = true; });
      btn?.setAttribute('aria-busy', 'true');
      try { ({ body, done } = await faceFirst(body, x.q.ask)); }
      catch (e) {
        deciding = false;
        if (!S.active || S.open !== x.id) return;
        // The server knows this starts something and the page didn't: ask now, on the item as it is.
        if (e.code === 'note-first') { await refresh(true).catch(() => {}); if (S.active && S.open === x.id) { sync(); askFirst(list().find(y => y.id === x.id) || x); } return; }
        if (e.status === 409) S.choice = '';
        S.faceErr = { id: x.id, text: e.code === 'changed' || e.code === 'gone' ? (e.code === 'gone' ? e.message : 'This item changed since you opened it. Look at it again: nothing was done.') : e.message };
        S.dock = asking && e.status !== 409 ? 'confirm' : 'ready'; render();
        if (e.status === 409) refresh(true).catch(() => {}).then(() => { if (S.active && S.open === x.id) { sync(); redrawOpen(); renderChrome(); } });
        document.querySelector(`.dock [data-act="${which}"]`)?.focus();
        return;
      }
      if (!S.active || S.open !== x.id) { deciding = false; if (done) refresh().catch(() => {}); return; }
    }
    S.kept?.delete(x.id);
    S.which = which; S.dock = 'sent'; render();
    document.querySelector(`.qitem[data-id="${CSS.escape(x.id)}"]`)?.classList.add('is-done');
    await wait(tok('--dur-hold') || 560);
    const r = which === 'secondary' && d.alt || d;
    let next;
    await transition(list().length === 1 ? 'zero' : 'decide', () => {
      const L = list(), i = L.findIndex(y => y.id === x.id);
      S.hidden.set(x.id, { x, i, body, note, r, committed: done, project: x.project, needs: x.needs });
      S.ghost = null;
      S.items = S.items.filter(y => y.id !== x.id);
      S.decided.unshift({ what: r.log, project: x.project, age: 'now', id: x.id, committed: done });
      const L2 = list();
      S.open = (L2[i] || L2[0] || {}).id || null; S.dock = 'ready'; S.note = ''; S.which = ''; S.choice = '';
      next = L2.find(y => y.id === S.open);
      setHash(S.open);
      renderChrome();
      toTop();
    }, 1, () => [x.id]);
    deciding = false;
    // Left the Inbox during the hold: no Undo toast on another screen; the decision goes now, as leaving sends it.
    if (!S.active) { commit(); return; }
    // Already done at the tap (this PC had no passkey after all): nothing to undo.
    if (done) { refresh().catch(() => {}); showToast(next ? `${r.toast} Next: ${next.title}` : `${r.toast} That was the last one.`); focusTitle(); return; }
    last = x.id;
    showToast(next ? `${r.toast} Next: ${next.title}` : `${r.toast} That was the last one.`, { undo: true });
    focusTitle();
  }
  function undo() {
    if (!last || !S.hidden.has(last) || S.hidden.get(last).committed) return;
    const h = S.hidden.get(last); last = null;
    clearTimeout(toastTimer); $('toasts').innerHTML = '';
    transition('undo', () => {
      S.hidden.delete(h.x.id);
      S.items.splice(Math.min(h.i, S.items.length), 0, h.x);
      S.open = h.x.id; S.decided = S.decided.filter(dd => dd.id !== h.x.id); S.dock = 'ready'; S.note = h.note || ''; // the words come back with it
      setHash(h.x.id); renderChrome();
      toTop();
    }, -1, () => [h.x.id]).then(focusTitle);
  }
  // Send every decision whose Undo window has closed. A failure brings the item back with Try again.
  function commit(opts = {}) {
    for (const [k, h] of S.hidden) {
      if (h.committed || h.sending) continue;
      h.sending = true;
      if (k === last) last = null;
      // A decision may be several actions in order (adopting a charter draft: save, then approve).
      (Array.isArray(h.body) ? h.body.reduce((p, b) => p.then(() => post(b, { keepalive: !!opts.keepalive })), Promise.resolve()) : post(h.body, { keepalive: !!opts.keepalive })).then(() => {
        h.committed = true; h.sending = false;
        const dd = S.decided.find(e => e.id === k); if (dd) dd.committed = true;
        refresh().catch(() => {});
      }).catch(err => {
        h.sending = false; S.hidden.delete(k);
        S.decided = S.decided.filter(e => e.id !== k);
        // It changed since the owner saw it (or was decided elsewhere): nothing was done. Never resend what they saw;
        // fetch it again and open it as it is now (or the notice, if it's gone) to look at again.
        if (err.status === 409) {
          // What the owner typed stays, also if they've left the Inbox meanwhile; a picked option may mean another now.
          // Busy with the next one already: that stays on screen, and this one waits in the list with its note.
          if (S.active && S.open && S.open !== k && (deciding || S.note || S.choice !== '' || S.dock !== 'ready')) {
            S.kept.set(k, h.note || '');
            (opts.keepalive ? Promise.resolve() : refresh(true)).catch(() => {}).then(() => { renderChrome(); toast(`${err.message} It’s back in your Inbox: ${h.x.title}`, { error: true }); });
            return;
          }
          S.open = k; S.dock = 'ready'; S.note = h.note || ''; S.choice = '';
          if (S.active) setHash(k);
          (opts.keepalive ? Promise.resolve() : refresh(true)).catch(() => {}).then(() => {
            if (S.active && S.open === k && err.code === 'note-first') { sync(); renderChrome(); askFirst(list().find(y => y.id === k) || h.x); }
            else if (S.active && S.open === k) { sync(); if (err.code === 'changed') S.changed = { id: k, at: Date.now() }; render(true); renderChrome(); focusTitle(); showToast(err.message, { error: true }); }
            else if (!opts.keepalive) { renderChrome(); toast(`${err.message} It’s back in your Inbox: ${h.x.title}`, { error: true }); }
          });
          return;
        }
        S.kept.set(k, h.note || '');
        if (S.active) {
          S.items.splice(Math.min(h.i, S.items.length), 0, h.x);
          retryKey = k; retryBody = h;
          render(); renderChrome();
          showToast(/fetch|network|Failed/i.test(err.message) ? `Couldn’t reach Atelier. Nothing was sent: ${h.x.title}` : `That didn’t go through: ${err.message}`, { error: true, retry: true });
        } else if (!opts.keepalive) {
          // The owner has moved on to another screen: still say so, and the item waits in the Inbox again.
          renderChrome();
          toast(`${/fetch|network|Failed/i.test(err.message) ? 'Couldn’t reach Atelier. Nothing was sent' : 'That didn’t go through'}: ${h.x.title}. It’s back in your Inbox.`, { error: true });
          refresh().catch(() => {});
        }
      });
    }
  }
  let retryKey = null, retryBody = null;
  function retry() {
    if (!retryKey) return;
    const k = retryKey; retryKey = null;
    clearTimeout(toastTimer); $('toasts').innerHTML = '';
    S.open = k; S.dock = 'ready'; S.note = S.kept.get(k) || ''; S.choice = ''; render(); focusTitle();
  }

  document.addEventListener('click', e => {
    if (!S.active) return;
    const q = e.target.closest('.qitem[data-id]'), g = e.target.closest('[data-go]'), a = e.target.closest('[data-act]');
    if (q) { e.preventDefault(); openItem(q.dataset.id); return; }
    if (g) { go(Number(g.dataset.go)); return; }
    if (!a) return;
    const act = a.dataset.act;
    if (act === 'primary' || act === 'secondary') decide(act);
    if (act === 'each') decideEach();
    if (act === 'edit-note') editNote();
    if (act === 'toast-undo') undo();
    if (act === 'toast-retry') retry();
    if (act === 'show-all') { shownAll.add(a.dataset.for); const d = $(a.getAttribute('aria-controls')); a.remove(); d?.classList.remove('is-clamped'); d?.removeAttribute('hidden'); d?.focus({ preventScroll: true }); }
  });
  document.addEventListener('change', e => { if (S.active && e.target.name === 'ans') { S.choice = e.target.value; if (S.dock === 'invalid') { S.dock = 'ready'; render(); } } });
  document.addEventListener('input', e => { if (S.active && e.target.id === 'note') S.note = e.target.value; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('toasts').firstChild) { closeToast(); return; }
    if (!S.active) return;
    if (e.key === 'Escape' && S.dock === 'confirm' && document.activeElement?.closest('.dock-ask')) { editNote(); return; }
    const typing = ['TEXTAREA', 'INPUT', 'SELECT'].includes(document.activeElement?.tagName);
    if (typing && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && document.activeElement.id === 'note') { e.preventDefault(); decide(S.shown?.dock.noteSends || 'primary'); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && last && $('toasts').firstChild) { undo(); return; }
    if (k === 'j') go(1); if (k === 'k') go(-1);
  });
  // Leaving the page with a decision still in its window: send it on the way out.
  addEventListener('pagehide', () => commit({ keepalive: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden && pending()) { clearTimeout(toastTimer); $('toasts').innerHTML = ''; commit({ keepalive: true }); } });

  // ── live refresh: figures change in place; the item you are reading, its folds and the note you are typing stay ──
  function show(key, { refreshing } = {}) {
    const fresh = !S.active;
    S.active = true;
    const prevKeys = list().map(x => x.id).join('|'), prevOpen = S.open;
    if (state) sync();
    if (key && key !== S.open && (fresh || !refreshing)) { S.open = key; S.dock = 'ready'; S.note = S.kept?.get(key) || ''; S.choice = ''; }
    if (fresh || !refreshing) { render(true); return; }
    // The notice is up: leave it be, so it isn't redrawn or read out again every few seconds, until its item is there.
    if (S.stale && S.stale === S.open) { if (list().some(x => x.id === S.open)) arrived(); else patch(); return; }
    // A refresh while the owner reads: the open item, its folds and the note being typed stay as they are;
    // only the head and the queue (counts, rows, Working now) are redrawn, and only when they changed.
    const openStill = !!S.open && S.open === prevOpen && list().some(x => x.id === S.open);
    const same = prevKeys === list().map(x => x.id).join('|');
    // Its words changed, or it was decided elsewhere: drawn again at once, whatever the owner is doing, and said.
    const open = openStill && !deciding && S.shown?.id === S.open && list().find(x => x.id === S.open);
    if (open && (isNew(S.shown, open) || isGhost(open) !== S.gone)) { redrawOpen(); return; }
    const typing = document.activeElement?.id === 'note' || document.activeElement?.name === 'ans';
    const folded = !!document.querySelector('.focus details[open]');
    if (openStill && (same || typing || folded || S.dock !== 'ready')) { patch(); return; }
    keepPlace(render);
  }
  const swap = (sel, html) => { const el = document.querySelector(sel); if (!el) return; const n = document.createElement('div'); n.innerHTML = html; const next = n.firstElementChild; if (el.outerHTML !== next.outerHTML) el.replaceWith(next); return next; };
  // The open item drawn again under the owner: the page stays where it is, folds stay open, and the box they are writing
  // in stays the very same box, so the caret, the phone's keyboard and the mic carry on.
  function redrawOpen() {
    const field = document.querySelector('.focus > .dock > .field'), at = document.activeElement;
    const inside = !!at?.closest?.('.focus') && at.id !== 'note', picked = at?.name === 'ans';
    const words = d => d.querySelector('summary')?.textContent.trim();
    const folds = [...document.querySelectorAll('.focus-body details[open]')].map(words);
    // The line being read: the first one on screen that the new words still have stays where it is. keepPlace() alone
    // holds the top of the item, so a longer paragraph above would push the one being read down.
    const lines = () => [...document.querySelectorAll('.focus-body :is(p, li, h1, h2, h3, h4, pre, dd)')].map(el => ({ text: el.textContent.trim(), at: el.getBoundingClientRect() })).filter(l => l.text && l.at.height);
    const bar = parseFloat(getComputedStyle(ROOT).scrollPaddingTop) || 0;
    const reading = lines().filter(l => scrollY >= 4 && l.at.top >= bar && l.at.top < innerHeight);
    keepPlace(() => {
      if (!field) render(true);
      else {
        const box = document.createElement('div');
        box.innerHTML = S.last = draw();
        for (const s of ['.focus-head', '.focus-body']) document.querySelector(`.focus > ${s}`).replaceWith(box.querySelector(`.focus > ${s}`));
        drawPair();
        const dock = field.parentElement, next = box.querySelector('.focus > .dock'), theirs = next.querySelector(':scope > .field');
        if (!theirs) dock.replaceWith(next);
        else {
          const ta = field.querySelector('#note'), now = theirs.querySelector('#note'), kids = [...next.children], i = kids.indexOf(theirs);
          ta.placeholder = now.placeholder; ta.setAttribute('aria-label', now.getAttribute('aria-label'));
          ta.removeAttribute('aria-invalid'); ta.removeAttribute('aria-describedby'); field.querySelector('#noteErr')?.remove();
          dock.className = next.className;
          [...dock.children].forEach(c => { if (c !== field) c.remove(); });
          field.before(...kids.slice(0, i)); field.after(...kids.slice(i + 1));
        }
        patch();
      }
      document.querySelectorAll('.focus-body details').forEach(d => { if (folds.includes(words(d))) d.open = true; });
    });
    const now = reading.length ? lines() : [], held = reading.find(l => now.some(n => n.text === l.text));
    const by = held ? now.find(n => n.text === held.text).at.top - held.at.top : 0;
    if (Math.abs(by) > 0.5) scrollTo({ top: scrollY + by, behavior: 'instant' });
    // Focus that was on something redrawn: the same answer if it is still there, else the title, never a button.
    if (inside && !at.isConnected) (picked && document.querySelector('.focus input[name="ans"]:checked') || $('ttl'))?.focus({ preventScroll: true });
  }
  function patch() {
    keepPlace(() => {
      swap('#view .page-head', head());
      const q = document.querySelector('#view .queue'), top = q?.scrollTop || 0;
      const next = swap('#view .queue', queue());
      if (next) next.scrollTop = top;
    });
  }
  function leave() {
    if (!S.active) return;
    S.active = false; S.ghost = null; S.last = '';
    S.seek = null;
    if (S.stale) S.open = S.stale = null; // coming back to the Inbox is a fresh look, not the old link
    if ($('toasts').firstChild) closeToast(true); else commit();
  }
  const pending = () => [...S.hidden.values()].some(h => !h.committed);
  return {
    show, leave, pending,
    // An outcome split out of a batch is part of one decision: the batch leaves the counts once all of it has gone (F-20).
    hiddenItems: () => {
      const seen = new Set();
      return [...S.hidden.values()].filter(h => !h.committed || (state?.queue || []).some(x => x.key === (h.x.q?.from || h.x.id)))
        .filter(h => { const f = h.x.q?.from; if (!f) return true; if (seen.has(f) || S.items.some(x => x.q?.from === f)) return false; seen.add(f); return true; })
        .map(h => ({ project: h.project, needs: h.needs }));
    },
    localDecided: () => S.decided.filter(d => !d.committed || !(state?.decidedToday || []).length).length,
    // For the project page's "Needs you here": the same title and kind words as the Inbox, minus decisions in their Undo window.
    describe: q => { const x = item(q); return { title: x.title, kind: x.kind }; },
    isHidden: key => S.hidden.has(key),
    // A hash change the Inbox handles itself: its own address updates, or another item of the open Inbox.
    ownsHash: () => {
      if (ownHash) return true;
      if (!S.active || !/^#\/inbox(\/|$)/.test(location.hash)) return false;
      const k = decodeURIComponent(location.hash.split('/')[2] || '');
      if (k && list().some(x => x.id === k)) openItem(k);
      // A key that isn't waiting shows the notice (inboxPick); plain #/inbox from the notice opens the first item.
      else if (k ? k !== S.open : S.open && (S.stale || !list().some(x => x.id === S.open))) { S.stale = null; S.open = k || null; S.dock = 'ready'; S.note = ''; S.choice = ''; render(true); focusTitle(); }
      renderChrome();
      return true;
    },
  };
})();

// ---------- Face ID (passkeys; atelier/briefs/passkey-signin-contract.md, server in lib/passkeys.mjs) ----------
// The browser half of the owner's tested trial page (atelier/scripts/passkey-trial.html), against the dashboard's
// routes. Passkeys exist only at the https address `tailscale serve` gives the dashboard: on plain http the browser
// would refuse, so the page offers the code sign-in only. iOS wants the Face ID prompt to come straight from the tap,
// so a one-use challenge (2 minutes) is fetched ahead and kept fresh, and create()/get() is the tap's first await.
const b64u = buf => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pkCould = () => location.protocol === 'https:' && window.isSecureContext && !!window.PublicKeyCredential;
const PK_OFFLINE = 'Couldn’t reach Atelier. Check Tailscale is on, on this device and the PC, then try again.';
async function pkPost(step, body) {
  let r;
  try { r = await fetch(`/api/passkey/${step}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Atelier': '1' }, body: JSON.stringify(body || {}) }); }
  catch { throw new Error(PK_OFFLINE); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || `Atelier answered with an error (${r.status}). Try again.`), { status: r.status, code: j.code || '', signWith: j.signWith || null, retryAt: j.retryAt || '' });
  return j;
}
// Adding or removing a passkey, which the server refuses for want of Face ID (nothing done, `signWith` names what to
// sign): confirm and send the same request again with it. Removing is never covered by the grace window.
async function pkSigned(step, body) {
  try { return await pkPost(step, body); }
  catch (e) {
    if (!(e.status === 403 && e.signWith && FACE_AGAIN.has(e.code))) throw e;
    if (step !== 'remove' && graceOpen()) {
      try { return await pkPost(step, { ...body, useGrace: true }); }
      catch (again) { if (!(again.status === 403 && again.signWith && FACE_AGAIN.has(again.code))) throw again; e = again; }
    }
    if (!pkCould()) throw new Error('Face ID works only at the dashboard’s secure (https) address. Open that address on your phone to change this.');
    const faceId = await faceAssert(e.signWith, { action: e.signWith.action });
    return pkPost(step, faceId ? { ...body, faceId } : body);
  }
}
// Challenges kept ready per kind ('signin' | 'register'), dropped before they expire and never used twice.
const pkReady = {};
function pkWarm(kind) {
  const c = pkReady[kind];
  if (c && (c.wait || Date.now() - c.at < 90_000)) return c.wait || Promise.resolve(c.opts);
  const e = pkReady[kind] = { at: 0, opts: null };
  e.wait = pkPost('options', { kind }).then(o => { e.opts = o; e.at = Date.now(); return o; }, x => { delete pkReady[kind]; throw x; }).finally(() => { e.wait = null; });
  return e.wait;
}
async function pkTake(kind) {
  const c = pkReady[kind];
  const o = c && !c.wait && c.opts && Date.now() - c.at < 90_000 ? c.opts : await pkWarm(kind);
  delete pkReady[kind];
  return o;
}
// What the device itself said, in words. iOS says NotAllowedError both for "cancelled" and "timed out".
// kind 'approved' | 'sent': a decision's Face ID, saying that nothing was done.
function pkPhoneError(e, kind) {
  if (kind !== 'register' && kind !== 'signin') {
    switch (e && e.name) {
      case 'NotAllowedError': case 'AbortError': return `Face ID was cancelled, so nothing was ${kind}.`;
      case 'SecurityError': return `This address can’t use Face ID, so nothing was ${kind}. Open the dashboard at its secure (https) address.`;
      case 'NotSupportedError': return `This browser can’t use Face ID passkeys, so nothing was ${kind}. Use the phone you added Face ID on.`;
      default: return `Face ID didn’t work this time, so nothing was ${kind}. Try again.`;
    }
  }
  switch (e && e.name) {
    case 'NotAllowedError': return kind === 'register' ? 'Face ID was cancelled, so nothing was added.' : 'Face ID was cancelled. Tap Sign in with Face ID to try again, or use your code below.';
    case 'InvalidStateError': return 'This device already has Face ID for Atelier. Next time, sign in with it.';
    case 'SecurityError': return 'This address can’t use Face ID. Open the dashboard at its secure (https) address.';
    case 'NotSupportedError': return 'This browser can’t use Face ID passkeys. Sign in with your code instead.';
    case 'AbortError': return 'Face ID was interrupted. Try again.';
    default: return 'Face ID didn’t work this time. Try again, or sign in with your code.';
  }
}
// Face ID over one challenge (sign-in or a decision): get()'s reply as the server reads it, base64url.
async function pkGet(o, kind) {
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: {
      challenge: unb64u(o.challenge), rpId: o.rpId, userVerification: 'required', timeout: 120000,
      allowCredentials: o.credentialIds.map(id => ({ type: 'public-key', id: unb64u(id) })),
    } });
  } catch (e) { throw new Error(pkPhoneError(e, kind)); }
  const r = cred.response;
  return { challenge: o.challenge, credentialId: cred.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature) };
}
// Sign in with a passkey: true when this device now has a session.
async function pkSignIn() {
  const o = await pkTake('signin');
  if (!o.credentialIds?.length) throw new Error('No Face ID is set up for Atelier yet. Sign in with your code below, then add it in Settings > Devices.');
  await pkPost('signin', await pkGet(o, 'signin'));
  return true;
}

// ---------- Face ID on risky decisions (R-23 stage 3; the wire format is in lib/owner-signatures.mjs) ----------
// Gates, merges, the charter, criteria, plans and asks that run a command need the owner's Face ID over exactly that
// item at exactly the version they saw; plain answers, pace and dials don't. The server decides which (signedItem() in
// lib/dashboard.mjs) and names the item to sign (`signWith`) whenever it refuses an unsigned one, doing nothing.
// faceRisky() is the page's guess, used only to ask early and for the "add Face ID" note: where the guess is wrong,
// post() still signs whatever the server refuses, and faceFirst() treats a done reply as done.
const FACE_AGAIN = new Set(['needs-face-id', 'face-id-stale', 'face-id-other']);
const FACE_NUDGE = 'Add Face ID in Settings > Devices, so approvals like this need your phone.';
const FACE_HTTPS = 'Face ID works only at the dashboard’s secure (https) address. Open that address on your phone to decide this.';
const faceOn = () => !!state?.passkeys?.length; // this PC has a passkey, so the server wants Face ID on these
// The grace window (atelier/briefs/grace-window-wire.md; owner, 20 Dec: Face ID every approval is "annoying"): after a
// Face ID, this device's session needs none for a while. Every /api/action reply and the overview say until when
// (graceUntil, or null). The page only skips the prompt; the server still decides, so a stale guess just asks again.
// A few seconds' margin, so a window about to close asks now rather than after the Undo hold.
let graceUntilMs = 0, graceTimer = null;
const graceOpen = () => graceUntilMs - Date.now() > 3000;
function graceSaw(j) {
  // The window's length (Settings > Face ID) comes with the overview only; action replies leave it out.
  if (Number.isInteger(j?.graceMinutes)) graceMin = j.graceMinutes;
  if (!j || !('graceUntil' in j)) return;
  const was = graceOpen();
  graceUntilMs = j.graceUntil ? Date.parse(j.graceUntil) || 0 : 0;
  graceArm();
  if (was !== graceOpen()) graceRedraw();
}
// Settings > Devices says until when the window lasts: redraw it when the window closes, and at midnight when it ends
// tomorrow (a window can last 12 hours), so "until 02:10 tomorrow" becomes "until 02:10".
function graceArm() {
  clearTimeout(graceTimer);
  if (!graceOpen()) return;
  const now = Date.now(), midnight = new Date(now).setHours(24, 0, 0, 0);
  const at = Math.min(graceUntilMs - 2900, midnight < graceUntilMs ? midnight + 1000 : Infinity);
  graceTimer = setTimeout(() => { graceRedraw(); graceArm(); }, at - now);
}
function graceRedraw() {
  if (state && /^#\/settings(\?|$)/.test(location.hash) && !new URLSearchParams(location.hash.split('?')[1] || '').get('p') && !document.querySelector('#s-grace:focus')) Settings.show();
}
function faceRisky(b, ask) {
  switch (b && b.action) {
    case 'gate-approve': case 'gate-skip': case 'charter-approve': case 'criterion': case 'criteria-approve-all': case 'plan-approve': case 'agent-account': case 'agent-signin': return true;
    case 'gate-reopen': return b.verdict !== 'keep';
    case 'holdout': return b.verdict !== 'decline';
    case 'dial': return ['ownerGates', 'trust', 'autonomy'].includes(b.dial); // the server's POWER_DIALS
    case 'ask-answer': return !!ask && !ask.reply && !!(ask.run || (b.verdict === 'approve' && ask.plans?.length));
    case 'run-change-decide': return b.verdict === 'accept';
    default: return false;
  }
}
// "nothing was approved" for a yes, "nothing was sent" for a no or a reopen; a passkey is "added" or "removed".
const faceWord = b => b.action === 'passkey-add' ? 'added' : b.action === 'passkey-remove' ? 'removed' : (['gate-approve', 'charter-approve', 'criteria-approve-all', 'plan-approve'].includes(b.action) || (b.action === 'criterion' && ['accept', 'approve'].includes(b.verb)) || (['ask-answer', 'run-change-decide'].includes(b.action) && ['approve', 'accept'].includes(b.verdict))) ? 'approved' : 'sent';
// A one-use challenge over the item, then Face ID: the assertion to send with the action, or null when this PC has no
// passkey after all (the server then does it on the session and says so).
async function faceAssert(item, body) {
  let o;
  try { o = await pkPost('options', { kind: 'action', action: item.action, alias: item.alias, key: item.key, version: item.version }); }
  catch (e) { throw new Error(e.status === 400 && /https/.test(e.message) ? FACE_HTTPS : e.message === PK_OFFLINE ? `Couldn’t reach Atelier, so nothing was ${faceWord(body)}. Try again.` : e.message); }
  if (!o.credentialIds?.length) return null;
  return pkGet(o, faceWord(body));
}
// At the tap, for decisions that wait out an Undo window before they're sent: Face ID now, from the tap, not seconds
// later. The unsigned decision goes first: with a passkey on this PC the server always refuses it, changing nothing,
// and says exactly which item and version to sign, or that the item changed since it was drawn (409). Adopting the
// lead's charter draft (save, then approve) can't be asked that way before the save, so its approval is named here:
// the charter as saved, at the version the owner read.
// -> { body } (signed, or as it was) | { done: true } (no passkey after all: the server did it then). Throws plain words.
async function faceFirst(sent, ask) {
  const list = Array.isArray(sent) ? sent : [sent];
  const i = list.findIndex(b => faceRisky(b, ask));
  if (i < 0 || !faceOn()) return { body: sent };
  if (!pkCould()) throw new Error(FACE_HTTPS);
  let item;
  if (i > 0 && list[i].action === 'charter-approve') item = { action: 'charter-approve', alias: list[i].project, key: 'charter', version: list[i].version ?? null };
  else {
    let r, j;
    try { ({ r, j } = await postRaw(list[i])); } catch { throw new Error(`Couldn’t reach Atelier, so nothing was ${faceWord(list[i])}. Try again.`); }
    if (r.ok && !j.error) return { done: true };
    if (!(r.status === 403 && j.signWith && FACE_AGAIN.has(j.code))) throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status, code: j.code || '' });
    item = j.signWith;
    asDrawn(item, list[i]);
  }
  // This device's window is open: no Face ID at the tap. The decision waits out its Undo as usual and is then sent
  // asking for the window (useGrace), at the version that was drawn; post() asks for Face ID if it closed meanwhile.
  if (graceOpen()) {
    const out = list.map((b, k) => k === i ? { ...b, useGrace: true } : b);
    return { body: Array.isArray(sent) ? out : out[0] };
  }
  const faceId = await faceAssert(item, list[i]);
  if (!faceId) return { body: sent };
  const out = list.map((b, k) => k === i ? { ...b, faceId } : b);
  return { body: Array.isArray(sent) ? out : out[0] };
}
// Add a passkey for this device (needs a sign-in at most 10 minutes old; the server says so if not).
async function pkAdd(label) {
  const o = await pkTake('register');
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      challenge: unb64u(o.challenge), rp: { id: o.rpId, name: 'Atelier' },
      user: { id: unb64u(o.userId), name: 'Atelier', displayName: 'Atelier' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: (o.credentialIds || []).map(id => ({ type: 'public-key', id: unb64u(id) })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      attestation: 'none', timeout: 120000,
    } });
  } catch (e) { throw new Error(pkPhoneError(e, 'register')); }
  const r = cred.response;
  const key = typeof r.getPublicKey === 'function' ? r.getPublicKey() : null;
  if (!key) throw new Error('This browser made a passkey but won’t share it in a form Atelier reads. Try Safari on your iPhone.');
  return pkSigned('register', { challenge: o.challenge, credentialId: cred.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.getAuthenticatorData()), publicKey: b64u(key), label });
}

// ---------- sign in ----------
// The one screen without the shell: nothing else is readable before the token. It posts to /login as today
// (HttpOnly, SameSite=Strict cookie); fetch follows the server's redirect, so a wrong token keeps what you pasted.
// At the https address Face ID comes first, the code below it as the fallback; on http only the code.
function renderLogin() {
  document.body.classList.add('is-login');
  document.title = 'Sign in · Atelier';
  const pk = pkCould();
  document.body.innerHTML = `<main class="l-wrap" id="main"><form class="l-card" method="post" action="/login" novalidate>
    <span class="l-mark">${markN1(40)}</span>
    <h1>Sign in to Atelier</h1>
    ${pk ? `<div class="l-pk">
      <button class="btn btn-primary l-go" type="button" data-pk-signin>Sign in with Face ID</button>
      <p class="field-error" id="pk-err" role="alert" hidden></p>
    </div>
    <p class="l-or"><span>or use a code</span></p>` : ''}
    <p class="l-lede">On your PC, run <code>atelier open</code> in your own terminal and paste the key it shows. On a phone, use a 6-digit code from <b>Settings &gt; Devices &gt; Add a device</b> on a device that’s already signed in.</p>
    <div class="field">
      <label class="field-label" for="token">Code or access token</label>
      <input class="input" id="token" name="token" type="password" autocomplete="current-password" spellcheck="false" required aria-describedby="t-help"${pk ? '' : ' autofocus'}>
      <span class="field-help" id="t-help">It stays signed in until 30 days after you last use it, or 3 days if you only use it on the first day.</span>
    </div>
    <button class="btn ${pk ? 'btn-secondary' : 'btn-primary'} l-go" type="submit" data-code-go>${pk ? 'Sign in with code' : 'Sign in'}</button>
    <p class="l-note">Signed in here before? Sign in once more the same way: each device now has its own sign-in, which you can end from Settings.</p>
  </form></main>`;
  document.body.insertAdjacentHTML('afterbegin', `<svg xmlns="http://www.w3.org/2000/svg" style="display:none"><symbol id="i-alert" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON.alert}</symbol></svg>`);
  const f = document.querySelector('form'), inp = $('token'), b = f.querySelector('[data-code-go]'), goText = b.textContent;
  if (pk) loginFaceId(f);
  const fail = text => {
    let msg = f.querySelector('.field > .field-help, .field > .field-error');
    msg.className = 'field-error'; msg.id = 't-err'; msg.setAttribute('role', 'alert'); msg.innerHTML = `${I('alert')}<span>${text}</span>`;
    inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', 't-err'); inp.focus();
  };
  if (location.search.includes('login=failed')) { history.replaceState(null, '', '/' + location.hash); fail('That token didn’t match. Copy it again from <code>atelier open</code>.'); }
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (!inp.value.trim()) return fail('Paste the token first.');
    b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Signing in…';
    try {
      const r = await fetch('/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: inp.value.trim() }) });
      if (r.url.includes('login=failed')) throw new Error('wrong');
      // A reload, not location.replace: the address is often already /#/inbox, and a same-page hash change wouldn't load the app.
      history.replaceState(null, '', '/' + (location.hash || '#/inbox'));
      location.reload();
      return;
    } catch (err) {
      b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = goText;
      fail(err.message === 'wrong' ? 'That token didn’t match. Copy it again from <code>atelier open</code>.' : 'Couldn’t reach Atelier. Is it running on your PC?');
    }
  });
}
// The Face ID button on the sign-in card. The challenge is fetched on load (and again before it expires), so the
// tap goes straight to Face ID. If this address turns out to have no passkeys after all, the button goes quietly.
function loginFaceId(f) {
  const go = f.querySelector('[data-pk-signin]'), err = $('pk-err');
  const say = text => { err.hidden = !text; err.innerHTML = text ? `${I('alert')}<span>${esc(text)}</span>` : ''; };
  const warm = () => pkWarm('signin').catch(x => { if (x.status === 400 && /https/.test(x.message)) { f.querySelector('.l-pk')?.remove(); f.querySelector('.l-or')?.remove(); const g = f.querySelector('[data-code-go]'); g.className = 'btn btn-primary l-go'; g.textContent = 'Sign in'; } });
  warm();
  const timer = setInterval(() => { if (!go.isConnected) clearInterval(timer); else if (!go.disabled) warm(); }, 30_000);
  go.addEventListener('click', async () => {
    say('');
    go.disabled = true; go.setAttribute('aria-busy', 'true'); go.textContent = 'Waiting for Face ID…';
    try {
      await pkSignIn();
      go.textContent = 'Signing in…';
      history.replaceState(null, '', '/' + (location.hash || '#/inbox'));
      location.reload();
      return;
    } catch (x) {
      say(x.message);
      go.disabled = false; go.removeAttribute('aria-busy'); go.textContent = 'Sign in with Face ID';
      warm();
    }
  });
}

// =====================================================================================================
// The screens slices 2 and 3 rebuild, as they were, inside the shell. Their figures now come from the summary.
// =====================================================================================================

// ---------- Office: O1 Panorama (R-20, R-21; atelier/design/office-fresh o1 + of.js + desk.js) ----------
// A floor per project, busiest first, and a desk per agent from the server's team list (the same list the sidebar
// and the project page count). A project is one room: every desk a bay of one size, in the team's own order, so the
// room never reshuffles; a line of words only for desks with news (working, needs you, paused, just finished, or a
// task at the desk that isn't moving) and one quiet line for the rest. Each bay is someone at a desk in front of an
// N1 window: lit lilac while working, a hand up with the red flag when it needs you, evening sky and a sleeping cat
// while waiting, curtains when off, green with a tick once when it finishes. A refresh patches each desk in place
// (R7): the drawing cross-fades by CSS, nothing re-renders, scroll and focus stay.
const Office = (() => {
  // ── The desk drawing (desk.js): one scene, cropped. bay = window + someone at the desk + one desk object (the
  // rooms); wide = the whole corner with the role's furniture (the empty state). Anonymous but personable (R-15): no
  // face or name; character from posture, one accessory per role and the things around the desk. ──
  const ROLE = r => /lead/i.test(r) ? 'lead' : /design/i.test(r) ? 'designer' : /audit/i.test(r) ? 'auditor'
    : /review|writ/i.test(r) ? 'reviewer' : 'builder'; // five looks: writers read, every other maker builds
  const arch = 'M36 76V37a20 20 0 0 1 40 0V76z';
  const HAT = {
    designer: '<path class="dk-acc" d="M104.4 57a7.6 7.6 0 0 1 15.2 0z"/><circle class="dk-acc" cx="112" cy="48.6" r="1.9"/>',
    builder: '<path class="dk-acc-l" d="M103.6 59a8.4 8.4 0 0 1 16.8 0"/><rect class="dk-acc" x="101.8" y="57" width="3.6" height="6" rx="1.6"/><rect class="dk-acc" x="118.6" y="57" width="3.6" height="6" rx="1.6"/>',
    reviewer: '<circle class="dk-acc" cx="112" cy="49.2" r="3.3"/>',
    auditor: '<path class="dk-acc" d="M104.4 57.4a7.6 7.6 0 0 1 15.2 0z"/><path class="dk-acc-l" d="M118.5 57.4h5.5"/>',
    lead: '<path class="dk-acc" d="M104.6 65.6h14.8l-1.6 3h-11.6z"/><path class="dk-acc" d="M115 68l2.4 6h-3l-.8-6z"/>',
  };
  const ON_DESK = {
    designer: '<rect x="86" y="80" width="12" height="4" rx="1"/><path d="M89 80l6-9" class="dk-l"/>',
    builder: '<rect x="86.5" y="76" width="10" height="8" rx="1"/><path d="M86.5 79h10" class="dk-l"/>',
    reviewer: '<rect x="86" y="80.5" width="12" height="3.5" rx=".8"/><rect x="87" y="77" width="10" height="3.5" rx=".8"/><rect x="86.5" y="73.5" width="11" height="3.5" rx=".8"/>',
    auditor: '<rect x="87" y="72" width="9" height="12" rx="1"/><path d="M89 76h5M89 79h5" class="dk-l"/>',
    lead: '<circle cx="92" cy="77.5" r="4.5"/><path d="M88 77.5h8M92 73v9" class="dk-l"/><rect x="90.6" y="82" width="2.8" height="2" rx=".5"/>',
  };
  const ROOM = {
    designer: `<path class="dk-l" d="M168 100l9-46 9 46M177 54v46"/><rect class="dk-canvas" x="163" y="56" width="28" height="24" rx="1.5"/>
      <path class="dk-sketch" d="M168 75c4-8 8-12 11-6s6-2 8-8"/><path class="dk-l" d="M162 80h30"/>`,
    builder: `<rect x="154" y="86" width="20" height="14" rx="1.5"/><rect x="176" y="90" width="14" height="10" rx="1.5"/><rect x="159" y="74" width="12" height="12" rx="1.5"/>
      <path class="dk-l" d="M154 92h20M159 79h12"/><rect class="dk-board" x="156" y="40" width="34" height="24" rx="1.5"/>
      <path class="dk-l dk-tool" d="M163 46v12M160 46h6M180 45v13M177.5 45.5l2.5 3 2.5-3"/>`,
    reviewer: `<rect class="dk-board" x="154" y="42" width="38" height="58" rx="1.5"/><path class="dk-l" d="M154 62h38M154 82h38"/>
      <rect x="158" y="49" width="4" height="13"/><rect x="163" y="46" width="4" height="16"/><rect x="168" y="51" width="4" height="11"/><path d="M174 62l4-14 3.5 1-4 13z"/>
      <rect x="158" y="70" width="4" height="12"/><rect x="163" y="72" width="5" height="10"/><rect x="176" y="68" width="4" height="14"/><rect x="181" y="71" width="4" height="11"/>
      <rect x="160" y="90" width="9" height="10" rx="1"/><rect x="172" y="88" width="14" height="12" rx="1"/>`,
    auditor: `<circle class="dk-board" cx="172" cy="36" r="9"/><path class="dk-l dk-hand-m" d="M172 36v-6"/><path class="dk-l dk-hand-h" d="M172 36h4"/>
      <path class="dk-l" d="M164 100l8-22 8 22M172 78v22"/><rect x="164" y="64" width="22" height="7" rx="3.5" transform="rotate(-24 175 67.5)"/>`,
    lead: `<path class="dk-bunting" d="M30 14q46 12 92 0"/><path class="dk-flags" d="M38 16.2l3 6 3-5.2zM52 19.5l3 6 3-4.8zM66 21.3l3 5.8 3-5.8zM80 21.3l3 5.8 3-5.8zM94 19.6l3 5.8 3-6zM108 16.6l3 5.6 3-6.4z"/>
      <circle class="dk-board" cx="173" cy="74" r="12"/><path class="dk-l" d="M161 74h24M173 62v24M164 66q9 6 18 0M164 82q9-6 18 0M173 86v8M165 100h16l-2-6h-12z"/>`,
  };
  const scene = (r, crop, i = 0) => `<svg class="dk-svg" viewBox="${crop === 'wide' ? '0 4 200 116' : '28 8 120 112'}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false" style="--i:${i % 7}">
  <rect class="dk-floor" x="-40" y="100" width="280" height="30"/><circle class="dk-glow" cx="56" cy="48" r="50"/><polygon class="dk-patch" points="40,100 74,100 100,124 52,124"/>
  <g class="dk-room">${ROOM[r]}</g>
  <g class="dk-tree"><path class="dk-l" d="M17 100V70"/><path class="dk-leaf" d="M17 72c-9-2-12-10-9-16 6 2 9 8 9 16zM17 80c8-1 12-8 10-15-6 2-10 7-10 15zM17 64c-4-6-2-12 3-15 3 5 1 11-3 15z"/><path d="M10 100l2-12h10l2 12z"/></g>
  <path class="dk-wall-win" d="${arch}"/><path class="dk-pane" d="${arch}"/><path class="dk-pane-done" d="${arch}"/>
  <g class="dk-night"><path d="M70 26a5 5 0 1 0 4.4 7.4 4 4 0 1 1-4.4-7.4z"/><circle cx="44" cy="30" r="1.1"/><circle cx="69" cy="58" r=".9"/><circle cx="48" cy="56" r=".8"/></g>
  <path class="dk-bars" d="M56 17V76M36 48H76"/>
  <g class="dk-curtain"><path d="M36.5 76V37A19.5 19.5 0 0 1 54 17.6V76c-2-3-4-3-6 0-2-3-4-3-6 0-2-3-4-3-5.5 0z"/><path d="M75.5 76V37A19.5 19.5 0 0 0 58 17.6V76c2-3 4-3 6 0 2-3 4-3 6 0 2-3 4-3 5.5 0z"/><path class="dk-l" d="M42 22v52M48 18.5v55M64 18.5v55M70 22v52"/></g>
  <path class="dk-tick" d="M47 47l6 6 12-13"/>
  <g class="dk-spark"><path d="M32 22l1.4 3.6L37 27l-3.6 1.4L32 32l-1.4-3.6L27 27l3.6-1.4z"/><path d="M82 30l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z"/><path d="M78 12l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1z"/></g>
  <rect class="dk-sill" x="32" y="75.5" width="48" height="3.5" rx="1.75"/>
  <g class="dk-pot"><path d="M67 75.5l1-6h7l1 6z"/><path class="dk-leaf" d="M71.5 69.5c-4-1-6-5-4-8 3 1 4 4 4 8zM71.5 69.5c4-1 6-4 4.5-8-3 1-4.5 4-4.5 8z"/></g>
  <g class="dk-cat"><path d="M40 75.5c0-5 4-7.5 9-7.5s8 2.5 8 7.5z"/><path d="M53 70l1.4-3.4 1.8 3zM50 69.2l1.6-3.2 1.4 3.2z"/><path class="dk-l" d="M40.5 75c-3 0-4-2-2.6-3.4"/><path class="dk-z" d="M57.5 61.5h4l-4 4.5h4"/></g>
  <g class="dk-chair"><rect x="99" y="58" width="26" height="30" rx="6"/></g>
  <g class="dk-who">
    <g class="dk-body"><path d="M96 88c0-12.5 7-19 16-19s16 6.5 16 19z"/><circle cx="112" cy="58" r="7.5"/>${HAT[r]}
      <path class="dk-rim" d="M105.4 54.5a7.5 7.5 0 0 0 0 7M97.6 84c.4-6 2.2-10 5.4-12.4"/></g>
    <g class="dk-sip"><path class="dk-arm" d="M124 76l4-6"/><rect class="dk-mug-held" x="125.5" y="62" width="6" height="7" rx="1.2"/></g>
    <g class="dk-wave"><path class="dk-arm" d="M124 74l7-16"/><circle class="dk-handc" cx="131.6" cy="56.2" r="2.8"/><path class="dk-pole" d="M131.6 54V40"/><path class="dk-flag" d="M132 40.5l10 3.5-10 3.5z"/></g>
    <g class="dk-cheer"><path class="dk-arm" d="M100 74l-7-15M124 74l7-15"/><circle class="dk-handc" cx="92.6" cy="57.4" r="2.8"/><circle class="dk-handc" cx="131.4" cy="57.4" r="2.8"/></g>
  </g>
  <g class="dk-think"><circle cx="128" cy="47" r="1.5"/><circle cx="133" cy="47" r="1.5"/><circle cx="138" cy="47" r="1.5"/></g>
  <path class="dk-lid" d="M100 84l2-13h20l2 13z"/><path class="dk-lid-mark" d="M110 80v-3.4a2 2 0 0 1 4 0V80z"/>
  <rect class="dk-lid-shut" x="100" y="81.5" width="24" height="2.5" rx="1"/>
  <g class="dk-card"><path d="M104 84l3-9h10l3 9z"/><path class="dk-card-ii" d="M110 78.4v3M114 78.4v3"/></g>
  <g class="dk-mug"><rect x="130" y="77.5" width="6.5" height="6.5" rx="1.2"/><path class="dk-l" d="M136.5 79.2h1.4a1.6 1.6 0 0 1 0 3.2h-1.4"/></g>
  <g class="dk-steam"><path d="M131.6 75c-1.5-2 1.5-3 0-5"/><path d="M134.8 75c-1.5-2 1.5-3 0-5"/></g>
  <g class="dk-thing">${ON_DESK[r]}</g>
  <rect class="dk-desk" x="83" y="84" width="62" height="3.5" rx="1.75"/><rect class="dk-desk" x="87" y="87.5" width="2.6" height="12.5"/><rect class="dk-desk" x="138.4" y="87.5" width="2.6" height="12.5"/>
</svg>`;
  const defs = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>'
    + '<radialGradient id="dk-glow"><stop offset="0" style="stop-color:var(--active);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--active);stop-opacity:0"/></radialGradient>'
    + '<radialGradient id="dk-glow-done"><stop offset="0" style="stop-color:var(--done);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--done);stop-opacity:0"/></radialGradient>'
    + '<linearGradient id="dk-pane" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--active)"/><stop offset="1" style="stop-color:color-mix(in srgb, var(--active) 62%, var(--surface))"/></linearGradient>'
    + '</defs></svg>';

  // Only the design's words on a desk: Working, Needs you, Waiting, Off, and Done for a moment (S1 copy).
  const WORD = { active: 'Working', needs: 'Needs you', '': 'Waiting', off: 'Off', done: 'Done' };
  const ORDER = { needs: 0, active: 1, done: 2, '': 3, off: 4 };
  const HOLD = 2400; // the green window after a finish, then the light goes out
  const firstSeen = new Map(); // finished task id → when this page first showed it
  let sig = '', shown = new Map(), lines = new Map(), timer = null, io = null, ro = null;

  // A desk says its stage and when it last did something, as the task page does (F-3); tries live on the task page.
  // An audit's figure is its checks done; a task's gauge lights by stage, never by tries.
  const progText = p => !p || p[2] === 'try' ? '' : `${p[0]} of ${p[1]} ${p[2]}`;
  const meta = d => [d.k !== 'done' && d.stage !== undefined && STAGES[d.stage], progText(d.prog), d.ago].filter(Boolean).join(' · ');
  const dotOf = (k, word) => `<span class="dot${k && k !== 'off' ? ` dot-${k}` : ''}${k === 'active' && !failedAt ? ' is-live' : ''}" role="img" aria-label="${esc(word)}"></span>`;

  // One desk from one team entry. Every word is the server's or a fixed phrase; agent text goes through esc().
  function deskOf(p, x, keys) {
    const a = p.alias;
    const who = (x.kind === 'lead' ? 'lead' : x.reviewingFor ? 'reviewer' : x.who || x.role || 'agent').toLowerCase();
    let key = x.kind === 'lead' ? 'lead' : x.kind === 'auditor' ? 'auditor' : x.kind === 'reviewer' ? 'reviewer' : `r-${x.role || x.who}`;
    if (keys.has(key)) key += `-${x.id || keys.size}`;
    keys.add(key);
    const d = { key, id: x.id, role: x.kind === 'lead' ? 'Lead' : cap1(who), prop: ROLE(who), href: x.href || `#/p/${encodeURIComponent(a)}/overview`, k: '', what: x.id || x.held ? titleWords(x.what) : x.what || '', step: '', quiet: false, prog: null, ago: '' };
    const working = () => Object.assign(d, { k: 'active', step: x.quietMin ? `Quiet for ${x.quietMin} min, longer than usual` : x.step || 'Getting started', quiet: !!x.quietMin, stage: x.kind === 'reviewer' ? 3 : 1, ago: longAgo(x.lastAt) });
    if (x.kind === 'lead') {
      if (x.state === 'working') Object.assign(d, { k: 'active', step: `In the Claude app as “${a} lead”` });
      else if (x.state === 'duty') d.step = `In the Claude app as “${a} lead”`;
      else Object.assign(d, { k: 'off', what: 'The lead is off', step: 'Start it on the project page' });
    } else if (x.kind === 'auditor') {
      if (x.audit) Object.assign(d, { k: 'active', step: x.audit.quietMin ? `Quiet for ${x.audit.quietMin} min, longer than usual` : cap1(x.audit.stage || 'Getting ready'), quiet: !!x.audit.quietMin, prog: x.prog || null, ago: `${x.audit.startedMin} min in` });
      else d.step = p.lastAudit?.at ? `Last audit ${longAgo(p.lastAudit.at)}` : 'Audits start once there is something built to check';
    } else if (x.id) {
      d.task = true; // a task at the desk is news even while it isn't moving (stalled, waiting for the plan window)
      if (x.kind === 'reviewer') d.what = `Reviewing ${d.what}`;
      if (x.state === 'needs') Object.assign(d, { k: 'needs', step: 'It asked you something. Answer it on its page' });
      else if (x.state === 'stuck') d.step = 'Stalled. The lead decides what happens next';
      else if (x.state === 'paced') Object.assign(d, { step: pacedWords(x), stage: x.kind === 'reviewer' ? 3 : 1 });
      else working();
    } else if (x.kind === 'reviewer') {
      d.step = 'Checks every task before it ships';
    } else if (x.held) {
      // A paused or held task stays at its desk (F-11): what it is, and why it isn't moving.
      const why = reasonWords(x.held);
      d.step = x.held.status === 'paused' ? `${why === 'You stopped it' ? 'You stopped it' : 'Paused'}. ${why && why !== 'You stopped it' ? `${why}. ` : ''}The lead decides what happens next` : `${why || 'Waiting'}. It starts once that is done`;
      d.held = x.held.status === 'paused' ? 'Paused' : 'Waiting';
    } else {
      const f = x.finished;
      if (f && !firstSeen.has(f.id)) firstSeen.set(f.id, Date.now());
      if (f && Date.now() - firstSeen.get(f.id) < HOLD) Object.assign(d, { k: 'done', what: titleWords(f.title), step: 'Finished just now', stage: 4, ago: '' });
      else d.step = f ? `Finished “${titleWords(f.title)}”` : 'Starts when the lead hands it a task';
    }
    d.word = d.held || WORD[d.k];
    return d;
  }

  // News: a desk whose words get a line under the room. Everyone else is told by the picture and one shared line.
  const news = d => d.k === 'active' || d.k === 'needs' || d.k === 'done' || d.held === 'Paused' || !!d.task;
  const label = d => `${d.role}, ${d.word}. ${d.what}. ${d.step ? `${d.step}. ` : ''}${meta(d)}`.trim();
  const attrs = d => `data-key="${esc(d.key)}" data-k="${d.k}"${d.lit ? ' data-lit' : ''}${d.held ? ` data-held="${d.held.toLowerCase()}"` : ''}${d.quiet ? ' data-quiet' : ''}`;
  // the dot inside a desk is decoration: the link's label says the state, and a news line shouldn't add a pulse loop
  const st = d => `<span class="of-st"><span class="dot${d.k && d.k !== 'off' ? ` dot-${d.k}` : ''}" aria-hidden="true"></span><span class="w">${esc(d.word)}</span></span>`;
  const cap = d => `<b>${esc(d.role)}</b>${st(d)}`;
  // the stage as five small lights (R-16: readable at a glance like a gauge). Stage only, never tries (F-3)
  const gauge = d => d.stage === undefined ? '' : `<span class="of-gauge" role="img" aria-label="Stage ${d.stage + 1} of ${STAGES.length}, ${STAGES[d.stage]}">${STAGES.map((_, i) => `<i${i <= d.stage ? ' class="on"' : ''}></i>`).join('')}</span>`;
  const bay = d => `<a class="dk o1-bay" href="${esc(d.href)}" ${attrs(d)} aria-label="${esc(label(d))}"${news(d) ? ' tabindex="-1"' : ''}><span class="dk-scene">${scene(d.prop, 'bay', d.i)}</span><span class="o1-cap">${cap(d)}</span></a>`;
  // rows of equal length: 12 desks at most 5 a row = 4 + 4 + 4, never 5 + 5 + 2
  const bal = (k, max) => Math.ceil(k / Math.ceil(k / max));
  const restLine = (f, rest) => f.desks.every(d => d.k === 'off') ? 'Everyone is off. Start the lead on the project page and the team comes back in.'
    : (rest = rest.filter(d => d.k !== 'off')).length ? `${rest.length} at ${rest.length === 1 ? 'their desk' : 'their desks'}, ready for the lead’s next task` : '';
  const linesOf = f => {
    const nw = f.desks.filter(news).map((d, i) => [d, i]).sort((x, y) => ORDER[x[0].k] - ORDER[y[0].k] || x[1] - y[1]).map(x => x[0]);
    const rest = restLine(f, f.desks.filter(d => !news(d)));
    return `${nw.length ? `<ul class="o1-news">${nw.map(d => `<li><a class="o1-line" href="${esc(d.href)}" data-k="${d.k}"${d.held ? ` data-held="${d.held.toLowerCase()}"` : ''} aria-label="${esc(label(d))}">
      <span class="o1-who">${cap(d)}</span><span class="o1-what">${esc(d.what)}${d.step ? `<span class="o1-step">${esc(d.step)}</span>` : ''}</span><span class="o1-meta num">${gauge(d)}${esc([progText(d.prog), d.ago].filter(Boolean).join(' · '))}</span></a></li>`).join('')}</ul>` : ''}${rest ? `<p class="of-rest">${rest}</p>` : ''}`;
  };
  // Money in words (UX-11 C): the limit in red, "most of it used" from 80 %.
  const moneyLine = s => `${money(s.spentToday)} today${s.atLimit ? ', <span class="is-needs">at its limit</span>' : s.dayLimit && s.spentToday >= 0.8 * s.dayLimit ? ', most of it used' : ''}`;
  const needsSum = s => s.needsNow ? ` · <span class="is-needs">${s.needsNow} need${s.needsNow === 1 ? 's' : ''} you</span>` : '';
  const floorSum = f => f.quiet ? `Lead off · nothing running${f.s.waiting ? ` · ${f.s.waiting} waiting on you in the Inbox` : ''} · ${moneyLine(f.s)}`
    : `${f.s.working} working${f.s.paced ? ` · ${f.s.paced} waiting for your plan window` : ''}${needsSum(f.s)} · ${moneyLine(f.s)}`;

  // "Needs you" has one source, the summary's needsNow (F-14): a desk raises the red flag only for a decision in the
  // Inbox's "Needs you now". An agent's own question or screen request flags its desk; everything else (lead asks, gates, findings…) is
  // the lead's desk, so the flags on a floor add up to its count and the floors to the head.
  function flagNeeds(p, desks, s) {
    const own = state.queue.filter(q => q.project === p.alias && q.needs && !Inbox.isHidden(q.key));
    for (const d of desks) {
      if (d.k !== 'needs') continue;
      const a = askOf(d.id);
      if (a.needs) { own.splice(own.findIndex(q => q.kind === 'question' && q.id === d.id), 1); continue; }
      Object.assign(d, { k: '', word: WORD[''], step: a.step });
    }
    // a request for your screen belongs to the agent working on that task (the queue names the task by its title)
    for (const q of own.filter(q => q.kind === 'screen')) {
      const d = desks.find(d => d.id && d.k !== 'needs' && d.what.replace(/^Reviewing /, '') === titleWords(q.taskTitle));
      if (!d) continue;
      Object.assign(d, { k: 'needs', word: WORD.needs, href: '#/inbox', step: SCREEN_STEP });
      own.splice(own.indexOf(q), 1);
    }
    const lead = desks.find(d => d.key === 'lead');
    const n = Math.min(own.length, s.needsNow ?? own.length);
    // A lead at work with a decision waiting is both: its window stays lit, with the flag up, so the floor never looks idle.
    if (lead && n) { const lit = lead.k === 'active'; Object.assign(lead, { k: 'needs', lit, word: WORD.needs, href: '#/inbox', what: n === 1 ? titleWords(own[0].title) : `${n} decisions need you now`, step: `${n === 1 ? 'It’s in your Inbox' : 'They’re in your Inbox'}${lit ? '. The lead keeps working meanwhile' : ''}` }); }
  }

  // One project's desks, the same on the Office, the project page's Team list and the Projects strip.
  function teamOf(p, s) {
    const keys = new Set();
    const quiet = !p.lead?.running && !s.working && !s.paced && !s.needsNow;
    // the room keeps the team's own order, so a desk never moves when its state changes
    const desks = (p.team?.agents || []).map(x => deskOf(p, x, keys));
    flagNeeds(p, desks, s);
    // lead off and nothing running: the whole team is off for the day (curtains), not waiting on a lead who isn't there
    for (const d of desks) if (quiet && d.k === '' && !d.held && !d.task) Object.assign(d, { k: 'off', word: WORD.off });
    return { desks, quiet };
  }

  function model() {
    const C = counts();
    let i = 0;
    const floors = state.projects.filter(p => !p.error && p.team && !p.closed).map(p => {
      const s = C.projects[p.alias] || {};
      const { desks, quiet } = teamOf(p, s);
      for (const d of desks) d.i = i++;
      return { a: p.alias, s, desks, quiet };
    });
    floors.sort((x, y) => (+x.quiet - +y.quiet) || (y.s.working - x.s.working) || ((y.s.needsNow || 0) - (x.s.needsNow || 0)) || (+y.s.lead - +x.s.lead));
    // A project with its lead off and no one working gets no room, only its name in the line under the rooms.
    const off = byRecent(state.projects.filter(p => floors.some(f => f.quiet && f.a === p.alias))).map(p => p.alias);
    return { C, floors: floors.filter(f => !f.quiet), off };
  }

  const head = C => `<h1>Office</h1>${C ? `<span class="hf-sum num"><span data-count="working">${C.working}</span> working · ${C.paced ? `${C.paced} waiting for your plan window · ` : ''}<span${C.needsNow ? ' class="is-needs"' : ''}>${C.needsNow} need${C.needsNow === 1 ? 's' : ''} you</span> · ${C.onDuty} on duty</span>` : ''}<span class="end">${liveLine()}</span>`;

  const LEGEND = ['<b class="a">Window lit</b>, tea steaming: working', '<b>Light low</b>, a thought in the air: quiet a long while',
    '<b class="n">Hand up with a red flag</b>: needs you', '<b>Back-soon card</b>, light left on: paused', '<b>Tea in hand</b>, cat asleep on the sill: waiting',
    '<b>Curtains drawn</b>: off', '<b class="d">Window floods green</b>, arms up: just finished'];
  const floorHTML = f => `<header class="floor-head"><h2 id="fl-${esc(f.a)}"><a href="#/p/${esc(f.a)}/overview">${esc(f.a)}</a></h2><span class="floor-sum num" data-floor-sum>${floorSum(f)}</span></header>
      <div class="o1-body"><div class="o1-room" style="--dc:${bal(f.desks.length, 12)};--pc:${bal(f.desks.length, 5)}">${f.desks.map(bay).join('')}</div>
      <div class="o1-lines" data-lines>${linesOf(f)}</div></div>`;
  const offLine = off => off.length ? `<p class="of-off">Lead off: ${off.map(a => `<a class="link" href="#/p/${esc(a)}/overview">${esc(a)}</a>`).join(', ')}</p>` : '';
  const board = (floors, off) => `<div class="board of-board${failedAt ? ' is-stale' : ''}">
    ${floors.map(f => `<section class="floor of-floor" aria-labelledby="fl-${esc(f.a)}" data-floor="${esc(f.a)}">${floorHTML(f)}</section>`).join('')}
    ${offLine(off)}
    <ul class="of-legend" aria-label="How to read a desk">${LEGEND.map(t => `<li>${t}</li>`).join('')}</ul></div>`;

  const empty = () => `<div class="hf-empty office-empty"><span class="of-empty-art dk" data-k="off" aria-hidden="true"><span class="dk-scene">${scene('lead', 'wide')}</span></span><h2>No one is in yet.</h2><p>Start a project and its team moves in here: a room for the project, a desk for each agent.</p><a class="btn btn-primary" href="#/new">${I('plus')}New project</a></div>`;

  const idle = off => `<div class="hf-empty office-empty"><h2>No one is in right now.</h2><p>Every lead is off. Start one from its project page and its team moves in here.</p>${offLine(off)}</div>`;

  // PC (t652): how many whole bays fit across; a team that doesn't fit wraps into rows of equal length, and a room
  // that fits one row sits beside its words when they still get 400 px. Every room is the board's width, so this reads
  // one width and lays out nothing (floors off screen stay skipped). SLOT and PAD mirror office.css: a 120 px bay in a
  // 136 px slot, the room's 8 px padding and 1 px border each side. The phone keeps its own rows (--pc).
  function fit() {
    const b = $('view').querySelector('.of-board');
    if (!b || matchMedia('(max-width: 640px)').matches) return;
    const SLOT = 136, PAD = 18, LINES = 400, GAP = 24, W = b.clientWidth;
    const room = Math.max(1, Math.floor((W - PAD) / SLOT));
    b.querySelectorAll('.o1-room').forEach(r => {
      const n = r.childElementCount, cols = n <= room ? n : bal(n, room);
      if (r.style.getPropertyValue('--dc') !== String(cols)) r.style.setProperty('--dc', cols);
      r.parentElement.classList.toggle('is-beside', cols === n && W - (n * SLOT + PAD) - GAP >= LINES);
    });
  }
  // Build note: loops hold still for desks off screen and while the tab is hidden (office.css is-away, data-tab-hidden).
  const tabHidden = () => document.documentElement.toggleAttribute('data-tab-hidden', document.hidden);
  document.addEventListener('visibilitychange', tabHidden);
  function watch(view) {
    io?.disconnect(); ro?.disconnect();
    const b = view.querySelector('.of-board');
    if (!b) return;
    fit();
    ro = new ResizeObserver(fit); ro.observe(b);
    io = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('is-away', !e.isIntersecting)), { rootMargin: '120px 0px' });
    b.querySelectorAll('.dk').forEach(d => io.observe(d));
  }

  // Loading: two rooms' shape, counts hidden.
  function loading() {
    $('view').innerHTML = `<header class="hf-head">${head(null)}</header><div class="hf-body office"><div class="board of-board" aria-busy="true" aria-label="Loading the Office">${[5, 3].map(n => `<section class="of-floor"><span class="skeleton" style="width:160px;height:20px"></span>
      <div class="of-skel">${Array.from({ length: n }, () => '<span class="skeleton"></span>').join('')}</div></section>`).join('')}</div></div>`;
    sig = '';
  }

  function show() {
    const view = $('view');
    const { C, floors, off } = model();
    const next = floors.map(f => `${f.a}:${f.desks.map(d => d.key).join(',')}`).join('|') + `#${off.join(',')}`;
    const body = view.querySelector(':scope > .hf-body.office');
    const redraw = () => {
      if (body && next === sig && floors.length) patch(view, C, floors);
      else {
        sig = next;
        view.innerHTML = `<header class="hf-head" data-office-head>${head(C)}</header><div class="hf-body office">${defs}${floors.length ? board(floors, off) : off.length ? idle(off) : empty()}</div>`;
        shown = new Map(floors.flatMap(f => f.desks.map(d => [`${f.a}/${d.key}`, JSON.stringify({ ...d, i: 0 })])));
        lines = new Map(floors.map(f => [f.a, linesOf(f)]));
        watch(view);
      }
    };
    // Only the Office over itself keeps the place: coming from another screen there is none to keep.
    if (body) keepPlace(redraw); else redraw();
    // A green window holds for a moment, then the light goes out: look again when the first one is due.
    clearTimeout(timer);
    const due = floors.flatMap(f => f.desks).some(d => d.k === 'done');
    if (due) timer = setTimeout(() => { if (place() === 'office' && state) show(); }, HOLD + 50);
  }

  // Same floors and desks as on screen: change each desk's attributes (its drawing cross-fades by CSS) and caption, and
  // the floor's lines only when their words changed. The room itself never re-renders.
  function patch(view, C, floors) {
    const h = view.querySelector('[data-office-head]');
    const hh = head(C);
    if (h && h.dataset.html !== hh) { h.innerHTML = hh; h.dataset.html = hh; }
    view.querySelector('.of-board')?.classList.toggle('is-stale', !!failedAt);
    for (const f of floors) {
      const fl = view.querySelector(`[data-floor="${CSS.escape(f.a)}"]`);
      if (!fl) continue;
      const fs = fl.querySelector('[data-floor-sum]');
      if (fs && fs.innerHTML !== floorSum(f)) fs.innerHTML = floorSum(f);
      for (const d of f.desks) {
        const id = `${f.a}/${d.key}`, json = JSON.stringify({ ...d, i: 0 });
        if (shown.get(id) === json) continue;
        const was = JSON.parse(shown.get(id) || '{}');
        shown.set(id, json);
        const el = fl.querySelector(`.dk[data-key="${CSS.escape(d.key)}"]`);
        if (!el) continue;
        el.dataset.k = d.k;
        if (d.held) el.dataset.held = d.held.toLowerCase(); else delete el.dataset.held;
        el.toggleAttribute('data-quiet', d.quiet);
        el.setAttribute('aria-label', label(d));
        el.setAttribute('href', d.href);
        if (news(d)) el.setAttribute('tabindex', '-1'); else el.removeAttribute('tabindex');
        el.querySelector('.o1-cap').innerHTML = cap(d);
        if (was.k !== d.k || was.held !== d.held || was.what !== d.what) { el.classList.remove('is-changing'); void el.offsetWidth; el.classList.add('is-changing'); }
      }
      const ln = linesOf(f);
      if (lines.get(f.a) !== ln) { lines.set(f.a, ln); fl.querySelector('[data-lines]').innerHTML = ln; }
    }
  }

  // The project page's Team facts use the same desks, so a desk and its line there never disagree.
  const desks = p => teamOf(p, counts().projects[p.alias] || {}).desks;
  // Once the next screen has painted: the observers let go of the old desks (they come back with the next show()).
  function stop() { if (place() === 'office') return; io?.disconnect(); ro?.disconnect(); io = ro = null; clearTimeout(timer); }
  return { show, loading, desks, dotOf, stop };
})();

// Is a task's question a decision for you now (F-14)? Only if the Inbox has it under "Needs you now". Otherwise the lead
// answers first, or it waits in the Inbox for a quiet minute. Office, project page, Activity and task page all ask here.
function askOf(id) {
  const asks = (state?.queue || []).filter(q => q.kind === 'question' && q.id === id && !Inbox.isHidden(q.key));
  if (!state?.queue || asks.some(q => q.needs)) return { needs: true, step: 'It asked you something. Answer it on its page' };
  return { needs: false, step: asks.length ? 'It asked a question. It waits in your Inbox for when you have a minute' : 'It asked a question. The lead answers it first' };
}
// A request for your screen needs you too; the queue names its task by title, so the desk, card and page all match it here.
const SCREEN_STEP = 'It asks to open a window on your screen. It’s in your Inbox';
const screenAsk = title => (state?.queue || []).some(q => q.kind === 'screen' && q.needs && !Inbox.isHidden(q.key) && titleWords(q.taskTitle) === titleWords(title));
const etaText = e => e ? `likely ${e.low}–${e.high} min` : '';
const isBusy = s => s === 'working' || s === 'reviewing' || s === 'auditing';

// =====================================================================================================
// Projects (D6 design/screens2/projects.html; UX-6 A, UX-14 A, UX-11 C). One card per project in the sidebar's order:
// name, lead, the Office's window strip, what waits on you, then the project's Now sentence (the same words as its
// page) in the serif, and the phase, task counts and today's money in one quiet line. Figures are the one summary's.
// A refresh rewrites a card's insides only when its words changed, so focus, hover and scroll stay (R7).
// =====================================================================================================
const Projects = (() => {
  let shown = new Map(); // card id → the words on screen
  const needWord = n => `${n} need${n === 1 ? 's' : ''} you now`;
  // "working" is agents working (the summary's S.working), the same figure as the project page and the Office (F-7).
  // Who needs you is waitWords' needsNow alone (F-14): a task's status isn't that figure.
  const tasksLine = S => {
    const T = S.tasks || {};
    const parts = [[S.working, 'working'], [S.paced, 'waiting for your plan window'], [T.queued, 'queued'], [T.done, 'done']]
      .filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
    return parts.length ? parts.join(' · ') : 'No tasks yet';
  };
  const moneyWords = S => `${money(S.spentToday)} of ${money(S.dayLimit)} today${S.atLimit ? ', at its limit' : S.dayLimit && S.spentToday >= 0.8 * S.dayLimit ? ', most of it used' : ''}`;
  const waitWords = S => !S.waiting ? 'Nothing waits on you' : `${S.waiting} waiting${S.needsNow ? ` · ${needWord(S.needsNow)}` : ''}`;
  const waitHTML = S => !S.waiting ? waitWords(S) : `${S.waiting} waiting${S.needsNow ? ` · <span class="is-needs">${needWord(S.needsNow)}</span>` : ''}`;

  function model(p, C) {
    const S = C.projects[p.alias];
    const own = state.queue.filter(q => q.project === p.alias && !Inbox.isHidden(q.key));
    const [nowT] = Project.nowOf(p, S, own);
    const desks = Office.desks(p).map(d => d.k);
    return { p, S, now: nowT, desks: desks.length ? desks : ['off'], ph: Math.max(0, PHASES.indexOf(p.phase)) };
  }
  const label = ({ p, S, now, ph }) => `${p.alias}, lead ${S.lead ? 'on' : 'off'}. ${now} ${waitWords(S)}. Phase ${cap1(PHASES[ph])}${S.outcomes?.of ? `, ${S.outcomes.met} of ${S.outcomes.of} outcomes met` : ''}. ${tasksLine(S)}. ${moneyWords(S)}.`;
  const inner = m => {
    const { p, S, now, ph } = m;
    return `<span class="pj-top">
        <span class="pj-name${S.lead ? '' : ' is-off'}"><b>${esc(p.alias)}</b><span class="p-lead${S.lead ? '' : ' is-off'}"><span class="dot${S.lead ? ' dot-active' : ''}" aria-hidden="true"></span>${p.closed ? 'Closed' : S.lead ? 'Lead on' : 'Lead off'}</span></span>
        ${S.lead ? `<span class="strip" aria-hidden="true">${m.desks.map(k => `<i data-k="${k}"></i>`).join('')}</span>` : ''}
        ${S.waiting ? `<span class="pj-wait num">${waitHTML(S)}</span>` : ''}
      </span>
      ${S.lead || S.waiting ? `<span class="pj-now">${esc(now)}</span>` : ''}
      <span class="pj-foot num">
        <span class="pj-ph"><span class="pj-phase" aria-hidden="true">${PHASES.map((n, i) => `<i class="${i < ph ? 'past' : i === ph ? 'now' : ''}"></i>`).join('')}</span><span><b>${cap1(PHASES[ph])}</b>${S.outcomes?.of ? ` · ${S.outcomes.met} of ${S.outcomes.of} outcomes met` : ''}</span></span>
        <span>${tasksLine(S)}</span>
        <span class="pj-money${S.atLimit ? ' is-needs' : ''}">${moneyWords(S)}</span>
      </span>`;
  };
  // A project whose files couldn't be read keeps its card (the old list showed it too), with the reason.
  const broken = p => `<a class="pj" href="#/p/${esc(p.alias)}/overview" data-id="${esc(p.alias)}" aria-label="${esc(`${p.alias}. Couldn’t read this project: ${p.error}`)}"><span class="pj-top"><span class="pj-name"><b>${esc(p.alias)}</b></span></span><span class="pj-foot pj-err"><span>Couldn’t read this project: ${esc(p.error)}</span></span></a>`;
  const card = (p, C) => { if (p.error) return { id: p.alias, label: '', html: broken(p), whole: true }; const m = model(p, C); return { id: p.alias, label: label(m), html: inner(m) }; };

  const head = (C, n) => `<h1>Projects</h1>${C && n ? `<span class="hf-sum num">${n} project${n === 1 ? '' : 's'}${C.needsNow ? ` · <span class="is-needs">${needWord(C.needsNow)}</span>` : ''} · ${C.waiting} waiting</span>` : ''}${n || !C ? `${liveLine()}<span class="end"><a class="btn btn-secondary btn-sm pj-new" href="#/new">${I('plus')}New project</a></span>` : ''}`;
  const empty = () => `<div class="hf-empty"><h2>No projects yet.</h2><p>Describe what you want made, in a line or a whole brief. A lead reads it, drafts a charter, and asks for your OK in the Inbox.</p><a class="btn btn-primary" href="#/new">${I('plus')}New project</a></div>`;
  const frame = (h, body) => `<div class="scr pjs"><header class="hf-head" data-pj-head>${h}</header><div class="hf-body">${body}</div></div>`;

  function loading() {
    const sk = (w, h) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`;
    $('view').innerHTML = frame(head(null, 0), `<div class="pj-list" aria-busy="true" aria-label="Loading projects">${[0, 1, 2].map(() => `<span class="pj is-skeleton">${sk('30%', 20)}${sk('80%', 24)}${sk('60%', 14)}</span>`).join('')}</div>`);
  }
  function error() { $('view').innerHTML = frame(head(null, 0), loadError('Your projects')); }

  function show() {
    const C = counts(), view = $('view');
    const list = byRecent(state.projects).map(p => card(p, C));
    const ids = list.map(x => x.id).join('|');
    const root = view.querySelector(':scope > .pjs');
    const box = root?.querySelector('.pj-list:not([aria-busy])');
    const redraw = () => {
      if (root && box && box.dataset.ids === ids && ids) {
        const h = root.querySelector('[data-pj-head]'), hh = head(C, list.length);
        if (h.dataset.html !== hh) { h.innerHTML = hh; h.dataset.html = hh; }
        box.classList.toggle('is-stale', !!failedAt);
        for (const x of list) {
          const el = box.querySelector(`.pj[data-id="${CSS.escape(x.id)}"]`);
          if (!el || shown.get(x.id) === x.html) continue;
          shown.set(x.id, x.html);
          if (x.whole) { el.outerHTML = x.html; continue; }
          el.innerHTML = x.html; el.setAttribute('aria-label', x.label);
        }
        return;
      }
      view.innerHTML = frame(head(C, list.length), list.length
        ? `<div class="pj-list${failedAt ? ' is-stale' : ''}" data-ids="${esc(ids)}">${list.map(x => x.whole ? x.html : `<a class="pj" href="#/p/${esc(x.id)}/overview" data-id="${esc(x.id)}" aria-label="${esc(x.label)}">${x.html}</a>`).join('')}</div>`
        : empty());
      shown = new Map(list.map(x => [x.id, x.html]));
    };
    // Only the list over itself keeps the place.
    if (box) keepPlace(redraw); else redraw();
  }
  return { show, loading, error };
})();

// ---------- activity ----------
const EVENT_WORD = { 'passkey-recover': 'Lost phone removed', added: 'Task added', started: 'Started', iteration: 'Iteration', criteria: 'Criteria', suite: 'Full suite', 'review-started': 'Review started', reviewed: 'Reviewed', done: 'Finished', review: 'Ready for review', 'needs-you': 'Needs you', stalled: 'Stalled', failed: 'Failed', approved: 'Approved', answered: 'Answered', gate: 'Gate', 'gate-request': 'Gate requested', audit: 'Audit', 'audit-started': 'Audit started', 'finding-confirmed': 'You asked for a fix', 'finding-dismissed': "You said it's fine", 'finding-to-lead': 'Auditor → lead', 'finding-fixed': 'Lead fixed', 'criterion-draft': 'Criterion drafted', 'criterion-approve': 'Criterion approved', 'criterion-accept': 'Criterion accepted', 'criterion-reject': 'Criterion rejected', ruling: 'Ruling', message: 'Message', requested: 'Request', 'test-touch': 'Tests changed', 'owner-review': 'Needs your judgement', trust: 'Gating', reporting: 'Reporting', autonomy: 'Shipping', lead: 'Lead', charter: 'Charter', demoted: 'Trust tightened', ownership: 'Out-of-bounds edit reverted', paced: 'Paused for plan limits', queued: 'Queued', project: 'Project', 'budget-warn': 'Heads up', 'budget-day': 'Today’s budget is used up', budget: 'Budget', pace: 'Plan limits', overrule: 'Your call', ownerGates: 'Your approvals', 'run-change': 'How tasks run', 'run-change-decided': 'Your answer' };

// Every event as one plain sentence (F-15): `w` its short name, `text` the rest, `raw` the event's own words when they
// held anything technical (command output, paths, hashes, CLI hints, codes), for a closed Details control. The event
// text is written for the lead (lib/asks.mjs, the runner); this is where it becomes the owner's words.
const TECH_TAIL = /\s*(?:\bOutput:|\(full output\b|\(details:|\bExtend with:|\bTraceback\b|\bfatal:|\berror:)/i;
// Paths, file names, hashes, links, inline code and CLI hints go; `codes` also takes bare codes (AC-7, F-14) out of
// free text. Task titles keep mid-sentence codes (plainTitle takes the leading and bracketed ones, F-18).
const FILE_EXT = 'mjs|js|ts|tsx|py|ps1|sh|md|json|jsonl|css|html|rs|toml|yaml|yml|wav|mp3|png|jpg|webm|log|txt|exe|dll';
// A path needs more than one slash-joined pair of words to be one: "A/B", "and/or" and "3/4" are plain words.
const NOT_PATH = '(?<![\\w.@*-])(?!(?:A\\/B|Yes\\/No|and\\/or|\\d[\\d.]*\\/\\d[\\d.]*)(?![\\w\\/]))';
const TECH_WORD = `(?:\`[^\`]*\`|[A-Za-z]:\\\\|${NOT_PATH}(?:\\\\\\\\\\?\\\\|~\\/|\\.{1,2}\\/)?(?:[\\w.@*-]+[\\\\/])+|[\\w-]+\\.(?:${FILE_EXT})\\b|(?=[0-9a-f]*\\d)[0-9a-f]{7,40}\\b)`;
// The little word in front of something removed goes with it, and only then ("is in;" stays).
const LEAD_IN = new RegExp(`(?:[;,]\\s*)?\\bsee\\s+(?=${TECH_WORD})|\\b(?:in|on|to|for|from|of|at|into)\\s+(?=${TECH_WORD})`, 'gi');
const PATH_RE = new RegExp(`${NOT_PATH}(?:\\\\\\\\\\?\\\\|~\\/|\\.{1,2}\\/)?(?:[\\w.@*-]+[\\\\/])+[\\w.@*-]*`, 'g');
const CODEY = /::|\b[a-z]+_[a-z_]+\b|\b[a-z]+[A-Z]\w*\b|\w\(\)/;
const DANGLING = /\b(?:in|on|to|for|from|of|at|into|with|and|or|the|a|an|see)$|[,;:'’(]$/i;
const unpath = (s, codes) => {
  let t = String(s || '').replace(CODES_IN_BRACKETS, '').replace(LEAD_IN, '').replace(/`[^`]*`/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(['"])atelier [^'"]*\1|\batelier (?:verify|extend|audit|asks|request|msg|run|approve)\b[^.;,)]*/g, '')
    .replace(/[A-Za-z]:\\[^\s,;)"']*/g, '').replace(/\*\.\w+/g, '')
    .replace(PATH_RE, '')
    .replace(new RegExp(`\\b[\\w-]+\\.(?:${FILE_EXT})(?:::\\w+|:\\d+)?\\b`, 'gi'), '')
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, '')
    .replace(/\s--[\w-]+/g, '')
    .replace(/\[[\w-]+\]\s*/g, '')
    .replace(CODES_IN_BRACKETS, '');
  if (codes) t = t.replace(/\b[A-Z]{1,3}\d?-\d+[a-z]?\b(?:'s)?:?\s*/g, '').replace(/\b(?=[a-z]*\d)[a-z0-9]{4}'s\b/g, 'the task’s');
  return t.replace(/\(\s*[,;\s]*\)/g, '').replace(/\s*\((?:of|on|in|for|from)\)/g, '').replace(/(?:\s*,){2,}/g, ',').replace(/''|""/g, '').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s{2,}/g, ' ')
    .trim().replace(/^[,;:\-–—·]\s*/, '').replace(/\s*[,;:\-–—·(]$/, '');
};
const scrub = s => {
  let t = String(s || '');
  const cut = t.search(TECH_TAIL);
  return unpath(cut >= 0 ? t.slice(0, cut) : t, true);
};
// A title in plain words (F-18): also no file names or task ids ("(e8jp: pauses…)" → "(pauses…)").
const ID = '(?=[0-9]*[a-z])(?=[a-z]*\\d)[a-z0-9]{4}';
const titleWords = s => /^Request:[\s\S]*…$/.test(String(s || '')) ? requestWords(s) : dropIds(cap1(unpath(plainTitle(s).replace(/\((?=[a-z]*\d)[a-z0-9]{4}(?:[:,]\s*|\s+(?=\w))/g, '(')
  .replace(new RegExp(`\\btask ${ID}\\b`, 'g'), 'task').replace(new RegExp(`\\b(for|on|after|from|with|of) ${ID}\\b`, 'g'), '$1 the task')
  .replace(new RegExp(`\\b([A-Za-z]+) ${ID}:`, 'g'), '$1 the task:')).replace(/\s{2,}/g, ' ').trim())) || plainTitle(s);
// A request's title is the first 80 or so characters of an agent's message, cut mid-word (C-1). Keep the whole words
// before the cut, and before any path, code or bracket or quote the cut left open; too little left says what it is.
const TECH_AT = new RegExp(TECH_WORD);
const requestWords = s => {
  let t = String(s).replace(/^Request:\s*/, '').replace(/\s*\S*…$/, '');
  const at = t.search(TECH_AT);
  if (at >= 0) t = t.slice(0, at);
  for (const [o, c] of [['(', ')'], ['[', ']'], ['“', '”'], ['‘', '’']]) if (t.lastIndexOf(o) > t.lastIndexOf(c)) t = t.slice(0, t.lastIndexOf(o));
  if ((t.match(/"/g) || []).length % 2) t = t.slice(0, t.lastIndexOf('"'));
  const opens = [...t.matchAll(/(?<!\w)'/g)].length, shut = [...t.matchAll(/'(?!\w)/g)].length;
  if (opens > shut) t = t.slice(0, t.search(/(?<!\w)'[^']*$/));
  t = trimTail(titleWords(t));
  return (t.match(/[A-Za-z]{2,}/g) || []).length < 3 ? 'A request from the team' : `Request: ${t}${/[.!?]$/.test(t) ? '' : '…'}`;
};
// No loose word or mark at the end of a cut line ("…from the", "…under (").
const trimTail = t => {
  for (let before = ''; before !== t;) { before = t; t = t.replace(/[\s,;:'’(=·–—\/-]+$/, '').replace(/\s*\b(?:in|on|to|for|from|of|at|into|with|and|or|the|a|an|see|by|is|are|was|but|so|because|under|than)$/i, ''); }
  return t;
};
// Some event writers keep only the first N characters of what was said (lib/asks.mjs, messages.mjs, bin/atelier.mjs):
// a line that long was cut, so it ends at its last whole sentence, or else on a whole word and "…" (C-1).
const EVENT_CAP = { ask: 120, answered: 120, message: 100, requested: 100, gate: 160, 'gate-request': 160, 'ask-answered': 300, 'owner-note': 300, 'checklist-judged': 300 };
const wholeCut = (s, cap) => {
  const r = String(s || '').trim();
  if (!cap || r.length < cap - 8 ||/[.!?…"”)]$/.test(r)) return r;
  const t = r.replace(/\s*\S*$/, ''), end = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '));
  return end > t.length / 2 ? t.slice(0, end + 1) : `${trimTail(t)}…`;
};
// Task ids out of a sentence: any four characters mixing letters and digits, or an all-letter id this dashboard knows.
// Words of that shape that aren't ids (40px, a11y, h264) stay.
const NOT_ID = /^(?:a11y|i18n|l10n|utf8|sha1|sha2|md5s|ipv4|ipv6|gpt3|gpt4|h264|h265|x264|x265|av01|vp09|mp3s|mp4s|win7|win8|py38|py39|\d+(?:px|ms|am|pm|gb|mb|kb|th|st|nd|rd|k|m|s|x|h|d|p))$/;
let idMemo = { of: null, ids: new Set() };
const isTaskId = w => {
  const l = w.toLowerCase();
  if (w !== l && w !== cap1(l)) return false;
  if (idMemo.of !== state?.projects) idMemo = { of: state?.projects, ids: new Set((state?.projects || []).flatMap(p => (p.tasks || []).map(t => t.id))) };
  return idMemo.ids.has(l) || (!NOT_ID.test(l) && ID_ONLY.test(l));
};
const ID_ONLY = new RegExp(`^${ID}$`);
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countOf = n => NUM[n] || String(n);
const [ID_W, ID_B, ID_E] = ['[A-Za-z0-9]{4}', '(?<![\\w./\\\\-])', '(?![\\w/\\\\-]|\\.\\w)'];
const ID_STEPS = [
  // "request 8ut8" → "a request", "requests 8ut8, jpz4" → "two requests", "task ab12" → "the task"
  [new RegExp(`${ID_B}(the |this |that )?(requests?|tasks?) (${ID_W}(?:(?:,\\s*|\\s+and\\s+)${ID_W})*)${ID_E}`, 'gi'), (all, det, word, list) => {
    const ids = list.split(/,\s*|\s+and\s+/), base = word.toLowerCase().replace(/s$/, '');
    if (!ids.every(isTaskId)) return all;
    return ids.length > 1 ? `${countOf(ids.length)} ${base}s` : `${det || (base === 'request' ? 'a ' : 'the ')}${base}`;
  }],
  // "(ab12)" says nothing once it's gone
  [new RegExp(`\\s*\\((${ID_W})\\)${ID_E}`, 'g'), (all, w) => isTaskId(w) ? '' : all],
  // "7dj9 and c8pn" → "two tasks"
  [new RegExp(`${ID_B}${ID_W}(?:(?:, ${ID_W})*,? and ${ID_W}|(?:, ${ID_W})+)${ID_E}`, 'g'), list => { const ids = list.split(/,? and |, /); return ids.every(isTaskId) ? `${countOf(ids.length)} tasks` : list; }],
  // "every xfpa runner" → "every runner", unless the next word is a verb or joins ("the xfpa is…" falls through to "the task is…")
  [new RegExp(`\\b(the|this|that|every|each|all|a|an) (${ID_W})(?:['’]s)?(?= (?!is\\b|was\\b|has\\b|had\\b|are\\b|were\\b|can\\b|will\\b|needs?\\b|and\\b|or\\b|to\\b|in\\b|on\\b|at\\b)[a-z])`, 'g'), (all, det, w) => isTaskId(w) ? det : all],
  [new RegExp(`${ID_B}(${ID_W})['’]s\\b`, 'g'), (all, w) => isTaskId(w) ? `${nameId(w)}’s` : all],
  [new RegExp(`^(${ID_W})[:,]\\s+`), (all, w) => isTaskId(w) ? '' : all],
  [new RegExp(`^(${ID_W})${ID_E}`), (all, w) => isTaskId(w) ? nameId(w, 'this ') : all],
  [new RegExp(`${ID_B}(the |this |that )?(${ID_W})${ID_E}`, 'g'), (all, det, w) => isTaskId(w) ? nameId(w, det) : all],
];
// The first id a sentence names is "the task"; a different one is "another task", never "merge the task into the task".
let idFirst = '';
const nameId = (w, det) => { const l = w.toLowerCase(); idFirst ||= l; return idFirst === l ? `${det || 'the '}task` : 'another task'; };
const dropIds = text => { idFirst = ''; return cap1(ID_STEPS.reduce((t, [re, fn]) => t.replace(re, fn), String(text || '')).replace(/(?<!\b(?:e\.g|i\.e|eg|ie|vs|incl|approx|cf|esp|resp|etc))([.!?] )the task/gi, '$1The task').replace(/\s{2,}/g, ' ').trim()); };
// An outcome's own words for its code, from its project (or any project when the event's isn't known).
const critText = (alias, id) => {
  for (const p of (state?.projects || []).filter(p => !alias || p.alias === alias)) {
    const c = (p.criteria || []).find(c => c.id === id);
    if (c?.statement) return c.statement;
  }
  return '';
};
// Kinds whose own words add nothing the sentence doesn't say (or only a hint for the lead): no Details, so the feed
// isn't a column of Details controls.
const NO_DETAILS = new Set(['iteration', 'pushed', 'gate', 'gate-request', 'criteria-request', 'audit-started', 'ownership', 'queued', 'review', 'paused', 'paced',
  'criterion-approve', 'criterion-accept', 'criterion-reject', 'criterion-draft', 'criterion-team', 'criterion-retire', 'owner-review', 'finding-confirmed', 'finding-dismissed', 'finding-to-lead']);
const eventSay = (e, alias = e.project) => { const s = eventWords(e, alias), plain = { ...s, w: dropIds(s.w), text: s.text && dropIds(s.text), task: s.task && dropIds(s.task) }; return NO_DETAILS.has(e.type) ? { ...plain, raw: '' } : plain; };
function eventWords(e, alias) {
  // Activity events carry their task's title (null for none); a project's or task's own events are looked up
  // (an approved checklist's event from before R-31 ends with a target date: never shown)
  const m = e.type === 'checklist-approved' ? String(e.msg || '').replace(/ by \d{4}-\d\d-\d\d\b/, '') : String(e.msg || ''), task = (e.task !== undefined ? e.task : (state?.projects || []).flatMap(p => p.tasks || []).find(t => t.id === e.id)?.title) || '';
  // `task` is the event's task in plain words: Activity shows it under the line, a project's Recent after it
  // a request's title is the first words of an agent's message, cut off: it gets a plain name instead
  const S = (w, text = '', raw = '') => ({ w, text: plainTitle(text), raw: raw && raw !== text ? raw : '', task: !task ? '' : /^Request\b.*…$/s.test(task) ? 'A request from the team' : titleWords(task) });
  // a line the event log cut off mid-sentence says so
  const auto = (w, s = m) => { const t = scrub(s === m ? s : wholeCut(s, EVENT_CAP[e.type])).replace(/\bby (?:the )?owner\b/g, 'by you'), cut = DANGLING.test(t) ? `${t}…` : t; return S(w, cut, t !== s.trim() ? m : ''); };
  const was = ph => /s$/.test(ph) ? 'were' : 'was';
  // a four-letter name is a task id unless it's a real role ("lead", or a role some task has)
  const role = r => /^[a-z0-9]{4}$/.test(r) && r !== 'lead' && !(state?.projects || []).some(p => (p.tasks || []).some(t => t.role === r)) ? 'another agent' : `the ${r}`;
  // Agent-to-agent text is written for agents: when stripping it would leave a broken sentence, or it holds code, say
  // what happened in plain words and keep the original under Details.
  const agentSay = (w, plain, s) => { s = wholeCut(s, EVENT_CAP[e.type]); const t = scrub(s); return t !== s.replace(/\s+/g, ' ').trim() || CODEY.test(s) || /\biter\d+\b|\b\d{4,}\b/.test(s) || DANGLING.test(t) ? S(plain, '', m) : S(w, t); };
  let x;
  switch (e.type) {
    case 'ask-answered': {
      x = m.match(/^\S+\s+"([^"]*)"\s+([A-Z]+)/);
      if (!x) return auto('You answered:');
      const ran = m.match(/\bran:\s*(OK|FAILED)/);
      const w = ran ? (ran[1] === 'OK' ? 'A command you approved ran fine:' : 'A command you approved failed:')
        : x[2] === 'APPROVED' ? 'You approved:' : /REJECT|DECLIN/.test(x[2]) ? 'You said no to:' : 'You answered:';
      return S(w, scrub(x[1]) || x[1], m);
    }
    case 'ask':
      if ((x = m.match(/^\S+\s+\[(\w+)\]\s*([\s\S]*)$/))) return auto({ approval: 'The lead asks your OK:', question: 'The lead asks you:', feedback: 'The lead asks what you think:', update: 'The lead told you:' }[x[1]] || 'The lead wrote to you:', x[2]);
      if ((x = m.match(/^\S+\s+lead replied:\s*([\s\S]*)$/))) return auto('The lead replied:', x[1]);
      return auto('The lead wrote to you:');
    case 'criterion-approve': case 'criterion-accept': case 'criterion-reject': case 'criterion-draft': case 'criterion-team': case 'criterion-retire': {
      x = m.match(/^([A-Z]+-\d+)\s*(?::\s*([\s\S]*))?/);
      const text = (x && (x[2] && !/^-?$/.test(x[2].trim()) ? x[2] : critText(alias, x[1]))) || 'an outcome';
      return S({ 'criterion-approve': 'You approved:', 'criterion-accept': 'You accepted:', 'criterion-reject': 'You rejected:', 'criterion-draft': 'Outcome drafted:', 'criterion-team': 'Team check set:', 'criterion-retire': 'Retired:' }[e.type], scrub(text) || text, m);
    }
    case 'owner-review':
      x = m.match(/^([A-Z]+-\d+) needs your judgement:\s*([\s\S]*?)(?:\s*\(task \w+\))?$/);
      return x ? S('Needs your judgement:', scrub(x[2]) || critText(alias, x[1]), m) : auto('Needs your judgement:');
    case 'finding-confirmed': case 'finding-dismissed': case 'finding-to-lead': case 'finding-fixed': {
      const w = { 'finding-confirmed': 'You asked for a fix:', 'finding-dismissed': 'You said it’s fine:', 'finding-to-lead': 'The auditor sent the lead a problem:', 'finding-fixed': 'Fixed:' }[e.type];
      const head = m.replace(/^[A-Z]+-\d+:?\s*/, '').replace(/^owner (?:wants this fixed|says this is fine):\s*/, '').replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*$/, '');
      return S(w, scrub(head) || 'a problem the auditor found', m);
    }
    case 'picture-note-closed': return S('You closed your note on a picture');
    case 'ruling': return auto('New ruling:', m.replace(/^[A-Z]+-\d+:\s*/, '').replace(/^Correction to [A-Z]+-\d+:\s*/, 'Correction: '));
    case 'gate':
      if ((x = m.match(/^(\w+) (approved|skipped|reopened)( by owner| by the lead)?/))) return S(`The ${x[1]} ${was(x[1])} ${x[2]}${x[3] === ' by owner' ? ' by you' : x[3] ? ' by the lead' : ''}`, '', m);
      return auto(EVENT_WORD.gate);
    case 'gate-request': x = m.match(/^(\w+):/); return S(x ? `The ${x[1]} ${was(x[1]) === 'were' ? 'are' : 'is'} ready for your OK` : 'Ready for your OK', '', m);
    case 'criteria-request': return S('The lead asks you to look at new outcomes', '', m);
    case 'audit-started': return S('An audit started', '', m);
    case 'audit':
      if ((x = m.match(/^(\d+) finding\(s\)(?:, (\d+) high)?/))) return S(`Audit done: ${x[1]} problem${x[1] === '1' ? '' : 's'} found${x[2] ? `, ${x[2]} serious` : ''}`, '', m);
      return auto('Audit done:', m.replace(/\s*\([^)]*\)\s*$/, ''));
    case 'screen-allowed': return S(cap1(m.replace(/^owner\b/, 'you')));
    case 'approved': return /^request approved by lead/.test(m) ? S('The lead approved a request', '', m) : task ? S('You approved the plan') : (x = m.match(/^plan approved by owner:\s*([\s\S]*)$/)) ? auto('You approved the plan:', x[1]) : auto('Plan approved:');
    // the event doesn't record who wrote the answer: only text that says so is the lead's, and none is called yours
    case 'answered': return (x = m.match(/^Lead\b[:,]?\s*([\s\S]*)$/)) ? agentSay('The lead answered:', 'The lead sent it an answer', x[1]) : agentSay('An answer was sent:', 'An answer was sent', m);
    case 'iteration': x = m.match(/#(\d+)\s+\w+(?:.*?check (\w+))?/); return x ? S(`Try ${x[1]} ended${x[2] === 'pass' ? ': the check passed' : x[2] === 'fail' ? ': the check failed' : ''}`, '', m) : auto('Try ended');
    // the runner's reason decides the sentence; anything but running out of room is a block it handed over
    case 'needs-lead': return S(/^used all\b/.test(m) ? 'Used all its tries. The lead decides what happens next' : /^used the\b.*time limit/.test(m) ? 'Reached its time limit. The lead decides what happens next' : /^reached its\b.*budget/.test(m) ? 'Reached its budget. The lead decides what happens next' : 'Stuck, so it was handed to the lead', '', m);
    case 'failed': return /cancelled by owner/.test(m) ? S('You cancelled it') : /cancelled by the lead/.test(m) ? S('The lead cancelled it') : S('It failed', '', m);
    case 'holdout': return S(/by owner/.test(m) ? (/kept/.test(m) ? 'You kept the hidden tests' : 'You set the hidden tests') : 'Hidden tests were set', '', m);
    // who asked rides in the message ("asked by the builder (task x)"); the task id is dropped, as everywhere
    case 'holdout-request': x = m.match(/^asked by ([^:]+):/); return S(`${cap1(x ? x[1].replace(/\s*\(.*?\)/g, '') : 'the lead')} asks you to set hidden tests`, '', m);
    case 'gate-reopen-request': x = m.match(/^(\w+)(?:, asked by ([^:]+))?:/); return S(`${cap1(x?.[2] ? x[2].replace(/\s*\(.*?\)/g, '') : 'the lead')} asks you to reopen ${x ? `the ${x[1]}` : 'a phase'}`, '', m);
    case 'run-change': return S(cap1(m.replace(/:.*$/s, '')), '', m);
    // Written for the lead ("your change to …"); the owner reads what they did, with the rest under Details.
    case 'run-change-decided': return S(`You ${/^Declined/.test(m) ? 'declined' : 'accepted'} a change to how tasks run`, '', m);
    case 'test-touch': return S('It changed existing tests', '', m);
    case 'evidence': return /^no proof/.test(m) ? S(`It said it was done, but its proof was ${/older/.test(m) ? 'out of date' : 'missing'}`, '', m) : S('It showed its work', '', m);
    case 'ownership': x = m.match(/(\d+) file/); return S(`Atelier undid ${x ? `${x[1]} edit${x[1] === '1' ? '' : 's'}` : 'edits'} outside its own files`, '', m);
    case 'project': return S('Project created', '', m);
    case 'message': {
      if (!(x = m.match(/^\S+\s+\[([\w-]+)\]\s+(\S+)\s+→\s+(\S+):\s*([\s\S]*)$/))) return auto('Message:');
      const from = cap1(role(x[2])), to = role(x[3]);
      return agentSay(`${from} told ${to}:`, { discovery: `${from} shared a finding with ${to}`, question: `${from} asked ${to} a question`, 'contract-change': `${from} asked ${to} to change an agreement` }[x[1]] || `${from} sent ${to} a note`, x[4].replace(/^[a-z0-9]{4}:\s*/, ''));
    }
    case 'requested': {
      if (!(x = m.match(/^(?:\[([\w-]+)\]\s*)?(\S+)\s+→\s+(\S+):\s*([\s\S]*)$/))) return auto('Request:');
      const from = cap1(role(x[2])), to = role(x[3]), text = x[4].replace(/^[a-z0-9]{4}:\s*/, '');
      return agentSay(`${from} asked ${to}:`, x[1] === 'spec-conflict' ? `${from} asked ${to} to settle a conflict in the written plan` : /\btests?\b|\btest_/i.test(text) ? `${from} asked ${to} about a test` : `${from} asked ${to} for help`, text);
    }
    case 'parallel': return m ? S(cap1(m)) : auto('Agents at once:');
    case 'push-failed': return S('Couldn’t reach GitHub, will retry', '', m);
    case 'pushed': x = m.match(/^(\d+) commit/); return S(x ? `Sent ${x[1]} change${x[1] === '1' ? '' : 's'} to GitHub` : 'Sent to GitHub', '', m);
    case 'queued': return S('What it was waiting for is done, so it is queued', '', m);
    case 'review': return S('Ready for review', '', m);
    // A failure can name a file such as passkeys.test.mjs, so only the sentence itself counts as a pass.
    case 'suite': return /^full suite passes/.test(m) ? S('The full test suite passes') : /fail/i.test(m) ? S('The full test suite failed', '', m) : S('The full test suite ran', '', m);
    case 'criteria': {
      x = m.match(/(\d+)\/(\d+)/);
      if (!x) return auto('Outcomes checked:');
      const failed = /holdout FAIL/.test(m);
      if (+x[2]) return S(`Outcomes checked: ${x[1]} of ${x[2]} pass${failed ? ', but the hidden tests failed' : ''}`);
      return S(failed ? 'The hidden tests failed' : /holdout pass/.test(m) ? 'The hidden tests pass' : 'No outcomes to check yet');
    }
    case 'reviewed': x = m.match(/round (\d+): (\w+)/); return x ? S(`Review round ${x[1]}: ${/approve/.test(x[2]) ? 'passed' : 'changes asked'}`) : auto(EVENT_WORD.reviewed);
    case 'review-started': x = m.match(/round (\d+)/); return S(`The reviewer started${x ? ` round ${x[1]}` : ''}`);
    case 'done': return task ? S('Finished', '', m) : auto('Done:');
    case 'added': case 'started': return task ? S(EVENT_WORD[e.type]) : auto(`${EVENT_WORD[e.type]}:`);
    case 'needs-you':
      if ((x = m.match(/^Already with the owner as [A-Z]+-\d+:?\s*([\s\S]*)$/))) return auto('Waiting on your answer:', x[1]);
      if (/^used all\b/i.test(m)) return auto('Needs you:', m.replace(/iterations?/g, 'tries').replace(/check still pass\b/, 'its check still passes'));
      break;
    case 'paused':
      if ((x = m.match(/^waiting on requests? (.+)$/))) { const n = x[1].split(/,\s*/).length; return S(`Paused: waiting on ${n === 1 ? 'a request' : `${countOf(n)} requests`} from the team`); }
      if (/^daily budget\b/.test(m)) return S('Paused: today’s budget is used up. It resumes tomorrow, or when you raise the limit');
      return stoppedByYou(m) ? S('You stopped it') : /^for the lead/.test(m) ? S('Paused for the lead to decide', '', m) : /lead/.test(m) ? S('The lead paused it') : auto('Paused:');
    case 'paced': return S(/nearly full/.test(m) ? 'Waiting: your plan is nearly used up for now' : /plan limit/.test(m) ? 'Waiting: your plan limit was reached' : 'Waiting for your plan to have room', '', m);
    case 'window-closed': return S('Atelier closed a window opened on your screen without your OK', '', m);
    case 'window-shown': return S('A window opened on your screen, as you allowed', '', m);
    case 'screen-request': return S('Asked to open a window on your screen', '', m);
    case 'extended': return auto('More tries given:', m.replace(/iterations?/g, 'tries'));
  }
  const w = EVENT_WORD[e.type] || cap1(e.type.replace(/-/g, ' '));
  if (!m) return S(w);
  const s = auto(`${w}:`);
  // "Lead: Lead started" says its name twice
  return s.text.toLowerCase().startsWith(w.toLowerCase()) ? { ...s, w: s.text, text: '' } : s;
}
const sayLine = s => `${s.w}${s.text ? ` ${s.text}` : ''}`.replace(/:$/, '');
const rawDetails = (s, cls = '') => s.raw ? `<details class="details p-raw${cls}"><summary>Details${I('chevron-down')}</summary><div class="details-body"><code>${esc(s.raw)}</code></div></details>` : '';

// =====================================================================================================
// Activity (D6 design/screens2/activity.html; UX-13 A). One feed by day, newest first, each event a line you can read
// aloud: its name, what happened, the project and task under it. Red only for problems, green for good news. Two
// filters: a project picker and Only problems; both live in the address (#/activity?p=<alias>&only=problems), so back
// and reload keep them. A project's Activity tab is this screen filtered to the project. Data: GET /api/activity
// (the last 3 days) and /api/activity/<alias> (the project's, at least its last 100). A refresh adds new events at the
// top of Today and leaves the rest alone, so scroll and focus stay (R7).
// =====================================================================================================
// ---------- Effectiveness: how well the system works, week by week (lib/effectiveness.mjs) ----------
// Every figure is read from what Atelier already keeps; nothing here costs tokens. Bars are one neutral ink, last week
// darker; better and worse are said in words and an arrow, never colour alone (and never red: nothing here needs the
// owner now).
const Effect = (() => {
  const seen = new Map(); // project ('' = all) → report
  let p = '';
  const fromHash = () => { const q = new URLSearchParams(location.hash.split('?')[1] || ''); const a = q.get('p') || ''; return (state?.projects || []).some(x => x.alias === a) ? a : ''; };
  const fmt = (v, unit) => v == null ? '–' : unit === '$' ? money(v) : unit === '%' ? `${Math.round(v)}%` : unit === 'h' ? `${v} h` : unit === 'min' ? `${v} min` : unit === 'x' ? String(v) : String(Math.round(v));
  const wk = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const frame = (h, body) => `<div class="scr effs"><header class="hf-head" data-eff-head>${h}</header><div class="hf-body">${body}</div></div>`;
  const options = () => ['', ...(state?.projects || []).filter(x => !x.error).map(x => x.alias)].map(a => `<option value="${esc(a)}"${a === p ? ' selected' : ''}>${a ? esc(a) : 'All projects'}</option>`).join('');
  const head = () => `<h1>Effectiveness</h1><span class="hf-sum">Last 7 days, and the 7 weeks before</span><span class="end">${liveLine()}</span>`;
  const filters = () => `<div class="eff-filters"><label class="sr-only" for="e-proj">Project</label><span class="act-select"><select class="input" id="e-proj">${options()}</select>${I('chevron-down')}</span></div>`;

  // Eight bars, oldest first; each says its week and value on hover and to a screen reader.
  function spark(vals, starts, unit, label) {
    const max = Math.max(0, ...vals.filter(v => v != null));
    const bars = vals.map((v, i) => {
      const h = v == null || !max ? 0 : Math.max(2, Math.round((v / max) * 28));
      const t = `Week of ${wk(starts[i])}: ${fmt(v, unit)}`;
      return `<span class="eff-bar${i === vals.length - 1 ? ' is-last' : ''}${v == null ? ' is-none' : ''}" style="--h:${h}px" title="${esc(t)}"></span>`;
    }).join('');
    return `<span class="eff-spark" role="img" aria-label="${esc(`${label}, week by week: ${vals.map((v, i) => `${wk(starts[i])} ${fmt(v, unit)}`).join(', ')}`)}">${bars}</span>`;
  }
  // Last week against the three before it, in words.
  function trend(m, vals) {
    const last = vals.at(-1), prev = vals.slice(-4, -1).filter(v => v != null);
    if (last == null || !prev.length) return '<span class="eff-tr">–</span>';
    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    if (!avg) return `<span class="eff-tr">${last ? 'new this week' : 'none'}</span>`;
    const ch = (last - avg) / Math.abs(avg);
    if (Math.abs(ch) < 0.1) return '<span class="eff-tr">about the same</span>';
    const good = (ch > 0) === (m.better === 'up');
    return `<span class="eff-tr ${good ? 'is-better' : 'is-worse'}">${ch > 0 ? '↑' : '↓'} ${Math.abs(Math.round(ch * 100))}% · ${good ? 'better' : 'worse'}</span>`;
  }
  const moveLi = m => `<li><b>${esc(m.label)}</b><span class="num">${esc(fmt(m.last, m.unit))} last week, against ${esc(fmt(m.prev, m.unit))} before (${m.change > 0 ? '+' : ''}${m.change}%)</span></li>`;
  function splitTable(title, rows, first) {
    if (!rows.length) return '';
    return `<section class="eff-sec"><h2>${esc(title)}</h2><div class="eff-tw"><table class="eff-t"><thead><tr><th scope="col">${esc(first)}</th><th scope="col" class="num">Finished</th><th scope="col" class="num">Landed</th><th scope="col" class="num">No review changes</th><th scope="col" class="num">Cost per landed</th><th scope="col" class="num">Typical time to land</th></tr></thead><tbody>
      ${rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td class="num">${r.finished}</td><td class="num">${fmt(r.landRate, '%')}</td><td class="num">${fmt(r.firstPass, '%')}</td><td class="num">${fmt(r.perLanded, '$')}</td><td class="num">${fmt(r.hoursToLand, 'h')}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  const WHY = { replanned: 'The plan changed', superseded: 'Another task does it', wrong: 'Going the wrong way or stuck', stale: 'Its base moved on', owner: 'You changed course', blocked: 'Waiting on something outside', 'not said': 'No reason given' };
  function cancelTable(rows) {
    if (!rows?.length) return '';
    return `<section class="eff-sec"><h2>Why work was cancelled, last 8 weeks</h2><div class="eff-tw"><table class="eff-t"><thead><tr><th scope="col">Reason</th><th scope="col" class="num">Tasks</th><th scope="col" class="num">Before any round</th><th scope="col" class="num">Spent</th></tr></thead><tbody>
      ${rows.map(r => `<tr><th scope="row">${esc(WHY[r.why] || r.why)}</th><td class="num">${r.n}</td><td class="num">${r.unstarted}</td><td class="num">${fmt(r.cost, '$')}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  function body(d) {
    const groups = Object.entries(d.groups).map(([g, name]) => {
      const ms = d.metrics.filter(m => m.group === g);
      return `<section class="eff-sec"><h2>${esc(name)}</h2><ul class="eff-rows">${ms.map(m => {
        const v = d.series[m.key];
        return `<li class="eff-row"><span class="eff-l">${esc(m.label)}</span>${spark(v, d.starts, m.unit, m.label)}<b class="eff-v num">${esc(fmt(v.at(-1), m.unit))}</b>${trend(m, v)}</li>`;
      }).join('')}</ul>
      <details class="eff-raw"><summary>${esc(name)} as a table</summary><div class="eff-tw"><table class="eff-t"><thead><tr><th scope="col">Week of</th>${ms.map(m => `<th scope="col" class="num">${esc(m.label)}</th>`).join('')}</tr></thead><tbody>${d.starts.map((s, i) => `<tr><th scope="row">${wk(s)}</th>${ms.map(m => `<td class="num">${esc(fmt(d.series[m.key][i], m.unit))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details></section>`;
    }).join('');
    const moves = d.better.length || d.worse.length ? `<section class="eff-sec eff-moves"><h2>What moved most last week</h2><div class="eff-cols">
      <div><h3>${I('check')}Better</h3>${d.better.length ? `<ul>${d.better.map(moveLi).join('')}</ul>` : '<p>Nothing moved much for the better.</p>'}</div>
      <div><h3>${I('alert')}Worse</h3>${d.worse.length ? `<ul>${d.worse.map(moveLi).join('')}</ul>` : '<p>Nothing moved much for the worse.</p>'}</div></div></section>` : '';
    return `<div class="eff">${filters()}${moves}${groups}${splitTable('By model, last 8 weeks', d.byModel, 'Model')}${splitTable('By role, last 8 weeks', d.byRole, 'Role')}${cancelTable(d.cancels)}
      <p class="eff-note">Counts the team’s tasks, not the lead’s own bookkeeping. Costs are what the same work would cost on the API; your plan pays for it. A week is the 7 days up to now, then the 7 before, and so on. Advisor use isn’t counted yet.${d.saved ? ` Saved every day, so old figures stay after old tasks are tidied away: ${d.saved.lines} saved since ${esc(wk(d.saved.since + 'T12:00:00Z'))}.` : ''}</p></div>`;
  }

  function draw() {
    const d = seen.get(p);
    if (!d) return loading();
    $('view').innerHTML = frame(head(), body(d));
  }
  function loading() {
    const sk = (w, h) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`;
    $('view').innerHTML = frame(head(), `<div class="eff" aria-busy="true" aria-label="Loading">${filters()}${[4, 4, 3].map(n => `<section class="eff-sec">${sk('120px', 16)}${Array.from({ length: n }, () => sk('100%', 40)).join('')}</section>`).join('')}</div>`);
  }
  async function load(wait) {
    const want = p, d = await get(`/api/effectiveness${want ? `/${encodeURIComponent(want)}` : ''}${wait ? '?wait' : ''}`);
    seen.set(want, d);
    return want;
  }
  async function show(refreshing, wait) {
    p = fromHash();
    const hash = location.hash;
    if (seen.has(p)) { if (!refreshing || !$('view').querySelector(':scope > .effs')) draw(); } else loading();
    try { const k = await load(wait); if (location.hash !== hash || k !== p) return; }
    catch (e) { if (e.message === 'signed out') throw e; if (!seen.has(p)) $('view').innerHTML = frame(head(), loadError('Effectiveness')); return; }
    // A refresh keeps open tables and the scroll where they are: only redraw when the figures changed.
    const view = $('view').querySelector(':scope > .effs');
    const sig = JSON.stringify(seen.get(p).series);
    if (view && view.dataset.sig === sig) return;
    const open = [...document.querySelectorAll('.eff-raw[open] summary')].map(s => s.textContent);
    const redraw = () => {
      draw();
      const root = $('view').querySelector(':scope > .effs'); if (root) root.dataset.sig = sig;
      for (const s of document.querySelectorAll('.eff-raw summary')) if (open.includes(s.textContent)) s.parentElement.open = true;
    };
    if (refreshing && view) keepPlace(redraw); else redraw();
  }
  document.addEventListener('change', e => {
    if (e.target.id !== 'e-proj') return;
    p = e.target.value;
    history.replaceState(null, '', `#/effectiveness${p ? `?p=${encodeURIComponent(p)}` : ''}`);
    show(false);
  });
  return { show, loading };
})();

const Activity = (() => {
  const PAGE = 150; // rows drawn at once; real data has hundreds of events in 3 days
  const seen = new Map(); // read key → { events, since }
  let f = { p: '', only: false, in: false }, limit = PAGE, drawnKeys = [], drawnHTML = '', mounted = '';
  // Inside a project (#/p/<alias>/activity) it has that project's head and tabs around it, so no head, picker or count of
  // its own: it draws in the box Project keeps for it.
  const shell = () => (f.in ? document.querySelector('#view [data-host="activity"]') : $('view')), sigOf = () => `${f.p}|${f.only}|${f.in}`;
  const DAY = 86_400_000;

  const keyOf = e => `${e.ts}|${e.id}|${e.type}`;
  const KW = { needs: 'Needs you: ', past: 'Problem: ', done: 'Good news: ', '': '' };
  // Red only for what needs the owner now (SPEC R8, F-10): a problem whose task still waits on the owner. Past problems are muted.
  let waitingIds = new Set();
  const kOf = e => e.k === 'needs' && !waitingIds.has(e.id) ? 'past' : e.k;
  // One label per calendar day, worked out once (hundreds of events share a handful of days; date formatting is slow on a phone).
  const dayNames = new Map();
  const dayOf = ts => {
    const d = new Date(ts), t = new Date(); t.setHours(0, 0, 0, 0);
    const k = `${t.getTime()}|${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let name = dayNames.get(k);
    if (name === undefined) {
      const diff = Math.round((t - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
      name = diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).replace(',', '');
      if (dayNames.size > 50) dayNames.clear();
      dayNames.set(k, name);
    }
    return name;
  };
  const linkOf = e => e.task ? `#/t/${encodeURIComponent(e.id)}` : e.project ? `#/p/${encodeURIComponent(e.project)}/overview` : '';
  const sub = (e, s) => [f.in ? '' : e.project, s.task].filter(Boolean).join(' · ');
  const label = (e, s) => `${hhmm(e.ts)}, ${[e.project, s.task].filter(Boolean).join(', ') || e.id}. ${KW[kOf(e)]}${sayLine(s)}.`;
  // One plain sentence a row (F-15); the event's own technical words wait under a closed Details beside it.
  const row = e => {
    const href = linkOf(e), tag = href ? 'a' : 'div', s = eventSay(e);
    return `<li data-key="${esc(keyOf(e))}"><${tag} class="act-row"${href ? ` href="${href}"` : ''} data-k="${kOf(e)}" aria-label="${esc(label(e, s))}">
      <time class="num" datetime="${esc(e.ts)}">${hhmm(e.ts)}</time><span class="dot${kOf(e) === 'needs' || kOf(e) === 'done' ? ` dot-${kOf(e)}` : ''}" aria-hidden="true"></span>
      <span class="act-t"><span class="act-l"><b>${esc(s.w.replace(/:$/, s.text ? ':' : ''))}</b>${s.text ? ` ${esc(s.text)}` : ''}</span>${sub(e, s) ? `<span class="act-s">${esc(sub(e, s))}</span>` : ''}</span></${tag}>${rawDetails(s, ' act-raw')}</li>`;
  };

  const readKey = () => f.p ? `p:${f.p}` : 'all';
  // What's on hand for the current filter: the project's own read, else the 3-day read filtered to it (until it lands).
  const data = () => seen.get(readKey()) || (f.p && seen.has('all') ? { ...seen.get('all'), events: seen.get('all').events.filter(e => e.project === f.p), partial: true } : null);
  const shown = d => d.events.filter(e => !f.only || e.k === 'needs');
  const span = d => d.since < Date.now() - 3 * DAY - 600_000 ? `Since ${new Date(d.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Last 3 days';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const summary = d => { const l = shown(d); return `${span(d)} · ${plural(l.length, 'event')}${f.only ? '' : ` · ${plural(l.filter(e => e.k === 'needs').length, 'past problem')}`}`; };

  function feed(d) {
    waitingIds = new Set((state?.projects || []).flatMap(p => (p.tasks || []).filter(t => t.status === 'needs-you' && askOf(t.id).needs).map(t => t.id)));
    const list = shown(d);
    if (!list.length) {
      const where = f.p ? ` in ${esc(f.p)}` : '', when = span(d) === 'Last 3 days' ? 'in the last 3 days' : 'lately';
      return { keys: [], html: `<div class="act-none"><p>${f.only ? `No problems${where} ${when}.` : `Nothing happened${where} ${when}.`}</p><button class="btn btn-secondary" type="button" data-act-all>Show everything</button></div>` };
    }
    const top = list.slice(0, limit), days = new Map();
    for (const e of list) { const k = dayOf(e.ts); days.set(k, (days.get(k) || 0) + 1); }
    const groups = new Map();
    for (const e of top) { const k = dayOf(e.ts); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
    const id = k => `ad-${k.replace(/\W/g, '')}`;
    const html = [...groups].map(([k, rows]) => `<section class="act-day" aria-labelledby="${id(k)}"><h2 id="${id(k)}">${esc(k)}<span class="n num">${days.get(k)}</span></h2>
      <ol class="act-list" data-day="${esc(k)}">${rows.map(row).join('')}</ol></section>`).join('')
      + (list.length > top.length ? `<button class="btn btn-secondary act-more" type="button" data-act-more>Show ${Math.min(PAGE, list.length - top.length)} older events</button>` : '');
    return { keys: top.map(keyOf), html };
  }

  const options = () => ['', ...state.projects.map(p => p.alias)].map(a => `<option value="${esc(a)}"${a === f.p ? ' selected' : ''}>${a ? esc(a) : 'All projects'}</option>`).join('');
  const filters = () => f.in ? `<div class="p-bar"><div class="p-top"><a class="link p-more" href="${Rows.to(f.p, 'overview')}">${I('chevron-left')}Overview</a><h2 class="p-say">Everything that happened</h2></div>
      <div class="act-filters" role="group" aria-label="Filter"><button class="btn btn-secondary act-only" type="button" aria-pressed="${f.only}" data-act-only><span class="dot" aria-hidden="true"></span>Only problems</button><a class="btn btn-ghost act-eff" href="#/effectiveness?p=${encodeURIComponent(f.p)}">${I('outcome')}How well it’s working</a></div></div>` : `<div class="act-filters" role="group" aria-label="Filter">
      <label class="sr-only" for="a-proj">Project</label>
      <span class="act-select"><select class="input" id="a-proj">${options()}</select>${I('chevron-down')}</span>
      <button class="btn btn-secondary act-only" type="button" aria-pressed="${f.only}" data-act-only><span class="dot" aria-hidden="true"></span>Only problems</button><a class="btn btn-ghost act-eff" href="#/effectiveness${f.p ? `?p=${encodeURIComponent(f.p)}` : ''}">${I('outcome')}How well it’s working</a></div>`;
  const head = d => `${f.p ? `<a class="back" href="#/p/${encodeURIComponent(f.p)}/overview">${I('chevron-left')}<span>${esc(f.p)}</span></a>` : ''}<h1>Activity</h1>${d ? `<span class="hf-sum num" data-act-sum aria-live="polite">${summary(d)}</span>` : ''}<span class="end"><span data-act-live>${liveLine()}</span>${talkBtn(f.p)}</span>`;
  const frame = (h, body) => f.in ? `<div class="acts">${body}</div>` : `<div class="scr acts"><header class="hf-head" data-act-head>${h}</header><div class="hf-body">${body}</div></div>`;
  const firstRun = () => `<div class="hf-empty"><h2>Nothing has happened yet.</h2><p>Once a project starts, everything its team does shows up here, newest first: steps, proof, checks, reviews and what you decided.</p><a class="btn btn-primary" href="#/new">${I('plus')}New project</a></div>`;

  function loading() {
    const sk = (w, h) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`;
    const box = shell(); if (!box) return;
    box.innerHTML = frame(head(null), `<div class="act" aria-busy="true" aria-label="Loading activity">${sk('260px', 36)}${[5, 3].map(n => `<section class="act-day">${sk('80px', 14)}${Array.from({ length: n }, () => sk('100%', 44)).join('')}</section>`).join('')}</div>`);
    mounted = '';
  }
  function error() { const box = shell(); if (box) box.innerHTML = frame(head(null), loadError('Activity')); mounted = ''; }

  // Draw the whole screen, or (same filter, same screen) only what changed: new events slide in at the top of Today.
  function draw() {
    const d = data(), view = $('view');
    if (!d) return loading();
    if (!shell()) return; // the owner has already gone to another tab
    const root = view.querySelector('.acts');
    const sig = sigOf();
    if (!d.events.length && !f.p && !f.only) { view.innerHTML = frame(`<h1>Activity</h1>`, firstRun()); mounted = ''; return; }
    const fd = feed(d);
    if (root && mounted === sig && root.querySelector('[data-act-feed]')) {
      keepPlace(() => {
        const h = root.querySelector('[data-act-head]'), hh = head(d);
        if (h && h.dataset.html !== hh) {
          // Same project as drawn, so the same back link: only the summary (ticking when it changes) and the live line move.
          const s = h.querySelector('[data-act-sum]'), nowSum = summary(d);
          if (s && h.dataset.p === f.p) { if (s.textContent !== nowSum) { s.textContent = nowSum; tick(s); } h.querySelector('[data-act-live]').innerHTML = liveLine(); }
          else h.innerHTML = hh;
          h.dataset.html = hh; h.dataset.p = f.p;
        }
        root.querySelector('.act').classList.toggle('is-stale', !!failedAt);
        if (fd.html === drawnHTML) return;
        // News arrives above and among the ones drawn: show as many more, so none drops off the foot of the list you're
        // reading.
        const fresh = fd.keys.indexOf(drawnKeys[0]), end = drawnKeys.length ? shown(d).map(keyOf).indexOf(drawnKeys.at(-1)) : -1;
        if (end >= limit) limit = end + 1;
        const next = feed(d);
        syncFeed(root.querySelector('[data-act-feed]'), next.html, new Set(next.keys.slice(0, Math.max(0, fresh))));
        drawnKeys = next.keys; drawnHTML = next.html;
      });
      return;
    }
    shell().innerHTML = frame(head(d), `<div class="act${failedAt ? ' is-stale' : ''}">${filters()}<div class="act-feed" data-act-feed>${fd.html}</div></div>`);
    if (!f.in) Object.assign(view.querySelector('[data-act-head]').dataset, { html: head(d), p: f.p });
    drawnKeys = fd.keys; drawnHTML = fd.html; mounted = sig;
  }
  const tick = el => { el.classList.remove('is-tick'); void el.offsetWidth; el.classList.add('is-tick'); };

  // Redraws the feed by changing only what differs: the days and rows already there stay the same elements. Swapping
  // the whole feed made every day off the screen forget its height (content-visibility in activity.css) and took away
  // what the browser holds the view to, so an owner at the bottom was thrown up the list (26 Dec).
  function syncFeed(box, html, entering) {
    const t = document.createElement('template'); t.innerHTML = html;
    const dayOfSection = x => x.querySelector('.act-list')?.dataset.day;
    const days = new Map([...box.querySelectorAll(':scope > .act-day')].map(x => [dayOfSection(x), x]));
    merge(box, [...t.content.children].map(n => {
      const old = n.matches('.act-day') && days.get(dayOfSection(n));
      if (!old) return n;
      const list = old.querySelector('.act-list'), rows = new Map([...list.children].map(li => [li.dataset.key, li]));
      merge(list, [...n.querySelector('.act-list').children].map(li => {
        const was = rows.get(li.dataset.key);
        if (was && was.innerHTML === li.innerHTML) return was;
        if (entering.has(li.dataset.key)) li.classList.add('is-entering');
        return li;
      }));
      const count = old.querySelector('h2 .n'), now = n.querySelector('h2 .n').textContent;
      if (count.textContent !== now) { count.textContent = now; tick(count); }
      return old;
    }));
  }
  // Makes these the parent's children, in order, moving as few as it can.
  function merge(parent, nodes) {
    const keep = new Set(nodes);
    [...parent.children].forEach(c => { if (!keep.has(c)) c.remove(); });
    nodes.forEach((n, i) => { if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] || null); });
  }

  // The address is the filter: #/activity?show=<alias>&only=problems, or #/p/<alias>/activity?only=problems. (?p= was the
  // old address of a project's own page and now opens that: a pick here, read again later, must not leave this page.)
  function fromHash() {
    const [at, query] = location.hash.split('?'), [, kind, a] = at.split('/'), q = new URLSearchParams(query || ''), only = q.get('only') === 'problems';
    if (kind === 'p') return { p: decodeURIComponent(a), only, in: true };
    const p = q.get('show') || '';
    return { p: state.projects.some(x => x.alias === p) ? p : '', only, in: false };
  }
  const hashOf = () => { const q = new URLSearchParams(); if (f.p && !f.in) q.set('show', f.p); if (f.only) q.set('only', 'problems'); const s = q.toString(); return `${f.in ? Rows.to(f.p, 'activity') : '#/activity'}${s ? `?${s}` : ''}`; };

  async function load(wait) {
    const k = readKey(), path = f.p ? `/api/activity/${encodeURIComponent(f.p)}` : '/api/activity';
    const d = await get(`${path}${wait ? '?wait' : ''}`);
    const onScreen = mounted === sigOf() && $('view').querySelector('.acts');
    seen.set(k, { events: keepAged(d.events || [], onScreen && seen.get(k)?.events), since: d.since || Date.now() - 3 * DAY });
    return k;
  }

  // The read covers a moving window (the last 3 days), so the oldest events fall off it. While the feed is on screen
  // they stay at its foot: taking them away shortened the page and pulled up an owner at the bottom (26 Dec).
  function keepAged(events, was) {
    if (!was) return events;
    const have = new Set(events.map(keyOf)), oldest = events.at(-1)?.ts;
    return events.concat(was.filter(e => !have.has(keyOf(e)) && !(e.ts > oldest)));
  }

  async function show(refreshing, wait) {
    const next = fromHash();
    if (!refreshing || next.p !== f.p || next.only !== f.only || next.in !== f.in) { limit = PAGE; f = next; }
    const hash = location.hash, had = data();
    if (had) draw(); else loading();
    try { const k = await load(wait); if (location.hash !== hash || k !== readKey()) return; } catch (e) {
      if (e.message === 'signed out') throw e;
      if (location.hash === hash && !had) error();
      else if (had) draw(); // keep what's shown; the live line says it's retrying
      return;
    }
    draw();
  }

  // Changing a filter redraws the feed in place (p-in) and rewrites the address without a new history entry.
  function refilter(focusPicker) {
    history.replaceState(null, '', hashOf());
    limit = PAGE;
    const root = $('view').querySelector('.acts');
    const d = data();
    if (root && d) {
      const fd = feed(d), box = root.querySelector('[data-act-feed]');
      box.innerHTML = fd.html; drawnKeys = fd.keys; drawnHTML = fd.html; mounted = sigOf();
      box.classList.remove('is-entering'); void box.offsetWidth; box.classList.add('is-entering');
      const h = root.querySelector('[data-act-head]'); if (h) { h.innerHTML = head(d); Object.assign(h.dataset, { html: head(d), p: f.p }); }
      root.querySelector('[data-act-only]').setAttribute('aria-pressed', String(f.only));
      if ($('a-proj')) $('a-proj').value = f.p;
    } else if (root) {
      // Not read yet for this filter: the filters stay (and keep focus), the feed waits as skeleton rows.
      const box = root.querySelector('[data-act-feed]');
      if (box) box.innerHTML = `<section class="act-day" aria-busy="true" aria-label="Loading activity">${Array.from({ length: 5 }, () => '<span class="skeleton" style="width:100%;height:44px"></span>').join('')}</section>`;
      drawnKeys = []; drawnHTML = ''; mounted = sigOf();
      root.querySelector('[data-act-only]')?.setAttribute('aria-pressed', String(f.only));
      if ($('a-proj')) $('a-proj').value = f.p;
    } else draw();
    if (focusPicker) $('a-proj')?.focus();
    if (!seen.has(readKey())) load().then(k => { if (k === readKey() && (f.in ? shell() : /^#\/activity/.test(location.hash))) draw(); }).catch(() => {});
  }

  document.addEventListener('change', e => { if (e.target.id === 'a-proj') { f.p = e.target.value; refilter(); } });
  document.addEventListener('click', e => {
    if (!e.target.closest('.acts')) return;
    if (e.target.closest('[data-act-only]')) { f.only = !f.only; refilter(); }
    else if (e.target.closest('[data-act-all]')) { f = f.in ? { ...f, only: false } : { p: '', only: false, in: false }; refilter(true); }
    else if (e.target.closest('[data-act-more]')) {
      const b = e.target.closest('[data-act-more]'), d = data(), at = drawnKeys.length;
      limit += PAGE; const fd = feed(d);
      syncFeed(b.closest('[data-act-feed]'), fd.html, new Set()); drawnKeys = fd.keys; drawnHTML = fd.html;
      // Focus moves to the first of the newly shown events, so the keyboard carries on where it was.
      document.querySelector(`.acts li[data-key="${CSS.escape(fd.keys[at])}"] .act-row`)?.focus({ preventScroll: true });
    }
  });
  return { show, loading };
})();

// =====================================================================================================
// Settings (D6: design/screens2/settings.html; UX-3 A, UX-10 A). Two scopes, said in the head: #/settings is every
// project (Claude plan, appearance, this device, each project, about); #/settings?p=<alias> is one project (lead,
// approvals, gating, money, shipping, reporting, reading, team, numbers), and the project page's Settings tab lands
// there. Everything comes from the overview, so the page paints at once. A change takes effect at once and says so:
// a choice saves on change with a toast and Undo, an amount on Enter or leaving the field with "Saved" beside it, and
// only stopping the lead confirms. Same actions as before (dial, pace, lead-*); the theme stays in the browser.
// A refresh replaces only sections whose words changed, never one being typed in or saving.
// =====================================================================================================
// Adding a phone: the address and a short code, shown only after the owner asks.
let pairShown = null;
const pairHtml = () => !pairShown || Date.now() > pairShown.until ? '' : `<ol class="m-lines"><li>On your phone, open Safari and go to ${pairShown.phoneUrl ? `<b>${esc(pairShown.phoneUrl)}</b>` : 'this PC’s Tailscale address (Tailscale isn’t connected on this PC right now)'}</li><li>Enter this code: <b class="s-code num">${esc(pairShown.code)}</b> It works once, for 10 minutes.</li><li>Tap Share, then <b>Add to Home Screen</b>.</li></ol>`;
// Signed-in devices (GET /api/sessions): read per visit to Settings, never from the overview, because "this device"
// differs per browser. null until the first read answers.
// The same read carries this PC's Face ID passkeys and whether this address can add one (only the https one can).
// A read that fails, or doesn't answer in 15 s, ends in devsErr and a Try again button, never an endless "Reading"
// (n7p3: the live server predated /api/sessions, answered 404, and the phone showed "Reading your devices…" for good).
// 'old' is that 404: the page is newer than the running server, which only a restart of the dashboard fixes.
let devs = null, devsAt = 0, devsErr = '', pks = [], pkHere = false;
async function loadDevs(force) {
  if (!force && Date.now() - devsAt < 30_000) return;
  devsAt = Date.now();
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const r = await fetch('/api/sessions', { credentials: 'same-origin', signal: stop.signal });
    if (r.status === 401) { renderLogin(); return; }
    if (!r.ok) devsErr = r.status === 404 ? 'old' : 'fail';
    else { const j = await r.json(); devs = j.sessions || []; pks = j.passkeys || []; pkHere = !!j.passkeyAvailable && pkCould(); devsErr = ''; }
  } catch { devsErr = 'fail'; /* offline, timed out or not JSON; a list already shown stays */ }
  finally { clearTimeout(timer); }
  // Ready ahead, so the tap on "Add Face ID" goes straight to Face ID (see pkWarm).
  if (pkHere) pkWarm('register').catch(() => { /* said on the tap */ });
  if (state && /^#\/settings(\?|$)/.test(location.hash) && !new URLSearchParams(location.hash.split('?')[1] || '').get('p')) Settings.show();
}
const devsHtml = () => {
  if (!devs && devsErr) return `<div class="hf-notice" role="alert">${I('refresh')}<span class="t">${devsErr === 'old'
    ? 'Your devices can’t be listed yet: the dashboard running on your PC is older than this page.<small>Restart the dashboard on your PC, then try again.</small>'
    : 'Your devices didn’t load.<small>Check this device is online, then try again.</small>'}</span><button class="btn btn-secondary btn-sm" type="button" data-dev-retry>Try again</button></div>`;
  if (!devs) return '<p class="s-p" aria-busy="true">Reading your devices…</p>';
  const others = devs.filter(d => !d.current).length;
  return `<ul class="s-devs" aria-label="Signed-in devices">${devs.map(d => `<li class="s-dev"><span class="t"><b>${esc(d.label)}</b><span class="s">${d.current ? `This device, signed in ${esc(longAgo(d.created))}` : `Last used ${esc(longAgo(d.lastUsed))}`}</span></span><button class="btn btn-ghost" type="button" data-dev-end="${esc(d.id)}"${d.current ? ' data-dev-me' : ''} aria-label="Sign out ${esc(d.label)}${d.current ? ' (this device)' : ''}">${d.current ? 'Sign out this device' : 'Sign out'}</button></li>`).join('')}</ul>
    <p class="f-actions"><button class="btn btn-secondary" type="button" data-pair>Add a device</button>${others ? `<button class="btn btn-secondary" type="button" data-dev-others>Sign out everywhere else</button>` : ''}</p>
    ${pkHtml()}`;
};
// Face ID passkeys: each with when it was added and last used, and Remove. Adding works only at the https address
// and within 10 minutes of a code sign-in (the server's rule against a stolen long-lived cookie), so the help says so.
const pkHtml = () => `<div class="s-pk"><h3 class="s-sub" id="ss-pk-h">Face ID</h3>
  ${pks.length ? `<ul class="s-devs" aria-labelledby="ss-pk-h">${pks.map(k => `<li class="s-dev"><span class="t"><b>${esc(k.label)}</b><span class="s">Added ${esc(longAgo(k.created))} · ${k.lastUsed ? `last used ${esc(longAgo(k.lastUsed))}` : 'not used yet'}</span></span><span class="s-acts">${lostBtn(k)}<button class="btn btn-ghost" type="button" data-pk-remove="${esc(k.id)}" aria-label="Remove Face ID ${esc(k.label)}">Remove</button></span>${lost?.id === k.id ? lostHtml() : ''}</li>`).join('')}</ul>`
    : `<p class="s-p">${pkHere ? 'No Face ID yet. Add it here and this device signs in with a glance.' : 'No Face ID yet.'}</p>`}
  ${lost && !pks.some(k => k.id === lost.id) ? lostHtml() : ''}
  ${pks.length && pkHere ? graceHtml() : ''}
  ${pkHere ? `<p class="f-actions"><button class="btn btn-secondary" type="button" data-pk-add>Add Face ID on this device</button></p><p class="field-help">Works within 10 minutes of signing in with your code.</p>`
    : '<p class="field-help">To add Face ID, open the dashboard on your phone at its secure (https) address.</p>'}
</div>`;
// "I've lost this phone" (C-76): Remove needs that phone's own Face ID, so without the phone the owner proves it is them
// with a Yes on Windows' administrator prompt instead (lib/passkey-recover.mjs). Only at the PC's own address: the
// server refuses any other, and Windows asks there. The words come before the prompt, name the program it will show and
// say when to answer No, so a prompt somebody else brought up doesn't get a Yes. Kept here, not in the page: the answer
// can take two minutes, and the owner may look at another screen meanwhile.
const atPc = ['localhost', '127.0.0.1'].includes(location.hostname);
let lost = null; // { id, label, step: 'ask' | 'wait' | 'no' | 'done', why, until, signedOut }
const PROMPT_NAME = '<b>Filter Manager Control Program</b>, by Microsoft Windows';
const lostBtn = k => !atPc ? '' : `<button class="btn btn-ghost" type="button" data-sa="lost:open:${esc(k.id)}" aria-expanded="${lost?.id === k.id}"${lost?.id === k.id ? ' aria-controls="s-lost"' : ''} aria-label="I’ve lost this phone: ${esc(k.label)}"${lost?.step === 'wait' ? ' disabled' : ''}>I’ve lost this phone</button>`;
function lostHtml() {
  // "Try again in 5 minutes" is over: back to the start, rather than a time that has passed.
  if (lost.until && Date.now() > lost.until) lost = { id: lost.id, label: lost.label, step: 'ask' };
  const { step, label, why = '' } = lost;
  const btn = (sa, text, kind) => `<button class="btn btn-${kind}" type="button" data-sa="lost:${sa}">${text}</button>`;
  const box = (title, body, acts) => `<div class="s-lost" id="s-lost" data-sa="lost:panel" role="group" tabindex="-1" aria-labelledby="s-lost-h">${title}${body}<div class="f-actions">${acts}</div></div>`;
  const h = text => `<p class="s-lost-h" id="s-lost-h">${text}</p>`;
  if (step === 'wait') return box(h('Windows is asking you now'),
    `<p>Say Yes to ${PROMPT_NAME}. If you don’t see it, look for a flashing button on the taskbar.</p><p>It waits up to 2 minutes, and nothing is removed until you say Yes.</p>`,
    '<button class="btn btn-secondary" type="button" disabled aria-busy="true">Waiting for Windows…</button>');
  if (step === 'no') {
    const [, first, rest] = why.match(/^(.*?[.!?])\s+([\s\S]+)$/) || [0, why, ''];
    return box(`<p class="field-error" id="s-lost-h" role="alert">${I('alert')}<span>${esc(first)}</span></p>`, rest ? `<p>${esc(rest)}</p>` : '',
      `${lost.until ? '' : btn('go', 'Try again', 'secondary')}${btn('close', 'Close', 'ghost')}`);
  }
  if (step === 'done') {
    const n = lost.signedOut, signs = pks.length === 1 ? `“${esc(pks[0].label)}”` : 'a device you still have';
    return box(h(`${I('check')}<span>Face ID for “${esc(label)}” is removed</span>`),
      `<p>${n ? `${n} other device${n === 1 ? ' was' : 's were'} signed out.` : 'No other device was signed in.'}${pks.length ? '' : ' Until you add Face ID again, approvals need only a signed-in device.'}</p>
      <p>To add your new phone:</p><ol class="m-lines"><li>Get a code here, and sign in with it on the new phone.</li><li>Within 10 minutes, on that phone, open Settings, then Devices, and tap <b>Add Face ID on this device</b>.${pks.length ? ` It asks for Face ID from ${signs} first.` : ''}</li></ol>`,
      `<button class="btn btn-secondary" type="button" data-pair>Get a code</button>${btn('close', 'Close', 'ghost')}`);
  }
  return box(h(`Remove Face ID for “${esc(label)}”?`),
    `<p>Windows asks you to confirm. If you say Yes, this Face ID is removed and every other device is signed out.</p>
    <p>The prompt names ${PROMPT_NAME}. Windows only asks right after you press the button here, so if it ever comes up when you didn’t, say No.</p>`,
    `${btn('go', 'Remove this Face ID', 'danger')}${btn('close', 'Cancel', 'ghost')}`);
}
// Redraws the Devices section with the panel as it is now, if that is the screen being looked at. The keyboard goes to
// `to`, or stays in the panel if it was there; an owner busy elsewhere on the page keeps their place.
function drawLost(to) {
  if (!/^#\/settings(\?|$)/.test(location.hash) || new URLSearchParams(location.hash.split('?')[1] || '').get('p')) return;
  const had = $('s-lost')?.contains(document.activeElement);
  Settings.show();
  (to ? document.querySelector(`.s-pk [data-sa="${CSS.escape(to)}"]`) : had ? $('s-lost') : null)?.focus({ preventScroll: true });
}
async function lostGo() {
  const { id, label } = lost;
  lost = { id, label, step: 'wait' };
  drawLost('lost:panel');
  try {
    const j = await pkPost('recover', { id });
    pks = pks.filter(k => k.id !== id); devs = devs && devs.filter(d => d.current);
    lost = { id, label, step: 'done', signedOut: j.signedOut };
  } catch (x) {
    if (x.status === 401) { lost = null; renderLogin(); return; }
    // No answer at all may have come after the Yes; and a 404 without a code is a server from before this existed.
    const why = !x.status ? 'Atelier stopped answering, so this Face ID may or may not have been removed. Check that the dashboard is running on this PC, then reload this page to see.'
      : x.status === 404 && !x.code ? 'The dashboard running on this PC is older than this page, so nothing was removed. Restart the dashboard, then try again.' : x.message;
    lost = { id, label, step: 'no', why, until: Date.parse(x.retryAt) || 0 };
  }
  drawLost();
  loadDevs(true);
  refresh().catch(() => { /* the live line says so */ });
}
document.addEventListener('click', e => {
  const [, step, id] = e.target.closest('.s-pk button[data-sa^="lost:"]')?.dataset.sa.split(':') || [];
  if (step === 'go') lostGo();
  else if (step === 'open' && lost?.id !== id) { lost = { id, label: pks.find(k => k.id === id)?.label || 'this phone', step: 'ask' }; drawLost('lost:panel'); }
  else if (step) { const was = lost.id; lost = null; drawLost(`lost:open:${was}`); }
});
// How long one Face ID covers this device (the grace window), and, while one is open, one quiet line saying until when.
// Only where Face ID works (https, a passkey added): elsewhere there is no window to speak of. Changing it asks for
// Face ID, always (the server never lets a window cover its own length).
// The owner, 20 Dec: 15 minutes is too short, "maybe hours". The server takes 0 to 720 minutes and defaults to 240.
const GRACE_PICKS = [0, 15, 60, 240, 720];
let graceMin = null; // the length in minutes, once known
// 15 → "15 minutes", 60 → "1 hour", 240 → "4 hours"; a length set elsewhere (90) stays in minutes.
const graceSpan = m => m % 60 ? `${m} minute${m === 1 ? '' : 's'}` : m === 60 ? '1 hour' : `${m / 60} hours`;
const gracePick = m => m ? `Every ${m === 60 ? 'hour' : graceSpan(m)}` : 'Every time';
// "02:10", or "02:10 tomorrow" when the window runs past midnight.
const graceEnds = ms => {
  const t = new Date(ms), now = new Date();
  const hm = t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return t.toDateString() === now.toDateString() ? hm : `${hm} tomorrow`;
};
const graceHtml = () => {
  const picks = graceMin === null || GRACE_PICKS.includes(graceMin) ? GRACE_PICKS : [...GRACE_PICKS, graceMin].sort((a, b) => a - b);
  const until = graceOpen() ? graceEnds(graceUntilMs) : '';
  return `<div class="field s-grace"><label class="field-label" for="s-grace">Ask for Face ID</label>
    <span class="act-select"><select class="input" id="s-grace" name="grace"${graceMin === null ? '' : ` data-v="${graceMin}"`}${graceMin === null ? ' disabled aria-busy="true"' : ''}>${graceMin === null ? '<option>Reading…</option>' : picks.map(m => `<option value="${m}"${m === graceMin ? ' selected' : ''}>${esc(gracePick(m))}</option>`).join('')}</select>${I('chevron-down')}</span>
    ${until ? `<p class="field-help" id="s-grace-until">Face ID covers approvals on this device until <span class="num">${esc(until)}</span>.</p>` : ''}</div>`;
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pk-add], [data-pk-remove]');
  if (!b) return;
  const text = b.textContent;
  b.disabled = true;
  try {
    if (b.hasAttribute('data-pk-add')) {
      b.setAttribute('aria-busy', 'true'); b.textContent = 'Waiting for Face ID…';
      await pkAdd(devs?.find(d => d.current)?.label || 'Passkey');
      toast('Face ID added. Next time, sign in with it.');
    } else {
      const label = pks.find(k => k.id === b.dataset.pkRemove)?.label || 'that passkey';
      await pkSigned('remove', { id: b.dataset.pkRemove });
      toast(`Removed Face ID for ${label}`);
    }
  } catch (x) { toast(x.message, { error: true }); }
  if (b.isConnected) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = text; }
  await loadDevs(true);
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-dev-retry]');
  if (!b) return;
  b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Trying…';
  await loadDevs(true);
  // Still here when the same failure redraws nothing new: the button comes back for another go.
  if (b.isConnected) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = 'Try again'; }
});
async function devPost(path, body) {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Atelier': '1' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'Couldn’t sign that device out. Try again.');
  return j;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-dev-end], [data-dev-others]');
  if (!b) return;
  b.disabled = true;
  try {
    if (b.hasAttribute('data-dev-others')) { const j = await devPost('/api/sessions/end-others'); toast(j.ended === 1 ? 'Signed out 1 other device' : `Signed out ${j.ended} other devices`); }
    else {
      const j = await devPost('/api/sessions/end', { id: b.dataset.devEnd });
      if (j.current) { location.reload(); return; }
      toast('Signed out that device');
    }
    await loadDevs(true);
  } catch (x) { toast(/fetch|network/i.test(x.message) ? 'Couldn’t reach Atelier. Nothing changed.' : x.message, { error: true }); b.disabled = false; }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pair]');
  if (!b) return;
  b.disabled = true;
  try { pairShown = await post({ action: 'pair-new' }); const out = document.getElementById('s-pair'); if (out) out.innerHTML = pairHtml(); }
  catch (x) { const out = document.getElementById('s-pair'); if (out) out.textContent = x.message; }
  finally { b.disabled = false; }
});

// How many agents work at once (Settings › Agents at once): the same single control on both Settings pages. value is a
// number, or 'off' for a project on the shared number; shared is that number, only where going back to it is possible.
// pc is given where the PC's number can cut this one short, which is said quietly and never refused.
function atOnceField({ name, label, value, shared = null, pc = null }) {
  const list = Array.from({ length: 12 }, (_, i) => i + 1);
  if (value !== 'off' && !list.includes(value)) list.push(value); // set by hand in the file: shown as it is
  const opt = (v, text) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(text)}</option>`;
  const n = value === 'off' ? shared : value, id = `s-${name.replace(/[^\w-]/g, '-')}`, over = pc !== null && n > pc;
  return `<div class="field s-atonce"><label class="field-label" for="${esc(id)}">${esc(label)}</label>
    <span class="act-select"><select class="input" id="${esc(id)}" name="${esc(name)}" data-was="${esc(value)}"${over ? ` aria-describedby="${esc(id)}-h"` : ''}>${shared === null ? '' : opt('off', `Shared number (${shared})`)}${list.map(v => opt(v, shared === null ? String(v) : `Its own: ${v}`)).join('')}</select>${I('chevron-down')}</span>
    ${over ? `<p class="field-help" id="${esc(id)}-h">Above the PC’s ${esc(pc)}, so no more than ${esc(pc)} run.</p>` : ''}</div>`;
}

const Settings = (() => {
  let mounted = '', parts = new Map(), io = null, pin = '', pinAt = 0;
  const TRUST = { strict: 'Strict', standard: 'Standard', loose: 'Loose' };
  const SHIP = { merge: 'straight to main', pr: 'draft pull requests', branch: 'local branches only' };
  const REPORT = { everything: 'Everything', daily: 'A daily digest', exceptions: 'Only exceptions' };
  const GATES = [['brief', 'Brief'], ['spec', 'Spec'], ['design', 'Design'], ['contracts', 'Contracts']];
  const THEME = { dark: 'Dark', light: 'Light', device: 'Follow this device' };
  const q = () => new URLSearchParams(location.hash.split('?')[1] || '');
  // The project whose Settings tab this is; '' on the page for every project.
  const aliasNow = () => { const [, kind, a, tab] = location.hash.split('?')[0].split('/'); return kind === 'p' && tab === 'settings' ? decodeURIComponent(a) : q().get('p') || ''; };
  const proj = a => (state?.projects || []).find(p => p.alias === a);
  const themePick = () => store.get('atelier-theme') || (!firstRun && isPhone() ? 'device' : 'dark');
  const setTheme = v => { if (v) store.set('atelier-theme', v); else try { localStorage.removeItem('atelier-theme'); } catch { /* private mode */ } applyTheme(); };

  // The versions of the project's settings as drawn (lib/dashboard.mjs, dialVersions); none on the page for every project.
  let vers = {};
  const radio = (name, val, title, sub, cur, tag = '') => `<label class="choice is-two"><input type="radio" name="${name}"${vAttr(vers[name])} value="${val}"${cur === val ? ' checked' : ''} data-say="${esc(title)}"><span><b>${title}${tag ? `<span class="tag">${tag}</span>` : ''}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  const amount = (key, label, val, unit, help) => `
    <div class="field" data-field="${key}">
      <label class="field-label" for="s-${key}">${label}</label>
      <span class="f-inline"><span class="f-unit ${unit === '$' ? 'is-pre' : 'is-post'}">${unit === '$' ? '<i>$</i>' : ''}<input class="input" id="s-${key}" name="${key}" inputmode="decimal" autocomplete="off" value="${esc(String(val ?? ''))}" data-amount="${key}"${vAttr(vers[key])} data-was="${esc(String(val ?? ''))}" aria-describedby="s-${key}-h">${unit === '%' ? '<i>%</i>' : ''}</span><span class="f-saved" aria-live="polite">${I('check')}<span>Saved</span></span></span>
      <span class="field-help" id="s-${key}-h">${help}</span>
    </div>`;
  const sec = (key, title, body, why = '') => `<section class="f-sec s-sec" id="ss-${key}" aria-labelledby="ss-${key}-h" data-r="${key}"><h2 id="ss-${key}-h" tabindex="-1">${title}</h2>${why ? `<p class="f-why">${why}</p>` : ''}${body}</section>`;
  const meter = (label, w, foot) => `<div class="meter"><div class="meter-head"><span>${label}</span><b>${w ? `${w.used}%` : '–'} <small>used</small></b></div><div class="meter-track${w && w.used >= 100 ? ' is-full' : ''}" role="img" aria-label="${w ? `${label}: ${w.used}% used${weekPace(w) ? `, even pace ${weekPace(w).at}%` : ''}` : `${label}: not known yet`}"><i style="--value:${w ? Math.min(100, w.used) : 0}%"></i>${w ? paceTick(w) : ''}</div><span class="meter-foot">${foot}</span></div>`;
  // The earned-trust reason in words (the server's why: "3/10 approvals and 3 overrule(s) (max 1) since the last change").
  const whyWords = s => {
    const m = String(s || '').match(/^(\d+)\/(\d+) approvals and (\d+) overrule\(s\) \(max (\d+)\) since the last change(?:, (\d+) open high-severity)?/);
    if (!m) return esc(s || '');
    const [, got, need, over, max, high] = m;
    return `${got} of ${need} approvals and ${over} overrule${over === '1' ? '' : 's'} (at most ${max}) since the last change${high ? `; ${high} serious audit finding${high === '1' ? ' is' : 's are'} still open` : ''}.`;
  };

  // Why the pacing holds (the server's pace.holdingWhy), with the sidebar's figures.
  const holdWhy = (pace, plan) => {
    const w = pace.holdingWhy || [], pc = x => `<span class="num">${x}</span> %`;
    if (w.includes('fiveHour')) return `The 5‑hour window is at ${pc(plan.fiveHour?.used ?? pace.fiveHour)}, past the ${pc(pace.fiveHour)} you set below.`;
    if (w.includes('sevenDay')) return `This week is at ${pc(plan.sevenDay?.used ?? pace.sevenDay)}, past the ${pc(pace.sevenDay)} you set below.`;
    if (w.includes('spread')) return `Today has used more than its share of the week (${pc(plan.sevenDay?.used ?? 0)} so far).`;
    return 'Your plan use is past the line you set below.';
  };

  // overview.version is the newest dashboard file's time (base 36 ms): when this version was installed.
  const installed = () => {
    const ms = parseInt(state.version || '', 36);
    if (!(ms > 0)) return '';
    const d = new Date(ms), today = new Date().toDateString() === d.toDateString();
    return `This version was installed ${today ? 'today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. `;
  };

  // Switching agents over: what they would lose (read only for this section, so no other screen pays for the check),
  // and why the last try was refused. A refusal names every project in the way, far more than a toast's 6 seconds
  // can be read in, so it stays until the owner tries again or leaves.
  let acctWarn = [], acctAt = 0, acctWhy = '';
  const onEvery = () => here() && !q().get('p');
  async function loadWarnings(force) {
    if (!force && Date.now() - acctAt < 30_000) return;
    acctAt = Date.now();
    try {
      const r = await fetch('/api/agent-account', { credentials: 'same-origin' });
      if (!r.ok) return;
      acctWarn = (await r.json()).warnings || [];
    } catch { return; /* offline: what was shown stays, and the next visit asks again */ }
    if (state && onEvery()) show();
  }
  addEventListener('hashchange', () => { if (!onEvery()) acctWhy = ''; });
  // One sentence a line. A full stop inside a quoted task title doesn't end one.
  const sentences = text => String(text).split(/(?<=[.!?]\)?) +/).reduce((out, s) => {
    if (out.length && out.at(-1).split('"').length % 2 === 0) out[out.length - 1] += ` ${s}`; else out.push(s);
    return out;
  }, []);
  const whyHtml = () => {
    const [first, ...rest] = sentences(acctWhy);
    return `<div class="acct-why" role="alert"><p class="field-error">${I('alert')}<span>${esc(first)}</span></p>${rest.map(s => `<p class="field-help">${/ can't work under the agents' own account yet\.$/.test(s) ? `<b>${esc(s)}</b>` : esc(s)}</p>`).join('')}</div>`;
  };

  // What a switch-over waits for: up to three running tasks by name, then how many more. Titles are written by agents,
  // so they are escaped, and cut short because a lead's title can be a whole brief.
  const waitList = a => {
    const shown = a.tasks || [], more = a.running - shown.length;
    const name = t => (t.title.length > 90 ? `${t.title.slice(0, 89).trimEnd()}…` : t.title);
    const lines = shown.map(t => `${esc(name(t))}${t.project ? ` · ${esc(t.project)}` : ''}`);
    return !shown.length ? '' : `<p class="field-help acct-tasks">${[...lines, ...(more > 0 ? [`and ${more} more`] : [])].join('<br>')}</p>`;
  };

  // The agents' own Windows account and its Claude sign-in (overview.agentAccount; agent-account design, step 9):
  // one line, its dot coloured by meaning (green signed in, red needs you, none while it simply isn't in use yet),
  // and one quiet line of what to do. An older server sends nothing, and the section stays out.
  const acctLine = a => {
    const S = {
      none: ['', 'Agents run as you.', 'Their own Windows account keeps your secrets and approvals out of their reach. It’s a one-time setup on your PC.'],
      ready: ['', 'Agents still run as you. Their own account is set up.', a.running ? 'If you switch now, new tasks in every project wait until these finish, which can take an hour or more.' : 'Switching over waits for running tasks to finish.'],
      'signed-in': ['done', 'Agents run as their own account, signed in to your Claude plan.', a.signedAt ? `Sign-in last renewed ${esc(longAgo(a.signedAt))}.` : ''],
      'signed-out': ['needs', 'The agents’ account isn’t signed in to Claude yet.', 'Agents can’t run until it is. Sign in once on your PC, in the window opened as the agents’ account.'],
      expired: ['needs', 'The agents’ Claude sign-in has expired.', `Agents can’t run until you sign in again on your PC, in the window opened as the agents’ account.${a.since ? ` It stopped working ${esc(longAgo(a.since))}.` : ''}`],
    }[a.state];
    if (!S) return '';
    let [dot, line, help] = S;
    // Asked for, and waiting on running tasks: say what it waits for, and offer to cancel instead of switching again.
    const switching = a.state === 'ready' && a.switching;
    if (switching) [line, help] = ['Switching agents to their own account.', a.running ? 'No new task starts in any project until these finish.' : 'No task is running now, so the switch finishes shortly. No new task starts until it does.'];
    // The switch-over, once the server can do it (a.canSwitch): one step on, one step back (confirmed) when on.
    // Cancelling needs no confirm: nothing has changed yet.
    const btn = !a.canSwitch ? '' : switching
      ? `<button class="btn btn-secondary" type="button" data-sa="acct-cancel">${I('x')}Cancel the switch</button>`
      : a.state === 'ready'
      ? `<button class="btn btn-primary" type="button" data-sa="acct-on">${I('play')}Switch agents to their own account</button>`
      : a.state === 'none' ? '' : `<button class="btn btn-secondary" type="button" data-sa="acct-off">${I('refresh')}Run agents as you again…</button>`;
    // Signing in again after an expiry: the button, then what its run is doing or said (a.signin).
    const s = a.signin;
    const signIn = a.state !== 'expired' || s?.running ? ''
      : `<button class="btn btn-primary" type="button" data-sa="acct-signin" data-since="${esc(a.since || '')}">${I('play')}Sign the agents in again</button>`;
    const said = !s ? '' : `<p class="field-help" role="status">${s.running ? 'A sign-in window is opening on your PC as the agents’ account. Sign in there, then type /exit.' : esc(cap1(s.result || ''))}</p>`;
    // Under the Switch button: why it was refused, then what switching would cost.
    const off = (a.state === 'ready' || a.state === 'none') && !switching;
    const why = off && acctWhy ? whyHtml() : '';
    const lost = off && a.state === 'ready' ? acctWarn.map(w => `<p class="field-help">${esc(w)}</p>`).join('') : '';
    return `<p class="s-hold" role="status"><span class="dot${dot ? ` dot-${dot}` : ''}" aria-hidden="true"></span><span><b>${line}</b></span></p>${help ? `<p class="field-help">${help}</p>` : ''}${a.state === 'ready' ? waitList(a) : ''}${said}${signIn || btn ? `<div class="f-actions">${signIn}${btn}</div>` : ''}${why}${lost}`;
  };

  // The two shared numbers, then one row per open project. A row on the shared number gets no "above the PC" note: the
  // shared field already says it once.
  const atOnceAll = ({ pc, each }) => {
    const open = (state.projects || []).filter(p => !p.error && !p.closed);
    return `${atOnceField({ name: 'atonce-pc', label: 'Most at once on this PC', value: pc })}
      ${atOnceField({ name: 'atonce-each', label: 'Each project, unless you set its own', value: each, pc })}
      ${open.length ? `<div class="s-slots">${open.map(p => atOnceField({ name: `atonce:${p.alias}`, label: p.alias, value: p.parallel || 'off', shared: each, pc: p.parallel ? pc : null })).join('')}</div>` : ''}`;
  };

  // ── Every project ──
  function global() {
    const C = counts(), plan = C?.plan || {}, pace = state.pace || {}, t = state.atelierToday || {};
    const upd = plan.savedAt ? ` Updated ${longAgo(new Date(plan.savedAt * 1000).toISOString())}.` : '';
    const pw = planWords(plan, pace);
    const tokens = ((t.tokens || 0) + (t.liveTokens || 0)) / 1e6;
    const holding = pace.holdingUntil
      ? `<p class="s-hold is-holding" role="status">${I('refresh')}<span><b>Holding new work until ${esc(resetAt(pace.holdingUntil))}.</b> ${holdWhy(pace, plan)} Running tasks finish first.</span></p>`
      : `<p class="s-hold" role="status"><span class="dot dot-done" aria-hidden="true"></span><span>Not holding: work runs as planned.</span></p>`;
    const rows = (state.projects || []).filter(p => !p.error).map(p => `<a class="p-row" href="${Rows.to(p.alias, 'settings')}">${Office.dotOf(p.lead?.running ? 'active' : '', p.lead?.running ? 'Lead on' : 'Lead off')}<span class="t"><b>${esc(p.alias)}</b><span class="s">${TRUST[p.trust] || cap1(p.trust)} gating · ${money(p.budget?.day)} a day · ${SHIP[p.autonomy] || esc(p.autonomy)}</span></span><span class="m">${I('chevron-right')}</span></a>`).join('');
    return [
      ['plan', 'Claude plan', `
        <div class="s-meters">${meter('This week', plan.sevenDay, pw.week ? `${esc(pw.week.rest)}${upd}` : 'Shows after the first run')}</div>
        <p class="field-help s-spent">Atelier spent <b class="num">${money(C?.spentToday)}</b> today so far${C?.working ? `, including work still running; ${C.working} agent${C.working === 1 ? ' is' : 's are'} still working, so it will rise` : ''}. <span class="num">${tokens.toFixed(1)}</span> M tokens. API-equivalent cost, not a bill.</p>
        ${holding}
        <label class="f-switch"><span>Hold work to save the plan<small>Off: no team is ever paused for plan usage. The numbers below stay, ready for when it's back on.</small></span><input type="checkbox" name="pacing"${pace.enabled !== false ? ' checked' : ''} data-say="Hold work to save the plan"></label>
        <div class="s-pace"${pace.enabled === false ? ' hidden' : ''}>
        ${!(pace.fiveHour > 0) ? '' : amount('fiveHour', 'Pause Atelier at this much of the 5‑hour window', pace.fiveHour, '%', plan.fiveHour?.measured ? `New work waits until the last 5 hours drop back under it. Running tasks finish. 100% is $${plan.fiveHour.window} of work.` : 'New work waits until the window resets. Running tasks finish.')}
        ${amount('sevenDay', 'Pause Atelier at this much of the week', pace.sevenDay, '%', 'Atelier stops there, so the rest of the week stays yours.')}
        <label class="f-switch"><span>Spread work evenly over the week<small>Holds work when today has used more than its share.</small></span><input type="checkbox" name="spread"${pace.spread ? ' checked' : ''} data-say="Spread work evenly"></label>
        </div>`,
        'Shared by every project, and by your own chats and Claude Code sessions. Atelier paces itself so the plan lasts.'],
      ...(state.agentsAtOnce ? [['atonce', 'Agents at once', atOnceAll(state.agentsAtOnce), 'The PC number always wins: a project set to 5 runs fewer when the PC is full. Lowering a number never stops running tasks.']] : []),
      ['look', 'Appearance', `<fieldset class="f-sec"><legend class="sr-only">Theme</legend><div class="f-row3">${Object.entries(THEME).map(([k, v]) => radio('theme', k, v, '', themePick())).join('')}</div></fieldset>`,
        'Kept in this browser only.'],
      ['device', 'Devices', `${devsHtml()}<div class="s-pair" id="s-pair">${pairHtml()}</div>`,
        'Each device signs in once and stays signed in until 30 days after it was last used (3 days if it is only used on its first day). To add your phone, turn on Tailscale there, then get a code here.'],
      ...(state.agentAccount ? [['agents', 'Agents’ account', acctLine(state.agentAccount)]] : []),
      ['projects', 'Each project', rows ? `<div class="p-rows">${rows}</div>` : `<p class="s-p">No projects yet. <a class="link" href="#/new">Start one</a>.</p>`,
        'Approvals, gating, money, shipping and the team are set per project.'],
      ['about', 'About', `<p class="s-p">${installed()}The dashboard reloads itself when a new version is installed.</p>`],
    ];
  }

  // The lead's model: 'off' is the default, Opus 5.6. A model set from the command line that isn't offered here still
  // shows as itself, so the page never claims the default while the lead is on something else.
  const LEAD_MODELS = [['off', 'Opus 5.6'], ['sonnet', 'Sonnet'], ['fable', 'Fable']];
  const leadPick = p => {
    const cur = p.leadModel || 'off';
    const list = LEAD_MODELS.some(([v]) => v === cur) ? LEAD_MODELS : [...LEAD_MODELS, [cur, cur]];
    return `<div class="field s-model"><label class="field-label" for="s-leadModel">Lead’s model</label>
      <span class="act-select"><select class="input" id="s-leadModel" name="leadModel"${vAttr(vers.leadModel)} aria-describedby="s-leadModel-h">${list.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${I('chevron-down')}</span>
      <p class="field-help" id="s-leadModel-h">It takes effect the next time the lead starts.</p></div>`;
  };

  // ── One project: every setting is a line that says what it is set to, and opens in place to change it ──
  const WORDS = {
    trust: { strict: ['Strict', 'You approve every phase, and every task before it starts.', 'Strict: you approve each task'], standard: ['Standard', 'You approve the phases ticked above. Tasks start by themselves.', 'Standard: tasks start by themselves'], loose: ['Loose', 'You approve the brief. The lead takes the rest and writes it down.', 'Loose: you approve the brief only'] },
    autonomy: { merge: ['Straight in, after review', 'Checked work goes into the project by itself.'], pr: ['You merge each one', 'It waits on GitHub as a draft pull request.'], branch: ['Stays on this PC', 'Nothing goes to GitHub.'] },
    reporting: { everything: ['Everything', 'Every event reaches you.'], daily: ['Once a day', 'One summary each day.'], exceptions: ['Only what matters', 'What needs you, and what went wrong.'] },
    summaryStyle: { plain: ['Plain words', 'What it means for the product.'], technical: ['Technical', 'Files, tests and changes in full.'] },
  };
  const wordOf = (k, v) => WORDS[k][v]?.[2] || WORDS[k][v]?.[0] || esc(cap1(String(v || '')));
  const line = (key, name, value, inner, red) => `<details class="set" id="set-${key}" data-key="set-${key}" data-r="${key}"><summary><b>${name}</b><span class="v${red ? ' is-needs' : ''}">${value}</span>${I('chevron-down')}</summary><div class="in">${inner}</div></details>`;
  // -> [[heading, [[key, html], …]], …]
  function one(p) {
    const a = p.alias, A = esc(a), S = counts()?.projects[a] || {}, sg = p.suggestion, N = p.metrics || {}, gates = GATES.map(g => g[0]).filter(g => (p.ownerGates || []).includes(g));
    const working = new Set((p.team?.agents || []).filter(x => x.state === 'working').map(x => (x.role || x.who || '').toLowerCase())), model = r => r.model || (r.role === 'reviewer' ? p.reviewer?.model : '');
    const earned = dial => (sg?.dial !== dial ? '' : sg.ready ? `<p class="s-earned">${I('outcome')}<span><b>The team has earned ${WORDS[dial][sg.to]?.[0] || esc(sg.to)}.</b> ${whyWords(sg.why)}</span></p>` : `<p>Next to earn: ${WORDS[dial][sg.to]?.[0] || esc(sg.to)}. So far ${whyWords(sg.why).replace(/^./, c => c.toLowerCase())}</p>`);
    const pick = (key, name) => [key, line(key, name, wordOf(key, p[key]), `<div class="choices" role="radiogroup" aria-label="${name}">${Object.entries(WORDS[key]).map(([v, [t, s]]) => radio(key, v, t, s, p[key], sg?.ready && sg.dial === key && sg.to === v ? 'earned' : '')).join('')}</div>${earned(key)}`)];
    const lead = p.leadModel || 'off', at = state.agentsAtOnce, off = p.autonomy === 'branch', gh = !off && p.github?.problem, item = gh && (state.queue || []).find(x => x.kind === 'github' && x.project === a);
    return [
      ['What you approve', [
        ['gates', line('gates', 'Phases', gates.length ? `You approve ${Rows.and(gates.map(g => `the ${g}`))}` : 'The lead approves every phase', `<div class="f-checks">${GATES.map(([k, t]) => `<label class="f-check"><input type="checkbox" name="gate"${vAttr(vers.ownerGates)} value="${k}"${gates.includes(k) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div><p>The lead approves the rest and writes it down; the auditor still checks after every phase. Your charter is always yours.</p>`)],
        pick('trust', 'How much the lead may do alone')]],
      ['Money', [
        ['day', line('day', 'Limit for a day', money(p.budget?.day), amount('budgetDay', 'Limit for a day', p.budget?.day, '$', `For the whole team, the lead included. ${money(S.spentToday)} spent today${S.atLimit ? ', at the limit' : ''}. It starts again at midnight.`))],
        ['task', line('task', 'Limit for a task', money(p.budget?.task), amount('budgetTask', 'Limit for a task', p.budget?.task, '$', 'At the limit the lead decides whether to give it more.'))]]],
      ['How work reaches you', [pick('autonomy', 'Finished work'), pick('reporting', 'Reports'), pick('summaryStyle', 'Written in')]],
      ['The team', [
        ['model', line('model', 'The lead’s model', esc(LEAD_MODELS.find(([v]) => v === lead)?.[1] || lead), leadPick(p))],
        ...(at ? [['atonce', line('atonce', 'Tasks at once', p.parallel ? `Up to ${esc(p.parallel)}` : `Up to ${esc(at.each)}, as in every project`, `${atOnceField({ name: `atonce:${a}`, label: 'Tasks at once', value: p.parallel || 'off', shared: at.each, pc: at.pc })}<p>Your PC runs at most ${esc(at.pc)} in all projects together. A lower number never stops running tasks.</p>`)]] : []),
        ['team', line('team', 'Who is on it', Rows.many((p.roster || []).length, 'role'), `<table class="s-team"><thead><tr><th scope="col">Role</th><th scope="col">Files it owns</th><th scope="col">Model</th></tr></thead><tbody>${(p.roster || []).map(r => `<tr><th scope="row"><span class="dot${working.has(r.role) ? ' dot-active' : ''}" aria-hidden="true"></span>${esc(Rows.roleOf(r.role))}${working.has(r.role) ? '<span class="sr-only">, working</span>' : ''}</th><td>${r.owns?.length ? esc(r.owns.join(', ')) : 'Reads everything, writes nothing'}</td><td>${model(r) ? esc(cap1(model(r))) : 'Set per task'}</td></tr>`).join('')}</tbody></table>`)]]],
      ['About this project', [
        ['numbers', line('numbers', 'Numbers and folder', N.approvals || N.overrules ? `${Rows.many(N.approvals || 0, 'approval')}, ${N.overrules || 'none'} overruled` : 'Nothing to count yet', `<dl class="s-dl"><dt>Your approvals</dt><dd class="num">${N.approvals ?? 0}</dd><dt>Overruled by you</dt><dd class="num">${N.overrules ? Rows.many(N.overrules, 'time') : 'Never yet'}</dd><dt>The auditor was right</dt><dd class="num">${p.hit?.judged ? `${p.hit.confirmed} of ${p.hit.judged} times` : 'No findings judged yet'}</dd><dt>All the tests</dt><dd>${p.suite ? `<code>${esc(p.suite)}</code>` : 'Not set yet: the lead sets it'}</dd><dt>Folder</dt><dd><code>${esc(p.repo || '')}</code></dd></dl>`)],
        ['github', line('github', 'GitHub', off ? 'Not used' : gh ? 'Not getting through' : p.github ? 'Connected' : 'Nothing sent yet', off ? '<p>Finished work stays on this PC, as you chose under Finished work.</p>' : gh ? `<p>${esc(Rows.stop(cap1(String(gh))))} The work is safe on this PC meanwhile.</p>${item ? `<a class="btn btn-secondary" href="${Rows.inbox(item)}">See how to fix it</a>` : ''}` : '<p>Finished work is copied to GitHub.</p>', !!gh)],
        ['close', p.closed
          ? line('close', 'Closed', `On ${esc(day(p.closed))}`, `<p>Its lead is off, nothing goes to GitHub, and it stays out of your Inbox, the sidebar and the Office. Its history stays here.</p><button class="btn btn-secondary" type="button" data-sa="reopen">${I('refresh')}Reopen it</button>`)
          : line('close', 'Close the project', 'When you’re done with it', `<p>The lead stops, nothing more goes to GitHub, and it leaves your Inbox, the sidebar and the Office. Its history stays, and you can reopen it any time.</p><button class="btn btn-secondary" type="button" data-sa="close">${I('x')}Close ${A}</button>`)]]],
    ];
  }
  // Drawn in the box the project's page keeps for it; the page around it says loading, unknown and not reached.
  function showOne(a) {
    const box = document.querySelector('#view [data-host="settings"]'), p = proj(a);
    if (!box || !p) return;
    if (p.error) { mounted = ''; box.innerHTML = loadError(`Settings for ${a}`); return; }
    vers = p.versions || {};
    const groups = one(p), regions = groups.flatMap(g => g[1]), root = box.querySelector('.sets');
    if (mounted === a && root) return patch(root, regions);
    mounted = a; parts = new Map(regions); io?.disconnect(); io = null;
    box.innerHTML = `<div class="sets" data-a="${esc(a)}"><form class="pp sets2 s-form" novalidate>${groups.map(([h, l]) => `<section class="s-group"><h2>${h}</h2><div>${l.map(x => x[1]).join('')}</div></section>`).join('')}
      <p class="p-quiet">${p.closed ? '' : 'To restart or stop the lead, use its button at the top of the page. '}<a class="link" href="#/settings">Settings for every project</a></p></form></div>`;
  }
  // #/p/<alias>/settings/<key>: that line, open and in sight.
  function openAt(key) {
    const s = $(`set-${key}`); if (!s) return;
    s.open = true; s.scrollIntoView({ block: 'center' }); s.querySelector('summary').focus({ preventScroll: true });
  }
  const head = () => `<header class="hf-head" data-r="head"><h1>Settings</h1><span class="hf-sum">For every project</span><span class="end">${liveLine()}${talkBtn('')}</span></header>`;

  function show() {
    const a = aliasNow(), view = $('view'), key = '*';
    if (a) return showOne(a);
    loadDevs(mounted !== key);
    if (state.agentAccount?.state === 'ready' && !state.agentAccount.switching) loadWarnings(mounted !== key);
    vers = {};
    const S = global(), regions = [['head', head()], ...S.map(x => [x[0], sec(...x)])];
    const root = view.querySelector(':scope > .sets');
    if (mounted === key && root) { patch(root, regions); return; }
    mounted = key; parts = new Map(regions);
    const nav = `<nav class="s-nav" aria-label="Settings sections">${S.map(([k, t], i) => `<a class="nav-item" href="#ss-${k}" data-sec="${k}"${i === 0 ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</nav>`;
    view.innerHTML = `<div class="scr sets" data-a="">${regions[0][1]}<div class="hf-body"><div class="s-grid">${nav}<form class="f-form s-form" novalidate>${regions.slice(1).map(r => r[1]).join('')}</form></div></div></div>`;
    follow();
  }

  // Replace a section whose words changed, unless it is being typed in or is saving; focus stays on the same control.
  function patch(root, regions) {
    keepPlace(() => {
      for (const [r, html] of regions) {
        if (parts.get(r) === html) continue;
        const old = root.querySelector(`[data-r="${r}"]`);
        if (!old || old.hasAttribute('data-hold')) continue;
        const f = document.activeElement;
        if (old.contains(f) && f.matches('input:not([type=radio]):not([type=checkbox])')) continue;
        const sel = !old.contains(f) ? '' : f.name ? `[name="${CSS.escape(f.name)}"]${f.type === 'radio' || f.name === 'gate' ? `[value="${CSS.escape(f.value)}"]` : ''}` : f.dataset.sa ? `[data-sa="${f.dataset.sa}"]` : old.matches('details') ? 'summary' : 'h2';
        const tpl = document.createElement('template'); tpl.innerHTML = html;
        const el = tpl.content.firstElementChild;
        if (old.open) el.open = true; // a line the owner opened stays open
        old.replaceWith(el); parts.set(r, html);
        if (sel) (el.querySelector(sel) || el.querySelector('h2, summary')).focus({ preventScroll: true });
      }
    });
    if (io) root.querySelectorAll('.s-sec').forEach(s => io.observe(s));
  }

  // The section nav follows the scroll (desk only); a link scrolls to its section and moves focus to its heading.
  function follow() {
    io?.disconnect();
    const links = [...document.querySelectorAll('.s-nav [data-sec]')];
    // Current = the last section whose top has passed 30 % of the view; the first at the top of the page, the last at the end.
    io = new IntersectionObserver(() => {
      const top = pin && $(`ss-${pin}`)?.getBoundingClientRect().top;
      if (pin && (Date.now() - pinAt < 1000 || (top >= 0 && top < innerHeight * 0.8))) return; // still scrolling there, or still on screen
      pin = '';
      const secs = [...document.querySelectorAll('.sets .s-sec')];
      const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2; // the last ones can't scroll up to 30 %
      const cur = scrollY < 8 ? secs[0] : end ? secs.at(-1) : secs.filter(s => s.getBoundingClientRect().top < innerHeight * 0.3).pop() || secs[0];
      links.forEach(l => (`ss-${l.dataset.sec}` === cur?.id ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current')));
    }, { threshold: [0, 0.25, 0.5, 0.75, 1], rootMargin: '0px 0px -70% 0px' });
    document.querySelectorAll('.sets .s-sec').forEach(s => io.observe(s));
  }

  // ── Saving ──
  const A = () => document.querySelector('.sets')?.dataset.a || '';
  const hold = (el, on) => el?.closest('[data-r]')?.toggleAttribute('data-hold', on);
  const fail = e => /fetch|network/i.test(e.message) ? 'Couldn’t reach Atelier. Nothing was saved.' : cap1(e.message);
  function toastUndo(text, undo) {
    const box = $('toasts');
    box.innerHTML = `<div class="toast toast-success" role="status"><span class="tick">${I('check')}</span><span class="toast-text">${esc(text)}</span>${undo ? '<button class="toast-action" type="button" data-sa="undo">Undo</button>' : ''}<span class="toast-life" aria-hidden="true"></span></div>`;
    const t = box.firstChild;
    let left = 6000, started = Date.now(), timer;
    const close = () => { if (t.isConnected) t.remove(); };
    const run = () => { started = Date.now(); clearTimeout(timer); timer = setTimeout(close, left); };
    const pause = () => { clearTimeout(timer); left = Math.max(1500, left - (Date.now() - started)); };
    t.addEventListener('pointerenter', pause); t.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) pause(); });
    t.addEventListener('pointerleave', () => { if (!t.contains(document.activeElement)) run(); });
    t.addEventListener('focusout', e => { if (!t.contains(e.relatedTarget) && !t.matches(':hover')) run(); });
    t.querySelector('[data-sa="undo"]')?.addEventListener('click', () => { clearTimeout(timer); close(); undo(); });
    toastKit(t, () => { clearTimeout(timer); close(); });
    run();
  }
  // The next draw replaces this section, even if it reads as it did before: the control was touched since.
  const stale = el => parts.delete(el.closest('[data-r]')?.dataset.r);
  // Send one setting, at the version it was drawn with; on failure put the control back and say why. -> { version } as
  // saved (what an Undo must name), or null.
  // Saves still on their way, one per project and setting. A version is made from a setting's name and value only, so
  // two projects at the same value share it: one remembered longer, or across projects, would send a version the owner
  // was never shown, and get an old screen accepted (review of 6xg7).
  const sending = {};
  const settingKey = body => `${body.project || ''} ${body.dial || body.action}`;
  // A section stays held, not redrawn, while another save of the same setting is still to come back.
  const release = (el, body) => { if (!sending[settingKey(body)]) hold(el, false); };
  // Post one setting at the version drawn on its control. Only a choice made while the last save of the same setting is
  // still on its way follows on from it: that control was drawn before the save could say its new version.
  // -> { sent, to }: the version sent, and the one the server says it made.
  function postSetting(body) {
    const key = settingKey(body), before = sending[key];
    const mine = (async () => {
      const last = await before?.catch(() => null);
      const sent = last?.drawn.includes(body.version) ? last.to : body.version;
      let to;
      await post({ ...body, version: sent }, { reply: j => { to = j.version; } });
      // Every version this run of quick choices has drawn or made, so a third one is followed too.
      return { sent, to, drawn: to ? [...(last?.drawn || []), body.version, to] : [] };
    })();
    sending[key] = mine;
    const forget = () => { if (sending[key] === mine) delete sending[key]; };
    mine.then(forget, forget);
    return mine;
  }
  async function save(el, body, putBack) {
    hold(el, true);
    try {
      const { sent, to } = await postSetting(body);
      // Only onto this setting's controls, and only if they are this project's: another may be on screen by now.
      if (to && A() === (body.project || '')) document.querySelectorAll(`.sets [name="${CSS.escape(el.name)}"][data-v]`).forEach(x => { if (x.dataset.v === sent) x.dataset.v = to; });
      stale(el);
      return { version: to };
    } catch (e) {
      putBack?.(); toast(isChanged(e) ? saidChanged(e) : fail(e), { error: true });
      if (isChanged(e)) stale(el);
      return null;
    } finally { release(el, body); redraw(); }
  }
  const DIAL_SEC = { trust: 'How much the lead may do alone', autonomy: 'Finished work', reporting: 'Reports', summaryStyle: 'Written in' };

  document.addEventListener('change', async e => {
    const t = e.target;
    if (!t.closest?.('.sets .s-form') || t.dataset.amount) return;
    const a = A(), p = a && proj(a), where = a ? ` for ${a}` : '';
    if (t.name === 'theme') {
      const was = store.get('atelier-theme');
      setTheme(t.value);
      return toastUndo(`Saved on this device. Appearance: ${THEME[t.value]}`, () => { setTheme(was); const r = document.querySelector(`.sets input[name="theme"][value="${themePick()}"]`); if (r) r.checked = true; });
    }
    if (t.name === 'pacing') {
      const on = t.checked, box = document.querySelector('.sets .s-pace'), show = v => { if (box) box.hidden = !v; };
      const back = () => { t.checked = !on; show(!on); };
      show(on);
      if (await save(t, { action: 'pace', enabled: on }, back)) toastUndo(`Saved. Hold work to save the plan: ${on ? 'on' : 'off'}`, () => { back(); save(t, { action: 'pace', enabled: !on }, () => { t.checked = on; show(on); }); });
      return;
    }
    if (t.name === 'spread') {
      const on = t.checked, back = () => { t.checked = !on; };
      if (await save(t, { action: 'pace', spread: on }, back)) toastUndo(`Saved. Spread work evenly: ${on ? 'on' : 'off'}`, () => { back(); save(t, { action: 'pace', spread: !on }, () => { t.checked = on; }); });
      return;
    }
    // How long one Face ID lasts: post() asks for Face ID (never covered by a window). No Undo: that would ask again.
    if (t.name === 'grace') {
      const m = Number(t.value), was = graceMin, back = () => { t.value = String(was); };
      if (await save(t, { action: 'owner-grace', minutes: m, version: t.dataset.v }, back)) {
        graceMin = m;
        toast(m ? `Saved. One Face ID now covers ${graceSpan(m)} on this device.` : 'Saved. Face ID is now asked for every approval.');
      }
      return;
    }
    // Agents at once: a row on the every-project page names its project, so this comes before "one project only".
    if (t.name.startsWith('atonce')) {
      const own = t.name.startsWith('atonce:') ? t.name.slice('atonce:'.length) : '', key = t.name === 'atonce-pc' ? 'pc' : 'each';
      const read = x => (x === 'off' ? 'off' : Number(x)), v = read(t.value), was = read(t.dataset.was);
      const body = x => (own ? { action: 'agents', project: own, slots: x } : { action: 'agents', [key]: x });
      const pick = x => { const s = document.querySelector(`.sets select[name="${CSS.escape(t.name)}"]`); if (s) { s.value = String(x); s.dataset.was = String(x); } };
      // No Undo back to a number set by hand outside 1 to 12: the server only takes those.
      const back = was === 'off' || (Number.isInteger(was) && was >= 1 && was <= 12) ? () => { pick(was); save(t, body(was), () => pick(v)); } : null;
      const said = own ? `Saved for ${own}. Agents at once: ${v === 'off' ? 'the shared number' : v}` : `Saved. ${key === 'pc' ? 'Most at once on this PC' : 'Each project, unless you set its own'}: ${v}`;
      if (await save(t, body(v), () => pick(was))) { t.dataset.was = String(v); toastUndo(said, back); }
      return;
    }
    if (!p) return;
    if (t.name === 'leadModel') {
      const was = p.leadModel || 'off', v = t.value;
      const pick = x => { const s = document.querySelector('.sets select[name="leadModel"]'); if (s) s.value = x; };
      // No Undo back to a model set from the command line: the server only takes the three offered.
      let done = null;
      const back = !LEAD_MODELS.some(([x]) => x === was) ? null : () => { pick(was); save(t, { action: 'dial', project: a, dial: 'leadModel', value: was, version: done.version }, () => pick(v)); };
      const name = t.selectedOptions[0].text;
      if ((done = await save(t, { action: 'dial', project: a, dial: 'leadModel', value: v, version: t.dataset.v }, () => pick(was)))) toastUndo(`Saved${where}. Lead’s model: ${name}`, back);
      return;
    }
    if (t.name === 'gate') {
      const list = () => [...document.querySelectorAll('.sets input[name="gate"]:checked')].map(x => x.value);
      const now = list(), was = p.ownerGates || [], back = () => document.querySelectorAll('.sets input[name="gate"]').forEach(x => { x.checked = was.includes(x.value); });
      const said = `You approve the ${t.value}: ${t.checked ? 'on' : 'off'}`;
      const done = await save(t, { action: 'dial', project: a, dial: 'ownerGates', value: now.join(','), version: t.dataset.v }, back);
      if (done) toastUndo(`Saved${where}. ${said}`, () => { back(); save(t, { action: 'dial', project: a, dial: 'ownerGates', value: was.join(','), version: done.version }); });
      return;
    }
    if (DIAL_SEC[t.name]) {
      const was = p[t.name], v = t.value;
      const pick = x => { const r = document.querySelector(`.sets input[name="${t.name}"][value="${CSS.escape(x)}"]`); if (r) r.checked = true; };
      const done = await save(t, { action: 'dial', project: a, dial: t.name, value: v, version: t.dataset.v }, () => pick(was));
      if (done) toastUndo(`Saved${where}. ${DIAL_SEC[t.name]}: ${t.dataset.say}`, () => { pick(was); save(t, { action: 'dial', project: a, dial: t.name, value: was, version: done.version }, () => pick(v)); });
    }
  });

  // Amounts save on Enter or on leaving the field, once they read as a number; nothing is sent until then.
  async function amountSave(inp) {
    if (inp.dataset.busy) return; // taking the focus off a refused amount mustn't send it again
    const k = inp.dataset.amount, isMoney = k.startsWith('budget'), v = inp.value.trim().replace(/^\$/, '').replace(/%$/, '').trim();
    const fld = inp.closest('.field'), help = `${inp.id}-h`;
    const err = (msg, at = inp) => {
      const inp = at, fld = inp.closest('.field'), help = `${inp.id}-h`;
      fld.querySelector('.field-error')?.remove();
      if (!msg) { inp.removeAttribute('aria-invalid'); inp.setAttribute('aria-describedby', help); return; }
      inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', `${help} ${inp.id}-e`);
      inp.closest('.f-inline').insertAdjacentHTML('afterend', `<span class="field-error" id="${inp.id}-e">${I('alert')}<span>${esc(msg)}</span></span>`);
    };
    const n = Number(v);
    const ok = isMoney ? /^\d+(\.\d{1,2})?$/.test(v) && n > 0 && n <= 10000 : /^\d+$/.test(v) && n >= 10 && n <= 100;
    if (!ok) return err(isMoney ? 'Enter an amount in dollars, like 40.' : 'Enter a percentage from 10 to 100.');
    err('');
    if (n === Number(inp.dataset.was)) return;
    const a = A();
    const body = isMoney ? { action: 'dial', project: a, dial: k, value: String(n), version: inp.dataset.v } : { action: 'pace', [k]: n };
    hold(inp, true);
    try {
      const { to } = await postSetting(body); // a second figure entered before this one is saved follows on from it
      if (to) inp.dataset.v = to;
      stale(inp);
      inp.dataset.was = String(n); inp.value = String(n);
      const s = fld.querySelector('.f-saved'); s.classList.add('is-on'); clearTimeout(s.t); s.t = setTimeout(() => s.classList.remove('is-on'), 2400);
    } catch (x) {
      if (!isChanged(x)) return err(fail(x));
      // Draw the section as it is now, then put the typed figure back in its box with why it wasn't saved. A section
      // being typed in is never redrawn (Tab has often moved to the next amount), so the cursor leaves it for a moment.
      const f = document.activeElement, other = f !== inp && inp.closest('[data-r]').contains(f) ? f : null;
      const kept = other && { id: other.id, value: other.value };
      for (const x of [inp, other]) if (x) x.dataset.busy = '1';
      (other || inp).blur(); hold(inp, false); stale(inp);
      await redraw();
      for (const x of [inp, other]) if (x) delete x.dataset.busy;
      const now = $(inp.id), cur = proj(a)?.budget?.[k === 'budgetDay' ? 'day' : 'task'];
      // Another project's Settings may be on screen by now, with boxes of the same names: nothing is put in those.
      if (A() !== a) return toast(`${a}’s budget changed to $${cur} since you opened it, so your figure wasn’t saved.`, { error: true });
      if (now) { now.value = inp.value; err(`This changed to $${cur} since you opened it, so your figure wasn’t saved.`, now); }
      const back = kept && $(kept.id);
      if (back) { back.value = kept.value; back.focus({ preventScroll: true }); }
    } finally { release(inp, body); redraw(); }
  }
  // Leaving the field, not 'change': after Enter saved, typing the old value back fires no change (it equals the value at focus).
  document.addEventListener('focusout', e => { if (e.target.closest?.('.sets') && e.target.dataset.amount) amountSave(e.target); });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest?.('.sets') && e.target.dataset.amount) { e.preventDefault(); amountSave(e.target); } });
  document.addEventListener('submit', e => { if (e.target.closest('.sets')) e.preventDefault(); });

  // ── The agents' account, closing and reopening a project, and the section nav (the lead's own are on its button) ──
  document.addEventListener('click', async e => {
    const nav = e.target.closest('.sets .s-nav [data-sec]');
    if (nav) {
      e.preventDefault();
      const h = $(`ss-${nav.dataset.sec}-h`);
      h?.closest('.s-sec').scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
      h?.focus({ preventScroll: true });
      document.querySelectorAll('.s-nav [data-sec]').forEach(l => (l === nav ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current')));
      pin = nav.dataset.sec; pinAt = Date.now(); // a picked section stays current while it is on screen, even one too short to reach 30 %
      return;
    }
    const b = e.target.closest('.sets [data-sa]');
    if (!b) return;
    const a = A();
    const go = async (body, done, busy, refused) => {
      const was = b.innerHTML; b.disabled = true; b.setAttribute('aria-busy', 'true'); if (busy) b.textContent = busy;
      await act(body, done, refused);
      if (b.isConnected) { b.disabled = false; b.removeAttribute('aria-busy'); b.innerHTML = was; }
    };
    // The version is what the page showed (agents on their own account or not), so a stale click changes nothing.
    if (b.dataset.sa === 'acct-signin') go({ action: 'agent-signin', version: b.dataset.since }, 'Opening a sign-in window on your PC', 'Opening…');
    if (b.dataset.sa === 'acct-on') {
      acctWhy = '';
      b.closest('[data-r]').querySelector('.acct-why')?.remove();
      hold(b, true); // the check takes a while: a refresh mustn't swap in a live button meanwhile
      // Not a Face ID refusal or a stale page (403, 409): those aren't about the switch, and toast as elsewhere.
      await go({ action: 'agent-account', on: true, version: 'false' }, 'Switching over. New tasks wait for the running ones to finish, then agents run as their own account', 'Switching…',
        x => { if (x.status === 403 || x.status === 409 || !onEvery()) return false; acctWhy = x.message; return true; });
      hold(b, false);
      parts.delete('agents'); // redraw even if it now says what it said before the click
      if (!onEvery()) return;
      show();
      if (acctWhy) { document.querySelector('.sets [data-sa="acct-on"]')?.focus({ preventScroll: true }); loadWarnings(true); refresh().catch(() => {}); }
    }
    // While a switch waits, agents are still not on their own account, so that is the version (false) this sends.
    if (b.dataset.sa === 'acct-cancel') go({ action: 'agent-account', on: false, version: 'false' }, 'Agents still run as you, and waiting tasks can start', 'Cancelling…');
    if (b.dataset.sa === 'acct-off' && confirm('Run agents as you again? They can reach your files and secrets again, as before the switch. You can switch back here.')) go({ action: 'agent-account', on: false, version: 'true' }, 'Agents run as you again', 'Switching back…');
    if (b.dataset.sa === 'close' && confirm(`Close ${a}? Its lead stops, nothing more is pushed, and it leaves your Inbox. You can reopen it here.`)) go({ action: 'project-close', project: a }, `Closed ${a}`, 'Closing…');
    if (b.dataset.sa === 'reopen') go({ action: 'project-close', project: a, reopen: true }, `Reopened ${a}. Start its lead when you want it working.`, 'Reopening…');
  });

  // Before the first overview: three skeleton blocks; if it doesn't come: the neutral notice (DESIGN Settings states).
  const here = () => location.hash.split('?')[0].split('/')[1] === 'settings';
  const frame = body => { mounted = ''; $('view').innerHTML = `<div class="scr sets">${head()}<div class="hf-body">${body}</div></div>`; };
  const loading = () => frame(`<div class="s-grid" aria-busy="true" aria-label="Loading settings"><span></span><div class="f-form">${[120, 96, 140].map(h => `<span class="skeleton" style="display:block;height:${h}px"></span>`).join('')}</div></div>`);
  const error = () => frame(loadError('Settings'));

  return { show, openAt, here, loading, error };
})();

// =====================================================================================================
// Project page (D6: design/screens2/project.html; UX-6 A, UX-14 A, UX-3 A, UX-11 C). Now first: one sentence on what
// is going on and its one button, the phase track split into the outcomes, and the figures in one line; then what
// needs you here, the tasks in progress and the latest events. Money and facts sit beside it on the desk, under Now
// on the middle width and in one fold on the phone. Every count and money figure is the one summary's
// (counts().projects[alias]); the page's own read (/api/project/<alias>) brings the lists and documents.
// A refresh replaces only the parts whose words changed: open folds, typed text, focus and scroll stay (R7).
// =====================================================================================================
const STAGES = ['Planning', 'Building', 'Checking', 'Review', 'Done'];
// Mockups and evidence live on the dashboard's sibling port (their own origin), on whatever host this page uses.
const viewUrl = r => `${location.protocol}//${location.hostname}:${vport(r.viewPort)}${r.open}`;

// A time in the page's short form: 14:05 today, "Mon" this week, "18 Oct" before that.
const when = iso => {
  const t = Date.parse(iso); if (!t) return '';
  const d = new Date(t);
  if (d.toDateString() === new Date().toDateString()) return hhmm(t);
  return Date.now() - t < 6 * 864e5 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const day = iso => { const t = Date.parse(iso); return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''; };

// The project and task pages redraw in regions (data-r). A region whose words changed replaces the one on screen;
// folds the owner opened stay open, typed text and picked answers stay, and a region the owner is typing in, has a
// menu open in, or holds a sent answer (data-hold) waits for the next refresh.
// A section off the screen is not drawn (content-visibility in project.css): it stands at the height it had when last
// seen, and a new one in its place would stand at a 320px guess until seen. That made the page shorter under an owner
// at the bottom, and the browser pulled the screen up (26 Dec). The new one starts from the old one's height.
function keepHeight(old, el) {
  [old, ...old.querySelectorAll('.p-sec, .p-fact')].forEach((o, i) => {
    const n = i ? el.querySelectorAll('.p-sec, .p-fact')[i - 1] : el;
    if (!n || !o.matches('.p-sec, .p-fact') || !o.clientHeight) return;
    const css = getComputedStyle(o);
    n.style.containIntrinsicBlockSize = `auto ${o.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)}px`;
  });
}
function patchRegions(root, regions, parts, fill) {
  keepPlace(() => {
    for (const [r, html] of regions) {
      if (parts.get(r) === html) continue;
      const old = root.querySelector(`[data-r="${r}"]`);
      if (!old) continue;
      const at = document.activeElement, typing = old.contains(at) && /^(TEXTAREA|INPUT|SELECT)$/.test(at.tagName);
      if (old.querySelector('.p-pop:not([hidden]), [data-hold]')) continue;
      const tpl = document.createElement('template'); tpl.innerHTML = html;
      const el = tpl.content.firstElementChild;
      // Typing there puts off everything but this: what is being decided on now reads differently.
      if (typing && !itemsChanged(old, el).length) continue;
      old.querySelectorAll('details[data-key]').forEach(d => { const n = el.querySelector(`details[data-key="${CSS.escape(d.dataset.key)}"]`); if (n) n.open = d.open; });
      // What the owner typed stays through a redraw. The charter box is also the thing saved and approved: while it
      // shows their words and not the new text, its form keeps the version those words were written over, or the save
      // would pass the server's check and lose text they never saw. `next` holds the new version until that refusal has
      // been said.
      old.querySelectorAll('textarea[id]').forEach(t => {
        const n = el.querySelector(`#${CSS.escape(t.id)}`);
        if (!n || t.value === t.defaultValue) return;
        const theirs = t.id === 'ch-text' && t.value !== n.defaultValue;
        n.value = t.value;
        if (!theirs) return;
        const was = t.closest('form'), now = n.closest('form');
        if (was.dataset.v) { now.dataset.next = now.dataset.v; now.dataset.v = was.dataset.v; }
        now.querySelector('[data-ch-save]').disabled = false;
      });
      old.querySelectorAll('input[type="radio"]:checked').forEach(i => { const n = el.querySelector(`input[name="${CSS.escape(i.name)}"][value="${CSS.escape(i.value)}"]`); if (n && n.parentElement.textContent === i.parentElement.textContent) n.checked = true; });
      fill?.(el, old);
      const caret = typing && caretOf(at);
      keepHeight(old, el);
      old.replaceWith(el);
      caret && caret(el);
      parts.set(r, html);
    }
  });
}
// What the owner decides on a project or task page carries data-item (which one) and data-v (the version its words were
// drawn at). Those on both drawings that read differently now, if the owner could see them: not one in a closed fold.
// The charter goes by its words, not its version: the owner's own save moves that too, and a draft has none of its own.
function itemsChanged(old, el) {
  const text = root => root.querySelector('#ch-text'), lf = s => s.replace(/\r\n/g, '\n');
  const moved = (was, now) => {
    if (was.dataset.item !== 'charter') return !!was.dataset.v && !!now.dataset.v && was.dataset.v !== now.dataset.v;
    const next = lf(text(now).defaultValue);
    return lf(text(was).defaultValue) !== next && lf(text(was).value) !== next;
  };
  return [...old.querySelectorAll('[data-item]')].filter(was => !was.closest('details:not([open])'))
    .map(was => [was, el.querySelector(`[data-item="${CSS.escape(was.dataset.item)}"]`)]).filter(([was, now]) => now && moved(was, now));
}
// Say so by its buttons. The line stays through later redraws, until the owner decides or leaves the page.
function sayChanged(el, old) {
  if (!old) return;
  for (const [, now] of itemsChanged(old, el)) {
    // The charter: by its Approve button if it has one. Words of the owner's own stay in the box (data-next).
    const by = now.dataset.item === 'charter' && el.querySelector('[data-item="charter-approve"]') || now;
    by.insertAdjacentHTML('afterbegin', changedNote(now.dataset.next ? 'The charter changed while you were writing. Your words are still here, and nothing has been saved.' : CHANGED));
  }
  old.querySelectorAll('[data-item] > [data-said]').forEach(p => {
    const now = el.querySelector(`[data-item="${CSS.escape(p.parentElement.dataset.item)}"]`);
    if (now && !now.querySelector(':scope > [data-said]')) now.prepend(p.cloneNode(true));
  });
}
// A press in the moment after its words changed was meant for the old ones.
const justChanged = b => { const p = b.closest('[data-item]')?.querySelector(':scope > [data-said]'); return !!p && Date.now() - Number(p.dataset.said) < CHANGED_HOLD; };
// Where the owner was typing, to put them back in the same box of the new drawing.
function caretOf(at) {
  const { id, name, value, selectionStart: a, selectionEnd: b, scrollTop } = at;
  return el => {
    const n = id ? el.querySelector(`#${CSS.escape(id)}`) : el.querySelector(`input[name="${CSS.escape(name)}"][value="${CSS.escape(value)}"]`);
    n?.focus({ preventScroll: true });
    if (n?.tagName === 'TEXTAREA') { n.setSelectionRange(a, b); n.scrollTop = scrollTop; }
  };
}

// ---------- notes on a spot of a picture (C-66) ----------
// dashboard/map/notes.js holds them, lays them over an opened picture and sends what the owner writes. It is fetched when
// first needed; Talk hands it the viewer (talk.js, cover), the Map tab hands its list to the areas.
const PicNotes = (() => {
  let coming = null;
  const url = (port, p) => (port && p ? `${location.protocol}//${location.hostname}:${vport(port)}${p}` : null);
  const code = () => (coming ||= import('./map/notes.js').then(m => { m.start({ get, post, url }); return (api.now = m); }, e => { coming = null; throw e; }));
  const api = { code, now: null };
  return api;
})();

// ---------- a project's Map tab (C-58) ----------
// dashboard/map/ draws the map and knows nothing of the dashboard; this is its place in it. It hands over the answers of
// GET /api/map/<alias>, asks for news every few seconds while the tab is open and on screen (asking with the version it
// has, which costs next to nothing), and joins the map to the conversation with the lead and the full-screen viewer.
// The map lives in one box that the page's own redraws never touch: they only put it back in its place.
const MapTab = (() => {
  const EVERY = 4_000, LONGEST = 10_000, last = new Map(); // alias → its last map, so coming back paints at once
  const box = document.createElement('div');
  box.className = 'p-map-in';
  let map = null, coming = null, on = '', turn = 0, timer = 0, v, down = false, making = false;
  // The map as it is, and what it knows of its things (V), to find the one an address names (#/p/<alias>/map/<subject>).
  let known = null, want = '';
  const code = () => (coming ||= Promise.all([import('./map/map.js'), import('./map/base.js')]).then(([m, b]) => { known = b.V; return (map = m); }, e => { coming = null; throw e; }));
  // One that has an area is opened by area.js, which owns that address: showing it on the map too would close it again.
  const arrive = () => { if (known?.m?.areas?.some(x => x.id === want)) want = ''; const o = want && on && known?.P?.by?.[want]; if (o) { want = ''; map.show(o); } };
  function goTo(id) { want = id; arrive(); }
  const at = (port, p) => (port && p ? `${location.protocol}//${location.hostname}:${vport(port)}${p}` : null);

  // It fails rather than hangs, or the map would stand on "Opening the map".
  async function ask(a, had) {
    const mine = turn, m = await get(`/api/map/${encodeURIComponent(a)}${had ? `?v=${encodeURIComponent(had)}` : ''}`, { signal: AbortSignal.timeout(LONGEST) });
    if (!m.same) for (const n of [...m.nodes, ...(m.areaPics || [])]) if (n.kind === 'pic') { n.small = at(m.viewPort, n.small); n.large = at(m.viewPort, n.large); }
    if (!m.same && m.nodes.length) last.set(a, m);
    if (mine === turn) { v = m.v; down = false; making = !m.same && m.building && !m.nodes.length; }
    return m;
  }
  // While it can't be reached, or its first map is being made, the map asks by itself (map.js).
  function next() { clearTimeout(timer); timer = setTimeout(news, EVERY); }
  // The notes the owner left on pictures. Apart from the map: one that can't be read costs the map nothing.
  let hear = null;
  async function notes(a) {
    const mine = turn;
    try {
      const n = await PicNotes.code(); if (mine !== turn) return;
      hear ||= n.watch(of => { if (of === on && map) map.notes(n.of(of)); });
      await n.load(a);
    } catch { /* the next round asks again */ }
  }
  async function news() {
    const mine = turn;
    if (on && map && !down && !document.hidden) notes(on);
    if (on && map && !down && !making && !document.hidden) {
      try {
        const m = await ask(on, v);
        if (mine === turn && !m.same) map.update(m);
      } catch (e) {
        if (mine !== turn || e.message === 'signed out') return;
        down = true; map.update({ offline: true });
      }
    }
    if (mine === turn) next();
  }
  document.addEventListener('visibilitychange', () => { if (on && !document.hidden) { clearTimeout(timer); news(); } });

  // "Talk about this": the conversation with this project's lead opens with the thing named, and nothing is sent. Talk has
  // its own chip for a task, a document and a task's picture (the same button every page draws). Anything else, an idea
  // or a decision, is named in the message itself, where the owner sees it and can change it.
  const WORDS = { outcome: 'the outcome', part: 'the subject', piece: 'the piece', idea: 'the idea', rule: 'the decision', said: 'what I said', pic: 'the picture' };
  const taskPicture = id => /^p:(\w+):(.+)$/.exec(id)?.slice(1).join('/');
  let named = '';
  async function tell(a, { id, kind, name, picture }) {
    const of = kind === 'task' ? ['task', id] : kind === 'doc' ? ['doc', id.replace(/^d:/, '')] : kind === 'pic' && taskPicture(id) ? ['picture', taskPicture(id)] : null;
    const words = of ? '' : `About ${WORDS[kind] || 'this'} “${name}”: `;
    if (!await Talk.open(a, { focus: false })) return;
    const say = $('tkSay'), write = text => { say.value = text; say.dispatchEvent(new Event('input', { bubbles: true })); };
    // Named and then left for another thing, with nothing written after it: it gives way to that one.
    const had = named && say.value.trim() === named.trim() ? '' : say.value;
    named = words;
    if (had !== say.value || words) write(!words ? had : had.trim() ? `${had.trimEnd()}\n${words}` : words);
    if (words) {
      document.querySelector('#tkWith [data-tk="noabout"]')?.click(); // the message is about this now
      say.focus({ preventScroll: true });
      return say.setSelectionRange(say.value.length, say.value.length);
    }
    const t = document.createElement('div');
    t.hidden = true; t.innerHTML = Talk.about(a, of[0], of[1], name);
    if (kind === 'pic' && picture) t.firstElementChild.dataset.src = picture.src;
    box.append(t); t.firstElementChild.click(); t.remove();
  }

  // The tasks that have gone quiet, as the page's own read says (Rows.quietNow). A draw without that read says nothing.
  let hush = [];

  // Called after every draw of the tab: the page around the map may be a new one.
  function show(a, quiet) {
    const place = document.querySelector('#view .p-map');
    if (!place) return;
    if (on !== a) leave();
    if (quiet) { hush = quiet; if (on) map?.quiet(hush); }
    if (box.parentElement !== place) place.replaceChildren(box);
    if (on === a) return;
    on = a; v = undefined;
    const mine = ++turn;
    code().then(() => {
      if (mine !== turn) return;
      box.textContent = '';
      map.mount(box, {
        load: ({ v: had }) => { const m = !had && last.has(a) ? Promise.resolve(last.get(a)) : ask(a, had); m.then(() => setTimeout(arrive, 50), () => {}); return m; }, // once the map has drawn it
        onTalk: typeof Talk === 'undefined' ? undefined : x => tell(a, x),
        // The dashboard's own viewer. A task's picture is known to the lead by its file; any other says its own name.
        onOpen: typeof Talk !== 'undefined' && Talk.look && (({ list, index, from, note }) => Talk.look(list.map(x => ({
          a, pic: x.id, id: taskPicture(x.id) || x.id, src: x.src, title: x.title, on: 'map',
          ...(!taskPicture(x.id) && { say: () => tell(a, { id: x.id, kind: 'pic', name: x.title }) }),
        })), index, from, 0, note)),
      });
      map.quiet(hush);
      if (PicNotes.now) map.notes(PicNotes.now.of(a));
      notes(a);
      v = last.get(a)?.v;
      if (v) news(); else next();
    }, () => { if (mine === turn) { on = ''; box.innerHTML = loadError('The map'); } }); // the next refresh tries again
  }
  function leave() {
    clearTimeout(timer);
    if (on) map?.unmount();
    on = ''; turn++; down = making = false; hush = [];
    box.remove();
  }
  return { show, goTo, tell, leave, warm: () => { (window.requestIdleCallback || setTimeout)(() => { code().catch(() => { /* asked again when the tab opens */ }); }); } };
})();

// =====================================================================================================
// A project's page: six tabs (atelier/design/pages, accepted by the owner). A thing is said once, where the owner would
// look for it, and the rest waits one tap away. Overview: what is going on, what waits, the round, where the work is.
// Activity is a page under Overview, and the project's Settings are a tab: both draw into this page's own box.
// =====================================================================================================
const Project = (() => {
  const seen = new Map(); // alias → the last read, so switching to the page paints at once
  let parts = new Map(), pageKey = '', landedAt = '';
  const TABS = ['overview', 'map', 'tasks', 'outcomes', 'docs', 'settings', 'activity'];
  const href = Rows.to, { dot, win, fold, openRow, row, many, inbox } = Rows;
  // The addresses things had before the six tabs (C-23). They are in old Inbox items, chats and the owner's history.
  const OLD = { messages: '/docs/questions', audits: '/outcomes/audits', criteria: '/outcomes' };
  function newAddress(hash) {
    const [at, query] = hash.split('?'), [, kind, a, tab, sub] = at.split('/'), q = new URLSearchParams(query || ''), of = q.get('p');
    if (kind === 'p' && OLD[tab]) return `#/p/${a}${OLD[tab]}`;
    if (kind === 'p' && tab === 'docs' && sub === 'messages') return `#/p/${a}/docs/team`;
    if ((kind === 'activity' || kind === 'settings') && of) return `#/p/${encodeURIComponent(of)}/${kind}${kind === 'activity' && q.get('only') === 'problems' ? '?only=problems' : ''}`;
    return null;
  }

  // ── Overview: what is going on, in a sentence (the same one as on the Projects page), and what waits ──
  const nowOf = (p, S) => Rows.say(p, S);
  const phaseTrack = p => { const i = PHASES.indexOf(p.phase); return p.phase === 'build' || i < 0 ? '' : `<ol class="p-phases" aria-label="Phase: ${cap1(p.phase)}">${PHASES.map((n, j) => `<li class="${j < i ? 'past' : j === i ? 'now' : ''}"${j === i ? ' aria-current="step"' : ''}><span class="bar"></span><span class="n">${cap1(n)}</span></li>`).join('')}</ol>`; };
  const now = (p, S) => { const [t, more] = nowOf(p, S); return `<section class="p-now" aria-labelledby="now-h" data-r="now"><h2 class="p-now-t" id="now-h">${esc(t)}</h2><p class="lede">${esc(more)}</p>${phaseTrack(p)}</section>`; };
  // The project's Inbox items right under the sentence, each opening the Inbox at that item: what needs the owner now,
  // then what can wait. Five at most; the Inbox has the rest.
  const MOST = 5, PHONE = 3; // on the phone the round must still start on the first screen, so only three rows stand over it
  const needRow = (q, i) => { const d = Inbox.describe(q); return Rows.row({ cls: i >= PHONE ? 'is-more' : '', glyph: Rows.dot(q.needs ? 'needs' : ''), title: d.title, href: Rows.inbox(q), sub: esc(d.kind), meta: `<span>${esc(longAgo(q.at))}</span>` }); };
  const needs = (S, own) => {
    if (!own.length) return '<div data-r="needs" hidden></div>';
    const top = [...own.filter(q => q.needs), ...own.filter(q => !q.needs)].slice(0, MOST), now = top.filter(q => q.needs), later = top.filter(q => !q.needs);
    return `<section class="p-sec" aria-label="Waiting for you" data-r="needs">
      ${now.length ? `<ul class="rows">${now.map(needRow).join('')}</ul>` : ''}
      ${later.length ? `${now.length ? `<h3 class="p-h3${now.length >= PHONE ? ' is-more' : ''}">When you have a minute</h3>` : ''}<ul class="rows">${later.map((q, i) => needRow(q, now.length + i)).join('')}</ul>` : ''}
      ${own.length > PHONE ? `<a class="link p-more${own.length > MOST ? '' : ' is-phone'}" href="#/inbox">All ${own.length} in the Inbox</a>` : ''}</section>`;
  };
  // Every open task the round doesn't show (Rows.otherOpen has the rule).
  const work = p => { const l = Rows.otherOpen(p); return l ? `<section class="p-sec" aria-label="Other work" data-r="work">${l}</section>` : '<div data-r="work" hidden></div>'; };
  // One plain sentence an event, as on Activity (F-6, F-15), where its technical words wait under Details.
  const eventLine = (p, e) => { const s = eventSay({ ...e, task: p.tasks.find(x => x.id === e.id)?.title || null }, p.alias); return `${esc(sayLine(s))}${s.task ? ` · ${esc(s.task)}` : ''}`; };
  const feed = (p, list) => `<ol class="p-feed">${list.map(e => `<li${e.k === 'done' ? ' data-k="done"' : ''}><time class="num" datetime="${esc(e.ts)}">${esc(when(e.ts))}</time><span>${eventLine(p, e)}</span></li>`).join('')}</ol>`;
  const recent = p => `<section class="p-sec" aria-labelledby="rec-h" data-r="recent"><h2 class="p-h" id="rec-h">Lately</h2>
      ${p.events.length ? feed(p, p.events.slice(0, 3)) : '<p class="p-quiet">Nothing has happened here yet.</p>'}
      <a class="link p-more" href="${href(p.alias, 'activity')}">Everything that happened</a></section>`;
  // Beside it: where the work is, and today's money in one line that opens (by itself only once it is at its limit).
  function facts(p, S) {
    const over = S.atLimit, pct = S.dayLimit ? Math.min(100, Math.round(S.spentToday / S.dayLimit * 100)) : 0, sp = S.split || {};
    return `<div class="side" data-r="facts">${Rows.mini(p)}<section class="o-money" aria-label="Money">${fold('money', `<span class="num${over ? ' is-needs' : ''}">${money(S.spentToday)} of ${money(S.dayLimit)}</span> spent today${over ? ', at its limit' : pct >= 80 ? ', most of it used' : ''}`, `
      <div class="meter"><div class="meter-track${over ? ' is-full' : ''}" role="img" aria-label="${pct}% of today’s limit"><i style="--value:${pct}%"></i></div><span class="meter-foot">${over ? 'New work waits until midnight, or until you raise the limit.' : 'The limit starts again at midnight.'}</span></div>
      <dl class="p-dl num"><dt>So far, all of it</dt><dd>${money(S.spentTotal)}</dd><dt>Tasks</dt><dd>${money(sp.tasks)}</dd><dt>The lead</dt><dd>${money(sp.lead)}</dd><dt>Audits</dt><dd>${money(sp.audits)}</dd></dl>
      <p>What it would cost through the API. It is not a bill.</p><a class="link" href="${href(p.alias, 'settings', 'day')}">Change the limit</a>`, !!over)}</section></div>`;
  }

  // ── Tasks: stuck, now, next, finished; what was cancelled or failed is folded away ──
  const FIRST = 5, MORE = 20, FOUND = 30;
  let find = '', older = FIRST;
  const findBox = (words, id = 'p-find') => `<label class="find"><span class="sr-only">${words}</span>${I('search')}<input class="input" id="${id}" type="search" placeholder="${words}" value="${esc(find)}" autocomplete="off"></label>`;
  function tasksFound(p) {
    const q = find.trim().toLowerCase(), hit = t => !q || `${titleWords(t.title)} ${t.id} ${t.place?.[1] || ''} ${Rows.roleOf(t.role)}`.toLowerCase().includes(q);
    const l = p.tasks.filter(hit).map(t => [Rows.stateOf(p, t), t]), of = (...s) => l.filter(x => s.includes(x[0])).map(x => x[1]);
    const sec = (h, list, most = list.length, extra = '') => (list.length ? `<section class="p-sec"><h2 class="p-h">${h} <span class="n">${list.length}</span></h2><ul class="rows">${list.slice(0, most).map(t => Rows.taskRow(p, t)).join('')}</ul>${extra}</section>` : '');
    const stuck = of('stalled', 'asked', 'screen', 'asked-later', 'asked-lead'), at = of('running', 'review', 'quiet', 'to-check', 'paced'), done = of('done'), gone = of('failed', 'cancelled');
    // Everything open that isn't stuck or at work is next, so a state nobody has thought of yet still has its place.
    const next = l.map(x => x[1]).filter(t => !Rows.isOver(t) && !stuck.includes(t) && !at.includes(t));
    const most = q ? FOUND : older, more = done.length - most;
    return `${sec('Stuck', Rows.byRank(p, stuck))}${sec('Now', Rows.byRank(p, at))}${sec('Next', next)}
      ${sec('Finished', done, most, more > 0 ? `<button class="btn btn-secondary p-older" type="button" data-pa="older">Show ${Math.min(MORE, more)} older</button>` : '')}
      ${gone.length ? fold('gone', `${gone.length} cancelled or failed`, `<ul class="rows">${gone.map(t => Rows.taskRow(p, t)).join('')}</ul>`, !!q) : ''}${l.length ? '' : `<p class="p-empty"><b>No task matches “${esc(find.trim())}”</b><span>Try a word from its name, or a place on the map.</span></p>`}`;
  }
  function tasksTab(p, S) {
    if (!p.tasks.length) return empty('No tasks yet', 'The lead plans them once you have approved the spec. Each one shows here with its state and its place on the map.');
    const open = p.tasks.filter(t => !Rows.isOver(t)).length, done = p.tasks.filter(t => Rows.stateOf(p, t) === 'done').length;
    return `<div class="pp pp-one"><div class="p-bar"><h2 class="p-say">${open ? `${many(open, 'task')} open, ${done} finished.` : 'No task is open.'}</h2>${findBox('Find a task')}</div><div class="pp" id="p-found" data-found="tasks">${tasksFound(p)}</div></div>`;
  }

  // ── Outcomes: the owner's, unmet first, each opening in place; the team's checks folded under them ──
  const okMark = k => `<span class="p-ok" data-k="${k}" aria-hidden="true">${k === 'met' ? I('check') : ''}</span>`;
  function outcomesTab(p, S) {
    const live = p.criteria.filter(c => !['draft', 'retired', 'rejected'].includes(c.status)), isMine = c => (c.level || (c.kind === 'owner' ? 'owner' : 'team')) === 'owner';
    const mine = live.filter(isMine), checks = live.filter(c => !isMine(c)), own = Rows.own(p);
    // A draft waiting for the owner's OK stands first, opening its Inbox item (a single draft, or the batch it's in; F-36).
    const drafts = p.criteria.filter(c => c.status === 'draft').map(c => [c, own.find(q => ['criterion', 'criteria'].includes(q.kind) && Rows.ids(q.id).includes(String(c.id).toUpperCase()))]).filter(x => x[1]);
    if (!live.length && !drafts.length) return empty('No outcomes yet', 'They say what must be true when the project is finished. The lead drafts them with the spec, and you approve each one in the Inbox.');
    const met = c => c.status === 'pass' || c.status === 'accepted', last = c => (c.history || []).at(-1);
    const taskOf = c => Rows.byRank(p, p.tasks.filter(t => !Rows.isOver(t) && Rows.ids(t.criteria).includes(String(c.id).toUpperCase())))[0];
    // Where it stands, in a word, and what is behind it. "Not started" only when nothing has been tried.
    const stands = c => {
      const t = taskOf(c), at = last(c) ? ` ${when(last(c).at)}` : '';
      if (met(c)) return ['met', 'is-done', 'Met', c.status === 'accepted' ? `You accepted it${at}` : `Its check passed${at}`];
      if (c.status === 'awaiting-owner') return ['', own.some(q => q.kind === 'owner-criterion' && q.id === c.id && q.needs) ? 'is-needs' : '', 'Built, and waiting for you', 'Try it, and say whether it holds'];
      if (t) { const [k, w] = Rows.taskWords(p, t); return [k === 'stuck' ? 'bad' : '', Rows.INK[k] || '', { running: 'Being built', queued: 'Next' }[Rows.stateOf(p, t)] || w, titleWords(t.title)]; }
      return c.status === 'fail' ? ['', '', 'Not yet', 'Its check is failing, and no task is on it'] : ['', '', 'Not started', ''];
    };
    const sub = ([, ink, w, more]) => (more ? `<b class="${ink}">${esc(w)}</b> · ${esc(more)}` : esc(w));
    const outcome = c => {
      const t = taskOf(c), s = stands(c), [, w, step] = t ? Rows.taskWords(p, t) : [], judge = own.find(q => q.kind === 'owner-criterion' && q.id === c.id);
      const more = met(c) ? '<p>If it stops being true, the team is told and it shows here as not met.</p>'
        : c.status === 'awaiting-owner' ? `<a class="btn btn-primary" href="${judge ? Rows.inbox(judge) : '#/inbox'}">Judge it in the Inbox</a>`
        : t ? `<p>${esc(w)} · ${esc(Rows.stop(step))} <a class="link" href="${Rows.link(t)}">Open the task</a>${t.place ? ` · <a class="link" href="${esc(Rows.to(p.alias, 'map', t.place[0]))}">${esc(t.place[1])} on the map</a>` : ''}</p>`
        : c.status === 'fail' ? `<p>Its check last failed${last(c) ? ` ${esc(when(last(c).at))}` : ''}. The lead plans the work that makes it pass.</p>` : '<p>No task is working on it yet. The lead plans one when its turn comes.</p>';
      const talk = p.closed || typeof Talk === 'undefined' ? '' : `<button class="btn btn-ghost btn-sm" type="button" data-pa="talk" data-kind="outcome" data-name="${esc(c.statement)}">${I('talk')}Talk about this</button>`;
      return Rows.openRow(`o-${c.id}`, okMark(s[0]), c.statement, sub(s), `${more}<p class="faint">The team calls it ${esc(c.id)}.</p>${talk}`);
    };
    const first = c => (met(c) ? 2 : c.status === 'awaiting-owner' ? 0 : 1), order = [...mine].sort((a, b) => first(a) - first(b)), bad = checks.filter(c => !met(c)).sort((a, b) => (b.status === 'fail') - (a.status === 'fail'));
    const check = c => { const [mark, ink, w, more] = stands(c), fails = c.status === 'fail'; return Rows.row({ glyph: okMark(fails ? 'bad' : mark), title: c.statement, sub: met(c) ? `Passed${last(c) ? ` ${esc(when(last(c).at))}` : ''}` : fails ? `<b class="is-needs">Fails</b>${taskOf(c) ? ` · ${esc(w)}: ${esc(more)}` : ' · No task is on it yet'}` : sub(['', ink, w, more]), meta: `<span>${esc(c.id)}</span>` }); };
    return `<div class="pp pp-one"><section class="p-sec"><h2 class="p-say">${mine.length ? `${S.outcomes.met} of ${S.outcomes.of} outcomes are met.` : 'No outcomes of yours yet.'}</h2><p class="p-quiet">${mine.length ? 'What must be true when the project is finished, in your charter’s words.' : 'The lead drafts them with the spec, and you approve each one in the Inbox.'}</p></section>
      ${drafts.length ? `<section class="p-sec"><h2 class="p-h">Waiting for your OK <span class="n">${drafts.length}</span></h2><ul class="rows">${drafts.map(([c, q]) => Rows.row({ glyph: Rows.dot(q.needs ? 'needs' : ''), title: c.statement, href: Rows.inbox(q), sub: 'The lead drafted it · Approve it in the Inbox' })).join('')}</ul></section>` : ''}
      ${mine.length || checks.length ? `<section class="p-sec">${mine.length ? `<h2 class="p-h">Yours <span class="n">${mine.length}</span></h2><div class="rows">${order.map(outcome).join('')}</div>` : ''}
      ${checks.length ? Rows.fold('checks', `${bad.length ? `${S.checks.passing} of ${S.checks.of}` : `All ${S.checks.of}`} team checks pass`, `<p>The tests behind your outcomes. The team keeps them; there is nothing for you to do.</p><ul class="rows">${[...bad, ...checks.filter(met)].map(check).join('')}</ul>`) : ''}</section>` : ''}</div>`;
  }

  // ── What the auditor found, under the outcomes it is about ──
  const SEVERITY = { high: 'Important', medium: 'Worth fixing', low: 'Minor' };
  const FINDING_STATE = { 'sent-to-lead': 'Small, so it went straight to the lead', confirmed: 'You asked for a fix. The lead has it', fixed: 'Fixed. The next audit checks it', dismissed: 'You said it’s fine', withdrawn: 'Withdrawn. Nothing was built yet' };
  function auditsTab(p) {
    const by = (...s) => [...p.findings].reverse().filter(f => s.includes(f.status)), mine = by('open'), fixing = by('confirmed', 'sent-to-lead'), old = by('fixed', 'dismissed', 'withdrawn');
    const run = p.team.agents.find(x => x.kind === 'auditor')?.audit, past = p.events.filter(e => e.type === 'audit');
    // The stage already says how many of the checkers are done (auditProgress in lib/team.mjs), so it is not said again.
    const panel = run ? `<div class="p-audit" role="status" aria-label="Audit running">${win(run.quietMin ? 'quiet' : 'active')}
        <span class="t"><b>Audit running · ${run.startedMin ? `${run.startedMin} min` : 'just started'}</b><span class="s">${run.quietMin ? `Gone quiet: nothing for ${run.quietMin} min, longer than usual · ` : ''}${esc(cap1(run.stage || 'getting ready'))}</span></span></div>` : '';
    const how = f => `${esc(SEVERITY[f.severity] || cap1(f.severity || ''))}${f.reversibility === 'hard' ? ' · Costly to change later' : ''}`, harm = f => (f.impact ? `<div><b>If nobody fixes it</b>${md(f.impact)}</div>` : '');
    const TECH = [['expected', 'You asked for'], ['observed', 'The auditor found'], ['evidence', 'Where']];
    const tech = f => (TECH.some(([k]) => f[k]) ? fold(`ft-${f.id}`, 'Technical details', TECH.filter(([k]) => f[k]).map(([k, h]) => `<div><b>${h}</b>${md(f[k])}</div>`).join('')) : '');
    const open = f => openRow(`f-${f.id}`, dot('needs'), f.headline || f.claim, `<b class="is-needs">Your call</b> · ${how(f)}`, `${harm(f)}${tech(f)}
        <div class="p-decide" data-item="finding:${esc(f.id)}"${vAttr(f.version)}><div class="field"><label class="field-label" for="fn-${esc(f.id)}">Add a note, if you like</label><textarea class="input" id="fn-${esc(f.id)}" rows="2"></textarea></div>
          <div class="p-act"><button class="btn btn-primary" type="button" data-pa="finding" data-verdict="confirm" data-id="${esc(f.id)}"${vAttr(f.version)}>Yes, fix it</button><button class="btn btn-secondary" type="button" data-pa="finding" data-verdict="dismiss" data-id="${esc(f.id)}"${vAttr(f.version)}>No, it’s fine</button></div></div>`, true);
    const rest = (f, k) => openRow(`f-${f.id}`, okMark(k), f.headline || f.claim, `${esc(FINDING_STATE[f.status] || cap1(f.status))} · ${how(f)}`, `${harm(f)}${f.ownerNote ? `<p class="p-said">You said “${esc(f.ownerNote)}”</p>` : ''}${tech(f)}`);
    return `<div class="pp pp-one"><section class="p-sec p-audits" id="audits" tabindex="-1" aria-labelledby="aud-h"><header><h2 class="p-h" id="aud-h">What the auditor found</h2><button class="btn btn-secondary btn-sm" type="button" data-pa="audit"${run ? ' disabled' : ''}>${I('finding')}Run an audit…</button></header>
      <p class="p-quiet">${p.lastAudit ? `Last looked ${esc(longAgo(p.lastAudit.at))}, on what was built by then.` : 'It hasn’t looked yet.'}${mine.length ? '' : ' Nothing here is waiting for you.'}</p>${panel}
      ${mine.length || fixing.length ? `<div class="rows">${mine.map(open).join('')}${fixing.map(f => rest(f, '')).join('')}</div>` : ''}
      ${old.length ? fold('settled-f', `${old.length} settled`, `<div class="rows">${old.map(f => rest(f, f.status === 'fixed' ? 'met' : '')).join('')}</div>`) : ''}
      ${past.length ? fold('past', 'Past audits', feed(p, past.slice(0, 6))) : ''}
      ${fold('how', 'How audits work', `<p>The auditor is your check on the whole team, the lead included. It compares what is built with your own words and reports only to you.</p><p>${p.auditMode === 'auto' ? 'One starts by itself once 3 tasks have finished since the last one, or a day after work goes in.' : 'The lead runs one at the end of each milestone.'} You can run one whenever you like; it costs from today’s limit.</p><p>The reviewer is somebody else: they check each task before it goes in.</p>`)}</section></div>`;
  }

  // ── Docs: a list, and the one you are reading. On a narrow page the list first, then the document as a page. ──
  const bare = s => String(s || '').replace(/^# .*\n+/, '').trim();
  // The ledger alone can be hundreds of kilobytes: each document is turned into a page once, until it changes.
  const pages = new Map();
  const page = (key, src) => { const had = pages.get(key); if (had?.src === src) return had.html; const html = md(src); pages.set(key, { src, html }); return html; };
  const gateLine = (p, ph) => {
    const g = p.gates?.[ph], r = p.reviews?.[ph];
    const said = !g ? (r?.doc ? 'Being written' : 'Not written yet') : g.status === 'approved' ? `Approved by ${/^delegated to the lead/i.test(g.quote || '') ? 'the lead' : 'you'} ${day(g.at)}` : g.status === 'requested' ? 'Waits for your OK in the Inbox' : g.status === 'skipped' ? `Skipped ${day(g.at)}` : cap1(g.status);
    return `${said}${r && (r.doc || r.open) && !r.merged ? ' · not in the project yet' : ''}`;
  };
  // A blank charter with the lead's draft waiting (the Inbox's charter item, F-2): the editor starts from it, unsaved.
  const draftOf = p => (p.charter ? '' : Rows.own(p).find(q => q.kind === 'charter' && q.draft)?.draft || '');
  const docList = p => {
    const c = p.charter, words = bare(p.docs.charter) || bare(draftOf(p)), asks = p.asks || [], n = asks.filter(a => ['open', 'unread'].includes(a.status)).length, m = p.messages.length;
    return [['Yours', [['charter', 'Charter', c ? (c.tampered ? 'Changed after you approved it' : `Approved by you ${day(c.approvedAt)}`) : words ? 'Waits for you to approve it' : 'Not written yet', c?.tampered || (!c && !!words)], ['rulings', 'Rulings', p.rulings?.length ? `${p.rulings.length} the team follows` : 'None yet'], ['questions', 'Questions and answers', asks.length ? `${asks.length} between you and the lead${n ? ` · ${n} for you` : ''}` : 'None yet']]],
      ['The plan', [['brief', 'Brief', gateLine(p, 'brief')], ['spec', 'Spec', gateLine(p, 'spec')], ['design', 'Design', gateLine(p, 'design')], ['contracts', 'Contracts', gateLine(p, 'contracts')]]],
      ['Behind the scenes', [['plan', 'What the lead plans next', ''], ['ledger', 'What the lead decided alone', ''], ['team', 'What the team tells each other', m ? (m === 100 ? 'The latest 100 messages' : many(m, 'message')) : 'Nothing yet']]]];
  };

  // One thing between the owner and the lead (lib/asks.mjs). Its line says how it stands now; opened, what kind it was
  // and everything said since. Writing to the lead is Talk's.
  const ASKED = { approval: 'The lead asked for your OK', question: 'The lead asked', feedback: 'The lead asked what you think', update: 'The lead told you', note: 'You wrote' };
  const VERDICT = { approve: 'You approved it', decline: 'You said not yet', seen: 'You read it' };
  const isOpen = m => ['open', 'unread', 'for-lead'].includes(m.status), short = s => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > 120 ? `${t.slice(0, 119).trimEnd()}…` : t; };
  function standsNow(m, mine) {
    const last = (m.thread || []).filter(t => t.from === 'owner').at(-1), red = mine?.needs ? 'is-needs' : '';
    if (m.status === 'open') return `<b class="${red}">Waiting for you</b>`;
    if (m.status === 'unread') return `<b class="${red}">${(m.thread || []).at(-1)?.from === 'lead' ? 'The lead replied. New' : 'New'}</b>`;
    if (m.status === 'for-lead') return `<b>Waiting for the lead</b>${m.from !== 'owner' && last?.text ? ` · You said “${esc(short(last.text))}”` : ''}`;
    if (m.status === 'withdrawn') return m.from === 'owner' ? 'You wrote this · Closed by the lead' : 'Withdrawn by the lead';
    if (m.run?.state === 'failed') return '<b>You approved it</b> · It ran, and it failed';
    if (m.from === 'owner') return m.status === 'replied' ? 'The lead replied' : m.status === 'seen' ? 'The lead read it' : 'You wrote this';
    return last?.text ? `You said “${esc(short(last.text))}”${last.verdict === 'decline' ? ' · Not yet' : ''}` : VERDICT[last?.verdict || { seen: 'seen' }[m.status]] || 'Answered';
  }
  function askRow(p, m, own) {
    const mine = own.find(q => q.ask?.id === m.id), waits = m.status === 'open' || m.status === 'unread';
    const line = t => (t.from === 'owner' ? `<div class="p-said"><b>${VERDICT[t.verdict] || 'You'}, ${esc(when(t.at))}</b>${t.text ? md(t.text) : ''}</div>` : `<div><b>${t.from === 'atelier' ? 'Atelier' : 'The lead'}, ${esc(when(t.at))}</b>${t.text ? md(t.text) : ''}</div>`);
    return openRow(`m-${m.id}`, waits ? dot(mine?.needs ? 'needs' : '') : '<span></span>', m.title, `${standsNow(m, mine)} · ${esc(when(m.at))}`, `<p>${ASKED[m.from === 'owner' ? 'note' : m.kind] || 'The lead wrote'}, ${esc(when(m.at))}.</p>
      ${m.from === 'owner' ? `<div class="p-said">${md(m.body || '')}</div>` : `${m.body ? md(m.body) : ''}${askMedia(m, { hero: false })}${m.options?.length ? `<p>Choices: ${m.options.map(esc).join(' or ')}.${m.recommend ? ` The lead suggested ${esc(m.recommend)}.` : ''}</p>` : ''}${askRun(m)}`}
      ${(m.thread || []).map(line).join('')}
      ${mine || waits ? `<a class="btn btn-primary" href="${mine ? inbox(mine) : `#/inbox/${encodeURIComponent(`ask:${p.alias}:${m.id}`)}`}">${m.status === 'unread' ? 'Open it in the Inbox' : 'Answer it in the Inbox'}</a>` : m.status === 'withdrawn' || p.closed ? '' : talkAbout(p.alias, 'ask', m.id, m.title)}`);
  }
  function questionsFound(p) {
    const q = find.trim().toLowerCase(), own = Rows.own(p), l = (p.asks || []).filter(m => !q || [m.title, m.body, ...(m.thread || []).map(t => t.text)].join(' ').toLowerCase().includes(q));
    if (!l.length) return `<p class="p-empty"><b>Nothing matches “${esc(find.trim())}”</b><span>Try a word from the question or from your answer.</span></p>`;
    return [['Still open', l.filter(isOpen)], ['Earlier', l.filter(m => !isOpen(m))]].map(([h, x]) => (x.length ? `<section class="p-sec"><h3 class="p-h3">${h}</h3><div class="rows">${x.map(m => askRow(p, m, own)).join('')}</div></section>` : '')).join('');
  }

  // The charter reads first; Edit opens its words in a box under it. The form is around both, so a charter that changes
  // meanwhile is said where the owner is looking, and what they typed keeps the version it was written over (sayChanged).
  function charterDoc(p) {
    const c = p.charter, draft = draftOf(p), words = bare(p.docs.charter) || bare(draft);
    const approve = (!c && words) || c?.tampered ? `<form class="p-warn" data-pa-form="charter-approve"${vAttr(p.versions?.charter)}>${I('alert')}
        <div class="p-decide" data-item="charter-approve"><p><b>${c ? 'This changed after you approved it.' : draft ? 'The lead’s draft, waiting for you.' : 'Not approved yet.'}</b> ${c ? 'Read it, and approve it again if the change is yours.' : 'The team starts from this once you approve it. Edit anything that isn’t in your words first.'}</p>
        <div class="field"><label class="field-label" for="ch-q">Approve it in your own words</label><textarea class="input" id="ch-q" rows="2" aria-describedby="ch-qe"></textarea><span class="field-error" id="ch-qe" hidden>${I('alert')}Say in a few words what you approve, so the team knows what you read.</span></div>
        <div class="p-act"><button class="btn btn-primary" type="submit">Approve the charter</button>${c ? changedItem(p) : ''}</div></div></form>` : '';
    return `${approve}<form class="p-charter" data-pa-form="charter-save" data-item="charter"${vAttr(p.versions?.charter)}>
      ${words ? '' : '<p class="p-quiet">The lead is writing it from your description. It comes to your Inbox, and you can change every word.</p>'}
      <details class="p-edit" data-key="ch-edit"><summary class="btn btn-secondary btn-sm"><span class="is-shut">${words ? 'Edit' : 'Write it yourself'}</span><span class="is-open">Close the editor</span></summary>
        <div class="field"><label class="field-label" for="ch-text">The charter, in your words</label>
          <textarea class="input p-chtext" id="ch-text" rows="18" aria-describedby="ch-h"${draft ? ' data-draft' : ''}>${esc(draft || p.docs.charter)}</textarea>
          <span class="field-help" id="ch-h">${draft ? 'This is the lead’s draft, not saved yet. Change anything that isn’t in your words.' : 'The team works from this. After a change you approve it again.'}</span></div>
        <div class="p-act"><button class="btn btn-primary" type="submit" data-ch-save${draft ? '' : ' disabled'}>${draft ? 'Save the draft' : 'Save changes'}</button></div></details>
      ${words ? `<div class="p-read">${page('charter', words)}</div>` : ''}</form>
      ${c && !c.tampered && c.quote ? `<p class="p-said">You approved it with “${esc(c.quote)}”</p>` : ''}`;
  }
  // What changed in a charter is drawn, both versions, in its Inbox item.
  const changedItem = p => { const q = Rows.own(p).find(x => x.kind === 'charter-tampered'); return q ? `<a class="btn btn-secondary" href="${inbox(q)}">See what changed</a>` : ''; };
  const DOC = {
    charter: charterDoc,
    rulings: p => `<p class="p-quiet">Every agent follows these from its next step.</p>
      <form class="p-ruling" data-pa-form="ruling"><div class="field"><label class="field-label" for="r-new">Add a ruling</label><textarea class="input" id="r-new" rows="2" placeholder="For example: no pop-ups, edit in place"></textarea></div>
        <div class="p-act"><button class="btn btn-secondary" type="submit" data-r-add disabled>Add it</button></div></form>
      ${p.rulings?.length ? `<ol class="p-rulings">${[...p.rulings].reverse().map(r => { const on = /^\d{4}-\d\d-\d\d/.exec(r.note || '')?.[0], note = String(r.note || '').slice(on ? 10 : 0).replace(/^\s*·\s*/, ''); return `<li><span class="t"><span>${esc(r.text)}</span>${note && note !== 'you' ? `<span class="s">${esc(note)}</span>` : ''}</span><b class="num">${esc(r.n)}${on ? ` · ${day(on)}` : ''}</b></li>`; }).join('')}</ol>` : '<p class="p-empty"><b>No rulings yet</b><span>When you decide how something must always be, it is kept here.</span></p>'}`,
    questions: p => (p.asks?.length ? `<p class="p-quiet">Everything the lead asked or showed you, with what you said. New ones come to your Inbox.</p>${findBox('Find a question')}<div class="pp" id="p-found" data-found="docs">${questionsFound(p)}</div>` : '<p class="p-empty"><b>Nothing yet</b><span>When the lead asks you something, it comes to your Inbox, and your answer is kept here.</span></p>'),
    team: p => `<p class="p-quiet">Specialists write to each other directly. Nothing here decides anything; that goes through the lead.</p>${p.messages.length ? `<ol class="p-msgs">${p.messages.map(m => `<li><span class="p-msg-h"><b>${esc(Rows.roleOf(m.fromRole || m.from))}</b> to <b>${esc(Rows.roleOf(m.to))}</b> · ${esc(m.type)}<time class="num" datetime="${esc(m.at)}">${esc(when(m.at))}</time></span><span>${esc(m.text)}</span></li>`).join('')}</ol>` : '<p class="p-quiet">No messages yet.</p>'}`,
  };
  const review = (p, ph, open, none) => { const r = p.reviews?.[ph]; return !r || (!r.doc && !r.open) ? `<p class="p-quiet">${none}</p>` : `<p class="p-quiet">${r.merged ? 'In the project' : 'The newest version, not in the project yet'}, ${many(r.files, 'file')}.${r.open ? ` <a class="link" href="${esc(viewUrl(r))}" target="_blank" rel="noopener">${open}${I('external')}</a>` : ''}</p>${page(ph, bare(r.doc))}`; };
  DOC.design = p => review(p, 'design', 'Open the clickable screens', 'Not drawn yet.');
  DOC.contracts = p => review(p, 'contracts', 'Open them', 'Not written yet.');
  for (const [k, none] of [['brief', 'Not written yet.'], ['spec', 'Not written yet.'], ['plan', 'No plan yet.'], ['ledger', 'Nothing yet.']]) DOC[k] = p => (bare(p.docs[k]) ? page(k, bare(p.docs[k])) : `<p class="p-quiet">${none}</p>`);
  const FILE = { charter: 'CHARTER.md', rulings: 'RULINGS.md', brief: 'BRIEF.md', spec: 'SPEC.md', design: 'DESIGN.md', contracts: 'contracts', plan: 'PLAN.md', ledger: 'LEDGER.md' };
  function docsTab(p, sub) {
    const all = docList(p), key = DOC[sub] ? sub : 'charter', [, title, state, red] = all.flatMap(g => g[1]).find(x => x[0] === key);
    return `<div class="pp docs" data-open="${DOC[sub] ? 1 : 0}"><nav class="d-nav" aria-label="Documents">${all.map(([h, l]) => `<div><h2>${h}</h2>${l.map(([k, t, s, r]) => `<a href="${href(p.alias, 'docs', k)}"${k === key ? ' aria-current="true"' : ''}><b>${t}</b>${s ? `<span class="s${r ? ' is-needs' : ''}">${esc(s)}</span>` : ''}${I('chevron-right')}</a>`).join('')}</div>`).join('')}</nav>
      <article class="read" data-doc="${key}"><header><a class="back" href="${href(p.alias, 'docs')}">${I('chevron-left')}All documents</a><div><h2 class="p-say" tabindex="-1">${title}</h2>${state && !red ? `<p class="p-quiet">${esc(state)}</p>` : ''}</div>${FILE[key] && !p.closed ? talkAbout(p.alias, 'doc', `atelier/${FILE[key]}`) : ''}</header>${DOC[key](p)}</article></div>`;
  }

  const empty = (t, m) => `<div class="pp pp-one"><section class="p-empty"><h2 class="p-say">${t}</h2><span>${m}</span></section></div>`;

  // ── Head and tabs ──
  // How fresh the page is, only when it isn't: "Last updated 14:05 · Retrying".
  const late = () => (failedAt ? liveLine() : '');
  const headOf = (a, inner, end) => `<header class="hf-head" data-r="head"><a class="back" href="#/projects" aria-label="Projects">${I('chevron-left')}<span>Projects</span></a><h1>${esc(a)}</h1>${inner}<span class="end">${late()}${end}</span></header>`;
  const head = (p, S) => {
    const a = esc(p.alias), gh = p.github?.problem && p.autonomy !== 'branch' && !p.closed, q = gh && Rows.own(p).find(x => x.kind === 'github');
    const lead = p.closed ? '<span class="p-lead is-off"><span>Closed</span></span>' : S.lead
      ? `<div class="p-menu p-lead"><button class="btn btn-secondary lead-b" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="lead-menu" data-pa="menu">${dot('active')}Lead on${I('chevron-down')}</button>
           <div class="p-pop" id="lead-menu" hidden><button type="button" data-pa="restart">${I('refresh')}<span>Restart the lead<small>It picks up where it left off</small></span></button><button type="button" data-pa="stop">${I('x')}<span>Stop the lead…<small>Running tasks finish first</small></span></button><p>In the Claude app it is called “${a} lead”.</p></div></div>`
      : `<span class="p-lead is-off"><button class="btn btn-primary lead-b" type="button" data-pa="start">${I('play')}Start the lead</button></span>`;
    return headOf(p.alias, `${gh ? `<a class="p-gh" href="${q ? inbox(q) : href(p.alias, 'settings', 'github')}" title="${esc(p.github.problem)}">${I('blocked')}<span>Not on GitHub</span></a>` : ''}${lead}`, talkBtn(p.alias));
  };
  // The red dot: something behind this tab needs the owner now.
  const needsYou = (a, S) => {
    const p = seen.get(a), own = (state?.queue || []).filter(q => q.project === a && !Inbox.isHidden(q.key)), has = (...k) => own.some(q => q.needs && k.includes(q.kind));
    return { overview: S.needsNow > 0, tasks: has('question', 'screen'), outcomes: (p ? p.findings.some(f => f.status === 'open') : S.findingsOpen > 0) || has('owner-criterion', 'criterion', 'criteria'), docs: has('charter', 'charter-tampered', 'ask') };
  };
  const tabs = (a, tab, S) => { const red = S ? needsYou(a, S) : {}; return `<nav class="tabs p-tabs" aria-label="${esc(a)}" data-r="tabs">${[
    ['overview', 'Overview'], ['map', 'Map'], ['tasks', 'Tasks', S?.tasksOpen || ''], ['outcomes', 'Outcomes', S?.outcomes?.of ? `${S.outcomes.met}/${S.outcomes.of}` : ''], ['docs', 'Docs'], ['settings', 'Settings'],
  ].map(([k, t, c]) => `<a class="tab" href="${href(a, k)}"${tab === k || (k === 'overview' && tab === 'activity') ? ' aria-current="page"' : ''}>${t}${c ? `<span class="count">${c}</span>` : ''}${red[k] ? `${dot('needs')}<span class="sr-only">, needs you</span>` : ''}</a>`).join('')}</nav>`; };

  // ── Mounting and patching ──
  const dialogs = a => `<dialog class="p-dialog" id="p-stop" aria-labelledby="pstop-t" aria-describedby="pstop-d"><h2 id="pstop-t">Stop the lead for ${esc(a)}?</h2>
      <p id="pstop-d">Nothing new starts until you start it again. Running tasks finish the try they are on.</p>
      <div class="p-dialog-act"><button class="btn btn-secondary" type="button" value="keep" autofocus>Keep it running</button><button class="btn btn-danger" type="button" value="go">Stop the lead</button></div></dialog>
    <dialog class="p-dialog" id="p-audit" aria-labelledby="paud-t" aria-describedby="paud-d"><h2 id="paud-t">Run an audit of ${esc(a)} now?</h2>
      <p id="paud-d">Independent checkers look over what’s built so far, against your charter, outcomes and spec. It costs from today’s spend. Anything only you can decide comes to your Inbox.</p>
      <div class="p-dialog-act"><button class="btn btn-secondary" type="button" value="keep" autofocus>Not now</button><button class="btn btn-primary" type="button" value="go">Run the audit</button></div></dialog>`;

  // The list under a find box is drawn by itself as the owner types, and when news comes while they are still in the box
  // (a region being typed in is left alone, so without this it would stand still). Open rows stay open.
  const FOUND_IN = { tasks: tasksFound, docs: questionsFound };
  function refill(p) {
    const box = $('p-found'); if (!box || !p) return;
    const html = FOUND_IN[box.dataset.found](p), tpl = document.createElement('template'); tpl.innerHTML = html;
    box.querySelectorAll('details[data-key]').forEach(d => { const n = [...tpl.content.querySelectorAll('details[data-key]')].find(x => x.dataset.key === d.dataset.key); if (n && d.open) n.open = true; });
    box.replaceChildren(...tpl.content.children);
  }
  const patch = (root, regions) => { patchRegions(root, regions, parts, sayChanged); if (document.activeElement?.id === 'p-find') keepPlace(() => refill(seen.get(pa()))); };

  function draw(p, tab, sub) {
    const C = counts(), a = p.alias;
    const S = C.projects[a] || { waiting: 0, needsNow: 0, working: 0, spentToday: 0, dayLimit: 0, spentTotal: 0, tasks: {}, outcomes: { met: 0, of: 0 }, checks: { passing: 0, of: 0 } };
    const own = state.queue.filter(q => q.project === a && !Inbox.isHidden(q.key));
    const regions = [['head', head(p, S)], ['tabs', tabs(a, tab, S)]];
    let body;
    if (tab === 'overview') {
      const r = [['round', roundCard(p)], ['now', now(p, S, own)], ['facts', facts(p, S)], ['needs', needs(S, own)], ['work', work(p)], ['recent', recent(p)]], of = Object.fromEntries(r);
      regions.push(...r);
      body = `<div class="pp pp-over${failedAt ? ' is-stale' : ''}"><div class="p-col">${of.now}${of.needs}${of.round}${of.work}${of.recent}</div>${of.facts}</div>`;
    } else if (tab === 'map') {
      body = ''; // MapTab's box goes in here, and no redraw goes near it
    } else if (tab === 'settings' || tab === 'activity') {
      body = `<div data-host="${tab}" data-a="${esc(a)}"></div>`; // Settings and Activity draw and patch what is in here themselves
    } else {
      const html = tab === 'tasks' ? tasksTab(p, S) : tab === 'outcomes' ? `${outcomesTab(p, S)}${auditsTab(p)}` : docsTab(p, sub);
      const one = `<div class="p-col p-list" data-r="list">${html}</div>`;
      regions.push(['list', one]);
      body = one;
    }
    const key = `${a}/${tab}/${tab === 'docs' ? sub || '' : ''}`;
    const view = $('view');
    const root = view.querySelector(':scope > .project');
    // What to hold on to: only from a tab of this project. Read before the page or the row is replaced.
    // A task page's root is a `.project` too, with no key.
    const mine = !!root?.dataset.key?.startsWith(`${a}/`);
    // On a very narrow phone the tab row scrolls sideways; a new one starts at its left end, with the tab just pressed off screen.
    const x = mine ? root.querySelector('.p-tabs')?.scrollLeft : 0;
    const keepSide = () => { if (x) view.querySelector(':scope > .project').querySelector('.p-tabs').scrollLeft = x; };
    if (root && root.dataset.key === key) { patch(root, regions); if (tab === 'map') MapTab.show(a, Rows.quietNow(p)); return keepSide(); }
    // The Map tab doesn't scroll: how far the head had gone is kept in --up there (keepTabs).
    const fromMap = mine && root.dataset.key === `${a}/map/`, y0 = !sub && mine ? (fromMap ? parseFloat(view.style.getPropertyValue('--up')) || 0 : scrollY) : 0;
    // What Settings or Activity had already drawn while this page was still loading stays.
    const host = body.startsWith('<div data-host') ? view.querySelector(`[data-host="${tab}"][data-a="${CSS.escape(a)}"]`) : null;
    view.innerHTML = `<div class="project" data-key="${esc(key)}">${regions[0][1]}${regions[1][1]}<div class="hf-body${tab === 'map' ? ' p-map' : ''}">${body}</div>${dialogs(a)}</div>`;
    if (host) view.querySelector(`[data-host="${tab}"]`).replaceWith(host);
    parts = new Map(regions); pageKey = key;
    if (tab === 'map') { keepSide(); view.style.removeProperty('--up'); if (y0) keepTabs(view.querySelector(':scope > .project'), y0); return MapTab.show(a, Rows.quietNow(p)); }
    keepSide();
    // Documents were folds here once, and test/docs-tab.test.mjs still asks for this line. land() is what opens a
    // document at its top now; asked of the lead: take this line and that test out together.
    if (sub && tab === 'docs') { void view.offsetHeight; view.querySelector(`details[data-doc="${CSS.escape(sub)}"]`)?.scrollIntoView({ block: 'start' }); }
    if (y0) keepTabs(view.querySelector(':scope > .project'), y0);
    if (y0 && fromMap) scrollTo({ top: y0 });
  }

  // A tab can be far shorter than the one left (a new project's Docs is hardly taller than the window). The browser then
  // pulls the scroll back, and the head and tab row jump under the pointer that just pressed the tab (the owner: "the
  // whole screen moves up"). Give the page just enough height to leave them where they were: up to the scroll where the
  // tab row reaches the bar it sticks to.
  // The map fills the room under the tab row, so its page can't scroll: it stands that much higher instead.
  function keepTabs(page, y0) {
    const tabs = page.querySelector('.p-tabs'), css = getComputedStyle(tabs);
    const bar = css.position === 'sticky' ? parseFloat(css.top) : document.querySelector('.hf-top')?.offsetHeight || 0;
    // The tab row's own place in the page, taken from what follows it: a stuck row reports where it is stuck.
    const at = page.querySelector(':scope > .hf-body').getBoundingClientRect().top + scrollY - tabs.offsetHeight;
    const need = Math.min(y0, at - bar), room = () => document.documentElement.scrollHeight - innerHeight;
    if (need > 0 && pageKey.endsWith('/map/')) return $('view').style.setProperty('--up', `${need}px`);
    // A section not drawn yet stands at a guessed height (content-visibility), so room now is not room a frame later: a
    // new project's Overview shrank then and pulled the head down (9px from the map, 28 on a phone). Only a page two
    // windows longer than it needs is surely long enough; any other gets its least height now.
    if (need <= 0 || room() >= need + 2 * innerHeight) return;
    // Twice: the first pixels may only fill space the window's height was already giving the page.
    const short = room() < need;
    for (let i = 0; i < 2 && (!i || room() < need); i++) page.style.minHeight = `${Math.ceil(page.offsetHeight + need - room())}px`;
    if (short) scrollTo({ top: need });
  }

  // An address can name a part of a tab: a document, the audits under Outcomes, one setting, a place on the map. Opened
  // once, when the owner goes there, never on a refresh.
  const lands = hash => /^#\/p\/[^/]+\/(outcomes\/audits|settings\/\w)/.test(hash);
  function land(a, tab, sub, y0) {
    const root = $('view').querySelector(':scope > .project');
    if (!root || !sub) return;
    if (tab === 'map') return MapTab.goTo(sub);
    if (tab === 'outcomes') { const s = $(sub); s?.scrollIntoView({ block: 'start' }); return s?.focus({ preventScroll: true }); }
    if (tab === 'settings') return Settings.openAt(sub);
    // The next document starts at its top, with the head and the tabs where they were.
    if (tab === 'docs' && y0) {
      const row = root.querySelector('.p-tabs'), at = root.querySelector(':scope > .hf-body').getBoundingClientRect().top + scrollY - row.offsetHeight - (parseFloat(getComputedStyle(row).top) || 0);
      keepTabs(root, y0);
      if (scrollY > at) scrollTo({ top: Math.max(0, at) });
    }
  }

  // Before the first read: the page's own shape as skeletons, counts hidden (States). The map, Settings and Activity
  // need nothing of this page's data: they open at once and stay while the head fills in.
  function loading(a, tab) {
    const sk = (w, h) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`, alone = ['map', 'settings', 'activity'].includes(tab);
    const body = tab === 'map' ? '' : alone ? `<div data-host="${tab}" data-a="${esc(a)}"></div>`
      : `<div class="pp pp-over p-skel" aria-busy="true" aria-label="Loading ${esc(a)}"><div class="p-col"><section class="p-now">${sk('70%', 32)}${sk('50%', 16)}</section>${[3, 4].map(n => `<section class="p-sec">${sk('120px', 16)}${Array.from({ length: n }, () => sk('100%', 44)).join('')}</section>`).join('')}</div>${tab === 'overview' ? `<div class="side">${sk('100%', 220)}</div>` : ''}</div>`;
    if (tab === 'map') $('view').style.removeProperty('--up');
    $('view').innerHTML = `<div class="project" data-key="">${headOf(a, '', talkBtn(a))}${tabs(a, tab, null)}<div class="hf-body${tab === 'map' ? ' p-map' : ''}">${body}</div></div>`;
    pageKey = '';
    if (tab === 'map') MapTab.show(a);
  }
  function error(a, tab) {
    if (tab === 'map' || tab === 'settings') return; // the map says it itself, and keeps trying; Settings has what it needs
    $('view').innerHTML = `<div class="project" data-key="">${headOf(a, '', talkBtn(a))}${tabs(a, tab, null)}<div class="hf-body">${loadError(`The ${a} page`)}</div></div>`;
    pageKey = '';
  }
  // The server doesn't know this project (404): say so with a way back, and don't retry (Settings' unknown project).
  function missing(a) {
    MapTab.leave();
    $('view').innerHTML = `<div class="project" data-key="">${headOf(a, '', '')}<div class="hf-body"><p class="p-empty"><b>There’s no project called ${esc(a)}.</b><span><a class="link" href="#/projects">All projects</a></span></p></div></div>`;
    pageKey = `missing:${a}`;
  }

  // What draws itself inside this page's box.
  const inside = (tab, refreshing, wait) => (tab === 'settings' ? Settings.show() : tab === 'activity' ? Activity.show(refreshing, wait) : null);

  async function show(a, tab, sub, refreshing, wait) {
    if (!TABS.includes(tab)) tab = 'overview';
    const hash = location.hash, had = seen.get(a), y0 = scrollY;
    if (refreshing && pageKey === `missing:${a}`) return;
    // A tab or a document pressed with the keyboard is gone with the old page: the focus goes to the one opened.
    const from = refreshing ? null : document.activeElement?.closest?.('.p-tabs') ? '.p-tabs [aria-current]' : document.activeElement?.closest?.('.d-nav, .read .back') ? (sub ? '.read .p-say' : '.d-nav a') : null;
    if (!refreshing) { find = ''; older = FIRST; }
    const fresh = !had || !(refreshing && pageKey.startsWith(`${a}/`));
    // The first draw after a page load comes as a refresh too, so what counts is whether this address was landed on.
    let own = null;
    if (!refreshing) landedAt = '';
    const arrive = () => { if (landedAt === hash) return; landedAt = hash; if (from) $('view').querySelector(from)?.focus({ preventScroll: true }); land(a, tab, sub, y0); };
    if (fresh) {
      if (had) draw(had, tab, sub); else loading(a, tab);
      own = inside(tab, false, wait);
      if (had) arrive();
    }
    let p;
    try { p = await get(`/api/project/${encodeURIComponent(a)}${wait ? '?wait' : ''}`); } catch (e) {
      if (e.message === 'signed out') throw e;
      if (location.hash === hash && e.message === 'HTTP 404') { seen.delete(a); missing(a); return; }
      if (location.hash === hash) { if (had) draw(had, tab, sub); else error(a, tab); } // keep what's shown; the head says it's retrying
      return own;
    }
    if (location.hash !== hash) return; // the owner has already moved on
    seen.set(a, p);
    draw(p, tab, sub);
    if (tab === 'settings' || !fresh) own = inside(tab, true, wait);
    arrive();
    MapTab.warm(); // the map's code is there before its tab is pressed
    return own;
  }

  // ── Acting in place: the lead menu, the confirms, audits, findings, charter and rulings ──
  const pa = () => location.hash.split('/')[2] ? decodeURIComponent(location.hash.split('/')[2]) : '';
  const menu = () => [document.querySelector('.project [data-pa="menu"]'), $('lead-menu')];
  const closeMenu = () => { const [b, pop] = menu(); if (pop && !pop.hidden) { pop.hidden = true; b.setAttribute('aria-expanded', 'false'); } };
  async function run(btn, body, done, busyText, refused, opts) {
    const was = btn?.innerHTML;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if (busyText) btn.textContent = busyText; }
    const changed = e => isChanged(e) && (toast(saidChanged(e), { error: true }), redraw(), true);
    const r = await act(body, done, refused || changed, opts);
    if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); if (busyText) btn.innerHTML = was; }
    return r;
  }
  function confirmIn(id, go) {
    const d = $(id); if (!d) return;
    const back = document.activeElement;
    d.querySelectorAll('button').forEach(b => { b.onclick = () => { d.close(); if (b.value === 'go') go(); else back?.focus?.(); }; });
    d.showModal();
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('.project')) return closeMenu();
    const b = e.target.closest('[data-pa]');
    const [mb, pop] = menu();
    if (pop && !pop.hidden && !pop.contains(e.target) && b !== mb) closeMenu();
    if (!b) return;
    const a = pa();
    switch (b.dataset.pa) {
      case 'menu': e.stopPropagation(); pop.hidden = !pop.hidden; b.setAttribute('aria-expanded', String(!pop.hidden)); if (!pop.hidden) pop.querySelector('button').focus(); break;
      case 'restart': closeMenu(); mb?.focus(); run(null, { action: 'lead-restart', project: a }, `Restarting the lead for ${a}`); break;
      case 'stop': closeMenu(); confirmIn('p-stop', () => { mb?.focus(); run(mb, { action: 'lead-stop', project: a }, `Stopped the lead for ${a}`, 'Stopping…'); }); break;
      case 'start': run(b, { action: 'lead-start', project: a }, `Starting the lead for ${a} in a terminal on this PC`, 'Starting…'); break;
      case 'talk': MapTab.tell(a, { id: '', kind: b.dataset.kind, name: b.dataset.name }); break;
      case 'older': {
        const had = new Set([...document.querySelectorAll('#p-found a.hit')].map(x => x.getAttribute('href')));
        older += MORE; refill(seen.get(a));
        // The keyboard carries on at the first of the ones that came.
        [...document.querySelectorAll('#p-found > .p-sec a.hit')].find(x => !had.has(x.getAttribute('href')))?.focus({ preventScroll: true });
        break;
      }
      case 'audit': confirmIn('p-audit', () => { b.focus(); run(b, { action: 'audit', project: a }, `Started an audit of ${a}`, 'Starting…'); }); break;
      case 'finding': {
        if (justChanged(b)) return;
        const note = ($(`fn-${b.dataset.id}`)?.value || '').trim();
        run(b, { action: 'finding', project: a, id: b.dataset.id, verdict: b.dataset.verdict, note, version: b.dataset.v }, b.dataset.verdict === 'confirm' ? 'Asked the team to fix it' : 'Marked it fine');
        break;
      }
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const [b, pop] = menu(); if (pop && !pop.hidden) { closeMenu(); b.focus(); } } });
  // Opening the charter's editor is asking to write: the cursor goes in it.
  document.addEventListener('toggle', e => { if (e.target.matches?.('.p-edit[open]') && e.target.contains(document.activeElement)) $('ch-text')?.focus({ preventScroll: true }); }, true);
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'p-find') { find = t.value; return refill(seen.get(pa())); }
    if (t.id === 'ch-text') { const s = document.querySelector('[data-ch-save]'); if (s) s.disabled = t.value === t.defaultValue && !t.hasAttribute('data-draft'); }
    if (t.id === 'r-new') { const s = document.querySelector('[data-r-add]'); if (s) s.disabled = !t.value.trim(); }
    if (t.id === 'ch-q' && t.value.trim()) { $('ch-qe').hidden = true; t.removeAttribute('aria-invalid'); }
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-pa-form]');
    if (!f) return;
    e.preventDefault();
    const a = pa(), btn = f.querySelector('[type="submit"]'), ta = f.querySelector('textarea');
    const v = ta.value.trim();
    if (f.dataset.paForm === 'charter-approve' && !v) { $('ch-qe').hidden = false; ta.setAttribute('aria-invalid', 'true'); return ta.focus(); }
    if (!v || justChanged(btn)) return;
    const body = f.dataset.paForm === 'charter-save' ? { action: 'charter-save', project: a, text: ta.value, base: f.dataset.v }
      : f.dataset.paForm === 'charter-approve' ? { action: 'charter-approve', project: a, quote: v, version: f.dataset.v }
      : { action: 'ruling', project: a, text: v };
    const done = { 'charter-save': 'Saved the charter', 'charter-approve': `Approved the charter for ${a}`, ruling: `Added the ruling for ${a}` }[f.dataset.paForm];
    ta.blur();
    // Approving with unsaved charter text (the lead's draft, or the owner's edits) saves it first, then approves: the
    // same two actions, in order (F-2).
    const text = $('ch-text');
    // A save over a charter that changed meanwhile is refused; the words typed here stay in the box.
    // Once that has been said, the next press is made knowing it, at the newer version.
    // Only this project's form: the owner may have opened another charter while the page read again.
    const told = () => { const fm = pa() === a && $('ch-text')?.closest('form'); if (fm?.dataset.next) { fm.dataset.v = fm.dataset.next; delete fm.dataset.next; } };
    const kept = e => isChanged(e) && (toast('The charter changed since you opened it, so nothing was saved: your words are still here, and saving again replaces the newer text.', { error: true }), redraw().then(told), true);
    if (f.dataset.paForm === 'charter-approve' && text && (text.value !== text.defaultValue || text.hasAttribute('data-draft'))) {
      // What is approved is what was just saved, so its version comes from the save.
      if (await run(btn, { action: 'charter-save', project: a, text: text.value, base: text.form.dataset.v }, 'Saved the charter', '', kept, { reply: j => { body.version = j.version; } }) === null) return;
    }
    const r = await run(btn, body, done, '', f.dataset.paForm === 'charter-save' ? kept : undefined);
    // The refresh may have replaced the form: settle the field that is on screen now, not the one sent.
    const cur = $(ta.id);
    if (r !== null && cur) { if (f.dataset.paForm === 'charter-save') cur.defaultValue = cur.value = ta.value; else cur.value = cur.defaultValue = ''; }
  });

  return { show, nowOf, newAddress, lands };
})();

// ---------- task page (D6 Task page; UX-4 A, UX-5 A, UX-10 A; R17-R20) ----------
// What it is doing, whether it is really working, and the proof, in that order. Status, tries, money and outcomes come
// from the one summary (the same figures as the Office and the project page); the task's read adds its question,
// proof, review and history. Agent text goes through esc() or md(); pictures and recordings come from the view port.
const Task = (() => {
  const seen = new Map(); // task id → the last read, so switching to the page paints at once
  let parts = new Map(), pageId = '', shots = []; // the task's pictures and recordings, as the full-screen viewer takes them
  const lazy = new Map(); // fold key → body, made when the fold opens (the brief and notes can be long)
  const dot = (k, word) => Office.dotOf(k, word);
  const viewAt = (port, u) => port && u ? `${location.protocol}//${location.hostname}:${vport(port)}${u}` : '';
  const plain = s => String(s || '').replace(/[`*_#>|]/g, '').replace(/\s+/g, ' ').trim();
  const clip = (s, n) => s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`;
  const TRY = { f: 'failed the check', p: 'passed', n: 'now', x: 'ended without a check', '': 'not used' };
  const idsOf = c => String(c || '').toUpperCase().split(/[\s,;]+/).filter(Boolean);

  // One task's events in words (Latest steps and History).
  function stepWords(e) {
    const m = e.msg || '';
    if (e.type === 'iteration') {
      const x = m.match(/#(\d+)\s+(\w+)(?:.*?check (\w+))?/);
      if (x) return `Try ${x[1]} ended${x[3] === 'pass' ? ': the check passed' : x[3] === 'fail' ? ': the check failed' : ''}`;
    }
    if (e.type === 'paced') return 'Waiting for your plan window';
    if (e.type === 'reviewed') { const x = m.match(/round (\d+): (\w+)/); if (x) return `Review round ${x[1]}: ${/approve/.test(x[2]) ? 'passed' : 'changes asked'}`; }
    if (e.type === 'review-started') return `The reviewer started${m ? ` ${m}` : ''}`;
    if (e.type === 'approved') return 'You approved the plan';
    // on its own task's page the task's title would only repeat the page's
    return sayLine(eventSay({ ...e, task: null }));
  }

  // ── The page's figures and words, from the summary first and the read second ──
  function view(t) {
    const m = t.meta, a = m.project || '';
    const p = (state?.projects || []).find(x => x.alias === a);
    const row = p?.tasks.find(x => x.id === m.id) || (state?.looseTasks || []).find(x => x.id === m.id) || {};
    const ag = p?.team.agents.find(x => x.id === m.id) || {};
    const T = { ...m, ...row };
    const s = taskStatus(T), reason = T.reason || '';
    const reviewing = ag.kind === 'reviewer' || /in review/.test(reason);
    const paced = s === 'running' && (ag.state === 'paced' || /^paced:/.test(reason));
    const live = row.live || t.live || {};
    const of = Number(T.iterations) || 0, n = live.current?.n || 0;
    const tries = [...(live.history || []).map(h => h.check === 'pass' ? 'p' : h.check === 'fail' ? 'f' : 'x'), ...(live.current ? ['n'] : [])];
    while (tries.length < of) tries.push('');
    const used = tries.filter(Boolean).length;
    const ids = idsOf(m.criteria);
    const outs = (p ? p.criteria : t.criteria || []).filter(c => ids.includes(c.id));
    const spent = row.cost !== undefined ? Number(((row.cost || 0) + (row.liveCost || 0)).toFixed(2)) : t.spend?.spent || Number(m.cost_usd || 0);
    const limit = Number(row.budget || t.spend?.limit || 0);
    const passed = /verdict:\s*\**\s*approve/i.test(t.review || '');
    const role = cap1(reviewing ? 'reviewer' : m.role || 'builder');
    const v = { id: m.id, title: titleWords(m.title), a, role, k: '', word: STATUS_WORD[s] || cap1(s), stage: 1, step: '', why: '', stop: '', dock: '',
      tries, used, of, n, outs, spent, limit, reason, eta: s === 'running' && !reviewing && !paced ? T.eta : null, t, m, ag, s, last: '', quiet: paced ? 0 : ag.quietMin || 0 };
    const merge = m.pr ? 'its pull request is ready for you to merge' : m.where === 'local' || T.autonomy === 'branch' ? 'it waits on its branch for you to merge' : 'it lands by itself';
    switch (s) {
      case 'running':
        Object.assign(v, paced
          ? { word: 'Waiting', stage: reviewing ? 3 : 1, step: pacedWords(ag), why: 'Your Claude plan window is nearly full, so it waits instead of running into the limit. It carries on by itself; nothing it did is lost.' }
          : reviewing
          ? { k: 'active', word: 'In review', stage: 3, step: ag.step || 'Checking the work against its outcomes', why: 'The reviewer checks the work against its outcomes, and looks at the proof, before it ships.' }
          : { k: 'active', word: 'Working', step: ag.step || 'Getting started', why: `It runs its check when this step is done. Once the check passes, the reviewer looks at the work.${T.eta ? ` Likely ${T.eta.low}–${T.eta.high} min left.` : ''}` });
        v.stop = 'Stop task…'; break;
      case 'needs-you': Object.assign(v, askOf(T.id).needs ? { k: 'needs', step: 'Asked you a question' } : { word: 'Waiting', step: askOf(T.id).step }, { why: 'It stopped to ask before choosing. It carries on as soon as you answer; nothing it did is lost.', stop: 'Stop task…', dock: 'answer' }); break;
      case 'planned': Object.assign(v, { stage: 0, step: 'Planned, and waits for your OK to start', why: `Up to ${of} tries${limit ? `, at most ${money(limit)}` : ''}.${m.files ? ` It owns ${m.files}.` : ''} Approve it here or in the Inbox.`, stop: 'Stop it', dock: 'plan' }); break;
      case 'queued': Object.assign(v, { stage: n || used ? 1 : 0, step: 'Queued, and starts when a teammate is free', why: reasonWords(T) ? `${reasonWords(T)}.` : 'Nothing to do: it starts by itself.', stop: 'Stop task…' }); break;
      case 'review': Object.assign(v, passed
        ? { k: 'done', word: 'Passed review', stage: 4, step: `Passed review; ${merge}`, why: 'Its check and the reviewer both passed it. What the reviewer checked is under Review.' }
        : { stage: 3, step: 'Waiting for the reviewer', why: 'Its check passed. The reviewer looks at the work next.' }); break;
      case 'done': Object.assign(v, { k: 'done', stage: 4, step: reasonWords(T) || 'Finished', why: 'It passed its check and review.' }); break;
      case 'stalled': Object.assign(v, { step: 'Stopped making progress', why: 'The lead decides what happens next: another try, a new plan, or a question for you.', stop: 'Stop task…' }); break;
      case 'paused': Object.assign(v, { step: stoppedByYou(reason) ? 'You stopped it' : 'Paused', why: 'This try’s work is kept as it is. The lead decides what happens next.' }); break;
      default: Object.assign(v, { step: v.word, why: reasonWords(T) ? `${reasonWords(T)}.` : '' });
    }
    if (v.k !== 'needs' && screenAsk(m.title)) Object.assign(v, { k: 'needs', word: 'Needs you', step: SCREEN_STEP });
    v.label = v.k === 'done' ? `${role} · finished ${longAgo(T.updated)}` : (s === 'running' && !paced) || s === 'needs-you' ? `${role} · now` : `${role} · ${when(paced && ag.lastAt ? ag.lastAt : T.updated)}`; // a paced card's updated is the runner's heartbeat
    v.last = ag.lastAt || T.updated;
    // Building fills to tries used of those it is likely to need; other stages have no measure, so their bar is whole.
    v.fill = v.stage === 1 && n ? Math.round(100 * n / Math.max(n, Number(T.eta?.expected) || of || n)) : 100;
    v.shots = media(t.evidence);
    return v;
  }

  // Pictures and recordings from the view port: a picture leads (a recording's first frame is often blank), the
  // first recording second, because it shows the most.
  function media(ev) {
    const cap = name => cap1(name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '));
    const list = (ev?.files || []).filter(f => (f.image || f.video) && f.url).map(f => ({ src: viewAt(ev.viewPort, f.url), name: f.name, cap: cap(f.name), kind: f.video ? 'rec' : /(^|[-_])(360|390|phone)([-_.]|$)/i.test(f.name) ? 'phone' : 'shot' }));
    const pic = list.findIndex(x => x.kind !== 'rec');
    if (pic > 0) list.unshift(...list.splice(pic, 1));
    const r = list.findIndex(x => x.kind === 'rec');
    if (r > 1) list.splice(1, 0, ...list.splice(r, 1));
    return list;
  }

  // ── Head: back to the project, the title, its status, and the one task action (R20) ──
  const statusChip = v => `<span class="p-lead t-status" data-k="${v.k}">${dot(v.k, v.word)}<span>${esc(v.word)}</span></span>`;
  const back = a => `<a class="back" href="${a ? `#/p/${encodeURIComponent(a)}/overview` : '#/projects'}">${I('chevron-left')}<span>${esc(a || 'Projects')}</span></a>`;
  const head = v => `<header class="hf-head" data-r="head">${back(v.a)}<h1>${esc(v.title)}</h1>${statusChip(v)}${v.stop ? `<button class="btn btn-secondary" type="button" data-ta="stop">${v.stop.endsWith('…') ? I('x') : ''}${v.stop}</button>` : ''}<span class="end">${liveLine()}${v.a ? talkAbout(v.a, 'task', v.t.id, v.title, 'btn-ghost btn-sm') + talkBtn(v.a) : ''}</span></header>`;

  // ── Now (R17): the latest step is the headline; why and what next; last active or the stuck signal; the stage ──
  const pulse = v => {
    if (v.k === 'done') return '';
    if (v.k === 'active' && v.quiet) return `<p class="t-pulse is-quiet">${I('refresh')}<span>Quiet for ${v.quiet} min, longer than usual. It usually reports every few minutes.</span></p>`;
    const into = v.k === 'active' && v.t.live?.current ? ` · ${v.t.live.current.minutes} min in` : '';
    return `<p class="t-pulse">${v.k === 'active' ? dot('active', 'Working') : ''}<span>Last active <b class="num">${esc(longAgo(v.last))}</b>${into}</span></p>`;
  };
  const stageTrack = v => {
    return `<ol class="p-phases t-stages" data-k="${v.k}" aria-label="Stage: ${STAGES[v.stage]}">${STAGES.map((name, i) => `<li class="${i < v.stage || (v.k === 'done' && i === v.stage) ? 'past' : i === v.stage ? 'now' : ''}"${i === v.stage ? ' aria-current="step"' : ''}>
      <span class="bar">${i === v.stage && v.k !== 'done' ? `<span class="fill" style="--f:${v.fill}%"></span>` : ''}</span><span class="n">${name}</span></li>`).join('')}</ol>`;
  };
  const figs = v => `<p class="p-figs num">
      ${v.eta ? `<span>likely <b>${v.eta.low}–${v.eta.high}</b> min left</span>` : ''}
      ${v.outs.length ? `<span><b>${v.outs.filter(met).length}</b> of ${v.outs.length} outcomes met</span>` : ''}
      ${v.limit ? `<span><b>${money(v.spent)}</b> of ${money(v.limit)}</span>` : `<span><b>${money(v.spent)}</b> spent</span>`}</p>`;
  const met = c => c.status === 'pass' || c.status === 'accepted';
  const now = v => `<section class="p-now t-now" aria-labelledby="now-h" data-r="now"><h2 class="section-label" id="now-h">${esc(v.label)}</h2>
      <p class="p-now-t" data-step>${esc(plain(v.step).replace(/[.:;,]$/, ''))}.</p>${v.why ? `<p class="lede">${esc(v.why)}</p>` : ''}
      ${pulse(v)}${stageTrack(v)}${figs(v)}</section>`;

  // ── Its question (needs you) and the dock: the Inbox's question, asked in place ──
  const ask = v => {
    if (v.dock !== 'answer') return v.dock === 'plan' ? `<div data-r="ask">${dock(v)}</div>` : '<div data-r="ask" hidden></div>';
    const q = v.t.ask || {}, words = [q.context, q.rest].filter(Boolean).join('\n\n');
    return `<div data-r="ask"><section class="p-sec t-ask" aria-labelledby="ask-h"><h2 class="p-h" id="ask-h">${askOf(v.id).needs ? dot('needs', 'Needs you') : ''}Its question</h2>
      <blockquote class="quote">${q.title ? `<p><b>${esc(q.title)}</b></p>` : ''}${words ? md(words) : ''}<footer>The ${esc(v.role.toLowerCase())}, try ${v.n || v.used || 1} of “${esc(v.title)}” · ${esc(longAgo(v.m.updated))}</footer></blockquote>
      ${q.options?.length ? `<fieldset class="choices"><legend class="section-label">Suggested answers</legend>${q.options.map((o, i) => `<label class="choice"><input type="radio" name="t-ans" value="${i}"> ${esc(o)}</label>`).join('')}</fieldset>` : ''}
      ${q.suggested ? `<p class="p-quiet">What it will do if you don’t mind: ${esc(q.suggested)}</p>` : ''}</section>${dock(v)}</div>`;
  };
  const dock = v => v.dock === 'answer' ? `<form class="dock t-dock" aria-label="Answer the ${esc(v.role.toLowerCase())}" data-dock="answer" data-item="question"${vAttr(v.t.ask?.version)}>
      <label class="sr-only" for="t-own">${v.t.ask?.options?.length ? 'Or write your own answer' : 'Your answer'}</label>
      <textarea class="input" id="t-own" rows="1" placeholder="${v.t.ask?.options?.length ? 'Or write your own answer' : 'Your answer'}" aria-describedby="t-msg"></textarea>
      <div class="dock-row"><span class="dock-msg" id="t-msg" data-msg hidden></span><span class="spacer"></span><button class="btn btn-primary" type="submit" data-go>Send answer</button></div></form>`
    : `<form class="dock t-dock" aria-label="Approve the plan" data-dock="plan" data-item="plan"${vAttr(v.t.planVersion)}>
      <div class="dock-row"><span class="dock-msg" id="t-msg" data-msg>Up to ${v.of} tries${v.limit ? ` · at most ${money(v.limit)}` : ''}</span><span class="spacer"></span><button class="btn btn-primary" type="submit" data-go>Approve plan</button></div>${faceOn() ? '' : '<p class="dock-face">Protect approvals with Face ID in <a class="link" href="#/settings">Settings &gt; Devices</a>.</p>'}</form>`;

  // ── Shown working (R18): pictures large, the recording first; the run log under it ──
  function proof(v) {
    const ev = v.t.evidence, list = v.shots, tl = v.t.timeline || [];
    const at = tl.filter(e => e.type === 'evidence').at(-1);
    const tryOf = at && [...tl.slice(0, tl.indexOf(at))].reverse().find(e => e.type === 'iteration')?.msg?.match(/#(\d+)/)?.[1];
    const others = (ev?.files || []).filter(f => !f.image && !f.video && !f.audio && f.url), heard = (ev?.files || []).filter(f => f.audio && f.url);
    // It leads with a plain sentence of what is shown (F-6); the agent's own notes are folded under it.
    const nOf = (n, one) => n ? `${n} ${one}${n === 1 ? '' : 's'}` : '';
    const shownList = [nOf(list.filter(x => x.kind !== 'rec').length, 'screenshot'), nOf(list.filter(x => x.kind === 'rec').length, 'recording'), nOf(heard.length, 'sound')].filter(Boolean);
    // The builder made these, whoever holds the task now.
    const note = shownList.length ? `${shownList.length > 1 ? `${shownList.slice(0, -1).join(', ')} and ${shownList.at(-1)}` : shownList[0]} of the work.` : ev?.notes ? `The ${(v.m.role || 'builder').toLowerCase()} wrote notes on what it did.` : '';
    const lines = (v.t.lastCheck || '').trim().split('\n').filter(l => l.trim()).slice(-4);
    const frame = x => `<button class="frame${x.kind === 'phone' ? ' is-phone' : ''}" type="button" data-ta="shot" data-shot="${esc(`${v.id}/${x.name}`)}" aria-label="${esc(x.cap)}${x.kind === 'rec' ? ', recording' : ''}. Open large">
        <span class="frame-img">${x.kind === 'rec' ? `<video src="${esc(x.src)}" preload="metadata" muted playsinline data-len></video><span class="play">${I('play')}<span>Recording</span></span>` : `<img src="${esc(x.src)}" alt="" decoding="async" loading="lazy">`}</span>
        <span class="frame-cap"><b>${esc(x.cap)}</b><span>${x.kind === 'rec' ? 'Recording' : x.kind === 'phone' ? 'Phone' : 'Screenshot'}</span></span></button>`;
    const shown = list.length > 3 ? list.slice(0, 2) : list;
    const more = list.length > 3 ? `<button class="frame frame-more" type="button" data-ta="shot" data-shot="${esc(`${v.id}/${list[2].name}`)}" aria-label="See all ${list.length} pictures and recordings, from the third"><span class="frame-img"><b>+${list.length - 2}</b>more</span><span class="frame-cap"><b>See them all</b><span>${list.length} in all</span></span></button>` : '';
    if (ev?.notes) lazy.set('t-pnote', () => md(ev.notes));
    const body = list.length || heard.length || note ? `${note ? `<p class="t-note">${esc(note)}</p>` : ''}
        ${list.length ? `<div class="frames ${shown.length + (more ? 1 : 0) > 2 ? 'is-hero' : 't-two'}">${shown.map(frame).join('')}${more}</div>` : ''}
        ${sounds(heard, f => viewAt(ev.viewPort, f.url))}
        ${lines.length ? `<details class="details t-log" data-key="t-log"><summary>${I('log')}Run log · last ${lines.length} line${lines.length === 1 ? '' : 's'}${I('chevron-down')}</summary><div class="details-body"><pre>${lines.map(l => `<span${/✗|\bFAIL|\bfailed\b|Error/.test(l) ? ' class="bad"' : /✓|\bPASS|\bpassed\b|exit(ed)?( with)? 0\b/i.test(l) ? ' class="ok"' : ''}>${esc(l)}</span>`).join('\n')}</pre></div></details>` : ''}
        ${ev?.notes ? `<details class="details t-log" data-key="t-pnote"><summary>${I('doc')}Its notes on the proof${I('chevron-down')}</summary><div class="details-body" data-tlazy></div></details>` : ''}
        ${others.length ? `<details class="details t-log" data-key="t-files"><summary>${I('doc')}Other files · ${others.length}${I('chevron-down')}</summary><div class="details-body"><ul class="t-files">${others.map(f => `<li><a class="link" href="${esc(viewAt(ev.viewPort, f.url))}" target="_blank" rel="noopener">${esc(f.name)}${I('external')}</a></li>`).join('')}</ul></div></details>` : ''}`
      : `<p class="p-quiet">${v.k === 'active' ? `Nothing shown yet. The ${esc(v.role.toLowerCase())} shows its work when this step is done.` : v.k === 'done' ? 'It attached no screenshots or recordings.' : 'Nothing shown yet. Screenshots and recordings appear here once it starts.'}</p>`;
    return `<section class="p-sec t-proof" aria-labelledby="proof-h" data-r="proof"><h2 class="p-h" id="proof-h">Shown working ${at ? `<span class="n num">${tryOf ? `From try ${tryOf} · ` : ''}${esc(when(at.ts))}</span>` : ''}</h2>${body}</section>`;
  }

  // ── Latest steps: what it is doing now, then the newest events ──
  const row = ([ts, w], i) => `<li${i === 0 ? ' data-k="done"' : ''}><time class="num" datetime="${esc(ts)}">${esc(when(ts))}</time><span>${esc(clip(plain(w), 200))}</span></li>`;
  const steps = v => {
    const list = [...(v.k === 'active' && v.ag.step ? [[v.ag.lastAt, v.ag.step]] : []), ...[...(v.t.timeline || [])].reverse().map(e => [e.ts, stepWords(e)])].slice(0, 4);
    return `<section class="p-sec" aria-labelledby="steps-h" data-r="steps"><h2 class="p-h" id="steps-h">Latest steps</h2>
      ${list.length ? `<ol class="p-feed">${list.map(row).join('')}</ol>` : '<p class="p-quiet">Not started yet.</p>'}</section>`;
  };

  // ── Review: the verdict, with the reviewer's notes folded ──
  const review = v => {
    const r = v.t.review || '', at = (v.t.timeline || []).filter(e => e.type === 'reviewed').at(-1);
    let body;
    if (!r.trim()) body = `<p class="p-quiet">${v.word === 'In review' ? 'The reviewer is checking it now.' : 'Not reviewed yet. The reviewer looks at the work once the check passes.'}</p>`;
    else {
      lazy.set('t-review', () => md(r));
      const ok = /verdict:\s*\**\s*approve/i.test(r);
      body = `<div class="t-review"><p><span class="t-verdict${ok ? '' : ' is-changes'}">${ok ? `${I('check')}Passed` : 'Changes asked'}</span><span class="p-quiet">Reviewer${at ? ` · ${esc(when(at.ts))}` : ''}</span></p>
        ${ok ? '' : `<p class="p-quiet">The ${esc((v.m.role || 'builder'))} works on them in its next try.</p>`}
        <details class="details t-log" data-key="t-review"><summary>${I('doc')}The reviewer’s notes${I('chevron-down')}</summary><div class="details-body" data-tlazy></div></details></div>`;
    }
    return `<section class="p-sec" aria-labelledby="rev-h" data-r="review"><h2 class="p-h" id="rev-h">Review</h2>${body}</section>`;
  };

  // ── History and notes (R19): folded; each says how much is inside ──
  const folds = v => {
    const t = v.t, tl = [...(t.timeline || [])].reverse();
    const notes = (t.progress.match(/^## /gm) || []).length, dec = (t.decisions.match(/^- /gm) || []).length;
    const it = (t.timeline || []).filter(e => e.type === 'iteration').at(-1);
    lazy.set('t-hist', () => `<ol class="p-feed">${tl.map(e => `<li><time class="num" datetime="${esc(e.ts)}">${esc(when(e.ts))}</time><span>${esc(clip(plain(stepWords(e)), 240))}</span></li>`).join('')}</ol>`);
    lazy.set('t-notes', () => md(t.progress));
    lazy.set('t-dec', () => md(t.decisions));
    lazy.set('t-brief', () => md(t.body));
    lazy.set('t-check', () => `<p><code>${esc(v.m.check)}</code>${it ? ` · Last run ${esc(when(it.ts))}: ${v.m.last_check === 'pass' ? 'passed' : v.m.last_check === 'fail' ? 'failed' : 'no result'}` : ' · Not run yet'}</p>${t.lastCheck ? `<pre class="t-out">${esc(t.lastCheck.trim().split('\n').slice(-60).join('\n'))}</pre>` : ''}`);
    const f = (key, title, more = '') => `<details class="details" data-key="${key}"${more}><summary>${title}${I('chevron-down')}</summary><div class="details-body" data-tlazy></div></details>`;
    return `<section class="p-sec t-folds" aria-label="History and notes" data-r="folds">
      ${f('t-hist', `History · ${tl.length} event${tl.length === 1 ? '' : 's'}`)}
      ${notes || t.progress.trim() ? f('t-notes', `Progress notes${notes ? ` · ${notes}` : ''}`) : ''}
      ${f('t-dec', `Decided without you · ${dec || 'none'}`)}
      ${f('t-brief', 'The brief', vAttr(t.planVersion))}
      ${f('t-check', 'Last check')}</section>`;
  };

  // ── Facts: status, tries, its own spend, outcomes, the work ──
  const facts = v => {
    const m = v.m, pct = v.limit ? Math.min(100, Math.round(v.spent / v.limit * 100)) : 0;
    const fails = v.tries.filter(x => x === 'f').length;
    const tryNote = v.tries.includes('p') ? `${fails ? `${fails === 1 ? 'One try' : `${fails} tries`} failed the check; the` : 'The'} last check passed.`
      : fails ? `${fails === 1 ? 'One try' : `${fails} tries`} failed the check; each new try starts from what the last one learned.` : v.used ? 'Each try ends with its check.' : `It may use up to ${v.of}.`;
    const words = c => met(c) ? `Met ${when((c.history || []).at(-1)?.at)}` : c.status === 'awaiting-owner' ? 'Waiting for your judgement in the Inbox' : c.status === 'fail' ? 'Not yet: its check is failing' : 'Not met yet';
    const pr = m.pr ? `<dt>Pull request</dt><dd><a class="link" href="${esc(m.pr)}" target="_blank" rel="noopener">${esc(m.pr.replace(/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\//, 'Draft #'))}${I('external')}</a></dd>` : m.branch ? `<dt>Branch</dt><dd class="mono">${esc(m.branch)}</dd>` : '';
    return `<aside class="p-facts" aria-label="Facts" data-r="facts"><details class="p-factsfold is-fold" data-key="facts">
      <summary><span>Details</span><span class="num">${money(v.spent)}${v.limit ? ` of ${money(v.limit)}` : ''}</span>${I('chevron-down')}</summary>
      <div class="p-facts-in">
        <section class="p-fact" aria-labelledby="f-st"><h3 class="section-label" id="f-st">Status</h3>
          <p class="t-st" data-k="${v.k}">${dot(v.k, v.word)}<b>${esc(v.word)}</b></p>
          <dl class="p-dl"><dt>ID</dt><dd class="num">${esc(v.id)}</dd><dt>Who</dt><dd>${esc(cap1(m.role || 'builder'))}</dd>${m.created ? `<dt>Started</dt><dd>${esc(`${day(m.created)}, ${hhmm(m.created)}`)}</dd>` : ''}${v.a ? `<dt>Project</dt><dd><a class="link" href="#/p/${encodeURIComponent(v.a)}/overview">${esc(v.a)}</a></dd>` : ''}</dl></section>
        <section class="p-fact" aria-labelledby="f-try"><h3 class="section-label" id="f-try">Tries</h3>
          <div class="t-tryrow"><ol class="t-tries" aria-label="${v.used} of ${v.of} tries used">${v.tries.map((x, i) => `<li data-t="${x === 'x' ? 'f' : x}" title="Try ${i + 1}: ${TRY[x]}"></li>`).join('')}</ol><span class="num">${v.used} of ${v.of}</span></div>
          <p class="p-quiet">${tryNote}</p>
          <div class="meter"><div class="meter-head"><span>Spent on this task</span><b class="num">${money(v.spent)}${v.limit ? ` <small>of ${money(v.limit)}</small>` : ''}</b></div>
            ${v.limit ? `<div class="meter-track${pct >= 100 ? ' is-full' : ''}" role="img" aria-label="${esc(`${money(v.spent)} of ${money(v.limit)} spent`)}"><i style="--value:${pct}%"></i></div>` : ''}
            <span class="meter-foot">Its own budget${v.a ? ` · part of ${esc(v.a)}’s day` : ''}</span></div></section>
        ${v.outs.length ? `<section class="p-fact" aria-labelledby="f-out"><h3 class="section-label" id="f-out">Outcomes · ${v.outs.filter(met).length} of ${v.outs.length}</h3>
          <ul class="p-outs t-outs">${v.outs.map(c => `<li data-met="${met(c)}"><span class="p-ok" role="img" aria-label="${met(c) ? 'Met' : 'Not met yet'}">${met(c) ? I('check') : ''}</span><span class="t"><b>${esc(c.statement)}</b><span class="s">${esc(c.id)} · ${esc(words(c))}</span></span></li>`).join('')}</ul></section>` : ''}
        <section class="p-fact" aria-labelledby="f-code"><h3 class="section-label" id="f-code">The work</h3>
          <dl class="p-dl">${(v.reason) ? `<dt>Runner’s note</dt><dd>${esc(v.reason)}</dd>` : ''}<dt>Check</dt><dd><code>${esc(m.check || 'none')}</code>${m.last_check ? ` · ${m.last_check === 'pass' ? 'last run passed' : m.last_check === 'fail' ? 'last run failed' : esc(m.last_check)}` : ''}</dd>
            ${m.files ? `<dt>Files</dt><dd class="mono">${esc(m.files)}</dd>` : ''}
            ${m.test_touch ? `<dt class="is-needs">Tests</dt><dd class="is-needs">Changed an existing test: <code>${esc(m.test_touch)}</code>. Look before you merge</dd>` : m.files ? '<dt>Tests</dt><dd>Didn’t change existing tests</dd>' : ''}
            ${pr}</dl></section>
      </div></details></aside>`;
  };

  // ── Mounting, patching, states ──
  const dialogs = `<dialog class="p-dialog" id="t-stop" aria-labelledby="tstop-t" aria-describedby="tstop-d"><h2 id="tstop-t"></h2><p id="tstop-d"></p>
      <div class="p-dialog-act"><button class="btn btn-secondary" type="button" value="keep" autofocus>Keep it running</button><button class="btn btn-danger" type="button" value="go">Stop the task</button></div></dialog>`;
  const fillLazy = root => root.querySelectorAll('details[open] > [data-tlazy]').forEach(b => { if (!b.childElementCount) b.innerHTML = lazy.get(b.parentElement.dataset.key)?.() || ''; });

  function draw(t) {
    const v = view(t);
    const regions = [['head', head(v)], ['now', now(v)], ['facts', facts(v)], ['ask', ask(v)], ['proof', proof(v)], ['steps', steps(v)], ['review', review(v)], ['folds', folds(v)]];
    shots = v.shots.map(x => ({ a: v.a || '', id: `${v.id}/${x.name}`, src: x.src, title: x.cap, cap: true, on: 'task' }));
    const box = $('view'), root = box.querySelector(':scope > .task');
    const cls = `p-grid t-grid${failedAt ? ' is-stale' : ''}${v.dock ? ' has-dock' : ''}`;
    if (root && root.dataset.id === v.id) {
      patchRegions(root, regions, parts, (el, old) => { fillLazy(el); sayChanged(el, old); });
      const g = root.querySelector('.t-grid'); if (g) g.className = cls;
      return;
    }
    box.innerHTML = `<div class="project task" data-id="${esc(v.id)}">${regions[0][1]}<div class="hf-body"><div class="${cls}">${regions[1][1]}${regions[2][1]}<div class="p-col">${regions.slice(3).map(r => r[1]).join('')}</div></div></div>${dialogs}</div>`;
    parts = new Map(regions); pageId = v.id;
    const f = box.querySelector('details[data-key="facts"]');
    if (f && isPhone()) f.open = false;
  }

  // Before the first read: Now, facts and two proof frames as skeletons (States); the title if the summary has it.
  function loading(id) {
    const row = (state?.projects || []).flatMap(p => p.tasks).find(x => x.id === id) || {};
    const sk = (w, h, more = '') => `<span class="skeleton" style="width:${w};height:${h}px${more}"></span>`;
    $('view').innerHTML = `<div class="project task" data-id=""><header class="hf-head">${back(row.project)}<h1>${esc(titleWords(row.title || ''))}</h1><span class="end">${liveLine()}</span></header>
      <div class="hf-body"><div class="p-grid t-grid" aria-busy="true" aria-label="Loading the task">
        <section class="p-now">${sk('96px', 12)}${sk('80%', 28)}${sk('95%', 16)}${sk('100%', 28, ';margin-top:8px')}</section>
        <aside class="p-facts"><div class="p-facts-in p-skel">${sk('100%', 96)}${sk('100%', 120)}</div></aside>
        <div class="p-col"><section class="p-sec">${sk('140px', 16)}<div class="frames t-two"><span class="skeleton" style="aspect-ratio:16/10"></span><span class="skeleton" style="aspect-ratio:16/10"></span></div></section></div></div></div></div>`;
    pageId = '';
  }
  function error(id) {
    const row = (state?.projects || []).flatMap(p => p.tasks).find(x => x.id === id) || {};
    $('view').innerHTML = `<div class="project task" data-id=""><header class="hf-head">${back(row.project)}<h1>${esc(row.title ? titleWords(row.title) : id)}</h1><span class="end">${liveLine()}</span></header><div class="hf-body">${loadError('This task')}</div></div>`;
    pageId = '';
  }
  // The server doesn't know this task (404): say so with a way back, and don't retry (Settings' unknown project).
  let gone = '';
  function missing(id) {
    $('view').innerHTML = `<div class="project task" data-id=""><header class="hf-head">${back('')}<h1>${esc(id)}</h1><span class="end">${liveLine()}</span></header><div class="hf-body"><p class="p-empty"><b>There’s no task called ${esc(id)}.</b><span><a class="link" href="#/projects">All projects</a></span></p></div></div>`;
    pageId = ''; gone = id;
  }

  async function show(id, refreshing) {
    const hash = location.hash, had = seen.get(id);
    if (refreshing && gone === id && !pageId) return;
    gone = '';
    if (had && !(refreshing && pageId === id)) draw(had);
    else if (!had) loading(id);
    let t;
    try { t = await get(`/api/task/${encodeURIComponent(id)}`); } catch (e) {
      if (e.message === 'signed out') throw e;
      if (location.hash !== hash) return;
      if (e.message === 'HTTP 404') { seen.delete(id); missing(id); return; }
      if (had) draw(had); else error(id); // a failed refresh keeps the page, marked stale
      return;
    }
    if (location.hash !== hash) return; // the owner has already moved on
    seen.set(id, t);
    draw(t);
  }

  // ── The dock: answer or approve at once, with Undo while the toast shows (UX-10); then it goes to Atelier ──
  let pend = null; // { body, timer } inside its Undo window
  function commit(opts = {}) {
    if (!pend || pend.face) return; // face: Face ID still open at the tap, nothing to send yet
    const { body, form } = pend; pend = null;
    form?.removeAttribute('data-hold');
    post(body, opts).then(() => { if (!opts.keepalive) refresh().catch(() => {}); }).catch(e => {
      if (opts.keepalive) return;
      if (isChanged(e)) return changed(body.id, e);
      const f = document.querySelector('.task [data-dock]');
      if (f) reset(f, /fetch|network/i.test(e.message) ? 'Couldn’t reach Atelier. Nothing was sent.' : e.message);
      else toast(/fetch|network/i.test(e.message) ? 'Couldn’t reach Atelier. Nothing was sent.' : e.message, { error: true });
    });
  }
  // The question or plan isn't what was drawn any more: draw it as it is now, keep what was typed, say so by the dock.
  async function changed(id, e) {
    const here = () => pageId === id ? document.querySelector('.task [data-dock]') : null;
    const form = here(), typed = form?.querySelector('textarea')?.value || '';
    if (form) reset(form, '');
    document.activeElement?.blur?.(); // a part being typed in is never redrawn
    document.querySelectorAll('.task input[name="t-ans"]').forEach(i => { i.checked = false; });
    await redraw();
    const now = here(), own = now?.querySelector('textarea');
    if (!now) return toast(saidChanged(e), { error: true });
    if (own) own.value = typed;
    now.querySelector(':scope > [data-said]')?.remove(); // said in full by the buttons instead
    reset(now, saidChanged(e));
  }
  function reset(form, err) {
    form.classList.remove('is-sent'); form.removeAttribute('data-hold');
    const go = form.querySelector('[data-go]'), msg = form.querySelector('[data-msg]'), own = form.querySelector('textarea');
    go.hidden = false; own?.removeAttribute('disabled');
    if (form.dataset.dock === 'plan') { msg.className = 'dock-msg'; msg.textContent = msg.dataset.was || msg.textContent; }
    else { msg.hidden = !err; msg.className = 'dock-msg'; msg.textContent = ''; }
    if (err) { msg.hidden = false; msg.className = 'dock-msg is-error'; msg.innerHTML = `${I('alert')}${esc(err)}`; }
    (own || go).focus();
  }
  function toastUndo(text) {
    const box = $('toasts');
    box.innerHTML = `<div class="toast toast-success" role="status"><span class="tick">${I('check')}</span><span class="toast-text">${esc(text)}</span><button class="toast-action" type="button" data-ta="undo">Undo</button><span class="toast-life" aria-hidden="true"></span></div>`;
    const t = box.firstChild;
    let left = 6000, started = Date.now();
    const run = () => { started = Date.now(); clearTimeout(pend?.timer); if (pend) pend.timer = setTimeout(close, left); };
    const hold = () => { clearTimeout(pend?.timer); left = Math.max(1500, left - (Date.now() - started)); };
    t.addEventListener('pointerenter', hold); t.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) hold(); });
    t.addEventListener('pointerleave', () => { if (!t.contains(document.activeElement)) run(); });
    t.addEventListener('focusout', e => { if (!t.contains(e.relatedTarget) && !t.matches(':hover')) run(); });
    toastKit(t, () => { clearTimeout(pend?.timer); close(); });
    run();
  }
  function close() { commit(); const box = $('toasts'); box.innerHTML = ''; }
  document.addEventListener('submit', e => {
    const form = e.target.closest('.task [data-dock]');
    if (!form) return;
    e.preventDefault();
    if (pend || justChanged(form)) return;
    const id = pageId, own = form.querySelector('textarea'), msg = form.querySelector('[data-msg]'), go = form.querySelector('[data-go]');
    let body, said, done;
    if (form.dataset.dock === 'answer') {
      const pick = document.querySelector('.task input[name="t-ans"]:checked'), picked = pick?.closest('.choice').textContent.trim() || '';
      const text = own.value.trim() || picked; // the answer as it reads on screen, not by its place in a newer list
      if (!text) { msg.hidden = false; msg.className = 'dock-msg is-error'; msg.innerHTML = `${I('alert')}Pick an answer or write your own.`; own.setAttribute('aria-invalid', 'true'); return own.focus(); }
      const who = (seen.get(id)?.meta.role || 'builder');
      body = { action: 'answer', id, text, version: form.dataset.v }; said = `Answered. The ${who} carries on.`; done = `Answered the ${who}.`;
    } else {
      body = { action: 'plan-approve', id, version: form.dataset.v }; said = `Approved. The ${seen.get(id)?.meta.role || 'builder'} starts within a minute.`; done = 'Approved the plan.';
      msg.dataset.was = msg.textContent;
    }
    const hold = (b, sentAlready) => {
      form.classList.add('is-sent'); form.setAttribute('data-hold', '');
      go.hidden = true; own?.setAttribute('disabled', ''); own?.removeAttribute('aria-invalid');
      msg.hidden = false; msg.className = 'dock-msg is-done'; msg.innerHTML = `${I('check')}${esc(said)}`;
      form.querySelector('.dock-face')?.remove();
      // Done at the tap already (no passkey on this PC after all): nothing to undo.
      if (sentAlready) { toast(done); refresh().catch(() => {}); return; }
      pend = { body: b, form };
      toastUndo(done);
    };
    if (!faceRisky(body) || !faceOn()) return hold(body);
    // Approving a plan asks for Face ID now, from the tap; the button stays as it is meanwhile.
    pend = { body: null, form, face: true };
    form.setAttribute('data-hold', ''); // no redraw under an open Face ID: a refusal takes this off (reset)
    go.disabled = true; go.setAttribute('aria-busy', 'true');
    faceFirst(body).then(({ body: b, done: d }) => { pend = null; go.disabled = false; go.removeAttribute('aria-busy'); hold(b, d); }, e => {
      pend = null; go.disabled = false; go.removeAttribute('aria-busy'); form.removeAttribute('data-hold');
      if (isChanged(e)) return changed(id, e);
      reset(form, e.message);
    });
  });
  document.addEventListener('input', e => {
    if (e.target.id === 't-own' || e.target.name === 't-ans') { const msg = document.querySelector('.task [data-dock] [data-msg].is-error'); if (msg) { msg.hidden = true; msg.className = 'dock-msg'; $('t-own')?.removeAttribute('aria-invalid'); } }
  });
  addEventListener('pagehide', () => commit({ keepalive: true }));

  // ── Stop (asks first: it can't be undone), its pictures (in the full-screen viewer, talk.js), Undo ──
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-ta]');
    if (!b) return;
    switch (b.dataset.ta) {
      case 'shot': if (typeof Talk !== 'undefined' && shots.length) Talk.look(shots, Math.max(0, shots.findIndex(x => x.id === b.dataset.shot)), b); break;
      case 'undo': {
        if (!pend) return;
        clearTimeout(pend.timer);
        const f = pend.form; pend = null;
        $('toasts').innerHTML = '';
        if (f?.isConnected) reset(f);
        break;
      }
      case 'stop': {
        const d = $('t-stop'), t = seen.get(pageId); if (!d || !t) return;
        const planned = t.meta.status === 'planned';
        $('tstop-t').textContent = `Stop “${t.meta.title}”?`;
        $('tstop-d').textContent = planned ? 'The plan is dropped and nothing starts. The lead can plan it again later.' : `The ${t.meta.role || 'builder'} stops now and this try’s work is kept as it is. The lead decides what happens next.`;
        d.querySelectorAll('button').forEach(x => { x.onclick = async () => {
          d.close();
          if (x.value !== 'go') return b.focus();
          const was = b.innerHTML; b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Stopping…';
          const r = await act({ action: 'task-stop', id: t.meta.id }, `Stopped “${t.meta.title}”`);
          if (r === null && b.isConnected) { b.disabled = false; b.removeAttribute('aria-busy'); b.innerHTML = was; }
        }; });
        d.showModal();
        break;
      }
    }
  });
  document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('.task details[open]')) fillLazy(d.parentElement); }, true);
  // A recording's pill shows its length once the browser knows it.
  document.addEventListener('loadedmetadata', e => {
    const v = e.target; if (!v.matches?.('video[data-len]') || !isFinite(v.duration)) return;
    const s = Math.round(v.duration), pill = v.nextElementSibling?.lastElementChild;
    if (pill) pill.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }, true);

  return { show };
})();

// ---------- new project ----------
// D6 New project (UX-12 B): one field that grows from a line into the brief draft (the lead reads it in full), team,
// shipping, repo, start the lead; "What happens next" beside it follows the choices. Same action as before: project-create.
const New = (() => {
  const isBrief = s => s.length > 280 || /\n/.test(s.trim());
  const words = s => (s.trim().match(/\S+/g) || []).length;
  const hint = s => !s.trim() ? 'One line is enough. Paste a whole brief if you have one.'
    : isBrief(s) ? `<b>Reads as your brief draft</b> · <span class="num">${words(s)}</span> words. The lead starts from it, in full, instead of a blank page.`
    : 'The lead turns this into a charter for you to approve.';
  const repoLine = n => (n ? `${esc(n)}, on your account` : 'Named after the project, on your account');
  const choice = (name, val, title, sub, on) => `<label class="choice is-two"><input type="radio" name="${name}" value="${val}"${on ? ' checked' : ''}><span><b>${title}</b><small>${sub}</small></span></label>`;
  const next = o => `<ol class="n-next">
      <li><b>Atelier makes the folder${o.repo ? ` and a private GitHub repo${o.name ? `, <span class="num">${esc(o.name)}</span>` : ''}` : ''}.</b><span>A few seconds.</span></li>
      ${o.lead ? `<li><b>The lead reads your ${o.brief ? 'brief' : 'description'} and drafts a charter.</b><span>About ten minutes. You can watch it in the Office.</span></li>
      <li><b>You approve the charter in the Inbox.</b><span>Nothing else to do until then.</span></li>`
      : '<li><b>The project waits with the lead off.</b><span>Start the lead from the project page when you’re ready.</span></li>'}
    </ol>`;
  // The folder and repo name, made the way the server makes it: "Realmillion" becomes realmillion, "Tide Times"
  // becomes tide-times. The owner types the name as they'd say it (4 Dec: "Realmillion" was refused for its capital).
  const slug = s => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const nameError = s => (!s ? 'Give it a name.' : !slug(s) ? 'Use some letters or numbers.'
    : (state?.projects || []).some(p => p.alias === slug(s)) ? `${esc(slug(s))} already exists. Pick another name.` : '');

  function show() {
    if ($('n-form')) return; // a refresh never wipes what the owner is typing
    $('view').innerHTML = `<div class="scr news"><header class="hf-head"><a class="back" href="#/projects">${I('chevron-left')}<span>Projects</span></a><h1>New project</h1></header>
      <div class="hf-body"><div class="n-grid">
      <form class="f-form n-form" id="n-form" novalidate>
        <div class="field">
          <label class="field-label" for="n-name">Name</label>
          <input class="input n-name" id="n-name" name="name" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="n-name-help">
          <span class="field-help" id="n-name-help">Used, in lowercase with dashes, for the folder and the GitHub repo.</span>
        </div>
        <div class="field n-desc" data-desc>
          <label class="field-label" for="n-desc">What it is <span class="faint">(one line, or paste a whole brief)</span></label>
          <textarea class="input" id="n-desc" name="desc" rows="2" aria-describedby="n-desc-hint" placeholder="A tide-times app for the three beaches near home…"></textarea>
          <span class="field-help n-hint" id="n-desc-hint" aria-live="polite">${I('plan')}<span>${hint('')}</span></span>
        </div>
        <fieldset class="f-sec"><legend>Team</legend>
          <div class="f-row3">
            ${choice('roster', 'pair', 'Pair', 'A lead, a builder and a reviewer. For small things.')}
            ${choice('roster', 'team', 'Team', 'Lead, designer, frontend, backend, reviewer.', true)}
            ${choice('roster', 'game', 'Game', 'Lead, game designer, gameplay, systems, reviewer.')}
          </div>
        </fieldset>
        <fieldset class="f-sec"><legend>Shipping</legend>
          <div class="f-row2">
            ${choice('ship', 'pr', 'Draft pull requests', 'You merge each one.', true)}
            ${choice('ship', 'merge', 'Straight to main', 'Reviewed work lands by itself.')}
          </div>
        </fieldset>
        <div class="f-checks">
          <label class="f-check"><input type="checkbox" name="github" checked><span>Make a private GitHub repo<small data-repo-name>${repoLine('')}</small></span></label>
          <label class="f-check"><input type="checkbox" name="lead" checked><span>Start the lead now<small>It drafts the charter first; you approve it in the Inbox.</small></span></label>
        </div>
        <div class="n-fail" data-fail role="alert" hidden></div>
        <div class="f-actions"><button class="btn btn-primary" type="submit" data-create>Create project</button><a class="btn btn-ghost" href="#/projects">Cancel</a></div>
      </form>
      <aside class="n-aside" aria-labelledby="n-next-h"><h2 class="section-label" id="n-next-h">What happens next</h2><div data-next>${next({ repo: true, lead: true, name: '', brief: false })}</div></aside>
      </div></div></div>`;
    wire($('n-form'));
  }

  function wire(f) {
    const ta = f.desc, nm = f.name, view = $('view');
    let kind = 'empty';
    const sync = () => {
      const s = ta.value, b = isBrief(s), k = b ? 'brief' : s.trim() ? 'line' : 'empty';
      view.querySelector('[data-desc]').classList.toggle('is-brief', b);
      // New words rise in (hf-tick) when the hint changes kind; the word count changes in place.
      const el = view.querySelector('.n-hint > span');
      if (k !== kind) el.replaceWith(Object.assign(document.createElement('span'), { innerHTML: hint(s) }));
      else if (b) el.innerHTML = hint(s);
      kind = k;
      view.querySelector('[data-repo-name]').innerHTML = repoLine(slug(nm.value));
      view.querySelector('[data-next]').innerHTML = next({ repo: f.github.checked, lead: f.lead.checked, name: slug(nm.value), brief: b });
    };
    f.addEventListener('input', sync); f.addEventListener('change', sync);
    const err = msg => {
      $('n-name-err')?.remove();
      if (!msg) { nm.removeAttribute('aria-invalid'); nm.setAttribute('aria-describedby', 'n-name-help'); return true; }
      nm.setAttribute('aria-invalid', 'true'); nm.setAttribute('aria-describedby', 'n-name-help n-name-err');
      nm.insertAdjacentHTML('afterend', `<span class="field-error" id="n-name-err">${I('alert')}<span>${msg}</span></span>`);
      return false;
    };
    const check = () => err(nameError(nm.value.trim()));
    const blurCheck = () => { if (nm.value || nm.hasAttribute('aria-invalid')) check(); };
    // Pressing Create blurs Name; an error line inserted then would push the button out from under the click and
    // lose it. Hold the check until the press ends: the click's submit checks and focuses Name, else check then.
    let pressing = false;
    f.querySelector('[data-create]').addEventListener('pointerdown', () => {
      pressing = true;
      const end = () => { removeEventListener('pointerup', end); removeEventListener('pointercancel', end); setTimeout(() => { pressing = false; if (document.activeElement !== nm) blurCheck(); }); };
      addEventListener('pointerup', end); addEventListener('pointercancel', end);
    });
    nm.addEventListener('blur', () => { if (!pressing) blurCheck(); });
    nm.addEventListener('input', () => { if (nm.hasAttribute('aria-invalid') && !nameError(nm.value.trim())) err(''); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const b = f.querySelector('[data-create]');
      if (b.disabled) return;
      if (!check()) { nm.focus(); return; }
      const name = nm.value.trim(), fail = f.querySelector('[data-fail]');
      const again = b.textContent !== 'Create project';
      b.setAttribute('aria-busy', 'true'); b.disabled = true; b.textContent = 'Creating…';
      const done = text => { b.removeAttribute('aria-busy'); b.disabled = false; b.textContent = text; };
      try {
        const r = await post({ action: 'project-create', name, description: ta.value.trim(), roster: f.roster.value, ship: f.ship.value, github: f.github.checked, startLead: f.lead.checked });
        await refresh().catch(() => {});
        location.hash = `#/p/${encodeURIComponent(r?.alias || slug(name))}/overview`;
        // The project is made even when GitHub said no: say so, the project page shows where its work goes.
        const gh = (r?.steps || []).find(s => /^couldn't create the GitHub repo/.test(s));
        if (gh) toast(`${cap1(gh)}. Work stays on local branches.`, { error: true });
      } catch (x) {
        if (/already exists/.test(x.message)) { done(again ? 'Try again' : 'Create project'); fail.hidden = true; err(`${esc(name)} already exists. Pick another name.`); nm.focus(); return; }
        done('Try again');
        const net = /fetch|network/i.test(x.message);
        fail.innerHTML = `${I('alert')}<span><b>Couldn’t create ${esc(name)}.</b> ${net ? 'Atelier didn’t answer, so nothing was made. Try again.' : `${esc(cap1(x.message))}.`}</span>`;
        fail.hidden = false;
      }
    });
  }
  return { show };
})();

// ---------- keys: Ctrl/⌘ K palette, G then I/O/P/A, ? ----------
// DESIGN Interaction patterns › Keys and the UX page's keyboard table: ⌘K goes anywhere (a project, task, document or
// setting), G then a letter jumps to a place, ? shows the keys. Single keys never act while typing, and no key decides:
// the palette only moves you. The design gives the palette's job but no drawing: it is the confirm dialog's surface
// with the lead menu's 44 px rows (nearest pattern, R-1; DECISIONS).
const Keys = (() => {
  const PLACES = [['inbox', 'Inbox', 'inbox', 'I'], ['office', 'Office', 'office', 'O'], ['projects', 'Projects', 'projects', 'P'], ['activity', 'Activity', 'activity', 'A'], ['new', 'New project', 'plus', ''], ['settings', 'Settings', 'settings', '']];
  const TABS = [['overview', 'Overview'], ['map', 'Map', 'pictures ideas montage board'], ['tasks', 'Tasks'], ['outcomes', 'Outcomes', 'criteria'], ['outcomes/audits', 'What the auditor found', 'audits findings'], ['docs', 'Docs', 'documents'], ['docs/questions', 'Questions and answers', 'messages lead inbox ask'], ['settings', 'Settings'], ['activity', 'Everything that happened', 'activity events']];
  const DOCS = [['charter', 'Charter'], ['rulings', 'Rulings'], ['brief', 'Brief'], ['spec', 'Spec'], ['design', 'Design'], ['contracts', 'Contracts'], ['plan', 'What the lead plans next', 'lead’s plan'], ['ledger', 'What the lead decided alone', 'lead’s ledger'], ['team', 'What the team tells each other', 'team messages']];
  // Settings sections, as Settings draws them (keys are its #ss-<key> ids); the third word is what people may type instead.
  const SETS_ALL = [['plan', 'Claude plan', 'limits pace spread window'], ['look', 'Appearance', 'theme dark light'], ['device', 'This device', 'phone token home screen'], ['projects', 'Each project', ''], ['about', 'About', 'version']];
  // One project's settings, by the key of their line (Settings.openAt).
  const SETS_ONE = [['gates', 'Phases you approve', 'approvals gates'], ['trust', 'How much the lead may do alone', 'gating trust'], ['day', 'Limit for a day', 'money budget spend'], ['task', 'Limit for a task', 'money budget spend'], ['autonomy', 'Finished work', 'shipping merge pull requests'], ['reporting', 'Reports', 'reporting digest'], ['summaryStyle', 'Written in', 'what you read summaries plain technical'], ['model', 'The lead’s model', 'opus sonnet fable'], ['atonce', 'Tasks at once', 'agents parallel'], ['team', 'Who is on the team', 'roster model roles'], ['numbers', 'Numbers and folder', 'metrics'], ['github', 'GitHub', 'push'], ['close', 'Close or reopen', '']];
  const GROUPS = ['Go to', 'Projects', 'Tasks', 'Documents', 'Settings'];
  const LIVE = ['needs-you', 'running', 'review', 'planned'];
  const signedOut = () => document.body.classList.contains('is-login') || document.body.hasAttribute('data-signed-out');
  const otherDialog = () => [...document.querySelectorAll('dialog[open]')].some(d => d.id !== 'k-pal' && d.id !== 'k-keys');
  let items = [], shown = [], at = 0, back = null;

  // Everything the palette can open, from the overview already in hand (no read of its own: it opens at once).
  function all() {
    const out = PLACES.map(([k, t, ic, g]) => ({ g: 0, t, href: `#/${k}`, ic, key: g && `G ${g}`, find: '' }));
    for (const p of (state?.projects || []).filter(p => !p.error)) {
      const a = p.alias, h = `#/p/${encodeURIComponent(a)}`;
      out.push({ g: 1, t: a, href: `${h}/overview`, ic: 'projects', sub: `${cap1(p.phase || '')} · Lead ${p.lead?.running ? 'on' : 'off'}`, find: '', top: true });
      if (!p.closed && typeof Talk !== 'undefined') out.push({ g: 1, t: `${a} · Talk with the lead`, href: `${h}/overview`, run: () => Talk.open(a), ic: 'talk', find: 'message chat write' });
      for (const [k, t, w] of TABS.slice(1)) out.push({ g: 1, t: `${a} · ${t}`, href: `${h}/${k}`, ic: 'projects', find: w || '' });
      for (const t of p.tasks || []) {
        const s = taskStatus(t);
        out.push({ g: 2, t: titleWords(t.title) || t.id, href: `#/t/${encodeURIComponent(t.id)}`, ic: s === 'needs-you' ? 'question' : s === 'done' ? 'check' : 'plan', sub: `${t.id} · ${a} · ${STATUS_WORD[s] || s}`, id: t.id, find: '', top: LIVE.includes(s) });
      }
      for (const [k, t, w] of DOCS) out.push({ g: 3, t, href: `${h}/docs/${k}`, ic: 'log', sub: a, find: `document ${w || ''}` });
      for (const [k, t, w] of SETS_ONE) out.push({ g: 4, t, href: `${h}/settings/${k}`, ic: 'settings', sub: `${a} settings`, find: w });
    }
    for (const [k, t, w] of SETS_ALL) out.push({ g: 4, t, href: '#/settings', sec: k, ic: 'settings', sub: 'Settings for every project', find: w });
    return out;
  }

  // Every word typed must appear somewhere; a name that starts with what you typed comes first.
  function match(q) {
    q = q.trim().toLowerCase();
    if (!q) return items.filter(x => x.g === 0 || x.top).slice(0, 24);
    const words = q.split(/\s+/);
    const scored = [];
    for (const x of items) {
      const name = x.t.toLowerCase(), hay = `${name} ${(x.sub || '').toLowerCase()} ${x.find}`;
      if (!words.every(w => hay.includes(w))) continue;
      const s = x.id === q || name.startsWith(q) ? 0 : name.split(/[\s·-]+/).some(w => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : 3;
      scored.push([s, x]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1].g - b[1].g);
    return scored.slice(0, 50).map(s => s[1]);
  }

  function draw() {
    const q = $('k-q').value;
    shown = match(q);
    at = 0;
    const order = [...new Set(shown.map(x => x.g))];
    shown = order.flatMap(g => shown.filter(x => x.g === g)); // grouped, groups in the order of their best match
    let i = 0;
    $('k-list').innerHTML = shown.length ? order.map(g => `<div role="group" aria-labelledby="k-g${g}"><div class="k-gh" id="k-g${g}" role="presentation">${GROUPS[g]}</div>${shown.filter(x => x.g === g).map(x => {
      const n = i++;
      return `<a class="k-opt" role="option" id="k-o${n}" data-n="${n}" href="${esc(x.href)}" tabindex="-1" aria-selected="${n === 0}">${I(x.ic)}<span class="k-t"><b>${esc(x.t)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${x.key ? `<span class="k-key" aria-label="Keys: G then ${x.key.slice(2)}">${x.key.split(' ').map(k => `<span class="kbd">${k}</span>`).join('')}</span>` : ''}</a>`;
    }).join('')}</div>`).join('') : `<p class="k-none">Nothing called “${esc(q.trim())}”. Try a project, a task’s name or ID, a document or a setting.</p>`;
    $('k-q').setAttribute('aria-activedescendant', shown.length ? 'k-o0' : '');
    $('k-n').textContent = !q.trim() ? '' : shown.length ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : 'No results';
  }

  function move(d) {
    if (!shown.length) return;
    $(`k-o${at}`)?.setAttribute('aria-selected', 'false');
    at = (at + d + shown.length) % shown.length;
    const o = $(`k-o${at}`);
    o.setAttribute('aria-selected', 'true');
    o.scrollIntoView({ block: 'nearest' });
    $('k-q').setAttribute('aria-activedescendant', o.id);
  }

  function go(x) {
    back = null;
    $('k-pal').close();
    if (x.run) return x.run();
    if (location.hash !== x.href) location.hash = x.href;
    if (!x.sec) return $('view')?.focus({ preventScroll: true });
    // A settings section: wait for the page to draw (it draws from the overview, so within a frame or two), then use its own nav.
    const t0 = Date.now();
    const find = () => { const l = document.querySelector(`.sets .s-nav [data-sec="${x.sec}"]`); if (l) l.click(); else if (Date.now() - t0 < 1500) requestAnimationFrame(find); };
    requestAnimationFrame(find);
  }

  function mount() {
    if ($('k-pal')) return;
    document.body.insertAdjacentHTML('beforeend', `<dialog class="k-pal" id="k-pal" aria-label="Go anywhere">
      <div class="k-in">${I('search')}<input class="k-q" id="k-q" type="text" role="combobox" aria-expanded="true" aria-controls="k-list" aria-autocomplete="list" aria-label="Go to a project, task, document or setting" placeholder="Go anywhere" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <div class="k-list" id="k-list" role="listbox" aria-label="Places"></div>
      <div class="k-foot"><span><span class="kbd">↑</span><span class="kbd">↓</span> to move</span><span><span class="kbd">Enter</span> to open</span><span><span class="kbd">Esc</span> to close</span><span class="sr-only" id="k-n" role="status"></span></div>
    </dialog>
    <dialog class="p-dialog k-keys" id="k-keys" aria-labelledby="k-keys-t"><h2 id="k-keys-t">Keys</h2>
      <dl class="k-dl">
        <dt><span class="kbd">Ctrl</span><span class="kbd">K</span></dt><dd>Go anywhere: a project, task, document or setting (⌘ K on a Mac)</dd>
        <dt><span class="kbd">T</span></dt><dd>Talk with the lead of the project you’re looking at, or close the talk</dd>
        <dt><span class="kbd">J</span> <span class="kbd">K</span></dt><dd>Next and previous item in the Inbox</dd>
        <dt><span class="kbd">Enter</span></dt><dd>Open the selected row; in the Inbox, move to the dock</dd>
        <dt><span class="kbd">Ctrl</span><span class="kbd">Enter</span></dt><dd>Send the dock’s main action (with your note)</dd>
        <dt><span class="kbd">Z</span></dt><dd>Undo, while the toast is up</dd>
        <dt><span class="kbd">G</span> then <span class="kbd">I</span> <span class="kbd">O</span> <span class="kbd">P</span> <span class="kbd">A</span></dt><dd>Inbox, Office, Projects, Activity</dd>
        <dt><span class="kbd">Esc</span></dt><dd>Close the palette or a fold; leave a note field</dd>
        <dt><span class="kbd">?</span></dt><dd>Show these keys</dd>
      </dl>
      <p>Single keys never act while you type. No key decides on its own: a decision always goes through the dock.</p>
      <div class="p-dialog-act"><button class="btn btn-secondary" type="button" data-k-close autofocus>Close</button></div>
    </dialog>`);
    const pal = $('k-pal');
    $('k-q').addEventListener('input', draw);
    pal.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'Home' && e.ctrlKey || e.key === 'End' && e.ctrlKey) { e.preventDefault(); move((e.key === 'Home' ? 0 : shown.length - 1) - at); }
      else if (e.key === 'Enter' && shown[at]) { e.preventDefault(); go(shown[at]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pal.close(); } // only the palette: a toast under it stays
      else if (e.key === 'Tab') e.preventDefault(); // one field: arrows move, Tab would leave the dialog's only control
    });
    pal.addEventListener('click', e => {
      const o = e.target.closest('.k-opt');
      if (o && !(e.ctrlKey || e.metaKey || e.shiftKey || e.button)) { e.preventDefault(); go(shown[Number(o.dataset.n)]); return; }
      if (e.target === pal) pal.close(); // a click on the scrim
    });
    pal.addEventListener('close', () => { back?.isConnected && back.focus({ preventScroll: true }); back = null; });
    $('k-keys').addEventListener('click', e => { if (e.target.closest('[data-k-close]') || e.target.id === 'k-keys') $('k-keys').close(); });
  }

  function open() {
    mount();
    const pal = $('k-pal');
    if (pal.open) { $('k-q').select(); return; }
    back = document.activeElement;
    items = all();
    $('k-q').value = '';
    draw();
    pal.showModal();
    $('k-q').focus();
  }

  let gAt = 0;
  document.addEventListener('keydown', e => {
    if (signedOut()) return;
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      if (otherDialog()) return;
      e.preventDefault(); e.stopPropagation();
      $('k-keys')?.open && $('k-keys').close();
      open(); return;
    }
    const el = document.activeElement;
    const typing = el && (['TEXTAREA', 'INPUT', 'SELECT'].includes(el.tagName) || el.isContentEditable);
    if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) { gAt = 0; return; }
    const k = e.key.toLowerCase();
    if (gAt && Date.now() - gAt < 1200) {
      gAt = 0;
      const p = PLACES.find(x => x[3] && x[3].toLowerCase() === k);
      if (p) { e.preventDefault(); e.stopPropagation(); location.hash = `#/${p[0]}`; }
      return;
    }
    gAt = k === 'g' && !e.shiftKey ? Date.now() : 0;
    if (e.key === '?') { e.preventDefault(); mount(); $('k-keys').showModal(); }
  }, true);

  return { open };
})();

// ---------- markdown (escaped first, so agent-written text can't inject markup) ----------
function md(src) {
  const lines = esc(src || '').replace(/&lt;!--[\s\S]*?--&gt;/g, '').split('\n');
  const inline = s => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])_([^_]+)_(?=[\s).,]|$)/g, '$1<em>$2</em>');
  let html = '', list = null, code = false, para = [];
  const endPara = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const endList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (l.startsWith('```')) { endPara(); endList(); html += code ? '</pre>' : '<pre class="code">'; code = !code; continue; }
    if (code) { html += l + '\n'; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { endPara(); endList(); html += `<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`; continue; }
    if ((m = l.match(/^\s*[-*]\s+(?:\[( |x)\]\s+)?(.*)/))) { endPara(); if (list !== 'ul') { endList(); html += '<ul>'; list = 'ul'; } html += `<li>${m[1] === 'x' ? '☑ ' : m[1] === ' ' ? '☐ ' : ''}${inline(m[2])}</li>`; continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { endPara(); if (list !== 'ol') { endList(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; continue; }
    if (/^\|/.test(l)) { endPara(); endList(); if (/[a-z0-9]/i.test(l)) html += `<div class="tr">${l.split('|').slice(1, -1).map(c => `<span>${inline(c.trim())}</span>`).join('')}</div>`; continue; }
    if (!l.trim()) { endPara(); endList(); continue; }
    endList();
    para.push(l.trim());
  }
  endPara(); endList();
  if (code) html += '</pre>';
  return `<div class="md">${html}</div>`;
}

// ---------- toasts for the old screens (same component as the Inbox's, no Undo) ----------
function toast(text, { error } = {}) {
  const box = $('toasts');
  box.innerHTML = `<div class="toast ${error ? 'toast-error' : 'toast-success'}" role="status"><span class="tick">${I(error ? 'alert' : 'check')}</span><span class="toast-text">${esc(text)}</span></div>`;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { box.innerHTML = ''; }, error ? 6000 : 3200);
  toastKit(box.firstChild, () => { clearTimeout(toast.timer); box.innerHTML = ''; });
}

// ---------- every toast can be closed (×) or moved ----------
// Drag it aside and it stays there, for this toast and the next ones (remembered on this device); flick it
// sideways to dismiss it. Closing a toast with Undo ends its Undo window, as its timer running out does.
// Wherever that is, it never lies over anything that can be pressed (C-79): it stood bottom left, over the Inbox's main
// button on a PC. No corner is free on every screen, so it looks for room: on a PC from the right end of the bar at the
// top, which nothing scrolls under; on a phone from its usual place under the top bar. It then stays there, and moves on
// only if scrolling or a redraw brings a button under it. Nothing else on the page moves.
const TOAST_AT = 'atelier.toastAt';
function toastAt() { try { const v = JSON.parse(localStorage.getItem(TOAST_AT)); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null; } catch { return null; } }
const PRESS = 'a[href], button, input, textarea, select, summary, label, [role="button"], .dock, .t-dock';
const onTop = (a, b, gap = 0) => a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
// What a message must keep clear of, as it shows now: what has scrolled under a bar that sticks isn't there to press
// (an open conversation lies beside or over those bars, never under them).
function pressable() {
  const bars = [...document.querySelectorAll('.hf-top, .page-head, .hf-head, .legacy > .top, .p-tabs')].filter(e => getComputedStyle(e).position === 'sticky').map(e => ({ e, r: e.getBoundingClientRect() })).filter(b => b.r.height);
  const out = [];
  for (const e of document.querySelectorAll(PRESS)) {
    if (e.closest('#toasts, .skip')) continue;
    // A link that fills its row (its ::after) is as big as the row. A desk's ::after is only the line under the desk itself.
    const wide = e.tagName === 'A' && getComputedStyle(e, '::after').position === 'absolute' && getComputedStyle(e).position === 'static' && e.offsetParent, r = (wide || e).getBoundingClientRect();
    if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth || e.checkVisibility?.({ visibilityProperty: true }) === false) continue;
    let top = r.top;
    if (!e.closest('.tk') && !bars.some(b => b.e.contains(e))) for (const b of bars) if (r.left < b.r.right && r.right > b.r.left && b.r.top <= top && b.r.bottom > top) top = b.r.bottom;
    if (top < r.bottom) out.push({ left: r.left, right: r.right, top, bottom: r.bottom, row: r.width > 300 && e.matches(':is(a, button):not(.btn), summary') && !e.closest('.hf-side, .hf-rail, .hf-top, .hf-tabs, .p-tabs, .page-head, .hf-head, .dock, .t-dock') });
  }
  return out;
}
// Words and pictures on screen: only better not covered.
function readable() {
  const out = [], walk = document.createTreeWalker(document.querySelector('.hf'), NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim()) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) out.push(r);
  }
  for (const e of document.querySelectorAll('.hf :is(img, video)')) { const r = e.getBoundingClientRect(); if (r.width && r.bottom > 0 && r.top < innerHeight) out.push(r); }
  return out;
}
// The clear spot nearest to `from` for a box of this size. One over words has to be a good deal nearer to be taken.
// A screen that is all rows of a list, with no room between them, gives up as few of those as it can, never a button.
function clearSpot(from, w, h) {
  const all = pressable(), words = readable(), edge = 8, wordy = 320;
  const right = Math.max($('view').getBoundingClientRect().right, $('tk')?.getBoundingClientRect().right || 0); // an open conversation has room too
  for (const [no, rows] of [[all, []], [all.filter(r => !r.row), all.filter(r => r.row)]]) {
    let best = null, cost = Infinity;
    const xs = [from.x], ys = [from.y];
    if (w < innerWidth - 3 * edge) for (let x = edge; x <= right - w - edge; x += edge) xs.push(x);
    for (let y = edge; y <= innerHeight - h - edge; y += edge / 2) ys.push(y);
    for (const y of ys) for (const x of xs) {
      const far = Math.hypot(x - from.x, y - from.y);
      if (far >= cost) continue;
      const box = { left: x, top: y, right: x + w, bottom: y + h };
      if (no.some(r => onTop(box, r, 4))) continue;
      const c = far + (words.some(r => onTop(box, r)) ? wordy : 0) + rows.filter(r => onTop(box, r)).length * 2 * wordy;
      if (c < cost) { cost = c; best = { x, y }; }
    }
    if (best) return best;
  }
  return from;
}
// Where it looks first: the owner's own place if they have dragged it to one, else as told above.
function toastHome(r) {
  const at = toastAt(), keep = (v, most) => Math.max(4, Math.min(v, most - 4));
  if (at) return { x: keep(r.left + at.x, innerWidth - r.width), y: keep(r.top + at.y, innerHeight - r.height) };
  if (innerWidth < 768) return { x: r.left, y: r.top };
  const bar = [...document.querySelectorAll('.hf-main :is(.page-head, .hf-head, .top)')].find(e => e.getBoundingClientRect().height)?.getBoundingClientRect() || $('view').getBoundingClientRect();
  return { x: Math.max(8, bar.right - r.width - 16), y: Math.max(8, bar.top + 4) };
}
let toastSpot = null; // { x, y }: the message's place on screen while there is one
function placeToasts(again) {
  const box = $('toasts');
  if (!box) return;
  if (!box.firstChild) { box.style.translate = box.style.transition = ''; toastSpot = null; return; }
  const was = again && toastSpot, { width: w, height: h } = box.getBoundingClientRect();
  // Already standing, and still clear: left alone, whatever would be best now.
  if (was) {
    const here = { left: was.x, top: was.y, right: was.x + w, bottom: was.y + h };
    if (here.bottom <= innerHeight && !pressable().some(r => onTop(here, r))) return;
  }
  const from = box.style.translate;
  box.style.transition = 'none'; box.style.translate = '';
  const base = box.getBoundingClientRect();
  toastSpot = clearSpot(was || toastHome(base), w, h);
  if (was && !RM) { box.style.translate = from; box.getBoundingClientRect(); box.style.transition = 'translate var(--dur-base) var(--ease-out)'; }
  box.style.translate = `${Math.round(toastSpot.x - base.left)}px ${Math.round(toastSpot.y - base.top)}px`;
}
// While it shows: scrolling, a redraw or another window size can bring a button under it. Not while the owner is on it.
let toastWatch = 0;
function watchToasts() {
  if (toastWatch || !$('toasts')?.firstChild) return;
  toastWatch = requestAnimationFrame(() => {
    toastWatch = 0;
    if (!$('toasts')?.querySelector('.toast:is(:hover, .is-dragging, .is-leaving, :focus-within)')) placeToasts(true);
  });
}
for (const e of ['scroll', 'load', 'input']) addEventListener(e, watchToasts, { capture: true, passive: true }); // a picture that loads or a note that grows moves buttons too
function toastKit(t, close) {
  if (!t || t.dataset.kit) return;
  t.dataset.kit = '1';
  t.insertAdjacentHTML('beforeend', `<button class="toast-close" type="button" aria-label="Close" title="Close">${I('x')}</button>`);
  t.querySelector('.toast-close').addEventListener('click', e => { e.stopPropagation(); close(); });
  placeToasts();
  const box = $('toasts'), news = new MutationObserver(() => { if (t.isConnected) watchToasts(); else news.disconnect(); });
  news.observe(document.querySelector('.hf'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'data-talk'] });
  t.addEventListener('pointerleave', () => { if (!d) watchToasts(); }); t.addEventListener('focusout', watchToasts);
  let d = null;
  t.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button, a')) return;
    const r = box.getBoundingClientRect(), [x = 0, y = 0] = box.style.translate.split(' ').map(parseFloat), at = { x: x || 0, y: y || 0 };
    box.style.transition = '';
    d = { id: e.pointerId, sx: e.clientX, sy: e.clientY, at, r, moved: false, last: [{ x: e.clientX, t: performance.now() }] };
    try { t.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
  });
  t.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true; t.classList.add('is-dragging');
    const x = Math.min(Math.max(d.at.x + dx, d.at.x - d.r.left), d.at.x + innerWidth - d.r.right);
    const y = Math.min(Math.max(d.at.y + dy, d.at.y - d.r.top), d.at.y + innerHeight - d.r.bottom);
    d.x = x; d.y = y;
    box.style.translate = `${x}px ${y}px`;
    d.last.push({ x: e.clientX, t: performance.now() }); if (d.last.length > 5) d.last.shift();
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    const was = d; d = null;
    t.classList.remove('is-dragging');
    if (!was.moved) return;
    const now = box.getBoundingClientRect(); toastSpot = { x: now.left, y: now.top };
    const a = was.last[0], b = was.last[was.last.length - 1], v = (b.x - a.x) / Math.max(1, b.t - a.t);
    if (e.type === 'pointerup' && Math.abs(v) > 0.7) {
      // A flick: it flies off that way and closes; the next toast comes back where it was.
      box.style.translate = `${was.at.x}px ${was.at.y}px`;
      t.style.transition = 'transform 160ms ease-in, opacity 160ms ease-in';
      t.style.transform = `translateX(${Math.sign(v) * innerWidth}px)`; t.style.opacity = '0';
      setTimeout(close, 150);
      return;
    }
    try { localStorage.setItem(TOAST_AT, JSON.stringify({ x: Math.round(was.x), y: Math.round(was.y) })); } catch { /* this device only */ }
  };
  t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
  // Double-click (or double-tap) puts toasts back in their usual place.
  t.addEventListener('dblclick', e => { if (e.target.closest('button, a')) return; try { localStorage.removeItem(TOAST_AT); } catch { /* fine */ } placeToasts(); });
}
addEventListener('resize', () => { if ($('toasts')?.firstChild) placeToasts(); });

// ---------- the mic: talk instead of typing, in any text box ----------
// Parakeet runs on the PC (lib/stt.mjs); the browser records, cuts the speech where you pause, and sends each
// piece. While you talk the box shows what it has heard so far; when you pause, that piece is replaced by the
// tidied version (stutters, "um"s and "no wait, …" changes of mind taken out). Press the mic again, or Escape,
// to stop. On a computer the whole dictation is one Ctrl+Z.
const Mic = (() => {
  // A piece is re-read whole for every guess, so a long one makes both the guesses and the last words slow
  // (25 s of talk took 1.6-2.6 s to finish, 23 Dec 2026). After LONG_S a breath is enough to end it.
  // Only a PAUSE_MS pause ends what a "no wait, …" can reach back to: a piece cut at a breath or at MAX_S is
  // tidied again together with the one it continues (people take a breath just before changing their mind).
  const SR = 16000, PAUSE_MS = 900, LONG_S = 8, BREATH_MS = 300, MAX_S = 15;
  let cur = null;
  const coarse = matchMedia('(pointer: coarse)');
  const target = s => (s.id && document.getElementById(s.id)) || (s.ta.isConnected ? s.ta : null);
  const btnFor = ta => ta?.nextElementSibling?.classList.contains('mic') ? ta.nextElementSibling : null;

  function place(ta, b) {
    if (!ta.isConnected || !b.isConnected) return;
    b.style.left = `${ta.offsetLeft + ta.offsetWidth - b.offsetWidth - 6}px`;
    b.style.top = `${ta.offsetTop + ta.offsetHeight - b.offsetHeight - 6}px`;
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(es => es.forEach(e => { const b = btnFor(e.target); if (b) place(e.target, b); })) : null;

  function attach() {
    document.querySelectorAll('textarea:not([data-mic])').forEach(ta => {
      ta.dataset.mic = '1';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mic'; b.innerHTML = `${I('mic', 'mic-on')}${I('stop', 'mic-off')}`;
      b.setAttribute('aria-label', 'Speak instead of typing'); b.title = 'Speak instead of typing';
      ta.classList.add('has-mic'); ta.parentElement.classList.add('mic-host');
      ta.after(b);
      place(ta, b); setTimeout(() => place(ta, b)); ro?.observe(ta);
      b.addEventListener('pointerdown', e => e.preventDefault()); // keep the caret where it is
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (cur && target(cur) === ta) stop(); else start(ta); });
      // The page redrew this box while you were talking: carry on into the new one.
      if (cur && cur.id && ta.id === cur.id) { cur.ta = ta; mark(cur); show(cur); }
    });
  }

  function mark(s, st = s.state) {
    s.state = st;
    const ta = target(s), b = btnFor(ta);
    if (ta) {
      ta.classList.toggle('is-dictating', st !== 'idle');
      ta.readOnly = st !== 'idle' ? true : !!s.wasReadOnly;
      if (!s.said()) ta.placeholder = st === 'warming' ? 'Getting the mic ready… you can start talking' : st === 'listening' ? 'Listening… speak now' : st === 'finishing' ? 'Writing it down…' : s.placeholder;
      if (st === 'idle') ta.placeholder = s.placeholder;
    }
    if (b) {
      b.classList.toggle('is-on', st !== 'idle'); b.dataset.state = st;
      b.setAttribute('aria-pressed', String(st !== 'idle'));
      b.setAttribute('aria-label', st === 'idle' ? 'Speak instead of typing' : 'Stop the mic'); b.title = b.getAttribute('aria-label');
    }
    note(s);
  }

  // A line under the box for what the placeholder can't say (it's hidden once the box has text): the model is
  // still loading, or something went wrong. It used to look like silence either way.
  function note(s) {
    const b = btnFor(target(s));
    if (!b) return;
    let n = b.nextElementSibling?.classList.contains('mic-note') ? b.nextElementSibling : null;
    const loading = !s.ready && s.slow && (s.state === 'warming' || s.state === 'finishing');
    const text = s.state === 'idle' ? '' : s.error || s.trouble || (!loading ? ''
      : s.state === 'warming' ? 'Still loading speech on your PC. Keep talking, it’s all being recorded.'
        : 'Still loading speech. Your words will appear when it’s ready.');
    if (!text) return n?.remove();
    if (!n) {
      n = document.createElement('div');
      n.className = 'mic-note';
      n.setAttribute('role', 'status');
      n.style.cssText = 'flex-basis:100%;grid-column:1/-1;margin-top:4px;font-size:13px;line-height:18px;color:var(--text-2)';
      b.after(n);
    }
    if (n.textContent !== text) n.textContent = text;
  }

  async function call(query, body) {
    let r;
    try { r = await fetch(`/api/stt${query}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Atelier': '1', ...(body && { 'Content-Type': 'application/octet-stream' }) }, body }); }
    catch { throw new Error('Couldn’t reach your PC. Check the connection, then press the mic again.'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('You’re signed out. Reload the page and sign in.');
    if (!r.ok || j.error) throw new Error(j.error || 'Speech to text failed. Press the mic to try again.');
    return j;
  }
  // before: the words already heard of the sentence this final piece carries on. They travel in front of the sound
  // (lib/stt.mjs unpacks them): "ATLB", their length in bytes, the words padded to an even length, then the audio.
  function withWords(pcm, before) {
    const text = new TextEncoder().encode(before), at = 8 + text.length + (text.length & 1);
    const out = new Uint8Array(at + pcm.byteLength);
    out.set([65, 84, 76, 66]); new DataView(out.buffer).setUint32(4, text.length, true); out.set(text, 8);
    out.set(new Uint8Array(pcm.buffer), at);
    return out;
  }
  const send = (pcm, final, before) => call(final ? '?final' : '', before ? withWords(pcm, before) : pcm.buffer);
  // Start loading the model as soon as a box is in use, so it is ready by the time the mic is pressed. Only on a
  // device that has dictated before: the model takes a gigabyte or more while it is loaded.
  let warmedAt = -Infinity;
  document.addEventListener('focusin', e => {
    if (!e.target.matches?.('textarea[data-mic]') || performance.now() - warmedAt < 60000) return;
    let used; try { used = localStorage.getItem('atelier.mic'); } catch { return; }
    if (!used || !window.isSecureContext) return;
    warmedAt = performance.now();
    call('?warm').catch(() => {}); // the press says what's wrong, if anything is
  });
  function down(x, rate) {
    const r = rate / SR, n = Math.floor(x.length / r), out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * r), b = Math.max(a + 1, Math.floor((i + 1) * r));
      let sum = 0; for (let j = a; j < b; j++) sum += x[j];
      out[i] = Math.max(-1, Math.min(1, sum / (b - a))) * 32767;
    }
    return out;
  }
  function join(chunks) {
    const out = new Int16Array(chunks.reduce((a, c) => a + c.length, 0));
    let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  const gap = (a, b) => a && b && !/\s$/.test(a) && !/^\s/.test(b) ? ' ' : '';

  function show(s) {
    const ta = target(s);
    if (!ta) return;
    const said = s.said(), pre = s.base.slice(0, s.start), post = s.base.slice(s.end);
    ta.value = pre + gap(pre, said) + said + gap(said, post) + post;
    const caret = (pre + gap(pre, said) + said).length;
    try { ta.setSelectionRange(caret, caret); } catch { /* not focusable */ }
    ta.scrollTop = ta.scrollHeight;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function partial(s) {
    const seg = s.seg;
    if (!seg || s.busy) return;
    s.busy = true; s.lastPartial = performance.now();
    send(join(seg.chunks)).then(j => { s.trouble = ''; if (!seg.final && j.text) { seg.text = j.text; if (cur === s || s.state === 'finishing') show(s); } })
      .catch(e => { s.trouble = e.message; }).finally(() => { s.busy = false; if (cur === s) note(s); });
  }
  function closeSeg(s) {
    const seg = s.seg;
    s.seg = null; s.pre = [];
    if (!seg) return;
    const audio = join(seg.chunks); seg.chunks = null;
    if (seg.voiced < 250) { s.segs.splice(s.segs.indexOf(seg), 1); return; } // a click or a cough
    s.chain = Promise.all([s.chain, s.warm]).then(() => {
      // Read here, not at the cut: the piece before may still have been with the PC then.
      const prior = seg.cont ? s.carry : null;
      s.carry = null; // if this piece fails, the next one mustn't replace words it doesn't hold
      return send(audio, true, prior?.raw).then(j => {
        if (prior) prior.seg.text = ''; // its words are now in this piece's tidied text
        s.carry = { seg, raw: [prior?.raw, j.raw].filter(Boolean).join(' ') };
        seg.final = true; seg.text = j.text; show(s);
      });
    }).catch(e => { seg.final = true; s.error = e.message; note(s); });
  }

  async function start(ta) {
    if (cur) await stop();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      return toast('The browser only lets the mic work on a secure address. On your phone, open the dashboard’s https:// address.', { error: true });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { return toast(e.name === 'NotAllowedError' ? 'The browser blocked the mic. Allow it for this site, then press the mic again.' : 'No mic found on this device.', { error: true }); }
    try { localStorage.setItem('atelier.mic', '1'); } catch { /* private mode */ }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1);
    const s = {
      ta, id: ta.id, stream, ctx, src, proc, rate: ctx.sampleRate, base: ta.value,
      start: ta.selectionStart ?? ta.value.length, end: ta.selectionEnd ?? ta.value.length,
      placeholder: ta.placeholder, wasReadOnly: ta.readOnly,
      segs: [], seg: null, pre: [], floor: 0.004, silent: 0, paused: false, carry: null, busy: false, lastPartial: 0, ready: false, chain: Promise.resolve(),
    };
    // Dictating into a box you haven't clicked in: add to the end of what's there.
    if (document.activeElement !== ta) s.start = s.end = ta.value.length;
    s.said = () => s.segs.map(g => g.text).filter(Boolean).join(' ');
    cur = s;
    mark(s, 'warming');
    s.warm = call('?warm').then(() => { s.ready = true; if (cur === s) mark(s, 'listening'); else note(s); });
    s.warm.catch(e => { if (cur === s) { toast(e.message, { error: true }); stop(true); } });
    setTimeout(() => { s.slow = true; note(s); }, 600); // a warm model answers well before this: no flash
    proc.onaudioprocess = e => {
      const x = e.inputBuffer.getChannelData(0), pcm = down(x, s.rate), ms = x.length / s.rate * 1000;
      let sum = 0; for (let i = 0; i < x.length; i += 4) sum += x[i] * x[i];
      const rms = Math.sqrt(sum / (x.length / 4)), speech = rms > Math.max(0.01, s.floor * 3);
      if (!speech) s.floor = s.floor * 0.9 + Math.min(rms, 0.05) * 0.1;
      btnFor(target(s))?.style.setProperty('--lvl', Math.min(1, rms * 14).toFixed(2));
      // Quiet is counted across the cut between pieces, to tell a breath from a real pause.
      s.silent = speech ? 0 : s.silent + ms;
      if (s.silent >= PAUSE_MS) s.paused = true;
      if (!s.seg) {
        s.pre = [...s.pre.slice(-2), pcm];
        if (!speech) return;
        s.seg = { chunks: s.pre, text: '', final: false, voiced: ms, cont: !s.paused }; s.pre = []; s.paused = false; s.segs.push(s.seg);
        return;
      }
      s.seg.chunks.push(pcm);
      if (speech) s.seg.voiced += ms;
      const len = s.seg.chunks.reduce((a, c) => a + c.length, 0) / SR;
      if (s.silent >= (len >= LONG_S ? BREATH_MS : PAUSE_MS) || len >= MAX_S) closeSeg(s);
      else if (s.ready && !s.busy && performance.now() - s.lastPartial > 600 && s.seg.voiced > 300) partial(s);
    };
    src.connect(proc); proc.connect(ctx.destination);
  }

  async function stop(quiet) {
    const s = cur;
    if (!s) return;
    cur = null;
    s.proc.onaudioprocess = null;
    try { s.src.disconnect(); s.proc.disconnect(); } catch { /* already */ }
    s.stream.getTracks().forEach(t => t.stop());
    s.ctx.close().catch(() => {});
    closeSeg(s);
    mark(s, 'finishing');
    await s.chain.catch(() => {});
    const ta = target(s), said = s.said();
    mark(s, 'idle');
    if (s.error && !quiet) toast(s.error, { error: true });
    if (!ta) return;
    // Put it in as one edit, so one Ctrl+Z takes the whole dictation back out.
    const pre = s.base.slice(0, s.start), post = s.base.slice(s.end), ins = said ? gap(pre, said) + said + gap(said, post) : '';
    ta.value = s.base;
    if (ins) {
      let done = false;
      if (!coarse.matches) { ta.focus(); ta.setSelectionRange(s.start, s.end); try { done = document.execCommand('insertText', false, ins); } catch { done = false; } }
      if (!done || ta.value === s.base) { ta.value = s.base; ta.setRangeText(ins, s.start, s.end, 'end'); }
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  new MutationObserver(() => { if (attach.q) return; attach.q = true; queueMicrotask(() => { attach.q = false; attach(); }); }).observe(document.body, { childList: true, subtree: true });
  attach();
  document.addEventListener('keydown', e => { if (cur && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); } }, true);
  addEventListener('hashchange', () => { if (cur && !target(cur)) stop(true); });
  addEventListener('pagehide', () => { if (cur) stop(true); });
  return { stop, get on() { return !!cur; } };
})();

// ---------- the old screens' actions (unchanged names and arguments) ----------
document.addEventListener('click', async e => {
  const tr = e.target.closest('[data-try]');
  if (tr) { tr.setAttribute('aria-busy', 'true'); tr.textContent = 'Trying…'; refresh().catch(() => {}); return; }
  const b = e.target.closest('[data-do]');
  if (!b) return;
  const d = b.dataset;
  const text = ($('d-text')?.value || '').trim();
  b.disabled = true;
  try {
    switch (d.do) {
      case 'gate-approve': if (!text) return toast('Write your approval in your own words first'); await act({ action: 'gate-approve', project: d.project, phase: d.phase, quote: text }, `${d.phase} approved`); break;
      case 'gate-skip': if (!text) return toast('Say why you\'re skipping this phase'); await act({ action: 'gate-skip', project: d.project, phase: d.phase, quote: text }, `${d.phase} skipped`); break;
      case 'criterion': if (d.verb === 'reject' && !text) return toast('Say what\'s wrong, so it can become a ruling'); await act({ action: 'criterion', project: d.project, id: d.id, verb: d.verb, note: text }, `${d.id} ${d.verb === 'accept' ? 'accepted' : d.verb + 'd'}`); break;
      case 'criteria-all': await act({ action: 'criteria-approve-all', project: d.project, ids: d.ids }, 'Outcomes approved'); break;
      case 'plan-approve': await act({ action: 'plan-approve', id: d.id }, 'Approved. Work starts now'); break;
      case 'answer': if (!text) return toast('Write an answer first'); await act({ action: 'answer', id: d.id, text }, 'Answer sent; the task resumes'); break;
      case 'finding': await act({ action: 'finding', project: d.project, id: d.id, verdict: d.verdict, note: text }, d.verdict === 'confirm' ? 'Sent to the lead to fix' : "Noted: it won't come up again"); break;
      case 'screen': await act({ action: 'screen', project: d.project, id: d.id, verdict: d.verdict }, d.verdict === 'allow' ? 'Allowed' : 'Declined'); break;
      case 'screen-seen': await act({ action: 'screen-seen', project: d.project, id: d.id }, 'Noted'); break;
      case 'dial': await act({ action: 'dial', project: d.project, dial: d.dial, value: d.value }, `${d.dial} → ${d.value}`); break;
      case 'audit': await act({ action: 'audit', project: d.project }, 'Audit started; findings arrive in a few minutes'); break;
      case 'lead-start': await act({ action: 'lead-start', project: d.project }, 'Lead starting in a terminal window on this PC'); break;
      case 'lead-restart': if (confirm('Restart the lead fresh from its files?')) await act({ action: 'lead-restart', project: d.project }, 'Lead restarting'); break;
      case 'lead-stop': if (confirm('Stop the lead session?')) await act({ action: 'lead-stop', project: d.project }, 'Lead stopped'); break;
      case 'task-stop': if (confirm('Stop this task? You can resume it later.')) await act({ action: 'task-stop', id: d.id }, 'Task stopped'); break;
      case 'charter-save': await act({ action: 'charter-save', project: d.project, text: $('charter-text').value }, 'Charter saved'); break;
      case 'charter-approve': if (!text) return toast('Approve in your own words'); await act({ action: 'charter-approve', project: d.project, quote: text }, 'Charter approved'); break;
      case 'ruling': if (!text) return toast('Write the ruling first'); await act({ action: 'ruling', project: d.project, text }, 'Ruling added'); break;
    }
  } finally { b.disabled = false; }
});

// The owner is typing or reading an open fold: don't redraw under them.
function busy() {
  const el = document.activeElement;
  if (el?.closest?.('#tk')) return false; // the talk isn't part of the page: writing there never stops the news
  if (el?.closest?.('.p-map')) return false; // nor does searching the map, which no redraw touches
  return (el && ['TEXTAREA', 'INPUT', 'SELECT'].includes(el.tagName)) || !!document.querySelector('.legacy details[open]:not([data-auto])');
}

// Refresh every 15 seconds while visible (the Inbox and the project and task pages redraw only what changed, and keep
// what is being typed, so they never wait on busy(): an item that changes under a note being written is said at once).
setInterval(() => {
  refreshSoon.tries = 0;
  if (document.hidden) return;
  if (!state && !failedAt) return;
  if (busy() && !/^#\/(inbox|p|t)\b|^$/.test(location.hash)) return;
  refresh().catch(() => {});
}, 15000);
document.addEventListener('visibilitychange', () => { refreshSoon.tries = 0; if (!document.hidden && (state || failedAt)) refresh().catch(() => {}); });

// Signed out: the server marks the page, so the sign in screen shows without a failed read in the console.
if (document.body.hasAttribute('data-signed-out')) renderLogin();
else { if (typeof Talk !== 'undefined') Talk.start(); renderLoading(); refresh().catch(() => {}); }
