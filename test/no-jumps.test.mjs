// The screen never moves by itself, also at the bottom (the owner: "scrolling all the way down … does it too", fix it
// across the whole app). The causes were the shell's, shared by every screen: the hidden line that reads news out
// stuck 1 px out under the page, so every screen scrolled and the sidebar shifted; on the phone a short screen was
// 93 px taller than the window; and nothing stopped the browser bouncing the whole page at its end. Reads the style
// sheets in the order index.html links them and adds the shell up as a browser does. Then the redraws: what arrived or
// left above the row being read pushed it out from under the owner, on every screen. Runs keepPlace() and the screens'
// own redraw functions from dashboard/app.js on a stand-in page. The run in a real browser, over every screen at 1440
// and 390, is in the task's evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL(`../dashboard/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // CRLF
const CSS = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => read(m[1]))
  .join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

// Every rule as { media, selectors, body }, @media one level deep (that is all the dashboard uses for widths).
function rules(css, media = '') {
  const out = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let depth = 1, j = open + 1;
    for (; j < css.length && depth; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
    const head = css.slice(i, open).split(';').pop().trim(), body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media')) out.push(...rules(body, head));
    else if (!head.startsWith('@')) out.push({ media, selectors: head.split(',').map(s => s.trim()), body });
    i = j;
  }
  return out;
}
const RULES = rules(CSS);
const applies = (media, w) => {
  if (!media) return true;
  if (!/^@media \((min|max)-width: \d+px\)( and \((min|max)-width: \d+px\))*$/.test(media)) return false; // touch, motion…
  return [...media.matchAll(/\((min|max)-width: (\d+)px\)/g)].every(([, k, n]) => (k === 'min' ? w >= +n : w <= +n));
};
// The last value set for exactly this selector at this width (these selectors have one specificity each).
function style(selector, prop, w) {
  let value;
  for (const r of RULES) {
    if (!r.selectors.includes(selector) || !applies(r.media, w)) continue;
    for (const d of r.body.split(';')) {
      const at = d.indexOf(':');
      if (at > 0 && d.slice(0, at).trim() === prop) value = d.slice(at + 1).trim();
    }
  }
  return value;
}
const VARS = w => Object.fromEntries(['--size-topbar', '--size-tabbar', '--space-2', '--safe-bottom'].map(v => [v, v === '--safe-bottom' ? '0px' : style(':root', v, w)]));
// A length in pixels: var(), calc(), max(), env() and the viewport units, on a window `vh` tall.
function px(value, w, vh) {
  if (value === undefined) return 0;
  const vars = VARS(w);
  let s = value;
  for (let n = 0; n < 5 && s.includes('var('); n++) s = s.replace(/var\((--[\w-]+)\)/g, (_, v) => vars[v] ?? style(':root', v, w));
  s = s.replace(/env\([^()]*\)/g, '0px').replace(/(\d+(?:\.\d+)?)(d|s|l)?vh\b/g, (_, n) => `${(+n * vh) / 100}`)
    .replace(/(\d+(?:\.\d+)?)px/g, '$1').replace(/calc/g, '').replace(/\b(max|min)\(/g, 'Math.$1(');
  return Function(`"use strict"; return (${s});`)();
}
// The four values of a margin shorthand: top, right, bottom, left.
const sides = v => { const p = String(v ?? '0').split(/\s+(?![^(]*\))/); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };

// How tall the page is when a screen has next to nothing on it: the shell's own minimums, then what hangs under it.
function shortPage(w, vh) {
  const phone = w < 768;
  const margin = sides(style('.hf-main', 'margin', w));
  const main = px(style('.hf-main', 'min-height', w), w, vh) + px(margin[0], w, vh) + px(margin[2], w, vh);
  const bar = phone ? px(style('.hf-top', 'height', w), w, vh) : 0;
  const foot = phone ? px(style('.hf', 'padding-bottom', w), w, vh) : 0;
  const shell = Math.max(px(style('.hf', 'min-height', w), w, vh), bar + main + foot);
  // The line that reads news aloud (#tkLive) is absolutely placed right after the shell, 1 px tall.
  const hidden = Math.max(0, px(style('.sr-only', 'height', w), w, vh) + px(sides(style('.sr-only', 'margin', w))[0], w, vh));
  return shell + hidden;
}

test('a screen with little on it is exactly as tall as the window, so there is nothing to scroll to', () => {
  assert.match(read('index.html'), /<div class="sr-only" id="tkLive"/);
  for (const [w, vh] of [[1440, 900], [1440, 700], [1100, 900], [390, 844], [390, 664]]) assert.equal(shortPage(w, vh), vh, `${w}×${vh}`);
});

test('on the phone the shell measures the window that is showing, not the one with Safari’s bars away', () => {
  assert.equal(style('.hf', 'min-height', 390), '100dvh');
  assert.equal(style('.hf', 'min-height', 1440), '100vh');
});

test('pushing past the end of a screen doesn’t bounce or drag it', () => {
  for (const w of [390, 1100, 1440]) assert.equal(style('html', 'overscroll-behavior-y', w), 'none', `${w}`);
});

test('pushing past the end of the sidebar or the list of leads doesn’t move the page behind', () => {
  for (const s of ['.hf-side', '.hf[data-talk="full"] .tk-side']) assert.equal(style(s, 'overscroll-behavior', 1440), 'contain', s);
});

test('news that ages out of Activity’s three days stays while you look at it, so the list never shortens at the foot', () => {
  const app = read('app.js');
  const src = app.slice(app.indexOf('  function keepAged('), app.indexOf('\n  }\n', app.indexOf('  function keepAged(')) + 4);
  const keepAged = Function('keyOf', `${src}; return keepAged;`)(e => e.id);
  const e = (id, ts) => ({ id, ts }), ids = list => list.map(x => x.id).join('');
  const was = [e('c', '3'), e('b', '2'), e('a', '1')];
  assert.equal(ids(keepAged([e('d', '4'), e('c', '3'), e('b', '2')], was)), 'dcba', 'the one that aged out stays last');
  assert.equal(ids(keepAged([], was)), 'cba', 'also when the whole window has moved on');
  assert.equal(ids(keepAged([e('c', '3')], null)), 'c', 'arriving afresh shows only the window');
  assert.match(app, /events: keepAged\(d\.events \|\| \[\], onScreen && seen\.get\(k\)\?\.events\)/);
});

// ---------- redraws keep the owner's place ----------
const APP = read('app.js');
const cut = (head, end) => {
  const at = APP.indexOf(head);
  assert.ok(at >= 0, `app.js still has ${head.trim()}`);
  return APP.slice(at, APP.indexOf(end, at) + end.length);
};
const HELPER = cut('const ROWS =', '\nfunction holdY').replace(/\nfunction holdY$/, '');

// A page of rows stacked under a 100px head in an 800px window, its scroll clamped to its height as a browser's is.
// `ids` is what is drawn; `sticky` rows stay where they are in the window.
function stand({ ids, y = 0, sticky = [], folded = [], bar = 0, extra = {} }) {
  const VH = 800, H = 100;
  let list = ids, scroll = y, under = 0; // `under`: height not yet drawn below the rows
  const style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; }, getPropertyValue(k) { return this[k] || ''; } };
  const view = { id: 'view', style, closest: () => null };
  const fold = { closest: s => (s === 'details:not([open])' ? fold : null), parentElement: view }; // a closed <details>
  const held = () => parseFloat(view.style['--hold']) || 0; // room after the content, swallowed first by a short page
  const tall = () => Math.max(VH, list.length * H + H - under + held());
  const at = () => (scroll = Math.max(0, Math.min(scroll, tall() - VH)));
  Object.defineProperty(view, 'offsetHeight', { get: tall });
  const rowOf = id => ({
    tagName: 'LI', dataset: { key: id }, textContent: id, parentElement: folded.includes(id) ? fold : view,
    matches: () => false, closest: () => null, contains: () => false, getAttribute: () => null,
    get isConnected() { return els.includes(this); },
    getBoundingClientRect() {
      const i = list.indexOf(id), top = sticky.includes(id) ? 0 : H + i * H - at();
      return { top, bottom: top + H, height: H };
    },
  });
  let els = list.map(rowOf);
  const root = { style: {}, get scrollHeight() { return tall(); } };
  const context = {
    $: () => view, unhold: null, innerHeight: VH,
    get scrollY() { return at(); },
    scrollTo: o => { scroll = o.top; at(); },
    requestAnimationFrame: f => f(),
    getComputedStyle: e => ({ position: sticky.includes(e.textContent) ? 'sticky' : 'static', scrollPaddingTop: `${bar}px` }),
    document: { documentElement: root, querySelectorAll: () => els },
    ...extra,
  };
  const box = vm.createContext(Object.defineProperties({}, Object.getOwnPropertyDescriptors(context)));
  vm.runInContext(HELPER, box);
  return {
    box, view, root,
    draw(next) { at(); list = next; els = list.map(rowOf); },
    grow(next) { at(); list = next; }, // taller, with the same elements on the page
    squeeze(px) { under = px; },
    top: id => rowOf(id).getBoundingClientRect().top,
    get y() { return at(); },
  };
}
const ROWS20 = Array.from({ length: 20 }, (_, i) => `r${i}`);
// Redraws `from` as `to` at scroll y and says how far each named row moved on screen.
function redraw(from, to, y, watch, opts) {
  const p = stand({ ids: from, y, ...opts }), before = watch.map(p.top);
  p.box.keepPlace(() => p.draw(to));
  return { p, moved: watch.map((id, i) => p.top(id) - before[i]) };
}
const FOOT = 20 * 100 + 100 - 800;

test('something new above, while at the foot, leaves the rows on screen where they were', () => {
  const r = redraw(ROWS20, ['new', ...ROWS20], FOOT, ['r13', 'r19']);
  assert.deepEqual(r.moved, [0, 0]);
  assert.equal(r.p.y, FOOT + 100);
  assert.equal(r.p.root.style.overflowAnchor, '', 'the browser’s own anchoring is back on afterwards');
});

test('something leaving above, while at the foot, does the same', () => {
  assert.deepEqual(redraw(ROWS20, ROWS20.slice(1), FOOT, ['r13', 'r19']).moved, [0, 0]);
});

test('something leaving below the rows, at the very foot, holds the page’s height so they stay', () => {
  const r = redraw(ROWS20, ROWS20.slice(0, -1), FOOT, ['r13', 'r18']);
  assert.deepEqual(r.moved, [0, 0]);
  assert.ok(parseFloat(r.p.view.style['--hold']) > 0);
});

test('on a page that all but fits the window, the room held is exactly what keeps the rows there', () => {
  const ids = ROWS20.slice(0, 9); // 1000px in an 800px window
  const r = redraw(ids, ids.slice(0, 3), 200, ['r1']);
  assert.deepEqual(r.moved, [0]);
  assert.equal(r.p.y, 200);
  assert.equal(r.p.root.scrollHeight, 1000);
});

// A min-height on the screen was shared out between the Inbox's rows, above the list (22px on the phone, 27 Dec).
test('the height held at the foot can only go after the content, never above a list', () => {
  assert.equal(style('.hf-main', 'display', 390), 'flex');
  assert.equal(style('.hf-main', 'flex-direction', 390), 'column');
  for (const w of [390, 1100, 1440]) {
    assert.equal(style('.hf-main::after', 'height', w), 'var(--hold, 0px)');
    assert.equal(style('.hf-main::after', 'flex', w), 'none');
    assert.equal(style('.hf-main::after', 'content', w), '""');
  }
  assert.match(HELPER, /setProperty\('--hold'/);
  assert.doesNotMatch(HELPER, /minHeight|min-height:/);
});

test('at the very top the owner stays at the top, so what is new shows', () => {
  const r = redraw(ROWS20, ['new', ...ROWS20], 0, ['r0']);
  assert.equal(r.p.y, 0);
  assert.deepEqual(r.moved, [100]);
});

test('a row that jumps to the top of its list is not followed', () => {
  const to = ['r11', ...ROWS20.filter(x => x !== 'r11')];
  // r11 is the first row on screen; following it would throw the page up to the head.
  const r = redraw(ROWS20, to, 1200, ['r14', 'r17']);
  assert.equal(r.p.y, 1200);
  assert.deepEqual(r.moved, [0, 0]);
});

test('a row in a sticky column is not what the page holds on to', () => {
  const ids = ['fact', ...ROWS20];
  assert.deepEqual(redraw(ids, ['fact', 'new', ...ROWS20], 1200, ['r16'], { sticky: ['fact'] }).moved, [0]);
});

// The Overview at 390 (27 Dec): the closed “Money and facts” fold’s rows lie, by position, over the Recent list.
test('a row inside a closed fold, which the owner can’t see, is not held on to', () => {
  // r12 is in the fold, so it stays where it is while the rows in view move down past it.
  const to = [...ROWS20.slice(0, 13), 'new', ...ROWS20.slice(13)];
  assert.deepEqual(redraw(ROWS20, to, 1200, ['r13', 'r18'], { folded: ['r11', 'r12'] }).moved, [0, 0]);
});

test('the row held is the first one clear of the bar at the top, not one partly under it', () => {
  // r12's top is 30px down, under a 64px bar; a row arriving after it must not push the rows in view.
  const to = [...ROWS20.slice(0, 13), 'new', ...ROWS20.slice(13)];
  assert.deepEqual(redraw(ROWS20, to, 1270, ['r13', 'r18'], { bar: 64 }).moved, [0, 0]);
});

// The Overview at 390 (27 Dec): a section drawn afresh takes its real height in the layout after the next frame's
// callbacks. With the browser's anchoring handed back inside them, it pulled the page down with the growth.
test('a section that takes its real height a frame late is corrected by us, not by the browser', () => {
  const frames = [];
  const p = stand({ ids: ROWS20, y: FOOT, extra: { requestAnimationFrame: f => frames.push(f) } });
  const frame = () => frames.splice(0).forEach(f => f());
  const before = p.top('r13');
  p.box.keepPlace(() => p.draw(ROWS20));
  frame();
  assert.equal(p.root.style.overflowAnchor, 'none', 'still ours while the first frame lays out');
  p.grow(['late', ...ROWS20]); // that layout: a section above is now taller
  frame();
  assert.equal(p.top('r13') - before, 0);
  assert.equal(p.root.style.overflowAnchor, '');
});

// The Overview at 390 again: the redrawn section starts at the old one's height and is shorter once drawn, so the
// browser pulls the scroll back to the new end of the page. That was taken for the owner scrolling.
test('a section that turns out shorter a frame later, at the foot, still leaves the rows where they were', () => {
  const frames = [];
  const p = stand({ ids: ROWS20, y: FOOT, extra: { requestAnimationFrame: f => frames.push(f) } });
  const frame = () => frames.splice(0).forEach(f => f());
  const before = p.top('r13');
  p.box.keepPlace(() => p.draw(ROWS20));
  frame();
  p.grow(ROWS20.slice(0, -1));
  frame();
  assert.equal(p.top('r13') - before, 0);
  assert.equal(p.root.style.overflowAnchor, '');
});

// The Office when a task finishes (27 Dec): its rooms first stand at a guessed height, so room was held for a page
// that only looked too short, and stayed under it as blank once they took their real height.
test('room held against a too-short first layout is given back when the page grows', () => {
  const frames = [];
  const p = stand({ ids: ROWS20, y: FOOT, extra: { requestAnimationFrame: f => frames.push(f) } });
  const frame = () => frames.splice(0).forEach(f => f());
  const before = p.top('r13');
  p.box.keepPlace(() => { p.draw(ROWS20); p.squeeze(600); });
  assert.ok(parseFloat(p.view.style['--hold']) > 0, 'held while the page looks short');
  frame();
  p.squeeze(0);
  frame();
  assert.equal(p.view.style['--hold'], undefined);
  assert.equal(p.root.scrollHeight, FOOT + 800);
  assert.equal(p.top('r13') - before, 0);
});

// The screens' own redraws, with keepPlace the real one: each must come through it.
const MORE = ['new', ...ROWS20];

test('the Inbox: an item arriving on a refresh leaves the rows at the foot where they were', () => {
  let p, n = 0;
  const S = { active: true, open: null, dock: 'ready' };
  p = stand({ ids: ROWS20, y: FOOT, extra: { S, state: null, sync: () => {}, list: () => Array.from({ length: n++ }, (_, i) => ({ id: i })), render: () => p.draw(MORE), patch: () => {} } });
  Object.assign(p.box.document, { activeElement: null, querySelector: () => null });
  vm.runInContext(cut('  function show(key, { refreshing } = {}) {', '\n  }\n'), p.box);
  const before = p.top('r19');
  p.box.show(null, { refreshing: true });
  assert.equal(p.top('r19'), before);
});

test('the Office: a task starting, which redraws the whole room, leaves what is on screen where it was', () => {
  let p;
  const floors = [{ a: 'demo', desks: [{ key: 'backend' }] }];
  p = stand({ ids: ROWS20, y: FOOT });
  p.view.querySelector = s => (s === ':scope > .hf-body.office' ? {} : null);
  Object.defineProperty(p.view, 'innerHTML', { set() { p.draw(MORE); } });
  Object.assign(p.box, {
    model: () => ({ C: {}, floors, off: [] }), sig: '', shown: null, lines: null, timer: null, HOLD: 0, defs: '',
    head: () => '', board: () => '', idle: () => '', empty: () => '', patch: () => {}, watch: () => {}, linesOf: () => '',
    clearTimeout: () => {}, setTimeout: () => 0, place: () => 'office', state: {},
  });
  vm.runInContext(cut("  function show() {\n    const view = $('view');\n    const { C, floors, off }", '\n  }\n'), p.box);
  const before = p.top('r19');
  p.box.show();
  assert.equal(p.top('r19'), before);
});

test('a project or task page: a section that grows above leaves the rows on screen where they were', () => {
  const p = stand({ ids: ROWS20, y: FOOT });
  const region = { contains: () => false, querySelector: () => null, querySelectorAll: () => [], replaceWith: () => p.draw(MORE) };
  Object.assign(p.box, {
    keepHeight: () => {}, CSS: { escape: s => s },
    document: Object.assign(p.box.document, { activeElement: null, createElement: () => ({ content: { firstElementChild: {} }, set innerHTML(v) {} }) }),
  });
  vm.runInContext(cut('function patchRegions(root, regions, parts, fill) {', '\n}\n'), p.box);
  const before = p.top('r19');
  p.box.patchRegions({ querySelector: () => region }, [['list', 'new words']], new Map());
  assert.equal(p.top('r19'), before);
});

test('every other screen that redraws itself goes through keepPlace too', () => {
  for (const [name, from] of [['Settings', '  // Replace a section whose words changed, unless it is being typed in'],
    ['Activity', '  function draw() {\n    const d = data(), view = $(\'view\');'], ['Projects', "    const box = root?.querySelector('.pj-list:not([aria-busy])');"],
    ['Effectiveness', '  async function show(refreshing, wait) {\n    p = fromHash();']]) {
    assert.match(cut(from, '\n  }\n'), /keepPlace\(/, name);
  }
});

test('a section drawn afresh off the screen starts from the old one’s height, not a guess that shortens the page', () => {
  const el = { matches: () => true, style: {}, querySelectorAll: () => [] };
  const old = { matches: () => true, clientHeight: 1000, querySelectorAll: () => [] };
  Function('getComputedStyle', `${cut('function keepHeight(old, el) {', '\n}\n')} return keepHeight;`)(() => ({ paddingTop: '10px', paddingBottom: '10px' }))(old, el);
  assert.equal(el.style.containIntrinsicBlockSize, 'auto 980px');
});

test('the Overview’s checklist is its own region, so news under “Now” doesn’t redraw it', () => {
  assert.match(cut('function roundCard(p) {', '\n}\n'), /<section class="p-sec m-round" data-r="round">/);
  assert.match(APP, /\[\['round', roundCard\(p\)\], \['now', now\(p, S, own\)\]/);
});

test('Activity keeps the rows and days already there instead of swapping the whole feed', () => {
  const merge = Function(`${cut('  function merge(parent, nodes) {', '\n  }\n')} return merge;`)();
  const parent = { children: [], insertBefore(n, at) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); this.children.splice(at ? this.children.indexOf(at) : this.children.length, 0, n); } };
  const make = name => ({ name, remove() { parent.children.splice(parent.children.indexOf(this), 1); } });
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(make);
  parent.children.push(a, b, c);
  let moves = 0;
  const insert = parent.insertBefore;
  parent.insertBefore = function (...x) { moves++; insert.apply(this, x); };
  merge(parent, [d, a, b]);
  assert.deepEqual(parent.children, [d, a, b]);
  assert.equal(moves, 1, 'only the new one is put in');
  assert.doesNotMatch(cut('  function draw() {\n    const d = data(), view = $(\'view\');', '\n  }\n'), /box\.innerHTML/);
});
