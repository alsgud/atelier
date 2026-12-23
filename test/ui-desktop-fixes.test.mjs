// The PC fixes the owner asked for on 23 Dec: the page is the Inbox's only vertical scroll (no queue column or
// command box scrolling inside it), and dragging with a mouse highlights no chrome and lifts no link or picture,
// while text the owner copies stays selectable. Read from the stylesheets index.html loads, per screen width;
// the run in a real browser is in the task's evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL(`../dashboard/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SHEETS = [...read('index.html').matchAll(/rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);

// Every style rule as { selectors, body, media }: enough CSS for these files (@media and @keyframes blocks).
function rules(css) {
  const out = [], src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (from, media) => {
    let i = from, head = '';
    while (i < src.length) {
      const c = src[i++];
      if (c === '}') return i;
      if (c === ';') { head = ''; continue; }
      if (c !== '{') { head += c; continue; }
      const h = head.trim(); head = '';
      if (h.startsWith('@media')) { i = walk(i, [...media, h.slice(6).trim()]); continue; }
      if (h.startsWith('@')) { i = walk(i, [...media, 'never']); continue; }
      const end = src.indexOf('}', i);
      out.push({ selectors: split(h), body: src.slice(i, end), media });
      i = end + 1;
    }
    return i;
  };
  walk(0, []);
  return out;
}
// Split a selector list on its top-level commas (not those inside :is(...)).
function split(list) {
  const out = []; let depth = 0, cur = '';
  for (const c of list) {
    if (c === '(') depth++; else if (c === ')') depth--;
    if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  return [...out, cur.trim()];
}
const ALL = SHEETS.flatMap(f => rules(read(f)));
// Does a rule apply at this window width, with a mouse or with a finger?
const applies = (media, width, mouse) => media.every(q => q !== 'never' && [...q.matchAll(/\(([^)]+)\)/g)].every(([, f]) => {
  const [k, v] = f.split(':').map(s => s.trim());
  if (k === 'min-width') return width >= parseInt(v, 10);
  if (k === 'max-width') return width <= parseInt(v, 10);
  if (k === 'hover') return v === (mouse ? 'hover' : 'none');
  if (k === 'pointer') return v === (mouse ? 'fine' : 'coarse');
  return false;
}));
// The declarations of every applying rule whose last part is this class or element, in any context.
const declared = (name, prop, width, mouse = width >= 768) => ALL
  .filter(r => applies(r.media, width, mouse) && r.selectors.some(s => new RegExp(`(^|[\\s>+~])${name.replace('.', '\\.')}$`).test(s)))
  .flatMap(r => [...r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))].map(m => m[1].trim()));

test('on a PC nothing in the Inbox scrolls by itself: not the queue, not a command, not output', () => {
  for (const width of [768, 1024, 1280, 1440, 1920])
    for (const name of ['.queue', '.m-cmd', '.t-out', '.focus', '.focus-body', '.inbox']) {
      for (const prop of ['overflow', 'overflow-y', 'max-height'])
        assert.deepEqual(declared(name, prop, width).filter(v => !['visible', 'none'].includes(v)), [], `${name} ${prop} at ${width}`);
      assert.ok(!declared(name, 'position', width).includes('sticky'), `${name} is not sticky at ${width}`);
    }
});

test('the decision buttons still stick to the foot of the screen, and the item keeps its own height', () => {
  for (const width of [1280, 1440]) {
    assert.ok(declared('.dock', 'position', width).includes('sticky'), `the dock sticks at ${width}`);
    assert.ok(declared('.focus', 'align-self', width).includes('start'), `a long queue doesn't stretch the item at ${width}`);
  }
});

test('the phone keeps its short command and output boxes', () => {
  assert.ok(declared('.m-cmd', 'max-height', 390).includes('240px'));
  assert.ok(declared('.t-out', 'max-height', 390).includes('420px'));
  assert.deepEqual(declared('.focus', 'align-self', 390), []);
});

test('with a mouse, dragging highlights no chrome and lifts no link or picture; phones are left alone', () => {
  assert.ok(declared('body', 'user-select', 1440).includes('none'));
  for (const el of ['a', 'img', 'svg']) assert.ok(declared(el, '-webkit-user-drag', 1440).includes('none'), `${el} doesn't lift`);
  assert.deepEqual(declared('body', 'user-select', 390, false), []);
});

test('what the owner copies stays selectable: text boxes, commands, output, code and written bodies', () => {
  for (const name of ['input', 'textarea', '[contenteditable]', 'pre', 'code', '.md', '.doc', '.quote', '.focus-body', '.facts dd', '.m-you'])
    assert.ok(declared(name.replace(/[[\]]/g, '\\$&'), 'user-select', 1440).includes('text'), `${name} is selectable`);
  const off = ALL.find(r => r.selectors.some(s => s.startsWith('.focus-body :is(')));
  assert.ok(off, 'controls inside an item body are turned off again');
  for (const part of ['button', 'summary', 'label', '.section-label', '.frame']) assert.ok(off.selectors[0].includes(part), part);
  assert.match(off.body, /user-select:\s*none/);
});

// Two Docs-tab documents are plain lists rather than rendered markdown, so no body class covers them (pxjg review).
test('a ruling, its source note and a team message can be copied; their numbers and headers need not', () => {
  const on = ALL.filter(r => applies(r.media, 1440, true) && /user-select:\s*text/.test(r.body)).flatMap(r => r.selectors);
  assert.ok(on.includes('.p-rulings .t'), 'ruling text and note');
  assert.ok(on.includes('.p-msg-h + span'), 'message text');
  // The selectors have to keep matching what the page draws.
  const app = read('app.js');
  assert.match(app, /<ol class="p-rulings">[^\n]*<span class="t"><span>\$\{esc\(r\.text\)\}/);
  assert.match(app, /<span class="p-msg-h">[^\n]*<\/time><\/span><span>\$\{esc\(m\.text\)\}<\/span>/);
});

test('the toast is still a drag handle', () => {
  assert.ok(declared('.toast', 'touch-action', 1440).includes('none'));
  assert.ok(declared('.toast', 'user-select', 1440).includes('none'));
});
