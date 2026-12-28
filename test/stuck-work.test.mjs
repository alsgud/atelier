// Work never sits stuck unseen (C-73). Windows gives a dead program's number to another one, so a task whose runner
// died, a landing cut off part way or a crashed lead looked alive for hours; and an approved command cut off by a
// dashboard restart said "running" for ever (A-99). Covers: which numbers a sweep forgets and which it never does, what
// the scheduler then does, that Windows is asked only when a lead looks wrong, that nothing unproven is ended, and what
// a starting dashboard does about cut-off commands.
// The "reused" numbers are this test's own process and its stand-ins; the list of programs is made up, so nothing real
// is judged or ended. Throwaway ATELIER_HOME; no agent, runner or lead starts.
//   node --test test/stuck-work.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { freePair, started as listening } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-stuck-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
process.env.ATELIER_ROLE = '';

const { paths, writeJson, ensureHome, runDir } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
const asks = await import('../lib/asks.mjs');
const reap = await import('../lib/reap.mjs');
const { stopRunner } = await import('../lib/runner.mjs');
const { tick, superviseLeads, wakeIdleLeads, restartErroredLeads, rotateLeads } = await import('../lib/tick.mjs');
const { versions } = await import('../lib/versions.mjs');

ensureHome();
writeJson(paths.config, { pace: { enabled: false }, maxParallel: 3 });
project.save({ ...project.init('alpha'), base: 'main', repo: root });
const LEAD = path.join(project.PROJECTS, 'alpha');
fs.mkdirSync(LEAD, { recursive: true });

const MIN = 60_000;
const ago = min => Date.now() - min * MIN;
const ME = process.pid; // a number that is certainly in use
const DEAD = 2 ** 31 - 4; // and one no process has
const CLI = 'C:\\x\\atelier\\bin\\atelier.mjs';
const prog = (pid, created, name = 'other.exe', cmd = 'other.exe --something') => ({ pid, ppid: 4, name, cmd, created });
const node = (pid, created, args) => prog(pid, created, 'node.exe', args && `node.exe "${CLI}" ${args}`);
const meta = id => cards.load(id).meta;
const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `task ${id}`, status, iteration: 1, iterations: 3, hours: 1, created: new Date().toISOString(), ...extra }, body: 'goal' });
const lockFile = id => path.join(runDir(id), 'runner.lock');
const at = (file, text, min) => { fs.writeFileSync(file, String(text)); fs.utimesSync(file, new Date(ago(min)), new Date(ago(min))); };
const iso = min => new Date(ago(min)).toISOString();
const sweep = (procs, extra = {}) => reap.sweep({ list: () => procs, kill: () => assert.fail('nothing here is ours to end'), self: 1, emit: () => {}, ...extra });
const started = [];
const run = () => tick({ quiet: true, start: id => { started.push(id); return ME; } });
const children = [];
const standIn = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true }); children.push(c); return c; };
const up = c => c.exitCode === null && c.signalCode === null;

beforeEach(() => {
  started.length = 0;
  for (const c of cards.all()) { fs.rmSync(cards.cardPath(c.meta.id)); fs.rmSync(path.join(paths.runs, c.meta.id), { recursive: true, force: true }); }
  for (const f of fs.readdirSync(LEAD)) if (/^lead|^asks\.json/.test(f)) fs.rmSync(path.join(LEAD, f), { force: true });
  for (const f of ['reap.json', 'reap.log']) fs.rmSync(path.join(paths.runs, f), { force: true });
  // Fresh stamps, so tick() doesn't start its own sync and effectiveness processes.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
  fs.rmSync(path.join(process.env.ATELIER_HOME, 'events.jsonl'), { force: true });
});
after(() => {
  for (const c of children) if (up(c)) c.kill();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* a process may still hold a file */ }
});

// ---------- 1. a reused process number: tasks ----------
test('a dead runner whose number was reused: the sweep forgets it and the scheduler starts the task again, once', () => {
  card('t1', 'running', { pid: ME, heartbeat: iso(20) });
  at(lockFile('t1'), ME, 20);
  run();
  assert.deepEqual([meta('t1').status, started.length], ['running', 0], 'the number alone looks alive');
  const r = sweep([prog(ME, ago(10))]);
  assert.equal(r.forgot.length, 2);
  assert.match(fs.readFileSync(path.join(paths.runs, 'reap.log'), 'utf8'), /runner of t1 is gone: its number \d+ now belongs to other\.exe/);
  assert.equal(fs.existsSync(lockFile('t1')), false);
  run();
  assert.deepEqual(started, ['t1']);
  assert.ok(events.read({ sinceMin: 5 }).some(e => e.id === 't1' && /its runner had died/.test(e.msg)));
});

test('a card\'s own number, with no lock or one long expired, is forgotten too', () => {
  card('t2', 'running', { pid: ME, heartbeat: iso(300) });
  card('t3', 'running', { pid: ME, heartbeat: iso(300) });
  at(lockFile('t3'), DEAD, 300);
  sweep([prog(ME, ago(10))]);
  assert.deepEqual([meta('t2').pid, meta('t3').pid], [undefined, undefined]);
});

test('a number the scheduler took from a leftover lock a moment ago is forgotten too', () => {
  card('t4', 'queued');
  at(lockFile('t4'), ME, 20);
  run();
  assert.deepEqual([meta('t4').status, meta('t4').pid, started.length], ['running', ME, 0]);
  sweep([prog(ME, ago(10))]);
  assert.equal(meta('t4').pid, undefined);
  assert.equal(fs.existsSync(lockFile('t4')), false);
});

test('never forgotten: a live runner in a long check, one that can\'t be read, or one that isn\'t listed', () => {
  const kept = (why, list) => {
    card('t5', 'running', { pid: ME, heartbeat: iso(40) });
    at(lockFile('t5'), ME, 40);
    assert.deepEqual(sweep(list).forgot, [], why);
    assert.deepEqual([meta('t5').pid, fs.existsSync(lockFile('t5'))], [ME, true], why);
  };
  kept('it started before its last sign of life', [node(ME, ago(60), 'run t5')]);
  kept('the same, whatever it is called', [prog(ME, ago(60))]);
  kept('the clock was set back, but it is this task\'s runner', [node(ME, ago(10), 'run t5')]);
  kept('its command line can\'t be read', [node(ME, ago(10), '')]);
  kept('its start time can\'t be read', [prog(ME, 0)]);
  kept('it isn\'t in the list', [prog(4, ago(9000))]);
});

test('while a live runner holds the lock, its card is left alone', () => {
  const other = standIn();
  card('t6', 'running', { pid: ME, heartbeat: iso(40) });
  at(lockFile('t6'), other.pid, 40);
  sweep([prog(ME, ago(10)), node(other.pid, ago(60), 'run t6')]);
  assert.deepEqual([meta('t6').pid, fs.existsSync(lockFile('t6'))], [ME, true]);
});

test('when Windows can\'t list its programs, nothing changes; a dry run changes nothing either', () => {
  card('t7', 'running', { pid: ME, heartbeat: iso(20) });
  at(lockFile('t7'), ME, 20);
  assert.throws(() => reap.sweep({ list: () => { throw new Error('could not list programs'); } }));
  const r = sweep([prog(ME, ago(10))], { dryRun: true });
  assert.ok(reap.report(r).some(l => /^Would forget: runner of t7/.test(l)));
  assert.deepEqual([meta('t7').pid, fs.existsSync(lockFile('t7'))], [ME, true]);
});

test('a cancel made while the sweep looks stands', () => {
  card('t8', 'running', { pid: ME, heartbeat: iso(20) });
  const board = new Map([['t8', meta('t8')]]);
  cards.update('t8', { status: 'failed', reason: 'cancelled by the lead (replanned)', pid: '' });
  sweep([prog(ME, ago(10))], { board });
  run();
  assert.deepEqual([meta('t8').status, meta('t8').reason, started.length], ['failed', 'cancelled by the lead (replanned)', 0]);
});

test('a landing cut off part way no longer shows as being brought in; a live one does', () => {
  for (const [id, args, left] of [['t9', null, undefined], ['ta', 'land ta', ME]]) {
    card(id, 'review', { landing: iso(20), landing_pid: ME });
    sweep([args ? node(ME, ago(10), args) : prog(ME, ago(10))]);
    assert.equal(meta(id).landing_pid, left);
  }
});

test('forgetting an old landing never re-dates a finished task', () => {
  const old = '2026-12-21T20:06:48.036Z';
  for (const status of ['done', 'failed']) {
    card('tc', status, { landing: iso(20), landing_pid: ME });
    // save() always writes today's date, so the old one goes in by hand.
    fs.writeFileSync(cards.cardPath('tc'), cards.serialize({ meta: { ...meta('tc'), updated: old }, body: 'goal' }));
    assert.equal(sweep([prog(ME, ago(10))]).forgot.length, 1);
    assert.deepEqual([meta('tc').status, meta('tc').landing, meta('tc').landing_pid, meta('tc').updated], [status, undefined, undefined, old]);
  }
});

test('stopping a task never ends a program that has its old number; its real runner is ended', () => {
  const ended = [], kill = pid => ended.push(pid);
  card('tb', 'running', { pid: ME, heartbeat: iso(20) });
  at(lockFile('tb'), ME, 20);
  stopRunner(meta('tb'), { kill, list: () => [prog(ME, ago(10))] });
  assert.deepEqual(ended, []);
  stopRunner(meta('tb'), { kill, list: () => [node(ME, ago(60), 'run tb')] });
  assert.deepEqual(ended, [ME]);
  at(lockFile('tb'), ME, 0);
  stopRunner(meta('tb'), { kill, list: () => assert.fail('a fresh lock needs no question') });
  assert.deepEqual(ended, [ME, ME]);
});

// ---------- 1. a reused process number: leads ----------
const lead = (pid, loop) => {
  fs.writeFileSync(path.join(LEAD, 'lead.wanted'), '');
  at(path.join(LEAD, 'lead.pid'), pid, 120);
  if (loop) at(path.join(LEAD, 'lead.loop'), loop, 120);
};
const LEAD_CMD = 'claude --remote-control "alpha lead" --permission-mode dontAsk';

test('a crashed lead whose number was reused is started again; Windows is asked only when its loop is dead', () => {
  const starts = [];
  let asked = 0;
  const pass = list => superviseLeads([], { start: a => starts.push(a), list: () => { asked++; return list(); } });
  lead(ME, ME);
  pass(() => assert.fail('nothing looks wrong'));
  lead(ME, DEAD);
  pass(() => { throw new Error('could not list programs'); });
  pass(() => [prog(ME, ago(180), 'claude.exe', LEAD_CMD)]);
  pass(() => [prog(ME, ago(10), 'claude.exe', LEAD_CMD)]);
  pass(() => [prog(ME, ago(10), 'claude.exe', '')]);
  assert.deepEqual([starts, asked], [[], 4], 'not proven: left alone');
  pass(() => [prog(ME, ago(10))]);
  assert.deepEqual(starts, ['alpha']);
});

test('the passes that end a lead\'s session leave a program with its old number alone', async () => {
  const other = standIn(), transcript = path.join(root, 'lead.jsonl');
  const line = o => JSON.stringify({ timestamp: iso(30), ...o });
  const setup = last => {
    lead(other.pid, DEAD);
    fs.writeFileSync(transcript, `${line({ type: 'user', message: { content: 'Start' } })}\n${line(last)}\n`);
    fs.utimesSync(transcript, new Date(ago(30)), new Date(ago(30)));
    fs.writeFileSync(path.join(LEAD, 'lead-transcript.txt'), transcript);
  };
  const waiting = { type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Waiting.' }], usage: { input_tokens: 900_000 } } };
  const failed = { type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'API Error: ENOTFOUND' }] } };
  fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'events.jsonl'), JSON.stringify({ ts: iso(15), id: 'alpha', type: 'checklist-approved', msg: 'round 1' }) + '\n');
  for (const list of [() => [prog(other.pid, ago(10))], () => { throw new Error('could not list programs'); }]) {
    const changes = [];
    let asked = 0;
    const counted = () => { asked++; return list(); };
    setup(waiting);
    wakeIdleLeads(changes, { list: counted });
    rotateLeads(changes, { list: counted });
    setup(failed);
    restartErroredLeads(changes, { reachable: () => true, list: counted });
    assert.deepEqual([changes, asked], [[], 3], 'each pass was about to end it, and looked first');
  }
  await new Promise(r => setTimeout(r, 500));
  assert.ok(up(other));
  // The same news with the lead's own session behind the number: ended, as before.
  const changes = [];
  setup(waiting);
  wakeIdleLeads(changes, { list: () => [prog(other.pid, ago(180), 'claude.exe', LEAD_CMD)] });
  assert.deepEqual(changes, ['alpha: idle lead woken']);
});

test('both of a lead\'s numbers reused: the sweep forgets lead.pid; a real lead\'s stays', () => {
  const other = standIn(), pidFile = path.join(LEAD, 'lead.pid');
  lead(ME, other.pid);
  sweep([prog(ME, ago(10)), node(other.pid, ago(100), 'lead alpha')]);
  assert.ok(fs.existsSync(pidFile), 'its loop is still there');
  sweep([prog(ME, ago(10)), prog(other.pid, ago(10))]);
  assert.equal(fs.existsSync(pidFile), false);
  const starts = [];
  superviseLeads([], { start: a => starts.push(a) });
  assert.deepEqual(starts, ['alpha']);
});

// ---------- 4. an approved command cut off by a dashboard restart ----------
const BODY = 'This copies the finished files to the folder you chose, so the new version can be tried on this PC.';
function approved(title, runExtra = {}) {
  const a = asks.ask('alpha', { kind: 'approval', title, todo: 'Approve the copy', body: BODY, separate: true, run: { command: 'node --version', shell: 'powershell' } });
  asks.answer('alpha', a.id, { verdict: 'approve', version: versions.ask(ask(a.id), 'alpha') });
  const list = asks.all('alpha');
  Object.assign(list.find(x => x.id === a.id).run, runExtra);
  writeJson(path.join(LEAD, 'asks.json'), list);
  return a.id;
}
const ask = id => asks.all('alpha').find(a => a.id === id);
const told = id => events.read({ sinceMin: 5 }).filter(e => e.type === 'ask-answered' && e.msg.startsWith(`${id} `));

test('a starting dashboard marks a cut-off command as result unknown, tells the lead once, and never runs it again', async () => {
  const cut = approved('Copy the files', { pid: DEAD });
  const old = approved('Copy the older files', { pid: undefined }); // from before the number was kept
  const same = approved('Copy the same files', { startedAt: iso(9000) }); // an earlier dashboard that had this one's number
  const finished = approved('Restart the dashboard', { pid: DEAD });
  asks.ran('alpha', finished, { code: 0, output: 'restarting' }); // a restart records itself before the old one ends
  const other = standIn();
  const elsewhere = approved('Copy on another port', { pid: other.pid, startedAt: new Date(Date.now() + 1000).toISOString() });
  const { serve } = await import('../lib/dashboard.mjs');
  const log = console.log;
  for (let i = 0; i < 2; i++) { // a second start has nothing left to say
    const port = await freePair();
    console.log = () => {};
    const server = serve({ port, tailscale: false });
    try { await listening(server); await new Promise(r => setTimeout(r, 200)); } finally {
      console.log = log;
      server.closeAllConnections?.();
      await new Promise(r => server.close(r));
    }
  }
  for (const id of [cut, old, same]) {
    assert.equal(ask(id).run.state, 'Result unknown', id);
    assert.match(ask(id).thread.at(-1).text, /isn’t known.*won’t run again by itself/);
    assert.equal(ask(id).run.output, undefined, 'it was not run');
    assert.equal(told(id).length, 1, id);
    assert.match(told(id)[0].msg, /APPROVED, but how its command went isn't known/);
    assert.match(asks.plainEvent(told(id)[0]), /^You approved “.*”, but how its command went isn’t known$/);
  }
  assert.equal(ask(finished).run.state, 'done');
  assert.equal(told(finished).length, 1);
  assert.equal(ask(elsewhere).run.state, 'running', 'its own dashboard is still up');
});
