// A task's spend and live progress from its run logs (lib/usage.mjs). One status call reads inside cards.hold(),
// where a run folder is listed once however many ask, and not at all for live progress of a task that isn't running:
// what comes back must be the same as reading plainly. Runs in a throwaway ATELIER_HOME.
//   node --test test/usage.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-usage-hold-'));
process.env.ATELIER_HOME = root;
const cards = await import('../lib/card.mjs');
const usage = await import('../lib/usage.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const dir = path.join(root, 'runs', 'live1');
fs.mkdirSync(dir, { recursive: true });
const tokens = { input_tokens: 100, output_tokens: 0 };
const log = (name, ...lines) => fs.writeFileSync(path.join(dir, name), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
log('iter-01.jsonl', { type: 'result', usage: tokens, total_cost_usd: 1 });
log('iter-02.jsonl', { type: 'assistant', message: { id: 'm', model: 'opus', usage: tokens, content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'a/lib/x.mjs' } }] } });
const running = { id: 'live1', status: 'running' };
const done = { id: 'live1', status: 'done' };
const events = [{ id: 'live1', type: 'iteration', msg: '#1 progressed · check fail' }];
const HISTORY = [{ n: 1, outcome: 'progressed', check: 'fail' }];

const figures = () => ({ runs: usage.runs('live1').map(r => [r.file, r.cost, r.tokens]), task: usage.forTask(running), live: usage.live(running, events), finished: usage.live(done, events), none: usage.live({ id: 'nothing', status: 'running' }) });

test('spend and live progress are the same inside one call as read plainly', () => {
  for (const f of [figures(), cards.hold(figures), cards.hold(() => { figures(); return figures(); })]) {
    assert.deepEqual(f.runs, [['iter-01.jsonl', 1, 100], ['iter-02.jsonl', 0, 100]]);
    assert.equal(f.task.cost, 1);
    assert.equal(f.task.liveCost, 1);
    assert.deepEqual(f.live.history, HISTORY);
    assert.equal(f.live.current.n, 2);
    assert.equal(f.live.current.edited, 1);
    assert.deepEqual(f.live.current.recent, ['Editing x.mjs']);
    assert.deepEqual(f.finished, { history: HISTORY, current: null });
    assert.deepEqual(f.none, { history: [], current: null });
  }
});

test('one call lists a run folder once, and live progress of a finished task does not look at it', () => {
  const real = fs.readdirSync;
  let listed = 0;
  fs.readdirSync = (p, ...r) => { if (path.resolve(String(p)) === dir) listed++; return real(p, ...r); };
  try {
    usage.live(done, events);
    assert.equal(listed, 0);
    cards.hold(() => { usage.runs('live1'); usage.forTask(running); usage.live(running, events); usage.live(running, events); });
    assert.equal(listed, 1);
    usage.runs('live1');
    assert.equal(listed, 2, 'listed again by the next call');
  } finally { fs.readdirSync = real; }
});
