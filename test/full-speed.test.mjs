// atelier/scripts/full-speed.mjs, rehearsed before the owner runs it for real: on, on again, off, off with nothing
// saved, --dry-run and an unreadable config, each against a throwaway config.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../atelier/scripts/full-speed.mjs', import.meta.url));
const before = { maxParallel: 3, perProject: 1, pace: { slack: 1 }, blockedModels: ['fable'], defaults: { hours: 3 }, other: 'kept' };

// A home of its own per case. The agent-mode variables go, or the script would read the agent view instead.
function home(config = before) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-full-speed-'));
  const file = path.join(dir, 'config.json');
  const saved = path.join(dir, 'full-speed-before.json');
  fs.writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config));
  const env = { ...process.env, ATELIER_HOME: dir, ATELIER_NO_TICK: '1' };
  delete env.ATELIER_AGENT;
  return {
    dir, file, saved,
    run: (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' }),
    config: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    // Every file and its exact text, to show that nothing at all was written.
    snapshot: () => fs.readdirSync(dir).sort().map(n => [n, fs.readFileSync(path.join(dir, n), 'utf8')]),
  };
}

function ok(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

// How many work at once is the owner's (task 377t): without --pc, on leaves both numbers alone.
const full = { ...before, pace: { slack: 1, enabled: false }, blockedModels: [] };

test('on turns full speed on and leaves every other key alone', () => {
  const h = home();
  ok(h.run('on'));
  assert.deepEqual(h.config(), full);
  assert.ok(fs.existsSync(h.saved));
});

test('on twice keeps the first saved values', () => {
  const h = home();
  ok(h.run('on'));
  const first = fs.readFileSync(h.saved, 'utf8');
  ok(h.run('on'));
  assert.equal(fs.readFileSync(h.saved, 'utf8'), first);
  assert.deepEqual(h.config(), full);
  ok(h.run('off'));
  assert.deepEqual(h.config(), before);
});

test('off puts back exactly what was there and removes the saved file', () => {
  const h = home();
  ok(h.run('on'));
  ok(h.run('off'));
  assert.deepEqual(h.config(), before);
  assert.ok(!fs.existsSync(h.saved));
});

test('off puts back settings that were written out, and ones that were never there', () => {
  for (const start of [{ ...before, pace: { enabled: true }, blockedModels: [] }, { ...before, pace: { enabled: false } }, { other: 'kept', pace: { slack: 1 } }]) {
    const h = home(start);
    ok(h.run('on'));
    ok(h.run('off'));
    assert.deepEqual(h.config(), start);
  }
});

test('off with nothing saved changes nothing', () => {
  const h = home();
  const was = h.snapshot();
  assert.match(ok(h.run('off')), /nothing to put back/);
  assert.deepEqual(h.snapshot(), was);
});

test('--dry-run writes nothing, on or off', () => {
  const h = home();
  let was = h.snapshot();
  assert.match(ok(h.run('on', '--dry-run', '--pc', '6')), /would be: 1 per project, 6 on the whole PC/);
  assert.deepEqual(h.snapshot(), was);
  ok(h.run('on'));
  was = h.snapshot();
  assert.match(ok(h.run('off', '--dry-run')), /would be: 1 per project, 3 on the whole PC/);
  assert.deepEqual(h.snapshot(), was);
});

test('an unreadable config stops with an error and is not overwritten', () => {
  for (const args of [['on'], ['off'], ['on', '--dry-run']]) {
    const h = home('{ "maxParallel": 3,');
    const was = h.snapshot();
    const result = h.run(...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SyntaxError/);
    assert.deepEqual(h.snapshot(), was);
  }
});
