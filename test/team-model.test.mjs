// One model for a whole project: every agent's launch uses it unless the task or the role names its own.
//   node --test test/team-model.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-teammodel-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const runner = await import('../lib/runner.mjs');
const { config } = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const flag = (args, f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };

test('without a team model, roles keep their defaults and rounds the global timeout', () => {
  project.init('opt', { roster: 'team', trust: 'strict' });
  assert.equal(project.teamModel('opt'), null);
  assert.equal(project.roundMs('opt', config()), config().iterationTimeoutMin * 60_000);
  // No team model: the role's default, never claude's own default (Fable).
  assert.equal(flag(runner.claudeArgs({ id: 't1', project: 'opt', role: 'frontend' }, root, '#1', config()), '--model'), 'opus');
  assert.equal(flag(runner.claudeArgs({ id: 't1', project: 'opt', role: 'backend' }, root, '#1', config()), '--model'), 'sonnet');
  assert.equal(flag(runner.claudeArgs({ id: 't1', project: 'opt', role: 'game-designer' }, root, '#1', config()), '--model'), 'claude-opus-5-5', 'unlisted role: the pinned default');
  assert.equal(flag(runner.claudeArgs({ id: 't1' }, root, '#1', config()), '--model'), 'claude-opus-5-5', 'no project, no role');
});

test('agents load only the toolkit MCP servers unless the task asks for connectors', () => {
  assert.ok(runner.claudeArgs({ id: 't1', role: 'builder' }, root, '#1', config()).includes('--strict-mcp-config'));
  assert.ok(!runner.claudeArgs({ id: 't1', role: 'designer', tools: 'connectors' }, root, '#1', config()).includes('--strict-mcp-config'));
});

test('a team model reaches every launch, and a task or role model still wins', () => {
  const p = project.load('opt');
  p.model = { id: 'claude-fable-5-2', effort: 'high', roundMin: 120 };
  project.save(p);
  const args = runner.claudeArgs({ id: 't2', project: 'opt', role: 'frontend' }, root, '#1', config());
  assert.equal(flag(args, '--model'), 'claude-fable-5-2');
  assert.equal(flag(args, '--effort'), 'high');
  assert.equal(project.roundMs('opt', config()), 120 * 60_000);
  const own = runner.claudeArgs({ id: 't3', project: 'opt', role: 'frontend', model: 'sonnet', effort: 'low' }, root, '#1', config());
  assert.equal(flag(own, '--model'), 'sonnet');
  assert.equal(flag(own, '--effort'), 'low');
});

test('the reviewer follows the team model over the stored reviewer dial, but not over its roster model', () => {
  const p = project.load('opt');
  assert.equal(p.reviewer?.model ?? 'opus', 'opus');
  assert.equal(runner.reviewerModel(p).model, 'claude-fable-5-2');
  p.roster = p.roster.map(r => r.role === 'reviewer' ? { ...r, model: 'opus' } : r);
  assert.equal(runner.reviewerModel(p).model, 'opus');
});
