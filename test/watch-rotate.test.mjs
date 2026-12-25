// The lead's watch across an event log rotation: an owner decision written just before the log rolls over and one
// written just after both reach `atelier watch <alias> --once`, whether the watch is already polling or starts later
// from a kept mark that is now past the end of the fresh, short events.jsonl. Before the fix the watch kept an
// offset into events.jsonl alone, so it skipped those lines (or, with a kept mark, started from now and missed both).
// Runs the real CLI in a throwaway ATELIER_HOME with a tiny rotation limit; no agent ever starts.
//   node --test test/watch-rotate.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'atelier.mjs');
const ALIAS = `rotatetest${process.pid}`;
const LIMIT = 3000;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-rotate-'));
const home = path.join(root, 'home');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_EVENTS_ROTATE_BYTES = String(LIMIT);
const env = { ...process.env };
let events;
const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
// The timer is cleared once `p` settles, or a long limit would keep the test process up after its last test.
const within = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms); })]).finally(() => clearTimeout(t));
};
// A fresh watch has taken over 15 s to start, read and exit on a busy PC (2.5 to 4.4 s alone). This only stops a hang.
const SOON = 60_000;
const archives = () => fs.readdirSync(home).filter(f => /^events-\d+\.jsonl$/.test(f));
const logSize = () => fs.statSync(path.join(home, 'events.jsonl')).size;

function once() {
  const child = spawn(process.execPath, [CLI, 'watch', ALIAS, '--once'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  child.out = '';
  child.stdout.on('data', d => { child.out += d; });
  child.stderr.on('data', d => { child.out += d; });
  child.exited = new Promise(r => child.on('close', r));
  return child;
}

// Filler (not a decision) until the next line would cross the limit, so the caller's next emits roll it over.
function fillToEdge() {
  let i = 0;
  while (logSize() < LIMIT - 400) events.emit(ALIAS, 'note', `filler line ${i++}`);
}

before(async () => {
  fs.mkdirSync(path.join(home, 'projects', ALIAS), { recursive: true });
  fs.mkdirSync(path.join(home, 'board'));
  fs.writeFileSync(path.join(home, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
  fs.writeFileSync(path.join(home, 'events.jsonl'), '');
  events = await import(pathToFileURL(path.join(ROOT, 'lib', 'events.mjs')).href);
});
after(() => {
  for (const c of children) if (c.exitCode === null) c.kill();
  fs.rmSync(root, { recursive: true, force: true });
});

// Wait until the watch has just read the log, so it sleeps its 2 s before the next read. The watch takes its lock
// after it fixes its starting place, so a note logged after that is news to it, and once its kept place reaches the
// end of the log it has read it. Without this the test guessed with a fixed sleep: on a loaded PC the watch woke
// between the two decisions, heard only the first and exited, and the tests after this one failed with it.
async function justRead(w) {
  const lock = path.join(home, 'projects', ALIAS, 'watch.lock'), mark = path.join(home, 'projects', ALIAS, 'watch.offset');
  const read = () => { try { return Number(fs.readFileSync(mark, 'utf8')); } catch { return -1; } };
  const until = async ok => { while (!ok()) { assert.equal(w.exitCode, null, `watch ended early: ${w.out}`); await sleep(5); } };
  await within(until(() => fs.existsSync(lock)), SOON);
  events.emit(ALIAS, 'note', 'the watch is polling');
  const end = events.end();
  await within(until(() => read() === end), SOON);
}

test('a polling watch hears an owner decision on each side of a rotation', async () => {
  fillToEdge();
  const w = once();
  await justRead(w); // it has read once, found nothing for the lead, and is polling
  const before = archives().length;
  events.emit(ALIAS, 'gate', 'design approved by owner (before the roll)', { actor: 'owner' });
  while (archives().length === before) events.emit(ALIAS, 'note', 'more filler'); // rolls the log over
  events.emit(ALIAS, 'ask-answered', 'A-1 answered (after the roll)', { actor: 'owner' });
  assert.ok(logSize() < LIMIT, 'the fresh log is short');
  await within(w.exited, SOON);
  assert.match(w.out, /OWNER DECIDED · gate · .*before the roll/);
  assert.match(w.out, /OWNER DECIDED · ask-answered · .*after the roll/);
});

test('a watch started later from a kept mark hears both sides of a rotation', async () => {
  // The previous watch kept its place at the end of the log. Now, with no watch running, decisions land on
  // both sides of a rotation, leaving a kept mark larger than the fresh events.jsonl.
  const mark = Number(fs.readFileSync(path.join(home, 'projects', ALIAS, 'watch.offset'), 'utf8'));
  assert.equal(mark, events.end(), 'the first watch kept its place at the end');
  fillToEdge();
  const before = archives().length;
  events.emit(ALIAS, 'charter', 'charter approved (before the second roll)', { actor: 'owner' });
  while (archives().length === before) events.emit(ALIAS, 'note', 'more filler');
  events.emit(ALIAS, 'ruling', 'R-9 recorded (after the second roll)', { actor: 'owner' });
  assert.ok(mark > logSize(), 'the kept mark is past the end of the fresh log');
  const w = once();
  await within(w.exited, SOON);
  assert.match(w.out, /OWNER DECIDED · charter · .*before the second roll/);
  assert.match(w.out, /OWNER DECIDED · ruling · .*after the second roll/);
  assert.doesNotMatch(w.out, /before the roll|after the roll\b/, 'nothing from the first watch is replayed');
});

test('history() reads every event across archives, oldest first', () => {
  const all = events.history();
  const owner = all.filter(e => e.actor === 'owner').map(e => e.type);
  assert.deepEqual(owner, ['gate', 'ask-answered', 'charter', 'ruling']);
  assert.ok(archives().length >= 2);
  assert.equal(all[0].msg, 'filler line 0');
});
