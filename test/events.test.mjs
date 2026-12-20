// A windowed read of the event log (sinceMin) must reach back past the newest archive: after two rotations in one
// day, "Decided today" dropped the decisions in the older file. Runs in a throwaway ATELIER_HOME.
//   node --test test/events.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-events-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
const events = await import('../lib/events.mjs');
const cards = await import('../lib/card.mjs');
const { paths } = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const line = (msg, hoursAgo) => JSON.stringify({ ts: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), id: 'atelier', type: 'note', msg }) + '\n';

test('a windowed read includes every archive that reaches into the window', () => {
  // Three archives, named by the offset of their first byte, then the live log.
  let base = 0;
  for (const text of [line('yesterday', 30) + line('first', 20), line('second', 15) + line('third', 12), line('fourth', 8)]) {
    fs.writeFileSync(path.join(root, `events-${base}.jsonl`), text);
    base += Buffer.byteLength(text);
  }
  fs.writeFileSync(paths.events, line('fifth', 1));

  const msgs = opts => events.read(opts).map(e => e.msg);
  const day = ['first', 'second', 'third', 'fourth', 'fifth'];
  assert.deepEqual(msgs({ sinceMin: 24 * 60 }), day, 'oldest first, nothing from before the window');
  assert.deepEqual(msgs({ sinceMin: 10 * 60 }), ['fourth', 'fifth']);
  assert.deepEqual(msgs(), ['fourth', 'fifth'], 'without a window: the newest archive and the live log, as before');
  // One page build reads the log several times with different windows: none may change what the next one gets.
  cards.hold(() => {
    assert.deepEqual(msgs({ sinceMin: 24 * 60 }), day);
    assert.deepEqual(msgs(), ['fourth', 'fifth']);
    assert.deepEqual(msgs({ sinceMin: 24 * 60 }), day);
  });
});
