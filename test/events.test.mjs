// A windowed read of the event log (sinceMin) must reach back past the newest archive: after two rotations in one
// day, "Decided today" dropped the decisions in the older file. And a rotation that can't rename the log (a reader
// or virus scan holding it) must leave the log where it is: it used to delete it, with every event since the last
// rotation. Runs in a throwaway ATELIER_HOME.
//   node --test test/events.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-events-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_EVENTS_ROTATE_BYTES = '2000';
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

test('a rotation that can\'t rename the log keeps it, and the next emit rotates it', () => {
  const msgsAfter = () => events.history().map(e => e.msg);
  const before = msgsAfter().length;
  const real = fs.renameSync;
  let tries = 0;
  fs.renameSync = (from, to) => {
    if (path.resolve(from) === path.resolve(paths.events)) { tries++; throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); }
    return real(from, to);
  };
  const archivesNow = () => fs.readdirSync(root).filter(f => /^events-\d+\.jsonl$/.test(f)).length;
  const archived = archivesNow();
  try {
    for (let i = 0; i < 40; i++) events.emit('atelier', 'note', `busy ${i} ${'x'.repeat(60)}`);
  } finally { fs.renameSync = real; }
  assert.ok(tries > 0, 'the log passed the limit, so rotation was tried');
  assert.ok(tries <= 40, 'one try per emit: an emit is never held up retrying');
  assert.equal(archivesNow(), archived, 'nothing rotated while the log was held');
  assert.ok(fs.existsSync(paths.events), 'the log is still there');
  const busy = msgsAfter().slice(before);
  assert.deepEqual(busy, Array.from({ length: 40 }, (_, i) => `busy ${i} ${'x'.repeat(60)}`), 'every event kept, in order');
  events.emit('atelier', 'note', 'free again');
  assert.equal(archivesNow(), archived + 1, 'once the log is free, the next emit rotates it');
  assert.deepEqual(msgsAfter().slice(before), [...busy, 'free again']);
});

// inbox.memoOn keys "Decided today" on the log file's signature. The log used to be missing right after every
// rotation, which is one signature ("-") each time, so a count kept after one rotation came back after the next
// without the decisions in between.
test('"Decided today" after a second rotation counts the decisions made between the two', async () => {
  const inbox = await import('../lib/inbox.mjs');
  const archivesNow = () => fs.readdirSync(root).filter(f => /^events-\d+\.jsonl$/.test(f)).length;
  const roll = () => { const n = archivesNow(); while (archivesNow() === n) events.emit('atelier', 'note', 'x'.repeat(200)); };
  roll();
  const before = inbox.decidedToday().length;
  for (let i = 0; i < 3; i++) events.as('owner', () => events.emit('atelier', 'pace', `plan limits: stop at ${80 + i}%`));
  roll();
  assert.ok(fs.existsSync(paths.events), 'a fresh log starts at once');
  assert.equal(inbox.decidedToday().length, before + 3);
  // And inside one page build, whose held read began before the decisions.
  cards.hold(() => {
    events.read();
    roll();
    events.as('owner', () => events.emit('atelier', 'pace', 'plan limits: stop at 90%'));
    roll();
    assert.equal(inbox.decidedToday().length, before + 4);
  });
});

// The test above failed now and then: two just-rotated logs are both empty, and when both were made within one step of
// the file clock their "mtime:size" matched, so the first one's count came back. Same mtime here, so it never depends
// on timing.
test('"Decided today" is right when two fresh logs look identical on disk', async () => {
  const inbox = await import('../lib/inbox.mjs');
  const archivesNow = () => fs.readdirSync(root).filter(f => /^events-\d+\.jsonl$/.test(f)).length;
  const roll = () => { const n = archivesNow(); while (archivesNow() === n) events.emit('atelier', 'note', 'x'.repeat(200)); };
  const stamp = new Date(Math.floor(Date.now() / 1000) * 1000);
  const freshLog = () => { roll(); assert.equal(fs.statSync(paths.events).size, 0); fs.utimesSync(paths.events, stamp, stamp); };
  freshLog();
  const before = inbox.decidedToday().length;
  events.as('owner', () => events.emit('atelier', 'pace', 'plan limits: stop at 91%'));
  freshLog();
  assert.equal(inbox.decidedToday().length, before + 1);
});
