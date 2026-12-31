// The internet drops while a task runs (lib/runner.mjs callClaude and the round loop): the task waits, says so, and
// tries the same round again without counting it or its waiting time; a cancel ends the wait; an ordinary error, an
// error Claude's API itself gave and a plan limit behave as before; nothing uncertain waits without end. Also: a
// failure of the outcomes or the full suite is kept for the next round, and the plan's pace doesn't use up the hours.
// Real rounds in this process, in a throwaway ATELIER_HOME and repo. claude and the question whether its API answers
// are stand-ins, so nothing here uses the network. The clock (Date only) is moved by hand where hours must pass.
//   node --test test/outage.test.mjs
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-outage-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_ROLE = '';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_OUTAGE_WAIT_MS = '40';
process.env.ATELIER_PACE_POLL_MS = '40';
process.env.ATELIER_CLAUDE = path.join(root, 'no-such-claude');

const { paths, ensureHome, writeJson, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const messages = await import('../lib/messages.mjs');
const runner = await import('../lib/runner.mjs');

ensureHome();
const repo = path.join(root, 'repo');
fs.mkdirSync(repo);
const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
git('init', '-q', '-b', 'main'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
fs.writeFileSync(path.join(repo, 'x.test.mjs'), "import { test } from 'node:test';\ntest('keeps the passkey', () => { throw new Error('no'); });\n");
git('add', '.'); git('commit', '-qm', 'base');
// Each runner starts a detached tick as it ends; held by this process, it gives up at once.
fs.writeFileSync(paths.tickLock, String(process.pid));

const err = (result, extra = {}) => ({ code: 1, result: { type: 'result', subtype: 'success', is_error: true, result, total_cost_usd: 0, ...extra }, tokens: 0, stderr: '' });
// Word for word from the run logs of 16 and 22 Dec.
const OFFLINE = err("API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)");
const said = (text, cost = 0) => ({ code: 0, result: { type: 'result', is_error: false, result: text, total_cost_usd: cost }, tokens: 10, stderr: '' });
const DONE = said('ATELIER_STATUS: DONE'), MORE = said('ATELIER_STATUS: CONTINUE');
const WORK = opts => { fs.writeFileSync(path.join(opts.cwd, 'made.txt'), 'made'); return DONE; };
const OK = `"${process.execPath}" -e ""`;
const card = (id, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status: 'queued', repo, base: 'main', where: 'local', autonomy: 'branch', check: OK, iteration: 0, iterations: 1, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
const meta = id => cards.load(id).meta;
const eventsOf = (id, type) => events.read({ sinceMin: 60 * 24 * 365 }).filter(e => e.id === id && e.type === type).map(e => e.msg);
const lastCheck = id => fs.readFileSync(path.join(runDir(id), 'last-check.txt'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async fn => { for (let i = 0; i < 500; i++) { if (fn()) return; await sleep(20); } assert.fail(`never happened: ${fn}`); };
// Answers claude's starts from a list (the last one repeats). An entry may be a function of the start's options.
function claude(...list) {
  const prompts = [];
  runner.launchForTests(async (prompt, opts) => { prompts.push(prompt); const a = list[Math.min(prompts.length, list.length) - 1]; return typeof a === 'function' ? a(opts) : a; });
  return prompts;
}
// Date only, moved by hand (and by the time that really passes, so waits end).
function clock() {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const t = setInterval(() => mock.timers.tick(20), 20);
  return { pass: ms => mock.timers.tick(ms), stop: () => { clearInterval(t); mock.timers.reset(); } };
}
const plan = (alias, extra = {}) => project.save({ ...project.init(alias), base: 'main', repo, roster: [], ...extra }); // no reviewer
const api = fn => runner.answersForTests(async () => fn());

// The full-suite test starts a `node --test` of its own, which would report to this one instead of printing.
before(() => { delete process.env.NODE_TEST_CONTEXT; });
beforeEach(() => { writeJson(paths.config, { pace: { enabled: false } }); fs.rmSync(paths.limits, { force: true }); api(() => { throw new Error('the API was asked about without need'); }); });
after(() => { runner.launchForTests(null); runner.answersForTests(null); mock.timers.reset(); try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

test('an outage and then success counts one round, and the next try is told it was cut off', async () => {
  card('out1', { project: 'out1p' });
  plan('out1p');
  cards.save({ meta: { ...meta('out1'), evidence: 'none' }, body: 'goal' });
  messages.send('out1p', { to: 'out1', from: 'lead', fromRole: 'lead', type: 'discovery', text: 'the door is blue' });
  let asked = 0;
  api(() => ++asked > 3);
  const prompts = claude(opts => { fs.writeFileSync(path.join(opts.cwd, 'half.txt'), 'half done'); return { ...OFFLINE, result: { ...OFFLINE.result, total_cost_usd: 0.25 }, tokens: 5 }; }, OFFLINE, DONE);
  const seen = [];
  const watch = setInterval(() => { try { seen.push(meta('out1').reason || ''); } catch { /* mid-write */ } }, 5);
  await runner.run('out1');
  clearInterval(watch);
  const m = meta('out1');
  assert.equal(prompts.length, 3);
  assert.equal(m.iteration, 1);
  assert.equal(m.status, 'review', m.reason);
  assert.equal(eventsOf('out1', 'iteration').length, 1);
  assert.deepEqual(eventsOf('out1', 'outage'), ['waiting for the internet: it carries on by itself, and this try is not counted']);
  assert.ok(seen.some(r => /^waiting for the internet, tries again at \d\d:\d\d$/.test(r)), seen.join('|'));
  assert.match(fs.readFileSync(path.join(runDir('out1'), 'iter-01.jsonl'), 'utf8'), /Waiting for the internet/);
  assert.ok(!/cut off when the internet dropped/.test(prompts[0]));
  for (const p of prompts.slice(1)) { assert.equal(p.split('cut off when the internet dropped').length, 2, 'told once'); assert.match(p, /the door is blue/); }
  assert.ok(fs.existsSync(path.join(m.worktree, 'half.txt')), 'the work it had done is kept');
  assert.equal(Number(m.cost_usd), 0.25, 'what the cut-off try cost still shows on the card');
});

test('hours offline do not use up the task’s hours', async () => {
  const time = clock();
  try {
    card('out2', { iterations: 2, hours: 1 });
    // One hour goes in claude's own retries, then three in the wait.
    claude(() => { time.pass(3600_000); return OFFLINE; }, () => { time.pass(10 * 60_000); return MORE; }, WORK);
    let n = 0;
    api(() => { if (++n === 1) return false; time.pass(3 * 3600_000); return true; });
    await runner.run('out2');
    const m = meta('out2');
    assert.equal(m.status, 'review', m.reason);
    assert.equal(m.iteration, 2);
    assert.equal(m.elapsed_min, 10);
    assert.match(String(m.iter_minutes), /^10/);
  } finally { time.stop(); }
});

test('waiting for the plan’s pace does not use up the task’s hours', async () => {
  const time = clock();
  try {
    writeJson(paths.config, { pace: { enabled: true, fiveHour: 0, sevenDay: 75, spread: false } });
    writeJson(paths.limits, { seven_day: { used_percentage: 90, resets_at: Math.floor(Date.now() / 1000) + 7200 }, five_hour: { used_percentage: 0, resets_at: Math.floor(Date.now() / 1000) + 1e6 }, saved_at: 0 });
    card('pac1', { iterations: 2, hours: 1 });
    claude(MORE, WORK);
    const done = runner.run('pac1');
    await until(() => /^paced: plan window nearly full/.test(meta('pac1').reason || ''));
    time.pass(3 * 3600_000);
    await done;
    const m = meta('pac1');
    assert.equal(m.status, 'review', m.reason);
    assert.equal(m.iteration, 2);
    assert.ok(m.elapsed_min < 5, String(m.elapsed_min));
  } finally { time.stop(); }
});

test('time really worked still ends a task at its hours', async () => {
  const time = clock();
  try {
    card('hrs1', { iterations: 5, hours: 1 });
    const prompts = claude(() => { time.pass(2 * 3600_000); return MORE; });
    await runner.run('hrs1');
    assert.equal(prompts.length, 1);
    assert.match(meta('hrs1').reason, /used the 1h time limit/);
  } finally { time.stop(); }
});

test('a cancel or a stop during the wait ends it, and the card keeps it', async () => {
  for (const [id, patch] of [['can1', { status: 'failed', reason: 'cancelled by owner' }], ['can2', { status: 'paused', reason: 'stopped by owner' }]]) {
    card(id);
    api(() => false);
    const prompts = claude(OFFLINE);
    const done = runner.run(id);
    await until(() => /waiting for the internet/.test(meta(id).reason || ''));
    const beat = meta(id).heartbeat;
    await until(() => meta(id).heartbeat > beat); // it goes on while it waits
    cards.update(id, patch);
    await done;
    assert.deepEqual([meta(id).status, meta(id).reason], [patch.status, patch.reason]);
    assert.equal(prompts.length, 1);
    assert.equal(meta(id).iteration, 0);
  }
});

test('an ordinary error behaves as before: the round counts and nothing waits', async () => {
  for (const [id, res, up] of [
    ['ord1', err('Something went wrong in the tool'), true],
    ['ord2', err('API Error: 500 upstream connection error', { api_error_status: 500 }), null], // it answered: not even asked
    ['ord3', { code: 1, result: null, tokens: 0, stderr: 'Error: spawn claude ENOENT' }, null],
  ]) {
    card(id);
    api(() => { assert.notEqual(up, null, `${id}: asked about the API`); return up; });
    const prompts = claude(res);
    await runner.run(id);
    assert.equal(prompts.length, 1, id);
    assert.equal(meta(id).iteration, 1, id);
    assert.match(meta(id).reason, /^for the lead: used all 1 iterations/);
    assert.deepEqual(eventsOf(id, 'outage'), []);
  }
});

test('nothing uncertain waits without end: five tries in a row, then it counts', async () => {
  for (const [id, res, up] of [['unc1', OFFLINE, true], ['unc2', err('Something went wrong'), false]]) {
    card(id);
    api(() => up);
    const prompts = claude(res);
    await runner.run(id);
    assert.equal(prompts.length, 6, id);
    assert.equal(meta(id).iteration, 1, id);
    assert.equal(eventsOf(id, 'outage').length, 1, id);
  }
});

test('a plan limit waits as before: no outage, and the API is not asked', async () => {
  const time = clock();
  try {
    card('lim1', { status: 'running' });
    const prompts = claude(() => { time.pass(21 * 60_000); return err("You've hit your 5-hour limit"); }, DONE);
    writeJson(paths.config, { pace: { enabled: true, fiveHour: 90, sevenDay: 0, spread: false } });
    const now = Math.floor(Date.now() / 1000);
    // Resets while claude runs, so the wait for it is already over: only what kind of wait it was is looked at.
    writeJson(paths.limits, { five_hour: { used_percentage: 50, resets_at: now + 1e6 }, saved_at: now });
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...a) => real(() => { if (ms >= 60_000) time.pass(ms); fn(...a); }, ms >= 60_000 ? 1 : ms);
    try {
      const res = await runner.callClaude('lim1', () => {}, 'go', { args: [] });
      assert.equal(res.text, DONE.result.result);
    } finally { globalThis.setTimeout = real; }
    assert.equal(prompts.length, 2);
    assert.equal(prompts[1], 'go');
    assert.deepEqual(eventsOf('lim1', 'paced'), ['paced: plan limit']);
    assert.deepEqual(eventsOf('lim1', 'outage'), []);
  } finally { time.stop(); }
});

test('a caller without a round of its own (the auditor, a review) gets the answer after the outage', async () => {
  let asked = 0;
  api(() => ++asked > 2);
  const prompts = claude(OFFLINE, OFFLINE, said('fine', 0.5));
  const res = await runner.callClaude('audit-x', () => {}, 'look', { args: [] });
  assert.equal(res.text, 'fine');
  assert.equal(res.cost, 0.5);
  assert.equal(prompts.length, 3);
  assert.equal(prompts[2].split('cut off').length, 2);
});

test('a real outage outlasts any number of tries, in each of claude’s own wordings', async () => {
  // As claude 2.1.358 words them (31 Dec).
  for (const words of ["Can't reach the API server — check your internet or DNS (ENOTFOUND)", 'Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)', 'No internet route — check your connection or VPN (x)']) {
    let asked = 0;
    api(() => ++asked % 2 === 0); // down when the try fails, back after the wait
    const prompts = claude(...Array(8).fill(err(`API Error: ${words}`)), said('fine'));
    assert.equal((await runner.callClaude('audit-x', () => {}, 'look', { args: [] })).text, 'fine', words);
    assert.equal(prompts.length, 9, words);
  }
});

test('a failed full suite or outcome is kept for the next round and named; hidden tests stay hidden', async () => {
  const alias = 'keep1';
  const suite = `"${process.execPath}" --test x.test.mjs`;
  plan(alias, { suite });
  card('sui1', { project: alias, evidence: 'none' });
  claude(DONE);
  await runner.run('sui1');
  assert.match(meta('sui1').reason, /^for the lead: used all 1 iterations/);
  assert.match(lastCheck('sui1'), /^FAIL \(exit 1\)\nFailed tests: x\.test\.mjs: keeps the passkey\n\nYour check passes, but the project's full suite/);
  assert.equal(eventsOf('sui1', 'suite')[0], 'full suite FAILS: x.test.mjs: keeps the Passkey');
  // Its next round is told.
  cards.update('sui1', { status: 'queued', iterations: 2 });
  const prompts = claude(DONE);
  await runner.run('sui1');
  assert.match(prompts[0], /FAIL \(exit 1\)[\s\S]*Failed tests: x\.test\.mjs: keeps the passkey/);

  const p2 = 'keep2';
  plan(p2);
  fs.mkdirSync(path.join(project.PROJECTS, p2), { recursive: true });
  const c = decisions.loadCriteria(p2);
  fs.writeFileSync(path.join(repo, 'y.test.mjs'), "import { test } from 'node:test';\ntest('opens the inbox', () => { throw new Error('no'); });\n");
  git('add', '.'); git('commit', '-qm', 'another test');
  c.criteria.push({ id: 'AC-1', statement: 's', kind: 'test', verify: suite, status: 'approved' }, { id: 'AC-2', statement: 's', kind: 'test', verify: suite.replace('x.test', 'y.test'), status: 'approved' });
  writeJson(path.join(project.PROJECTS, p2, 'criteria.json'), c);
  const hold = decisions.holdoutDir(p2);
  fs.mkdirSync(hold, { recursive: true });
  fs.writeFileSync(path.join(hold, 'holdout.json'), JSON.stringify({ command: `"${process.execPath}" -e "console.log('SECRET');process.exit(1)"` }));
  card('cri1', { project: p2, evidence: 'none', criteria: 'AC-1,AC-2', iterations: 2 });
  const told = claude(DONE);
  await runner.run('cri1');
  assert.equal(eventsOf('cri1', 'criteria')[0], '0/2 criteria pass, holdout FAIL: x.test.mjs: keeps the passkey; y.test.mjs: opens the inbox');
  assert.match(lastCheck('cri1'), /^FAIL \(exit criteria\)\nFailed tests: x\.test\.mjs: keeps the passkey; y\.test\.mjs: opens the inbox\n\nAC-1 FAILED:[\s\S]*AC-2 FAILED:[\s\S]*Hidden holdout tests failed\./);
  // The next round of the same run is told the names too, not only one that reads the file.
  assert.match(told[1], /Failed tests: x\.test\.mjs: keeps the passkey; y\.test\.mjs: opens the inbox\n/);
  assert.doesNotMatch(lastCheck('cri1') + told[1] + events.read().filter(e => e.id === 'cri1').map(e => e.msg).join('\n'), /SECRET/);
});
