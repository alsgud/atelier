// The strict weekly pace (pace.slack) and the owner's block on a model (blockedModels): what is held and until when,
// what a blocked family runs instead, and the lead's watch sitting on team news while the plan is held. Both stay
// dormant with full speed on (pace.enabled false, nothing blocked).
// Runs in a throwaway ATELIER_HOME with fake snapshots; the real CLI for the watch. No agent ever starts.
//   node --test test/plan-pause.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-planpause-'));
const home = process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage'); // pacing never reads the owner's real usage
const ALIAS = `pausetest${process.pid}`;
const WEEK = 7 * 24 * 3600;
const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let limits, models, view;

const config = c => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(c));
// Half way through the week (an even pace is 50% of a 100% ceiling), at `used` percent.
function usage(used) {
  const now = Math.floor(Date.now() / 1000);
  const resets_at = now + WEEK / 2;
  fs.writeFileSync(path.join(home, 'limits.json'), JSON.stringify({ seven_day: { used_percentage: used, resets_at }, five_hour: { used_percentage: 0, resets_at: now + 3600 }, saved_at: now }));
  return { now, start: resets_at - WEEK };
}
const PACE = { fiveHour: 0, sevenDay: 100, spread: true };

before(async () => {
  fs.mkdirSync(path.join(home, 'projects', ALIAS), { recursive: true });
  fs.mkdirSync(path.join(home, 'board'));
  fs.writeFileSync(path.join(home, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
  fs.writeFileSync(path.join(home, 'events.jsonl'), '');
  limits = await import('../lib/limits.mjs');
  models = await import('../lib/models.mjs');
  view = await import('../lib/view.mjs');
});
beforeEach(() => fs.rmSync(path.join(home, 'model-limits.json'), { force: true }));
after(() => {
  for (const c of children) if (c.exitCode === null) c.kill();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a watch may still hold a file */ }
});

test('the weekly slack is 8 points unless pace.slack says otherwise', () => {
  usage(55);
  config({ pace: PACE });
  assert.equal(limits.waitUntil(), 0, '55% is inside 50 + 8');
  const { start } = usage(55);
  config({ pace: { ...PACE, slack: 1 } });
  assert.equal(limits.waitUntil(), start + 0.54 * WEEK + 60, 'past 50 + 1: held until the even line catches up');
  config({ pace: { ...PACE, slack: 0 } });
  const fresh = usage(55).start;
  assert.equal(limits.waitUntil(), fresh + 0.55 * WEEK + 60);
  for (const slack of [null, -1, 'one']) {
    config({ pace: { ...PACE, slack } });
    assert.equal(limits.waitUntil(), 0, `slack ${slack} is not a number of points: 8`);
    assert.equal(limits.slackOf({ slack }), 8);
  }
});

test('with full speed on nothing is held even with slack 1', () => {
  usage(99);
  config({ pace: { ...PACE, slack: 1, fiveHour: 1, enabled: false }, blockedModels: [] });
  assert.equal(limits.waitUntil(), 0);
  assert.doesNotMatch(limits.describe(), /HOLDING|blocked/);
  assert.equal(limits.watchGate()([{ type: 'done' }], () => false), false);
});

test('with nothing blocked, Fable runs as asked', () => {
  for (const extra of [{}, { blockedModels: [] }]) {
    config(extra);
    assert.equal(models.blocked('claude-fable-5-2'), false);
    assert.equal(models.effective('claude-fable-5-2'), 'claude-fable-5-2');
    const args = ['--model', 'fable'];
    assert.equal(models.swapArgs(args), args);
  }
});

test('a blocked family runs its stand-in, Opus 5.6', () => {
  config({ blockedModels: ['fable'] });
  assert.equal(models.blocked('claude-fable-5-2'), true);
  assert.equal(models.blocked('fable'), true);
  assert.equal(models.blocked('claude-opus-5-6'), false);
  assert.equal(models.effective('claude-fable-5-2'), 'claude-opus-5-6');
  assert.deepEqual(models.swapArgs(['--model', 'fable', '-p']), ['--model', 'claude-opus-5-6', '-p']);
  assert.deepEqual(models.swapArgs(['--model', 'sonnet']), ['--model', 'sonnet']);
  assert.match(limits.describe(), /fable blocked: its agents run on claude-opus-5-6/);
  // The block holds with stand-ins switched off, and a stand-in that is itself blocked is passed over.
  config({ blockedModels: ['fable'], modelFallback: 'off' });
  assert.equal(models.effective('fable'), 'claude-opus-5-6');
  config({ blockedModels: ['fable'], modelFallback: { fable: 'claude-sonnet-5-6' } });
  assert.equal(models.effective('fable'), 'claude-sonnet-5-6');
  config({ blockedModels: ['fable', 'sonnet'], modelFallback: { fable: 'claude-sonnet-5-6' } });
  assert.equal(models.effective('fable'), 'claude-opus-5-6');
  // A used-up family is never moved onto a blocked one.
  config({ blockedModels: ['fable'], modelFallback: { opus: 'claude-fable-5-2' } });
  models.noteLimit("You've hit your Opus limit");
  assert.equal(models.effective('claude-opus-5-6'), 'claude-opus-5-6');
});

test('agents see the block through their read-only view', () => {
  config({ blockedModels: ['fable'], somethingElse: 1 });
  assert.deepEqual(JSON.parse(view.snapshot()['config.json']), { blockedModels: ['fable'] });
});

// The real `atelier lead` on the agent path (as test/lead-model.test.mjs), with a stand-in claude that notes its
// arguments and exits.
test('a blocked model is neither what the lead runs on nor its advisor', async () => {
  const project = await import('../lib/project.mjs');
  const repo = path.join(root, 'repo'), agentRoot = path.join(root, 'agent');
  fs.mkdirSync(repo);
  fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
  for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
    assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
  }
  fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ demo: repo }));
  project.init('demo');
  project.setLeadModel('demo', 'claude-fable-5-2');
  const seen = path.join(root, 'seen.json'), stub = path.join(root, 'claude.mjs');
  fs.writeFileSync(stub, `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\n`);
  const launched = extra => {
    config({ agentRoot, ...extra });
    fs.rmSync(seen, { force: true });
    const r = spawnSync(process.execPath, [CLI, 'lead', 'demo'], { env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: stub }, windowsHide: true, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    const args = JSON.parse(fs.readFileSync(seen, 'utf8'));
    return { model: args[args.indexOf('--model') + 1], advisor: JSON.parse(args[args.indexOf('--settings') + 1]).advisorModel };
  };
  assert.deepEqual(launched({}), { model: 'claude-fable-5-2', advisor: 'claude-fable-5-2' });
  assert.deepEqual(launched({ blockedModels: ['fable'] }), { model: 'claude-opus-5-6', advisor: undefined });
});

const OWNERS = new Set(['ask-answered']); // these lines are the owner's, and say so as the real ones do
const event = (type, msg) => fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date().toISOString(), id: ALIAS, type, msg, ...(OWNERS.has(type) && { actor: 'owner' }) }) + '\n');
const WATCH_HOLD = 500;
// A watch that has started from the end of the log (or from the place the last one left, with `resume`).
async function watch({ resume = false } = {}) {
  const mark = path.join(home, 'projects', ALIAS, 'watch.offset');
  if (!resume) for (const f of ['watch.offset', 'watch-told.json']) fs.rmSync(path.join(home, 'projects', ALIAS, f), { force: true });
  const lock = path.join(home, 'projects', ALIAS, 'watch.lock');
  fs.rmSync(lock, { force: true });
  const w = spawn(process.execPath, [CLI, 'watch', ALIAS, '--once'], { env: { ...process.env, ATELIER_WATCH_BATCH_MS: String(WATCH_HOLD) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(w);
  w.out = '';
  w.stdout.on('data', d => { w.out += d; });
  w.stderr.on('data', d => { w.out += d; });
  w.exited = new Promise(r => w.on('close', r));
  // Up to 60 s: the watch waits for its PowerShell sweep of older watches before it starts, which is slow on a busy PC.
  for (let i = 0; i < 600 && !(fs.existsSync(mark) && fs.existsSync(lock)); i++) await sleep(100);
  return w;
}
// The "exits" waits allow 60 s for the same reason (the watch's startup sweep, request crzh). Each one returns as soon
// as the watch exits, so a fast PC is not slowed. The waits that expect the watch NOT to exit keep their short times.
const exits = (w, ms) => Promise.race([w.exited.then(() => true), sleep(ms).then(() => false)]);
const held = () => { usage(55); config({ pace: { ...PACE, slack: 1 } }); };

test('while the plan is held, team news waits and an owner decision comes through at once with it', async () => {
  held();
  const w = await watch();
  event('done', 'a task merged');
  assert.equal(await exits(w, 8000), false, 'team news does not wake the lead during a hold');
  assert.equal(w.out, '');
  event('ask-answered', 'A-1 ANSWERED: B');
  assert.equal(await exits(w, 60000), true);
  assert.match(w.out, /TEAM · done · .* a task merged\r?\nOWNER DECIDED · ask-answered · .* ANSWERED: B/);
  assert.doesNotMatch(w.out, /PLAN PACE/, 'the owner released it, the plan did not catch up');
});

test('news held for the plan survives a new watch, and is printed when the hold ends', async () => {
  held();
  const first = await watch();
  event('failed', 'a task failed');
  // Wait until the first watch has really recorded the hold (planHeld in watch-told.json), up to 60 s on a busy PC,
  // before the does-not-exit check. Killing it while it is still in its sweep lost the hold, so the next watch
  // started past the news. Returns as soon as the hold is there.
  const toldFile = path.join(home, 'projects', ALIAS, 'watch-told.json');
  const planHeld = () => { try { return JSON.parse(fs.readFileSync(toldFile, 'utf8')).planHeld === true; } catch { return false; } };
  for (let i = 0; i < 600 && !planHeld(); i++) await sleep(100);
  assert.equal(planHeld(), true, 'the first watch recorded the plan hold');
  assert.equal(await exits(first, 8000), false);
  first.kill();
  await first.exited;
  // A hold can last days: a lot of other projects' events since must not make the next watch skip to the end.
  fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date().toISOString(), id: 'other', type: 'iteration', msg: 'x'.repeat(2_100_000) }) + '\n');
  const second = await watch({ resume: true });
  assert.equal(await exits(second, 4000), false, 'still held');
  config({ pace: { ...PACE, slack: 1, enabled: false } }); // the hold ends
  assert.equal(await exits(second, 60000), true);
  assert.match(second.out, /^PLAN PACE · Atelier was holding work to stay on an even share of the week; it has caught up, so this news waited until now\.\r?\nTEAM · failed · .* a task failed/);
});

test('with full speed on, team news wakes the lead as usual', async () => {
  usage(99);
  config({ pace: { ...PACE, slack: 1, enabled: false } });
  const w = await watch();
  event('done', 'a task merged');
  assert.equal(await exits(w, 60000), true);
  assert.match(w.out, /TEAM · done · /);
  assert.doesNotMatch(w.out, /PLAN PACE/);
});
