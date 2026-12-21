// While the owner's plan is out, the tick's three lead passes (supervisor relaunch, idle wake-up, restart after an
// error) leave a lead alone, say so once, and give it one relaunch after the reset. Covers both holds: Atelier's own
// pacing line (planUntil) and Claude's "hit your limit" error at the end of the lead's transcript. Runs in a
// throwaway ATELIER_HOME with a stand-in lead (a sleeping node process), fake transcripts and a moved clock; no
// agent ever starts.
//   node --test test/lead-held.test.mjs
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadheld-'));
const HOME = process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage'); // pacing never reads the owner's real usage
const ALIAS = 'holdtest';
const dir = path.join(HOME, 'projects', ALIAS);
const transcript = path.join(root, 'lead.jsonl');
const eventsFile = path.join(HOME, 'events.jsonl');
const children = [];
let tick, limits, models;

const realNow = Date.now;
const HOUR = 3_600_000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async lead => { for (let i = 0; i < 50 && isAlive(lead.pid); i++) await sleep(100); return !isAlive(lead.pid); };
const online = () => true;
const leadEvents = () => (fs.existsSync(eventsFile) ? fs.readFileSync(eventsFile, 'utf8') : '').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => e.type === 'lead').map(e => e.msg);
const paused = () => leadEvents().filter(m => /^lead paused until/.test(m));
// The clock the code under test sees, `ms` ahead of the real one.
const ahead = ms => { Date.now = () => realNow() + ms; };
// A reset a few hours off on the hour, as Claude words it ("2am") and as epoch ms.
function nextHour(from, hoursOn = 3) {
  const d = new Date(from + hoursOn * HOUR); d.setMinutes(0, 0, 0);
  const h = d.getHours();
  return { at: d.getTime(), words: `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}` };
}
const errorSaying = text => ({ type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text }] } });
const weeklyLimit = words => errorSaying(`You've hit your weekly limit · resets ${words} (Australia/Sydney)`);

// A clean project folder; unless running is false, a live stand-in lead whose transcript ends with `last`
// (written `min` minutes ago).
function setup({ last, min = 10, running = true } = {}) {
  for (const f of ['lead-restarts.json', 'lead.restart', 'lead.held-until', 'lead.pid', 'lead-transcript.txt']) fs.rmSync(path.join(dir, f), { force: true });
  fs.rmSync(eventsFile, { force: true });
  fs.rmSync(path.join(HOME, 'model-limits.json'), { force: true });
  if (!running) return null;
  const lead = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  children.push(lead);
  fs.writeFileSync(path.join(dir, 'lead.pid'), String(lead.pid));
  const old = new Date(realNow() - 120 * 60_000);
  fs.utimesSync(path.join(dir, 'lead.pid'), old, old);
  fs.writeFileSync(path.join(dir, 'lead-transcript.txt'), transcript);
  const ago = m => new Date(realNow() - m * 60_000).toISOString();
  const lines = [{ type: 'user', timestamp: ago(min + 1), message: { content: 'Start your shift.' } }, { ...last, timestamp: ago(min) }, { type: 'system', subtype: 'turn_duration', timestamp: ago(min) }];
  fs.writeFileSync(transcript, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  return lead;
}
// News for the lead that has waited 15 minutes, with the lead silent for 30: what wakeIdleLeads acts on.
function staleNews() {
  const t = new Date(realNow() - 30 * 60_000);
  fs.utimesSync(transcript, t, t);
  fs.appendFileSync(eventsFile, JSON.stringify({ ts: new Date(realNow() - 15 * 60_000).toISOString(), id: ALIAS, type: 'checklist-approved', msg: 'round 1' }) + '\n');
}
// The session closes (the Claude app shut): a dead pid on record, the supervisor's case.
function endLead(lead) { const done = new Promise(r => lead.once('exit', r)); lead.kill(); return done; }

before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(HOME, 'board'));
  fs.mkdirSync(path.join(HOME, 'runs'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
  fs.writeFileSync(path.join(dir, 'lead.wanted'), '');
  // A safety net for the tick() test: were the hold ever to fail there, the real `atelier lead` it starts finds a
  // lead already running (this process) and does nothing.
  fs.writeFileSync(path.join(dir, 'lead.loop'), String(process.pid));
  tick = await import('../lib/tick.mjs');
  limits = await import('../lib/limits.mjs');
  models = await import('../lib/models.mjs');
});
afterEach(() => { Date.now = realNow; });
after(() => {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) try { c.kill(); } catch { /* gone */ }
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a process may still hold a file */ }
});

test('the plan-wide limit messages are recognised, with their reset time', () => {
  const now = new Date(2026, 11, 21, 19, 51).getTime(); // the incident: Mon 21 Dec, 7:51pm
  assert.equal(limits.planLimit("You've hit your weekly limit · resets 2am (Australia/Sydney)", { now }), new Date(2026, 11, 22, 2, 0).getTime());
  assert.equal(limits.planLimit("You've hit your 5-hour limit · resets 11:30pm (Australia/Sydney)", { now }), new Date(2026, 11, 21, 23, 30).getTime());
  assert.equal(limits.planLimit('You have hit your limit, resets Dec 24, 2am', { now }), new Date(2026, 11, 24, 2, 0).getTime());
  assert.equal(limits.planLimit("You've hit your usage limit.", { now }), now + HOUR, 'no time given: look again in an hour');
  assert.equal(limits.planLimit("API Error: Can't reach the API server (ENOTFOUND)", { now }), 0);
  assert.equal(limits.planLimit('API Error: 529 overloaded', { now }), 0);
});

test('a lead stopped on "hit your weekly limit" is left alone until the reset, with one quiet event, then restarted once', async () => {
  const reset = nextHour(realNow());
  const lead = setup({ last: weeklyLimit(reset.words) });
  const starts = [], changes = [];
  const pass = () => { tick.superviseLeads(changes, { start: a => starts.push(a) }); tick.wakeIdleLeads(changes); tick.restartErroredLeads(changes, { reachable: online }); };
  // Many ticks during the hold, the last one a minute before the reset.
  for (const ms of [0, 60_000, 120_000, 30 * 60_000, reset.at - realNow() - 60_000]) { ahead(ms); pass(); }
  await sleep(500);
  assert.equal(isAlive(lead.pid), true, 'not ended');
  assert.deepEqual([starts, changes], [[], []]);
  assert.equal(fs.existsSync(path.join(dir, 'lead.restart')), false);
  assert.equal(fs.existsSync(path.join(dir, 'lead-restarts.json')), false, 'no restart is counted');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lead.held-until'), 'utf8')).until, reset.at);
  assert.equal(paused().length, 1, 'one event for the whole hold');
  assert.match(paused()[0], /your plan is used up\. It starts again by itself$/);
  assert.equal(leadEvents().length, 1, 'and nothing else about the lead');

  // After the reset: one relaunch in place.
  ahead(reset.at - realNow() + 5 * 60_000);
  pass();
  assert.ok(await gone(lead));
  assert.ok(fs.existsSync(path.join(dir, 'lead.restart')), 'its own loop starts the fresh session');
  assert.equal(fs.existsSync(path.join(dir, 'lead.held-until')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lead-restarts.json'), 'utf8')).length, 1);
  assert.deepEqual(changes, [`${ALIAS}: lead restarted after an API error`]);
  assert.deepEqual(starts, []);
});

test('a held lead with news waiting is not ended by the wake-up pass', async () => {
  const lead = setup({ last: weeklyLimit(nextHour(realNow()).words) });
  tick.restartErroredLeads([], { reachable: online }); // the error is seen and the hold recorded
  staleNews();
  const changes = [];
  for (const ms of [0, 60_000, 30 * 60_000]) { ahead(ms); tick.wakeIdleLeads(changes); }
  await sleep(500);
  assert.equal(isAlive(lead.pid), true);
  assert.deepEqual(changes, []);
});

test('a lead whose session closed during the hold is not reopened until the reset, then once', async () => {
  const reset = nextHour(realNow());
  const lead = setup({ last: weeklyLimit(reset.words) });
  const starts = [];
  tick.restartErroredLeads([], { reachable: online });
  await endLead(lead);
  for (const ms of [60_000, 20 * 60_000, reset.at - realNow() - 60_000]) { ahead(ms); tick.superviseLeads([], { start: a => starts.push(a) }); }
  assert.deepEqual(starts, [], 'nothing is opened while the plan is out');
  assert.equal(paused().length, 1);

  ahead(reset.at - realNow() + 60_000);
  const changes = [];
  tick.superviseLeads(changes, { start: a => starts.push(a) });
  assert.deepEqual(starts, [ALIAS]);
  assert.deepEqual(changes, [`${ALIAS}: lead restarted`]);
});

test('while Atelier holds work for the plan, no pass opens, ends or restarts a lead', async () => {
  const lead = setup({ last: errorSaying("API Error: Can't reach the API server (ENOTFOUND)") });
  staleNews();
  const planUntil = realNow() + 2 * HOUR, starts = [], changes = [];
  for (const ms of [0, 60_000, 90 * 60_000]) {
    ahead(ms);
    tick.superviseLeads(changes, { planUntil, start: a => starts.push(a) });
    tick.wakeIdleLeads(changes, { planUntil });
    tick.restartErroredLeads(changes, { planUntil, reachable: online });
  }
  await sleep(500);
  assert.equal(isAlive(lead.pid), true);
  assert.deepEqual([starts, changes], [[], []]);
  assert.deepEqual(leadEvents(), [], 'a live lead that is simply left alone needs no event');

  // Its session closes: still not reopened, and the owner is told once.
  Date.now = realNow;
  await endLead(lead);
  for (const ms of [0, 60_000, 90 * 60_000]) { ahead(ms); tick.superviseLeads(changes, { planUntil, start: a => starts.push(a) }); }
  assert.deepEqual(starts, []);
  assert.equal(paused().length, 1);
  assert.match(paused()[0], /Atelier is holding work so your plan lasts/);

  // The hold lifts: one relaunch.
  ahead(2 * HOUR + 60_000);
  tick.superviseLeads(changes, { planUntil, start: a => starts.push(a) });
  assert.deepEqual(starts, [ALIAS]);
});

test('the pacing hold reaches the lead passes through tick() itself', () => {
  setup({ running: false }); // wanted, with no session: the supervisor would open one
  const now = Math.floor(realNow() / 1000);
  // Fresh stamps, so tick() doesn't start its own sync and effectiveness processes.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(HOME, 'runs', f), String(Date.now()));
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ pace: { enabled: true, fiveHour: 90, sevenDay: 75, spread: false } }));
  fs.writeFileSync(path.join(HOME, 'limits.json'), JSON.stringify({ five_hour: { used_percentage: 10, resets_at: now + 3600 }, seven_day: { used_percentage: 99, resets_at: now + 7200 }, saved_at: now }));
  try {
    assert.ok(limits.waitUntil() > now, 'the fixture holds the plan');
    const r = tick.tick({ quiet: true });
    assert.deepEqual(r.changes.filter(c => c.includes(ALIAS)), []);
    assert.equal(paused().length, 1);
    assert.equal(leadEvents().length, 1, 'no "started it again" event: nothing was opened');
  } finally {
    fs.rmSync(path.join(HOME, 'limits.json'), { force: true });
    fs.rmSync(path.join(HOME, 'config.json'), { force: true });
  }
});

test('a model-named limit still restarts onto the stand-in past the hourly cap, but not when the stand-in is out too', async () => {
  const fable = errorSaying("You've hit your Fable limit · resets Dec 30, 2am (Australia/Sydney). /model to switch");
  const threeRestarts = () => fs.writeFileSync(path.join(dir, 'lead-restarts.json'), JSON.stringify([5, 10, 15].map(m => new Date(realNow() - m * 60_000).toISOString())));

  let lead = setup({ last: fable });
  threeRestarts();
  tick.restartErroredLeads([], { reachable: online });
  assert.ok(await gone(lead), 'Opus can take it: restarted although the hour is used');

  lead = setup({ last: fable });
  threeRestarts();
  models.noteLimit("You've hit your Opus limit · resets Dec 30, 2am"); // the stand-in is used up as well
  tick.restartErroredLeads([], { reachable: online });
  await sleep(500);
  assert.equal(isAlive(lead.pid), true, 'the hourly cap holds');
});

test('a model with no stand-in waits for its reset like the plan does', async () => {
  const opus = errorSaying(`You've hit your Opus limit · resets ${nextHour(realNow()).words} (Australia/Sydney)`);
  const lead = setup({ last: opus });
  for (const ms of [0, 60_000, 30 * 60_000]) { ahead(ms); tick.restartErroredLeads([], { reachable: online }); }
  await sleep(500);
  assert.equal(isAlive(lead.pid), true);
  assert.equal(paused().length, 1);
});
