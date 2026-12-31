// A lead isn't woken by its own actions (round 7, C-42): its close, cancel, answer, approve and land came back on
// its watch as TEAM lines. It must still be woken by everyone else (the owner, specialists, the runner, the
// scheduler, another project's lead), by anything whose author is unknown, and by a landing that ends after the
// lead's turn has. Runs the real CLI, as a lead and as others, in a throwaway ATELIER_HOME; no agent ever starts.
//   node --test test/watch-own.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const ALIAS = `owntest${process.pid}`;
const OTHER = `other${process.pid}`;
let root, home, repo, base;
const children = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const git = (...a) => {
  const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
// Whoever the test runs as must not leak in: each caller says who it is.
const env = (extra = {}) => ({
  ...base, ATELIER_ROLE: '', ATELIER_PROJECT: '', ATELIER_TASK: '', ...extra,
});
const lock = () => path.join(home, 'tick.lock');
const LEAD = { ATELIER_ROLE: 'lead', ATELIER_PROJECT: ALIAS };
function cli(who, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { env: env(who), cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  assert.equal(r.status, 0, `atelier ${args.join(' ')}: ${r.stdout}${r.stderr}`);
  return r.stdout;
}
const card = (id, fields) => fs.writeFileSync(path.join(home, 'board', `${id}.md`),
  `---\n${Object.entries({ id, title: `Task ${id}`, status: 'paused', project: ALIAS, repo, base: 'main', ...fields }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n## Goal\n\nx\n`);
const events = () => fs.readFileSync(path.join(home, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const last = (id, type) => events().filter(e => e.id === id && e.type === type).at(-1);
const add = e => fs.appendFileSync(path.join(home, 'events.jsonl'), JSON.stringify({ ts: new Date().toISOString(), id: ALIAS, msg: '', ...e }) + '\n');

// What a watch armed before `act` prints: '' when it is still waiting `quietMs` after it has read everything.
async function watched(act, { wakes = true, batchMs = '0', quietMs = 5000, alias = ALIAS } = {}) {
  const mark = path.join(home, 'projects', alias, 'watch.offset');
  fs.rmSync(mark, { force: true });
  const w = spawn(process.execPath, [CLI, 'watch', alias, '--once'], { env: env({ ...LEAD, ATELIER_PROJECT: alias, ATELIER_WATCH_BATCH_MS: batchMs }), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(w);
  let out = '';
  w.stdout.on('data', d => { out += d; });
  w.stderr.on('data', d => { out += d; });
  const exited = new Promise(r => w.on('close', r));
  // The watch is ended however this goes: one left running after a failure takes over from the next test's
  // watch, which then fails too ("a newer watch took over").
  try {
    // A busy PC has taken over 10 s just to start the program; the loop ends as soon as the watch writes its place.
    for (let i = 0; i < 600 && w.exitCode === null && !fs.existsSync(mark); i++) await sleep(100);
    assert.ok(fs.existsSync(mark), `the watch did not start: ${out}`);
    await act();
    // A new watch reads nothing until it has ended older copies, which may take up to 30 s on a loaded PC
    // (endOlderWatches), so both waits are longer than that. A quick run leaves them as soon as the news is read.
    if (wakes) await Promise.race([exited, sleep(45_000)]);
    else {
      const end = fs.statSync(path.join(home, 'events.jsonl')).size;
      for (let i = 0; i < 450 && Number(fs.readFileSync(mark, 'utf8')) < end; i++) await sleep(100);
      assert.equal(Number(fs.readFileSync(mark, 'utf8')), end, `the watch read and passed over the news: ${out}`);
      await Promise.race([exited, sleep(quietMs)]);
    }
  } finally {
    if (w.exitCode === null) { w.kill(); await exited; }
  }
  return out;
}

before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-own-'));
  home = path.join(root, 'home');
  repo = path.join(root, 'repo');
  base = { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1' };
  fs.mkdirSync(path.join(repo, 'atelier'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git('add', '.');
  git('commit', '-qm', 'start');
  for (const alias of [ALIAS, OTHER]) {
    fs.mkdirSync(path.join(home, 'projects', alias), { recursive: true });
    fs.writeFileSync(path.join(home, 'projects', `${alias}.json`), JSON.stringify({ alias, repo, autonomy: 'merge', roster: [{ role: 'systems' }], gates: {} }));
  }
  fs.mkdirSync(path.join(home, 'board'), { recursive: true });
  fs.mkdirSync(path.join(home, 'runs'), { recursive: true });
  // The commands below run the real scheduler; its daily and two-minute helper processes are marked as just run.
  for (const s of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(home, 'runs', s), String(Date.now()));
  fs.writeFileSync(path.join(home, 'events.jsonl'), '');
  cli({}, 'repo', 'add', ALIAS, repo);
  // The scheduler is held still (a tick in progress) except in the two tests about what it writes.
  fs.writeFileSync(lock(), String(process.pid));
});
after(() => {
  for (const c of children) if (c.exitCode === null) c.kill();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a copy may still hold a file */ }
});

test("the lead's own close, cancel, answer, approve, ruling and request do not wake it", async () => {
  card('cl01', {});
  card('ca01', {});
  card('an01', {});
  card('ap01', { status: 'requested', role: 'systems', phase: 'build', check: 'node -v' });
  const out = await watched(() => {
    cli(LEAD, 'close', 'cl01', 'done by hand');
    cli(LEAD, 'cancel', 'ca01', '--why', 'replanned');
    cli(LEAD, 'answer', 'an01', 'use the second one');
    cli(LEAD, 'approve', 'ap01');
    cli(LEAD, 'ruling', ALIAS, 'add', 'Keep it small');
    cli(LEAD, 'request', '--to', 'systems', '--project', ALIAS, 'look at the save format');
    card('ap01', { status: 'done', role: 'systems' });
  }, { wakes: false });
  assert.equal(out, '');
});

test('the lead landing a task within its turn does not wake it', async () => {
  git('branch', 'atelier/ld01');
  card('ld01', { status: 'review', branch: 'atelier/ld01', check: 'node -v' });
  const out = await watched(() => cli(LEAD, 'land', 'ld01'), { wakes: false });
  assert.equal(last('ld01', 'done').actor, 'lead');
  assert.equal(out, '');
});

// The Stop hook marks the turn's end. The landing's check runs it, standing in for a lead that ends its turn while
// the full tests are still going.
const endTurn = `"${process.execPath}" "${CLI}" lead-stop ${ALIAS}`;
function landingThatOutlives(id, exit) {
  const script = path.join(root, `${id}.mjs`);
  fs.writeFileSync(script, `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, [${JSON.stringify(CLI)}, 'lead-stop', ${JSON.stringify(ALIAS)}], { input: '{}', windowsHide: true });\nprocess.exit(${exit});\n`);
  git('branch', `atelier/${id}`);
  card(id, { status: 'review', branch: `atelier/${id}`, check: `node "${script.replace(/\\/g, '/')}"` });
  return spawnSync(process.execPath, [CLI, 'land', id], { env: env(LEAD), cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
}

test("a landing that finishes after the lead's turn wakes it", async () => {
  const out = await watched(() => { const r = landingThatOutlives('ld02', 0); assert.equal(r.status, 0, r.stderr); });
  assert.match(out, /TEAM · done · ld02 · landed on main/);
});

test("a landing that fails after the lead's turn wakes it", async () => {
  const out = await watched(() => { assert.notEqual(landingThatOutlives('ld03', 1).status, 0); });
  assert.match(out, /TEAM · land-failed · ld03 · .*landing failed/i);
});

test('a landing that fails within the turn does not wake the lead, who sees the error', async () => {
  git('branch', 'atelier/ld04');
  card('ld04', { status: 'review', branch: 'atelier/ld04', check: 'node -e "process.exit(1)"' });
  const out = await watched(() => {
    const r = spawnSync(process.execPath, [CLI, 'land', 'ld04'], { env: env(LEAD), cwd: repo, encoding: 'utf8', windowsHide: true });
    assert.notEqual(r.status, 0);
  }, { wakes: false });
  assert.equal(last('ld04', 'land-failed'), undefined);
  assert.equal(out, '');
});

// A phase the owner delegated is approved by the lead's own request, from the CLI or from its drop folder.
const DOCS = { spec: 'atelier/SPEC.md', contracts: 'atelier/contracts/README.md' };
function commitDoc(phase) {
  fs.mkdirSync(path.dirname(path.join(repo, DOCS[phase])), { recursive: true });
  fs.writeFileSync(path.join(repo, DOCS[phase]), `${phase}\n`);
  git('add', DOCS[phase]);
  git('commit', '-qm', phase, '--allow-empty');
}
function dropGate(phase) {
  const run = path.join(home, 'runs', `lead-${ALIAS}`);
  fs.mkdirSync(path.join(run, 'out'), { recursive: true });
  fs.writeFileSync(path.join(run, 'out', `${phase}.json`), JSON.stringify({ v: 1, kind: 'gate-request', phase, action: 'request', summary: 'done' }));
  const lib = new URL('../lib/ingest.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(lib)})).ingestRun(${JSON.stringify(run)});`], { env: env(), cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
}

for (const [how, phase, approve] of [
  ['from the command line', 'spec', phase => cli(LEAD, 'gate', ALIAS, phase, 'request', '--summary', 'done')],
  ['through its drop folder', 'contracts', dropGate],
]) {
  test(`a delegated phase the lead approves ${how} does not wake it`, async () => {
    commitDoc(phase);
    const out = await watched(() => approve(phase), { wakes: false });
    assert.match(last(ALIAS, 'gate')?.msg || '', new RegExp(`^${phase} approved by the lead`));
    assert.equal(last(ALIAS, 'gate').by, `lead (${ALIAS})`);
    assert.equal(out, '');
  });
}

test("a phase another project's lead approves for this one wakes the lead", async () => {
  commitDoc('spec');
  const out = await watched(() => cli({ ATELIER_ROLE: 'lead', ATELIER_PROJECT: OTHER }, 'gate', ALIAS, 'spec', 'request', '--summary', 'again'));
  assert.match(out, /TEAM · gate · .*spec approved by the lead/);
  assert.equal(last(ALIAS, 'gate').by, `lead (${OTHER})`);
});

for (const [who, extra] of [
  ['the owner', {}],
  ['a specialist', { ATELIER_ROLE: 'systems', ATELIER_PROJECT: ALIAS, ATELIER_TASK: 'sp01' }],
  ["another project's lead", { ATELIER_ROLE: 'lead', ATELIER_PROJECT: OTHER }],
]) {
  test(`what ${who} does wakes the lead`, async () => {
    const id = `w${children.length}x`;
    card(id, {});
    const out = await watched(() => cli(extra, 'close', id, 'closed by someone else'));
    assert.match(out, new RegExp(`TEAM · done · ${id} · closed by someone else`));
  });
}

test("an approval that is not this lead's wakes it: another lead's, or one by the owner's own hand", async () => {
  for (const actor of [{ actor: 'lead', by: `lead (${OTHER})` }, { actor: 'owner' }]) {
    const out = await watched(() => add({ type: 'approved', msg: 'request approved by lead: x', ...actor }));
    assert.match(out, /· approved · /);
  }
});

test("another lead's decision is team news, not the owner's", async () => {
  const out = await watched(() => add({ type: 'ruling', msg: 'R-9: x', actor: 'lead', by: `lead (${OTHER})` }));
  assert.match(out, /^TEAM · ruling · /);
});

for (const [name, fields] of [
  ['the runner or scheduler', { actor: 'atelier' }],
  ['an unknown author (no actor)', {}],
  ['a lead that is not named', { actor: 'lead' }],
  ['the owner, from the dashboard', { actor: 'owner' }],
]) {
  test(`news from ${name} wakes the lead`, async () => {
    const out = await watched(() => add({ type: 'done', msg: 'news', ...fields }));
    assert.match(out, /TEAM · done · .* news/);
  });
}

test("a mixed batch wakes the lead once, without its own lines", async () => {
  const out = await watched(async () => {
    add({ type: 'done', msg: 'mine', actor: 'lead', by: `lead (${ALIAS})` });
    add({ type: 'done', msg: 'the runner merged it', actor: 'atelier' });
    add({ type: 'failed', msg: 'my cancel', actor: 'lead', by: `lead (${ALIAS})` });
    add({ type: 'requested', msg: 'a specialist asks', actor: 'specialist', by: 'systems (task sp01)' });
  }, { batchMs: '3000' });
  assert.equal(out.match(/start the watch again/g)?.length, 1);
  assert.match(out, /the runner merged it[\s\S]*a specialist asks/);
  assert.doesNotMatch(out, /mine|my cancel/);
});

test("the lead's own lines alone start no batch", async () => {
  const out = await watched(() => add({ type: 'done', msg: 'mine', actor: 'lead', by: `lead (${ALIAS})` }), { wakes: false, batchMs: '1000' });
  assert.equal(out, '');
});

test("a runner the lead's command starts does not write as the lead", async () => {
  const p = path.join(home, 'projects', `${ALIAS}.json`);
  const was = fs.readFileSync(p, 'utf8');
  // Setup fails, so the runner reports and stops before any agent is started.
  fs.writeFileSync(p, JSON.stringify({ ...JSON.parse(was), setup: 'node -e "process.exit(1)"' }));
  try {
    card('rn01', { status: 'paused', role: 'systems', where: 'local', iterations: 1, hours: 1, check: 'node -v' });
    fs.rmSync(lock(), { force: true });
    cli(LEAD, 'resume', 'rn01');
    for (let i = 0; i < 300 && !last('rn01', 'needs-lead'); i++) await sleep(100);
    const logs = () => fs.readdirSync(path.join(home, 'runs', 'rn01')).filter(f => f.endsWith('.log')).map(f => fs.readFileSync(path.join(home, 'runs', 'rn01', f), 'utf8')).join('\n');
    assert.equal(last('rn01', 'needs-lead')?.actor, 'atelier', `${JSON.stringify(events().filter(e => e.id === 'rn01'))}\n${fs.readFileSync(path.join(home, 'board', 'rn01.md'), 'utf8')}\n${logs()}`);
    assert.equal(last('rn01', 'queued').by, `lead (${ALIAS})`);
  } finally { fs.writeFileSync(p, was); fs.writeFileSync(lock(), String(process.pid)); }
});

test('what the scheduler does inside a lead\'s command is the scheduler\'s', () => {
  git('branch', 'atelier/mg01');
  card('mg01', { status: 'review', branch: 'atelier/mg01' });
  card('cl02', {});
  fs.rmSync(lock(), { force: true });
  cli(LEAD, 'close', 'cl02');
  assert.equal(last('mg01', 'done').actor, 'atelier');
  assert.equal(last('cl02', 'done').by, `lead (${ALIAS})`);
});
