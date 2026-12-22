// atelier project status names the model each role will really start on (lib/metrics.mjs).
//   node --test test/metrics-models.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-metricsmodels-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const metrics = await import('../lib/metrics.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('each roster line and the reviewer header name the roster, team or default model', () => {
  project.init('app', { roster: 'team', trust: 'strict' });
  const shown = () => metrics.render(metrics.status('app')).split('\n');
  const line = role => shown().find(l => l.startsWith(`  ${role} `));
  assert.match(line('backend'), /\[sonnet, default\] owns /);
  assert.match(line('designer'), /\[opus, default\] owns /);
  assert.match(line('reviewer'), /\[opus, default\] owns /);

  const p = project.load('app');
  p.model = { id: 'claude-haiku-5-5', effort: 'medium' };
  p.roster = p.roster.map(r => r.role === 'backend' ? { ...r, model: 'opus' } : r);
  project.save(p);
  assert.match(line('backend'), /\[opus\] owns /);
  assert.match(line('designer'), /\[claude-haiku-5-5, team model\] owns /);
  assert.match(line('reviewer'), /\[claude-haiku-5-5, team model\] owns /, 'the team model beats the reviewer dial, as at launch');
  assert.match(shown()[1], /reviewer: claude-haiku-5-5 \(medium\)$/);
});
