// The rest of the owner-path audit, server side (atelier/briefs/r8-owner-path-rest.md, piece 1).
// Point 10: a copy of the owner's data can never act on the real world. On 27 Dec 2026 a reviewer pressed Approve on a
//   copied board, and the owner's real command ran. Here a made-up "real" home and a copy of it, with a command that
//   only writes a marker file.
// Point 1: hidden tests and the dials that hand power away need Face ID. Points 2 and 3: so does removing a passkey, or
//   adding another one. Point 4: an Inbox decision without the version the owner saw does nothing. Point 5: a gate
//   merge in the terminal names its commit. Point 6: only the owner's own events read OWNER DECIDED on the watch.
// Point 7: every owner decision counts in "Decided today". Point 8: ids that could be paths. Point 9: whole files only.
// os.homedir() is made up too (USERPROFILE/HOME below), so the real ~/.atelier is never read or written.
//   node --test test/owner-path-rest.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-rest-'));
const person = path.join(root, 'person'); // the made-up owner's profile; their real home is .atelier in it
process.env.USERPROFILE = process.env.HOME = person;
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT', 'ATELIER_AGENT']) delete process.env[k];
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Owner path test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const homeLib = await import('../lib/home.mjs');
const { paths, writeJson, readJson, HOME } = homeLib;
const owner = await import('../lib/owner.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const events = await import('../lib/events.mjs');
const inbox = await import('../lib/inbox.mjs');
const gitx = await import('../lib/git.mjs');
const sigs = await import('../lib/owner-signatures.mjs');
const passkeys = await import('../lib/passkeys.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'rest';
const repo = path.join(root, 'repo');
const BIN = fileURLToPath(new URL('../bin/atelier.mjs', import.meta.url));
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const REAL_REPOS = path.join(person, '.atelier', 'repos.json');
const HOST = 'pc.tailnet.ts.net', ORIGIN = `https://${HOST}:4443`;
const HTTPS = { 'x-forwarded-proto': 'https', 'x-forwarded-host': `${HOST}:4443` };
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();

let server, base, cookie;
async function postTo(url, body, headers = HTTPS) {
  const r = await fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie, ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const act = (body, headers) => postTo('/api/action', body, headers);
const nothing = r => { assert.notEqual(r.status, 200, JSON.stringify(r.body)); assert.doesNotMatch(r.body.error, /undefined|\bat \w+ \(/); return r; };
const eventLog = () => fs.existsSync(paths.events) ? fs.readFileSync(paths.events, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const commit = (msg, rel, text) => { const f = path.join(repo, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); gitx.must(repo, 'add', '--', rel); gitx.must(repo, 'commit', '-q', '-m', msg); return gitx.must(repo, 'rev-parse', 'HEAD'); };
const until = async (what, ok) => { for (const end = Date.now() + 60_000; ;) { const v = ok(); if (v) return v; if (Date.now() > end) assert.fail(`never happened: ${what}`); await new Promise(r => setTimeout(r, 100)); } };

before(async () => {
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  commit('brief', 'atelier/BRIEF.md', '# Brief\n');
  commit('charter', 'atelier/CHARTER.md', '# Charter\nWhat we make.\n');
  homeLib.ensureHome();
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = await freePair();
    base = `http://127.0.0.1:${port}`;
    server = dashboard.serve({ port, tailscale: false, serveStatus: { Web: { [`${HOST}:4443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${port}` } } } } } });
    server.keepAliveTimeout = 120_000;
    try { await started(server); break; } catch { /* the port went meanwhile: another pair */ }
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...HTTPS }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- point 10: a copy never acts on the real world ----------
const marker = path.join(root, 'marker.txt');
const markerAsk = title => asks.ask(ALIAS, { kind: 'approval', title, todo: 'Approve it', body: BODY, run: { command: `node -e "require('fs').writeFileSync(process.argv[1],'ran')" "${marker.replace(/\\/g, '/')}"` } });
const askNow = id => asks.all(ALIAS).find(a => a.id === id);
const editAsk = (id, fn) => { const list = asks.all(ALIAS); fn(list.find(a => a.id === id)); writeJson(path.join(project.dir(ALIAS), 'asks.json'), list); };
const approveAsk = id => act({ action: 'ask-answer', project: ALIAS, id, verdict: 'approve', version: owner.versions.ask(askNow(id)) });

test('a command approved in the home it was asked in still runs', async () => {
  const a = markerAsk('Write the marker');
  const r = await approveAsk(a.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await until('the command finished', () => ['done', 'failed'].includes(askNow(a.id).run.state));
  assert.equal(askNow(a.id).run.state, 'done', JSON.stringify(askNow(a.id).run));
  assert.ok(fs.existsSync(marker));
  fs.rmSync(marker);
});

test('an ask made in another home, or too old to say, never runs from this one', async () => {
  for (const [title, change] of [['From another home', a => { a.run.home = path.join(person, '.atelier'); }], ['From before homes were kept', a => { delete a.run.home; }]]) {
    const a = markerAsk(title);
    editAsk(a.id, change);
    const r = nothing(await approveAsk(a.id));
    assert.match(r.body.error, /copy/i);
    assert.equal(askNow(a.id).status, 'open', 'the ask still waits');
    // It can still be declined.
    assert.equal((await act({ action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'decline', text: 'no' })).status, 200);
  }
  await new Promise(r => setTimeout(r, 1500));
  assert.ok(!fs.existsSync(marker), 'nothing ran');
});

// This home becomes a copy the moment the owner's real home holds the same repo.
async function asCopy(fn) {
  writeJsonAt(REAL_REPOS, { theirs: repo });
  try { return await fn(); } finally { fs.rmSync(REAL_REPOS); }
}
function writeJsonAt(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); writeJson(f, v); }

test('from a copied home, no decision merges, writes into, starts or stops anything real', async () => {
  gitx.must(repo, 'checkout', '-q', '-b', 'atelier/cp1');
  const tip = commit('design', 'atelier/DESIGN.md', '# Design\n');
  gitx.must(repo, 'checkout', '-q', 'main');
  cards.save({ meta: { id: 'cp1', title: 'Design', status: 'review', project: ALIAS, role: 'designer', phase: 'design', branch: 'atelier/cp1', iterations: '3' }, body: 'x' });
  const p = project.load(ALIAS); p.gates.design = { status: 'requested', at: new Date().toISOString(), summary: 'Ready' }; project.save(p);
  // Stands in for the owner's real lead and a real runner, whose process numbers a copy carries.
  const real = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(path.join(project.dir(ALIAS), 'lead.pid'), String(real.pid));
  cards.save({ meta: { id: 'cp2', title: 'Running', status: 'running', project: ALIAS, role: 'builder', pid: real.pid, iterations: '3' }, body: 'x' });
  const main = gitx.must(repo, 'rev-parse', 'main');
  try {
    await asCopy(async () => {
      for (const body of [
        { action: 'gate-approve', project: ALIAS, phase: 'design', quote: 'yes', version: tip },
        { action: 'charter-save', project: ALIAS, text: '# Changed' },
        { action: 'ruling', project: ALIAS, text: 'A ruling' },
        { action: 'lead-start', project: ALIAS }, { action: 'lead-stop', project: ALIAS }, { action: 'lead-restart', project: ALIAS },
        { action: 'project-close', project: ALIAS }, { action: 'task-stop', id: 'cp2' }, { action: 'audit', project: ALIAS },
        { action: 'project-create', name: 'made in a copy' }, // A made-up version, so these stay refused (as changed) even if the check under test is ever broken.
        { action: 'claude-app-fix', version: 'x' }, { action: 'agent-account', on: false, version: 'x' }, { action: 'agent-signin', version: 'x' },
      ]) {
        const r = nothing(await act(body));
        assert.match(r.body.error, /copy of the owner/i, `${body.action}: ${r.body.error}`);
      }
      assert.throws(() => owner.asOwner(() => owner.approveGate(ALIAS, 'design', 'yes', { merge: 'cp1', sha: tip })), /copy of the owner/);
      const { tick } = await import('../lib/tick.mjs');
      assert.match(tick().skipped || '', /copy/);
      const { spawnDetached } = await import('../lib/runner.mjs');
      assert.equal(spawnDetached(['tick']), 0);
      const { syncProject } = await import('../lib/sync.mjs');
      assert.deepEqual(syncProject(ALIAS, cards.all()), []);
      for (const args of [['run', 'cp1'], ['lead', ALIAS], ['sync'], ['land', 'cp1'], ['stop', 'cp2'], ['cancel', 'cp2'], ['tidy'], ['clean', 'cp1'], ['audit', ALIAS, 'run']]) {
        const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        assert.equal(r.status, 1, `${args[0]}: ${r.stdout}`);
        assert.match(r.stderr, /copy of the owner/, args[0]);
      }
      // What stays inside the copy still works, so its pages can be tried.
      assert.equal((await act({ action: 'dial', project: ALIAS, dial: 'budgetDay', value: '12' })).status, 200);
    });
    assert.equal(gitx.must(repo, 'rev-parse', 'main'), main, 'nothing merged');
    assert.equal(gitx.must(repo, 'status', '--porcelain'), '', 'nothing written into the repo');
    assert.equal(real.exitCode, null);
    assert.ok(homeLib.alive(real.pid), 'the real process still runs');
    assert.ok(!fs.existsSync(path.join(person, 'Documents')), 'no project folder made');
    assert.equal(homeLib.copiedHome(), false, 'without the shared repo it is a home of its own again');
  } finally { real.kill(); fs.rmSync(path.join(project.dir(ALIAS), 'lead.pid'), { force: true }); }
  cards.update('cp2', { status: 'done', pid: '' });
});
