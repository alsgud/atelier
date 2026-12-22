// What a launch gets when the task says little: the model for its role (never claude's own default), and only the
// toolkit's MCP servers unless the task or config.json says otherwise.
//   node --test test/model-defaults.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-modeldefaults-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
const project = await import('../lib/project.mjs');
const runner = await import('../lib/runner.mjs');
const toolkit = await import('../lib/toolkit.mjs');
const { config, paths } = await import('../lib/home.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const launch = (m, cfg = config()) => runner.claudeArgs({ id: 't1', ...m }, root, '#1', cfg);
const model = m => { const a = launch(m); return a[a.indexOf('--model') + 1]; };
const strict = (m, cfg) => launch(m, cfg).includes('--strict-mcp-config');
const browser = m => {
  fs.rmSync(path.join(root, 'mcp.json'), { force: true });
  if (!launch(m).some(a => a.startsWith('--mcp-config='))) return false;
  return 'playwright' in JSON.parse(fs.readFileSync(path.join(root, 'mcp.json'), 'utf8')).mcpServers;
};

project.init('app', { roster: 'team', trust: 'strict' });

test('a role with no model named runs on its default: Sonnet for routine work, Opus for judging and design', () => {
  assert.equal(model({ project: 'app', role: 'backend' }), 'sonnet');
  assert.equal(model({ project: 'app', role: 'designer' }), 'opus');
  assert.equal(model({ role: 'backend' }), 'sonnet', 'no project');
});

test('an unlisted role gets the pinned default, and a task with no role is the builder\'s', () => {
  assert.equal(model({ project: 'app', role: 'persona' }), 'claude-opus-5-6');
  assert.equal(model({}), 'sonnet');
  assert.equal(model({ project: 'app' }), 'sonnet');
});

test('the task\'s model beats the roster\'s, which beats the team\'s, which beats the role default', () => {
  const p = project.load('app');
  p.model = { id: 'claude-haiku-5-5' };
  project.save(p);
  assert.equal(model({ project: 'app', role: 'backend' }), 'claude-haiku-5-5');
  p.roster = p.roster.map(r => r.role === 'backend' ? { ...r, model: 'opus' } : r);
  project.save(p);
  assert.equal(model({ project: 'app', role: 'backend' }), 'opus');
  assert.equal(project.roleModel('app', 'backend'), 'opus', 'the lookup says what the launch does');
  assert.equal(model({ project: 'app', role: 'backend', model: 'sonnet' }), 'sonnet');
});

test('strict MCP is on by default, and a task naming connectors turns it off', () => {
  assert.ok(strict({ role: 'designer' }));
  assert.ok(strict({ role: 'designer', tools: 'playwright' }));
  assert.deepEqual(toolkit.unknown('connectors, playwright'), [], 'atelier add --tools connectors is accepted');
  assert.match(toolkit.describe(), /^connectors /m);
  assert.ok(!strict({ role: 'designer', tools: 'connectors' }));
  assert.ok(!strict({ role: 'backend', tools: 'threejs,connectors' }));
});

test('"strictMcp": false in config.json turns strict MCP off', () => {
  fs.writeFileSync(paths.config, JSON.stringify({ strictMcp: false }));
  assert.ok(!strict({ role: 'designer' }));
  fs.writeFileSync(paths.config, '{}');
  assert.ok(strict({ role: 'designer' }));
});

test('the headless browser loads only when a task asks for it', () => {
  for (const role of ['designer', 'frontend', 'reviewer', 'auditor']) assert.ok(!browser({ role }), role);
  assert.ok(browser({ role: 'designer', tools: 'playwright' }));
});
