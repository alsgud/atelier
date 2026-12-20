// lib/home.mjs agentRoot(): where agents keep their notes (PROGRESS, DECISIONS, QUESTIONS, evidence) and lessons.
// Task nhq5 found agents switched to their own account (config.agentAccount) with agentRoot never written, so they
// were pointed at ~/.atelier, which their account is denied. Covers: agentAccount unset stays one folder as before;
// agentAccount alone means the default root (the one the bridge uses); an explicit agentRoot always wins; and
// lessonsFile() starts the agent-side lessons from the owner-side ones without changing them.
// Throwaway ATELIER_HOME; only path answers are checked for the default root, nothing is made under C:\atelier-agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-home-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_AGENT; // these are owner-side answers, even when an agent runs the suite
const home = await import('../lib/home.mjs');
const bridge = await import('../lib/bridge.mjs');
const { paths, writeJson, agentRoot, agentRunFolder, lessonsFile, DEFAULT_AGENT_ROOT } = home;
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'lessons'), { recursive: true });

test('agentAccount unset: no agent side, notes and lessons stay in ~/.atelier exactly as before', () => {
  writeJson(paths.config, {});
  assert.equal(agentRoot(), '');
  assert.equal(agentRunFolder('t1'), path.join(paths.runs, 't1'));
  assert.equal(paths.lessons, path.join(home.HOME, 'lessons'));
});

test('agentAccount set without agentRoot: the default agent root, the same one the bridge and setup use', () => {
  writeJson(paths.config, { agentAccount: 'atelier-agent' });
  assert.equal(agentRoot(), path.resolve('C:\\atelier-agent'));
  assert.equal(DEFAULT_AGENT_ROOT, bridge.AGENT_ROOT);
  assert.equal(path.resolve(bridge.agentSetup().root), agentRoot(), 'the bridge and the notes agree');
  assert.equal(agentRunFolder('t1'), path.join(agentRoot(), 'runs', 't1'));
  assert.equal(paths.lessons, path.join(agentRoot(), 'lessons'));
  assert.ok(!agentRunFolder('t1').startsWith(home.HOME), 'never inside ~/.atelier');
});

test('an explicit agentRoot wins, with or without agentAccount', () => {
  const mine = path.join(root, 'agent');
  writeJson(paths.config, { agentAccount: 'atelier-agent', agentRoot: mine });
  assert.equal(agentRoot(), mine);
  writeJson(paths.config, { agentRoot: mine });
  assert.equal(agentRoot(), mine);
  assert.equal(agentRunFolder('t1'), path.join(mine, 'runs', 't1'));
});

test('switching agentAccount off again restores one folder', () => {
  writeJson(paths.config, { agentAccount: 'atelier-agent' });
  assert.notEqual(agentRoot(), '');
  writeJson(paths.config, {});
  assert.equal(agentRoot(), '');
  assert.equal(agentRunFolder('t1'), path.join(paths.runs, 't1'));
});

test('lessonsFile: the agent side starts from the owner-side lessons, which are left as they were', () => {
  const mine = path.join(root, 'agent2');
  fs.mkdirSync(path.join(mine, 'lessons'), { recursive: true });
  const owned = path.join(home.HOME, 'lessons', 'proj.md');
  fs.writeFileSync(owned, '# Lessons — proj\n- run tests with the glob\n');
  writeJson(paths.config, { agentAccount: 'atelier-agent', agentRoot: mine });
  const f = lessonsFile('proj');
  assert.equal(f, path.join(mine, 'lessons', 'proj.md'));
  assert.match(fs.readFileSync(f, 'utf8'), /run tests with the glob/);
  fs.appendFileSync(f, '- a new lesson\n');
  assert.equal(lessonsFile('proj'), f);
  assert.match(fs.readFileSync(f, 'utf8'), /a new lesson/, 'an existing agent-side file is kept');
  assert.doesNotMatch(fs.readFileSync(owned, 'utf8'), /a new lesson/, 'the owner-side file is never changed');
  assert.equal(fs.readFileSync(lessonsFile('fresh'), 'utf8'), '# Lessons — fresh\n', 'nothing to start from: a new file');
});

test('lessonsFile with agentAccount unset: the one file in ~/.atelier, made once', () => {
  writeJson(paths.config, {});
  const f = lessonsFile('solo');
  assert.equal(f, path.join(home.HOME, 'lessons', 'solo.md'));
  assert.equal(fs.readFileSync(f, 'utf8'), '# Lessons — solo\n');
});
