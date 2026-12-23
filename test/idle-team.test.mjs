// A team never sits with nothing running and nothing in the owner's Inbox without someone being told why.
// Also the stops that fix themselves without the lead (a dead runner resumed once, one more iteration for a task
// that was nearly there), further down.
// Runs in a throwaway ATELIER_HOME; the "lead" is this test's own process.
//   node --test test/idle-team.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-idle-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const ALIAS = 'idletest';
const dir = path.join(process.env.ATELIER_HOME, 'projects', ALIAS);
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, roster: [], gates: {} }));
fs.writeFileSync(path.join(dir, 'lead.wanted'), '');
fs.writeFileSync(path.join(dir, 'lead.pid'), String(process.pid));
const idle = await import('../lib/idle.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const events = await import('../lib/events.mjs');
// Imported up here: an await between two test() calls lets the first ones finish, and after() then removes the folder.
const tick = await import('../lib/tick.mjs');
const leadNow = await import('../lib/lead-activity.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, project: ALIAS, status, created: new Date().toISOString(), ...extra }, body: '' });
const back = min => { const f = path.join(dir, 'idle.json'), s = JSON.parse(fs.readFileSync(f, 'utf8')); s.since = new Date(Date.now() - min * 60_000).toISOString(); if (s.nudged) s.nudged = s.since; fs.writeFileSync(f, JSON.stringify(s)); };

test('a paused task with nothing running and nothing for the owner is idle, and says why', () => {
  card('p1', 'paused', { reason: 'for the lead: reached its $18 budget ($18.78 spent); check pass. Extend with: atelier extend p1' });
  const why = idle.reasons(ALIAS);
  assert.match(why.map(w => w.text).join('\n'), /Task p1: paused, reached its \$18 budget/);
});

test('it is not idle while something runs, is being brought in, or waits on the owner', () => {
  card('r1', 'running');
  assert.equal(idle.reasons(ALIAS), null);
  card('r1', 'done');
  card('p1', 'paused', { landing: new Date().toISOString(), landing_pid: process.pid });
  assert.equal(idle.reasons(ALIAS), null, 'the lead is bringing it in');
  card('p1', 'paused', { reason: 'stopped by the lead' });
  const a = asks.ask(ALIAS, { kind: 'question', title: 'Which one', body: 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.', todo: 'Pick', options: ['A', 'B'], separate: true });
  assert.equal(idle.reasons(ALIAS), null, 'the owner has something to answer');
  asks.withdraw(ALIAS, a.id);
});

test('the lead is told after a while, then the owner sees it, and the button wakes the lead', () => {
  idle.pass();
  assert.equal(idle.forOwner(ALIAS), null);
  back(idle.NUDGE_MIN + 1);
  idle.pass();
  assert.ok(events.read({ sinceMin: 5 }).some(e => e.id === ALIAS && e.type === 'needs-lead' && /nothing running/.test(e.msg)));
  assert.equal(idle.forOwner(ALIAS), null, 'not yet: the lead has a chance first');
  back(idle.OWNER_MIN + 1);
  assert.ok(idle.forOwner(ALIAS)?.why.length);
  idle.wake(ALIAS);
  assert.equal(idle.forOwner(ALIAS), null, 'waking starts the clock again');
  card('p1', 'done');
  fs.writeFileSync(path.join(dir, 'checklist.json'), '[]');
  idle.pass();
});

// A wait the owner agreed to (23 Dec: the lead was woken every 13 minutes over it). Its own project, so the
// cards and asks of the other tests don't come into it.
const H = 'holdtest', hdir = path.join(process.env.ATELIER_HOME, 'projects', H);
fs.mkdirSync(hdir, { recursive: true });
fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'projects', `${H}.json`), JSON.stringify({ alias: H, roster: [], gates: {} }));
fs.writeFileSync(path.join(hdir, 'lead.wanted'), '');
fs.writeFileSync(path.join(hdir, 'lead.pid'), String(process.pid));
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
const lines = (...items) => fs.writeFileSync(path.join(hdir, 'checklist.json'), JSON.stringify([{ n: 1, goal: 'Ship', status: 'active', items }]));
const line = (id, status = 'open', extra = {}) => ({ id, text: id, status, ...extra });
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const askOwner = (kind = 'question') => asks.ask(H, { kind, title: 'Wait a while?', body: kind === 'update' ? '' : BODY, todo: 'Say', separate: true });
const agreed = () => { const a = askOwner(); asks.answer(H, a.id, { text: 'Wait' }); return a.id; };
const roundWhy = () => (idle.reasons(H) || []).some(w => w.id === 'round-1');

test('a hold keeps the team quiet, also after the lead has been busy and idle again, until the date', t => {
  lines(line('C-1'), line('C-2', 'sent-back', { judgedAt: '2026-01-01T00:00:00Z' }));
  assert.ok(roundWhy());
  const until = day(3);
  idle.hold(H, { until, ask: agreed() });
  assert.equal(idle.reasons(H), null);
  // The lead takes a turn (which clears the idle clock), then goes idle again.
  const record = path.join(root, 'holdlead.jsonl');
  fs.writeFileSync(record, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: 'news' } }) + '\n');
  fs.writeFileSync(path.join(hdir, 'lead-transcript.txt'), record);
  assert.equal(leadNow.forProject(H)?.busy, true, 'the stand-in lead is mid-turn');
  idle.pass();
  fs.rmSync(path.join(hdir, 'lead-transcript.txt'));
  idle.pass();
  assert.equal(idle.reasons(H), null);
  assert.equal(fs.existsSync(path.join(hdir, 'idle.json')), false, 'no idle clock, so no nudge later');

  const [y, m, d] = until.split('-').map(Number);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(y, m - 1, d).getTime() - 1000 });
  assert.equal(idle.reasons(H), null, 'the last second before the date');
  t.mock.timers.setTime(new Date(y, m - 1, d).getTime());
  assert.ok(roundWhy(), 'back at the start of the date, without anyone clearing it');
});

test('a new line or a line sent back since is reported; other reasons are never hidden', () => {
  const back = line('C-2', 'sent-back', { judgedAt: '2026-01-01T00:00:00Z' });
  lines(line('C-1'), back);
  idle.hold(H, { until: day(2), ask: agreed() });
  lines(line('C-1'));
  assert.equal(idle.reasons(H), null, 'fewer lines than were held is still covered');
  lines(line('C-1'), back, line('C-3'));
  assert.ok(roundWhy(), 'a new line');
  lines(line('C-1', 'sent-back', { judgedAt: '2026-01-02T00:00:00Z' }), back);
  assert.ok(roundWhy(), 'sent back since');
  lines(line('C-1'), { ...back, judgedAt: '2026-01-02T00:00:00Z' });
  assert.ok(roundWhy(), 'sent back a second time');

  lines(line('C-1'), back);
  for (const [id, status] of [['h1', 'paused'], ['h2', 'stalled'], ['h3', 'requested']]) {
    cards.save({ meta: { id, title: `Task ${id}`, project: H, status, created: new Date().toISOString() }, body: '' });
    assert.deepEqual(idle.reasons(H).map(w => w.id), [id]);
    cards.update(id, { status: 'done' });
  }
  fs.writeFileSync(path.join(hdir, 'checklist.json'), '[]');
  assert.deepEqual(idle.reasons(H).map(w => w.id), ['no-round']);
});

test('release ends a hold, and a damaged file means none', () => {
  lines(line('C-1'));
  const ask = agreed();
  idle.hold(H, { until: day(2), ask });
  assert.match(idle.describe(H), new RegExp(`until the start of ${day(2)}.*${ask}.*C-1`));
  assert.equal(idle.release(H), true);
  assert.ok(roundWhy());
  assert.match(idle.describe(H), /nothing is held/);
  for (const bad of ['{ half', 'null', '{"until":"2999-01-01","round":1}']) {
    fs.writeFileSync(path.join(hdir, 'idle-hold.json'), bad);
    assert.ok(roundWhy(), bad);
  }
});

test('an answer still holds after the thread moves on; a reopened or withdrawn ask does not', () => {
  lines(line('C-1'));
  const status = id => asks.all(H).find(a => a.id === id).status;
  const holds = ask => assert.equal(idle.hold(H, { until: day(2), ask }).ask, ask);
  const ask = agreed();
  asks.reply(H, ask, 'Understood, waiting.', { tell: true });
  assert.equal(status(ask), 'unread');
  holds(ask);
  asks.answer(H, ask, { verdict: 'seen' });
  assert.equal(status(ask), 'seen');
  holds(ask);
  asks.reply(H, ask, 'Which day exactly?', { reopen: true });
  assert.throws(() => idle.hold(H, { until: day(2), ask }), /hasn't answered.*Wait for their answer/);
  const gone = agreed();
  asks.withdraw(H, gone);
  assert.throws(() => idle.hold(H, { until: day(2), ask: gone }), /was withdrawn.*Ask the owner first/);
  const dismissed = askOwner().id;
  asks.answer(H, dismissed, { verdict: 'seen' });
  assert.throws(() => idle.hold(H, { until: day(2), ask: dismissed }), /hasn't answered.*Ask the owner first/);
  idle.release(H);
});

test('a hold is refused in plain words', () => {
  lines(line('C-1'));
  fs.rmSync(path.join(hdir, 'idle-hold.json'), { force: true });
  const ask = agreed();
  const refused = (opts, why) => assert.throws(() => idle.hold(H, { until: day(2), ask, ...opts }), why);
  refused({ ask: 'A-999' }, /there's no message A-999/);
  refused({ ask: '' }, /--ask A-n/);
  refused({ ask: askOwner('update').id }, /isn't a question or an approval/);
  refused({ ask: asks.note(H, 'hello').id }, /isn't a question or an approval/);
  refused({ ask: askOwner().id }, /hasn't answered/);
  const no = askOwner('approval');
  asks.answer(H, no.id, { verdict: 'decline', text: 'Keep going' });
  refused({ ask: no.id }, /said no/);
  for (const until of ['', 'friday', '2026-02-31', '2026-13-02']) refused({ until }, /--until YYYY-MM-DD/);
  for (const n of [0, -1]) refused({ until: day(n) }, /has already started/);
  refused({ until: day(8) }, /more than 7 days/);
  fs.writeFileSync(path.join(hdir, 'checklist.json'), JSON.stringify([{ n: 1, status: 'review', items: [line('C-1', 'ready')] }]));
  refused({}, /no round is active/);
  fs.writeFileSync(path.join(hdir, 'checklist.json'), '[]');
  refused({}, /no round is active/);
  assert.equal(fs.existsSync(path.join(hdir, 'idle-hold.json')), false, 'a refusal writes nothing');
  lines(line('C-1'));
  assert.equal(idle.hold(H, { until: day(7), ask }).until, day(7), '7 days is allowed');
  idle.release(H);
});

// Stops that fix themselves (round 6 efficiency, E3 #9): the scheduler resumes a dead runner's task once and gives
// one more iteration to a task that ran out while its check passed and it was still committing, and neither wakes
// the lead. The passes are called directly, so no runner is ever started.
const home = process.env.ATELIER_HOME;
const meta = id => cards.load(id).meta;
const eventsOf = id => events.read({ sinceMin: 5 }).filter(e => e.id === id).map(e => e.type);
const setting = v => v === undefined ? fs.rmSync(path.join(home, 'config.json'), { force: true }) : fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(v));
const USED_ALL = 'for the lead: used all 4 iterations; check pass. Extend with: atelier extend x (--iterations N --hours N --budget N)';

test('a task whose runner died goes back in the queue once, with no stalled line; a second death is the lead\'s', () => {
  const dead = { pid: 999999, heartbeat: new Date(Date.now() - 10 * 60_000).toISOString(), iteration: 2, iterations: 5 };
  card('d1', 'running', dead);
  const changes = [];
  assert.equal(tick.resumeDeadOnce(meta('d1'), changes), true);
  assert.equal(meta('d1').status, 'queued');
  assert.equal(Number(meta('d1').iteration), 2, 'it carries on from where it was');
  assert.deepEqual(eventsOf('d1'), ['queued'], 'nothing the lead is woken for');
  assert.match(changes.join('\n'), /d1 requeued: its runner had died/);
  // It dies again soon after: not resumed a second time.
  cards.update('d1', { status: 'running', ...dead });
  assert.equal(tick.resumeDeadOnce(meta('d1')), false);
  assert.equal(meta('d1').status, 'running', 'left for the stalled path');
  // A death long after the first is a new accident.
  cards.update('d1', { auto_resumed: new Date(Date.now() - 13 * 3600_000).toISOString() });
  assert.equal(tick.resumeDeadOnce(meta('d1')), true);
  card('d1', 'done');
});

test('a task out of iterations with a passing check and fresh commits gets one more, once', () => {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'base');
  git('branch', 'atelier/x1');
  const paused = { reason: USED_ALL, iteration: 4, iterations: 4, repo, branch: 'atelier/x1', base: 'main' };
  const before = min => new Date(Date.now() - min * 60_000).toISOString(), later = min => new Date(Date.now() + min * 60_000).toISOString();

  card('x1', 'paused', { ...paused, iter_started: before(5) });
  const changes = [];
  assert.equal(tick.extendOnce(meta('x1'), changes), true);
  assert.equal(meta('x1').status, 'queued');
  assert.equal(Number(meta('x1').iterations), 5);
  assert.deepEqual(eventsOf('x1'), ['extended']);
  assert.match(changes.join('\n'), /x1 extended by one iteration/);
  // It used that one too and paused again: now the lead decides.
  cards.update('x1', { status: 'paused', reason: USED_ALL.replace('4', '5') });
  assert.equal(tick.extendOnce(meta('x1')), false);
  assert.equal(meta('x1').status, 'paused');

  // Not extended: a failing check, a last iteration that committed nothing, another kind of pause, no branch to read.
  const no = (id, extra) => { card(id, 'paused', { ...paused, iter_started: before(5), ...extra }); assert.equal(tick.extendOnce(meta(id)), false, id); assert.equal(meta(id).status, 'paused'); card(id, 'done'); };
  no('x2', { reason: USED_ALL.replace('check pass', 'check fail') });
  no('x3', { iter_started: later(60) });
  no('x4', { reason: 'for the lead: reached its $18 budget ($18.78 spent); check pass. Extend with: atelier extend x4' });
  no('x5', { reason: 'for the lead: blocked: waiting on the design' });
  no('x6', { branch: 'atelier/missing' });
  // Nor a pause from a while ago: the lead has seen that one and left it.
  card('x8', 'paused', { ...paused, iter_started: before(5) });
  assert.equal(tick.extendOnce({ ...meta('x8'), updated: before(30) }), false);
  assert.equal(meta('x8').status, 'paused');
  card('x8', 'done');
  card('x1', 'done');
});

test('"selfHeal": false in config.json turns both off', () => {
  setting({ selfHeal: false });
  try {
    card('d2', 'running', { pid: 999999 });
    assert.equal(tick.resumeDeadOnce(meta('d2')), false);
    card('x7', 'paused', { reason: USED_ALL, iterations: 4, repo: path.join(root, 'repo'), branch: 'atelier/x1', iter_started: new Date(Date.now() - 60_000).toISOString() });
    assert.equal(tick.extendOnce(meta('x7')), false);
  } finally { setting(undefined); card('d2', 'done'); card('x7', 'done'); }
});

test('news about a task that has moved on no longer waits on the lead, and an idle lead is not restarted over it', async () => {
  const e = type => ({ type, id: 't1' });
  assert.equal(leadNow.settled(e('needs-lead'), 'queued'), true);
  assert.equal(leadNow.settled(e('needs-lead'), 'paused'), false);
  assert.equal(leadNow.settled(e('stalled'), 'running'), true);
  assert.equal(leadNow.settled(e('stalled'), 'stalled'), false);
  assert.equal(leadNow.settled(e('requested'), 'done'), true);
  assert.equal(leadNow.settled(e('requested'), 'requested'), false);
  assert.equal(leadNow.settled(e('needs-lead'), undefined), false, 'project news always counts');
  assert.equal(leadNow.settled(e('done'), 'done'), false);

  // A stand-in lead, silent for 30 minutes, and a needs-lead line 15 minutes old.
  const lead = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true });
  const isAlive = () => lead.exitCode === null && lead.signalCode === null;
  const record = path.join(root, 'lead.jsonl');
  try {
    fs.writeFileSync(path.join(dir, 'lead.pid'), String(lead.pid));
    const old = new Date(Date.now() - 120 * 60_000), quiet = new Date(Date.now() - 30 * 60_000);
    fs.utimesSync(path.join(dir, 'lead.pid'), old, old);
    fs.writeFileSync(record, '{}\n');
    fs.utimesSync(record, quiet, quiet);
    fs.writeFileSync(path.join(dir, 'lead-transcript.txt'), record);
    fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date(Date.now() - 15 * 60_000).toISOString(), id: 'w1', type: 'needs-lead', msg: 'used all 4 iterations; check pass' }) + '\n');
    card('w1', 'running'); // extended by the scheduler since
    tick.wakeIdleLeads();
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(isAlive(), true, 'left alone: the pause fixed itself');
    cards.update('w1', { status: 'paused' }); // still waiting on the lead
    const changes = [];
    tick.wakeIdleLeads(changes);
    for (let i = 0; i < 50 && isAlive(); i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(isAlive(), false, 'the old rule still holds for news that does wait');
    assert.match(changes.join('\n'), /idle lead woken/);
  } finally {
    if (isAlive()) lead.kill();
    fs.writeFileSync(path.join(dir, 'lead.pid'), String(process.pid));
    fs.rmSync(path.join(dir, 'lead-transcript.txt'), { force: true });
    card('w1', 'done');
  }
});
