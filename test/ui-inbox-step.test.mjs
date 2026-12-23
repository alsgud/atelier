// Stepping through the Inbox (J, K, Previous, Next) shows the new item from its top. Once the Inbox scrolls as one
// page (task pxjg), a step taken from the foot of a long queue would otherwise leave the new item's title off
// screen. Runs go() from dashboard/app.js as the page runs it; the run in a real browser is in the task's evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(process.env.APP_JS || new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
const piece = (head, close) => {
  const start = SRC.indexOf(head);
  assert.ok(start >= 0, `${head.trim()} is in app.js`);
  const end = SRC.indexOf(close, start);
  assert.ok(end > start, `${head.trim()} ends with ${JSON.stringify(close)}`);
  return SRC.slice(start, end + close.length);
};

// One step from `open`, with what happens recorded in order: the screen is redrawn when the transition's update ends.
async function step(d, open, ids = ['a', 'b', 'c']) {
  const log = [];
  const ctx = {
    S: { active: true, open, ghost: null },
    list: () => ids.map(id => ({ id })),
    transition: (kind, update) => { log.push(`start ${kind}`); update(); log.push('drawn'); return Promise.resolve(); },
    dropGhost: () => {}, setHash: () => {}, focusTitle: () => {},
    scrollTo: o => log.push(`scroll ${o.top}`),
  };
  vm.createContext(ctx);
  vm.runInContext(`${piece('  const toTop = ', '; };\n')}${piece('  function go(d) {', '\n  }\n')}this.go = go;`, ctx);
  ctx.go(d);
  await Promise.resolve();
  return { log, open: ctx.S.open };
}

test('Next and Previous open the item from the top of the page, as part of the same change', async () => {
  assert.deepEqual(await step(1, 'a'), { open: 'b', log: ['start next', 'scroll 0', 'drawn'] });
  assert.deepEqual(await step(-1, 'b'), { open: 'a', log: ['start prev', 'scroll 0', 'drawn'] });
});

test('stepping round the end of the queue starts at the top too', async () => {
  assert.deepEqual(await step(1, 'c'), { open: 'a', log: ['start next', 'scroll 0', 'drawn'] });
  assert.deepEqual(await step(-1, 'a'), { open: 'c', log: ['start prev', 'scroll 0', 'drawn'] });
});

test('with only one item there is nowhere to step, so the page stays where it is', async () => {
  assert.deepEqual(await step(1, 'a', ['a']), { open: 'a', log: [] });
});
