// A model whose own allowance runs out (Fable) hands its agents to a stand-in (Opus 5.5) until it resets.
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

const MSG = "You've hit your Fable limit · resets Dec 22, 2am (Australia/Sydney). Switch to another model, or manage usage credits at https://claude.ai/settings/usage, to continue.";
const NOW = new Date(2026, 11, 19, 14, 0).getTime();

test('a Fable limit moves Fable agents to Opus 5.5 until the reset, and nothing else', () => {
  const args = ['-p', '--model', 'claude-fable-5-2', '--effort', 'high'];
  assert.equal(models.swapArgs(args), args, 'untouched before any limit');
  assert.equal(models.noteLimit('API Error: 529 overloaded', { now: NOW }), '');
  assert.equal(models.noteLimit(MSG, { now: NOW }), 'fable');
  assert.equal(models.outUntil('claude-fable-5-2', NOW), new Date(2026, 11, 22, 2, 0).getTime());
  assert.equal(models.effective('claude-fable-5-2', NOW), 'claude-opus-5-5');
  assert.equal(models.effective('claude-opus-5-5', NOW), 'claude-opus-5-5');
  assert.equal(models.effective('sonnet', NOW), 'sonnet');
  assert.equal(models.effective('claude-fable-5-2', new Date(2026, 11, 22, 3, 0).getTime()), 'claude-fable-5-2', 'back once it resets');
  // swapArgs reads the real clock, so for it re-record the same limit as still running now.
  models.noteLimit(MSG, { resetsAt: Date.now() / 1000 + 3600 });
  assert.deepEqual(models.swapArgs(args).slice(1, 3), ['--model', 'claude-opus-5-5']);
});

test('the API reset time wins, and modelFallback can name another stand-in or turn it off', () => {
  models.noteLimit(MSG, { now: NOW, resetsAt: NOW / 1000 + 3600 });
  assert.equal(models.outUntil('fable', NOW), NOW + 3600_000);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ modelFallback: { fable: 'sonnet' } }));
  assert.equal(models.effective('claude-fable-5-2', NOW), 'sonnet');
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ modelFallback: 'off' }));
  assert.equal(models.effective('claude-fable-5-2', NOW), 'claude-fable-5-2');
});

test('a run with no --model gets the stand-in while claude\'s own default (Fable) is out', () => {
  fs.writeFileSync(path.join(root, 'config.json'), '{}');
  fs.rmSync(path.join(root, 'model-limits.json'), { force: true });
  const args = ['-p', 'do it'];
  assert.equal(models.swapArgs(args), args, 'untouched while Fable is fine');
  models.noteLimit(MSG, { now: Date.now() - 1000, resetsAt: Date.now() / 1000 + 3600 });
  assert.deepEqual(models.swapArgs(args), ['--model', 'claude-opus-5-5', '-p', 'do it']);
  assert.deepEqual(models.defaultArgs(), ['--model', 'claude-opus-5-5']);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ claudeDefaultModel: 'claude-opus-5-5' }));
  assert.equal(models.swapArgs(args), args, 'nothing to do when the default is not Fable');
});
