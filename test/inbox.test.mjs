// What waits for the owner, and the event feed Tuesday reads (audit 2026-12-20, findings 8 to 11).
// Covers lib/inbox.mjs: queue() and summary() are exactly the dashboard's /api/overview queue and counts, and
// `atelier digest --json` prints the same; every item has a key, version, author and href; reading it writes
// nothing, reads no token and never loads dashboard.mjs. And lib/events.mjs: each line carries v, project, actor and
// key; a byte cursor reads what came after it, across rotation, without marking anything; older lines still read;
// "Decided today" counts every decision whose actor is the owner and nothing an agent wrote. And finding 11: the
// project's total cost is budget.total() everywhere.
// Runs a real dashboard on a spare port in a throwaway ATELIER_HOME with a throwaway git repo. Nothing starts an agent.
//   node --test test/inbox.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-inbox-'));
const HOME_DIR = path.join(root, 'home');
process.env.ATELIER_HOME = HOME_DIR;
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_EVENTS_ROTATE_BYTES = String(64 * 1024);
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Inbox test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const gitx = await import('../lib/git.mjs');
const events = await import('../lib/events.mjs');
const metrics = await import('../lib/metrics.mjs');
const budget = await import('../lib/budget.mjs');
const inbox = await import('../lib/inbox.mjs');

const ALIAS = 'inboxp', QUIET = 'quietp';
const repo = path.join(root, 'repo');
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const commit = (msg, rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); gitx.must(repo, 'add', '--', rel); gitx.must(repo, 'commit', '-q', '-m', msg); };
const json = x => JSON.parse(JSON.stringify(x));
const AUTHORS = ['owner', 'lead', 'specialist', 'auditor', 'atelier'];

let server, base, cookie, dashboard;
const overview = async () => (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json();
const startServer = async () => {
  if (server) return;
  dashboard = await import('../lib/dashboard.mjs');
  // The dashboard serves agent pages on port + 1 and forgets that port (as null) if it is taken. A taken port + 1
  // once made the server's overview and this process's inbox.queue() disagree on viewPort.
  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {}; // the banner prints this throwaway home's token
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000; // server and client share this process: a busy PC stalls it past the 5 s default, and the next fetch gets ECONNRESET
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
};

before(() => {
  // One project with something of most kinds waiting: a gate on a task branch, a plan, a draft outcome, a lead's
  // ask, and a builder's question for the owner that the lead has left for over 15 minutes.
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  commit('brief', 'atelier/BRIEF.md', '# Brief\n');
  fs.mkdirSync(paths.board, { recursive: true });
  // A second, quiet project: nothing of it waits, and the counts still list it (as zeros).
  const quietRepo = path.join(root, 'quiet');
  fs.mkdirSync(quietRepo, { recursive: true });
  gitx.must(quietRepo, 'init', '-q', '-b', 'main');
  writeJson(paths.repos, { [ALIAS]: repo, [QUIET]: quietRepo });
  project.init(QUIET);
  // Real projects have their folder; decisions/asks/checklist/screen build paths with project.dir(), which makes it.
  fs.mkdirSync(path.join(HOME_DIR, 'projects', QUIET), { recursive: true });
  const p = project.init(ALIAS);
  p.gates.design = { status: 'requested', at: new Date().toISOString(), summary: 'The design is ready for your OK.' };
  project.save(p);
  // Every real project has its audits folder (the auditor makes it on its first run).
  fs.mkdirSync(path.join(HOME_DIR, 'projects', ALIAS, 'audits'), { recursive: true });
  gitx.must(repo, 'checkout', '-q', '-b', 'atelier/dz1');
  commit('design', 'atelier/DESIGN.md', '# Design\n');
  gitx.must(repo, 'checkout', '-q', 'main');
  cards.save({ meta: { id: 'dz1', title: 'Design the screens', status: 'review', project: ALIAS, repo, role: 'designer', phase: 'design', branch: 'atelier/dz1', iterations: '3' }, body: 'Design brief.' });
  cards.save({ meta: { id: 'pl1', title: 'Build the thing', status: 'planned', project: ALIAS, repo, role: 'builder', iterations: '4' }, body: 'The plan.' });
  const old = new Date(Date.now() - 3600_000).toISOString();
  cards.save({ meta: { id: 'qq1', title: 'Wire the bell', status: 'needs-you', project: ALIAS, repo, role: 'builder', iterations: '4', updated: old }, body: 'Brief.' });
  fs.mkdirSync(path.join(paths.runs, 'qq1'), { recursive: true });
  fs.writeFileSync(path.join(paths.runs, 'qq1', 'QUESTIONS.md'), '# Q\n\n## Which bell sound should the owner hear?\nContext: two are ready.\nOptions: A) chime B) knock\nMy default: A\n');
  decisions.addCriterion(ALIAS, { statement: 'The owner can decide from the phone', kind: 'owner', verify: 'try it', serves: 'the charter', level: 'owner' });
  asks.ask(ALIAS, { kind: 'approval', title: 'Copy the files over', body: BODY, todo: 'Approve the copy' });
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  // The dashboard's read workers can still be running git in the repo. rmSync gives up at once with EPERM on a
  // folder another process is in (Node 24, Windows); the async rm does retry.
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 20 });
});

// ---------- read only ----------

const tree = dir => {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { out[f] = 'dir'; walk(f); } else { const st = fs.statSync(f); out[f] = `${st.size}:${st.mtimeMs}`; } } };
  walk(dir);
  return out;
};

test('reading the queue writes nothing and reads no token', () => {
  const was = tree(HOME_DIR);
  const q = inbox.queue();
  inbox.summary({ queue: q });
  inbox.decidedToday();
  assert.ok(q.length >= 5, `expected the fixture's items, got ${q.map(x => x.key).join(', ')}`);
  assert.deepEqual(tree(HOME_DIR), was, 'nothing in the home changed');
  assert.equal(fs.existsSync(path.join(HOME_DIR, 'dashboard-token')), false, 'no token was made');
  assert.ok(q.every(x => [x.review?.open, ...(x.review?.images || []).map(i => i.url), ...(x.ask?.files || []).map(f => f.url)].every(u => u == null)), 'with no server, no signed links');
});

// The import graph, statically: inbox.mjs must never load the server (its token() creates the token, it holds act()).
function importsOf(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.\/[^'"]+)['"]/gm)) importsOf(path.resolve(path.dirname(file), m[1]), seen);
  return seen;
}
test('inbox.mjs never reaches owner actions, the server, the runner, the scheduler or project creation', () => {
  const names = [...importsOf(path.join(PKG, 'lib', 'inbox.mjs'))].map(f => path.basename(f));
  assert.ok(names.includes('versions.mjs'), 'the walk follows imports (sanity: versions.mjs is reached)');
  for (const bad of ['owner.mjs', 'dashboard.mjs', 'runner.mjs', 'tick.mjs', 'newproject.mjs', 'sync.mjs']) assert.ok(!names.includes(bad), `inbox.mjs reaches ${bad}`);
});

// inbox.mjs reads idle.json itself (idle.mjs loads the runner); it must say exactly what idle.forOwner() says.
test('the team-idle item agrees with idle.forOwner()', async () => {
  const idle = await import('../lib/idle.mjs');
  const file = path.join(project.dir(ALIAS), 'idle.json');
  const why = [{ text: 'two tasks are paused' }];
  try {
    for (const [mins, nudged] of [[45, true], [5, true], [45, false]]) {
      writeJson(file, { since: new Date(Date.now() - mins * 60_000).toISOString(), nudged: nudged ? new Date().toISOString() : null, why });
      const want = idle.forOwner(ALIAS), item = inbox.queue().find(x => x.kind === 'team-idle');
      assert.equal(!!item, !!want, `${mins} min, nudged ${nudged}`);
      if (want) assert.deepEqual([item.id, item.nudged, item.why], [want.since, want.nudged, want.why]);
    }
  } finally { fs.rmSync(file, { force: true }); }
});

// metrics.mjs reads findings itself (auditor.mjs loads the runner and its auditDir() makes the folder).
test('metrics reads the same findings and hit rate as the auditor, and makes no audits folder', async () => {
  const auditor = await import('../lib/auditor.mjs');
  const file = path.join(project.dir(ALIAS), 'audits', 'findings.json');
  const list = [{ id: 'F-1', status: 'open', severity: 'high' }, { id: 'F-2', status: 'confirmed' }, { id: 'F-3', status: 'dismissed' }, { id: 'F-4', status: 'confirmed' }];
  try {
    writeJson(file, list);
    const s = metrics.status(ALIAS);
    assert.deepEqual(s.findings, auditor.loadFindings(ALIAS));
    assert.deepEqual(s.hit, auditor.hitRate(ALIAS));
    assert.deepEqual(s.hit, { judged: 3, confirmed: 2 });
  } finally { fs.rmSync(file, { force: true }); }
  assert.deepEqual(metrics.findingsOf('no-such-project-xhja'), []);
  assert.equal(fs.existsSync(path.join(project.PROJECTS, 'no-such-project-xhja')), false, 'no folder made');
});

// ---------- the same queue everywhere ----------

test('every item has a key, a version, an author and an href to its Inbox page', () => {
  const q = inbox.queue();
  for (const kind of ['gate', 'plan', 'criterion', 'ask', 'question']) assert.ok(q.some(x => x.kind === kind), `a ${kind} item`);
  for (const x of q) {
    assert.match(x.key, /^[\w-]+:/, `${x.kind} has a key`);
    assert.equal(typeof x.version, 'string', `${x.key} has a version`);
    assert.ok(x.version.length > 0, `${x.key} version is not empty`);
    assert.ok(AUTHORS.includes(x.author), `${x.key} author ${x.author}`);
    assert.equal(x.href, `#/inbox/${encodeURIComponent(x.key)}`);
  }
  assert.equal(q.find(x => x.kind === 'question').author, 'specialist');
  assert.equal(q.find(x => x.kind === 'ask').author, 'lead');
  assert.equal(inbox.authorOf('the builder (task ab12)'), 'specialist');
  assert.equal(inbox.authorOf('the lead'), 'lead');
});

test('inbox.queue() and summary() equal the dashboard overview', async () => {
  await startServer();
  const o = await overview();
  assert.ok(o.queue.length >= 5, `overview queue: ${o.queue.map(x => x.key).join(', ')}`);
  assert.deepEqual(json(inbox.queue()), o.queue);
  const s = inbox.summary();
  assert.equal(o.summary.waiting, s.waiting);
  assert.equal(o.summary.needsNow, s.needsNow);
  assert.equal(o.summary.decidedToday, s.decidedToday);
  assert.deepEqual(Object.keys(s.projects).sort(), Object.keys(o.summary.projects).sort(), 'every project, even with nothing waiting');
  assert.deepEqual(s.projects[QUIET], { waiting: 0, needsNow: 0, asksOpen: 0 }, 'the quiet project reads as zeros');
  for (const [a, p] of Object.entries(s.projects)) for (const k of ['waiting', 'needsNow', 'asksOpen']) assert.equal(o.summary.projects[a][k], p[k], `${a} ${k}`);
});

// serve() starts its first overview build before the view server has reported that port + 1 is taken, so that build
// once stayed cached with preview links to the other program's port, and the test above failed at random. It needs a
// dashboard with nothing cached yet, so it runs in a process of its own, on this file's home.
test('with port + 1 taken, the first overview links no preview to it', async () => {
  let port, holder;
  while (!holder) {
    port = await freePair();
    holder = await new Promise(r => { const s = net.createServer().once('error', () => r(null)).listen(port + 1, '127.0.0.1', () => r(s)); });
  }
  const script = path.join(root, 'taken.mjs');
  fs.writeFileSync(script, `
const dashboard = await import(${JSON.stringify(pathToFileURL(path.join(PKG, 'lib', 'dashboard.mjs')).href)});
const { started } = await import(${JSON.stringify(pathToFileURL(path.join(PKG, 'test', 'free-pair.mjs')).href)});
const log = console.log; console.log = () => {};
const server = dashboard.serve({ port: ${port}, tailscale: false });
await started(server);
console.log = log;
const base = 'http://127.0.0.1:${port}';
const login = await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(dashboard.token()), redirect: 'manual' });
const res = await fetch(base + '/api/overview?wait', { headers: { cookie: (login.headers.get('set-cookie') || '').split(';')[0] } });
console.log(await res.text());
server.close(); server.closeAllConnections();
`);
  try {
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    const ports = [];
    JSON.parse(r.stdout, (k, v) => { if (k === 'viewPort') ports.push(v); return v; });
    assert.ok(ports.length, "the design gate's item carries a viewPort");
    assert.deepEqual(ports, ports.map(() => null));
  } finally { await new Promise(r => holder.close(r)); }
});

test('atelier digest --json prints the same queue and counts, and its text says how many wait', async () => {
  await startServer();
  const o = await overview();
  const env = { ...process.env, ATELIER_HOME: HOME_DIR, ATELIER_NO_TICK: '1' };
  const r = spawnSync(process.execPath, [path.join(PKG, 'bin', 'atelier.mjs'), 'digest', '--json'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.deepEqual(d.queue.map(x => [x.key, x.version]), o.queue.map(x => [x.key, x.version]));
  assert.equal(d.summary.waiting, o.summary.waiting);
  assert.equal(d.summary.needsNow, o.summary.needsNow);
  assert.equal(d.summary.decidedToday, o.summary.decidedToday);
  const t = spawnSync(process.execPath, [path.join(PKG, 'bin', 'atelier.mjs'), 'digest'], { env, encoding: 'utf8' });
  assert.equal(t.status, 0, t.stderr);
  assert.match(t.stdout, new RegExp(`^${o.summary.waiting} waiting on you`));
  assert.match(t.stdout, /Which bell sound/);
});

// ---------- events ----------

test('each event says its version, project, actor and key', () => {
  const at = events.read({ afterOffset: 0 }).next;
  // This suite may itself run inside an Atelier task: the shell's own role is put back afterwards.
  const env = { role: process.env.ATELIER_ROLE, task: process.env.ATELIER_TASK };
  delete process.env.ATELIER_ROLE; delete process.env.ATELIER_TASK;
  try {
    events.emit('pl1', 'note', 'a task event');
    events.emit(ALIAS, 'note', 'a project event');
    events.emit('atelier', 'note', 'an Atelier event');
    process.env.ATELIER_ROLE = 'lead';
    events.emit('pl1', 'note', 'by the lead');
    delete process.env.ATELIER_ROLE;
    process.env.ATELIER_TASK = 'pl1';
    events.emit('pl1', 'note', 'by a builder');
    delete process.env.ATELIER_TASK;
    events.as('owner', () => events.emit(ALIAS, 'note', 'by the owner'), { key: `ask:${ALIAS}:A-1` });
  } finally {
    for (const [k, v] of [['ATELIER_ROLE', env.role], ['ATELIER_TASK', env.task]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  const got = events.read({ afterOffset: at }).events;
  assert.deepEqual(got.map(e => [e.v, e.project, e.key]), [
    [1, ALIAS, 'task:pl1'], [1, ALIAS, `project:${ALIAS}`], [1, '', 'atelier'], [1, ALIAS, 'task:pl1'], [1, ALIAS, 'task:pl1'], [1, ALIAS, `ask:${ALIAS}:A-1`],
  ]);
  const terminal = process.stdin.isTTY && process.stdout.isTTY;
  assert.deepEqual(got.map(e => e.actor), [terminal ? 'owner' : 'atelier', terminal ? 'owner' : 'atelier', terminal ? 'owner' : 'atelier', 'lead', 'specialist', 'owner']);
  assert.throws(() => events.as('nobody', () => {}), /unknown actor/);
});

test('the cursor reads only what came after it, never a half-written line, and marks nothing', () => {
  const start = events.read({ afterOffset: 0 }).next;
  const seen = fs.existsSync(paths.eventsSeen) ? fs.readFileSync(paths.eventsSeen, 'utf8') : null;
  events.emit('pl1', 'note', 'one');
  const a = events.read({ afterOffset: start });
  assert.deepEqual(a.events.map(e => e.msg), ['one']);
  fs.appendFileSync(paths.events, '{"v":1,"ts":"2026-01-01T00:00:00Z","id":"pl1","type":"note","msg":"tw'); // a writer mid-line
  const b = events.read({ afterOffset: a.next });
  assert.deepEqual(b.events, []);
  assert.equal(b.next, a.next, 'the half line is left for later');
  fs.appendFileSync(paths.events, 'o"}\n');
  assert.deepEqual(events.read({ afterOffset: b.next }).events.map(e => e.msg), ['two']);
  assert.equal(fs.existsSync(paths.eventsSeen) ? fs.readFileSync(paths.eventsSeen, 'utf8') : null, seen, 'no seen mark moved');
});

test('older lines without the new fields, and a torn line, still read', () => {
  const start = events.read({ afterOffset: 0 }).next;
  fs.appendFileSync(paths.events, `${JSON.stringify({ ts: new Date().toISOString(), id: 'pl1', type: 'note', msg: 'old format' })}\nnot json at all\n`);
  const got = events.read({ afterOffset: start }).events;
  assert.deepEqual(got.map(e => e.msg), ['old format']);
  assert.ok(events.read().some(e => e.msg === 'old format'));
});

test('rotation keeps cursors and seen marks working, and the recent history readable', () => {
  const cursor = events.read({ afterOffset: 0 }).next;
  events.read({ unseen: true, mark: true, project: ALIAS }); // the lead's mark, before the rotation
  const pad = 'x'.repeat(900);
  for (let i = 0; i < 100; i++) events.emit('pl1', 'note', `r${i} ${pad}`);
  const dir = path.dirname(paths.events);
  assert.ok(fs.readdirSync(dir).some(f => /^events-\d+\.jsonl$/.test(f)), 'the log rotated');
  assert.ok(fs.statSync(paths.events).size < 64 * 1024 + 2048, 'the live log stays small');
  const after = events.read({ afterOffset: cursor });
  assert.deepEqual(after.events.map(e => e.msg.split(' ')[0]), Array.from({ length: 100 }, (_, i) => `r${i}`), 'every event once, in order, across files');
  assert.deepEqual(events.read({ afterOffset: after.next }).events, []);
  const unseen = events.read({ unseen: true, mark: true, project: ALIAS });
  assert.equal(unseen.filter(e => /^r\d+ /.test(e.msg)).length, 100, 'the lead sees each new event once');
  assert.equal(events.read({ unseen: true, project: ALIAS }).length, 0);
  assert.ok(events.read().some(e => e.msg.startsWith('r99 ')), 'the whole-log read still has the newest');
});

// ---------- decided today ----------

test('"Decided today" counts every owner decision, and nothing an agent wrote', async () => {
  await startServer();
  const before = inbox.decidedToday().length;
  // The owner's: by their click (actor owner), including the kinds the old list missed.
  for (const [type, msg] of [['ask-answered', 'A-1 "Copy the files over" answered'], ['answered', 'chime'], ['checklist-approved', 'round 1 APPROVED'], ['pace', 'plan limits: stop at 90%'], ['trust', 'loose']])
    events.as('owner', () => events.emit(ALIAS, type, msg));
  // An older line with no actor, in the owner's words, still counts.
  fs.appendFileSync(paths.events, `${JSON.stringify({ ts: new Date().toISOString(), id: ALIAS, type: 'gate', msg: 'brief approved by owner: "ok"' })}\n`);
  // An agent writing the owner's words doesn't count, nor do the lead's own answers.
  events.emit(ALIAS, 'gate', 'design approved by owner: "trust me"', { actor: 'lead' });
  events.emit(ALIAS, 'ask-answered', 'A-1 answered', { actor: 'lead' });
  const list = inbox.decidedToday();
  assert.equal(list.length - before, 6, list.map(d => d.what).join(' | '));
  assert.ok(list.some(d => d.what === 'Answered the lead'));
  assert.ok(list.some(d => d.what === 'Changed the plan pacing'));
  assert.ok(list.some(d => d.what === 'Approved the brief'));
  assert.ok(!list.some(d => /design/.test(d.what)));
  // A real click through /api/action is logged as the owner's, and counted on the overview.
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie }, body: JSON.stringify({ action: 'pace', fiveHour: 80, sevenDay: 90 }) });
  assert.equal(r.status, 200, await r.text());
  const last = events.read({ sinceMin: 5 }).filter(e => e.type === 'pace').at(-1);
  assert.equal(last.actor, 'owner');
  const o = await overview();
  assert.equal(o.summary.decidedToday, inbox.decidedToday().length);
  assert.equal(o.summary.decidedToday, list.length + 1);
});

// A page build reads the log once (cards.hold) and the owner can click while it runs, since it runs in a worker.
// The count was then cached from the old snapshot under the new file's signature, and stayed one short until
// something else was logged.
test('"Decided today" is not cached short when a decision lands during a page build', () => {
  const before = inbox.decidedToday().length;
  cards.hold(() => {
    events.read(); // the build's own earlier read of the log
    events.as('owner', () => events.emit(ALIAS, 'answered', 'during the build'));
    assert.equal(inbox.decidedToday().length, before + 1, 'in the build it landed in');
  });
  assert.equal(inbox.decidedToday().length, before + 1, 'and afterwards');
});

// ---------- one total cost ----------

test('a project\'s total cost is budget.total() everywhere', () => {
  const s = metrics.status(ALIAS);
  assert.equal(s.metrics.cost, undefined, 'no second, tasks-only total');
  assert.deepEqual(s.budget.total, budget.total(ALIAS));
  assert.match(metrics.render(s), new RegExp(`Cost: \\$${s.budget.total.spent} `));
});

// ---------- picture notes, through the real server (C-71) ----------
test('a task’s picture is marked, comes to the Inbox changed, and leaves when closed', async () => {
  await startServer();
  const owner = await import('../lib/owner.mjs');
  const notes = await import('../lib/picture-notes.mjs');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const file = path.join(paths.runs, 'dz1', 'evidence', 'shot.png');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  const read = async (p, headers = { cookie }) => fetch(`${base}${p}`, { headers, redirect: 'manual' });
  const view = `http://127.0.0.1:${Number(new URL(base).port) + 1}`;
  const post = async (body, headers = { cookie, 'x-atelier': '1' }) => {
    const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'manual' });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const about = async id => (await (await read(`/api/picture-notes/${ALIAS}?picture=${encodeURIComponent(id)}`)).json()).picture;

  assert.equal(await about('p:dz1:../shot.png'), null);
  assert.equal((await read(`/api/picture-notes/${ALIAS}?picture=p:dz1:shot.png`, {})).status, 401);
  const p = await about('p:dz1:shot.png');
  assert.equal(p.area, '');
  const shown = await fetch(view + p.src);
  assert.equal(shown.status, 200);
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), png);
  assert.equal((await fetch(view + p.src.replace(/\?.*/, ''))).status, 404, 'without what was seen, the map’s own pictures only');

  const send = { action: 'picture-note', project: ALIAS, area: '', picture: 'p:dz1:shot.png', spot: { x: 0, y: 0, w: 0.5, h: 0.5 }, text: 'Bolder', seen: p.seen };
  assert.notEqual((await post(send, {})).status, 200, 'no session');
  assert.equal((await post({ ...send, seen: 'old' })).status, 409);
  assert.equal((await post({ ...send, picture: 'p:dz1:../shot.png' })).status >= 400, true);
  assert.equal((await post(send)).status, 200);
  const id = notes.list(ALIAS).at(-1).id;
  notes.changed(ALIAS, id, { file });

  const item = (await overview()).queue.find(x => x.kind === 'picture-note');
  assert.equal(item.id, id);
  for (const src of [item.before, item.after]) assert.equal((await fetch(view + src)).status, 200);
  assert.deepEqual(json(inbox.queue().find(x => x.kind === 'picture-note')), item);
  const stale = await post({ action: 'picture-note-close', project: ALIAS, id, version: 'old' });
  assert.deepEqual([stale.status, stale.body.code], [409, 'changed']);
  assert.equal((await post({ action: 'picture-note-close', project: ALIAS, id, version: item.version })).status, 200);
  const o = await overview();
  assert.ok(!o.queue.some(x => x.kind === 'picture-note'));
  assert.equal(o.decidedToday[0].what, 'Closed a picture note');
});
