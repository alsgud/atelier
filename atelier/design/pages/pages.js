/* The tidied project pages, drawn from the same data the dashboard's server sends today (sample.js). One rule decides
   everything here: a thing is said once, where the owner would look for it, and the rest waits one tap away.
   Nothing is sent anywhere: buttons say what they would do. The bar on top belongs to the sample, not to the design. */
const Q = new URLSearchParams(location.search), A = SAMPLE.alias, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
document.body.insertAdjacentHTML('afterbegin', `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${Object.entries(ICON).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join('')}</svg>`);
const I = (n, c = '') => `<svg class="icon ${c}" aria-hidden="true" focusable="false"><use href="#i-${n}"/></svg>`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = s => String(s || '').replace(/^./, c => c.toUpperCase()), stop = s => String(s || '').replace(/([^.?!…”])$/, '$1.');
const money = n => `$${Number(n || 0).toFixed(Number.isInteger(+n) ? 0 : 2)}`, many = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const day = d => new Date(String(d).length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const hhmm = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const isToday = t => new Date(t).toDateString() === new Date().toDateString();
const when = iso => (isToday(iso) ? hhmm(iso) : Date.now() - Date.parse(iso) < 6 * 864e5 ? new Date(iso).toLocaleDateString('en-GB', { weekday: 'short' }) : day(iso));
const ago = iso => { const m = (Date.now() - Date.parse(iso)) / 6e4; return m < 2 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(iso); };
const md = t => { let list = false; const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  return String(t || '').split('\n').filter(l => l.trim() && !/^# /.test(l)).map(l => { const li = /^- /.test(l), open = li && !list ? '<ul>' : !li && list ? '</ul>' : ''; list = li; return open + (li ? `<li>${inl(l.slice(2))}</li>` : /^## /.test(l) ? `<h3>${inl(l.slice(3))}</h3>` : `<p>${inl(l)}</p>`); }).join('') + (list ? '</ul>' : ''); };
const win = k => `<span class="p-win" data-k="${k}" aria-hidden="true"><svg viewBox="0 0 12 16"><path d="M1 15V6a5 5 0 0 1 10 0v9z"/><path class="t" d="M3.4 9.6 5.3 11.5 8.8 7.6"/></svg></span>`;
const dot = k => `<span class="dot${k ? ` dot-${k}` : ''}" aria-hidden="true"></span>`;
const to = (tab, sub) => `#/p/${A}/${tab}${sub ? `/${sub}` : ''}`, inbox = q => `#/inbox/${encodeURIComponent(q.key)}`;
const fold = (key, words, inner, open = false) => `<details class="fold" data-key="${key}"${open ? ' open' : ''}><summary>${I('chevron-right')}<span>${words}</span></summary><div class="in">${inner}</div></details>`;
const about = (what, words = 'Talk about this') => `<button class="btn btn-ghost btn-sm" type="button" data-talk="${esc(what)}">${I('talk')}${words}</button>`;

const STATES = { busy: 'A busy day', quiet: 'Nothing to do', wrong: 'Something is wrong', off: 'The lead is off', new: 'Just started', draft: 'A charter to approve', proposed: 'A round to approve', review: 'A round to look at', crowded: 'A lot of open work', nolist: 'Open work, no list', rare: 'Rare moments, all at once', loading: 'Loading', offline: 'Can’t reach your PC' };
const TABS = [['overview', 'Overview'], ['map', 'Map'], ['tasks', 'Tasks'], ['outcomes', 'Outcomes'], ['docs', 'Docs'], ['settings', 'Settings']];
const OLD = { messages: ['docs', 'questions'], audits: ['outcomes', 'audits'], criteria: ['outcomes'] }; // yesterday's addresses keep working
let ST = STATES[Q.get('state')] ? Q.get('state') : 'busy', view = 'tidy', at = { tab: 'overview', sub: '' }, talking = '', shown = 5, find = '', onlyBad = false, D, p, S, own;
const load = () => { D = SAMPLE.build({ loading: 'busy', offline: 'busy', off: 'quiet' }[ST] || ST); p = D.project; if (ST === 'off') { p.lead.running = false; p.team.agents = []; } S = D.overview.summary.projects[A]; own = [...D.overview.queue].sort((a, b) => b.needs - a.needs); if (ST === 'offline') own = [...own]; };

/* ── Words for a task: one glyph, one word, one line ── */
const ROLE = { builder: 'Builder', backend: 'Server builder', frontend: 'Screen builder', designer: 'Designer', researcher: 'Researcher', reviewer: 'Reviewer', lead: 'Lead', auditor: 'Auditor' };
const ids = v => String(v || '').toUpperCase().split(/[\s,;]+/).filter(Boolean); // a task's `for` and `criteria` are lists: "C-11,C-17"
const agentOf = t => p.team.agents.find(a => a.id === t.id) || {};
// What a task is really doing: its status, corrected by what its agent and the Inbox say (as taskView and askOf do today).
function stateOf(t) {
  const x = agentOf(t), s = t.status;
  if (/^(failed|done)$/.test(s) && /\b(cancelled|superseded|duplicate of|folded into)\b/i.test(t.reason || '')) return 'cancelled';
  if (own.some(q => q.kind === 'screen' && q.needs && q.taskTitle === t.title)) return 'screen';
  if (s === 'needs-you') { const q = own.filter(q => q.kind === 'question' && q.id === t.id); return q.some(q => q.needs) ? 'asked' : q.length ? 'asked-later' : 'asked-lead'; }
  if (x.state === 'paced') return 'paced';
  if (s === 'review' || (s === 'running' && x.kind === 'reviewer')) return x.state !== 'reviewing' ? 'to-check' : x.quietMin ? 'quiet' : 'review';
  return s === 'running' && x.quietMin ? 'quiet' : s;
}
// The runner's own note as a few plain words. The build keeps today's reasonWords for this.
const why = t => { const r = String(t.reason || '').trim(); return /^ready on (local )?branch/i.test(r) ? 'Ready on its branch for you to merge' : /^in review$/i.test(r) ? '' : r ==='stopped by owner' ? 'You stopped it' : /^(merged|landed|in main)\b/i.test(r) ? 'In the project' : /superseded|duplicate of|folded into/i.test(r) ? 'Replaced by later work' : cap(r.replace(/^cancelled by (the )?(lead|owner)(: )?/i, '')) || (/cancelled/i.test(r) ? `${/owner/i.test(r) ? 'You' : 'The lead'} cancelled it` : ''); };
const taskWords = t => {
  const x = agentOf(t), y = why(t);
  return { running: ['active', 'Working', x.step || 'Getting started'], review: ['active', 'Being checked', x.step || 'The reviewer is on it'], quiet: ['quiet', 'Gone quiet', `Nothing for ${x.quietMin} min, longer than usual`],
    'to-check': ['off', 'Built', y || 'Waits for the reviewer'], paced: ['off', 'Waiting for your plan window', x.resumesAt ? `Carries on at ${x.resumesAt}` : 'Carries on by itself'],
    screen: ['stuck', 'Needs you', 'It asks to open a window on your screen'], asked: ['stuck', 'Asked you a question', 'Answer it in your Inbox'], 'asked-later': ['off', 'Asked you a question', 'It’s in your Inbox for when you have a minute'], 'asked-lead': ['off', 'Asked a question', 'The lead answers it first'],
    stalled: ['stuck', 'Stuck', `${y ? `${stop(y)} ` : ''}The lead decides what happens next`], planned: ['off', 'Waits for your OK', 'Its plan is in your Inbox'], requested: ['off', 'Request', 'A teammate asked for it. The lead plans it'],
    queued: ['off', 'Next', y || 'Starts when a teammate is free'], paused: ['off', 'Paused', y || 'The lead decides what happens next'], done: ['done', 'Finished', y], cancelled: ['off', 'Cancelled', y], failed: ['off', 'Failed', y] }[stateOf(t)] || ['off', cap(t.status), y];
};
const INK = { active: 'is-active', stuck: 'is-needs', done: 'is-done' }, RANK = { stuck: 0, quiet: 1, active: 2, off: 3, done: 4 };
const byRank = l => [...l].sort((a, b) => RANK[taskWords(a)[0]] - RANK[taskWords(b)[0]]), isOver = t => ['done', 'failed'].includes(t.status);
const left = t => (t.eta && ['running', 'quiet'].includes(stateOf(t)) ? `${t.eta.low}–${t.eta.high} min left` : '');
// A stuck task says since when. Every other one says when it last did something (a paced card is touched every minute, so its agent's time counts).
const time = t => (['stalled', 'asked', 'screen'].includes(stateOf(t)) ? `since ${when(t.updated)}` : when((['running', 'quiet', 'review', 'paced'].includes(stateOf(t)) && agentOf(t).lastAt) || t.updated));
const placeOf = t => (t.place ? `<a class="place" href="${to('map', t.place[0])}" aria-label="${esc(t.place[1])}, on the map">${esc(t.place[1])}</a>` : '');
const row = ({ k, glyph, title, href, sub, meta = '' }) => `<li><div class="row"><span class="g">${glyph || win(k)}</span><span class="t">${href ? `<a class="hit" href="${esc(href)}"><b>${esc(title)}</b></a>` : `<b>${esc(title)}</b>`}${sub ? `<span class="s">${sub}</span>` : ''}</span>${meta ? `<span class="m num">${meta}</span>` : ''}</div></li>`;
const taskRow = t => { const [k, w, step] = taskWords(t), who = ROLE[t.role] || cap(t.role || 'builder'); return row({ k, title: t.title, href: `#/t/${t.id}`, sub: `${k === 'done' ? who : `<b class="${INK[k] || ''}">${w}</b> · ${who}`}${step ? ` · ${esc(step)}` : ''}`, meta: `${placeOf(t)}<span>${left(t) ? `${left(t)} · ` : ''}${time(t)}</span>` }); };

/* ── Overview: what is going on, what waits for you, this round, and where the work is ── */
const KIND = { gate: 'Phase to approve', criteria: 'Outcomes to approve', dial: 'Earned trust', finding: 'Problem', ask: 'Question', question: 'Question from the team', 'checklist-item': 'Ready to look at', checklist: 'Next round', criterion: 'Outcome to approve', 'owner-criterion': 'Your judgement', charter: 'Charter to approve', plan: 'Task plan', screen: 'Screen use', budget: 'Problem', 'charter-tampered': 'Problem', github: 'Problem' };
// The first sentence, and one on what happens meanwhile. The second never says work goes on when it doesn't.
function say() {
  const n = S.needsNow, of = (...s) => p.tasks.filter(t => s.includes(stateOf(t))), busy = of('running', 'review'), hush = of('quiet'), wait = of('paced').length, next = of('queued').length, going = busy.length + hush.length, lead = p.lead.running;
  const doing = p.team.agents.filter(a => ['working', 'auditing'].includes(a.state)).map(a => a.kind);
  const meanwhile = p.budget.today.over ? 'New work waits. The work already started carries on.' : !lead ? (going ? 'The lead is off. The work already started carries on.' : 'The lead is off, so nothing new starts.') : busy.length ? `The team keeps building${n ? ' meanwhile' : ''}.` : going ? 'The team has gone quiet.' : wait ? 'The team waits for your plan window.' : 'Nothing is being built right now.';
  const things = (n, one, all) => (n === 1 ? `One thing ${one}` : `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] || n} things ${all}`);
  if (n) return [`${things(n, 'needs', 'need')} you now.`, meanwhile];
  if (S.waiting) return [`${things(S.waiting, 'waits', 'wait')} for you.`, `No rush. ${meanwhile}`];
  if (!lead) return going ? ['The lead is off. The work already started carries on.', 'Nothing new starts until you start it again.'] : ['The lead is off.', 'Nothing new starts until you start it. The button is at the top.'];
  if (p.phase === 'brief' && !p.charter) return ['The lead is reading your description.', 'It writes a charter next, and that comes to your Inbox. Nothing to do now.'];
  const PHASE = { brief: 'The lead is shaping the brief.', spec: 'The spec is being written.', design: 'The design is being drawn.', contracts: 'The contracts are being drafted.' }[p.phase];
  if (PHASE) return [PHASE, 'It comes to your Inbox when it is ready for your OK.'];
  const calm = 'Nothing needs you right now.';
  if (busy.length) return [of('running').length || hush.length ? 'The team is building.' : 'Finished work is being checked.', calm];
  if (hush.length) return ['The team has gone quiet.', `Nothing for ${Math.max(...hush.map(t => agentOf(t).quietMin))} min, longer than usual.`];
  const stuck = of('stalled').length;
  if (stuck) return [`${many(stuck, 'task is', 'tasks are')} stuck.`, 'The lead decides what happens next.'];
  if (p.checklist?.status === 'done') return [`Round ${p.checklist.n} is finished.`, 'The lead proposes the next one. It comes to your Inbox.'];
  if (doing.includes('auditor')) return ['The auditor is checking the work.', calm];
  if (doing.includes('lead')) return ['The lead is planning.', calm];
  if (wait) return ['The team waits for your plan window.', 'It carries on by itself.'];
  if (next) return [`${many(next, 'task starts', 'tasks start')} as soon as a teammate is free.`, calm];
  const held = of('paused').length, built = of('to-check').length;
  if (held) return ['Work is paused.', 'The lead decides what happens next.'];
  if (built) return [`${many(built, 'task is', 'tasks are')} built.`, 'Nothing else is being built right now.'];
  return p.tasks.some(t => !isOver(t)) ? ['Nothing is being built right now.', 'The lead decides what happens next.'] : p.tasks.length ? ['All current work is finished.', 'Tell the lead what’s next with Talk.'] : ['The lead is planning the build.', 'Its plans come to your Inbox.'];
}
const waitRow = q => row({ glyph: dot(q.needs ? 'needs' : ''), title: q.title, href: inbox(q), sub: q.ask?.kind === 'update' ? 'News' : KIND[q.kind], meta: `<span>${ago(q.at)}</span>` });
const servesOf = i => byRank(p.tasks.filter(t => ids(t.for).includes(i.id) && !['failed', 'cancelled'].includes(stateOf(t)))); // the one that says most first: stuck, quiet, working
function roundRow(i, shownBy) {
  const l = servesOf(i), t = l[0], q = own.find(x => x.item?.id === i.id), said = i.feedback ? `<br>You said “${esc(i.feedback)}”` : '';
  if (i.status === 'ready') return row({ k: 'done', title: i.text, href: q ? inbox(q) : t && isOver(t) ? `#/t/${t.id}` : '', sub: `<b class="is-done">Ready</b> · Waiting for you to look${(n => (n ? ` · ${many(n, 'task')} still open on it` : ''))(l.filter(x => !isOver(x)).length)}`, meta: t ? placeOf(t) : '' });
  if (!t || isOver(t)) return row({ k: 'off', title: i.text, href: t ? `#/t/${t.id}` : '', sub: i.status === 'sent-back' ? `<b>Sent back</b> · Nobody is on it yet${said}` : t ? '<b>Not ready yet</b> · Its last task is finished' : `Not started${said}` });
  const [k, w, step] = taskWords(t), more = l.filter(x => x !== t && !isOver(x)).length, twin = shownBy.get(t.id);
  shownBy.set(t.id, i.id);
  return row({ k, title: i.text, href: `#/t/${t.id}`, sub: `<b class="${INK[k] || ''}">${w}</b> · ${esc(twin ? `Same task: ${t.title}` : step)}${more ? ` · ${many(more, 'more task')} on it` : ''}${said}`, meta: `${placeOf(t)}${twin ? '' : `<span>${left(t) || (k === 'stuck' ? time(t) : '')}</span>`}` });
}
// Why a task stands apart from the lines above: the lead's reason, or the line it works on and what became of that line.
const BECAME = { accepted: ', which you accepted', moved: ', moved to the next round', dropped: ', which was dropped', ready: ', which waits for you to look' };
const apart = t => {
  const r = p.checklist, o = r?.outside?.find(x => x.id === t.id), i = r?.items.find(x => ids(t.for).includes(x.id));
  return o ? `<br>Added because ${esc(o.why)}` : i ? `<br>For “${esc(i.text)}”${BECAME[i.status] || ''}` : '';
};
const outRow = t => { const [k, w, step] = taskWords(t); return row({ k, title: t.title, href: `#/t/${t.id}`, sub: `<b class="${INK[k] || ''}">${w}</b>${step ? ` · ${esc(step)}` : ''}${apart(t)}`, meta: `${placeOf(t)}<span>${isOver(t) ? when(t.updated) : left(t) || (k === 'stuck' ? time(t) : '')}</span>` }); };
/* The rule that keeps Overview whole: every open task without a row on a line above is here, whatever became of its line.
   Stuck, asking, gone quiet or working always has its own row. The calm ones fill up to five rows; the rest are counted. */
const CALM = [['paced', 'waiting for your plan window'], ['planned', 'waiting for your OK'], ['to-check', 'built'], ['queued', 'next'], ['requested', 'requested'], ['paused', 'paused']];
function otherOpen(shownBy = new Map()) {
  const l = byRank(p.tasks.filter(t => !isOver(t) && !shownBy.has(t.id))), calmAt = t => CALM.findIndex(c => c[0] === stateOf(t)), told = t => (p.checklist?.outside || []).some(o => o.id === t.id);
  const loud = l.filter(t => calmAt(t) < 0), calm = l.filter(t => calmAt(t) >= 0).sort((a, b) => told(b) - told(a) || calmAt(a) - calmAt(b));
  const room = Math.max(0, 5 - loud.length), fit = calm.length <= room + 1 ? calm.length : room, rest = calm.slice(fit); // a count of one would take the room of its row
  if (!l.length) return '';
  return `<header style="margin-top:var(--space-4)"><h3>${p.checklist ? 'Other open tasks' : 'Open tasks'}<span class="n num">${l.length}</span></h3></header>
    ${rest.length < l.length ? `<ul class="rows">${[...loud, ...calm.slice(0, fit)].map(outRow).join('')}</ul>` : ''}
    ${rest.length ? `<a class="link more" data-more="${rest.length}" href="${to('tasks')}">${rest.length} more in Tasks: ${CALM.map(([s, w]) => [rest.filter(t => stateOf(t) === s).length, w]).filter(x => x[0]).map(([n, w]) => `${n} ${w}`).join(', ')}</a>` : ''}`;
}
function round() {
  const r = p.checklist;
  if (!r) return `<section class="sec o-round"><header><h2>This round</h2><p class="sub">There is no list yet. The lead proposes a short one, and nothing new starts until you approve it.</p></header>${otherOpen()}</section>`;
  const is = (...s) => r.items.filter(i => s.includes(i.status)), live = is('open', 'ready', 'sent-back'), ok = is('accepted'), moved = is('moved'), gone = is('dropped');
  const alsoDone = p.tasks.filter(t => isOver(t) && (r.outside || []).some(o => o.id === t.id));
  const others = shownBy => `${otherOpen(shownBy)}${alsoDone.length ? fold('out-done', `Show ${alsoDone.length} finished outside this round`, `<ul class="rows">${alsoDone.map(outRow).join('')}</ul>`) : ''}`;
  if (r.status === 'proposed') { const q = own.find(x => x.kind === 'checklist'); return `<section class="sec o-round" aria-labelledby="round-h"><header><h2 id="round-h">Next round</h2><span class="sub">Waits for your OK</span><p class="sub">${esc(stop(r.goal))} Ready by ${day(r.by)}, for about ${money(r.cost)}. The whole project by ${day(r.finish)}.</p></header>
      <ul class="rows">${live.map(i => row({ k: 'off', title: i.text })).join('')}</ul><a class="link more" href="${q ? inbox(q) : '#/inbox'}">Approve it in the Inbox</a>${others()}</section>`; }
  const mark = i => (i.status === 'ready' ? 2.5 : RANK[taskWords(servesOf(i)[0] || { status: 'queued' })[0]]), shownBy = new Map(), toLook = is('ready').length;
  const settled = [ok.length && `the ${ok.length} you accepted`, moved.length && `${moved.length} moved to the next round`, gone.length && `${gone.length} dropped`].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1').replace(/^(?=.)/, 'Show ');
  const ENDED = { accepted: () => 'You accepted it', moved: i => `<b>Next round</b>${i.ownerMoved ? ` · You said “${esc(i.ownerMoved)}”` : ''}`, dropped: i => `<b>Dropped</b>${i.ownerDropped ? ` · You said “${esc(i.ownerDropped)}”` : ''}` };
  return `<section class="sec o-round" aria-labelledby="round-h"><header><h2 id="round-h">This round</h2><span class="sub">${ok.length} of ${r.items.length - moved.length - gone.length} accepted</span>
      <p class="sub">${esc(stop(r.goal))} ${!live.length ? `It cost ${money(r.spent)} of the ${money(r.cost)} planned.` : toLook === live.length ? `Everything is built. ${toLook === 1 ? 'One line waits' : `${toLook} lines wait`} for you to look. ${money(r.spent)} spent of about ${money(r.cost)}. The whole project by ${day(r.finish)}.` : `Ready by ${day(r.by)}, for about ${money(r.cost)}; ${money(r.spent)} spent so far. The whole project by ${day(r.finish)}.`}</p></header>
      ${live.length ? `<ul class="rows">${[...live].sort((a, b) => mark(a) - mark(b)).map(i => roundRow(i, shownBy)).join('')}</ul>` : ''}
      ${settled ? fold('settled', settled, `<ul class="rows">${[...ok, ...moved, ...gone].map(i => row({ k: i.status === 'accepted' ? 'done' : 'off', title: i.text, sub: ENDED[i.status](i) })).join('')}</ul>`) : ''}
      ${others(shownBy)}</section>`;
}
const M = MAPS[0];
const inRoom = id => { const l = p.tasks.filter(t => t.place?.[0] === id).map(stateOf), any = (...s) => l.some(x => s.includes(x)); return any('running', 'review') ? 'active' : any('stalled', 'asked', 'screen') ? 'stuck' : any('quiet') ? 'quiet' : ''; };
function mini() {
  if (p.phase === 'brief') return '';
  const lit = M.parts.map(x => [x, inRoom(x.id)]), on = lit.filter(x => x[1] === 'active').map(x => x[0].name), bad = lit.filter(x => x[1] === 'stuck').map(x => x[0].name), hush = lit.filter(x => x[1] === 'quiet').map(x => x[0].name), y = q => (q.at[1] < 7 ? q.at[1] : 8);
  const and = l => l.join(', ').replace(/, ([^,]*)$/, ' and $1');
  return `<section class="mini" aria-labelledby="where-h"><header class="sec"><span style="display:flex;align-items:baseline;justify-content:space-between"><h2 id="where-h">Where the work is</h2><a class="link end" href="${to('map')}" style="font-size:var(--text-sm)">Open the map</a></span></header>
    <div class="mini-plan">${lit.map(([x, k]) => `<a href="${to('map', x.id)}" data-k="${k}" style="grid-area:${y(x)}/${x.at[0]}/span ${x.at[1] < 7 ? x.at[2] : 1}/auto"${k ? ` aria-label="${esc(x.name)}, ${{ active: 'being worked on', stuck: 'stuck', quiet: 'gone quiet' }[k]}"` : ''}><span>${esc(x.name)}</span></a>`).join('')}</div>
    <p>${on.length ? 'Lit: being worked on now.' : hush.length ? '' : 'Nobody is working right now.'}${bad.length ? ' Red edge: stuck.' : ''}${hush.length ? ` Lilac edge: gone quiet.` : ''}</p>
    <a class="mini-line" href="${to('map')}"><span class="gl" aria-hidden="true">${lit.map(([x, k]) => `<i data-k="${k}" style="grid-area:${Math.min(y(x), 7)}/${x.at[0]}/span ${x.at[1] < 7 ? x.at[2] : 1}/auto"></i>`).join('')}</span><span><b>Map</b><span class="s">${on.length ? `Work in ${esc(and(on))}.` : hush.length ? '' : 'Nobody is working right now.'}${bad.length ? ` <em>${esc(and(bad))}: stuck.</em>` : ''}${hush.length ? ` ${esc(and(hush))}: gone quiet.` : ''}</span></span>${I('chevron-right')}</a></section>`;
}
function spending() {
  const over = p.budget.today.over, s = S.split, pct = Math.min(100, Math.round(S.spentToday / S.dayLimit * 100));
  return `<section class="o-money" aria-label="Money">${fold('money', `${over ? '<b style="color:var(--needs)">' : ''}<span class="num">${money(S.spentToday)} of ${money(S.dayLimit)}</span> spent today${over ? ', at its limit</b>' : pct >= 80 ? ', most of it used' : ''}`, `
    <div class="meter"><div class="meter-track${over ? ' is-full' : ''}" role="img" aria-label="${pct}% of today’s limit"><i style="--value:${pct}%"></i></div><span class="meter-foot">${over ? 'New work waits until midnight, or until you raise the limit.' : 'The limit starts again at midnight.'}</span></div>
    <dl class="p-dl num"><dt>So far, all of it</dt><dd>${money(S.spentTotal)}</dd><dt>Tasks</dt><dd>${money(s.tasks)}</dd><dt>The lead</dt><dd>${money(s.lead)}</dd><dt>Audits</dt><dd>${money(s.audits)}</dd></dl>
    <p>What it would cost through the API. It is not a bill.</p><a class="link" href="${to('settings', 'day')}">Change the limit</a>`, !!over)}</section>`;
}
const PH = ['brief', 'spec', 'design', 'contracts', 'build'];
const phases = () => (p.phase === 'build' ? '' : `<ol class="p-phases" aria-label="Phase: ${cap(p.phase)}">${PH.map((n, i) => { const c = PH.indexOf(p.phase); return `<li class="${i < c ? 'past' : i === c ? 'now' : ''}"${i === c ? ' aria-current="step"' : ''}><span class="bar"></span><span class="n">${cap(n)}</span></li>`; }).join('')}</ol>`);
function overview() {
  const [h, more] = say(), m = mini();
  return `<div class="pp pp-over"><div class="col">
    <section class="sec o-now" aria-labelledby="now-h"><div class="top-say"><h2 class="say" id="now-h">${esc(h)}</h2><p class="sub">${esc(more)}</p></div>${phases()}
      ${own.length ? `${[own.slice(0, 5).filter(q => q.needs), own.slice(0, 5).filter(q => !q.needs)].map((l, i, both) => (l.length ? `${i && both[0].length ? '<h3 class="minute">When you have a minute</h3>' : ''}<ul class="rows">${l.map(waitRow).join('')}</ul>` : '')).join('')}${own.length > 5 ? `<a class="link more" href="#/inbox">All ${own.length} in the Inbox</a>` : ''}` : ''}</section>
    ${round()}
    <section class="sec o-late" aria-labelledby="late-h"><header><h2 id="late-h">Lately</h2></header>${feed(p.events.slice(0, 3))}<a class="link more" href="${to('activity')}">Everything that happened</a></section></div>
    <div class="side pp">${m}${spending()}</div></div>`;
}

/* ── What happened ── */
const nameOf = e => p.tasks.find(t => t.id === e.id)?.title || '';
const EV = { 'review-started': e => ['A check started', nameOf(e)], ask: e => ['The lead asked you', e.msg.replace(/^A-\d+ question: /, '')], audit: () => ['An audit finished', '1 thing for you, 1 for the lead'], 'criterion-draft': e => ['The lead drafted an outcome', e.msg.replace(/^AC-\d+: /, '')], done: e => ['Finished', nameOf(e)], stalled: e => [`Stuck: ${e.msg}`, nameOf(e)], started: e => [`${ROLE[e.msg] || 'An agent'} started`, nameOf(e)], answered: e => ['You answered', e.msg], 'criterion-accept': e => ['You accepted an outcome', e.msg.replace(/^AC-\d+: /, '')], project: () => ['You started the project', ''] };
// A problem is red only while its task is still stuck or asking; once that is over it is only history.
const still = e => e.k === 'needs' && p.tasks.some(t => t.id === e.id && taskWords(t)[0] === 'stuck');
const line = e => { const [a, b] = (EV[e.type] || (() => [e.msg, '']))(e); return `<b style="font-weight:var(--weight-medium)${still(e) ? ';color:var(--needs)' : ''}">${esc(a)}</b>${b ? ` · ${esc(b)}` : ''}`; };
const feed = l => `<ol class="p-feed">${l.map(e => `<li${e.k === 'done' ? ' data-k="done"' : ''}><time class="num" datetime="${e.ts}">${when(e.ts)}</time><span>${line(e)}</span></li>`).join('')}</ol>`;
function activity() {
  const l = p.events.filter(e => !onlyBad || e.k === 'needs'), days = Map.groupBy ? Map.groupBy(l, e => (isToday(e.ts) ? 'Today' : when(e.ts).includes(':') ? 'Today' : new Date(e.ts).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))) : new Map([['Latest', l]]);
  return `<div class="pp pp-one"><div class="bar"><div class="top-say"><a class="link more" href="${to('overview')}" style="min-height:44px">${I('chevron-left')}Overview</a><h2 class="say is-sm">Everything that happened</h2></div>
    <button class="btn btn-secondary act-only" type="button" aria-pressed="${onlyBad}" data-do="only">${dot('needs')}Only problems</button></div>
    ${[...days].map(([d, es]) => `<section class="sec"><header><h3>${esc(d)}</h3></header><ul class="rows">${es.map(e => { const t = p.tasks.find(x => x.id === e.id), [a, b] = EV[e.type]?.(e) || [e.msg, '']; const k = still(e) ? 'needs' : e.k === 'done' ? 'done' : ''; return row({ glyph: dot(k), title: b || a, href: t ? `#/t/${t.id}` : '', sub: b ? `${e.k ? `<b class="${k ? `is-${k}` : ''}">${esc(a)}</b>` : esc(a)}` : '', meta: `<span>${hhmm(e.ts)}</span>` }); }).join('')}</ul></section>`).join('') || '<p class="p-empty"><b>No problems in the last three days</b></p>'}
    <div class="acts"><button class="btn btn-secondary" type="button" data-say="Shows the next 60 older events">Show older</button><a class="btn btn-ghost" href="#/effectiveness?p=${A}">${I('outcome')}How well it’s working</a></div></div>`;
}

/* ── Tasks ── */
function tasks() {
  if (!p.tasks.length) return none('No tasks yet', 'The lead plans them once you have approved the spec. Each one shows here with its state and its place on the map.');
  const hit = t => !find || `${t.title} ${t.place?.[1] || ''} ${ROLE[t.role] || ''}`.toLowerCase().includes(find.toLowerCase()), l = p.tasks.filter(hit), of = (...s) => l.filter(t => s.includes(stateOf(t)));
  const sec = (h, list, extra = '') => (list.length ? `<section class="sec"><header><h2>${h}<span class="n num">${list.length}</span></h2></header><ul class="rows">${(h === 'Finished' ? list.slice(0, find ? 30 : shown) : list).map(t => taskRow(t)).join('')}</ul>${extra}</section>` : '');
  const done = of('done'), gone = of('failed', 'cancelled'), more = done.length - (find ? 30 : shown);
  return `<div class="pp pp-one"><div class="bar"><h2 class="say is-sm">${S.tasksOpen ? `${many(S.tasksOpen, 'task')} open, ${S.tasks.done || 0} finished.` : `All ${S.tasks.done} tasks are finished.`}</h2><label class="find"><span class="sr-only">Find a task</span>${I('search')}<input class="input" id="find" type="search" placeholder="Find a task" value="${esc(find)}" autocomplete="off"></label></div>
    <div class="pp" id="tasks">${sec('Stuck', byRank(of('stalled', 'asked', 'screen', 'asked-later', 'asked-lead')))}${sec('Now', byRank(of('running', 'review', 'quiet', 'to-check', 'paced')))}${sec('Next', of('planned', 'queued', 'requested', 'paused'))}
    ${sec('Finished', done, more > 0 ? `<button class="btn btn-secondary" type="button" data-do="older" style="justify-self:start">Show ${Math.min(20, more)} older</button>` : '')}
    ${gone.length ? fold('gone', `${gone.length} cancelled or failed`, `<ul class="rows">${gone.map(t => taskRow(t)).join('')}</ul>`, !!find) : ''}${l.length ? '' : `<p class="p-empty"><b>No task matches “${esc(find)}”</b><span>Try a word from its name, or a place on the map.</span></p>`}</div></div>`;
}
const none = (h, t, act = '') => `<div class="pp pp-one"><section class="p-empty" style="padding:0;gap:var(--space-2)"><h2 class="say is-sm" style="color:var(--text)">${h}</h2><span>${t}</span>${act}</section></div>`;

/* ── Outcomes, and what the auditor found about them ── */
const met = c => ['pass', 'accepted'].includes(c.status);
const ok = k => `<span class="ok" data-k="${k}">${k === 'met' ? I('check') : ''}</span>`;
const openRow = (key, k, title, sub, inner) => `<details class="open" data-key="${key}"><summary class="row"><span class="g">${k}</span><span class="t"><b>${esc(title)}</b><span class="s">${sub}</span></span>${I('chevron-down', 'chev')}</summary><div class="in">${inner}</div></details>`;
function outcomes() {
  const live = p.criteria.filter(c => !['draft', 'retired', 'rejected'].includes(c.status)), isMine = c => (c.level || (c.kind === 'owner' ? 'owner' : 'team')) === 'owner', mine = live.filter(isMine), checks = live.filter(c => !isMine(c));
  const drafts = p.criteria.filter(c => c.status === 'draft').map(c => [c, own.find(q => ['criterion', 'criteria'].includes(q.kind) && ids(q.id).includes(c.id))]).filter(x => x[1]);
  if (!live.length && !drafts.length) return none('No outcomes yet', 'They say what must be true when the project is finished. The lead drafts them with the spec, and you approve each one in the Inbox.');
  const taskOf = c => byRank(p.tasks.filter(t => !isOver(t) && ids(t.criteria).includes(c.id)))[0];
  // One word for where it stands, and the task behind it. "Not started" is said only when nothing has been tried.
  const stands = c => {
    const t = taskOf(c), last = c.history?.at(-1), at = last ? ` ${when(last.at)}` : '';
    if (met(c)) return ['met', 'is-done', 'Met', c.status === 'accepted' ? `You accepted it${at}` : `Its check passed${at}`];
    if (c.status === 'awaiting-owner') return ['', own.some(q => q.kind === 'owner-criterion' && q.id === c.id && q.needs) ? 'is-needs' : '', 'Built, and waiting for you', 'Try it, and say whether it holds'];
    if (t) { const [k, w] = taskWords(t); return [k === 'stuck' ? 'bad' : '', INK[k] || '', { running: 'Being built', queued: 'Next' }[stateOf(t)] || w, t.title]; }
    return c.status === 'fail' ? ['', '', 'Not yet', 'Its check is failing, and no task is on it'] : ['', '', 'Not started', ''];
  };
  const subOf = ([, ink, w, more]) => (more ? `<b class="${ink}">${w}</b> · ${esc(more)}` : w);
  const outcome = c => {
    const t = taskOf(c), s = stands(c), [, w, step] = t ? taskWords(t) : [], judge = own.find(q => q.kind === 'owner-criterion' && q.id === c.id);
    const more = met(c) ? '<p>If it stops being true, the team is told and it shows here as not met.</p>' : c.status === 'awaiting-owner' ? `<a class="btn btn-primary" href="${judge ? inbox(judge) : '#/inbox'}">Judge it in the Inbox</a>` : t ? `<p>${w} · ${esc(stop(step))} <a class="link" href="#/t/${t.id}">Open the task</a>${t.place ? ` · <a class="link" href="${to('map', t.place[0])}">${esc(t.place[1])} on the map</a>` : ''}</p>` : c.status === 'fail' ? `<p>Its check last failed ${c.history?.length ? when(c.history.at(-1).at) : ''}. The lead plans the work that makes it pass.</p>` : '<p>No task is working on it yet. The lead plans one when its turn comes.</p>';
    return openRow(c.id, ok(s[0]), c.statement, subOf(s), `${more}<p style="color:var(--text-3)">The team calls it ${c.id}.</p>${about(c.statement)}`);
  };
  const first = c => (met(c) ? 2 : c.status === 'awaiting-owner' ? 0 : 1), order = [...mine].sort((a, b) => first(a) - first(b)), badChecks = checks.filter(c => !met(c)).sort((a, b) => (b.status === 'fail') - (a.status === 'fail'));
  const check = c => { const [mark, ink, w, more] = stands(c), bad = c.status === 'fail'; return row({ glyph: ok(bad ? 'bad' : mark), title: c.statement, sub: met(c) ? `Passed ${c.history?.length ? when(c.history.at(-1).at) : ''}` : bad ? `<b class="is-needs">Fails</b>${taskOf(c) ? ` · ${w}: ${esc(more)}` : ' · No task is on it yet'}` : subOf(['', ink, w, more]), meta: `<span>${c.id}</span>` }); };
  return `<div class="pp pp-one"><section class="sec"><h2 class="say is-sm">${mine.length ? `${S.outcomes.met} of ${S.outcomes.of} outcomes are met.` : 'No outcomes of yours yet.'}</h2><p class="sub">${mine.length ? 'What must be true when the project is finished, in your charter’s words.' : 'The lead drafts them with the spec, and you approve each one in the Inbox.'}</p></section>
    ${drafts.length ? `<section class="sec"><header><h2>Waiting for your OK<span class="n num">${drafts.length}</span></h2></header><ul class="rows">${drafts.map(([c, q]) => row({ glyph: dot(''), title: c.statement, href: inbox(q), sub: 'The lead drafted it · Approve it in the Inbox' })).join('')}</ul></section>` : ''}
    <section class="sec">${mine.length ? `<header><h2>Yours<span class="n num">${mine.length}</span></h2></header><div class="rows">${order.map(outcome).join('')}</div>` : ''}
    ${checks.length ? fold('checks', `${badChecks.length ? `${S.checks.passing} of ${S.checks.of}` : `All ${S.checks.of}`} team checks pass`, `<p>The tests behind your outcomes. The team keeps them; there is nothing for you to do.</p><ul class="rows">${[...badChecks, ...checks.filter(met)].map(check).join('')}</ul>`) : ''}</section>${audits()}</div>`;
}
const SEV = { high: 'Important', medium: 'Worth fixing', low: 'Minor' };
function audits() {
  const by = (...s) => [...p.findings].reverse().filter(f => s.includes(f.status)), mine = by('open'), fixing = by('confirmed', 'sent-to-lead'), old = by('fixed', 'dismissed', 'withdrawn');
  const facts = [['expected', 'You asked for'], ['observed', 'The auditor found'], ['evidence', 'Where']], name = f => f.headline || f.claim, sev = f => `${SEV[f.severity] || cap(f.severity)}${f.reversibility === 'hard' ? ' · Costly to change later' : ''}`, harm = f => (f.impact ? `<p><b>If nobody fixes it:</b> ${esc(f.impact)}</p>` : '');
  const tech = f => (facts.some(([k]) => f[k]) ? fold(`t-${f.id}`, 'Technical details', facts.filter(([k]) => f[k]).map(([k, h]) => `<div><b>${h}:</b> ${md(f[k])}</div>`).join('')) : '');
  const open = f => openRow(f.id, dot('needs'), name(f), `<b class="is-needs">Your call</b> · ${sev(f)}`, `${harm(f)}${tech(f)}<div class="field"><label class="field-label" for="n-${f.id}">Add a note, if you like</label><textarea class="input" id="n-${f.id}" rows="2"></textarea></div><div class="acts"><button class="btn btn-primary" type="button" data-say="Asked the team to fix it">Yes, fix it</button><button class="btn btn-secondary" type="button" data-say="Marked it fine">No, it’s fine</button></div>`).replace('<details class="open"', '<details class="open" open');
  const FOUND = { 'sent-to-lead': 'Small, so it went straight to the lead', confirmed: 'You asked for a fix. The lead has it', fixed: 'Fixed. The next audit checks it', dismissed: 'You said it’s fine', withdrawn: 'Withdrawn. Nothing was built yet' };
  const rest = (f, k) => openRow(f.id, k, name(f), `${FOUND[f.status] || cap(f.status)} · ${sev(f)}`, `${harm(f)}${f.ownerNote ? `<p class="said">You said “${esc(f.ownerNote)}”</p>` : ''}${tech(f)}`);
  const run = p.team.agents.find(a => a.kind === 'auditor')?.audit;
  const panel = run ? `<div class="p-audit" role="status" aria-label="Audit running">${win(run.quietMin ? 'quiet' : 'active')}<span class="t"><b>Audit running · ${run.startedMin ? `${run.startedMin} min` : 'just started'}</b><span class="s">${run.quietMin ? `Gone quiet: nothing for ${run.quietMin} min, longer than usual` : esc(cap(run.stage || 'getting ready'))}${run.checkers ? ` · ${run.finished} of ${run.checkers} checks done` : ''}</span></span></div>` : '';
  return `<section class="sec" id="audits" tabindex="-1" aria-labelledby="aud-h"><header><h2 id="aud-h">What the auditor found</h2><button class="btn btn-secondary btn-sm end" type="button" data-do="audit"${run ? ' disabled' : ''}>${I('finding')}Run an audit…</button><p class="sub">${p.lastAudit ? `Last looked ${ago(p.lastAudit.at)}.` : 'It hasn’t looked yet.'} ${mine.length ? '' : 'Nothing here is waiting for you.'}</p></header>${panel}
    ${mine.length || fixing.length ? `<div class="rows">${mine.map(open).join('')}${fixing.map(f => rest(f, ok(''))).join('')}</div>` : ''}
    ${old.length ? fold('settled-f', `${old.length} settled`, `<div class="rows">${old.map(f => rest(f, ok(f.status === 'fixed' ? 'met' : ''))).join('')}</div>`) : ''}
    ${p.lastAudit ? fold('past', 'Past audits', feed(p.events.filter(e => e.type === 'audit'))) : ''}
    ${fold('how', 'How audits work', '<p>The auditor is your check on the whole team, the lead included. It compares what is built with your own words and reports only to you.</p>' + `<p>${p.auditMode === 'auto' ? 'One starts by itself once 3 tasks have finished since the last one, or a day after work goes in.' : 'The lead runs one at the end of each milestone.'} You can run one whenever you like; it costs from today’s limit.</p>` + '<p>The reviewer is somebody else: they check each task before it goes in.</p>')}</section>`;
}

/* ── Docs: a list, and the one you are reading ── */
const gate = k => {
  const g = p.gates[k], r = p.reviews[k];
  const said = !g ? (r?.doc ? 'Being written' : 'Not written yet') : g.status === 'approved' ? `Approved by ${/^Delegated/i.test(g.quote) ? 'the lead' : 'you'} ${day(g.at)}` : g.status === 'requested' ? 'Waits for your OK in the Inbox' : g.status === 'skipped' ? `Skipped ${day(g.at)}` : cap(g.status);
  return `${said}${r && !r.merged ? ' · not in the project yet' : ''}`;
};
const draftOf = () => own.find(q => q.kind === 'charter')?.draft || '', bare = s => String(s || '').replace(/^# .*\n+/, '').trim(), charterText = () => bare(p.docs.charter) || bare(draftOf());
const toYou = a => own.find(q => q.ask?.id === a.id), isOpen = a => ['open', 'unread', 'for-lead'].includes(a.status);
function docList() {
  const c = p.charter, wait = p.asks.filter(a => ['open', 'unread'].includes(a.status)).length, m = p.messages.length;
  return [['Yours', [['charter', 'Charter', c ? (c.tampered ? 'Changed after you approved it' : `Approved by you ${day(c.approvedAt)}`) : charterText() ? 'Waits for you to approve it' : 'Not written yet', c?.tampered || (!c && charterText())], ['rulings', 'Rulings', p.rulings.length ? `${p.rulings.length} the team follows` : 'None yet'], ['questions', 'Questions and answers', p.asks.length ? `${p.asks.length} between you and the lead${wait ? ` · ${wait} for you` : ''}` : 'None yet']]],
    ['The plan', [['brief', 'Brief', gate('brief')], ['spec', 'Spec', gate('spec')], ['design', 'Design', gate('design')], ['contracts', 'Contracts', gate('contracts')]]],
    ['Behind the scenes', [['plan', 'What the lead plans next', ''], ['ledger', 'What the lead decided alone', ''], ['team', 'What the team tells each other', m ? (m >= 100 ? 'The latest 100 messages' : many(m, 'message')) : 'Nothing yet']]]];
}
/* One thing between the owner and the lead. Its line says how it stands now; opened, it says what kind it was, and everything said since. */
const ASKED = { approval: 'The lead asked for your OK', question: 'The lead asked', feedback: 'The lead asked what you think', update: 'The lead told you', note: 'You wrote' };
const RAN = { waiting: 'Runs when you approve', running: 'Running now', done: 'Ran fine', failed: 'Ran, and it failed', 'not-run': 'Not run' };
const VERDICT = { approve: 'You approved it', decline: 'You said not yet', seen: 'You read it' };
function standsNow(a) {
  const mine = a.thread.filter(t => t.from === 'owner').at(-1), red = toYou(a)?.needs ? 'is-needs' : '';
  if (a.status === 'open') return `<b class="${red}">Waiting for you</b>`;
  if (a.status === 'unread') return `<b class="${red}">${a.reply ? 'The lead replied. New' : 'New'}</b>`;
  if (a.status === 'for-lead') return `<b>Waiting for the lead</b>${a.from === 'owner' ? '' : mine?.text ? ` · You said “${esc(mine.text)}”` : ''}`;
  if (a.status === 'withdrawn') return a.from === 'owner' ? 'You wrote this · Closed by the lead' : 'Withdrawn by the lead';
  if (a.run?.state === 'failed') return '<b>You approved it</b> · It ran, and it failed';
  if (a.from === 'owner') return a.status === 'replied' ? 'The lead replied' : a.status === 'seen' ? 'The lead read it' : 'You wrote this';
  return mine?.text ? `You said “${esc(mine.text)}”${mine.verdict === 'decline' ? ' · Not yet' : ''}` : VERDICT[mine?.verdict || { seen: 'seen' }[a.status]] || 'Answered';
}
const askRow = a => openRow(a.id, isOpen(a) && a.status !== 'for-lead' ? dot(toYou(a)?.needs ? 'needs' : '') : '', a.title, `${standsNow(a)} · ${when(a.at)}`, `<p>${ASKED[a.kind] || 'The lead wrote'}, ${when(a.at)}${a.from === 'owner' ? `: “${esc(a.body)}”` : '.'}</p>${a.from === 'owner' ? '' : md(a.body)}
    ${a.options.length ? `<p>Choices: ${a.options.map(esc).join(' or ')}.${a.recommend ? ` The lead suggested ${esc(a.recommend)}.` : ''}</p>` : ''}${a.run ? `<div class="m-run"><b>${RAN[a.run.state] || a.run.state}, on this PC</b><pre class="m-cmd"><code>${esc(a.run.command)}</code></pre>${a.run.output ? fold(`o-${a.id}`, 'What it printed', `<pre class="m-cmd"><code>${esc(a.run.output)}</code></pre>`) : ''}</div>` : ''}
    ${a.thread.map(t => (t.from === 'owner' ? `<p class="said">${VERDICT[t.verdict] || 'You'}, ${when(t.at)}${t.text ? `: “${esc(t.text)}”` : ''}</p>` : `<p><b>${t.from === 'atelier' ? 'Atelier' : 'The lead'}, ${when(t.at)}:</b> ${esc(t.text)}</p>`)).join('')}
    ${toYou(a) ? `<a class="btn btn-primary" href="${inbox(toYou(a))}">${a.status === 'unread' ? 'Open it in the Inbox' : 'Answer it in the Inbox'}</a>` : a.status === 'withdrawn' ? '' : about(a.title)}`);
const approveBox = (h, t, more = '') => `<div class="warn">${I('alert')}<div style="display:grid;gap:var(--space-3);flex:1"><p><b>${h}</b> ${t}</p><div class="field"><label class="field-label" for="chq">Approve it in your own words</label><textarea class="input" id="chq" rows="2" aria-describedby="chq-e"></textarea><span class="field-error" id="chq-e" hidden>${I('alert')}Say in a few words what you approve, so the team knows what you read.</span></div><div class="acts"><button class="btn btn-primary" type="button" data-do="approve">Approve the charter</button>${more}</div></div></div>`;
let editing = false;
function docs(sub) {
  const key = sub || 'charter', all = docList(), [, title, state] = all.flatMap(g => g[1]).find(x => x[0] === key) || all[0][1][0];
  const review = (k, open, none) => { const r = p.reviews[k]; return `${r ? `<p class="sub">${r.merged ? 'In the project' : 'The newest version, not in the project yet'}, ${many(r.files, 'file')}.${r.open ? ` <a class="link" href="#/see/${k}">${open}</a>` : ''}</p>` : ''}<div class="md">${md(r?.doc) || `<p>${none}</p>`}</div>`; };
  const body = {
    charter: () => {
      const c = p.charter, words = charterText(), draft = !c && !bare(p.docs.charter) && !!words;
      if (!words && !editing) return '<p class="sub">The lead is writing it from your description. It comes to your Inbox, and you can change every word.</p><div class="acts"><button class="btn btn-secondary" type="button" data-do="edit">Write it yourself</button></div>';
      if (editing) return `<div class="field"><label class="field-label" for="ch">The charter, in your words</label><textarea class="input" id="ch" rows="18">${esc(words)}</textarea><span class="field-help">${draft ? 'This is the lead’s draft, not saved yet. Change anything that isn’t in your words.' : 'The team works from this. After a change you approve it again.'}</span></div><div class="acts"><button class="btn btn-primary" type="button" data-do="save">${draft ? 'Save the draft' : 'Save changes'}</button><button class="btn btn-secondary" type="button" data-do="edit">Cancel</button></div>`;
      const box = !c ? approveBox(draft ? 'The lead’s draft, waiting for you.' : 'Not approved yet.', 'The team starts from this once you approve it. Edit anything that isn’t in your words first.') : c.tampered ? approveBox('This changed after you approved it.', 'Read it, and approve it again if the change is yours.', '<button class="btn btn-secondary" type="button" data-say="Shows the two versions beside each other">See what changed</button>') : '';
      return `${box}<div class="md">${md(words)}</div>${c && !c.tampered && c.quote ? `<p class="said">You approved it with “${esc(c.quote)}”</p>` : ''}`;
    },
    rulings: () => `<p class="sub">Every agent follows these from its next step.</p><div class="field"><label class="field-label" for="rul">Add a ruling</label><textarea class="input" id="rul" rows="2" placeholder="For example: no pop-ups, edit in place"></textarea></div><div class="acts"><button class="btn btn-secondary" type="button" data-say="Added the ruling">Add it</button></div>${p.rulings.length ? `<ol class="rul">${[...p.rulings].reverse().map(r => { const d = /^\d{4}-\d\d-\d\d/.exec(r.note || '')?.[0], rest = String(r.note || '').slice(d ? 10 : 0).replace(/^\s*·\s*/, ''); return `<li><span>${esc(r.text)}${rest && rest !== 'you' ? `<small>${esc(rest)}</small>` : ''}</span><span class="num">${esc(r.n)}${d ? ` · ${day(d)}` : ''}</span></li>`; }).join('')}</ol>` : '<p class="p-empty"><b>No rulings yet</b><span>When you decide how something must always be, it is kept here.</span></p>'}`,
    questions: () => (p.asks.length ? `<p class="sub">Everything the lead asked or showed you, with what you said. New ones come to your Inbox.</p><label class="find"><span class="sr-only">Find a question</span>${I('search')}<input class="input" id="findq" type="search" placeholder="Find a question" autocomplete="off"></label>${[['Still open', p.asks.filter(isOpen)], ['Earlier', p.asks.filter(a => !isOpen(a))]].map(([h, l]) => (l.length ? `<section class="sec"><header><h3>${h}</h3></header><div class="rows">${l.map(askRow).join('')}</div></section>` : '')).join('')}` : '<p class="p-empty"><b>Nothing yet</b><span>When the lead asks you something, it comes to your Inbox, and your answer is kept here.</span></p>'),
    design: () => review('design', 'Open the clickable screens', 'Not drawn yet.'), contracts: () => review('contracts', 'Open them', 'Not written yet.'),
    team: () => `<p class="sub">Specialists write to each other directly. Nothing here decides anything; that goes through the lead.</p>${p.messages.length ? `<ol class="rul">${p.messages.map(m => `<li><span><b style="font-weight:var(--weight-medium)">${ROLE[m.fromRole] || cap(m.fromRole)} to ${(ROLE[m.to] || m.to).toLowerCase()}</b><br>${esc(m.text)}</span><span class="num">${when(m.at)}</span></li>`).join('')}</ol>` : '<p class="sub">No messages yet.</p>'}`,
  }[key] || (() => `<div class="md">${md(p.docs[key]) || '<p>Nothing here yet.</p>'}</div>`);
  const has = key === 'charter' ? !!charterText() : p.phase !== 'brief';
  return `<div class="docs" data-open="${sub ? 1 : 0}"><nav class="d-nav" aria-label="Documents">${all.map(([h, l]) => `<div><h2>${h}</h2>${l.map(([k, t, s, red]) => `<a href="${to('docs', k)}"${k === key ? ' aria-current="true"' : ''}><b>${t}</b>${s ? `<span class="s${red ? ' is-needs' : ''}">${esc(s)}</span>` : ''}${I('chevron-right')}</a>`).join('')}</div>`).join('')}</nav>
    <article class="read"><header><a class="back" href="${to('docs')}">${I('chevron-left')}All documents</a><div><h2 class="h">${title}</h2>${state && !p.charter?.tampered ? `<p class="sub">${esc(state)}</p>` : ''}</div>${has && !editing ? `<span class="acts">${key === 'charter' ? '<button class="btn btn-secondary btn-sm" type="button" data-do="edit">Edit</button>' : ''}${key === 'questions' ? '' : about(title)}</span>` : ''}</header>${body()}</article></div>`;
}

/* ── Settings: each line says what it is set to; tap to change it there ── */
const radio = (name, v, t, s, cur) => `<label class="choice is-two"><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span></label>`;
const OPT = {
  trust: [['strict', 'Strict', 'You approve every phase, and every task before it starts.'], ['standard', 'Standard', 'You approve the phases ticked above. Tasks start by themselves.'], ['loose', 'Loose', 'You approve the brief. The lead takes the rest and writes it down.']],
  autonomy: [['merge', 'Straight in, after review', 'Checked work goes into the project by itself.'], ['pr', 'You merge each one', 'It waits on GitHub as a draft pull request.'], ['branch', 'Stays on this PC', 'Nothing goes to GitHub.']],
  reporting: [['everything', 'Everything', 'Every event reaches you.'], ['daily', 'Once a day', 'One summary each day.'], ['exceptions', 'Only what matters', 'What needs you, and what went wrong.']],
  summaryStyle: [['plain', 'Plain words', 'What it means for the product.'], ['technical', 'Technical', 'Files, tests and changes in full.']],
};
const DOES = { strict: ': you approve each task', standard: ': tasks start by themselves', loose: ': you approve the brief only' };
const wordOf = (k, v) => OPT[k].find(o => o[0] === v)[1] + (DOES[v] || '');
const phaseWords = () => (p.ownerGates.length ? `You approve ${p.ownerGates.map(g => `the ${g}`).join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'The lead approves every phase');
const set = (key, name, value, inner, red) => `<details class="set" data-key="${key}" id="set-${key}"><summary><b>${name}</b><span class="v${red ? ' is-needs' : ''}" data-v="${key}">${value}</span>${I('chevron-down')}</summary><div class="in">${inner}</div></details>`;
const pick = (key, name) => set(key, name, wordOf(key, p[key]), `<div class="choices" role="radiogroup" aria-label="${name}">${OPT[key].map(o => radio(key, ...o, p[key])).join('')}</div>${p.suggestion?.dial === key ? `<p>${p.suggestion.ready ? `<b>The team has earned ${wordOf(key, p.suggestion.to).split(':')[0]}.</b>` : `Next to earn: ${wordOf(key, p.suggestion.to).split(':')[0]}.`} ${esc(p.suggestion.why.replace(/^(\d+)\/(\d+) approvals and (\d+) overrule\(s\) \(max (\d+)\).*/, (_, a, b, c, d) => `${a} of ${b} approvals from you so far, ${c === '0' ? 'none' : c} overruled (at most ${d}).`))}</p>` : ''}`);
const selectOf = (id, label, list, cur, help) => `<div class="field"><label class="field-label" for="${id}">${label}</label><span class="act-select"><select class="input" id="${id}" data-set="${id}">${list.map(v => `<option${v === cur ? ' selected' : ''}>${v}</option>`).join('')}</select>${I('chevron-down')}</span><span class="field-help">${help}</span></div>`;
const dollars = (id, name, v, help) => set(id, name, `${money(v)}`, `<div class="field"><label class="field-label" for="in-${id}">${name}</label><span class="f-unit is-pre"><i>$</i><input class="input" id="in-${id}" inputmode="decimal" value="${v}" data-set="${id}" aria-describedby="h-${id}"></span><span class="field-help" id="h-${id}">${help}</span></div>`);
function settings() {
  const N = p.metrics, l = p.lead.running;
  return `<div class="sets2">
    <section class="sec"><h2>What you approve</h2><div>${set('gates', 'Phases', phaseWords(), `<div class="f-checks">${['brief', 'spec', 'design', 'contracts'].map(g => `<label class="f-check"><input type="checkbox" name="gate" value="${g}"${p.ownerGates.includes(g) ? ' checked' : ''}><span>${cap(g)}</span></label>`).join('')}</div><p>The lead approves the rest and writes it down. Your charter is always yours.</p>`)}${pick('trust', 'How much the lead may do alone')}</div></section>
    <section class="sec"><h2>Money</h2><div>${dollars('day', 'Limit for a day', p.budget.day, `For the whole team, the lead included. ${money(S.spentToday)} spent today. It starts again at midnight.`)}${dollars('task', 'Limit for a task', p.budget.task, 'At the limit the lead decides whether to give it more.')}</div></section>
    <section class="sec"><h2>How work reaches you</h2><div>${pick('autonomy', 'Finished work')}${pick('reporting', 'Reports')}${pick('summaryStyle', 'Written in')}</div></section>
    <section class="sec"><h2>The team</h2><div>${set('model', 'The lead’s model', 'Opus 5.6', selectOf('model', 'The lead’s model', ['Opus 5.6', 'Sonnet', 'Fable'], 'Opus 5.6', 'It changes the next time the lead starts.'))}${set('parallel', 'Tasks at once', p.parallel ? `Up to ${p.parallel}` : 'Up to 3, as in every project', selectOf('parallel', 'Tasks at once', ['Up to 3, as in every project', ...[1, 2, 3, 4, 5, 6].map(n => `Up to ${n}`)], p.parallel ? `Up to ${p.parallel}` : 'Up to 3, as in every project', 'Your PC runs at most 9 in all projects together. A lower number never stops running tasks.'))}
      ${set('team', 'Who is on it', `${p.roster.length} roles`, `<table class="s-team"><thead><tr><th scope="col">Role</th><th scope="col">Files it owns</th><th scope="col">Model</th></tr></thead><tbody>${p.roster.map(r => `<tr><th scope="row">${ROLE[r.role] || cap(r.role)}${p.team.agents.some(a => a.role === r.role && a.state === 'working') ? ` ${dot('active')}<span class="sr-only">, working</span>` : ''}</th><td>${r.owns.length ? esc(r.owns.join(', ')) : 'Reads everything, writes nothing'}</td><td>${r.model ? cap(r.model) : 'Set per task'}</td></tr>`).join('')}</tbody></table>`)}</div></section>
    <section class="sec"><h2>About this project</h2><div>${set('numbers', 'Numbers and folder', N.approvals ? `${N.approvals} approvals, ${N.overrules} overruled` : 'Nothing to count yet', `<dl class="p-dl"><dt>Your approvals</dt><dd class="num">${N.approvals}</dd><dt>Overruled by you</dt><dd class="num">${N.overrules || 'Never yet'}</dd><dt>The auditor was right</dt><dd class="num">${p.hit.judged ? `${p.hit.confirmed} of ${p.hit.judged} times` : 'No findings yet'}</dd><dt>All the tests</dt><dd><code>${esc(p.suite || 'Not set yet')}</code></dd><dt>Folder</dt><dd style="overflow-wrap:anywhere"><code>${esc(p.repo)}</code></dd></dl>`)}
      ${set('github', 'GitHub', p.autonomy === 'branch' ? 'Not used' : p.github.problem ? 'Not getting through' : 'Connected', p.autonomy === 'branch' ? '<p>Finished work stays on this PC, as you chose under Finished work.</p>' : p.github.problem ? `<p>${cap(p.github.problem)}. Work is safe on this PC until you sign in again.</p><a class="btn btn-secondary" href="#/inbox/github">See how to fix it</a>` : '<p>Finished work is copied to GitHub.</p>', p.autonomy !== 'branch' && !!p.github.problem)}
      ${set('close', 'Close the project', 'When you’re done with it', `<p>The lead stops, nothing more goes to GitHub, and it leaves your Inbox, the sidebar and the Office. Its history stays, and you can reopen it any time.</p><button class="btn btn-secondary" type="button" data-say="Closed ${A}">Close ${A}</button>`)}</div></section>
    <p class="sub">${l ? 'To restart or stop the lead, use the Lead menu at the top of any page here. ' : ''}<a class="link" href="#/settings">Settings for every project</a></p></div>`;
}

/* ── The map: the page the owner asked for, as it is, inside the project ── */
function maps() {
  const m = JSON.parse(JSON.stringify(MAPS[0])), t = Date.now(), at0 = h => t - h * 36e5;
  if (ST === 'quiet' || ST === 'off') m.works.forEach((w, i) => { if (w.states.at(-1)[1] !== 'done') w.states.push([at0(8 + i), 'done', '']); });
  if (ST === 'wrong') { m.works.find(w => w.id === 'bb22').states.push([at0(1), 'stuck', 'check']); m.works.find(w => w.id === 'jj10').states.push([at0(0.4), 'waiting', 'queued']); }
  if (ST === 'review' || ST === 'proposed') m.works.forEach((w, i) => { if (!['done', 'waiting'].includes(w.states.at(-1)[1])) w.states.push([at0(2 + i), ST === 'review' ? 'done' : 'waiting', ST === 'review' ? '' : 'queued']); });
  if (ST === 'rare') for (const id of ['aa11', 'bb22', 'cc33', 'ff66', 'jj10']) m.works.find(w => w.id === id).states.push([at0(0.3), 'waiting', 'lead']);
  if (ST === 'new' || ST === 'draft') Object.assign(m, { parts: [], works: [], links: [], areas: [], tooling: [] });
  if (ST === 'offline') m.stale = true;
  return [m];
}
let frame = null, frameFor = '';
function mapTab(sub) {
  const box = $('.hf-body');
  if (!frame || frameFor !== ST) { frame?.remove(); frame = document.createElement('iframe'); frame.className = 'mapf'; frame.title = 'The map of Greengate'; frameFor = ST; frame.srcdoc = MAPDOC.replace('/*MAPS*/', () => JSON.stringify(maps()).replace(/</g, '\\u003c')).replace('data-theme="dark"', `data-theme="${document.documentElement.dataset.theme}"`); }
  frame.dataset.enter = sub || ''; box.replaceChildren(frame);
}
addEventListener('message', e => { if (!frame || e.source !== frame.contentWindow) return; if (e.data?.map) frame.contentWindow.postMessage({ theme: document.documentElement.dataset.theme, enter: frame.dataset.enter }, '*'); if ('talk' in (e.data || {})) openTalk(e.data.talk || 'The map', e.data.words); });

/* ── The page around it, as it is today ── */
function chrome() {
  const others = [['birdsong', 1], ['lantern', 0]], n = own.length, red = S.needsNow, box = `<span class="count${red ? ' is-needs' : ''}">${n || ''}</span>`;
  const mark = s => `<svg class="lg" width="${s}" height="${s}" viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 22V11.5a7.5 7.5 0 0 1 15 0V22z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M16 4v18" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M7 24.5h17l5 6.5H12z" style="fill:var(--brand-accent)"/></svg>`, lock = `<span class="lockup">${mark(20)}<span class="wm">Atelier</span></span>`;
  $('.hf-side').innerHTML = `<a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${lock}</a><nav class="nav" aria-label="Places"><a class="nav-item" href="#/inbox">${I('inbox')}Inbox${box}</a><a class="nav-item" href="#/office">${I('office')}Office<span class="count is-active">${S.working + 1} working</span></a><a class="nav-item" href="#/activity">${I('activity')}Activity</a><a class="nav-item" href="#/effectiveness">${I('outcome')}Effectiveness</a></nav>
    <nav class="nav" aria-label="Projects"><a class="nav-item" href="#/projects">${I('projects')}Projects</a><a class="nav-item" href="${to('overview')}" aria-current="page">${dot(p.lead.running ? 'active' : '')}${A}${box}</a>${others.map(([a, on]) => `<a class="nav-item" href="#/p/${a}/overview">${dot(on ? 'active' : '')}${a}</a>`).join('')}<a class="nav-item" href="#/new">${I('plus')}New project</a></nav>
    <div class="sidebar-foot"><div class="meter"><div class="meter-head"><span>Claude plan</span></div><span class="meter-foot">46% of the week used</span><div class="meter-track" role="img" aria-label="46% of the week used"><i style="--value:46%"></i></div></div><div class="meter"><div class="meter-head"><span>Spent today</span><b class="num">${money(S.spentToday + 4)}</b></div><span class="meter-foot">${S.atLimit ? `${A} is at its daily limit` : 'Every project within its budget'}</span></div><a class="nav-item" href="#/settings" style="margin:0 calc(-1 * var(--space-2))">${I('settings')}Settings</a></div>`;
  $('.hf-rail').innerHTML = `<a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${mark(22)}</a><a href="#/inbox" aria-label="Inbox, ${n} waiting">${I('inbox')}${n ? `<span class="rc${red ? ' is-needs' : ''}">${n}</span>` : ''}</a><a href="#/office" aria-label="Office">${I('office')}</a><a href="#/activity" aria-label="Activity">${I('activity')}</a><a href="#/effectiveness" aria-label="Effectiveness">${I('outcome')}</a><hr><a href="#/projects" aria-label="Projects">${I('projects')}</a><a href="${to('overview')}" aria-label="${A}" aria-current="page"><span class="ini">gr</span>${dot(p.lead.running ? 'active' : '')}</a><a href="#/new" aria-label="New project">${I('plus')}</a><a class="push" href="#/settings" aria-label="Settings">${I('settings')}</a>`;
  $('.hf-top').innerHTML = `<a class="brand" href="#/inbox" aria-label="Atelier, Inbox">${lock}</a><a class="spend" href="#/settings"><span class="spend-l">Today, all projects<b class="num">${money(S.spentToday + 4)}</b></span><span class="spend-p num">Plan used: week 46%</span></a><a class="gear" href="#/settings" aria-label="Settings for every project">${I('settings')}</a>`;
  $('.hf-tabs').innerHTML = `<a href="#/inbox">${I('inbox')}Inbox${n ? `<span class="badge-n${red ? '' : ' is-quiet'}">${n}</span>` : ''}</a><a href="#/office">${I('office')}Office</a><button type="button" class="tk-tab" data-talk="">${I('talk')}Talk</button><a href="#/projects" aria-current="page">${I('projects')}Projects</a><a href="#/activity">${I('activity')}Activity</a>`;
}
const head = () => `<header class="hf-head"><a class="back" href="#/projects" aria-label="All projects">${I('chevron-left')}<span>Projects</span></a><h1>${A}</h1>
  ${p.lead.running ? '' : `<div class="p-menu"><button class="btn btn-primary btn-sm" type="button" data-say="Starting the lead for ${A} on your PC">${I('play')}Start the lead</button></div>`}
  <div class="p-menu"${p.lead.running ? '' : ' hidden'}><button class="btn btn-secondary btn-sm lead-b" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="lead-menu" data-do="menu">${dot('active')}Lead on${I('chevron-down')}</button>
    <div class="p-pop" id="lead-menu" hidden><button type="button" data-say="Restarting the lead for ${A}">${I('refresh')}<span>Restart the lead<small>It picks up where it left off</small></span></button><button type="button" data-do="stop">${I('x')}<span>Stop the lead…<small>Running tasks finish first</small></span></button><p style="margin:0;padding:var(--space-2) var(--space-2-5);color:var(--text-2);font-size:var(--text-xs);line-height:var(--leading-xs)">In the Claude app it is called “${A} lead”.</p></div></div>
  ${p.github.problem && p.autonomy !== 'branch' ? `<a class="p-gh" href="#/inbox/github">${I('blocked')}<span>Not on GitHub</span></a>` : ''}
  <span class="end">${ST === 'offline' ? `<span class="hf-live is-late" role="status">${I('refresh')}Last updated ${hhmm(Date.now() - 4e5)} · Retrying</span>` : ''}<button type="button" class="btn btn-secondary btn-sm tk-open" data-talk="">${I('talk')}Talk</button></span></header>`;
const DOT = { overview: () => S.needsNow, outcomes: () => p.findings.some(f => f.status === 'open'), docs: () => p.charter?.tampered || (!p.charter && charterText()) || p.asks.some(a => toYou(a)?.needs), tasks: () => p.tasks.some(t => ['asked', 'screen'].includes(stateOf(t))) }, NUM = { tasks: () => S.tasksOpen, outcomes: () => (S.outcomes.of ? `${S.outcomes.met}/${S.outcomes.of}` : '') };
const tabs = () => `<nav class="tabs p-tabs" aria-label="${A}">${TABS.map(([k, t]) => { const red = ST !== 'loading' && DOT[k]?.(), n = ST !== 'loading' && NUM[k]?.(); return `<a class="tab" href="${to(k)}"${at.tab === k || (k === 'overview' && at.tab === 'activity') ? ' aria-current="page"' : ''}>${t}${n ? `<span class="count num">${n}</span>` : ''}${red ? `${dot('needs')}<span class="sr-only">, needs you</span>` : ''}</a>`; }).join('')}</nav>`;
const sk = (w, h) => `<span class="skeleton" style="width:${w};height:${h}px"></span>`;
const loading = () => `<div class="pp pp-one" aria-busy="true" aria-label="Loading ${A}"><div class="sec">${sk('60%', 34)}${sk('40%', 18)}</div><div class="sec">${[1, 2, 3, 4].map(() => sk('100%', 56)).join('')}</div></div>`;

/* ── What changes, in plain words: also the list in changes.md ── */
const CHANGES = [
  ['Would go', 'Only if you agree. What each one told you is still somewhere else.', [
    ['The line of figures on Overview', 'Every number in it is also in the tab, the list or the money line beside it.'],
    ['The Claude plan meter on each project', 'It is about all projects. It stays in the sidebar, at the top on the phone, and in Settings for every project.'],
    ['The team list on Overview', 'The Office and the map show who is working. The roles are in Settings.'],
    ['“Updated just now”', 'It stays silent while all is well. It speaks up when your PC can’t be reached.'],
    ['The five-step bar on each task card', 'Now one word: working, being checked, stuck. The task’s own page keeps the steps.'],
    ['“Grouped by status; empty groups are hidden”', 'It explained the page instead of the work.'],
    ['The project picker on a project’s Activity', 'You are already in the project. The big Activity page keeps it, and the count of events too.'],
    ['The list of sections beside Settings', 'The page is now short enough to see at a glance.']]],
  ['Comes together', '', [
    ['Messages goes into Docs', 'As “Questions and answers”. New ones already come to your Inbox, and you write to the lead with Talk.'],
    ['Audits goes into Outcomes', 'Both answer one question: is it really right? What needs your call is open there.'],
    ['The checklist and “In progress”', 'One list, This round. Each line says what is happening to it now. Every other open task stands under it: anything stuck or working by name, and with many, the calm ones as a count that opens Tasks.'],
    ['“Now” and “Needs you”', 'One sentence, with what waits right under it. It was said three times.'],
    ['The lead’s state and its menu', 'One button at the top of every page.'],
    ['Twelve groups of tasks', 'Four: Stuck, Now, Next, Finished.']]],
  ['Folds away', 'One tap opens it, in the same place.', [
    ['Money', 'One line on Overview. It opens by itself when the limit is reached.'],
    ['Lines you accepted, moved or dropped', 'Under “Show the 2 you accepted…”, below the round. Only lines still in the round count in “2 of 9 accepted”. Today a moved line still counts.'],
    ['What kind of message it was', 'Its line says how it stands now, such as “Waiting for the lead”. Open it to see whether it was a question, an approval or news.'],
    ['Older finished tasks', 'The latest five show. The rest come with Show older, or the new find box.'],
    ['Settings', 'Each shows what it is set to. Tap one to change it there.'],
    ['Settled findings, past audits, how audits work', 'At the bottom of Outcomes.'],
    ['Codes such as AC-4', 'Inside the outcome, for when you talk with the team.']]],
  ['Moves', '', [
    ['How it runs', 'From Overview to Settings, where you change it.'],
    ['Activity', 'From a tab to “Everything that happened” on Overview. The tabs stay on screen now.'],
    ['GitHub', 'Its state is in Settings. A problem still shows at the top.'],
    ['The phases', 'They show until building starts, then they have done their job.']]],
  ['New', '', [
    ['Map', 'The broad view you asked for has its own tab, and a small one sits on Overview.'],
    ['Each task says its place', 'Tap it to see it on the map.'],
    ['“Gone quiet” looks different from working', 'The window goes dark but keeps a lilac edge, and moves up the list. Today it stays lit.'],
    ['A problem loses its red once it is over', 'Today a past one stays red among the things that happened.'],
    ['Find a task or a question', 'By its words.']]],
];
const changes = () => `<div class="chg"><section><h2>What changes</h2><p class="sub">Eight tabs become six. Nothing you use is lost.</p></section>${CHANGES.map(([h, s, l]) => `<section><h2>${h}</h2>${s ? `<p class="sub">${s}</p>` : ''}<ul>${l.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join('')}</ul></section>`).join('')}</div>`;
const WAS = { overview: ['overview'], map: [], tasks: ['tasks'], outcomes: ['outcomes', 'audits'], docs: ['docs', 'messages'], settings: ['settings'], activity: ['activity'] };
const today = () => { const w = innerWidth < 768 ? 390 : 1440, l = WAS[at.tab].filter(t => BEFORE[`${t}-${w}`]); return l.length ? `<div class="was">${l.map(t => `<figure><figcaption>${cap(t)}, as it is today, with the same made-up project</figcaption><img src="${BEFORE[`${t}-${w}`]}" alt="Today’s ${cap(t)} page"></figure>`).join('')}</div>` : `<p class="p-empty"><b>There is no ${cap(at.tab)} page today</b><span>${at.tab === 'map' ? 'You said you don’t see it anywhere. It becomes a tab.' : 'Its picture isn’t in this copy.'}</span></p>`; };

/* ── Drawing ── */
const frameBar = () => `<div class="demo" role="region" aria-label="About this sample"><span class="note">A sample with made-up data</span><label class="sr-only" for="st">What to show</label><select id="st">${Object.entries(STATES).map(([k, t]) => `<option value="${k}"${k === ST ? ' selected' : ''}>${t}</option>`).join('')}</select>
  <span class="seg">${[['tidy', 'Tidied'], ['was', 'Today'], ['list', 'What changes']].map(([k, t]) => `<button type="button" data-view="${k}" aria-pressed="${view === k}">${t}</button>`).join('')}</span><button type="button" data-do="theme">${document.documentElement.dataset.theme === 'dark' ? 'Light' : 'Dark'}</button></div>`;
if (Q.get('theme') === 'light') document.documentElement.dataset.theme = 'light';
if (matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.dataset.motion = 'reduce';
if (Q.has('shot')) document.documentElement.classList.add('is-shot');
document.body.insertAdjacentHTML('beforeend', `<div id="demo"></div><div class="hf"><aside class="hf-side sidebar"></aside><nav class="hf-rail" aria-label="Places"></nav><div class="hf-top"></div><main class="hf-main"><div class="project"></div></main><aside class="tk" hidden></aside><nav class="hf-tabs tabbar" aria-label="Places"></nav></div><div class="toasts"></div>
  <dialog class="p-dialog" aria-labelledby="dlg-t"></dialog>`);
function draw({ keep = false } = {}) {
  const open = keep ? $$('.project details[data-key]').map(d => [d.dataset.key, d.open]) : [];
  $('#demo').innerHTML = Q.has('bare') ? '' : frameBar();
  chrome();
  const body = view === 'list' ? changes() : view === 'was' ? today() : ST === 'loading' ? loading() : ({ overview, tasks, outcomes, activity, settings }[at.tab] || (() => (at.tab === 'docs' ? docs(at.sub) : '')))();
  const P = $('.project'); P.dataset.tab = view === 'tidy' && ST !== 'loading' ? at.tab : '';
  P.innerHTML = `${head()}${tabs()}<div class="hf-body${ST === 'offline' ? ' is-stale' : ''}${keep ? ' is-still' : ''}">${body}</div>`;
  if (P.dataset.tab === 'map') mapTab(at.sub);
  for (const [k, o] of open) { const d = $(`.project details[data-key="${CSS.escape(k)}"]`); if (d) d.open = o; }
  document.title = `${TABS.find(t => t[0] === at.tab)?.[1] || 'Activity'} · ${A} · Atelier`;
}
function go(hash, { focus = true } = {}) {
  const [path, q] = hash.split('?'), [, kind, a, tab, sub] = path.split('/');
  let next = null;
  if (kind === 'p' && a === A) next = OLD[tab] ? { tab: OLD[tab][0], sub: OLD[tab][1] || '' } : { tab: [...TABS.map(t => t[0]), 'activity'].includes(tab) ? tab : 'overview', sub: sub || '' };
  else if (['activity', 'settings'].includes(kind) && new URLSearchParams(q).get('p') === A) next = { tab: kind, sub: '' };
  if (!next) return toast(`In Atelier this opens ${{ inbox: 'your Inbox, at this item', t: 'the task’s page', office: 'the Office', projects: 'all your projects', new: 'New project', settings: 'the settings for every project', activity: 'the big Activity page', effectiveness: 'How well it’s working', see: 'the clickable screens' }[kind] || 'that project'}.`);
  const same = next.tab === at.tab; at = next; view = 'tidy'; editing = false; if (!same) { shown = 5; find = ''; }
  try { if (location.hash !== hash) history.pushState(null, '', hash); } catch { /* a page inside the Inbox has no address of its own */ }
  draw();
  scrollTo(0, 0);
  if (at.tab === 'settings' && at.sub) { const s = $(`#set-${at.sub}`); if (s) { s.open = true; s.scrollIntoView({ block: 'center' }); $('summary', s).focus({ preventScroll: true }); } }
  else if (at.sub === 'audits') { $('#audits').scrollIntoView(); $('#audits').focus({ preventScroll: true }); }
  else if (focus) { const t = at.tab === 'docs' && at.sub ? $('.read .h') : $('.p-tabs [aria-current]'); if (t) { if (t.tagName !== 'A') t.tabIndex = -1; t.focus({ preventScroll: true }); } }
}
function toast(words, undo) {
  $('.toasts').innerHTML = `<div class="toast toast-success" role="status">${I('check')}<span class="toast-text">${esc(words)}</span>${undo ? '<button class="toast-action" type="button">Undo</button>' : ''}</div>`;
  if (undo) $('.toast-action').onclick = () => { undo(); $('.toasts').innerHTML = ''; };
  clearTimeout(toast.t); toast.t = setTimeout(() => { $('.toasts').innerHTML = ''; }, 6000);
}
function ask(title, words, yes, done, red) {
  const d = $('dialog'), back = document.activeElement; d.innerHTML = `<h2 id="dlg-t">${title}</h2><p>${words}</p><div class="p-dialog-act"><button class="btn btn-secondary" type="button" autofocus>Not now</button><button class="btn ${red ? 'btn-danger' : 'btn-primary'}" type="button">${yes}</button></div>`;
  const [no, ok2] = $$('button', d); no.onclick = () => d.close(); ok2.onclick = () => { d.close(); toast(done); }; d.onclose = () => back?.isConnected && back.focus(); d.showModal();
}
let talkFrom = null;
function openTalk(what = '', words = '') {
  const t = $('.tk'), small = innerWidth < 768; talkFrom = document.activeElement; talking = what || 'on';
  $('.hf').dataset.talk = small ? 'screen' : 'panel'; t.hidden = false; t.classList.add('is-in'); t.setAttribute('role', 'dialog'); t.setAttribute('aria-label', `Talk with the ${A} lead`);
  t.innerHTML = `<div class="tk-head"><button class="tk-ib tk-back" type="button" aria-label="Back to the page" data-do="untalk">${I('chevron-left')}</button><div class="tk-who" style="display:flex;min-height:44px;align-items:center;gap:var(--space-2-5);padding:0 var(--space-2)">${win('active')}<span><span class="n"><span>${A} lead</span></span><span class="s is-active">Planning the next line</span></span></div><span class="end"><button class="tk-ib tk-x" type="button" aria-label="Close the talk" data-do="untalk">${I('x')}</button></span></div>
    <div style="flex:1;padding:var(--space-4);overflow:auto;color:var(--text-2)">${what ? `<p>About: <b style="color:var(--text)">${esc(what)}</b></p>` : '<p>The conversation shows here, as it does today.</p>'}</div>
    <div class="tk-foot"><div class="tk-box"><span></span><textarea rows="1" aria-label="Write to the lead" placeholder="Write to the lead">${esc(words)}</textarea><span></span><button class="tk-ib tk-send" type="button" aria-label="Send" data-say="Sent to the lead">${I('send')}</button></div></div>`;
  $('textarea', t).focus();
}
function untalk() { const t = $('.tk'); t.hidden = true; t.innerHTML = ''; delete $('.hf').dataset.talk; talking = ''; if (talkFrom?.isConnected) talkFrom.focus(); }
const menu = on => { const b = $('[data-do="menu"]'), m = $('#lead-menu'); if (!m) return; m.hidden = !on; b.setAttribute('aria-expanded', String(on)); if (on) $('button', m).focus(); };

document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/"]'), b = e.target.closest('button'), pop = $('#lead-menu');
  if (pop && !pop.hidden && !e.target.closest('.p-menu')) menu(false);
  if (a) { e.preventDefault(); return go(a.getAttribute('href')); }
  if (!b) return;
  if (b.dataset.view) { view = b.dataset.view; draw(); scrollTo(0, 0); return $(`[data-view="${view}"]`).focus(); }
  if ('talk' in b.dataset) return openTalk(b.dataset.talk);
  if (b.dataset.say) { menu(false); return toast(b.dataset.say); }
  const again = sel => { draw({ keep: true }); $(sel)?.focus({ preventScroll: true }); };
  ({ menu: () => menu(pop.hidden), only: () => { onlyBad = !onlyBad; again('[data-do="only"]'); }, untalk,
    older: () => { const n = shown; shown += 20; again('x'); $$('#tasks .sec:last-of-type .hit')[n]?.focus({ preventScroll: true }); }, edit: () => { editing = !editing; again(editing ? '#ch' : '[data-do="edit"]'); }, save: () => { editing = false; again('[data-do="edit"]'); toast(`Saved the charter. Approve it${p.charter ? ' again' : ''} when you’re done.`); },
    approve: () => { const f = $('#chq'), empty = !f.value.trim(); $('#chq-e').hidden = !empty; if (empty) { f.setAttribute('aria-invalid', 'true'); return f.focus(); } f.removeAttribute('aria-invalid'); toast('Approved the charter'); },
    theme: () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; b.textContent = r.dataset.theme === 'dark' ? 'Light' : 'Dark'; frame?.contentWindow?.postMessage({ theme: r.dataset.theme }, '*'); },
    stop: () => { menu(false); $('[data-do="menu"]').focus(); ask(`Stop the lead for ${A}?`, 'Nothing new starts until you start it again. Running tasks finish the try they are on.', 'Stop the lead', `Stopped the lead for ${A}`, true); },
    audit: () => ask(`Run an audit of ${A} now?`, 'Independent checkers compare what is built with your charter, outcomes and spec. It costs from today’s limit. What only you can decide comes to your Inbox.', 'Run the audit', 'The audit has started') }[b.dataset.do] || (() => {}))();
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if ($('#lead-menu') && !$('#lead-menu').hidden) { menu(false); $('[data-do="menu"]').focus(); } else if (talking && !$('dialog').open) untalk(); });
document.addEventListener('input', e => { if (e.target.id === 'findq') { const q = e.target.value.trim().toLowerCase(); return $$('.read .open').forEach(d => { d.style.display = d.textContent.toLowerCase().includes(q) ? '' : 'none'; }); } if (e.target.id !== 'find') return; find = e.target.value.trim(); const n = document.createElement('div'); n.innerHTML = tasks(); $('#tasks').replaceWith($('#tasks', n)); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'st') { ST = t.value; shown = 5; find = ''; load(); draw(); return $('#st').focus(); }
  const v = k => $(`[data-v="${k}"]`), show = (k, words, back) => { const was = v(k).textContent; v(k).textContent = words; toast('Saved', () => { v(k).textContent = was; back(); }); };
  if (t.name === 'gate') { const was = [...p.ownerGates]; p.ownerGates = $$('[name="gate"]:checked').map(x => x.value); return show('gates', phaseWords(), () => { p.ownerGates = was; $$('[name="gate"]').forEach(x => { x.checked = was.includes(x.value); }); }); }
  if (OPT[t.name]) { const was = p[t.name]; p[t.name] = t.value; return show(t.name, wordOf(t.name, t.value), () => { p[t.name] = was; $(`[name="${t.name}"][value="${was}"]`).checked = true; }); }
  if (t.dataset.set) { const was = v(t.dataset.set).textContent, num = /^(day|task)$/.test(t.dataset.set), h = num && $(`#h-${t.dataset.set}`);
    if (num && !(Number(t.value) > 0)) { h.dataset.help ||= h.textContent; t.setAttribute('aria-invalid', 'true'); h.className = 'field-error'; h.setAttribute('role', 'alert'); h.innerHTML = `${I('alert')}<span>Write an amount above 0, for example 50.</span>`; return; }
    t.removeAttribute('aria-invalid'); if (h?.dataset.help) { h.className = 'field-help'; h.removeAttribute('role'); h.textContent = h.dataset.help; }
 show(t.dataset.set, num ? money(t.value) : t.value, () => { t.value = num ? was.slice(1) : was; }); }
});
addEventListener('popstate', () => go(location.hash || to('overview')));
load(); draw(); if (location.hash.startsWith('#/')) go(location.hash, { focus: false });
if (['was', 'list'].includes(Q.get('view'))) { view = Q.get('view'); draw(); }
