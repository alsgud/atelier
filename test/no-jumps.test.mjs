// The screen never moves by itself, also at the bottom (the owner: "scrolling all the way down … does it too", fix it
// across the whole app). The causes were the shell's, shared by every screen: the hidden line that reads news out
// stuck 1 px out under the page, so every screen scrolled and the sidebar shifted; on the phone a short screen was
// 93 px taller than the window; and nothing stopped the browser bouncing the whole page at its end. Reads the style
// sheets in the order index.html links them and adds the shell up as a browser does. The run in a real browser, over
// every screen at 1440 and 390, is in the task's evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
