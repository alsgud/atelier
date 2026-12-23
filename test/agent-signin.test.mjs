// Agent account step 9, behind the scenes (request hnnw): an expired sign-in pauses agents with one Inbox item, and
// the switch-over is owner-only. Covers:
//   - runner.callClaude: under agentAccount, a "not logged in" result holds the task (one 'agent-signin' event saying
//     "not signed in") and retries once the account signs in again, or once the account is turned off; without
//     agentAccount it still fails the task as before.
//   - inbox.queue(): one plain item while the sign-in is expired, however many tasks found it; none once signed in
//     again, and none with agentAccount unset.
//   - owner.setAgentAccount: refused outside the owner's context; on at once when nothing runs; on while a task runs
//     holds new starts (runner.run puts them back in the queue) until it finishes; off at once; refused before setup.
// Throwaway ATELIER_HOME and agentRoot; no agent or claude is ever started (callClaude's launch is a stand-in).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-signin-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_SIGNIN_POLL_MS = '40';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
// The switch publishes the owner's programs: a user folder and Path with none of the real ones, and a stand-in claude.
const userDir = path.join(root, 'user');
fs.mkdirSync(userDir, { recursive: true });
process.env.ATELIER_CLAUDE = path.join(userDir, 'claude.exe');
fs.writeFileSync(process.env.ATELIER_CLAUDE, 'stand-in');
process.env.USERPROFILE = userDir;
delete process.env.SCOOP;
const pathKey = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH');
process.env[pathKey] = process.env[pathKey].split(path.delimiter).filter(d => d && !['uv', 'ffmpeg', 'ffprobe'].some(n => fs.existsSync(path.join(d, `${n}.exe`)))).join(path.delimiter);

const { paths, readJson, writeJson, ensureHome } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const runner = await import('../lib/runner.mjs');
const inbox = await import('../lib/inbox.mjs');
const owner = await import('../lib/owner.mjs');
// The account the switch-over turns on (runner.AGENT_ACCOUNT). When the suite runs as that Windows user, as the
// runner's check does, owner actions are refused once config names it: rightly, so those tests assert the refusal.
const asAgentAccount = os.userInfo().username.toLowerCase() === runner.AGENT_ACCOUNT;

const AGENT = path.join(root, 'agent');
const signin = path.join(AGENT, 'home', 'claude', '.credentials.json');
const credFile = path.join(process.env.ATELIER_HOME, 'agent-account.xml');
const cfg = (extra = {}) => writeJson(paths.config, { agentRoot: AGENT, pace: { enabled: false }, ...extra });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const card = (id, status = 'queued') => cards.save({ meta: { id, title: `task ${id}`, status, iteration: 0, iterations: 3, hours: 1 }, body: '' });
const signInAgain = () => { fs.writeFileSync(signin, '{}'); const t = new Date(Date.now() + 5000); fs.utimesSync(signin, t, t); };
const eventsOf = (id, type) => events.history().filter(e => e.id === id && e.type === type);
const NOT_LOGGED_IN = { code: 1, result: { type: 'result', is_error: true, result: 'Not logged in · Please run /login' }, tokens: 0, stderr: '' };
const OK = { code: 0, result: { type: 'result', is_error: false, result: 'all done', total_cost_usd: 0 }, tokens: 1, stderr: '' };
const TITLE = 'The agents’ Claude sign-in has expired. Sign in again from Settings (it opens a window as the agent account).';

before(() => { ensureHome(); fs.mkdirSync(path.dirname(signin), { recursive: true }); });
beforeEach(() => { fs.rmSync(inbox.SIGNIN_STATE, { force: true }); fs.rmSync(signin, { force: true }); for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id)); });
after(() => { runner.launchForTests(null); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

// A launch that answers from a list, recording each call.
function stand(answers) {
  const calls = [];
  runner.launchForTests(async () => { calls.push(Date.now()); return answers[Math.min(calls.length - 1, answers.length - 1)]; });
  return calls;
}
const call = id => runner.callClaude(id, () => {}, 'prompt', { args: [] });

test('agentAccount unset: "not logged in" still fails the task, and nothing is held', async () => {
  cfg();
  card('t1', 'running');
  const calls = stand([NOT_LOGGED_IN, OK]);
  const res = await call('t1');
  assert.match(res.fatal, /not signed in/);
  assert.equal(calls.length, 1);
  assert.equal(eventsOf('t1', 'agent-signin').length, 0);
  assert.equal(fs.existsSync(inbox.SIGNIN_STATE), false);
});

test('agentAccount on: "not logged in" holds the task with one event, and it carries on after a new sign-in', async () => {
  cfg({ agentAccount: 'atelier-agent' });
  card('t2', 'running');
  const calls = stand([NOT_LOGGED_IN, OK]);
  const pending = call('t2');
  await sleep(300);
  assert.equal(calls.length, 1, 'no retry before the account signs in again');
  assert.equal(cards.load('t2').meta.status, 'running', 'held, not failed');
  assert.match(cards.load('t2').meta.reason, /sign-in has expired/);
  const ev = eventsOf('t2', 'agent-signin');
  assert.equal(ev.length, 1);
  assert.match(ev[0].msg, /not signed in/);
  assert.equal(eventsOf('t2', 'failed').length, 0);
  assert.ok(inbox.agentSigninExpired());
  signInAgain();
  const res = await pending;
  assert.equal(res.fatal, undefined);
  assert.equal(res.text, 'all done');
  assert.equal(calls.length, 2);
  assert.ok(!cards.load('t2').meta.reason, 'the hold reason is cleared');
  assert.equal(eventsOf('t2', 'agent-signin').length, 1, 'one event per hold');
});

test('a held task retries as the owner once the account is turned off', async () => {
  cfg({ agentAccount: 'atelier-agent' });
  card('t3', 'running');
  const calls = stand([NOT_LOGGED_IN, OK]);
  const pending = call('t3');
  await sleep(200);
  assert.equal(calls.length, 1);
  cfg();
  const res = await pending;
  assert.equal(res.text, 'all done');
  assert.equal(calls.length, 2);
});

test('inbox: one plain item while expired, however many tasks found it; gone after signing in; none when off', async () => {
  cfg({ agentAccount: 'atelier-agent' });
  assert.equal(inbox.queue().filter(x => x.kind === 'agent-signin').length, 0, 'never signed out: nothing to say');
  card('t4', 'running'); card('t5', 'running');
  stand([NOT_LOGGED_IN, OK]);
  const a = call('t4'), b = call('t5');
  await sleep(200);
  const items = inbox.queue().filter(x => x.kind === 'agent-signin');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, TITLE);
  assert.equal(items[0].needs, true);
  assert.equal(items[0].project, 'Atelier');
  assert.equal(items[0].author, 'atelier');
  assert.equal(inbox.summary({ queue: inbox.queue(), decided: [] }).needsNow >= 1, true);
  assert.match(inbox.agentHold(), /sign-in has expired/);
  cfg();
  assert.equal(inbox.queue().filter(x => x.kind === 'agent-signin').length, 0, 'agentAccount unset: no item');
  cfg({ agentAccount: 'atelier-agent' });
  assert.equal(inbox.queue().filter(x => x.kind === 'agent-signin').length, 1);
  signInAgain();
  assert.equal(inbox.queue().filter(x => x.kind === 'agent-signin').length, 0, 'signed in again: gone');
  assert.equal(inbox.agentHold(), '');
  await Promise.all([a, b]);
});

test('while expired, a new start goes back in the queue instead of running', async () => {
  cfg({ agentAccount: 'atelier-agent' });
  writeJson(inbox.SIGNIN_STATE, { since: new Date().toISOString(), task: 'x' });
  card('t6', 'running');
  await runner.run('t6');
  const m = cards.load('t6').meta;
  assert.equal(m.status, 'queued');
  assert.match(m.reason, /^held: .*sign-in has expired/);
});

test('setAgentAccount is the owner’s alone', () => {
  cfg();
  fs.writeFileSync(credFile, '<saved password>');
  assert.throws(() => owner.setAgentAccount(true), /owner/);
  assert.throws(() => owner.setAgentAccount(false), /owner/);
  assert.equal(readJson(paths.config, {}).agentAccount, undefined);
});

test('setAgentAccount refuses, in plain words, before the account is set up', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  cfg();
  fs.rmSync(credFile, { force: true });
  assert.throws(() => owner.asOwner(() => owner.setAgentAccount(true)), /isn’t set up on this PC yet, so nothing was changed/);
  assert.equal(readJson(paths.config, {}).agentAccount, undefined);
});

test('setAgentAccount on with nothing running: on at once; off: back to today at once', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  cfg();
  fs.writeFileSync(credFile, '<saved password>');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'on');
  let c = readJson(paths.config, {});
  assert.equal(c.agentAccount, 'atelier-agent');
  assert.equal(c.agentAccountPending, undefined);
  assert.equal(c.agentRoot, AGENT, 'the rest of config is kept');
  if (asAgentAccount) {
    // The runner runs this suite as the agent account, which may not switch itself off (owner.assertOwner); the
    // same switch is then turned off under a name this process isn't.
    assert.throws(() => owner.asOwner(() => owner.setAgentAccount(false)), /needs the owner/);
    writeJson(paths.config, { ...readJson(paths.config, {}), agentAccount: 'atelier-agent-test-nobody' });
  }
  assert.equal(owner.asOwner(() => owner.setAgentAccount(false)), 'off');
  c = readJson(paths.config, {});
  assert.equal(c.agentAccount, undefined);
  assert.equal(c.agentRoot, AGENT);
});

test('setAgentAccount on while a task runs: new tasks held until it finishes, then on', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  cfg();
  fs.writeFileSync(credFile, '<saved password>');
  card('r1', 'running');
  card('q1', 'running'); // the tick has just started it
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'switching');
  let c = readJson(paths.config, {});
  assert.equal(c.agentAccount, undefined, 'not yet: a task is mid-run as the owner');
  assert.ok(Date.parse(c.agentAccountPending) > 0);
  assert.match(inbox.agentHold(), /switching/);
  assert.equal(inbox.agentSwitching(), c.agentAccountPending);
  // The new start goes back in the queue, and the switch still waits for r1.
  await runner.run('q1');
  assert.equal(cards.load('q1').meta.status, 'queued');
  assert.match(cards.load('q1').meta.reason, /^held: switching/);
  assert.equal(readJson(paths.config, {}).agentAccount, undefined);
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'switching', 'asking again changes nothing');
  // r1 finishes; the runner's end of run completes the switch.
  cards.update('r1', { status: 'done' });
  assert.match(runner.switchPass(), /own account/);
  c = readJson(paths.config, {});
  assert.equal(c.agentAccount, 'atelier-agent');
  assert.equal(c.agentAccountPending, undefined);
  assert.equal(inbox.agentHold(), '');
  if (asAgentAccount) assert.throws(() => owner.asOwner(() => owner.setAgentAccount(true)), /needs the owner/, 'as the agent account, any switch is refused');
  else assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'on');
});

test('setAgentAccount off during a switch-over cancels it at once', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  cfg();
  fs.writeFileSync(credFile, '<saved password>');
  card('r2', 'running');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(true)), 'switching');
  assert.equal(owner.asOwner(() => owner.setAgentAccount(false)), 'off');
  const c = readJson(paths.config, {});
  assert.equal(c.agentAccount, undefined);
  assert.equal(c.agentAccountPending, undefined);
  assert.equal(inbox.agentHold(), '');
  cards.update('r2', { status: 'done' });
  assert.equal(runner.switchPass(), '');
  assert.equal(readJson(paths.config, {}).agentAccount, undefined);
});
