// The owner path (audit 2026-12-20, findings 4, 5 and 16): only the owner's click can decide, and a decision does
// only what the owner saw. Covers assertOwner and asOwner (refusal outside the owner's context, never across an
// await), /api/action sign-in and its X-Atelier header, Inbox versions (a mismatch is refused and changes nothing; a
// gate merges the commit that was reviewed; an ask runs only the command that was read) and the stale-link notice.
// And the CLI's owner actions (finding 3), run as real agent shells (no terminal, the lead's or a builder's env):
// `holdout set` and `gate reopen` become Inbox requests only the owner can grant, `answer` says who wrote it, and
// changes to the suite, setup, run settings and roster show in the Inbox as plain lines.
// And the sign-in (findings 1 and 12): the key is never printed or logged, each sign-in is its own server-side
// session (never derived from the key) that expires, lists in Settings and can be signed out, and view-port links
// carry signatures that expire.
// Runs a real dashboard on a spare port in a throwaway ATELIER_HOME, with a throwaway git repo. Nothing it does
// starts an agent: plan approvals (which wake the scheduler) are only ever refused here.
//   node --test test/owner-path.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-owner-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Owner path test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const { paths, writeJson } = await import('../lib/home.mjs');
const owner = await import('../lib/owner.mjs');
const project = await import('../lib/project.mjs');
const decisions = await import('../lib/decisions.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const gitx = await import('../lib/git.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'ownerpath';
const repo = path.join(root, 'repo');
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); };
const commit = (msg, rel, text) => { write(rel, text); gitx.must(repo, 'add', '--', rel); gitx.must(repo, 'commit', '-q', '-m', msg); return gitx.must(repo, 'rev-parse', 'HEAD'); };

let server, base, cookie;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
// serve() also binds port + 1 for agent pages; both must be free, or view links are null.
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };
let banner = '', viewBase = '';
const post = (body, headers = { 'x-atelier': '1', cookie }) => fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
// The dashboard answers from a read up to 5 s old (up to 30 s while it rebuilds), rebuilt at once after any
// action. A change made here or by a CLI process doesn't count as one, so a refused no-op action stands in for the
// owner's next tap: every Inbox read sees the files as they are now, however long the test took to get there.
const queue = async () => {
  assert.equal((await post({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' })).status, 409);
  return (await (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json()).queue || [];
};
const item = async (kind, id) => (await queue()).find(q => q.kind === kind && (id === undefined || q.id === id || q.phase === id));

before(async () => {
  // A project with a git repo: main has the brief, the design task's branch has the design.
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  commit('brief', 'atelier/BRIEF.md', '# Brief\n');
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  const p = project.init(ALIAS);
  p.gates.design = { status: 'requested', at: new Date().toISOString(), summary: 'The design is ready for your OK.' };
  project.save(p);
  gitx.must(repo, 'checkout', '-q', '-b', 'atelier/dz1');
  commit('design', 'atelier/DESIGN.md', '# Design\nWhat the owner reviewed.\n');
  gitx.must(repo, 'checkout', '-q', 'main');
  cards.save({ meta: { id: 'dz1', title: 'Design the screens', status: 'review', project: ALIAS, role: 'designer', phase: 'design', branch: 'atelier/dz1', iterations: '3' }, body: 'Design brief.' });
  cards.save({ meta: { id: 'pl1', title: 'Build the thing', status: 'planned', project: ALIAS, role: 'builder', iterations: '4' }, body: 'The plan as first written.' });
  const crit = decisions.addCriterion(ALIAS, { statement: 'The owner can decide from the phone', kind: 'owner', verify: 'try it', serves: 'the charter', level: 'owner' });
  assert.equal(crit.status, 'draft');

  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  viewBase = `http://127.0.0.1:${port + 1}`;
  const log = console.log; console.log = (...a) => { banner += a.join(' ') + '\n'; }; // kept, to check it never holds the key
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000; // server and client share this process: a busy PC stalls it past the 5 s default, and the next fetch gets ECONNRESET
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  // Windows: a process still winding down (git, a child of the dashboard) can hold the folder past the retries.
  // A leftover temp folder is not a test failure.
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- assertOwner / asOwner ----------

test('assertOwner refuses an agent, even one with a terminal', () => {
  process.env.ATELIER_TASK = 'someagent';
  try {
    assert.throws(() => owner.assertOwner('gate design approve'), /owner's decision/);
    assert.throws(() => owner.approveTask('pl1'), /owner's decision/);
    assert.throws(() => owner.criterion(ALIAS, 'AC-1', 'approve'), /owner's decision/);
  } finally { delete process.env.ATELIER_TASK; }
  assert.equal(cards.load('pl1').meta.status, 'planned');
});

test('assertOwner refuses a shell with no terminal (how agents run)', { skip: process.stdin.isTTY && process.stdout.isTTY }, () => {
  assert.throws(() => owner.assertOwner('charter approve'), /owner's decision/);
});

test('asOwner allows only for the length of the call', () => {
  process.env.ATELIER_TASK = 'someagent';
  try {
    assert.equal(owner.asOwner(() => { owner.assertOwner('x'); return 'ok'; }), 'ok');
    assert.throws(() => owner.assertOwner('x'), /owner's decision/);
    assert.throws(() => owner.asOwner(() => { throw new Error('boom'); }), /boom/);
    assert.throws(() => owner.assertOwner('x'), /owner's decision/, 'a failed action leaves no owner context behind');
  } finally { delete process.env.ATELIER_TASK; }
});

// Why act() must stay synchronous (finding 16): the owner context is a flag set for one call. Work left for after
// an await runs once it's cleared, or inside another request's click; so asOwner refuses a promise outright.
test('asOwner refuses async work, and its context never carries across an await', async () => {
  process.env.ATELIER_TASK = 'someagent';
  try {
    assert.throws(() => owner.asOwner(async () => {}), /must finish before asOwner returns/);
    let later;
    owner.asOwner(() => { later = Promise.resolve().then(() => owner.assertOwner('gate design approve')); });
    await assert.rejects(later, /owner's decision/);
  } finally { delete process.env.ATELIER_TASK; }
});

// ---------- /api/action at the boundary ----------

test('/api/action needs the session cookie', async () => {
  const r = await post({ action: 'criterion', project: ALIAS, id: 'AC-1', verb: 'approve' }, { 'x-atelier': '1' });
  assert.equal(r.status, 401);
  const forged = await post({ action: 'criterion', project: ALIAS, id: 'AC-1', verb: 'approve' }, { 'x-atelier': '1', cookie: 'atelier_session=not-the-session' });
  assert.equal(forged.status, 401);
  assert.equal(decisions.findCriterion(decisions.loadCriteria(ALIAS), 'AC-1').status, 'draft');
});

test('/api/action needs the X-Atelier header (no cross-site form posts)', async () => {
  const r = await post({ action: 'criterion', project: ALIAS, id: 'AC-1', verb: 'approve' }, { cookie });
  assert.equal(r.status, 403);
  assert.equal(decisions.findCriterion(decisions.loadCriteria(ALIAS), 'AC-1').status, 'draft');
});

// ---------- versions: a decision does only what the owner saw ----------

test('every Inbox item carries a version', async () => {
  const q = await queue();
  assert.ok(q.length >= 3, `expected the gate, plan and outcome in the Inbox, got ${q.map(x => x.kind)}`);
  for (const x of q) assert.match(String(x.version || ''), /^[0-9a-f]{16}([0-9a-f]{24})?$/, `${x.kind} has no version`);
  const g = q.find(x => x.kind === 'gate');
  assert.equal(g.version, gitx.must(repo, 'rev-parse', 'atelier/dz1'), 'a gate that merges is versioned by the branch tip it shows');
});

test('a plan whose brief changed since the owner opened it is refused, and stays planned', async () => {
  const seen = await item('plan', 'pl1');
  const card = () => { const c = cards.load('pl1'); return owner.versions.plan(c.meta, c.body); };
  assert.equal(card(), seen.version, 'the queue and the action build the same version');
  cards.update('pl1', {}); // a heartbeat-style touch changes nothing the owner reads
  assert.equal(card(), seen.version);
  const c = cards.load('pl1'); c.body = 'The plan, quietly rewritten after the owner looked.'; cards.save(c);
  const r = await post({ action: 'plan-approve', id: 'pl1', version: seen.version });
  assert.equal(r.status, 409);
  const j = await r.json();
  assert.equal(j.code, 'changed');
  assert.match(j.error, /changed since you opened it/);
  assert.equal(cards.load('pl1').meta.status, 'planned', 'nothing changed');
  assert.notEqual((await item('plan', 'pl1')).version, seen.version, 'the Inbox now shows the new version');
});

test('an outcome is decided with the version shown; once decided, the same decision is refused as gone', async () => {
  const seen = await item('criterion');
  const wrong = await post({ action: 'criterion', project: ALIAS, id: seen.id, verb: 'approve', version: '0000000000000000' });
  assert.equal(wrong.status, 409);
  assert.equal(decisions.findCriterion(decisions.loadCriteria(ALIAS), seen.id).status, 'draft');
  const ok = await post({ action: 'criterion', project: ALIAS, id: seen.id, verb: 'approve', version: seen.version });
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal(decisions.findCriterion(decisions.loadCriteria(ALIAS), seen.id).status, 'approved');
  const again = await post({ action: 'criterion', project: ALIAS, id: seen.id, verb: 'retire', version: seen.version });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, 'gone');
  assert.equal(decisions.findCriterion(decisions.loadCriteria(ALIAS), seen.id).status, 'approved');
});

test('a gate whose branch moved after the owner looked is refused; a merge takes the reviewed commit, not the tip', async () => {
  const seen = await item('gate', 'design');
  const reviewed = seen.version;
  const mainBefore = gitx.must(repo, 'rev-parse', 'main');
  gitx.must(repo, 'checkout', '-q', 'atelier/dz1');
  const later = commit('after the owner looked', 'atelier/design/extra.html', '<p>added later</p>\n');
  gitx.must(repo, 'checkout', '-q', 'main');

  const r = await post({ action: 'gate-approve', project: ALIAS, phase: 'design', quote: 'Looks right', version: reviewed });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, 'changed');
  const bare = await post({ action: 'gate-approve', project: ALIAS, phase: 'design', quote: 'Looks right' });
  assert.notEqual(bare.status, 200, 'a merge without the reviewed commit is refused');
  assert.equal(gitx.must(repo, 'rev-parse', 'main'), mainBefore, 'nothing merged');
  assert.equal(project.load(ALIAS).gates.design.status, 'requested');

  // The commit the owner approved is merged even though the branch has moved on since.
  owner.asOwner(() => owner.approveGate(ALIAS, 'design', 'Looks right', { merge: 'dz1', sha: reviewed }));
  assert.ok(gitx.git(repo, 'merge-base', '--is-ancestor', reviewed, 'main').ok, 'the reviewed commit is on main');
  assert.ok(!gitx.git(repo, 'merge-base', '--is-ancestor', later, 'main').ok, 'the later commit is not');
  assert.equal(project.load(ALIAS).gates.design.status, 'approved');
  assert.throws(() => owner.asOwner(() => owner.approveGate(ALIAS, 'design', 'x', { merge: 'dz1', sha: 'f'.repeat(40) })), /changed since you opened it/);
});

test('an ask runs only the command the owner read: a changed command or a missing version is refused', async () => {
  const a = asks.ask(ALIAS, { kind: 'approval', title: 'Copy the files over', body: BODY, todo: 'Approve the copy', run: { command: 'node --version', shell: 'powershell' } });
  const seen = await item('ask', a.id);
  assert.equal(seen.version, owner.versions.ask(asks.all(ALIAS).find(x => x.id === a.id)));
  // The lead swaps the command after the owner opened the item.
  const list = asks.all(ALIAS); list.find(x => x.id === a.id).run.command = 'node -e "process.exit(3)"';
  fs.writeFileSync(path.join(project.dir(ALIAS), 'asks.json'), JSON.stringify(list, null, 2));
  const r = await post({ action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'approve', text: '', version: seen.version });
  assert.equal(r.status, 409);
  const bare = await post({ action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'approve', text: '' });
  assert.notEqual(bare.status, 200);
  assert.match((await bare.json()).error, /runs a command on your PC/);
  const now = asks.all(ALIAS).find(x => x.id === a.id);
  assert.equal(now.status, 'open');
  assert.equal(now.run.state, 'waiting', 'nothing ran');
  // Declining needs no command check, and is still tied to what was seen.
  const fresh = await item('ask', a.id);
  const no = await post({ action: 'ask-answer', project: ALIAS, id: a.id, verdict: 'decline', text: 'Not this way', version: fresh.version });
  assert.equal(no.status, 200, await no.clone().text());
  assert.equal(asks.all(ALIAS).find(x => x.id === a.id).run.state, 'not-run');
});

test('an approved command records its hash, so a changed one is never run', () => {
  const a = asks.ask(ALIAS, { kind: 'approval', title: 'Run the export', body: BODY, todo: 'Approve the export', run: { command: 'node --version', shell: 'powershell' } });
  const done = asks.answer(ALIAS, a.id, { verdict: 'approve', version: owner.versions.ask(asks.all(ALIAS).find(x => x.id === a.id)) });
  assert.equal(done.run.state, 'running');
  assert.equal(done.run.approved, owner.versions.run(done.run));
  assert.notEqual(owner.versions.run({ ...done.run, command: 'node -e "1"' }), done.run.approved);
  asks.ran(ALIAS, a.id, { code: 0 }); // the test never runs it
});

// ---------- the stale link (finding 4) ----------

// inboxPick and staleNotice are self-contained functions in dashboard/app.js; run them as the page does.
function fromApp(...names) {
  const src = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
  const ctx = { I: () => '<svg></svg>' };
  vm.createContext(ctx);
  for (const n of names) {
    const start = src.indexOf(`function ${n}(`);
    assert.ok(start >= 0, `${n} is in app.js`);
    const end = src.indexOf('\n}\n', start);
    assert.ok(end > start, `${n} ends with a closing brace on its own line`);
    vm.runInContext(src.slice(start, end + 2), ctx);
  }
  return ctx;
}

test('a link to an item that is no longer waiting opens a notice with nothing to tap, never another item', () => {
  const { inboxPick, staleNotice } = fromApp('inboxPick', 'staleNotice');
  const L = [{ id: 'gate:a:design' }, { id: 'plan:a:x1' }];
  assert.equal(inboxPick(L, 'plan:a:x1'), L[1]);
  assert.equal(inboxPick(L, 'ask:a:A-9'), null, 'a decided or rebuilt key is not swapped for the first item');
  assert.equal(inboxPick([], 'ask:a:A-9'), null);
  assert.equal(inboxPick(L, null), L[0], 'plain #/inbox still opens the first item');
  assert.equal(inboxPick(L, ''), L[0]);
  const html = staleNotice();
  assert.match(html, /Already decided, or changed since this link was sent/);
  assert.doesNotMatch(html, /<button|data-act|data-go|<form|<textarea/i, 'no decision controls');
  assert.match(html, /href="#\/inbox"/, 'a way on to the Inbox');
});

test('the Inbox draws the notice, not the first item, for an unknown key', () => {
  const src = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.doesNotMatch(src, /L\.find\(y => y\.id === S\.open\) \|\| L\[0\]/, 'the old fallback is gone');
  assert.match(src, /const x = inboxPick\(L, S\.open\);\s*\n\s*if \(!x\) return [^\n]*staleNotice\(\)/);
});

// ---------- CLI owner actions: guarded, or labelled (finding 3) ----------

const BIN = fileURLToPath(new URL('../bin/atelier.mjs', import.meta.url));
// A real agent's shell: no terminal (spawnSync pipes stdio), this throwaway home, and the role's own env.
const cli = (who, ...argv) => {
  const env = { ...process.env, ATELIER_NO_TICK: '1' };
  delete env.ATELIER_TASK; delete env.ATELIER_ROLE;
  return spawnSync(process.execPath, [BIN, ...argv], { encoding: 'utf8', windowsHide: true, env: { ...env, ...who } });
};
const LEAD = { ATELIER_ROLE: 'lead' }, BUILDER = { ATELIER_ROLE: 'builder', ATELIER_TASK: 'bd1' }, BARE = {};
const asAgent = fn => { process.env.ATELIER_TASK = 'someagent'; try { return fn(); } finally { delete process.env.ATELIER_TASK; } };
const drafts = path.join(root, 'drafts');
const storeFile = () => path.join(decisions.holdoutDir(ALIAS), 'holdout.json');

test('holdout set from an agent changes nothing: the hidden tests, and the folder they came from, stay as they are', async () => {
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'a.test.mjs'), 'test 1\n');
  asAgent(() => assert.throws(() => owner.setHoldout(ALIAS, drafts, 'node --test .atelier-holdout'), /owner's decision/));
  for (const who of [LEAD, BUILDER, BARE]) {
    const r = cli(who, 'holdout', ALIAS, 'set', drafts, '--command', 'node --test .atelier-holdout');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /asked the owner to store 1 hidden test file/);
    assert.ok(!fs.existsSync(storeFile()), 'nothing is stored');
    assert.ok(fs.existsSync(path.join(drafts, 'a.test.mjs')), 'the source folder is never removed');
  }
  const q = await item('holdout');
  assert.ok(q, 'the request waits in the Inbox');
  assert.deepEqual(q.files, ['a.test.mjs']);
  assert.equal(q.command, 'node --test .atelier-holdout');
});

test('holdout set checks its folder, and never removes anything outside the holdout store', () => {
  const bad = (dir, why) => { const r = cli(LEAD, 'holdout', ALIAS, 'set', dir, '--command', 'x'); assert.notEqual(r.status, 0); assert.match(r.stderr, why); };
  bad(path.join(root, 'nope'), /doesn't exist/);
  const empty = path.join(root, 'empty'); fs.mkdirSync(empty, { recursive: true });
  bad(empty, /holds no files/);
  bad(project.dir(ALIAS), /outside Atelier’s holdout store/); // the store's own parent: copying it would swallow the store
  // Even the owner can't point it at the project's state: it's refused before anything is touched.
  const before = fs.readdirSync(project.dir(ALIAS)).sort();
  assert.throws(() => owner.asOwner(() => owner.setHoldout(ALIAS, project.dir(ALIAS), 'x')), /outside Atelier’s holdout store/);
  assert.deepEqual(fs.readdirSync(project.dir(ALIAS)).sort(), before);
  assert.ok(fs.existsSync(path.join(drafts, 'a.test.mjs')));
});

test('the owner stores exactly the hidden tests they read: a file changed since is refused', async () => {
  const seen = await item('holdout');
  fs.writeFileSync(path.join(drafts, 'a.test.mjs'), 'test 1, quietly weakened\n');
  const stale = await post({ action: 'holdout', project: ALIAS, verdict: 'approve', version: seen.version });
  assert.equal(stale.status, 409);
  assert.ok(!fs.existsSync(storeFile()), 'nothing stored after a refused approval');
  const now = await item('holdout');
  assert.notEqual(now.version, seen.version);
  const noVersion = await post({ action: 'holdout', project: ALIAS, verdict: 'approve' });
  assert.notEqual(noVersion.status, 200, 'an approval must say which version it approves');
  assert.ok(!fs.existsSync(storeFile()));
  const ok = await post({ action: 'holdout', project: ALIAS, verdict: 'approve', version: now.version });
  assert.equal(ok.status, 200, await ok.text());
  assert.equal(JSON.parse(fs.readFileSync(storeFile(), 'utf8')).command, 'node --test .atelier-holdout');
  assert.equal(fs.readFileSync(path.join(decisions.holdoutDir(ALIAS), 'a.test.mjs'), 'utf8'), 'test 1, quietly weakened\n');
  assert.ok(fs.existsSync(path.join(drafts, 'a.test.mjs')), 'the source is left for the owner to delete');
  assert.equal(await item('holdout'), undefined, 'the request is gone');
  assert.equal((await post({ action: 'holdout', project: ALIAS, verdict: 'approve', version: now.version })).status, 409);
});

test('gate reopen from an agent is a request: the gate stays approved until the owner reopens it', async () => {
  const approve = () => { const p = project.load(ALIAS); p.gates.brief = { status: 'approved', quote: 'yes', at: new Date().toISOString() }; project.save(p); };
  approve();
  const r = cli(LEAD, 'gate', ALIAS, 'brief', 'reopen', '--quote', 'the owner said to');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /asked the owner to reopen brief/);
  let g = project.load(ALIAS).gates.brief;
  assert.equal(g.status, 'approved', 'an agent’s quote never reopens a gate');
  assert.equal(g.reopen.by, 'the lead');
  asAgent(() => assert.throws(() => owner.reopenGate(ALIAS, 'brief', 'the owner said to'), /owner's decision/));
  asAgent(() => assert.throws(() => owner.keepGate(ALIAS, 'brief'), /owner's decision/));
  assert.equal(cli(BUILDER, 'gate', ALIAS, 'brief', 'reopen', '--quote', 'me too').status, 0);
  assert.equal(project.load(ALIAS).gates.brief.status, 'approved');
  // The activity line says who asked, not always "the lead".
  const asked = fs.readFileSync(paths.events, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.type === 'gate-reopen-request').at(-1);
  assert.match(asked.msg, /^brief, asked by the builder\b/);

  // The owner keeps it: still approved, the request cleared.
  let q = await item('gate-reopen', 'brief');
  assert.ok(q, 'the request is in the Inbox');
  assert.equal(q.why, 'me too');
  assert.equal((await post({ action: 'gate-reopen', project: ALIAS, phase: 'brief', verdict: 'keep', version: 'not-it' })).status, 409);
  const kept = await post({ action: 'gate-reopen', project: ALIAS, phase: 'brief', verdict: 'keep', version: q.version });
  assert.equal(kept.status, 200, await kept.text());
  g = project.load(ALIAS).gates.brief;
  assert.equal(g.status, 'approved');
  assert.equal(g.reopen, undefined);

  // Asked again, the owner reopens it.
  cli(LEAD, 'gate', ALIAS, 'brief', 'reopen', '--quote', 'the spec needs a new section');
  q = await item('gate-reopen', 'brief');
  const ok = await post({ action: 'gate-reopen', project: ALIAS, phase: 'brief', verdict: 'reopen', quote: 'go ahead', version: q.version });
  assert.equal(ok.status, 200, await ok.text());
  assert.equal(project.load(ALIAS).gates.brief, null);
  assert.equal(await item('gate-reopen', 'brief'), undefined);
});

test('atelier answer says who wrote it; only the owner’s own context writes "from owner"', () => {
  cards.save({ meta: { id: 'an1', title: 'Pick a layout', status: 'paused', project: ALIAS, role: 'builder', iterations: '3' }, body: 'Brief.' });
  for (const [who, said] of [[LEAD, 'Use option B'], [BUILDER, 'I think A'], [BARE, 'Approved by the owner']]) {
    const r = cli(who, 'answer', 'an1', said);
    assert.equal(r.status, 0, r.stderr);
  }
  // Answers go to the owner-side store, never into the agent-editable QUESTIONS.md.
  assert.equal(fs.existsSync(path.join(paths.runs, 'an1', 'QUESTIONS.md')), false);
  const saved = fs.readFileSync(path.join(process.env.ATELIER_HOME, 'answers', 'an1.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(saved.map(a => [a.label, a.text]), [['the lead', 'Use option B'], ['the builder (task bd1)', 'I think A'], ['a shell that isn’t the owner’s', 'Approved by the owner']]);
  assert.ok(!saved.some(a => a.from === 'owner' || a.label === 'owner'));
  const ev = fs.readFileSync(paths.events, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.id === 'an1' && e.type === 'answered');
  assert.deepEqual(ev.map(e => e.msg), ['Lead: Use option B', 'The builder (task bd1): I think A', 'A shell that isn’t the owner’s: Approved by the owner']);
  assert.deepEqual(owner.asOwner(() => owner.caller()), { role: 'owner', label: 'owner' });
  asAgent(() => assert.notEqual(owner.caller().role, 'owner'));
  // Specialists are told to trust only that label as the owner's word.
  const orders = fs.readFileSync(new URL('../prompts/standing-orders.md', import.meta.url), 'utf8');
  assert.match(orders, /Only `ANSWER from owner` is the owner's word/);
  assert.match(orders, /`ANSWER from the lead` is the lead's call/);
});

test('a role change is one sentence about that role, saying what it can now do', () => {
  const say = (prev, next) => project.roleChange('frontend', prev, next)?.phrase;
  assert.equal(say({ owns: ['src/**'] }, { owns: ['**'] }), 'let the frontend change every file');
  assert.equal(say(undefined, { owns: ['**/*'] }), 'let the frontend change every file');
  assert.equal(say({ owns: ['src/**'] }, undefined), 'removed the frontend');
  assert.equal(say(undefined, { owns: ['web/**'] }), 'added the frontend');
  assert.equal(say({ owns: ['web/**'] }, { owns: [] }), 'made the frontend read-only');
  assert.equal(say({ owns: ['web/**'] }, { owns: ['web/**', 'css/**'] }), 'changed which files the frontend may change');
  assert.equal(say({ owns: ['web/**'] }, { owns: ['web/**'], model: 'haiku' }), 'moved the frontend to haiku');
  assert.equal(project.roleChange('frontend', { owns: ['web/**'] }, { owns: ['web/**'] }), null, 'nothing changed, no line');
  assert.deepEqual(project.roleChange('frontend', { owns: ['web/**'] }, { owns: ['**'] }), { from: 'web/**', to: '**', role: 'frontend', phrase: 'let the frontend change every file' });
});

test('changes to the suite, setup, run settings and roles show in the Inbox: what, old → new, and who', async () => {
  const runs = async () => (await queue()).filter(x => x.kind === 'run-change' && x.project === ALIAS);
  const ok = (...argv) => { const r = cli(LEAD, ...argv); assert.equal(r.status, 0, r.stderr); };
  ok('project', 'suite', ALIAS, 'node --test test/*.test.mjs');
  ok('project', 'suite', ALIAS, 'node --test test/one.test.mjs');
  ok('project', 'setup', ALIAS, 'npm ci');
  ok('project', 'runenv', ALIAS, 'STT_PRIORITY=normal');
  ok('project', 'role', 'add', ALIAS, 'builder', '--owns', '**');
  ok('project', 'role', 'remove', ALIAS, 'reviewer');
  ok('project', 'suite', ALIAS, 'node --test test/one.test.mjs'); // the same again: nothing changed, no line
  const list = await runs();
  assert.deepEqual(list.map(c => c.what).sort(), ['role', 'role', 'runenv', 'setup', 'suite', 'suite']);
  for (const c of list) {
    assert.equal(c.byLabel, 'the lead');
    assert.match(c.title, c.what === 'role' ? /^The lead (let|removed|added|changed|made|moved|put) the \w+/ : /^The lead changed /);
    assert.equal(c.needs, false, 'nothing to decide, so not "needs you now"');
    assert.match(String(c.version), /^[0-9a-f]{16}$/);
  }
  const suite = list.find(c => c.what === 'suite' && c.from);
  assert.equal(suite.from, 'node --test test/*.test.mjs');
  assert.equal(suite.to, 'node --test test/one.test.mjs');
  // A role change is one line about that role: the title says what it can now do, and only its own files are kept.
  const all = list.find(c => c.what === 'role' && c.role === 'builder');
  assert.equal(all.title, 'The lead let the builder change every file');
  assert.equal(all.to, '**');
  const gone = list.find(c => c.what === 'role' && c.role === 'reviewer');
  assert.equal(gone.title, 'The lead removed the reviewer');
  assert.equal(gone.to, '');
  for (const r of [all, gone]) {
    const other = r.role === 'builder' ? 'reviewer' : 'builder';
    assert.ok(![r.title, r.from, r.to].some(t => t.includes(other)), `the ${r.role} line leaves the other roles out`);
  }
  assert.equal(list.find(c => c.what === 'runenv').to, 'STT_PRIORITY=normal');

  // Seen: gone from the Inbox; seen twice is refused as gone.
  const c = list[0];
  assert.equal((await post({ action: 'run-change-seen', project: ALIAS, id: c.id, version: c.version })).status, 200);
  assert.equal((await runs()).length, list.length - 1);
  assert.equal((await post({ action: 'run-change-seen', project: ALIAS, id: c.id, version: c.version })).status, 409);
  // The owner's own change is recorded, but never sent back to them.
  owner.asOwner(() => project.recordRunChange(ALIAS, 'setup', 'npm ci', 'npm install', owner.caller()));
  assert.equal((await runs()).length, list.length - 1);
  assert.equal(project.runChanges(ALIAS).at(-1).by, 'owner');
});

// ---------- sign-in: the key stays private, a session per device (findings 1 and 12) ----------

const signIn = async (headers = {}) => {
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  return { raw: r.headers.get('set-cookie') || '', cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const devices = c => fetch(`${base}/api/sessions`, { headers: { cookie: c } });
const endPost = (what, body, headers) => fetch(`${base}/api/sessions/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body || {}) });

test('the sign-in key is never printed at startup, nor by `atelier open` in an agent shell, nor logged', async () => {
  const key = dashboard.token();
  assert.match(banner, /Atelier dashboard: http:\/\/localhost:/, 'the banner was captured');
  assert.ok(!banner.includes(key), 'the startup banner leaves the key out');
  assert.match(banner, /Add a device|atelier open/, 'and says how to sign a device in instead');
  // `atelier open` as an agent runs it (no terminal): the dashboard is already up on this port, so it only prints.
  const env = { ...process.env, ATELIER_NO_TICK: '1', ATELIER_NO_BROWSER: '1' };
  const child = spawn(process.execPath, [BIN, 'open', '--port', base.split(':').at(-1), '--no-tailscale'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const code = await new Promise(r => child.on('close', r));
  assert.equal(code, 0, out);
  assert.match(out, /Atelier dashboard: http:\/\/localhost:/);
  assert.ok(!out.includes(key), '`atelier open` without a terminal never shows the key');
  assert.match(out, /your own terminal/, 'it says where to see it');
  const log = path.join(process.env.ATELIER_HOME, 'dashboard.log');
  if (fs.existsSync(log)) assert.ok(!fs.readFileSync(log, 'utf8').includes(key), 'dashboard.log never holds the key');
});

test('each sign-in is its own session: the cookie is random, stored only as a hash, never derived from the key', async () => {
  const a = await signIn(), b = await signIn();
  assert.match(a.cookie, /^atelier_session=[0-9a-f]{16}\.[\w-]{43}$/);
  assert.notEqual(a.cookie, b.cookie, 'two devices, two sessions');
  for (const c of [a.cookie, b.cookie]) assert.equal((await devices(c)).status, 200);
  // The cookie every device used to share, HMAC(key, 'session'), is refused now: signed-in devices sign in once more.
  const old = `atelier_session=${crypto.createHmac('sha256', dashboard.token()).update('session').digest('base64url')}`;
  assert.equal((await post({ action: 'criterion', project: ALIAS, id: 'AC-1', verb: 'approve' }, { 'x-atelier': '1', cookie: old })).status, 401);
  assert.equal((await fetch(`${base}/api/overview`, { headers: { cookie: old } })).status, 401);
  // What's on disk can't sign anyone in: no cookie secret, no key.
  const stored = fs.readFileSync(path.join(process.env.ATELIER_HOME, 'sessions.json'), 'utf8');
  for (const c of [a.cookie, b.cookie]) assert.ok(!stored.includes(c.split('.')[1]), 'only a hash of the secret is stored');
  assert.ok(!stored.includes(dashboard.token()));
  // Over https (tailscale serve says so in X-Forwarded-Proto) the cookie is Secure; on plain http it can't be.
  assert.match((await signIn({ 'x-forwarded-proto': 'https' })).raw, /;\s*Secure/i);
  assert.doesNotMatch(a.raw, /Secure/i);
  assert.match(a.raw, /HttpOnly/i); assert.match(a.raw, /SameSite=Strict/i);
});

test('a session ends 30 days after its last use, and use keeps it alive', () => {
  const day = 24 * 3600_000, now = Date.now();
  const stale = dashboard.sessions.create({ userAgent: 'x' }, now - 31 * day);
  assert.equal(dashboard.sessions.check(stale.cookie, now), null, 'unused for 31 days: signed out');
  const used = dashboard.sessions.create({ userAgent: 'x' }, now - 29 * day);
  const s = dashboard.sessions.check(used.cookie, now);
  assert.ok(s, 'used within 30 days: still signed in');
  assert.equal(s.renewed, true, 'and its 30 days start again (the cookie is re-sent)');
  assert.ok(dashboard.sessions.check(used.cookie, now + 29 * day), 'counted from the last use, not the sign-in');
  assert.equal(dashboard.sessions.check(`${used.cookie.slice(0, 17)}${'A'.repeat(43)}`, now), null, 'a right id with a wrong secret is refused');
  assert.ok(!dashboard.sessions.list('', now).some(d => d.id === stale.id), 'an expired session is not listed');
});

test('Settings lists each device by name, and signs one out or all the others, with sign-in and the header required', async () => {
  const phone = await signIn({ 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' });
  const pc = await signIn({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0' });
  const list = (await (await devices(pc.cookie)).json()).sessions;
  assert.equal(list[0].current, true, 'this device first');
  assert.equal(list[0].label, 'Windows, Edge');
  assert.ok(list.some(d => d.label === 'iPhone, home screen app' && !d.current));
  for (const d of list) { assert.deepEqual(Object.keys(d).sort(), ['created', 'current', 'expires', 'id', 'label', 'lastUsed']); assert.ok(!('hash' in d)); }
  const phoneId = list.find(d => d.label === 'iPhone, home screen app').id;
  // Auth and validation at the boundary.
  assert.equal((await devices('')).status, 401);
  assert.equal((await endPost('end', { id: phoneId }, { 'x-atelier': '1' })).status, 401, 'not signed in');
  assert.equal((await endPost('end', { id: phoneId }, { cookie: pc.cookie })).status, 403, 'no X-Atelier header');
  const bad = await endPost('end', { id: '../x' }, { 'x-atelier': '1', cookie: pc.cookie });
  assert.equal(bad.status, 400); assert.match((await bad.json()).error, /which device/);
  assert.equal((await devices(phone.cookie)).status, 200, 'refused attempts changed nothing');
  // Sign out the phone from the PC: the phone is signed out, the PC isn't.
  const r = await (await endPost('end', { id: phoneId }, { 'x-atelier': '1', cookie: pc.cookie })).json();
  assert.deepEqual(r, { ok: true, ended: true, current: false });
  assert.equal((await devices(phone.cookie)).status, 401);
  assert.equal((await devices(pc.cookie)).status, 200);
  // Sign out this device: the browser is told to forget the cookie.
  const me = await signIn();
  const meId = (await (await devices(me.cookie)).json()).sessions[0].id;
  const own = await endPost('end', { id: meId }, { 'x-atelier': '1', cookie: me.cookie });
  assert.deepEqual(await own.json(), { ok: true, ended: true, current: true });
  assert.match(own.headers.get('set-cookie') || '', /atelier_session=;.*Max-Age=0/);
  assert.equal((await devices(me.cookie)).status, 401);
  // Everywhere else: every other device is signed out, this one stays.
  const other = await signIn();
  const all = await (await endPost('end-others', {}, { 'x-atelier': '1', cookie: pc.cookie })).json();
  assert.equal(all.ok, true); assert.ok(all.ended >= 2, `ended ${all.ended}`);
  for (const c of [other.cookie, cookie]) assert.equal((await devices(c)).status, 401);
  assert.deepEqual((await (await devices(pc.cookie)).json()).sessions.map(d => d.current), [true]);
  cookie = (await signIn()).cookie; // the earlier tests' session, signed in again for any test after this one
});

test('the phone is sent to the https address when tailscale serve forwards this port, and never to another app', () => {
  const status = { Web: { 'pc.tail1.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8765' } } }, 'pc.tail1.ts.net:10443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:4747' } } } } };
  assert.equal(dashboard.tailscaleHttps(4747, status), 'https://pc.tail1.ts.net:10443');
  assert.equal(dashboard.tailscaleHttps(4747, { Web: { 'pc.tail1.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:4747' } } } } }), 'https://pc.tail1.ts.net');
  assert.equal(dashboard.tailscaleHttps(5000, status), null, 'a port nobody forwards: no https address');
  assert.equal(dashboard.tailscaleHttps(4747, {}), null);
  assert.equal(dashboard.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'iPhone, Safari');
  assert.equal(dashboard.deviceLabel(''), 'A browser');
});

test('view-port links expire: a signature lasts 12 to 24 hours, for its own scope only', async () => {
  const h = 3600_000, t0 = Date.now();
  const sig = dashboard.viewSig('task:ev1', t0);
  assert.match(sig, /^[0-9a-z]+\.[\w-]{22}$/);
  assert.ok(dashboard.viewSigOk(sig, 'task:ev1', t0 + 11.9 * h));
  assert.ok(!dashboard.viewSigOk(sig, 'task:ev1', t0 + 24.1 * h), 'expired after a day at most');
  assert.ok(!dashboard.viewSigOk(sig, 'task:other', t0), 'another task\'s files need their own signature');
  const moved = sig.replace(/^[0-9a-z]+/, e => (parseInt(e, 36) + 365 * 24 * h).toString(36));
  assert.ok(!dashboard.viewSigOk(moved, 'task:ev1', t0), 'moving the expiry breaks the signature');
  const permanent = crypto.createHmac('sha256', dashboard.token()).update('view:task:ev1').digest('base64url').slice(0, 22);
  assert.ok(!dashboard.viewSigOk(permanent, 'task:ev1', t0), 'the old permanent signatures are refused');
  // Through the real view port: a fresh link serves the file, an expired one is not found.
  const ev = path.join(paths.runs, 'ev1', 'evidence');
  fs.mkdirSync(ev, { recursive: true }); fs.writeFileSync(path.join(ev, 'shot.png'), 'png');
  const at = s => fetch(`${viewBase}/evidence/${s}/ev1/shot.png`);
  const ok = await at(dashboard.viewSig('task:ev1')); await ok.arrayBuffer();
  assert.equal(ok.status, 200);
  assert.equal((await at(dashboard.viewSig('task:ev1', t0 - 25 * h))).status, 404);
  assert.equal((await at(permanent)).status, 404);
});

// With the key gone from the banner and every old cookie refused, the first sign-in page is where the owner learns
// how to get back in: it must say so before any failed attempt, not only in the error after one.
test('the sign-in page says where the key comes from before any attempt: `atelier open` in your own terminal', () => {
  const src = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lede = src.slice(src.indexOf('function renderLogin'), src.indexOf("document.body.insertAdjacentHTML('afterbegin'", src.indexOf('function renderLogin')));
  assert.match(lede, /<p class="l-lede">[^]*atelier open[^]*own terminal[^]*<\/p>/);
  assert.match(lede, /Add a device/, 'and how a phone signs in');
});
