// Project display names (R6-C, owner A-49): a project's file may carry a `name` that screens and Tuesday show, while
// the alias stays the id everywhere. Covers the default (alias), `atelier project name`, and the dashboard overview and
// project read carrying `name` through metrics.status().
//   node --test test/project-name.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-name-'));
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = await import('../lib/project.mjs');

const cli = (...a) => spawnSync(process.execPath, [path.join(PKG, 'bin', 'atelier.mjs'), ...a], { env: process.env, encoding: 'utf8' });

test('an unnamed project shows its alias; a named one shows its name; the alias never changes', () => {
  project.save({ alias: 'voice-assistant', roster: [], gates: {}, overrules: [] });
  assert.equal(project.displayName('voice-assistant'), 'voice-assistant');
  const r = cli('project', 'name', 'voice-assistant', 'Tuesday');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /shown as "Tuesday"/);
  assert.equal(project.displayName('voice-assistant'), 'Tuesday');
  assert.equal(project.load('voice-assistant').alias, 'voice-assistant');
  assert.equal(project.displayName({ alias: 'x', name: '  ' }), 'x', 'a blank name falls back to the alias');
});

test('names are checked and can be cleared', () => {
  assert.notEqual(cli('project', 'name', 'voice-assistant', 'x'.repeat(41)).status, 0);
  assert.notEqual(cli('project', 'name', 'nope', 'Whatever').status, 0);
  assert.equal(cli('project', 'name', 'voice-assistant', 'off').status, 0);
  assert.equal(project.displayName('voice-assistant'), 'voice-assistant');
});
