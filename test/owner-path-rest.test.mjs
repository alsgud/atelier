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
// A setting's version as the page draws it (lib/dashboard.mjs, dialNow).
const dialSeen = dial => { const p = project.load(ALIAS), d = project.dials(p); return owner.versions.dial(dial, { budgetDay: d.budget.day, budgetTask: d.budget.task, trust: p.trust, reporting: d.reporting, autonomy: p.autonomy || 'pr', summaryStyle: d.summaryStyle, ownerGates: d.ownerGates, leadModel: p.leadModel || '' }[dial]); };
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
      // The scheduler, as the dashboard and every runner start it: a queued task stays queued, with no runner.
      cards.save({ meta: { id: 'cp3', title: 'Queued', status: 'queued', where: 'local', project: ALIAS, role: 'builder', iterations: '3' }, body: 'x' });
      const t = spawnSync(process.execPath, [BIN, 'tick'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
      assert.match(t.stdout, /copy of the owner.*nothing is scheduled/, t.stderr);
      assert.equal(cards.load('cp3').meta.status, 'queued');
      assert.equal(cards.load('cp2').meta.status, 'running', 'nor does it tidy up what the real one runs');
      for (const args of [['run', 'cp1'], ['lead', ALIAS], ['sync'], ['land', 'cp1'], ['stop', 'cp2'], ['cancel', 'cp2'], ['tidy'], ['clean', 'cp1'], ['audit', ALIAS, 'run']]) {
        const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        assert.equal(r.status, 1, `${args[0]}: ${r.stdout}`);
        assert.match(r.stderr, /copy of the owner/, args[0]);
      }
      // What stays inside the copy still works, so its pages can be tried.
      assert.equal((await act({ action: 'dial', project: ALIAS, dial: 'budgetDay', value: '12', version: dialSeen('budgetDay') })).status, 200);
    });
    assert.equal(gitx.must(repo, 'rev-parse', 'main'), main, 'nothing merged');
    assert.equal(gitx.must(repo, 'status', '--porcelain'), '', 'nothing written into the repo');
    assert.equal(real.exitCode, null);
    assert.ok(homeLib.alive(real.pid), 'the real process still runs');
    assert.ok(!fs.existsSync(path.join(person, 'Documents')), 'no project folder made');
    assert.equal(homeLib.copiedHome(), false, 'without the shared repo it is a home of its own again');
  } finally { real.kill(); fs.rmSync(path.join(project.dir(ALIAS), 'lead.pid'), { force: true }); }
  cards.update('cp2', { status: 'done', pid: '' });
  cards.update('cp3', { status: 'done' });
});

// A copy needn't be whole. The review of this task stopped the real runner and lead from a copy without repos.json:
// cards name their own repo and process, and lead.pid sits in the project's folder.
test('a copy of only part of the owner’s data is still a copy', async () => {
  const theirs = path.join(person, '.atelier'), made = '2026-12-01T08:00:00.000Z', mine = path.join(root, 'made-up-repo');
  const asOwners = (files, fn) => {
    for (const [rel, text] of Object.entries(files)) { const f = path.join(theirs, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
    try { return fn(); } finally { fs.rmSync(theirs, { recursive: true, force: true }); }
  };
  const repos = fs.readFileSync(paths.repos), projectFile = path.join(HOME, 'projects', `${ALIAS}.json`);
  const real = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  const leadPid = path.join(project.dir(ALIAS), 'lead.pid');
  const cp4 = extra => cards.save({ meta: { id: 'cp4', title: 'Running', status: 'running', project: ALIAS, role: 'builder', pid: real.pid, iterations: '3', ...extra }, body: 'x' });
  const refused = async () => {
    assert.equal(homeLib.copiedHome(), true);
    for (const body of [{ action: 'task-stop', id: 'cp4' }, { action: 'lead-stop', project: ALIAS }]) assert.match(nothing(await act(body)).body.error, /copy of the owner/i, body.action);
    const t = spawnSync(process.execPath, [BIN, 'tick'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    assert.match(t.stdout, /copy of the owner.*nothing is scheduled/, t.stderr);
    const r = spawnSync(process.execPath, [BIN, 'stop', 'cp4'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    assert.match(r.stderr, /copy of the owner/);
    assert.ok(homeLib.alive(real.pid), 'the real process still runs');
    assert.equal(cards.load('cp4').meta.status, 'running');
  };
  try {
    fs.writeFileSync(leadPid, String(real.pid));
    writeJson(paths.repos, {});
    // Without repos.json, a card names one of the owner's repos.
    cp4({ repo });
    writeJsonAt(REAL_REPOS, { theirs: repo });
    try { await refused(); } finally { fs.rmSync(theirs, { recursive: true, force: true }); }
    // A card of the owner's own, even for a repo they never added, or with its repo changed since.
    cp4({ repo: mine, created: made });
    fs.mkdirSync(path.join(theirs, 'board'), { recursive: true });
    fs.copyFileSync(cards.cardPath('cp4'), path.join(theirs, 'board', 'cp4.md'));
    try { await refused(); } finally { fs.rmSync(theirs, { recursive: true, force: true }); }
    // Only the projects.
    asOwners({ [path.join('projects', `${ALIAS}.json`)]: fs.readFileSync(projectFile, 'utf8') }, () => assert.equal(homeLib.copiedHome(), true));
    // Made-up data that only shares names with the owner's is a home of its own.
    asOwners({
      'repos.json': JSON.stringify({ [ALIAS]: path.join(root, 'elsewhere') }),
      [path.join('projects', `${ALIAS}.json`)]: JSON.stringify({ alias: ALIAS, created: '2026-01-01T00:00:00.000Z' }),
      [path.join('board', 'cp4.md')]: '---\nid: cp4\ntitle: Another\nstatus: done\ncreated: 2026-01-01T00:00:00.000Z\n---\n\nx\n',
    }, () => assert.equal(homeLib.copiedHome(), false));
  } finally {
    real.kill(); fs.rmSync(leadPid, { force: true });
    fs.writeFileSync(paths.repos, repos);
    cards.update('cp4', { status: 'done', pid: '' });
  }
});

// ---------- points 1 to 3: Face ID ----------
// A key made in software: this is also what a local program holding a session could make.
function phone() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = crypto.randomBytes(16), id = b64(raw);
  const authData = (extra = Buffer.alloc(0), f = 0x1d) => { const h = Buffer.alloc(37); sha(HOST).copy(h, 0); h[32] = f; return Buffer.concat([h, extra]); };
  const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  return {
    id,
    create(challenge) {
      const len = Buffer.alloc(2); len.writeUInt16BE(raw.length);
      return { challenge, credentialId: id, clientDataJSON: b64(clientData('webauthn.create', challenge)), authenticatorData: b64(authData(Buffer.concat([Buffer.alloc(16), len, raw, Buffer.from([0xa0])]), 0x5d)), publicKey: b64(publicKey.export({ type: 'spki', format: 'der' })), label: 'Key' };
    },
    get(challenge) {
      const ad = authData(), cdj = clientData('webauthn.get', challenge);
      return { challenge, credentialId: id, clientDataJSON: b64(cdj), authenticatorData: b64(ad), signature: b64(crypto.sign('sha256', Buffer.concat([ad, sha(cdj)]), privateKey)) };
    },
  };
}
let iphone;
const registerChallenge = async () => (await postTo('/api/passkey/options', { kind: 'register' })).body.challenge;
async function signed(item, by = iphone) {
  const o = await postTo('/api/passkey/options', { kind: 'action', ...item });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  return by.get(o.body.challenge);
}
const needsFace = (r, item) => {
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.code, 'needs-face-id');
  for (const [k, v] of Object.entries(item)) assert.equal(r.body.signWith[k], v, k);
  return r.body.signWith;
};
const enrolled = () => JSON.parse(fs.readFileSync(passkeys.FILE, 'utf8')).map(p => p.id);

test('the first passkey is added as before, with nothing to sign', async () => {
  iphone = phone();
  const r = await postTo('/api/passkey/register', iphone.create(await registerChallenge()));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(enrolled(), [iphone.id]);
});

test('a program holding a session cannot add its own key: another passkey needs Face ID with one already stored', async () => {
  const forged = phone(), own = forged.create(await registerChallenge()); // the forwarded headers are sent by hand: HTTPS above
  const item = needsFace(await postTo('/api/passkey/register', own), { action: 'passkey-add', alias: '', key: 'passkey:add', version: null });
  // Signing with the new key itself is no help.
  assert.notEqual((await postTo('/api/passkey/register', { ...own, faceId: await signed(item, forged) })).status, 200);
  assert.deepEqual(enrolled(), [iphone.id]);
});

test('the refusal keeps the register challenge, so the same request signed by the stored passkey adds the new one', async () => {
  const mac = phone(), body = mac.create(await registerChallenge());
  const item = needsFace(await postTo('/api/passkey/register', body), { key: 'passkey:add' });
  const before = sigs.records().length;
  const r = await postTo('/api/passkey/register', { ...body, faceId: await signed(item) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(enrolled(), [iphone.id, mac.id]);
  assert.equal(sigs.records().length, before + 1);
  // That Face ID opened this device's window, which covers the next one when the page asks for it by name.
  const third = phone(), more = third.create(await registerChallenge());
  needsFace(await postTo('/api/passkey/register', more), {});
  assert.equal((await postTo('/api/passkey/register', { ...more, useGrace: true })).status, 200);
  assert.ok(sigs.records().at(-1).covered);
  // A bad reply is refused before the owner is asked to sign anything, and leaves no record.
  const n = sigs.records().length;
  const bad = await postTo('/api/passkey/register', phone().create('never-issued'));
  assert.equal(bad.status, 400);
  assert.equal(sigs.records().length, n);
});

test('removing a passkey needs a fresh Face ID over that passkey, never the window', async () => {
  const [, mac, third] = enrolled();
  assert.ok(sigs.graceIso({ id: cookie.split('=')[1].split('.')[0] }), 'the window is open');
  const item = needsFace(await postTo('/api/passkey/remove', { id: mac, useGrace: true }), { action: 'passkey-remove', alias: '', key: `passkey:${mac}`, version: null });
  needsFace(await postTo('/api/passkey/remove', { id: mac }), {});
  // Face ID for one doesn't remove another.
  assert.equal((await postTo('/api/passkey/remove', { id: third, faceId: await signed(item) })).body.code, 'face-id-other');
  assert.equal(enrolled().length, 3);
  const r = await postTo('/api/passkey/remove', { id: mac, faceId: await signed(item) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(enrolled(), [iphone.id, third]);
  assert.equal(sigs.records().at(-1).action, 'passkey-remove');
  assert.equal(sigs.graceIso({ id: cookie.split('=')[1].split('.')[0] }), null, 'removing one ends the window');
  assert.equal((await postTo('/api/passkey/remove', { id: mac })).status, 200, 'one already gone needs nothing');
});

test('the dials that hand power away need Face ID; the everyday ones do not', async () => {
  for (const [dial, value, now] of [['trust', 'trusted', p => p.trust], ['autonomy', 'branch', p => p.autonomy], ['ownerGates', 'brief', p => String(p.ownerGates)]]) {
    const v = dial === 'trust' ? project.TRUST.find(t => t !== project.load(ALIAS).trust) : value;
    const body = { action: 'dial', project: ALIAS, dial, value: v }, was = now(project.load(ALIAS));
    const item = needsFace(await act(body), { action: 'dial', alias: ALIAS, key: `dial:${dial}:${v}` });
    assert.equal(now(project.load(ALIAS)), was, 'unchanged');
    const faceId = await signed(item);
    // A yes to one value is not a yes to another.
    assert.equal((await act({ ...body, value: dial === 'ownerGates' ? '' : 'pr', faceId })).body.code, 'face-id-other');
    assert.equal((await act({ ...body, faceId: await signed(item) })).status, 200);
    assert.equal(now(project.load(ALIAS)), v);
  }
  for (const [dial, value] of [['budgetDay', '15'], ['budgetTask', '5'], ['reporting', 'daily'], ['summaryStyle', 'plain'], ['leadModel', 'off']]) {
    assert.equal((await act({ action: 'dial', project: ALIAS, dial, value, version: dialSeen(dial) })).status, 200, dial);
  }
  assert.equal((await act({ action: 'pace', sevenDay: 70 })).status, 200);
});

// Found in review: ["trust"] was no power dial to a Set, but became "trust" again as an object key, so it was changed unsigned.
test('a dial, phase or answer that isn’t plain text is refused, and changes nothing', async () => {
  const file = path.join(HOME, 'projects', `${ALIAS}.json`), was = fs.readFileSync(file, 'utf8'), n = sigs.records().length;
  const other = project.TRUST.find(t => t !== project.load(ALIAS).trust);
  for (const body of [
    { action: 'dial', dial: ['trust'], value: other }, { action: 'dial', dial: ['autonomy'], value: 'merge' }, { action: 'dial', dial: ['ownerGates'], value: '' },
    { action: ['dial'], dial: 'trust', value: other }, { action: 'gate-approve', phase: ['design'], quote: 'yes' },
    { action: 'run-change-decide', id: 'x', verdict: ['accept'] }, { action: 'criterion', id: 'AC-1', verb: ['approve'] },
  ]) {
    const r = await act({ project: ALIAS, ...body });
    assert.equal(r.status, 400, JSON.stringify([body, r.body]));
    assert.equal(r.body.code, 'bad-value');
  }
  assert.throws(() => owner.asOwner(() => owner.setDial(ALIAS, ['trust'], other)), /no setting/);
  assert.throws(() => owner.asOwner(() => owner.setDial(ALIAS, ['autonomy'], 'merge')), /no setting/);
  assert.throws(() => owner.asOwner(() => owner.setDial(ALIAS, 'constructor', 'x')), /no setting/);
  assert.equal(fs.readFileSync(file, 'utf8'), was);
  assert.equal(sigs.records().length, n);
});

test('an ask that runs a command needs Face ID however its id is written', async () => {
  const a = markerAsk('Lower case');
  const r = await act({ action: 'ask-answer', project: ALIAS, id: a.id.toLowerCase(), verdict: 'approve', version: owner.versions.ask(a) });
  needsFace(r, { action: 'ask-answer', key: `ask:${a.id}:approve` });
  assert.equal(askNow(a.id).status, 'open');
  // From another home it is refused before the owner is asked to sign.
  editAsk(a.id, x => { x.run.home = person; });
  const n = sigs.records().length;
  assert.match(nothing(await act({ action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'approve' })).body.error, /another copy/);
  assert.equal(sigs.records().length, n);
  asks.withdraw(ALIAS, a.id);
});

test('approving hidden tests needs Face ID; keeping the old ones does not', async () => {
  const drafts = path.join(root, 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'a.test.mjs'), '// hidden\n');
  const store = path.join(decisions.holdoutDir(ALIAS), 'holdout.json');
  owner.requestHoldout(ALIAS, drafts, 'node --test');
  assert.equal((await act({ action: 'holdout', project: ALIAS, verdict: 'decline', version: owner.holdoutNow(ALIAS).version })).status, 200);
  owner.requestHoldout(ALIAS, drafts, 'node --test');
  const version = owner.holdoutNow(ALIAS).version, body = { action: 'holdout', project: ALIAS, verdict: 'approve', version };
  const item = needsFace(await act(body), { action: 'holdout', alias: ALIAS, version });
  assert.ok(!fs.existsSync(store));
  assert.equal((await act({ ...body, faceId: await signed(item) })).status, 200);
  assert.equal(readJson(store).command, 'node --test');
});

// ---------- point 4: the version the owner saw ----------
test('an Inbox decision that does not say which version was seen is refused, even signed off by the session alone', async () => {
  const keep = fs.readFileSync(passkeys.FILE);
  fs.rmSync(passkeys.FILE); // no passkey: nothing else stands in for the version
  try {
    const crit = decisions.addCriterion(ALIAS, { statement: 'The owner can decide', kind: 'owner', verify: 'try it', serves: 'the charter', level: 'owner' }).id;
    const statusOf = () => decisions.findCriterion(decisions.loadCriteria(ALIAS), crit).status;
    for (const body of [
      { action: 'criterion', id: crit, verb: 'approve' }, { action: 'criteria-approve-all', ids: crit },
      { action: 'gate-approve', phase: 'design', quote: 'yes' }, { action: 'gate-skip', phase: 'design', quote: 'yes' },
      { action: 'gate-reopen', phase: 'brief', verdict: 'keep' }, { action: 'holdout', verdict: 'decline' },
      { action: 'screen', id: 'S-1', verdict: 'allow' }, { action: 'screen-seen', id: 'W-1' }, { action: 'lead-wake' },
      { action: 'round-decide', n: 1, verdict: 'approve' }, { action: 'line-judge', id: 'C-1', verdict: 'accept' },
      { action: 'run-change-seen', id: 'x' }, { action: 'run-change-decide', id: 'x', verdict: 'decline' },
      { action: 'agent-signin' }, // and claude-app-fix, checked by name below: getting through would restart a real program
    ]) {
      const r = await act({ project: ALIAS, ...body });
      assert.equal(r.status, 409, `${body.action}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'no-version', body.action);
      assert.match(r.body.error, /Reload/);
    }
    assert.equal(statusOf(), 'draft');
    assert.equal(project.load(ALIAS).gates.design.status, 'requested');
    const version = owner.versions.criterion(decisions.findCriterion(decisions.loadCriteria(ALIAS), crit));
    assert.equal((await act({ action: 'criterion', project: ALIAS, id: crit, verb: 'approve', version })).status, 200);
    assert.equal(statusOf(), 'approved');
  } finally { fs.writeFileSync(passkeys.FILE, keep); }
});

test('the page sends a version with every decision the server refuses without one', () => {
  const src = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../dashboard/talk.js', import.meta.url), 'utf8');
  const lib = fs.readFileSync(new URL('../lib/dashboard.mjs', import.meta.url), 'utf8');
  const list = /const NEEDS_VERSION = new Set\(\[([^\]]*)\]/.exec(lib)[1].match(/[\w-]+/g);
  assert.ok(list.length > 10 && list.includes('claude-app-fix'));
  // The buttons drawn nowhere any more (data-do) don't count.
  const live = src.slice(0, src.indexOf("closest('[data-do]')")) + src.slice(src.indexOf("case 'ruling': if (!text)"));
  for (const line of live.split('\n')) for (const m of line.matchAll(/action: '([\w-]+)'/g)) {
    // Inbox items (send:) get the item's version stamped on by decide(); anything else must name it itself.
    if (list.includes(m[1])) assert.ok(/send(:| =)/.test(line) || /version:/.test(line), line.trim().slice(0, 160));
  }
});

// ---------- point 5: a gate merge in the terminal ----------
test('a gate merge must name the commit under review, in the terminal too', () => {
  const tip = gitx.must(repo, 'rev-parse', 'atelier/cp1'), main = gitx.must(repo, 'rev-parse', 'main');
  assert.throws(() => owner.asOwner(() => owner.approveGate(ALIAS, 'design', 'yes', { merge: 'cp1' })), new RegExp(`--commit ${tip}`));
  assert.equal(gitx.must(repo, 'rev-parse', 'main'), main, 'nothing merged');
  assert.equal(project.load(ALIAS).gates.design.status, 'requested');
  // The branch moves on after the owner read it: what they named is what lands.
  gitx.must(repo, 'checkout', '-q', 'atelier/cp1');
  const later = commit('after the owner looked', 'atelier/design/extra.html', '<p>later</p>\n');
  gitx.must(repo, 'checkout', '-q', 'main');
  owner.asOwner(() => owner.approveGate(ALIAS, 'design', 'yes', { merge: 'cp1', sha: tip }));
  assert.ok(gitx.git(repo, 'merge-base', '--is-ancestor', tip, 'main').ok);
  assert.ok(!gitx.git(repo, 'merge-base', '--is-ancestor', later, 'main').ok);
  assert.match(fs.readFileSync(BIN, 'utf8'), /sha: typeof flags\.commit === 'string'/, 'the CLI passes --commit on');
});

// ---------- point 6: forged news ----------
async function watchOnce(lines) {
  const env = { ...process.env, ATELIER_ROLE: 'lead', ATELIER_PROJECT: ALIAS, ATELIER_WATCH_BATCH_MS: '0' };
  const mark = path.join(project.dir(ALIAS), 'watch.offset');
  fs.writeFileSync(mark, String(events.end())); // from here on
  for (const l of lines) fs.appendFileSync(paths.events, JSON.stringify({ ts: new Date().toISOString(), id: ALIAS, project: ALIAS, ...l }) + '\n');
  const w = spawn(process.execPath, [BIN, 'watch', ALIAS, '--once'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  w.stdout.on('data', d => { out += d; }); w.stderr.on('data', d => { out += d; });
  const timer = setTimeout(() => w.kill(), 60_000);
  await new Promise(r => w.on('close', r));
  clearTimeout(timer);
  return out;
}

test('the watch says OWNER DECIDED only for the owner, or for Atelier reporting an approved command', async () => {
  const out = await watchOnce([
    { type: 'ask-answered', msg: 'A-1 "one" APPROVED' },                                        // nobody recorded
    { type: 'gate', msg: 'design approved by owner: "yes"', actor: 'atelier' },                 // a shell nobody can name
    { type: 'ask-answered', msg: 'A-2 "two" APPROVED', actor: 'atelier' },
    { type: 'ruling', msg: 'R-9: do it', actor: 'specialist' },
    { type: 'ask-answered', msg: 'A-3 "three" APPROVED and ran: OK.', actor: 'atelier' },
    { type: 'ask-answered', msg: 'A-4 "four" ANSWERED: B', actor: 'owner' },
  ]);
  const said = out.split(/\r?\n/).filter(l => /^(OWNER DECIDED|TEAM) · (ask|gate|ruling)/.test(l)).map(l => `${l.split(' · ')[0]} ${/A-\d|design|R-9/.exec(l)[0]}`);
  assert.deepEqual(said, ['TEAM A-1', 'TEAM design', 'TEAM A-2', 'TEAM R-9', 'OWNER DECIDED A-3', 'OWNER DECIDED A-4'], out);
});

test('every decision the owner makes in the dashboard is recorded as the owner’s', async () => {
  const from = eventLog().length;
  const q = asks.ask(ALIAS, { kind: 'question', title: 'Which one', todo: 'Pick one', body: BODY });
  await act({ action: 'ask-answer', project: ALIAS, id: q.id, verdict: 'answer', text: 'B' });
  await act({ action: 'lead-note', project: ALIAS, text: 'a note' });
  await act({ action: 'ruling', project: ALIAS, text: 'Keep it calm' });
  cards.save({ meta: { id: 'qq1', title: 'Asks', status: 'needs-you', project: ALIAS, role: 'builder', iterations: '3', hours: '1' }, body: 'x' });
  await act({ action: 'answer', id: 'qq1', text: 'go on', version: owner.versions.question(inbox.openQuestion('qq1')) });
  await act({ action: 'dial', project: ALIAS, dial: 'reporting', value: 'everything', version: dialSeen('reporting') });
  const mine = eventLog().slice(from).filter(e => ['ask-answered', 'owner-note', 'ruling', 'answered', 'reporting'].includes(e.type));
  assert.deepEqual(mine.map(e => [e.type, e.actor]), ['ask-answered', 'owner-note', 'ruling', 'answered', 'reporting'].map(t => [t, 'owner']));
});

// ---------- point 7: Decided today ----------
test('Decided today counts an approved command once, and the settings that change how agents work are recorded as the owner’s', async () => {
  const words = () => inbox.decidedToday().map(d => d.what);
  const n = words().length;
  const a = markerAsk('Count me');
  const body = { action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'approve', version: owner.versions.ask(askNow(a.id)) };
  assert.equal((await act({ ...body, faceId: await signed((await act(body)).body.signWith) })).status, 200);
  await until('the command finished', () => ['done', 'failed'].includes(askNow(a.id).run.state));
  assert.equal(words().length, n + 1, 'once, not again with its result');
  const told = eventLog().filter(e => e.type === 'ask-answered').at(-1);
  assert.equal(told.actor, 'owner');
  assert.match(told.msg, /APPROVED and ran: OK/, 'one line, with the result, so the lead is woken once');
  const last = () => { const e = eventLog().at(-1); return [e.type, e.actor]; };
  await act({ action: 'dial', project: ALIAS, dial: 'leadModel', value: 'sonnet', version: dialSeen('leadModel') });
  assert.deepEqual(last(), ['model', 'owner']);
  await act({ action: 'agents', pc: 5 });
  assert.deepEqual(last(), ['parallel', 'owner']);
  const grace = { action: 'owner-grace', minutes: 60 };
  assert.equal((await act({ ...grace, faceId: await signed((await act(grace)).body.signWith) })).status, 200);
  assert.deepEqual(last(), ['owner-grace', 'owner']);
});

// ---------- point 8: ids that could be paths ----------
test('an id that could be a path never reaches the file system', async () => {
  const outside = path.join(root, 'outside');
  for (const id of ['../../outside', '..', '.', 'a/b', 'a\\b', 'C:x', '', 'a b', 'x.md']) {
    assert.throws(() => homeLib.runDir(id), /isn’t a task/, JSON.stringify(id));
    assert.throws(() => cards.cardPath(id), /isn’t a task/, JSON.stringify(id));
  }
  assert.ok(!fs.existsSync(outside));
  // The ids Atelier makes itself: tasks, audits and leads.
  for (const id of ['ab12', 'audit-atelier-ui', 'lead-tuesday_opt']) {
    assert.equal(homeLib.runDir(id), path.join(paths.runs, id));
    assert.equal(cards.cardPath(id), path.join(paths.board, `${id}.md`));
  }
  for (const bad of [{ id: '../x' }, { id: 'a/b' }, { id: { a: 1 } }, { id: ['ab12'] }, { project: '../projects' }, { project: '..' }, { project: 'a\\b' }, { project: 7.5e30 }]) {
    const n = eventLog().length;
    const r = await act({ action: 'chat', project: ALIAS, text: 'hello', ...bad });
    assert.equal(r.status, 400, JSON.stringify([bad, r.body]));
    assert.equal(r.body.code, 'bad-id');
    assert.equal(eventLog().length, n);
  }
});

test('opening a task’s page never makes a folder', async () => {
  cards.save({ meta: { id: 'pg1', title: 'Never run', status: 'done', project: ALIAS, role: 'builder', iterations: '3' }, body: 'x' });
  const r = await fetch(`${base}/api/task/pg1?wait`, { headers: { cookie, ...HTTPS } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).meta.id, 'pg1');
  assert.ok(!fs.existsSync(path.join(paths.runs, 'pg1')));
});

// ---------- point 9: whole files only ----------
test('what the owner saves is written beside the file and swapped in, never half written in place', async () => {
  const inPlace = [], write = fs.writeFileSync;
  const watched = [paths.config, path.join(repo, 'atelier', 'CHARTER.md'), path.join(decisions.holdoutDir(ALIAS), 'holdout.json'), path.join(HOME, 'dashboard-token'),
    ...['lead.stop', 'lead.restart'].map(f => path.join(project.dir(ALIAS), f))].map(f => path.resolve(f));
  fs.writeFileSync = (f, ...a) => { if (watched.includes(path.resolve(String(f)))) inPlace.push(path.basename(String(f))); return write(f, ...a); };
  const tokenWas = fs.readFileSync(path.join(HOME, 'dashboard-token'));
  try {
    assert.equal((await act({ action: 'pace', sevenDay: 65 })).status, 200);
    const base = owner.versions.charter(fs.readFileSync(path.join(repo, 'atelier', 'CHARTER.md'), 'utf8'));
    assert.equal((await act({ action: 'charter-save', project: ALIAS, text: '# Charter\r\nSaved.\r\n', base })).status, 200);
    owner.asOwner(() => owner.setHoldout(ALIAS, path.join(root, 'drafts'), 'node --test again'));
    assert.equal((await act({ action: 'lead-stop', project: ALIAS })).status, 200);
    fs.rmSync(path.join(HOME, 'dashboard-token'));
    assert.match(dashboard.token(), /^[\w-]{24}$/);
  } finally { fs.writeFileSync = write; fs.writeFileSync(path.join(HOME, 'dashboard-token'), tokenWas); }
  assert.deepEqual(inPlace, []);
  assert.equal(readJson(paths.config).pace.sevenDay, 65);
  assert.equal(fs.readFileSync(path.join(repo, 'atelier', 'CHARTER.md'), 'utf8'), '# Charter\nSaved.\n');
  assert.equal(readJson(path.join(decisions.holdoutDir(ALIAS), 'holdout.json')).command, 'node --test again');
  assert.ok(fs.existsSync(path.join(project.dir(ALIAS), 'lead.stop')));
  assert.deepEqual(fs.readdirSync(HOME).filter(f => f.endsWith('.tmp')), [], 'no temp files left');
  const src = fs.readFileSync(new URL('../lib/dashboard.mjs', import.meta.url), 'utf8') + fs.readFileSync(new URL('../lib/owner.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /writeFileSync\(/, 'every write in these two files goes through home.mjs');
});
