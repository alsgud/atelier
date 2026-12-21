// Round 6 page half (R6-E, C-31 and C-29): every screen shows a project by the name the owner picked, the alias only
// under its details; and an agent the server marks quiet (no word for a long while) reads as maybe stuck: a plain
// neutral line, no lilac, no red, no time left, its Office desk dimmed. Runs dashboard/app.js itself in a vm with a
// small fake DOM, renders the sidebar, Projects, Office, project page and task page from a fixture overview, and reads
// the HTML the owner would see. No server, no browser, no ~/.atelier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

// A DOM that records what the page writes: getElementById hands back one element per id whose innerHTML sticks;
// everything else is a stub that swallows calls, so the page's boot code runs without a browser.
function page(hash) {
  const stub = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'length' ? 0 : stub, apply: () => stub, construct: () => stub, set: () => true });
  const els = new Map();
  const el = id => {
    if (!els.has(id)) {
      const e = { id, innerHTML: '', dataset: {}, hidden: false };
      els.set(id, new Proxy(e, { get: (t, k) => k in t ? t[k] : stub, set: (t, k, v) => { t[k] = v; return true; } }));
    }
    return els.get(id);
  };
  const document = new Proxy({}, { get: (t, k) => k === 'getElementById' ? el : k === 'title' ? t.title || '' : stub, set: (t, k, v) => { t[k] = v; return true; } });
  const location = { hash, hostname: 'localhost', search: '', pathname: '/', origin: 'http://localhost' };
  const ctx = { document, window: stub, location, localStorage: stub, sessionStorage: stub, navigator: stub, history: stub,
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {}, fetch: () => new Promise(() => {}), console: { ...console, log() {}, warn() {} }, URL, URLSearchParams, Date, Math, JSON, Intl,
    CSS: { escape: s => s, supports: () => false }, performance: { now: () => 0 }, addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub,
    IntersectionObserver: function () { return stub; }, ResizeObserver: function () { return stub; }, MutationObserver: function () { return stub; }, EventSource: function () { return stub; },
    Event: function () {}, CustomEvent: function () {}, HTMLElement: function () {}, AbortController, TextEncoder, TextDecoder, atob, btoa, crypto: globalThis.crypto };
  ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${SRC}\n;globalThis.__t = { set: s => { state = s; }, renderChrome, Inbox, Office, Projects, quietWords, pname, initials };`, ctx);
  return { t: ctx.__t, el, document };
}

const ago = min => new Date(Date.now() - min * 60_000).toISOString();
// One project, renamed, with a builder the server marks quiet (50 min without a word) and a designer at work.
function overview({ named = true, quiet = true } = {}) {
  const builder = { kind: 'task', id: 'qq1', role: 'builder', who: 'builder', state: quiet ? 'quiet' : 'working', href: '#/t/qq1', what: 'Fix the tab counts',
    iteration: 1, iterations: 4, eta: quiet ? null : { low: 5, high: 12 }, quietMin: 50, lastAt: ago(50), step: 'Editing the sidebar' };
  const designer = { kind: 'task', id: 'dd1', role: 'designer', who: 'designer', state: 'working', href: '#/t/dd1', what: 'Draw the empty states', iteration: 1, iterations: 4, quietMin: 0, lastAt: ago(2), step: 'Sketching the Inbox' };
  const lead = { kind: 'lead', who: 'Lead', state: 'duty', href: '#/p/atelier-ui/overview', what: 'Watching for your decisions', meta: '"atelier-ui lead" in the Claude app' };
  const tasks = [
    { id: 'qq1', title: 'Fix the tab counts', status: 'running', role: 'builder', iteration: 1, iterations: 4, updated: ago(1), eta: { low: 5, high: 12 } },
    { id: 'dd1', title: 'Draw the empty states', status: 'running', role: 'designer', iteration: 1, iterations: 4, updated: ago(2) },
  ];
  const p = { alias: 'atelier-ui', ...(named ? { name: 'Atelier' } : {}), lead: { running: true }, phase: 'build', autonomy: 'merge', trust: 'standard',
    team: { agents: [lead, builder, designer], working: quiet ? 1 : 2, paced: 0, duty: 1, needs: 0, ...(quiet ? { quiet: 1 } : {}) },
    tasks, events: [{ ts: ago(3), type: 'started', project: 'atelier-ui', id: 'dd1', task: true }], roster: [{ role: 'builder' }, { role: 'designer' }], criteria: [], budget: { day: 20 } };
  const S = { waiting: 0, needsNow: 0, working: p.team.working, paced: 0, onDuty: 1, agentsNeed: 0, spentToday: 1.5, dayLimit: 20, atLimit: false, spentTotal: 30, lead: true, tasks: { running: 2 }, ...(quiet ? { quiet: 1 } : {}) };
  return { projects: [p], queue: [], summary: { projects: { 'atelier-ui': S }, waiting: 0, needsNow: 0, working: S.working, paced: 0, onDuty: 1, agentsNeed: 0, spentToday: 1.5, spentTotal: 30, decidedToday: 0, atLimit: [], ...(quiet ? { quiet: 1 } : {}) } };
}

test('the sidebar and rail name a project by its new name, and fall back to the alias when the server sends none', () => {
  const { t, el } = page('#/inbox');
  t.set(overview());
  t.renderChrome();
  const side = el('side').innerHTML, rail = el('rail').innerHTML;
  assert.match(side, /<\/span>Atelier<span class="count/, 'the sidebar row says Atelier');
  assert.match(side, /aria-label="Atelier[,"]/);
  assert.match(side, /href="#\/p\/atelier-ui\/overview"/, 'the link keeps the alias');
  assert.doesNotMatch(side.replace(/href="[^"]*"/g, ''), />atelier-ui</, 'the alias is not shown as text');
  assert.match(rail, /<span class="ini">At<\/span>/);
  const old = page('#/inbox');
  old.t.set(overview({ named: false }));
  old.t.renderChrome();
  assert.match(old.el('side').innerHTML, /<\/span>atelier-ui<span class="count/, 'an older server: the alias, as before');
});

test('the rail\'s two letters come from the first two words of a longer name', () => {
  const { t } = page('#/inbox');
  assert.equal(t.initials('Tuesday visual'), 'Tv');
  assert.equal(t.initials('Tuesday: voice'), 'Tv');
  assert.equal(t.initials('Atelier'), 'At');
});

test('Projects and the Office show the new name; the Office headline says how many may be stuck', () => {
  const { t, el } = page('#/projects');
  t.set(overview());
  t.Projects.show();
  const pj = el('view').innerHTML;
  assert.match(pj, /<b>Atelier<\/b>/);
  const o = page('#/office');
  o.t.set(overview());
  o.t.Office.show();
  const off = o.el('view').innerHTML;
  assert.match(off, /overview">Atelier<\/a><\/h2>/, 'the room is headed Atelier');
  assert.match(off, /<span data-count="working">1<\/span> working · 1 may be stuck/);
});

test('a quiet agent\'s desk is maybe stuck: neutral, dimmed, a plain reason, never lilac or red', () => {
  const { t } = page('#/office');
  t.set(overview());
  const desks = t.Office.desks(overview().projects[0]);
  const b = desks.find(d => d.id === 'qq1');
  assert.equal(b.k, 'quiet', 'its own state, not active');
  assert.equal(b.word, 'Maybe stuck');
  assert.equal(b.step, 'No word from it for 50 min; it may be stuck');
  assert.equal(desks.find(d => d.id === 'dd1').k, 'active', 'a working desk next to it is unchanged');
  const css = fs.readFileSync(new URL('../dashboard/office.css', import.meta.url), 'utf8');
  const rules = css.split('\n').filter(l => l.includes('[data-k="quiet"]')).join('\n');
  assert.ok(rules, 'the Office draws the quiet state');
  assert.doesNotMatch(rules, /--active|--needs|dk-pane \{ opacity: [1-9]/, 'no lilac light, no red');
  assert.match(css, /\.dk\[data-k="quiet"\] \.dk-think \{ opacity: 1; \}/, 'the thought hangs there');
});

test('the words: minutes, then hours, and a fallback from the last activity', () => {
  const { t } = page('#/inbox');
  assert.equal(t.quietWords({ quietMin: 50 }), 'No word from it for 50 min; it may be stuck');
  assert.equal(t.quietWords({ quietMin: 130 }), 'No word from it for 2 h 10 min; it may be stuck');
  assert.equal(t.quietWords({ quietMin: 120 }), 'No word from it for 2 h; it may be stuck');
  assert.equal(t.quietWords({ lastAt: ago(61) }), 'No word from it for 1 h 1 min; it may be stuck');
  assert.equal(t.quietWords({}), 'No word from it for a long while; it may be stuck');
});

test('the project page is headed by the name, with the alias only under its facts', async () => {
  const { t, el } = page('#/p/atelier-ui/overview');
  const ov = overview();
  t.set(ov);
  assert.equal(t.pname('atelier-ui'), 'Atelier');
  assert.equal(t.pname('someone-else'), 'someone-else');
  // the page's own read: the project with its docs, asks and so on (the shapes the overview tab reads)
  const src = SRC.replace(/\r\n/g, '\n');
  assert.match(src, /const head = \(p, S\) => \{\n\s*const a = esc\(p\.name \|\| pname\(p\.alias\)\);/, 'the h1 is the name');
  assert.match(src, /<dt>Short name<\/dt><dd>\$\{a\}<\/dd>/, 'the alias under the facts');
  assert.match(src, /<h1>\$\{esc\(pname\(a\)\)\}<\/h1>[^\n]*\$\{tabs\(a, tab, null\)\}\n\s*<div class="hf-body"><div class="p-grid" aria-busy/, 'and while it loads');
  void el;
});

test('the Inbox lists a quiet agent under Maybe stuck, apart from Working now, with a neutral dot and its reason', () => {
  const { t, el } = page('#/inbox');
  t.set(overview());
  t.Inbox.show();
  const html = el('view').innerHTML;
  const work = html.slice(html.indexOf('<span>Working now</span>'), html.indexOf('<span>Maybe stuck</span>'));
  const stuck = html.slice(html.indexOf('<span>Maybe stuck</span>'));
  assert.ok(html.includes('<span>Working now</span><span class="n">1</span>'), 'the working figure is the summary\'s');
  assert.match(work, /Draw the empty states/);
  assert.doesNotMatch(work, /Fix the tab counts/, 'the quiet task is not listed as working');
  assert.match(stuck, /<span>Maybe stuck<\/span><span class="n">1<\/span>/);
  assert.match(stuck, /<span class="dot" role="img" aria-label="Maybe stuck"><\/span>[^]*Fix the tab counts[^]*Atelier · builder · <span class="when">No word from it for 50 min; it may be stuck<\/span>/);
  assert.doesNotMatch(stuck.slice(0, stuck.indexOf('</a>')), /dot-active|dot-needs|agent-progress/, 'no lilac, no red, no progress bar');
});

test('the task page of a quiet task says maybe stuck, with no time left', () => {
  const src = SRC.replace(/\r\n/g, '\n');
  assert.match(src, /const stuck = s === 'running' && !paced && ag\.state === 'quiet';/);
  assert.match(src, /eta: s === 'running' && !reviewing && !paced && !stuck \? T\.eta : null/, 'no time left when it may be stuck');
  assert.match(src, /\? \{ k: 'quiet', word: 'Maybe stuck'/);
  const task = fs.readFileSync(new URL('../dashboard/task.css', import.meta.url), 'utf8');
  assert.match(task, /\.t-status\[data-k="quiet"\] \{ color: var\(--text-2\); \}|\.t-status\[data-k="quiet"\] \{ color: var\(--text-2\)/);
});
