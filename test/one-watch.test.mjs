// One watch per project. Runs the real CLI in a throwaway ATELIER_HOME; no agent ever starts. The alias carries
// this test's pid, because the sweep for old copies goes by alias and must never reach a real project's watch.
//   node --test "test/*.test.mjs"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const ALIAS = `watchtest${process.pid}`;
let root, home;
const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const lockFile = () => path.join(home, 'projects', ALIAS, 'watch.lock');
// The limit only stops a hang: a busy PC can take over 20 s to start a copy and finish its PowerShell sweep.
async function until(what, cond, ms = 60_000) {
  const t0 = Date.now();
  while (!cond()) {
    assert.ok(Date.now() - t0 < ms, `timed out waiting for: ${what}`);
    await sleep(100);
  }
}
function track(child) {
  children.push(child);
  child.done = false;
  child.on('close', () => { child.done = true; });
  return child;
}
// stdout is a pipe, as under Monitor. Resolves once the copy has started and holds the lock.
async function watch(env = {}) {
  const child = track(spawn(process.execPath, [CLI, 'watch', ALIAS], { env: { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1', ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
  child.out = '';
  child.stdout.on('data', d => { child.out += d; });
  await until('the watch to start', () => /^watching /.test(child.out));
  return child;
}
const event = (type, msg) => fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date().toISOString(), id: ALIAS, type, msg }) + '\n');

before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-one-watch-'));
  home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(home, 'board'));
  fs.writeFileSync(path.join(home, 'projects', `${ALIAS}.json`), JSON.stringify({ alias: ALIAS, repo: root }));
});

after(() => {
  for (const c of children) if (!c.done) c.kill();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a copy may still hold a file */ }
});

test('re-arming leaves one watch: each new copy ends the one before', async () => {
  const first = await watch();
  const second = await watch();
  await until('the first copy to exit', () => first.done);
  const third = await watch();
  await until('the second copy to exit', () => second.done);
  assert.equal(third.done, false);
  assert.equal(fs.readFileSync(lockFile(), 'utf8'), String(third.pid));
  event('owner-note', 'reaches the live copy');
  await until('the live copy to print the event', () => /reaches the live copy/.test(third.out));
  third.kill();
  await until('the last copy to exit', () => third.done);
});

test('copies started together settle on one', async () => {
  const copies = await Promise.all([watch(), watch(), watch()]);
  await until('all but one to exit', () => copies.filter(c => !c.done).length === 1);
  const [live] = copies.filter(c => !c.done);
  await sleep(4500);
  assert.equal(live.done, false, 'the survivor stays up');
  live.kill();
  await until('the last copy to exit', () => live.done);
});

// Two is the hard case: born milliseconds apart, each used to take the other for older, and both died.
test('two copies started together leave exactly one', async () => {
  for (let round = 0; round < 3; round++) {
    const copies = await Promise.all([watch(), watch()]);
    await until('one of the two to exit', () => copies.some(c => c.done));
    await sleep(4500);
    const live = copies.filter(c => !c.done);
    assert.equal(live.length, 1, `one survivor in round ${round + 1}`);
    live[0].kill();
    await until('the survivor to exit', () => live[0].done);
  }
});

// The sweep takes about 3 s, longer than the first 2 s wait, so a newer copy used to yield to the older one holding
// the lock while its own sweep was still ending that one; when the two landed together no watch was left (the
// full-suite flake of 2026-12-20). The newer copy must wait for its sweep and stay the one watch.
test('a newer copy whose sweep is slow still ends up the one watch', { skip: process.platform !== 'win32' && 'the sweep is Windows only' }, async () => {
  const older = await watch();
  await sleep(3000);
  const newer = await watch({ ATELIER_WATCH_SWEEP_DELAY_MS: '4000' });
  // The older copy writes the lock last, as when two start together.
  // The older copy may be leaving already, and its exit handler then deletes the lock: it is missing for a moment,
  // until the newer copy takes it back. Waiting has to go on through that.
  const holder = () => { try { return fs.readFileSync(lockFile(), 'utf8'); } catch { return ''; } };
  const t0 = Date.now();
  while (holder() !== String(newer.pid) && Date.now() - t0 < 60_000) await sleep(5);
  fs.writeFileSync(lockFile(), String(older.pid));
  // The newer copy takes the lock back only once its own sweep is over, so that, with the older one gone, is the
  // handover finished (a fixed wait was too short on a busy PC). Then give it time to go wrong after all.
  await until('the handover', () => newer.done || (older.done && holder() === String(newer.pid)));
  await sleep(4500);
  assert.equal(newer.done, false, 'the newer copy is still the watch');
  assert.equal(older.done, true, 'the older copy was ended');
  assert.equal(fs.readFileSync(lockFile(), 'utf8'), String(newer.pid));
  newer.kill();
  await until('the last copy to exit', () => newer.done);
});

// The end state of a start-up race: the lock's last writer was swept away by a newer copy.
test('a running copy takes over a lock whose holder has died', async () => {
  const w = await watch();
  fs.writeFileSync(lockFile(), '999999');
  await until('the live copy to take the lock back', () => w.done || fs.readFileSync(lockFile(), 'utf8') === String(w.pid));
  assert.equal(w.done, false);
  w.kill();
  await until('the copy to exit', () => w.done);
});

test('a lock left by a dead copy does not stop a new one', async () => {
  fs.writeFileSync(lockFile(), '999999');
  const w = await watch();
  await sleep(4500);
  assert.equal(w.done, false);
  w.kill();
  await until('the copy to exit', () => w.done);
});

// An older copy's exit handler reads the lock, the newer one writes its number, and the handler then deletes it: the
// newer copy ran on with no lock, so it no longer passed on what the owner wrote.
test('a running copy takes back a lock that was deleted, and a newer copy still replaces it', async () => {
  const w = await watch();
  await sleep(4500); // past its own sweep
  fs.rmSync(lockFile());
  await until('the lock to come back', () => w.done || (fs.existsSync(lockFile()) && fs.readFileSync(lockFile(), 'utf8') === String(w.pid)));
  assert.equal(w.done, false);
  const newer = await watch();
  await until('the older copy to exit', () => w.done);
  await sleep(4500);
  assert.equal(newer.done, false);
  assert.equal(fs.readFileSync(lockFile(), 'utf8'), String(newer.pid));
  newer.kill();
  await until('the last copy to exit', () => newer.done);
});

test('two copies whose lock is deleted under them still settle on one', async () => {
  const copies = await Promise.all([watch(), watch()]);
  for (const end = Date.now() + 6000; Date.now() < end; await sleep(150)) { try { fs.rmSync(lockFile(), { force: true }); } catch { /* being written */ } }
  await until('one of the two to exit', () => copies.some(c => c.done));
  await sleep(4500);
  const live = copies.filter(c => !c.done);
  assert.equal(live.length, 1);
  assert.equal(fs.readFileSync(lockFile(), 'utf8'), String(live[0].pid));
  live[0].kill();
  await until('the survivor to exit', () => live[0].done);
});

test('a copy whose reader has gone exits at its next line', async () => {
  const w = await watch();
  w.stdout.destroy();
  await sleep(500);
  event('owner-note', 'nobody reads this');
  await until('the copy to exit', () => w.done);
});

test('a copy whose lead has ended exits and clears its lock', async () => {
  const leadPid = path.join(home, 'projects', ALIAS, 'lead.pid');
  fs.writeFileSync(leadPid, '999999');
  const w = await watch();
  await until('the copy to exit', () => w.done);
  fs.rmSync(leadPid);
  assert.equal(fs.existsSync(lockFile()), false);
});

test('a copy from before the lock is ended by the next watch', { skip: process.platform !== 'win32' && 'the sweep is Windows only' }, async () => {
  // Same command line as a real old copy, but it never looks at any lock.
  const dir = path.join(root, 'old');
  fs.mkdirSync(dir);
  // They live far longer than the waits below, so an old copy that ends was ended, not simply done; `after` ends the rest.
  fs.writeFileSync(path.join(dir, 'atelier.mjs'), 'setTimeout(() => {}, 600000);\n');
  const old = track(spawn(process.execPath, [path.join(dir, 'atelier.mjs'), 'watch', ALIAS], { windowsHide: true, stdio: 'ignore' }));
  // Similar names and a mere mention stay up.
  const other = track(spawn(process.execPath, [path.join(dir, 'atelier.mjs'), 'watch', `${ALIAS}-2`], { windowsHide: true, stdio: 'ignore' }));
  const mention = track(spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)', `atelier.mjs watch ${ALIAS}`], { windowsHide: true, stdio: 'ignore' }));
  await sleep(500);
  const w = await watch();
  await until('the old copy to be ended', () => old.done);
  assert.equal(isAlive(w.pid), true);
  assert.equal(other.done, false);
  assert.equal(mention.done, false);
  for (const c of [w, other, mention]) c.kill();
  await until('the rest to exit', () => w.done && other.done && mention.done);
});

test('nothing here left a watch of this alias running', () => {
  if (process.platform !== 'win32') return;
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'watch ${ALIAS}' } | Measure-Object).Count`], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.stdout.trim(), '0');
});
