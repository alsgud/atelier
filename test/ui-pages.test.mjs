// The six tabs every project page has (Overview, Map, Tasks, Outcomes, Docs, Settings; atelier/design/pages/README.md,
// accepted by the owner), run as the page runs them: the whole of dashboard/app.js on a stand-in page, over the design's
// own made-up project (sample.js) in each of its states. Covers what the design promises and a later change could lose:
// the tabs and their red dots, yesterday's addresses, one task on several lines of the round, the round high on Overview
// and without dates, and that no open task ever goes missing from Overview, over 1,500 random mixes. The tests under "the
// server" draw what the server itself answers from a throwaway home: made-up answers once hid that a review gone quiet
// was called built, and that an audit said its count twice. The real browser run is in the task's evidence.
//   node --test test/ui-pages.test.mjs        (APP_JS=<file> runs it on another app.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SRC = process.env.APP_JS ? fs.readFileSync(process.env.APP_JS, 'utf8').replace(/\r\n/g, '\n') : read('dashboard/app.js');
// The stand-in page is ui-drawn-version's: one small browser for both files, kept there. Two things of an element and one
// of the window that these pages use, and it doesn't have yet, are added here.
const theirs = read('test/ui-drawn-version.test.mjs');
const open = Function('vm', 'assert', 'SHELL', 'APP', `${theirs.slice(theirs.indexOf('const VOID ='), theirs.indexOf('const SUMMARY ='))
  .replace('focus() {', 'replaceChildren(...n) { this.childNodes.forEach(x => { x.parentNode = null; }); this.childNodes = []; this.put(n); } toggleAttribute(k, on = !(k in this.attrs)) { if (on) this.attrs[k] = ""; else delete this.attrs[k]; return on; } focus() {')
  .replace('URLSearchParams, URL,', 'URLSearchParams, URL, AbortController,')}; return open;`)(
  vm, assert, /<body[^>]*>([\s\S]*?)<script/.exec(read('dashboard/index.html'))[1], new vm.Script(SRC, { filename: 'app.js' }));
const SAMPLE = Function(`${read('atelier/design/pages/sample.js').replace(/^if \(typeof module.*$/m, '')}; return SAMPLE;`)();

// One state of the made-up project, as the server would send it: with the map's subjects, unless it has no map.
const PARTS = [['front', 'The shop'], ['basket', 'Orders'], ['fill', 'Filling the boxes'], ['money', 'Payments'], ['stock', 'The cold room'], ['route', 'Delivery routes']].map(([id, name]) => ({ id, name }));
function made(state, change) {
  const d = SAMPLE.build(state === 'off' ? 'quiet' : state), p = d.project;
  p.map = { parts: p.phase === 'brief' ? [] : PARTS };
  if (state === 'off') { d.overview.summary.projects.greengate.lead = false; p.lead = { running: false }; p.team.agents = []; d.overview.projects[0].lead = p.lead; d.overview.projects[0].team = p.team; }
  change?.(p, d);
  return d;
}
async function page(tab, state = 'busy', change) {
  const d = made(state, change);
  const p = open(tab.startsWith('#') ? tab : `#/p/greengate/${tab}`, async url =>
    url.startsWith('/api/overview') ? [200, { ...d.overview, version: 'x' }] : url.startsWith('/api/project/') ? [200, d.project] : url.startsWith('/api/activity') ? [200, d.activity] : [404, {}]);
  await p.pass(200);
  return Object.assign(p, { d, html: () => p.$('#view').innerHTML, words: (s = '#view') => p.text(s).replace(/\s+/g, ' ').trim() });
}
const STATES = ['busy', 'quiet', 'wrong', 'off', 'new', 'draft', 'proposed', 'review', 'crowded', 'nolist', 'rare'];
const TABS = ['Overview', 'Map', 'Tasks', 'Outcomes', 'Docs', 'Settings'];

// ---------- the tabs ----------
test('every page of a project has the same six tabs, in the same order, with where you are marked', async () => {
  for (const [at, now] of [['overview', 'Overview'], ['tasks', 'Tasks'], ['outcomes', 'Outcomes'], ['docs', 'Docs'], ['docs/rulings', 'Docs'], ['settings', 'Settings'], ['activity', 'Overview']]) {
    const p = await page(at), tabs = p.doc.querySelectorAll('.p-tabs .tab');
    assert.deepEqual(tabs.map(t => t.childNodes[0].textContent), TABS, at);
    assert.deepEqual(tabs.filter(t => t.getAttribute('aria-current')).map(t => t.childNodes[0].textContent), [now], at);
    assert.deepEqual(tabs.map(t => t.getAttribute('href')), TABS.map(t => `#/p/greengate/${t.toLowerCase()}`), at);
  }
});

test('every tab draws in every state, without a broken word', async () => {
  for (const state of STATES) for (const tab of ['overview', 'tasks', 'outcomes', 'docs', 'docs/charter', 'docs/questions', 'docs/team', 'docs/ledger', 'settings', 'activity']) {
    const p = await page(tab, state), said = p.words('#view .hf-body');
    assert.ok(said.length > 40, `${state} ${tab} says something`);
    assert.doesNotMatch(p.html(), /undefined|\[object|NaN|Invalid Date|didn’t load/, `${state} ${tab}`);
  }
});

test('a tab has a red dot only while something behind it needs the owner', async () => {
  const red = async (state, change) => (await page('overview', state, change)).doc.querySelectorAll('.p-tabs .tab').filter(t => t.querySelector('.dot-needs')).map(t => t.childNodes[0].textContent);
  assert.deepEqual(await red('quiet', (p, d) => { p.findings = []; d.overview.queue = []; d.overview.summary.projects.greengate.needsNow = 0; }), []);
  assert.deepEqual(await red('draft'), ['Overview', 'Docs'], 'a charter to approve');
  assert.ok((await red('rare')).includes('Tasks'), 'a task asked something');
  assert.ok((await red('busy', p => { p.findings = [{ id: 'F-1', status: 'open', claim: 'x', severity: 'low' }]; })).includes('Outcomes'), 'a finding to decide');
  const p = await page('overview', 'draft');
  assert.match(p.words('.p-tabs'), /needs you/, 'said in words too');
});

test('yesterday’s addresses open the page the thing moved to', async () => {
  const P = '#/p/greengate';
  for (const [old, now, sees] of [
    [`${P}/messages`, `${P}/docs/questions`, '.d-nav'], [`${P}/audits`, `${P}/outcomes/audits`, '#audits'], [`${P}/criteria`, `${P}/outcomes`, '#audits'],
    [`${P}/docs/messages`, `${P}/docs/team`, '.d-nav'], ['#/activity?p=greengate', `${P}/activity`, '.acts'],
    ['#/activity?p=greengate&only=problems', `${P}/activity?only=problems`, '.acts'], ['#/settings?p=greengate', `${P}/settings`, '.sets'], [`${P}/nonsense`, null, '.p-now'], [P, null, '.p-now']]) {
    const p = await page(old);
    if (now) assert.equal(p.location.hash, now, old);
    assert.ok(p.$(`#view ${sees}`), `${old} draws ${sees}`);
    assert.equal(p.doc.querySelectorAll('.p-tabs .tab').length, 6, old);
  }
  for (const big of ['#/activity', '#/settings']) { const p = await page(big); assert.equal(p.location.hash, big); assert.equal(p.$('.p-tabs'), null, `${big} stays the page for every project`); }
});

test('a link to one setting opens that line, also when it is the first thing opened', async () => {
  const p = await page('settings/day');
  assert.equal(p.$('details[data-key="set-day"]').open, true);
  p.$('details[data-key="set-day"]').open = false;
  await p.pass(16_000);
  assert.equal(p.$('details[data-key="set-day"]').open, false, 'once, never again on a refresh');
});

test('nothing on the page still points at an address that moved', async () => {
  for (const state of ['busy', 'rare', 'draft']) for (const tab of ['overview', 'tasks', 'outcomes', 'docs/questions', 'settings', 'activity'])
    assert.doesNotMatch((await page(tab, state)).html(), /\/messages"|\/audits"(?<!outcomes\/audits")|\/criteria"|(activity|settings)\?p=/, `${state} ${tab}`);
});

// ---------- the round ----------
test('the round is on Overview’s first screen: right after what waits, before other work and what happened', async () => {
  const p = await page('overview'), at = s => { const i = p.html().indexOf(s); assert.ok(i > 0, `${s} is on the page`); return i; };
  assert.ok(at('data-r="now"') < at('data-r="round"') && at('data-r="needs"') < at('data-r="round"'));
  assert.ok(at('data-r="round"') < at('data-r="work"') && at('data-r="round"') < at('data-r="recent"') && at('data-r="round"') < at('data-r="facts"'));
  // The sheet named areas for the others (.p-grid) and not for the round, so the browser put it last. Nothing places it
  // now but the order above, and on a narrow page an order that has it right after what waits.
  const css = read('dashboard/project.css');
  assert.equal(p.$('.project .p-grid'), null);
  assert.doesNotMatch(css, /\.pp-over[^{}\n]*\{[^}]*grid-(template-)?area/);
  const order = n => Number(css.match(new RegExp(`\\.pp-over [^{}]*\\[data-r="${n}"\\][^{}]*\\{ order: (\\d)`))?.[1]);
  // On a phone at most three rows stand over it; the rest are one tap away, and said.
  assert.match(css, /@media \(max-width: 767px\) \{[\s\S]*\.project \.is-more \{ display: none; \}/);
  assert.equal(p.doc.querySelectorAll('[data-r="needs"] li').filter(x => !x.classList.contains('is-more')).length, 3);
  assert.match(p.words('[data-r="needs"] .p-more'), /All 5 in the Inbox/);
  assert.ok(order('needs') < order('round') && order('round') < order('work') && order('work') < order('recent'), 'also in one column');
});

test('the round says how far along it is, the cost agreed and what is spent, and never a date', async () => {
  for (const state of STATES) {
    const p = await page('overview', state, x => { if (x.checklist) Object.assign(x.checklist, { by: '2031-03-07', finish: '2031-04-09', tokens: 3_200_000 }); });
    const said = p.words('[data-r="round"]');
    assert.doesNotMatch(said, /Ready by|\b(7|8|9|10) (Mar|Apr)|2031|whole project by/i, state);
    if (p.d.project.checklist) assert.match(said, /\d+ of \d+ built · \d+ accepted/, state);
  }
  const p = await page('overview');
  assert.match(p.words('[data-r="round"]'), /Cost agreed\s*about \$\d+.*Spent so far\s*\$\d+/);
});

test('a task that serves several lines shows on each of them, and says it is the same task', async () => {
  const lists = ['C-11,C-17', 'c-11, C-17', 'C-11 C-17', 'C-11;C-17'];
  for (const list of lists) {
    const p = await page('overview', 'busy', x => { x.tasks.find(t => t.id === 'aa11').for = list; });
    const rows = p.doc.querySelectorAll('[data-r="round"] a[href="#/t/aa11"]');
    assert.equal(rows.length, 2, list);
    assert.match(p.words('[data-r="round"]'), /Same task: Swapping one vegetable in the basket/, list);
    assert.equal(p.doc.querySelectorAll('[data-r="work"] a[href="#/t/aa11"]').length, 0, 'and not once more below');
  }
});

// ---------- no open task goes missing from Overview ----------
const OVER = t => ['done', 'failed'].includes(t.status);
// What Overview shows of the open tasks: links to them in its two lists, and the number it says are in Tasks instead.
const accounted = p => {
  const ids = new Set(p.doc.querySelectorAll('[data-r="round"] a, [data-r="work"] a').map(a => /^#\/t\/(\w+)$/.exec(a.getAttribute('href') || '')?.[1]).filter(Boolean));
  const more = Number(p.$('[data-r="work"] [data-more]')?.dataset.more || 0);
  const missing = p.d.project.tasks.filter(t => !OVER(t) && !ids.has(t.id));
  return { missing, more };
};
test('every open task is on Overview or in the count of the rest, in every state of the design', async () => {
  for (const state of STATES) { const p = await page('overview', state), { missing, more } = accounted(p); assert.equal(missing.length, more, `${state}: ${missing.map(t => t.id)}`); }
});

test('and over 1,500 random mixes of tasks, lines, agents and Inbox; whoever is stuck, asking or at work has a row', () => {
  let seed = 20261228;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, pick = l => l[rnd(l.length)];
  const cut = (head, end) => { const at = SRC.indexOf(head); assert.ok(at >= 0, `app.js has ${head}`); return SRC.slice(at, SRC.indexOf(end, at) + end.length); };
  const ctx = vm.createContext({ state: null, Inbox: { isHidden: () => false, describe: q => ({ title: q.title, kind: q.kind }) }, I: () => '', titleWords: String, when: () => 'now', longAgo: () => 'now', cap1: s => s, reasonWords: t => t.reason || '',
    NOT_DONE: /\b(?:cancelled|superseded|duplicate of|folded into)\b/i, askOf: id => ({ needs: ctx.state.queue.some(q => q.kind === 'question' && q.id === id && q.needs) }), screenAsk: t => ctx.state.queue.some(q => q.kind === 'screen' && q.taskTitle === t) });
  const { round, other } = vm.runInContext(`const esc = String;\n${cut('const money = ', '; };\n')}${cut('const taskStatus = ', ';\n')}${cut('const roundLines = ', ';\n')}${cut('const tokenWords = ', ';\n')}${cut('function roundFacts(r) {', '\n}\n')}${cut('const Rows = (() => {', '\n})();\n')}${cut('function roundCard(p) {', '\n}\n')}({ round: roundCard, other: p => Rows.otherOpen(p) })`, ctx);
  const STATUS = ['running', 'review', 'needs-you', 'stalled', 'paused', 'queued', 'planned', 'requested', 'done', 'failed', 'a-word-nobody-knows'];
  // What the server says of a running task's agent, and nothing else (team() in lib/team.mjs): past 45 minutes without a
  // word, a builder and a reviewer are both 'quiet'.
  const AT_IT = [['task', 'working', 0], ['task', 'working', 20], ['task', 'quiet', 50], ['task', 'paced', 0], ['reviewer', 'reviewing', 0], ['reviewer', 'reviewing', 20], ['reviewer', 'quiet', 70], ['reviewer', 'paced', 0]].map(([kind, state, quietMin]) => ({ kind, state, quietMin }));
  const seen = new Set();
  for (let n = 0; n < 1500; n++) {
    const items = Array.from({ length: rnd(8) }, (_, i) => ({ id: `C-${i}`, text: `Line ${i}`, status: pick(['open', 'ready', 'sent-back', 'accepted', 'moved', 'dropped', 'a-new-state']) }));
    const tasks = Array.from({ length: rnd(30) }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, status: pick(STATUS), role: 'builder', reason: pick(['', '', 'superseded by t1']), updated: '2026-12-28T09:00:00Z', for: Array.from({ length: rnd(4) }, () => `C-${rnd(9)}`).join(pick([',', ', ', ' '])) }));
    const agents = tasks.filter(t => ['running', 'needs-you', 'stalled'].includes(t.status)).map(t => ({ id: t.id, step: 'At it', ...(t.status === 'running' ? pick(AT_IT) : { kind: pick(['task', 'reviewer']), state: t.status === 'stalled' ? 'stuck' : 'needs', quietMin: pick([0, 40]) }) }));
    ctx.state = { queue: tasks.filter(t => t.status === 'needs-you' && rnd(2)).map(t => ({ kind: 'question', id: t.id, project: 'x', needs: !!rnd(2), key: t.id, title: 'Q' })) };
    const p = { alias: 'x', phase: 'build', tasks, team: { agents }, checklist: rnd(9) ? { n: 1, goal: 'G', cost: 9, spent: 1, status: pick(['active', 'active', 'review', 'proposed', 'done']), items, outside: tasks.filter(() => !rnd(5)).map(t => ({ id: t.id, title: t.title, why: 'you asked', cost: 1 })) } : null };
    const html = round(p) + other(p), shown = new Set([...html.matchAll(/href="#\/t\/(t\d+)"/g)].map(m => m[1])), more = Number(html.match(/data-more="(\d+)"/)?.[1] || 0);
    const missing = tasks.filter(t => !OVER(t) && !shown.has(t.id));
    assert.equal(missing.length, more, `mix ${n}: ${missing.map(t => `${t.id} ${t.status}`)} not shown, ${more} counted`);
    for (const t of missing) {
      const x = agents.find(a => a.id === t.id);
      assert.ok(!['stalled', 'needs-you'].includes(t.status), `mix ${n}: ${t.id} is ${t.status} and only counted`);
      assert.ok(t.status !== 'running' || x.state === 'paced', `mix ${n}: ${t.id} is only counted, and its ${x?.kind} is ${x?.state}`);
    }
    if (missing.length) for (const x of agents) seen.add(`${x.kind} ${x.state}`);
  }
  for (const x of AT_IT) assert.ok(seen.has(`${x.kind} ${x.state}`), `some full page had a ${x.kind} that is ${x.state}`);
});

test('Tasks lists every task once, whatever its state', async () => {
  for (const state of STATES) {
    const p = await page('tasks', state), all = p.d.project.tasks;
    const ids = p.doc.querySelectorAll('.p-list a').map(a => /^#\/t\/(\w+)$/.exec(a.getAttribute('href'))?.[1]).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `${state}: none twice`);
    const older = Number(p.text('[data-pa="older"]').match(/\d+/)?.[0] || 0), missing = all.filter(t => !ids.includes(t.id));
    assert.ok(missing.every(OVER), `${state}: every open one is listed`);
    if (missing.length) assert.ok(older > 0, `${state}: a way to the older finished ones`);
  }
});

test('finding a task looks through all of them, and Show older brings more', async () => {
  const p = await page('tasks'), rows = () => p.doc.querySelectorAll('#p-found a[href^="#/t/"]').length, before = rows();
  await p.press('[data-pa="older"]');
  assert.ok(rows() > before);
  p.type('#p-find', 'refund a missing');
  assert.ok(rows() > 0);
  assert.match(p.words('#p-found'), /Refund a missing item/);
  p.type('#p-find', 'zzz');
  assert.match(p.words('#p-found'), /No task matches “zzz”/);
  await p.pass(16_000);
  assert.equal(p.$('#p-find').value, 'zzz', 'a refresh leaves the words in the box');
  assert.match(p.words('#p-found'), /No task matches/);
});

// ---------- the small map ----------
test('a project with no map has no small map, and one with a map names its subjects in words', async () => {
  const p = await page('overview');
  assert.deepEqual(p.doc.querySelectorAll('.mini-plan a').map(a => a.textContent), PARTS.map(x => x.name));
  assert.equal(p.$('.mini img'), null);
  assert.equal(p.$('.mini-plan a').getAttribute('href'), '#/p/greengate/map/front');
  for (const change of [x => { x.map = { parts: [] }; }, x => { delete x.map; }]) assert.equal((await page('overview', 'busy', change)).$('.mini'), null);
});

// ---------- what is typed and opened stays ----------
test('a refresh keeps the folds the owner opened, on Outcomes and in Settings', async () => {
  const p = await page('outcomes'), key = p.$('.p-list details').dataset.key;
  p.$(`details[data-key="${key}"]`).open = true;
  p.d.project.criteria.push({ id: 'AC-99', statement: 'A new one', status: 'approved', level: 'owner', kind: 'owner', history: [] });
  await p.pass(16_000);
  assert.match(p.words(), /A new one/);
  assert.equal(p.$(`details[data-key="${key}"]`).open, true);
  const s = await page('settings');
  s.$('details[data-key="set-day"]').open = true;
  s.d.overview.projects[0].budget.day = 77;
  await s.pass(16_000);
  assert.match(s.words('details[data-key="set-day"] summary'), /\$77/, 'the line says what it is set to now');
  assert.equal(s.$('details[data-key="set-day"]').open, true);
});

test('Settings inside a project saves as before: this project, this setting, the version on screen', async () => {
  const p = await page('settings', 'busy', (x, d) => { d.overview.projects[0].versions = { autonomy: 'v1' }; });
  const pick = p.doc.querySelectorAll('.sets input[name="autonomy"]').find(x => !('checked' in x.attrs));
  pick.on = true; pick.fire('change'); await p.pass(20);
  assert.deepEqual(p.sent.map(({ action, project, dial, value, version }) => ({ action, project, dial, value, version })), [{ action: 'dial', project: 'greengate', dial: 'autonomy', value: pick.value, version: 'v1' }]);
});

test('with the lead off, the page says so and offers to start it', async () => {
  const p = await page('overview', 'off');
  assert.match(p.words('.p-now'), /The lead is off/);
  assert.match(p.words('.hf-head [data-pa="start"]'), /Start the lead/);
});

test('a closed project says Closed where the Lead button is, and Settings can reopen it', async () => {
  const closed = (p, d) => { p.closed = d.overview.projects[0].closed = '2026-12-01T10:00:00Z'; p.lead = d.overview.projects[0].lead = { running: false }; };
  const p = await page('settings', 'quiet', closed);
  assert.match(p.words('.hf-head'), /Closed/);
  assert.equal(p.$('.hf-head [data-pa="start"]'), null);
  assert.ok(p.$('[data-sa="reopen"]'));
});

// ---------- the server ----------
// The product's own server code on a throwaway home, one for this file: its modules read the home once, when loaded.
let home1, tmp;
test.after(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const server = () => (home1 ||= (async () => {
  const home = tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-pages-'));
  process.env.ATELIER_HOME = home; process.env.ATELIER_NO_TICK = '1';
  const { paths, writeJson } = await import('../lib/home.mjs');
  const [project, cards, map, events, { projectPage }] = await Promise.all(['project', 'card', 'project-map', 'events', 'dashboard'].map(f => import(`../lib/${f}.mjs`)));
  fs.mkdirSync(paths.board, { recursive: true });
  const repos = {};
  const start = alias => { repos[alias] = path.join(home, alias); fs.mkdirSync(path.join(repos[alias], 'atelier'), { recursive: true }); writeJson(paths.repos, repos); project.init(alias); project.dir(alias); return path.join(project.PROJECTS, alias); };
  return { paths, writeJson, cards, map, events, projectPage, start };
})());
// A file last written so many minutes ago.
const wrote = (file, text, min) => { const at = new Date(Date.now() - min * 60_000); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); fs.utimesSync(file, at, at); };

test('the server sends which lines a task is for, and where it is on the map', async () => {
  const { projectPage, cards, map, writeJson, start } = await server();
  start('shop');
  for (const [id, more] of [['aa11', { for: 'C-1,C-2' }], ['bb22', {}]]) cards.save({ meta: { id, title: `Task ${id}`, status: 'queued', project: 'shop', role: 'builder', iterations: '3', hours: '1', ...more }, body: 'x' });
  const none = projectPage('shop');
  assert.deepEqual(none.map, { parts: [] }, 'no map yet');
  assert.equal(none.tasks.find(x => x.id === 'aa11').for, 'C-1,C-2');
  assert.equal(none.tasks.find(x => x.id === 'bb22').for, '');
  assert.equal('place' in none.tasks[0], false);
  fs.mkdirSync(map.mapDir('shop'), { recursive: true });
  writeJson(path.join(map.mapDir('shop'), 'map.json'), { v: '1', nodes: [{ id: 'till', kind: 'part', main: 1, name: 'The till', sub: 'till' }, { id: 'till/x', kind: 'piece', name: 'A drawer', sub: 'till' }, { id: 'aa11', kind: 'task', name: 'It', sub: 'till' }] });
  const placed = projectPage('shop');
  assert.deepEqual(placed.map, { parts: [{ id: 'till', name: 'The till' }] });
  assert.deepEqual(placed.tasks.find(x => x.id === 'aa11').place, ['till', 'The till']);
  assert.equal('place' in placed.tasks.find(x => x.id === 'bb22'), false);
});

test('a review gone quiet says so, with its minutes, wherever the page tells of it: the server’s own words for it', async () => {
  const { projectPage, cards, map, paths, writeJson, start } = await server();
  start('greengate');
  cards.save({ meta: { id: 'dd44', title: 'Fewer half-empty boxes', status: 'running', reason: 'in review', project: 'greengate', role: 'frontend', iterations: '4', hours: '2' }, body: 'x' });
  wrote(path.join(paths.runs, 'dd44', 'review-1.jsonl'), `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Checking the small box.' }] } })}\n`, 70);
  fs.mkdirSync(map.mapDir('greengate'), { recursive: true });
  writeJson(path.join(map.mapDir('greengate'), 'map.json'), { v: '1', nodes: [{ id: 'fill', kind: 'part', main: 1, name: 'Filling the boxes', sub: 'fill' }, { id: 'dd44', kind: 'task', name: 'It', sub: 'fill' }] });
  const real = projectPage('greengate'), x = real.team.agents.find(a => a.id === 'dd44');
  assert.deepEqual([x.kind, x.state], ['reviewer', 'quiet'], 'what the server calls it');
  // The rest of the page's project is the design's own; its tasks, team and map are the server's.
  const drawn = (tab, more = []) => page(tab, 'quiet', (p, d) => {
    Object.assign(p, { phase: 'build', tasks: [...real.tasks.map(t => ({ ...t, eta: { low: 1, high: 25 } })), ...more], team: real.team, map: real.map, checklist: null, findings: [] });
    d.overview.queue = []; Object.assign(d.overview.summary.projects.greengate, { needsNow: 0, waiting: 0, lead: true, atLimit: false });
  });
  const p = await drawn('overview'), gone = /Gone quiet.*Nothing for (70|71) min/;
  assert.match(p.words('[data-r="now"]'), /The team has gone quiet\. ?Nothing for (70|71) min/);
  assert.match(p.words('[data-r="work"]'), gone);
  assert.equal(p.$('.mini-plan a').dataset.k, 'quiet');
  assert.match(p.words('.mini'), /Filling the boxes: gone quiet/);
  const t = await drawn('tasks');
  assert.match(t.words('.p-list'), gone);
  for (const y of [p, t]) assert.doesNotMatch(y.words(), /Waits for the reviewer|min left/);
  // With five louder rows and calm ones to count, it still has its own.
  const many = (n, id, status) => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, title: `Job ${id}${i}`, status, role: 'builder', updated: new Date().toISOString(), for: '' }));
  const full = await drawn('overview', [...many(5, 'st', 'stalled'), ...many(7, 'q', 'queued')]);
  assert.ok(full.$('[data-r="work"] a[href="#/t/dd44"]'));
  assert.match(full.words('[data-r="work"] [data-more]'), /^7 more in Tasks: 7 next$/);
});

test('a running audit says once how many checkers are done, at every stage the server knows', async () => {
  const { projectPage, events, start } = await server(), P = start('stall'), dir = path.join(P, 'audits', '2026-12-28T03-40-00');
  fs.writeFileSync(path.join(P, 'audit.lock'), String(process.pid));
  const RESULT = '{"type":"result"}\n', GOING = '{"type":"assistant"}\n';
  const says = async () => {
    const audit = projectPage('stall').team.agents.find(a => a.kind === 'auditor');
    const p = await page('outcomes', 'busy', x => { x.team.agents = [...x.team.agents.filter(a => a.kind !== 'auditor'), audit]; });
    return p.words('.p-audit .s');
  };
  const checkers = (done, min) => { for (let i = 1; i <= 5; i++) wrote(path.join(dir, `checker-${i}.jsonl`), i <= done ? RESULT : GOING, min); };
  assert.equal(await says(), 'Getting ready');
  checkers(2, 1);
  assert.equal(await says(), '2 of 5 checkers done');
  checkers(2, 30);
  assert.match(await says(), /^Gone quiet: nothing for 3[01] min, longer than usual · 2 of 5 checkers done$/);
  events.emit('audit-stall', 'paced', 'held for the plan window', { project: 'stall' });
  assert.equal(await says(), '2 of 5 checkers done, waiting for your plan window');
  checkers(5, 1);
  assert.equal(await says(), 'All 5 checkers done, summarising what they found');
  wrote(path.join(dir, 'crosscheck.jsonl'), GOING, 1);
  assert.equal(await says(), 'All 5 checkers done, cross-checking what they found');
  wrote(path.join(dir, 'crosscheck.jsonl'), RESULT, 1);
  assert.equal(await says(), 'All 5 checkers done, writing the report');
});

test('a short page keeps the head where it was once its sections take their real height', () => {
  // keepTabs() on a page of 1411px, as sections that are not drawn yet guess it, that is really 678px: what a new
  // project's Overview did a frame after the map was left. Sizes as measured in the browser, on a PC and a phone.
  const from = SRC.indexOf('  function keepTabs(page, y0) {'), keepTabs = SRC.slice(from, SRC.indexOf('\n  }\n', from) + 4);
  for (const [vh, around, guess, real, y] of [[900, 18, 1411, 678, 9], [844, 108, 1455, 748, 40]]) {
    let own = guess, scroll = y;
    const css = {}, tall = () => Math.max(own, parseFloat(css.minHeight) || 0), whole = () => Math.max(vh, tall() + around), clamp = () => { scroll = Math.min(scroll, whole() - vh); return scroll; };
    const pg = { style: css, get offsetHeight() { return tall(); }, querySelector: s => (s === '.p-tabs' ? { offsetHeight: 44 } : { getBoundingClientRect: () => ({ top: 104 + 100 - clamp() }) }) };
    vm.runInNewContext(`${keepTabs}; keepTabs(pg, ${y});`, Object.defineProperty({ pg, innerHeight: vh, pageKey: 'shop/overview/', parseFloat, getComputedStyle: () => ({ position: 'sticky', top: '52px' }), scrollTo: o => { scroll = o.top; clamp(); }, document: { documentElement: { get scrollHeight() { return whole(); } }, querySelector: () => null } }, 'scrollY', { get: clamp }));
    own = real;
    assert.equal(clamp(), y, `${vh} high: the scroll is where it was`);
    assert.ok(tall() <= vh + y, 'and the page is no longer than that takes');
  }
});
