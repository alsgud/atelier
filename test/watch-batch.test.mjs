// The lead's watch wakes it once for a batch of team news (round 6 efficiency, E3 #6): team lines are held a short
// while so several arrive in one wake, the owner's decisions still wake it at once (taking what was held along),
// and nothing wakes it for `paced`, another `push-failed` in the same outage, or a request it has already ruled on.
// Also the Stop hook beside it: a lead stopping just as its watch exits with news isn't told to start a watch.
// Runs the real CLI in a throwaway ATELIER_HOME with a short hold (ATELIER_WATCH_BATCH_MS); no agent ever starts.
// The alias carries this test's pid so nothing reaches a real project.
//   node --test test/watch-batch.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const ALIAS = `batchtest${process.pid}`;
const HOLD = 8000;
// A watch prints nothing until its startup sweep of older copies has finished, and that PowerShell listing takes
// several seconds on a busy PC (C-42's check failed on it). So a wake that shouldn't be held gets a generous
// deadline, and where the hold could pass inside that, the watch is given a hold far longer than the deadline.
const SOON = 60_000;
const LONG_MS = 600_000;
const LONG = { ATELIER_WATCH_BATCH_MS: String(LONG_MS) };
let root, home, env;
const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
// The timer is cleared once `p` settles, or a long limit would keep the test process up after its last test.
const within = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms); })]).finally(() => clearTimeout(t));
};
const OWNERS = new Set(['ask-answered', 'owner-note', 'approved', 'checklist-judged', 'gate']); // the owner's lines say so, as the real ones do
const event = (type, msg, { id = ALIAS, agoMs = 0 } = {}) => fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date(Date.now() - agoMs).toISOString(), id, type, msg, ...(OWNERS.has(type) && { actor: 'owner' }) }) + '\n');
const card = (id, status) => fs.writeFileSync(path.join(home, 'board', `${id}.md`), `---\nid: ${id}\ntitle: Request ${id}\nstatus: ${status}\nproject: ${ALIAS}\n---\n\n## Goal\n\nx\n`);
const mark = () => Number(fs.readFileSync(path.join(home, 'projects', ALIAS, 'watch.offset'), 'utf8'));
const logEnd = () => fs.statSync(path.join(home, 'events.jsonl')).size;
function once(extra = {}) {
  const child = spawn(process.execPath, [CLI, 'watch', ALIAS, '--once'], { env: { ...env, ...extra }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  child.out = ''; child.err = '';
  child.stdout.on('data', d => { child.out += d; });
  child.stderr.on('data', d => { child.err += d; });
  child.exited = new Promise(r => child.on('close', r));
  return child;
}
// A watch that has started from the end of the log as it is now: it writes its place as it starts.
// The startup sweep can take well over 10 s on a busy PC, so allow 60 s; the loop still ends as soon as the place is written.
async function armed(extra) {
  const file = path.join(home, 'projects', ALIAS, 'watch.offset');
  fs.rmSync(file, { force: true });
  const w = once(extra);
  for (let i = 0; i < 600 && w.exitCode === null && !fs.existsSync(file); i++) await sleep(100);
  if (w.exitCode !== null || !fs.existsSync(file)) throw new Error(`the watch did not start: ${w.out}${w.err}`);
  return w;
}
async function stop(w) { if (w.exitCode === null) { w.kill(); await w.exited; } }

before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-batch-'));
  home = path.join(root, 'home');
  env = { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1', ATELIER_WATCH_BATCH_MS: String(HOLD) };
  fs.mkdirSync(path.join(home, 'projects', ALIAS), { recursive: true });
  fs.mkdirSync(path.join(home, 'board'));
  fs.writeFileSync(path.join(home, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
  fs.writeFileSync(path.join(home, 'events.jsonl'), '');
});
after(() => {
  for (const c of children) if (c.exitCode === null) c.kill();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a copy may still hold a file */ }
});

test('team news a little apart arrives as one wake, after the hold', async () => {
  const w = await armed();
  const t0 = Date.now();
  event('done', 'first task merged');
  await sleep(3000);
  assert.equal(w.exitCode, null, 'the first line alone has not woken the lead');
  assert.equal(w.out, '');
  event('review', 'second task is ready');
  await within(w.exited, HOLD + SOON);
  assert.ok(Date.now() - t0 >= HOLD - 500, `held for the batch (${Date.now() - t0} ms)`);
  assert.match(w.out, /TEAM · done · .* first task merged\r?\nTEAM · review · .* second task is ready/);
  assert.match(w.out, /start the watch again/);
});

test('an owner decision wakes the lead at once and brings the held team news with it', async () => {
  const w = await armed(LONG);
  event('failed', 'a task failed');
  await sleep(2500);
  assert.equal(w.exitCode, null);
  event('ask-answered', 'A-1 "Pick one" ANSWERED: B');
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · failed · .* a task failed\r?\nOWNER DECIDED · ask-answered · .* ANSWERED: B/);
});

for (const type of ['owner-note', 'approved', 'checklist-judged', 'gate']) {
  test(`the owner's ${type} is never held`, async () => {
    const w = await armed(LONG);
    event(type, type === 'approved' ? 'plan approved by owner' : `the owner's ${type}`);
    await within(w.exited, SOON);
    assert.match(w.out, new RegExp(`OWNER DECIDED · ${type} · `));
  });
}

test('team news held when a watch dies is not lost: the next watch prints it, without holding old news again', async () => {
  const w = await armed(LONG);
  const before = logEnd();
  event('needs-lead', 'a task is waiting for the lead');
  await sleep(3000);
  assert.equal(w.exitCode, null);
  assert.ok(mark() <= before, 'the place has not moved past held news');
  await stop(w);
  assert.equal(w.out, '');
  // Age the line past the hold where it lies (same length, so the kept place still points at it).
  const log = path.join(home, 'events.jsonl');
  const old = new Date(Date.now() - LONG_MS - 1000).toISOString();
  fs.writeFileSync(log, fs.readFileSync(log, 'utf8').replace(/"ts":"[^"]+"(?=[^\n]*a task is waiting for the lead)/, `"ts":"${old}"`));
  const next = once(LONG);
  await within(next.exited, SOON);
  assert.match(next.out, /TEAM · needs-lead · .* waiting for the lead/);
});

test('paced does not wake the lead; it rides along with the next real news', async () => {
  const w = await armed({ ATELIER_WATCH_BATCH_MS: '3000' });
  event('paced', 'paced: plan window nearly full');
  await sleep(6000);
  for (let i = 0; i < 600 && mark() !== logEnd(); i++) await sleep(100);
  assert.equal(w.exitCode, null, 'paced alone woke nobody');
  assert.equal(w.out, '');
  assert.equal(mark(), logEnd(), 'and the watch moved past it');
  event('done', 'a task merged');
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · paced · .*\r?\nTEAM · done · /);
});

test('push-failed wakes the lead once per outage, and again after a push has worked', async () => {
  const short = { ATELIER_WATCH_BATCH_MS: '1000' };
  let w = await armed(short);
  event('push-failed', 'could not reach GitHub');
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · push-failed · .* could not reach GitHub/);

  w = once(short);
  await sleep(2500);
  event('push-failed', 'backup of atelier/abcd failed: could not reach GitHub');
  await sleep(5000);
  assert.equal(w.exitCode, null, 'the same outage again woke nobody');
  assert.equal(w.out, '');
  event('pushed', '2 commit(s) on main pushed to GitHub');
  await sleep(2500);
  assert.equal(w.exitCode, null, 'a push that worked is not news');
  event('push-failed', 'GitHub refused the push');
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · push-failed · .* GitHub refused the push/);
  assert.match(w.out, /backup of atelier\/abcd failed/, 'the quiet line rode along');
  assert.doesNotMatch(w.out, /pushed to GitHub/);
});

test('a request the lead has already ruled on does not wake it; one still waiting does', async () => {
  const short = { ATELIER_WATCH_BATCH_MS: '4000' };
  const w = await armed(short);
  card('rq01', 'requested');
  event('requested', 'backend → lead: please widen my files', { id: 'rq01' });
  await sleep(1500);
  card('rq01', 'queued'); // the lead approved it while the watch was holding the line
  await sleep(6000);
  assert.equal(w.exitCode, null, 'a closed request woke nobody');
  assert.equal(w.out, '');
  card('rq02', 'requested');
  event('requested', 'frontend → lead: which contract?', { id: 'rq02' });
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · requested · rq02 · /);
  assert.doesNotMatch(w.out, /rq01/);
});

test('a pause the scheduler has already fixed by itself does not wake the lead; one still paused does', async () => {
  const short = { ATELIER_WATCH_BATCH_MS: '4000' };
  const w = await armed(short);
  card('ps01', 'paused');
  event('needs-lead', 'used all 4 iterations; check pass', { id: 'ps01' });
  await sleep(1500);
  card('ps01', 'queued'); // one more iteration, given by the scheduler while the watch was holding the line
  await sleep(6000);
  assert.equal(w.exitCode, null, 'a pause that fixed itself woke nobody');
  assert.equal(w.out, '');
  card('ps02', 'paused');
  event('needs-lead', 'blocked: waiting on the design', { id: 'ps02' });
  await within(w.exited, SOON);
  assert.match(w.out, /TEAM · needs-lead · ps02 · /);
  assert.doesNotMatch(w.out, /ps01/);
});

test('"watchBatchMin": 0 in config.json turns the hold off: every line wakes the lead as before', async () => {
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ watchBatchMin: 0 }));
  try {
    for (const [type, msg] of [['done', 'a task merged'], ['paced', 'paced: plan window nearly full']]) {
      const w = await armed({ ATELIER_WATCH_BATCH_MS: '' });
      event(type, msg);
      await within(w.exited, SOON);
      assert.match(w.out, new RegExp(`TEAM · ${type} · `));
    }
  } finally { fs.rmSync(path.join(home, 'config.json'), { force: true }); }
});

test('with no setting, team news is held for minutes, not seconds', async () => {
  const w = await armed({ ATELIER_WATCH_BATCH_MS: '' });
  event('done', 'a task merged');
  await sleep(8000);
  assert.equal(w.exitCode, null, 'still holding');
  // The same line, three minutes old, is printed at once by the next watch.
  await stop(w);
  event('review', 'an older line', { agoMs: 181_000 });
  const next = once({ ATELIER_WATCH_BATCH_MS: '' });
  await within(next.exited, SOON);
  assert.match(next.out, /TEAM · done · .*\r?\nTEAM · review · /);
});

// The Stop hook just after the watch has exited with news (E3, "Your watch isn't running"). The session record is a
// stand-in with the lines Claude Code writes when a background command finishes and when it hands that to the lead.
const stopHook = transcript => spawnSync(process.execPath, [CLI, 'lead-stop', ALIAS], { env, input: JSON.stringify({ session_id: 's', stop_hook_active: false, ...(transcript && { transcript_path: transcript }) }), encoding: 'utf8', windowsHide: true }).stdout;
const queueLine = (operation, agoMs = 0) => JSON.stringify({ type: 'queue-operation', operation, timestamp: new Date(Date.now() - agoMs).toISOString(), ...(operation === 'enqueue' && { content: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>Background command "watch" completed (exit code 0)</summary>\n</task-notification>' }) }) + '\n';
async function woken() {
  const w = await armed();
  event('ask-answered', 'A-9 "Which one" ANSWERED: A');
  await within(w.exited, SOON);
  assert.match(w.out, /OWNER DECIDED · ask-answered/);
}

test('a lead stopping just as its watch exits with news is let go once: the news is already on its way', async () => {
  const record = path.join(root, 'session-a.jsonl');
  await woken();
  fs.writeFileSync(record, JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text: 'All quiet.' }] } }) + '\n' + queueLine('enqueue'));
  assert.doesNotMatch(stopHook(record), /watch isn't running/, 'no order to start a watch while the wake is queued');
  assert.match(stopHook(record), /watch isn't running/, 'one exit excuses one stop only');
});

test('a lead that has been handed the news and still has no watch is sent back to start one', async () => {
  const record = path.join(root, 'session-b.jsonl');
  await woken();
  fs.writeFileSync(record, queueLine('enqueue') + queueLine('dequeue'));
  assert.match(stopHook(record), /watch isn't running[\s\S]*Bash or PowerShell/);
});

test('with no wake queued, no session record, or an exit a while ago, the lead is sent back as before', async () => {
  const record = path.join(root, 'session-c.jsonl');
  await woken();
  fs.writeFileSync(record, queueLine('enqueue', 60_000));
  assert.match(stopHook(record), /watch isn't running/, 'the only queued line is from before this exit');
  assert.match(stopHook(), /watch isn't running/, 'no record to check');
  assert.match(stopHook(path.join(root, 'missing.jsonl')), /watch isn't running/, 'a record that cannot be read');
  // The same queued wake, but the watch exited a minute ago.
  const wokeFile = path.join(home, 'projects', ALIAS, 'watch-woke.json');
  fs.writeFileSync(wokeFile, JSON.stringify({ at: Date.now() - 60_000 }));
  fs.writeFileSync(record, queueLine('enqueue', 58_000));
  assert.match(stopHook(record), /watch isn't running/);
});

test('"watchWakeGraceSec": 0 in config.json turns that off: the lead is always sent back', async () => {
  const record = path.join(root, 'session-d.jsonl');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ watchWakeGraceSec: 0 }));
  try {
    await woken();
    fs.writeFileSync(record, queueLine('enqueue'));
    assert.match(stopHook(record), /watch isn't running/);
  } finally { fs.rmSync(path.join(home, 'config.json'), { force: true }); }
});
