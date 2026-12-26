// Pressing the Docs tab keeps the head and tab row where they were. Docs is a list of closed folds, hardly taller
// than the window, so coming from a scrolled tab the browser pulled the scroll back and the screen jumped (the
// owner: "the whole screen moves up"). Runs draw() and keepTabs() from dashboard/app.js on a stand-in page whose
// scroll is clamped to its height as a browser clamps it. The run in a real browser is in the task's evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL(`../dashboard/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // CRLF
const APP = read('app.js');
const cut = head => {
  const start = APP.indexOf(head);
  if (start < 0) return '';
  return APP.slice(start, APP.indexOf('\n  }\n', start) + 4);
};
const SRC = cut('  function draw(p, tab, sub) {') + cut('  function keepTabs(page, y0) {');

// The two layouts, in pixels as measured in the browser. Desktop: the head (52) sticks at the top and the tab row
// under it. Phone: the app bar (52) sticks; the head (134) and the tab row scroll with the page.
const DESKTOP = { vh: 900, short: 901, tabsAt: 60, position: 'sticky', top: '52px', appBar: 0 };
const PHONE = { vh: 844, short: 937, tabsAt: 186, position: 'static', top: 'auto', appBar: 52 };

// Draws `to` over a page already showing `from` (a data-key; '' is no project page; null is a task page, whose root
// is also a `.project` but has no data-key), scrolled to y.
function press({ layout, from, y, to = 'docs', sub, side = 0, height = layout.short }) {
  let scroll = y, tall = 5000, html = '', page = null;
  // The tab row scrolls sideways on the phone, and a redrawn row starts at its left end.
  const tabRow = x => ({ offsetHeight: 44, scrollLeft: x });
  let row = tabRow(side);
  const landed = [];
  const clamp = () => { scroll = Math.min(scroll, Math.max(0, tall - layout.vh)); };
  const grown = () => Math.max(height, parseFloat(page.style.minHeight) || 0);
  const makePage = () => ({
    style: {
      set minHeight(v) { this.h = v; tall = Math.max(height, parseFloat(v)); },
      get minHeight() { return this.h || ''; },
    },
    get offsetHeight() { return grown(); },
    querySelector: s => (s === '.p-tabs' ? row
      : { getBoundingClientRect: () => { clamp(); return { top: layout.tabsAt + 44 - scroll }; } }),
  });
  const old = from === '' ? null : { dataset: from === null ? {} : { key: from }, querySelector: () => row };
  const view = {
    get offsetHeight() { clamp(); return tall; },
    set innerHTML(v) { html = v; row = tabRow(0); page = makePage(); tall = height; },
    get innerHTML() { return html; },
    querySelector(s) {
      if (s === ':scope > .project') return page || old;
      if (s.startsWith('details[data-doc=')) return { scrollIntoView: () => landed.push(s) };
      return null;
    },
    querySelectorAll: () => [],
  };
  const context = {
    counts: () => ({ projects: {} }), state: { queue: [] }, Inbox: { isHidden: () => false },
    head: () => '', tabs: () => '', dialogs: () => '', docsTab: () => '', tasksTab: () => '', failedAt: 0,
    roundCard: () => '', now: () => '', facts: () => '', needs: () => '', work: () => '', recent: () => '',
    // A refresh of the tab already shown swaps the tab row for a new one (its counts changed).
    esc: s => String(s), $: () => view, patch: () => { row = tabRow(0); },fillLazy: () => {}, isPhone: () => false,
    CSS: { escape: s => s }, parts: null, pageKey: '',
    get scrollY() { clamp(); return scroll; },
    scrollTo: o => { scroll = o.top; clamp(); },
    innerHeight: layout.vh,
    getComputedStyle: () => ({ position: layout.position, top: layout.top }),
    document: {
      documentElement: { get scrollHeight() { return tall; } },
      querySelector: s => (s === '.hf-top' ? { offsetHeight: layout.appBar } : null),
    },
  };
  // defineProperty, not a spread: scrollY has to stay live.
  const box = vm.createContext(Object.defineProperties({}, Object.getOwnPropertyDescriptors(context)));
  vm.runInContext(SRC, box);
  box.draw({ alias: 'demo' }, to, sub);
  clamp();
  return { y: scroll, landed, minHeight: page?.style.minHeight, side: row.scrollLeft };
}
// Where the tab row is on the screen at a scroll position: the thing the owner sees move.
const tabsOnScreen = (layout, y) => (layout.position === 'sticky' ? Math.max(layout.tabsAt - y, 52) : layout.tabsAt - y);

for (const [name, layout, spots] of [['desktop', DESKTOP, [0, 5, 100, 300, 2842]], ['phone', PHONE, [0, 50, 100, 134]]]) {
  test(`${name}: pressing Docs leaves the tab row where it was, wherever the last tab was scrolled to`, () => {
    for (const y of spots) {
      const r = press({ layout, from: 'demo/overview/', y });
      assert.equal(tabsOnScreen(layout, r.y), tabsOnScreen(layout, y), `from scroll ${y}, landed at ${r.y}`);
    }
  });
}

test('phone: from far down, where the tab row is off the screen, Docs opens with the row just under the app bar', () => {
  assert.equal(press({ layout: PHONE, from: 'demo/tasks/', y: 2000 }).y, PHONE.tabsAt - PHONE.appBar);
});

test('phone: the tab row stays scrolled sideways where it was, so the pressed tab doesn’t slide off the screen', () => {
  assert.equal(press({ layout: PHONE, from: 'demo/overview/', y: 100, side: 260 }).side, 260);
  assert.equal(press({ layout: PHONE, from: 'demo/overview/', y: 0, side: 260, to: 'tasks' }).side, 260);
  assert.equal(press({ layout: PHONE, from: 'demo/docs/', y: 0, side: 260 }).side, 260, 'a refresh just after the press');
  assert.equal(press({ layout: PHONE, from: 'other/overview/', y: 0, side: 260 }).side, 0, 'another project starts at the left');
});

test('the same from any other tab, not only to Docs', () => {
  assert.equal(press({ layout: DESKTOP, from: 'demo/overview/', y: 300, to: 'tasks' }).y, 8);
});

test('a tab that is tall enough keeps the scroll, and no height is added', () => {
  const r = press({ layout: DESKTOP, from: 'demo/overview/', y: 300, to: 'tasks', height: 3000 });
  assert.equal(r.y, 300);
  assert.equal(r.minHeight, '');
});

test('a link to one document still lands on it, and nothing moves it afterwards', () => {
  const r = press({ layout: DESKTOP, from: 'demo/overview/', y: 600, sub: 'plan', height: 5000 });
  assert.deepEqual(r.landed, ['details[data-doc="plan"]']);
  assert.equal(r.minHeight, '');
});

test('arriving from anywhere but another tab of this project adds no height', () => {
  for (const from of ['', 'other/overview/']) assert.equal(press({ layout: DESKTOP, from, y: 300 }).minHeight, '', from || 'no page');
});

test('a project opens from one of its task pages, whose root has no data-key', () => {
  for (const to of ['overview', 'docs', 'tasks']) assert.equal(press({ layout: DESKTOP, from: null, y: 300, to }).minHeight, '', to);
});

test('tabbing onto a tab doesn’t scroll the page: the row sits inside what the page keeps clear for it', () => {
  const shell = read('shell.css'), project = read('project.css');
  assert.match(shell, /html:has\(\.p-tabs\) \{ scroll-padding-top: calc\(var\(--size-topbar\) \+ 44px \+ var\(--space-3\)\); \}/);
  assert.match(project, /\.p-tabs \.tab \{ scroll-margin-top: calc\(-44px - var\(--space-3\)\); \}/);
});
