// Proof pictures in the Inbox keep opening after an item waits overnight. Covers lib/inbox.mjs proofFor, through
// queueFor: the signed evidence URLs are kept between reads, but no longer than an hour, so they are re-signed well
// before a view signature expires (12-24 h), even when no evidence file changed.
//   node --test test/inbox-proof-ttl.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-proof-ttl-'));
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
const { paths } = await import('../lib/home.mjs');
const inbox = await import('../lib/inbox.mjs');

after(() => fs.rmSync(home, { recursive: true, force: true }));

test('a proof URL is re-signed once it is an hour old, and reused until then', t => {
  const evidence = path.join(paths.runs, 't1', 'evidence');
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, 'shot.png'), 'png');
  // Each signing differs, as a signature with an expiry does.
  let signed = 0;
  inbox.setViews({ port: () => 4748, sign: () => `sig${++signed}` });
  const summary = {
    alias: 'p', gates: {}, findings: [],
    tasks: [{ id: 't1', title: 'Task', criteria: 'AC-1', status: 'done' }],
    criteria: [{ id: 'AC-1', status: 'awaiting-owner', statement: 'It works' }],
  };
  const url = () => inbox.queueFor(summary).find(x => x.kind === 'owner-criterion').proof.files[0].url;

  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T20:00:00Z') });
  const first = url();
  assert.equal(first, '/evidence/sig1/t1/shot.png');
  t.mock.timers.tick(3_600_000 - 1);
  assert.equal(url(), first);
  t.mock.timers.tick(1);
  assert.equal(url(), '/evidence/sig2/t1/shot.png');
});
