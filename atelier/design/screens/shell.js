/* Shared mockup chrome for the D3 screens: sidebar (desktop), top bar (tablet/phone), tab bar (phone),
   theme and screenshot modes, the state switcher and the toast. Mockup behaviour only; frontend builds the real
   chrome from components.css exactly as screens/inbox.html draws it.
   FIG is the one data set every screen reads (DESIGN.md › Summary figures, AC-11): no screen adds anything up. */
const P = new URLSearchParams(location.search);
const theme = P.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
document.documentElement.dataset.theme = theme;
if (P.has('shot')) document.body.classList.add('is-shot');
if (P.has('full')) document.body.classList.add('is-full');
const I = (n, c) => icon(n, c);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mark = '<span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
const IMG = 'img/';

const FIG = {
  F1: 7, F2: 2, F3: 3, F4: '$52.60', F5: '41%', F5reset: '2 h 10 min', F6: '23%', F6reset: 'Thu 9:00',
  F7: '18.4 M tokens · 0.6 M still running',
  projects: {
    /* now: the project holds one of F2's "need you now" items. Only then is its P1 red (colour means "act now"). */
    replay: { lead: true, now: true, P1: 4, P2: 2, P3: '$40.00 of $40', P3spent: '$40.00', P3day: '$40', P3full: true, P4: '$212.40' },
    'atelier-ui': { lead: true, P1: 1, P2: 1, P3: '$9.80 of $40', P3spent: '$9.80', P3day: '$40', P4: '$86.15' },
    dodge: { lead: false, P1: 2, P2: 0, P3: '$2.80 of $20', P3spent: '$2.80', P3day: '$20', P4: '$64.90' },
  },
  T1: '$18.40 of $25',
};

/* current: inbox | office | activity | projects | settings | <project name> */
function chrome(current, opts = {}) {
  const loading = !!opts.loading;
  const cur = k => current === k ? 'aria-current="page"' : '';
  const inboxLabel = `Inbox, ${FIG.F1} waiting, ${FIG.F2} need you now`;
  const count = loading ? '' : `<span class="count is-needs" aria-hidden="true">${FIG.F1}</span>`;
  const proj = Object.entries(FIG.projects);
  document.getElementById('side').innerHTML = `
    <span class="brand">${mark}Atelier</span>
    <nav class="nav" aria-label="Main">
      <a class="nav-item" ${cur('inbox')} href="inbox.html" aria-label="${inboxLabel}">${I('inbox')}Inbox${count}</a>
      <a class="nav-item" ${cur('office')} href="office.html">${I('office')}Office${loading ? '' : `<span class="count is-active">${FIG.F3} working</span>`}</a>
      <a class="nav-item" ${cur('activity')} href="activity.html">${I('activity')}Activity</a>
    </nav>
    <nav class="nav" aria-label="Projects"><a class="nav-label" href="projects.html" ${cur('projects')} style="display:block">Projects</a>
      ${proj.map(([p, x]) => `<a class="nav-item" ${cur(p)} href="project.html${p === 'replay' ? '' : '?p=' + p}" aria-label="${p}, ${x.P2 ? x.P2 + ' working' : x.lead ? 'lead on, nobody working' : 'lead off'}${x.P1 ? ', ' + x.P1 + ' waiting on you' : ''}"><span class="dot ${x.P2 ? 'dot-active' : ''}" aria-hidden="true"></span>${p}${!loading && x.P1 ? `<span class="count" aria-hidden="true">${x.P1}</span>` : ''}</a>`).join('')}
      <a class="nav-item" ${cur('new')} href="new-project.html">${I('plus')}New project</a>
    </nav>
    <div class="sidebar-foot">
      <div class="meter"><div class="meter-head"><span>Claude plan</span><b>${FIG.F5}</b></div><div class="meter-track" role="img" aria-label="${FIG.F5} of the 5-hour window used"><i style="--value:${FIG.F5}"></i></div><span class="meter-foot">5-hour window · resets in ${FIG.F5reset}</span></div>
      <div class="meter"><div class="meter-head"><span>Spent today</span><b>${FIG.F4}</b></div>${FIG.projects.replay?.P3full ? `<span class="meter-foot">replay is at its $40 limit</span>` : ""}</div>
      <a class="nav-item" ${cur('settings')} href="settings.html" style="margin:0 calc(-1 * var(--space-2))">${I('settings')}Settings</a>
    </div>`;
  const tabCur = k => (k === 'projects' ? ['projects', 'new', ...Object.keys(FIG.projects)].includes(current) : current === k) ? 'aria-current="page"' : '';
  document.getElementById('top').innerHTML = `
    <span class="brand">${mark}Atelier</span>
    <nav class="tabs" aria-label="Main"><a class="tab" ${tabCur('inbox')} href="inbox.html" aria-label="${inboxLabel}">Inbox ${count}</a><a class="tab" ${tabCur('office')} href="office.html">Office</a><a class="tab" ${tabCur('projects')} href="projects.html">Projects</a><a class="tab" ${tabCur('activity')} href="activity.html">Activity</a></nav>
    <span class="topbar-status"><span>Plan <b>${FIG.F5}</b></span><span>Today <b>${FIG.F4}</b></span></span>
    <a class="btn btn-ghost btn-icon shell-settings" href="settings.html" aria-label="Settings" ${cur('settings')}>${I('settings')}</a>`;
  document.getElementById('tabs').innerHTML = `
    <a ${tabCur('inbox')} href="inbox.html" aria-label="${inboxLabel}">${I('inbox')}Inbox${loading ? '' : `<span class="badge-n" aria-hidden="true">${FIG.F1}</span>`}</a>
    <a ${tabCur('office')} href="office.html">${I('office')}Office</a><a ${tabCur('projects')} href="projects.html">${I('projects')}Projects</a><a ${tabCur('activity')} href="activity.html">${I('activity')}Activity</a>`;
}

const state = (cls, word, ago = '') => `<span class="state ${cls}"><span class="dot" aria-hidden="true"></span>${word}${ago ? ` <span class="ago">· ${ago}</span>` : ''}</span>`;
const sk = (w, h = 12, extra = '') => `<span class="skeleton" style="width:${w};height:${h}px;${extra}"></span>`;
function frame(file, cap, cls = '', play = '') {
  return `<a href="#" class="frame ${cls}" aria-label="${esc(cap)}, opens full size in a new tab">
    <span class="frame-img"><img src="${IMG}${file}" alt="" loading="lazy">${play ? `<span class="play">${I('play')}Recording ${play}</span>` : ''}</span>
    <span class="frame-cap"><b>${esc(cap)}</b><span>Open ${I('external')}</span></span></a>`;
}

function toast(text, opts = {}) {
  const t = document.createElement('div');
  t.className = `toast ${opts.error ? 'toast-error' : 'toast-success'}`; t.setAttribute('role', opts.error ? 'alert' : 'status');
  t.innerHTML = `${I(opts.error ? 'alert' : 'check')}<span class="toast-text">${esc(text)}</span>${opts.action ? `<button class="toast-action" data-act="toast-${opts.action.toLowerCase()}">${opts.action}</button>` : ''}`;
  const box = document.getElementById('toasts'); box.innerHTML = ''; box.append(t);
  if (!P.has('toast')) setTimeout(() => t.remove(), 6000);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const b = document.getElementById('toasts'); if (b?.firstChild) b.innerHTML = ''; } });

/* Mockup state switcher (hidden in screenshots). states: [[value|null, label], …] */
function mock(states, key = 'state') {
  const link = (k, v, l) => { const q = new URLSearchParams(P); q.delete('shot'); v === null ? q.delete(k) : q.set(k, v); return `<a href="?${q}">${l}</a>`; };
  document.getElementById('mock').innerHTML = link('theme', theme === 'dark' ? 'light' : 'dark', theme === 'dark' ? 'Light' : 'Dark') + states.map(([v, l]) => link(key, v, l)).join('');
}
