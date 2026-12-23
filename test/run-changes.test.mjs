// Agents' changes to how tasks run wait for the owner (C-39a): the suite, setup command, run settings and roster.
// A change from anyone but the owner is kept pending and changes nothing; the owner's own applies at once. Accept
// applies exactly the old → new shown (through /api/action, with Face ID once a passkey exists), is refused if the
// project has moved on, and Decline keeps a record with the owner's note. A pending change is an Inbox item that
// waits on the owner, and the lead hears either answer on its watch as the owner's decision.
// Runs the real CLI and a real dashboard on a spare port in a throwaway ATELIER_HOME; no agent ever starts.
//   node --test test/run-changes.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-changes-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['ATELIER_ROLE', 'ATELIER_TASK', 'ATELIER_PROJECT']) delete process.env[k];
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const owner = await import('../lib/owner.mjs');
const inbox = await import('../lib/inbox.mjs');
const events = await import('../lib/events.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const ALIAS = `changes${process.pid}`;
const LEAD = { ATELIER_ROLE: 'lead', ATELIER_PROJECT: ALIAS };
const repo = path.join(root, 'repo');
// The owner's terminal: the same CLI, told it has one.
const TERMINAL = ['--import', 'data:text/javascript,process.stdin.isTTY=true;process.stdout.isTTY=true'];
const run = (node, env, argv) => spawnSync(process.execPath, [...node, CLI, ...argv], { env: { ...process.env, ...env }, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
const asLead = (...argv) => { const r = run([], LEAD, argv); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const snapshot = () => fs.readFileSync(project.file(ALIAS), 'utf8');
const load = () => project.load(ALIAS);
const waiting = () => project.pendingRunChanges(ALIAS);
const items = () => inbox.queue().filter(x => x.kind === 'run-change' && x.project === ALIAS);
const one = what => { const list = items().filter(x => x.what === what); assert.equal(list.length, 1, `one ${what} item`); return list[0]; };

// ---------- the owner's phone and browser ----------
const HOST = 'pc.tailnet.ts.net', ORIGIN = `https://${HOST}:4443`;
const HTTPS = { 'x-forwarded-proto': 'https', 'x-forwarded-host': `${HOST}:4443` };
const b64 = buf => Buffer.from(buf).toString('base64url');
const sha = x => crypto.createHash('sha256').update(x).digest();
function phone() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = crypto.randomBytes(16), id = b64(raw);
  const authData = (extra = Buffer.alloc(0), f = 0x1d) => { const h = Buffer.alloc(37); sha(HOST).copy(h, 0); h[32] = f; return Buffer.concat([h, extra]); };
  const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  return {
    create(challenge) {
      const len = Buffer.alloc(2); len.writeUInt16BE(raw.length);
      const attested = Buffer.concat([Buffer.alloc(16), len, raw, Buffer.from([0xa0])]);
      return { challenge, credentialId: id, clientDataJSON: b64(clientData('webauthn.create', challenge)), authenticatorData: b64(authData(attested, 0x5d)), publicKey: b64(publicKey.export({ type: 'spki', format: 'der' })), label: 'iPhone' };
    },
    get(challenge) {
      const ad = authData(), cdj = clientData('webauthn.get', challenge);
      return { challenge, credentialId: id, clientDataJSON: b64(cdj), authenticatorData: b64(ad), signature: b64(crypto.sign('sha256', Buffer.concat([ad, sha(cdj)]), privateKey)) };
    },
  };
}

let server, base, cookie;
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = 20000 + 2 * crypto.randomInt(5000); if (await portFree(p) && await portFree(p + 1)) return p; } };
async function post(url, body) {
  const r = await fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie, ...HTTPS }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const decide = (c, verdict, extra = {}) => post('/api/action', { action: 'run-change-decide', project: ALIAS, id: c.id, verdict, version: c.version, ...extra });

before(async () => {
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.save({ ...project.init(ALIAS), suite: 'node --test', setup: '', runEnv: { OLD: '1' } });
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = await freePair();
    base = `http://127.0.0.1:${port}`;
    server = dashboard.serve({ port, tailscale: false, serveStatus: { Web: { [`${HOST}:4443`]: { Handlers: { '/': { Proxy: base } } } } } });
    server.keepAliveTimeout = 120_000;
    if (await new Promise(r => server.listening ? r(true) : server.once('listening', () => r(true)).once('error', () => r(false)))) break;
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...HTTPS }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

test('a lead\'s changes are kept pending: nothing about the project changes, and each waits in the Inbox', () => {
  const before = snapshot();
  assert.match(asLead('project', 'suite', ALIAS, 'node --test test/*.test.mjs'), /applies once they accept it. Nothing has changed yet/);
  asLead('project', 'setup', ALIAS, 'npm ci');
  asLead('project', 'runenv', ALIAS, 'STT=normal', 'OLD=');
  asLead('project', 'role', 'add', ALIAS, 'backend', '--owns', '**');
  asLead('project', 'role', 'remove', ALIAS, 'reviewer');
  assert.equal(snapshot(), before);

  const list = items();
  const backend = load().roster.find(r => r.role === 'backend').owns.join(', ');
  assert.deepEqual(list.map(x => `${x.what}: ${x.from} → ${x.to}`).sort(), [
    `role: ${backend} → **`,
    'role: read-only → ',
    'runenv: OLD=1 → STT=normal',
    'setup:  → npm ci',
    'suite: node --test → node --test test/*.test.mjs',
  ].sort());
  for (const x of list) {
    assert.equal(x.pending, true);
    assert.equal(x.needs, true, 'it waits on the owner');
    assert.equal(x.byLabel, 'the lead');
    assert.match(x.title, /^The lead asks to .*nothing changes until you accept it$/);
    assert.match(x.version, /^[0-9a-f]{16}$/);
  }
  assert.match(list.find(x => x.role === 'backend').title, /let the backend change every file/);
  assert.equal(inbox.summary().projects[ALIAS].waiting, 5);
  assert.equal(inbox.summary().projects[ALIAS].needsNow, 5);
});

test('asking again is one item: the same request is kept once, a newer one replaces the older', () => {
  const id = one('suite').id;
  asLead('project', 'suite', ALIAS, 'node --test test/*.test.mjs');
  assert.equal(one('suite').id, id);
  asLead('project', 'suite', ALIAS, 'node --test test/one.test.mjs');
  assert.notEqual(one('suite').id, id);
  assert.equal(one('suite').to, 'node --test test/one.test.mjs');
  assert.equal(project.runChanges(ALIAS).find(c => c.id === id).decided.verdict, 'replaced');
  assert.match(asLead('project', 'suite', ALIAS, 'node --test'), /changes nothing/);
});

test('a request that could read as something else is refused, and a value with a space is quoted', () => {
  for (const [argv, said] of [
    [['setup', ALIAS, 'npm ci\nrm -rf .'], /on one line/],
    [['setup', ALIAS, 'npm ci \u202Exe.cmd'], /on one line|invisible/],
    [['suite', ALIAS, 'x'.repeat(5000)], /too long/],
    [['role', 'remove', ALIAS, 'voice'], /isn't on/],
  ]) {
    const r = run([], LEAD, ['project', ...argv]);
    assert.equal(r.status, 1, argv[0]);
    assert.match(r.stderr, said);
  }
  const before = snapshot();
  const c = project.proposeRunChange(ALIAS, { change: 'runenv', env: { A: 'x B=y' } }, { role: 'lead', label: 'the lead' });
  assert.equal(c.to, 'OLD=1 A="x B=y"');
  assert.equal(snapshot(), before);
});

test('the Inbox can\'t dismiss a waiting change, and only the owner can answer it', async () => {
  const c = one('setup');
  const seen = await post('/api/action', { action: 'run-change-seen', project: ALIAS, id: c.id, version: c.version });
  assert.notEqual(seen.status, 200);
  assert.ok(waiting().some(x => x.id === c.id));
  assert.throws(() => owner.decideRunChange(ALIAS, c.id, 'accept', { version: c.version }), /owner/);
  const before = snapshot();
  const unsigned = await decide(c, 'accept', { version: undefined });
  assert.equal(unsigned.status, 409, 'Accept names the version the owner saw');
  assert.notEqual((await decide(c, 'maybe')).status, 200);
  assert.equal(snapshot(), before);
});

test('Accept applies exactly the change shown, and the lead hears it as the owner\'s decision', async () => {
  const c = one('setup');
  const r = await decide(c, 'accept');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(load().setup, 'npm ci');
  assert.equal(load().suite, 'node --test', 'nothing else moved');
  assert.ok(!waiting().some(x => x.id === c.id));
  assert.equal(project.runChanges(ALIAS).find(x => x.id === c.id).decided.verdict, 'accept');
  const e = events.read().filter(x => x.type === 'run-change-decided').at(-1);
  assert.deepEqual([e.id, e.actor], [ALIAS, 'owner']);
  assert.match(e.msg, /^Accepted: your change to the setup command/);
  assert.ok(inbox.decidedToday().some(d => /Accepted a change/.test(JSON.stringify(d))));
  assert.equal((await decide(c, 'accept')).status, 409, 'already decided');
});

test('if the project changed since the owner looked, Accept is refused and the item is shown afresh', async () => {
  const c = one('suite');
  project.save({ ...load(), suite: 'node --test test/two.test.mjs' });
  const r = await decide(c, 'accept');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'changed');
  assert.equal(load().suite, 'node --test test/two.test.mjs');
  const now = one('suite');
  assert.equal(now.from, 'node --test test/two.test.mjs');
  assert.notEqual(now.version, c.version);
  // Once the project already says what was asked, there is nothing to decide.
  project.save({ ...load(), suite: 'node --test test/one.test.mjs' });
  assert.ok(!items().some(x => x.what === 'suite'));
});

test('Decline changes nothing and keeps a record with the owner\'s note', async () => {
  const c = items().find(x => x.to === 'OLD=1 A="x B=y"');
  const before = snapshot();
  const r = await decide(c, 'decline', { note: 'not\nneeded' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(snapshot(), before);
  const kept = project.runChanges(ALIAS).find(x => x.id === c.id);
  assert.deepEqual([kept.decided.verdict, kept.decided.note, kept.to], ['decline', 'not needed', c.to]);
  assert.match(events.read().filter(x => x.type === 'run-change-decided').at(-1).msg, /^Declined: .*Owner's note: not needed/);
});

test('the lead\'s watch wakes on the answer', async () => {
  const lock = path.join(project.dir(ALIAS), 'watch.lock');
  const child = spawn(process.execPath, [CLI, 'watch', ALIAS, '--once'], { env: { ...process.env, ...LEAD }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  const closed = new Promise(r => child.on('close', r));
  try {
    for (const t0 = Date.now(); !(fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === String(child.pid)); await new Promise(r => setTimeout(r, 50))) assert.ok(Date.now() - t0 < 60_000, 'the watch started');
    const c = items().find(x => x.role === 'reviewer');
    assert.equal((await decide(c, 'decline', { note: 'keep the reviewer' })).status, 200);
    const timer = setTimeout(() => child.kill(), 60_000);
    await closed;
    clearTimeout(timer);
    assert.match(out, /OWNER DECIDED · run-change-decided · .*Declined: your change to the reviewer.*keep the reviewer/);
  } finally { if (child.exitCode === null) child.kill(); }
});

test('once a passkey exists, Accept needs Face ID over that change; Decline does not', async () => {
  const iphone = phone();
  const o = await post('/api/passkey/options', { kind: 'register' });
  assert.equal((await post('/api/passkey/register', iphone.create(o.body.challenge))).status, 200);
  const c = items().find(x => x.role === 'backend');
  const before = snapshot();
  const refused = await decide(c, 'accept');
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'needs-face-id');
  assert.deepEqual(refused.body.signWith, { action: 'run-change-decide', alias: ALIAS, key: `run-change:${c.id}:accept`, version: c.version });
  assert.equal(snapshot(), before);
  const signed = await post('/api/passkey/options', { kind: 'action', ...refused.body.signWith });
  const r = await decide(c, 'accept', { faceId: iphone.get(signed.body.challenge) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(load().roster.find(x => x.role === 'backend').owns, ['**']);

  asLead('project', 'setup', ALIAS, 'npm install');
  assert.equal((await decide(one('setup'), 'decline')).status, 200, 'no signature needed to say no');
  assert.equal(load().setup, 'npm ci');
});

test('the owner\'s own changes apply at once', () => {
  const r = run(TERMINAL, {}, ['project', 'suite', ALIAS, 'node --test test/own.test.mjs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(load().suite, 'node --test test/own.test.mjs');
  const last = project.runChanges(ALIAS).at(-1);
  assert.deepEqual([last.by, last.seen, last.pending], ['owner', true, undefined]);
});

test('--owns "" makes a role read-only; leaving --owns out keeps its files', async () => {
  const owns = role => load().roster.find(x => x.role === role).owns;
  const asOwner = (...argv) => { const r = run(TERMINAL, {}, ['project', 'role', 'add', ALIAS, ...argv]); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const had = owns('frontend');
  assert.ok(had.length, 'the frontend starts with files');

  const before = snapshot();
  assert.match(asLead('project', 'role', 'add', ALIAS, 'frontend', '--owns', ''), /applies once they accept it/);
  assert.equal(snapshot(), before);
  const c = items().find(x => x.role === 'frontend');
  assert.equal(c.to, 'read-only');
  assert.match(c.title, /change who owns which files \(the frontend\)/);
  assert.equal((await decide(c, 'decline')).status, 200);

  asOwner('frontend', '--model', 'sonnet');
  assert.deepEqual(owns('frontend'), had);
  assert.match(asOwner('frontend', '--owns', ''), /frontend \[sonnet\] \(read-only\)/);
  assert.deepEqual(owns('frontend'), []);
  asOwner('frontend');
  assert.deepEqual(owns('frontend'), [], 'left out, it stays read-only');
});
