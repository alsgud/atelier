// The phone's overview after a break (R6-A, audit F-31): /api/overview was 2.2 MB and, after half a minute unwatched,
// answered with an old copy the page showed as current. Covers lib/dashboard.mjs:
//   - readPolicy(): a copy from before the owner came back is answered stale (painted, then the rebuild is asked
//     for), and a read that asks for the rebuild waits for it, however young the copy;
//   - the overview sends a slim project: no findings, gates, github or overrules, finished tasks cut to what the
//     screens read (a cancelled task keeps its reason), open tasks whole, a criterion's newest history entry only,
//     while the counts in summary are still taken from everything and the project page's own read keeps it all;
//   - JSON reads are gzipped when the browser accepts it, and decode to exactly the plain text;
//   - withSettledRuns(): a reads-worker build remembers a settled task's runs from the last build, and reads the
//     folder again once the card changes.
// Runs a real dashboard on a spare port in a throwaway ATELIER_HOME. Nothing starts an agent.
//   node --test test/overview-speed.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import zlib from 'node:zlib';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ovspeed-'));
const HOME_DIR = path.join(root, 'home');
process.env.ATELIER_HOME = HOME_DIR;
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const cards = await import('../lib/card.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'speedp';
let server, port, cookie;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
// A raw GET, so the test sees the bytes on the wire (fetch would quietly gunzip them).
const get = (p, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: p, headers: { cookie, ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject);
});
const read = async p => JSON.parse((await get(p)).body.toString('utf8'));

before(async () => {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  const p = project.init(ALIAS);
  p.gates.design = { status: 'approved', at: new Date().toISOString(), summary: 'Approved design.' };
  p.github = { repo: 'someone/speedp' };
  project.save(p);
  fs.mkdirSync(path.join(HOME_DIR, 'projects', ALIAS, 'audits'), { recursive: true });
  writeJson(path.join(HOME_DIR, 'projects', ALIAS, 'audits', 'findings.json'), [
    { id: 'F-1', status: 'open', severity: 'low', claim: 'A long claim the overview never shows.', evidence: 'lib/x.mjs:1' },
    { id: 'F-2', status: 'confirmed', severity: 'low', claim: 'Another.' },
  ]);
  const card = (id, status, extra = {}) => cards.save({ meta: { id, title: `Task ${id}`, project: ALIAS, repo, role: 'builder', status, iterations: '4', created: new Date().toISOString(), ...extra }, body: 'A brief.' });
  card('dn01', 'done', { reason: 'merged after review: it passed every check' });
  card('cx01', 'failed', { reason: 'cancelled: superseded by dn01' });
  card('fl01', 'failed', { reason: 'ran out of tries' });
  card('qu01', 'queued', { reason: 'waiting for a free teammate' });
  decisions.addCriterion(ALIAS, { statement: 'The owner sees fresh figures', kind: 'owner', verify: 'look', serves: 'charter', level: 'owner' });
  const id = decisions.loadCriteria(ALIAS).criteria[0].id;
  decisions.setStatus(ALIAS, id, 'fail', 'runner', 'first try');
  decisions.setStatus(ALIAS, id, 'pass', 'runner', 'second try');

  port = await freePort();
  const log = console.log; console.log = () => {}; // the banner prints this throwaway home's token
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000;
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
  const r = await fetch(`http://127.0.0.1:${port}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

test('readPolicy: a copy from the break is answered stale, and a read that asks for the rebuild waits for it', () => {
  const P = dashboard.readPolicy;
  assert.deepEqual(P({ age: null, fromBreak: false, wait: false }), { answer: 'build', rebuild: false });
  assert.deepEqual(P({ age: 2_000, fromBreak: true, wait: false }), { answer: 'cached', rebuild: false }, 'a copy a few seconds old is current');
  assert.deepEqual(P({ age: 2_000, fromBreak: false, wait: true }), { answer: 'cached', rebuild: false });
  assert.deepEqual(P({ age: 12_000, fromBreak: false, wait: false }), { answer: 'cached', rebuild: true }, 'watching: answered at once, rebuilt behind');
  assert.deepEqual(P({ age: 12_000, fromBreak: true, wait: false }), { answer: 'stale', rebuild: true }, 'back after a break: painted, then refreshed');
  assert.deepEqual(P({ age: 12_000, fromBreak: false, wait: true }), { answer: 'wait', rebuild: true }, 'asked for the rebuild: wait for it, even when young');
  assert.deepEqual(P({ age: 45_000, fromBreak: false, wait: false }), { answer: 'stale', rebuild: true });
  assert.deepEqual(P({ age: 45_000, fromBreak: false, wait: true }), { answer: 'wait', rebuild: true });
});

test('the overview sends a slim project, and its counts still come from everything', async () => {
  const ov = await read('/api/overview?wait');
  const p = ov.projects.find(x => x.alias === ALIAS);
  for (const k of ['findings', 'gates', 'github', 'overrules']) assert.equal(k in p, false, `${k} is the project page's`);
  const t = id => p.tasks.find(x => x.id === id);
  assert.deepEqual(Object.keys(t('dn01')).sort(), ['cost', 'id', 'role', 'status', 'title', 'updated']);
  assert.equal(t('fl01').reason, undefined, 'an ordinary failure reason is read from the task card');
  assert.equal(t('cx01').reason, 'cancelled: superseded by dn01', 'the reason that marks a task cancelled stays');
  for (const k of ['reason', 'iterations', 'live', 'eta', 'budget', 'liveCost']) assert.ok(k in t('qu01'), `an open task keeps ${k}`);
  const c = p.criteria[0];
  assert.deepEqual(Object.keys(c).sort(), ['history', 'id', 'statement', 'status']);
  assert.equal(c.history.length, 1);
  assert.equal(c.history[0].status, 'pass', 'the newest entry: when it was last met');
  // The figures: every count is taken from the whole status before slimming.
  const S = ov.summary.projects[ALIAS];
  assert.equal(S.findingsOpen, 1);
  assert.deepEqual(S.tasks, { done: 1, cancelled: 1, failed: 1, queued: 1 });
  assert.equal(S.tasksOpen, 1);
  assert.deepEqual(S.outcomes, { met: 1, of: 1 });
  // The project page's own read still has all of it.
  const full = await read(`/api/project/${ALIAS}?wait`);
  assert.equal(full.findings.length, 2);
  assert.equal(full.criteria[0].history.length, 3);
  assert.equal(full.tasks.find(x => x.id === 'fl01').reason, 'ran out of tries');
});

test('a settled task\'s runs are remembered between builds, and read again once its card changes', async () => {
  const usage = await import('../lib/usage.mjs');
  const id = 'st01', dir = path.join(paths.runs, id);
  const result = cost => JSON.stringify({ type: 'result', total_cost_usd: cost, duration_ms: 60_000, usage: { input_tokens: 100, output_tokens: 10 } }) + '\n';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'iter-01.jsonl'), result(1.5));
  // Finished an hour ago (cards.save would stamp it now), and not in the test's project, so its counts stay as they are.
  const old = new Date(Date.now() - 3_600_000).toISOString();
  fs.writeFileSync(cards.cardPath(id), cards.serialize({ meta: { id, title: 'Settled', project: 'elsewhere', role: 'builder', status: 'done', created: old, updated: old }, body: 'A brief.' }));
  const spent = () => dashboard.withSettledRuns(() => usage.runs(id).reduce((n, r) => n + r.cost, 0));
  assert.equal(spent(), 1.5, 'the first build reads the folder');
  // A log added behind a settled card's back is not looked for: the build answers what it remembered.
  fs.writeFileSync(path.join(dir, 'iter-02.jsonl'), result(2));
  assert.equal(spent(), 1.5, 'a settled task is not read again');
  assert.equal(cards.hold(() => usage.runs(id).length), 2, 'outside a worker build, the folder is read as before');
  // Any save changes the card's key (and makes it recent), so the next build reads the folder again.
  cards.update(id, { reason: 'reopened and finished again' });
  assert.equal(spent(), 3.5, 'a changed card is read again');
});

test('JSON reads are gzipped when the browser takes it, and decode to the same text', async () => {
  await read('/api/overview?wait');
  const plain = await get('/api/overview');
  const gz = await get('/api/overview', { 'accept-encoding': 'gzip, deflate, br' });
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.match(gz.headers.vary || '', /Accept-Encoding/);
  const a = JSON.parse(plain.body.toString('utf8')), b = JSON.parse(zlib.gunzipSync(gz.body).toString('utf8'));
  assert.deepEqual(b.projects, a.projects);
  assert.deepEqual(b.summary, a.summary);
  assert.ok(gz.body.length < plain.body.length);
});
