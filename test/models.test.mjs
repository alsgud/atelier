// A model whose own allowance runs out (Fable) hands its agents to a stand-in (Opus 5.6) until it resets.
//   node --test test/models.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-models-'));
process.env.ATELIER_HOME = root;
fs.writeFileSync(path.join(root, 'config.json'), '{}');
const models = await import('../lib/models.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

// The fixture limit is built from the real clock (swapArgs reads it), so it never goes stale:
// NOW is 14:00 today and the limit resets at 2am three days on.
const today = new Date();
const NOW = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 14, 0).getTime();
const RESET = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3, 2, 0);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][RESET.getMonth()];
const MSG = `You've hit your Fable limit · resets ${MON} ${RESET.getDate()}, 2am (Australia/Sydney). Switch to another model, or manage usage credits at https://claude.ai/settings/usage, to continue.`;

test('a Fable limit moves Fable agents to Opus 5.6 until the reset, and nothing else', () => {
  const args = ['-p', '--model', 'claude-fable-5-2', '--effort', 'high'];
  assert.equal(models.swapArgs(args), args, 'untouched before any limit');
  assert.equal(models.noteLimit('API Error: 529 overloaded', { now: NOW }), '');
  assert.equal(models.noteLimit(MSG, { now: NOW }), 'fable');
  assert.equal(models.outUntil('claude-fable-5-2', NOW), RESET.getTime());
  assert.equal(models.effective('claude-fable-5-2', NOW), 'claude-opus-5-6');
  assert.equal(models.effective('claude-opus-5-6', NOW), 'claude-opus-5-6');
  assert.equal(models.effective('sonnet', NOW), 'sonnet');
  assert.deepEqual(models.swapArgs(args).slice(1, 3), ['--model', 'claude-opus-5-6']);
  assert.equal(models.effective('claude-fable-5-2', RESET.getTime() + 3600_000), 'claude-fable-5-2', 'back once it resets');
});

test('the API reset time wins, and modelFallback can name another stand-in or turn it off', () => {
  models.noteLimit(MSG, { now: NOW, resetsAt: NOW / 1000 + 3600 });
  assert.equal(models.outUntil('fable', NOW), NOW + 3600_000);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ modelFallback: { fable: 'sonnet' } }));
  assert.equal(models.effective('claude-fable-5-2', NOW), 'sonnet');
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ modelFallback: 'off' }));
  assert.equal(models.effective('claude-fable-5-2', NOW), 'claude-fable-5-2');
});

test('a run with no --model is pinned to Opus, never claude\'s own default (Fable)', () => {
  fs.writeFileSync(path.join(root, 'config.json'), '{}');
  fs.rmSync(path.join(root, 'model-limits.json'), { force: true });
  const args = ['-p', 'do it'];
  assert.deepEqual(models.swapArgs(args), ['--model', 'claude-opus-5-6', '-p', 'do it']);
  assert.deepEqual(models.defaultArgs(), ['--model', 'claude-opus-5-6']);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ claudeDefaultModel: 'sonnet' }));
  assert.deepEqual(models.defaultArgs(), ['--model', 'sonnet'], 'config can change the pin');
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ claudeDefaultModel: 'claude-fable-5-2' }));
  models.noteLimit(MSG, { now: Date.now() - 1000, resetsAt: Date.now() / 1000 + 3600 });
  assert.deepEqual(models.swapArgs(args), ['--model', 'claude-opus-5-6', '-p', 'do it'], 'a used-up pin gets its stand-in');
});
