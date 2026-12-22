// The owner's iPhone fixes (23 Dec), from dashboard/index.html and phone.css: the installed app keeps room under the tab
// bar (and everything measured from the bottom moves with it) without the viewport-fit=cover that blurred the top, typing
// never zooms (16px fields on touch screens), and the phone can't zoom in or out while a PC still can. The head script is
// run as the page runs it, over a stand-in browser. No browser engine here, so what a real iPhone draws isn't covered.
//   node --test test/ui-phone-fixes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../dashboard/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const phone = read('phone.css').replace(/\/\*[\s\S]*?\*\//g, '');
// The text inside the braces of the block that starts at `head`.
const block = (css, head) => {
  const at = css.indexOf(head);
  assert.ok(at >= 0, `${head} is in phone.css`);
  let depth = 0;
  for (let i = css.indexOf('{', at), from = i + 1; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && !--depth) return css.slice(from, i);
  }
  assert.fail(`${head} is never closed`);
};

function load({ standalone = false, displayStandalone = false, coarse = true } = {}) {
  const meta = { content: html.match(/<meta name="viewport" content="([^"]*)"/)[1] };
  const attrs = new Set(), listeners = {};
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    navigator: { standalone },
    matchMedia: q => ({ matches: q.includes('standalone') ? displayStandalone : q.includes('coarse') && coarse }),
    document: { querySelector: () => meta, documentElement: { setAttribute: n => attrs.add(n) },
      addEventListener: (type, fn, opts) => { listeners[type] = { fn, opts }; } },
  });
  return { viewport: meta.content, installed: attrs.has('data-installed'), listeners };
}
const noZoom = /width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no/;

test('Safari keeps viewport-fit=cover, the installed app drops it (the blurred top), and neither lets the page scale', () => {
  const safari = load();
  assert.match(safari.viewport, noZoom);
  assert.match(safari.viewport, /viewport-fit=cover/);
  assert.equal(safari.installed, false, 'Safari has its own bottom inset: no extra room');
  for (const how of [{ standalone: true }, { displayStandalone: true }]) {
    const app = load(how);
    assert.match(app.viewport, noZoom);
    assert.doesNotMatch(app.viewport, /viewport-fit/);
    assert.equal(app.installed, true);
  }
});

test('pinch gestures are refused on a touch screen and left alone on a PC', () => {
  const touch = load();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    let refused = false;
    touch.listeners[type].fn({ preventDefault: () => { refused = true; } });
    assert.equal(refused, true, type);
    assert.equal(touch.listeners[type].opts.passive, false, `${type} can be cancelled`);
  }
  assert.deepEqual(Object.keys(load({ coarse: false }).listeners), []);
});

test('phone.css is linked last, so it wins over the sheets it adjusts', () => {
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1]);
  assert.equal(sheets.at(-1), 'phone.css');
});

test('the room under the tab bar is the larger of the inset and the installed floor, never both added', () => {
  assert.match(phone, /:root\s*\{\s*--safe-bottom: env\(safe-area-inset-bottom, 0px\); --tab-gap-installed: \d+px; \}/);
  assert.match(phone, /:root\[data-installed\]\s*\{ --safe-bottom: max\(env\(safe-area-inset-bottom, 0px\), var\(--tab-gap-installed\)\); \}/);
});

test('the bar, the docks, the page’s bottom padding and scroll-padding all move with that room', () => {
  const narrow = block(phone, '@media (max-width: 767px)');
  for (const [selector, property] of [['html', 'scroll-padding-bottom'], ['.tabbar', 'height'], ['.tabbar', 'padding-bottom'],
    ['.hf', 'padding-bottom'], ['.focus', 'min-height'], ['.focus .dock', 'bottom'], ['.t-dock', 'bottom']]) {
    const rule = narrow.split('\n').find(l => l.trim().startsWith(`${selector} {`));
    assert.match(rule || '', new RegExp(`[{;] ${property}: [^;]*var\\(--safe-bottom\\)`), `${selector} ${property}`);
  }
  // Any other sheet that measures from the bottom inset needs its rule repeated here, or it stays behind in the app.
  for (const sheet of fs.readdirSync(dir).filter(f => f.endsWith('.css') && f !== 'phone.css'))
    for (const [, selector] of read(sheet).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*safe-area-inset-bottom[^{}]*\}/g))
      assert.ok(narrow.includes(`${selector.trim()} {`), `phone.css covers ${selector.trim()} from ${sheet}`);
});

test('on touch screens every field is 16px and the page only pans', () => {
  const touch = block(phone, '@media (pointer: coarse)');
  assert.match(touch, /input, textarea, select \{ font-size: 16px !important; \}/);
  assert.match(touch, /:where\(html, body\) \{ touch-action: pan-x pan-y; \}/);
  assert.match(read('mic.css'), /\.toast \{[^}]*touch-action: none/, 'the toast still drags');
});
