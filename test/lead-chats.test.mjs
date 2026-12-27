// An ended lead's transcript is moved out of Claude Code's folder, so the Claude desktop app lists each lead chat
// once (C-60, lib/lead-chats.mjs). Covered: the real `atelier lead` over three restarts with a stand-in for claude
// that writes transcripts and runs the lead's own start hook; which chats are never moved; and that spend and the
// lead's restarts read the same after a move.
//   node --test test/lead-chats.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadchats-'));
const home = path.join(tmp, 'home'), claude = path.join(tmp, 'claude');
const projects = path.join(claude, 'projects'), sessions = path.join(claude, 'sessions');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = projects;
for (const d of [path.join(home, 'board'), projects, sessions]) fs.mkdirSync(d, { recursive: true });
const project = await import('../lib/project.mjs');
const chats = await import('../lib/lead-chats.mjs');
const meter = await import('../lib/meter.mjs');
const budget = await import('../lib/budget.mjs');
const activity = await import('../lib/lead-activity.mjs');
const tick = await import('../lib/tick.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'atelier.mjs');
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
  assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
}
fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ demo: repo }));
project.init('demo');
const state = project.dir('demo');

const running = [];
const sleeper = () => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true });
  running.push(p);
  return p;
};
after(async () => {
  await Promise.all(running.map(p => new Promise(done => { if (p.exitCode !== null || p.signalCode) return done(); p.once('exit', done); p.kill(); })));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const folder = path.join(projects, 'C--made-up-repo');
const aside = path.join(home, 'lead-chats', 'C--made-up-repo');
const opening = alias => ({ type: 'attachment', entrypoint: 'cli', attachment: { type: 'hook_additional_context', hookEvent: 'SessionStart', content: [`You are the lead for ${alias}. Your memory may have just been reset.`] } });
const reply = (entrypoint = 'cli') => ({ type: 'assistant', entrypoint, timestamp: new Date().toISOString(), message: { id: crypto.randomUUID(), model: 'claude-test', usage: { input_tokens: 1000, output_tokens: 500 }, content: [{ type: 'text', text: 'Shift started.' }] } });
// A made-up transcript in Claude Code's folder. `noted`: its hooks told Atelier about it.
function chat(lines = [opening('demo'), reply()], { noted = true } = {}) {
  const id = crypto.randomUUID(), file = path.join(folder, `${id}.jsonl`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  if (noted) chats.note('demo', id, file);
  return { id, file, moved: path.join(aside, `${id}.jsonl`) };
}
const reset = () => {
  for (const f of ['lead.pid', 'lead-transcript.txt', 'lead-chats.json', 'lead-restarts.json', 'lead.restart', 'lead.wanted', 'lead.stop', 'lead.loop']) fs.rmSync(path.join(state, f), { force: true });
  for (const d of [folder, aside, sessions]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(sessions, { recursive: true });
};
const open = (id, pid) => fs.writeFileSync(path.join(sessions, `${pid}.json`), JSON.stringify({ pid, sessionId: id }));

test('over three restarts only the running lead\'s chat is ever where the desktop app looks', () => {
  reset();
  const seen = path.join(tmp, 'seen.jsonl'), stub = path.join(tmp, 'claude.mjs');
  // Does what Claude Code does that matters here: a transcript, a line in its sessions folder, the lead's start hook.
  fs.writeFileSync(stub, `
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const folder = ${JSON.stringify(folder)}, seen = ${JSON.stringify(seen)}, state = ${JSON.stringify(state)};
const run = fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8').trim().split('\\n').length : 0;
const id = crypto.randomUUID(), file = path.join(folder, id + '.jsonl');
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(${JSON.stringify(sessions)}, process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: id }));
const hook = spawnSync(process.execPath, [${JSON.stringify(CLI)}, 'lead-context', 'demo'], { input: JSON.stringify({ session_id: id, transcript_path: file }), encoding: 'utf8', windowsHide: true });
const context = JSON.parse(hook.stdout).hookSpecificOutput.additionalContext;
const lines = [{ type: 'attachment', entrypoint: 'cli', attachment: { type: 'hook_additional_context', hookEvent: 'SessionStart', content: [context] } }, ${JSON.stringify(reply())}];
fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\\n') + '\\n');
fs.appendFileSync(seen, JSON.stringify({ id, args: process.argv.slice(2), listed: fs.readdirSync(folder) }) + '\\n');
fs.writeFileSync(path.join(state, run < 3 ? 'lead.restart' : 'lead.stop'), '1');
`);
  const r = spawnSync(process.execPath, [CLI, 'lead', 'demo'], { env: { ...process.env, ATELIER_LEAD_CLAUDE: stub }, windowsHide: true, encoding: 'utf8', timeout: 180_000 });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}${r.error || ''}`);
  const runs = fs.readFileSync(seen, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(runs.length, 4, 'the first start and three restarts');
  for (const run of runs) {
    assert.deepEqual(run.listed, [`${run.id}.jsonl`], 'earlier sessions are out of the folder');
    // How a lead starts is unchanged: the connected chat the owner keeps.
    assert.equal(run.args[run.args.indexOf('--remote-control') + 1], 'demo lead');
  }
  assert.deepEqual(fs.readdirSync(folder), [], 'the last one moved as the lead stopped');
  assert.deepEqual(fs.readdirSync(aside).sort(), runs.map(x => `${x.id}.jsonl`).sort(), 'all four kept, none deleted');
  assert.equal(fs.readFileSync(path.join(state, 'lead-transcript.txt'), 'utf8'), path.join(aside, `${runs[3].id}.jsonl`));
});

test('a lead still running keeps its file', () => {
  reset();
  const listed = chat(), current = chat();
  open(listed.id, process.pid); // Claude Code says it is open
  // The other isn't in Claude Code's list (yet), but the lead's process lives and last reported it.
  fs.writeFileSync(path.join(state, 'lead.pid'), String(sleeper().pid));
  fs.writeFileSync(path.join(state, 'lead-transcript.txt'), current.file);
  assert.equal(chats.setAside('demo'), 0);
  assert.ok(fs.existsSync(listed.file) && fs.existsSync(current.file));
});

test('nothing moves when which sessions are open cannot be told', () => {
  reset();
  const c = chat();
  fs.writeFileSync(path.join(sessions, '1.json'), '{ half a fi');
  assert.equal(chats.setAside('demo'), 0);
  fs.rmSync(sessions, { recursive: true });
  assert.equal(chats.setAside('demo'), 0);
  assert.ok(fs.existsSync(c.file));
});

test('only a chat the lead made, noted from now on, is moved', () => {
  reset();
  const old = chat(undefined, { noted: false }); // already in the owner's list before this was built
  const mine = chat([{ type: 'user', entrypoint: 'cli', message: { content: 'You are the lead for demo. (the owner quoting it)' } }, reply()]);
  const other = chat([opening('another'), reply()]);
  const takenOver = chat([opening('demo'), reply(), reply('claude-desktop')]);
  const lead = chat();
  assert.equal(chats.setAside('demo'), 1);
  for (const c of [old, mine, other, takenOver]) assert.ok(fs.existsSync(c.file) && !fs.existsSync(c.moved));
  assert.ok(!fs.existsSync(lead.file) && fs.existsSync(lead.moved));
});

test('a note must name a transcript in Claude Code\'s own folder', () => {
  reset();
  const id = crypto.randomUUID();
  chats.note('demo', id, path.join(tmp, 'elsewhere', `${id}.jsonl`));
  chats.note('demo', id, path.join(folder, 'another-name.jsonl'));
  chats.note('demo', '../x', path.join(folder, '../x.jsonl'));
  assert.ok(!fs.existsSync(path.join(state, 'lead-chats.json')));
});

test('nothing is written over, and a moved chat brought back stays back', () => {
  reset();
  const c = chat();
  fs.mkdirSync(aside, { recursive: true });
  fs.writeFileSync(c.moved, 'already here');
  assert.equal(chats.setAside('demo'), 0);
  assert.equal(fs.readFileSync(c.moved, 'utf8'), 'already here');
  assert.ok(fs.existsSync(c.file));
  fs.rmSync(c.moved);
  assert.equal(chats.setAside('demo'), 1);
  fs.renameSync(c.moved, c.file);
  assert.equal(chats.setAside('demo'), 0);
  assert.ok(fs.existsSync(c.file));
});

test('sub-agents go with it, and spend and the last step read the same', () => {
  reset();
  const c = chat();
  const sub = path.join(folder, c.id, 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, 'agent-1.jsonl'), JSON.stringify(reply()) + '\n');
  budget.recordLead('demo', c.id, c.file);
  fs.writeFileSync(path.join(state, 'lead-transcript.txt'), c.file);
  const read = () => ({
    spent: meter.recent().reduce((n, m) => n + m[1], 0), messages: meter.recent().length,
    lead: fs.readFileSync(path.join(state, 'lead-usage.json'), 'utf8'),
    step: activity.forProject('demo'), at: fs.statSync(path.join(state, 'lead-transcript.txt')).mtimeMs,
  });
  const before = read();
  assert.equal(before.messages, 2);
  assert.equal(chats.setAside('demo'), 1);
  assert.ok(fs.existsSync(path.join(aside, c.id, 'subagents', 'agent-1.jsonl')));
  assert.ok(!fs.existsSync(path.join(folder, c.id)));
  const after = read();
  assert.ok(Math.abs(after.at - before.at) < 2, 'the record keeps its time');
  assert.deepEqual({ ...after, at: 0 }, { ...before, at: 0 });
});

test('a running lead is still restarted on an error after earlier chats are moved', () => {
  reset();
  const earlier = chat();
  const failed = { type: 'assistant', entrypoint: 'cli', isApiErrorMessage: true, timestamp: new Date(Date.now() - 10 * 60_000).toISOString(), message: { id: 'e', content: [{ type: 'text', text: 'API Error: connection lost' }] } };
  const current = chat([opening('demo'), failed]);
  fs.writeFileSync(path.join(state, 'lead.wanted'), 'x');
  fs.writeFileSync(path.join(state, 'lead.pid'), String(sleeper().pid));
  fs.writeFileSync(path.join(state, 'lead-transcript.txt'), current.file);
  const later = new Date(Date.now() + 1000);
  fs.utimesSync(path.join(state, 'lead-transcript.txt'), later, later);
  chats.sweep();
  assert.ok(fs.existsSync(earlier.moved) && fs.existsSync(current.file));
  const changes = [];
  tick.restartErroredLeads(changes, { reachable: () => true });
  assert.deepEqual(changes, ['demo: lead restarted after an API error']);
});

test('the lead\'s Stop hook notes a session too, so one already running is covered', () => {
  reset();
  const c = chat(undefined, { noted: false });
  spawnSync(process.execPath, [CLI, 'lead-stop', 'demo'], { input: JSON.stringify({ session_id: c.id, transcript_path: c.file }), encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'lead-chats.json'), 'utf8'))[c.id], c.file);
});

test('a copy of the board moves nothing of the owner\'s', () => {
  reset();
  const c = chat();
  const profile = path.join(tmp, 'owner');
  fs.mkdirSync(path.join(profile, '.atelier'), { recursive: true });
  fs.writeFileSync(path.join(profile, '.atelier', 'repos.json'), JSON.stringify({ demo: repo }));
  const script = `const m = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'lib', 'lead-chats.mjs')).href)}); console.log(m.setAside('demo'));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, USERPROFILE: profile, HOME: profile }, encoding: 'utf8', windowsHide: true });
  assert.equal(r.stdout.trim(), '0', r.stderr);
  assert.ok(fs.existsSync(c.file));
});
