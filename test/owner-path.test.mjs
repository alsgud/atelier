// The owner path (audit 2026-12-20, findings 4, 5 and 16): only the owner's click can decide, and a decision does
// only what the owner saw. Covers assertOwner and asOwner (refusal outside the owner's context, never across an
// await), /api/action sign-in and its X-Atelier header, Inbox versions (a mismatch is refused and changes nothing; a
// gate merges the commit that was reviewed; an ask runs only the command that was read) and the stale-link notice.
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
const post = (body, headers = { 'x-atelier': '1', cookie }) => fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const queue = async () => (await (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json()).queue || [];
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

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {}; // the banner prints this throwaway home's token
  server = dashboard.serve({ port, tailscale: false });
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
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
