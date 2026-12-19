// Atelier's own kits (kits/) ship with the repo: visual roles get the three.js kit by default, and a run loads it
// as a plugin folder that really exists and holds its skill.
//   node --test test/toolkit-kits.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kitFor, args } from '../lib/toolkit.mjs';

test('visual roles get the three.js kit; others do not', () => {
  for (const role of ['designer', 'frontend', 'gameplay']) assert.ok(kitFor(role).includes('threejs'), role);
  assert.ok(!kitFor('backend').includes('threejs'));
  assert.ok(kitFor('backend', 'threejs').includes('threejs'), 'a task can still add it');
});

test('the kit loads as a plugin folder with its skill in it', () => {
  const a = args(['threejs']);
  const i = a.indexOf('--plugin-dir');
  assert.ok(i >= 0, 'passes --plugin-dir');
  const dir = a[i + 1];
  assert.ok(fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json')));
  const skill = fs.readFileSync(path.join(dir, 'skills', 'threejs', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\r?\nname: threejs\r?\ndescription: /);
});
