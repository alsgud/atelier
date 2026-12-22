// Lead rotation (lib/tick.mjs rotateLeads, lib/lead-activity.mjs contextTokens): between turns, a lead whose session
// has grown past about 200k tokens, or one with news waiting after over an hour quiet and a session big enough that a
// cold re-read costs more than a fresh start, is restarted fresh through the lead.restart path. Busy, held, just-woken,
// small or newsless leads, ones the owner is talking with, and ones with a task landing or a sub-agent or background
// command still open (openWork, up to a time limit) are left alone, and the off switches work. Runs in a throwaway ATELIER_HOME with a stand-in
// lead (a sleeping node process) and fake transcripts; no agent ever starts.
//   node --test test/lead-rotate.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadrotate-'));
const HOME = process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
const ALIAS = 'rotatetest';
const dir = path.join(HOME, 'projects', ALIAS);
const transcript = path.join(root, 'lead.jsonl');
const eventsFile = path.join(HOME, 'events.jsonl');
const configFile = path.join(HOME, 'config.json');
const children = [];
let tick, leadNow;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const isAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async lead => { for (let i = 0; i < 50 && isAlive(lead.pid); i++) await sleep(100); return !isAlive(lead.pid); };
const ago = m => new Date(Date.now() - m * 60_000);
const leadEvents = () => (fs.existsSync(eventsFile) ? fs.readFileSync(eventsFile, 'utf8') : '').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => e.type === 'lead').map(e => e.msg);
const answer = (tokens, at) => ({ type: 'assistant', timestamp: at.toISOString(), message: { content: [{ type: 'text', text: 'Re-armed.' }],
  usage: { input_tokens: 5, cache_read_input_tokens: tokens - 1005, cache_creation_input_tokens: 1000, output_tokens: 40 } } });

// A live stand-in lead whose last answer read `tokens`, written `min` minutes ago; `open` leaves its turn unfinished.
function setup({ tokens, min = 10, open = false }) {
  for (const f of ['lead-restarts.json', 'lead.restart', 'lead.held-until', 'lead.pid', 'lead-transcript.txt', 'watch-woke.json']) fs.rmSync(path.join(dir, f), { force: true });
  fs.rmSync(eventsFile, { force: true });
  const lead = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  children.push(lead);
  fs.writeFileSync(path.join(dir, 'lead.pid'), String(lead.pid));
  fs.utimesSync(path.join(dir, 'lead.pid'), ago(300), ago(300));
  fs.writeFileSync(path.join(dir, 'lead-transcript.txt'), transcript);
  const lines = [{ type: 'user', timestamp: ago(min + 1).toISOString(), message: { content: 'Start your shift.' } },
    // A helper's answer later in the record must not count as the lead's own size.
    answer(tokens, ago(min)), { ...answer(900_000, ago(min)), isSidechain: true }];
  if (!open) lines.push({ type: 'system', subtype: 'turn_duration', timestamp: ago(min).toISOString() });
  fs.writeFileSync(transcript, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  fs.utimesSync(transcript, ago(min), ago(min));
  return lead;
}
const news = (min, type = 'done', id = ALIAS) => fs.appendFileSync(eventsFile, JSON.stringify({ ts: ago(min).toISOString(), id, type, msg: 'news' }) + '\n');
const rotated = () => fs.existsSync(path.join(dir, 'lead.restart'));

before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(HOME, 'board'));
  fs.mkdirSync(path.join(HOME, 'runs'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
  fs.writeFileSync(path.join(dir, 'lead.wanted'), '');
  tick = await import('../lib/tick.mjs');
  leadNow = await import('../lib/lead-activity.mjs');
});
beforeEach(() => fs.rmSync(configFile, { force: true }));
after(() => {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill();
  fs.rmSync(root, { recursive: true, force: true });
});

test('the session size is the last answer\'s input, cached or not, and 0 without a record', () => {
  setup({ tokens: 123_456 });
  assert.equal(leadNow.contextTokens(transcript), 123_456);
  assert.equal(leadNow.contextTokens(path.join(root, 'missing.jsonl')), 0);
});

test('a big session is restarted fresh once the lead is quiet, and counts as a restart', async () => {
  const lead = setup({ tokens: 230_000, min: 5 });
  const changes = [];
  tick.rotateLeads(changes);
  assert.ok(rotated(), 'the restart flag is written so the lead\'s loop starts a fresh session');
  assert.ok(await gone(lead), 'the old session is ended');
  assert.match(leadEvents().at(-1), /restarted fresh between turns: its session had grown to 230k tokens/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lead-restarts.json'), 'utf8')).length, 1);
  assert.deepEqual(changes, [`${ALIAS}: lead rotated to a fresh session`]);
});

test('a big session is left alone while the lead is mid-turn or has only just finished one', () => {
  setup({ tokens: 230_000, min: 5, open: true });
  tick.rotateLeads();
  assert.ok(!rotated(), 'mid-turn');
  setup({ tokens: 230_000, min: 1 });
  tick.rotateLeads();
  assert.ok(!rotated(), 'just finished');
});

// The owner's message `min` minutes ago, put in the record before the lead's answer (as Claude Code marks one).
function ownerWrote(min, text = 'Can you look at the dodge build?') {
  const lines = fs.readFileSync(transcript, 'utf8').trim().split('\n');
  lines.splice(1, 0, JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: ago(min).toISOString(), message: { role: 'user', content: text } }));
  const at = fs.statSync(transcript).mtime;
  fs.writeFileSync(transcript, lines.join('\n') + '\n');
  fs.utimesSync(transcript, at, at);
}

test('a big session the owner is talking in is left alone; once the talk is over half an hour old it is rotated', async () => {
  setup({ tokens: 230_000, min: 5 });
  ownerWrote(8);
  tick.rotateLeads();
  assert.ok(!rotated(), 'the owner wrote 8 minutes ago and may be typing the next message');
  setup({ tokens: 230_000, min: 5 });
  const lines = fs.readFileSync(transcript, 'utf8').trim().split('\n');
  lines.splice(1, 0, JSON.stringify({ type: 'attachment', timestamp: ago(7).toISOString(), attachment: { type: 'queued_command', prompt: 'and check the tests', origin: { kind: 'human' } } }));
  fs.writeFileSync(transcript, lines.join('\n') + '\n');
  fs.utimesSync(transcript, ago(5), ago(5));
  tick.rotateLeads();
  assert.ok(!rotated(), 'a message the owner typed while the lead was mid-turn counts too');
  setup({ tokens: 230_000, min: 5 });
  ownerWrote(8, 'Fresh restart: start your shift. Read atelier/PLAN.md first.');
  tick.rotateLeads();
  assert.ok(rotated(), 'the supervisor\'s start-up prompt is not the owner talking');
  const lead = setup({ tokens: 230_000, min: 5 });
  ownerWrote(45);
  tick.rotateLeads();
  assert.ok(rotated(), 'a talk 45 minutes ago is over');
  assert.ok(await gone(lead));
});

// Work the lead started `min` minutes ago, as Claude Code records it: the tool use, then a result carrying a task id.
function started(min, id, result, input = { run_in_background: true }) {
  put(-1, { type: 'assistant', timestamp: ago(min).toISOString(), message: { content: [{ type: 'tool_use', id: `tu-${id}`, name: 'Bash', input }] } },
    { type: 'user', timestamp: ago(min).toISOString(), toolUseResult: result, message: { content: [{ type: 'tool_result', tool_use_id: `tu-${id}`, content: 'started' }] } });
}
const helper = (min, id) => started(min, id, { isAsync: true, status: 'async_launched', agentId: id }, { description: 'Check a branch' });
const command = (min, id, cmd) => started(min, id, { stdout: '', backgroundTaskId: id }, { command: cmd, run_in_background: true });
// Adds lines near the start of the record (at = 1) or before its closing turn line (-1), keeping the record's age.
function put(at, ...add) {
  const lines = fs.readFileSync(transcript, 'utf8').trim().split('\n');
  lines.splice(at < 0 ? lines.length - 1 : at, 0, ...add.map(l => JSON.stringify(l)));
  const when = fs.statSync(transcript).mtime;
  fs.writeFileSync(transcript, lines.join('\n') + '\n');
  fs.utimesSync(transcript, when, when);
}
const notice = (id, status) => `<task-notification>\n<task-id>${id}</task-id>\n${status ? `<status>${status}</status>\n` : '<event>a line</event>\n'}</task-notification>`;
const ended = (id, status = 'completed') => put(-1, { type: 'queue-operation', operation: 'enqueue', timestamp: ago(6).toISOString(), content: notice(id, status) });

test('a big session is left alone while a sub-agent it started is still open, and rotated once it has finished', async () => {
  const lead = setup({ tokens: 230_000, min: 5 });
  helper(9, 'agent1');
  helper(9, 'agent2');
  ended('agent1');
  tick.rotateLeads();
  assert.ok(!rotated(), 'the second helper is still running');
  ended('agent2', 'failed');
  tick.rotateLeads();
  assert.ok(rotated(), 'both have ended, however they ended');
  assert.ok(await gone(lead));
});

test('a background command or monitor still open holds rotation; the lead\'s own watch does not', () => {
  setup({ tokens: 230_000, min: 5 });
  command(9, 'bash1', 'npm test');
  tick.rotateLeads();
  assert.ok(!rotated(), 'a command');
  put(-1, { type: 'user', timestamp: ago(6).toISOString(), origin: { kind: 'task-notification' }, message: { content: notice('bash1', 'killed') } });
  started(9, 'mon1', { taskId: 'mon1', timeoutMs: 45_000, persistent: false }, { command: 'tail -f build.log' });
  put(-1, { type: 'attachment', timestamp: ago(6).toISOString(), attachment: { type: 'queued_command', prompt: notice('mon1') } });
  tick.rotateLeads();
  assert.ok(!rotated(), 'a monitor\'s ordinary event is not its end');
  put(-1, { type: 'user', timestamp: ago(6).toISOString(), toolUseResult: { message: 'Successfully stopped task: mon1', task_id: 'mon1' }, message: { content: [] } });
  command(9, 'watch1', 'atelier watch rotatetest --once');
  command(9, 'watch2', 'node "C:/x/bin/atelier.mjs" watch rotatetest --once');
  tick.rotateLeads();
  assert.ok(rotated(), 'only watches are open, and a fresh lead starts its own');
});

test('a finished sub-agent that was sent another message counts as running again', () => {
  setup({ tokens: 230_000, min: 5 });
  helper(20, 'agent1');
  ended('agent1');
  started(8, 'again', { success: true, resumedAgentId: 'agent1' }, {});
  tick.rotateLeads();
  assert.ok(!rotated());
});

test('a helper open past the time limit stops holding rotation; "leadRotateWaitMin" sets the limit', () => {
  setup({ tokens: 230_000, min: 5 });
  helper(59, 'agent1');
  tick.rotateLeads();
  assert.ok(!rotated(), 'under an hour');
  setup({ tokens: 230_000, min: 5 });
  helper(61, 'agent1');
  tick.rotateLeads();
  assert.ok(rotated(), 'over an hour');
  fs.writeFileSync(configFile, JSON.stringify({ leadRotateWaitMin: 120 }));
  setup({ tokens: 230_000, min: 5 });
  helper(61, 'agent1');
  tick.rotateLeads();
  assert.ok(!rotated(), 'a longer limit');
});

test('open work is found even when megabytes of output have followed it', () => {
  setup({ tokens: 230_000, min: 5 });
  helper(30, 'agent1');
  const filler = JSON.stringify({ type: 'user', timestamp: ago(8).toISOString(), message: { content: 'x'.repeat(1_000_000) } });
  const lines = fs.readFileSync(transcript, 'utf8').trim().split('\n');
  lines.splice(-2, 0, ...Array(9).fill(filler));
  fs.writeFileSync(transcript, lines.join('\n') + '\n');
  assert.deepEqual(leadNow.openWork(transcript, ago(60).getTime()), ['agent1']);
});

test('nothing is rotated while one of the project\'s tasks is landing, however long it takes', () => {
  const card = path.join(HOME, 'board', 'rt02.md');
  const landing = pid => fs.writeFileSync(card, `---\nid: rt02\nproject: ${ALIAS}\nstatus: review\ntitle: x\nlanding: ${ago(300).toISOString()}\nlanding_pid: ${pid}\n---\n`);
  landing(process.pid);
  setup({ tokens: 230_000, min: 5 });
  tick.rotateLeads();
  assert.ok(!rotated(), 'the size half waits');
  setup({ tokens: 150_000, min: 90 });
  news(1);
  tick.rotateLeads();
  assert.ok(!rotated(), 'and so does the idle half');
  landing(2 ** 22 + 1); // no such process: the landing was cut off
  setup({ tokens: 230_000, min: 5 });
  tick.rotateLeads();
  assert.ok(rotated());
  fs.rmSync(card);
});

test('a lead its watch has just handed news to is left alone', () => {
  setup({ tokens: 230_000, min: 5 });
  fs.writeFileSync(path.join(dir, 'watch-woke.json'), JSON.stringify({ at: Date.now() }));
  tick.rotateLeads();
  assert.ok(!rotated());
});

test('a big session past 3 restarts this hour, or while the plan is held, is left alone', () => {
  setup({ tokens: 230_000, min: 5 });
  fs.writeFileSync(path.join(dir, 'lead-restarts.json'), JSON.stringify([1, 2, 3].map(m => ago(m * 10).toISOString())));
  tick.rotateLeads();
  assert.ok(!rotated(), 'restart cap');
  setup({ tokens: 230_000, min: 5 });
  tick.rotateLeads([], { planUntil: Date.now() + 3_600_000 });
  assert.ok(!rotated(), 'plan held');
});

test('news after over an hour quiet restarts a mid-size session fresh, not a small one', async () => {
  const lead = setup({ tokens: 150_000, min: 90 });
  news(1);
  tick.rotateLeads();
  assert.ok(rotated());
  assert.ok(await gone(lead));
  assert.match(leadEvents().at(-1), /news \(rotatetest done\) came after 90 min quiet/);
  setup({ tokens: 80_000, min: 90 });
  news(1);
  tick.rotateLeads();
  assert.ok(!rotated(), 'a small session costs no more to re-read than a fresh start');
});

test('a quiet lead with no news, news from before it last spoke, or under an hour quiet is left alone', () => {
  setup({ tokens: 150_000, min: 90 });
  tick.rotateLeads();
  assert.ok(!rotated(), 'no news');
  setup({ tokens: 150_000, min: 90 });
  news(100);
  tick.rotateLeads();
  assert.ok(!rotated(), 'old news');
  setup({ tokens: 150_000, min: 30 });
  news(1);
  tick.rotateLeads();
  assert.ok(!rotated(), 'under an hour');
});

test('news that has settled by itself is no reason to rotate', () => {
  setup({ tokens: 150_000, min: 90 });
  fs.writeFileSync(path.join(HOME, 'board', 'rt01.md'), `---\nid: rt01\nproject: ${ALIAS}\nstatus: running\ntitle: x\n---\n`);
  news(1, 'needs-lead', 'rt01');
  tick.rotateLeads();
  assert.ok(!rotated(), 'resumed since');
  setup({ tokens: 150_000, min: 90 });
  fs.writeFileSync(path.join(HOME, 'board', 'rt01.md'), `---\nid: rt01\nproject: ${ALIAS}\nstatus: paused\ntitle: x\n---\n`);
  news(1, 'needs-lead', 'rt01');
  tick.rotateLeads();
  assert.ok(rotated(), 'still paused');
  fs.rmSync(path.join(HOME, 'board', 'rt01.md'));
});

test('"leadRotateTokens": 0 turns rotation off; "leadRotateIdleMin": 0 turns off only the idle half', () => {
  fs.writeFileSync(configFile, JSON.stringify({ leadRotateTokens: 0 }));
  setup({ tokens: 230_000, min: 5 });
  tick.rotateLeads();
  assert.ok(!rotated(), 'all off');
  fs.writeFileSync(configFile, JSON.stringify({ leadRotateIdleMin: 0 }));
  setup({ tokens: 150_000, min: 90 });
  news(1);
  tick.rotateLeads();
  assert.ok(!rotated(), 'idle half off');
  setup({ tokens: 230_000, min: 5 });
  tick.rotateLeads();
  assert.ok(rotated(), 'size half still on');
});

test('a lower "leadRotateTokens" rotates sooner', () => {
  fs.writeFileSync(configFile, JSON.stringify({ leadRotateTokens: 100_000 }));
  setup({ tokens: 120_000, min: 5 });
  tick.rotateLeads();
  assert.ok(rotated());
});
