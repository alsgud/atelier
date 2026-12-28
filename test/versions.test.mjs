// lib/versions.mjs: the Inbox fingerprints, moved out of owner.mjs (audit 2026-12-20, finding 9). The values are
// pinned to what owner.mjs produced, so a version the owner's screen already holds stays valid across the move;
// owner.mjs still hands out the very same functions; and nothing versions.mjs imports, however indirectly,
// reaches owner.mjs, dashboard.mjs or runner.mjs.
//   node --test test/versions.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-versions-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT', 'ATELIER_AGENT']) delete process.env[k];
process.env.ATELIER_CLAUDE = path.join(root, 'no-agent-in-this-test'); // approving a plan must never start a real one
const v = await import('../lib/versions.mjs');
const owner = await import('../lib/owner.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const LIB = fileURLToPath(new URL('../lib/', import.meta.url));
const PINNED = {
  hashOf: '135f17a475a61afd', run: '0a2b6d95ad4fee1c', charter: '0a1217d364d34bb0', gate: '1953334b362aae7b',
  criteria: '39e4478770bdadd4', ask: '0ee09e4efeaf3fde', holdout: '1b89af682e42c1a6',
};

test('fingerprints are what they were before the move', () => {
  // Computed with the functions as they stood in owner.mjs.
  const got = {
    hashOf: v.hashOf('a', 1),
    run: v.versions.run({ command: 'npm test', cwd: 'C:/x', shell: 'bash' }),
    charter: v.versions.charter('# Title\r\n<!-- note -->\r\nBody\r\n'),
    gate: v.versions.gate({ summary: 's', at: 't', status: 'requested' }),
    criteria: v.versions.criteria([{ id: 'AC-1', statement: 'works', status: 'proposed' }]),
    ask: v.versions.ask({ id: 'A-1', kind: 'question', title: 'Which?', thread: [{ from: 'owner', at: 't', text: 'hm' }], plans: ['nope'] }),
    holdout: v.versions.holdout({ from: 'd', command: 'c', files: [{ name: 'a', sha: 'b' }] }),
  };
  assert.deepEqual(got, PINNED);
  assert.equal(v.versions.run(null), '');
  assert.equal(v.versions.gate({}, 'abc'), 'abc');
});

test('a round stored with dates, before rounds lost them (R-31), keeps its fingerprint', () => {
  const old = { n: 1, goal: 'Old goal', why: '', by: '2026-12-30', finish: '2027-02-01', cost: 40, status: 'proposed', items: [{ id: 'C-1', text: 'First' }, { id: 'C-2', text: 'Second' }] };
  assert.equal(v.versions.round(old), 'f45ec2f162b9f91d');
});

test('an ask’s fingerprint changes when a plan it carries changes', () => {
  fs.mkdirSync(path.dirname(cards.cardPath('pl1')), { recursive: true });
  cards.save({ meta: { id: 'pl1', title: 'Plan', status: 'planned' }, body: 'one' });
  const a = { id: 'A-1', kind: 'approval', plans: ['pl1'] };
  const before = v.versions.ask(a);
  cards.update('pl1', { status: 'queued' });
  assert.notEqual(v.versions.ask(a), before);
});

test('a refused decision says whether the item changed or is gone', () => {
  const changed = new v.Changed(false), gone = new v.Changed(true);
  assert.deepEqual([changed.status, changed.code, gone.status, gone.code], [409, 'changed', 409, 'gone']);
  assert.match(changed.message, /changed since you opened it.*Nothing was done/);
  assert.match(gone.message, /Already decided.*Nothing was done/);
});

test('hidden tests are listed, checked and read as they are now', () => {
  const src = path.join(root, 'drafts');
  fs.mkdirSync(path.join(src, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(src, 'sub', 'b.test.mjs'), 'b\n');
  fs.writeFileSync(path.join(src, 'a.test.mjs'), 'a\n');
  assert.deepEqual(v.holdoutFiles(src).map(f => f.name), ['a.test.mjs', 'sub/b.test.mjs']);

  assert.equal(v.holdoutNow('demo'), null, 'no such project');
  project.save({ alias: 'demo' });
  assert.equal(v.holdoutNow('demo'), null, 'no request');
  assert.throws(() => v.checkHoldoutSource('demo', src, ' '), /say how the tests run/);
  assert.throws(() => v.checkHoldoutSource('demo', path.join(root, 'nope'), 'x'), /doesn't exist/);
  assert.throws(() => v.checkHoldoutSource('demo', project.dir('demo'), 'x'), /outside Atelier’s holdout store/);

  project.save({ alias: 'demo', holdoutRequest: { from: src, command: 'x', files: [] } });
  const now = v.holdoutNow('demo');
  assert.equal(now.files.length, 2);
  assert.equal(now.version, v.versions.holdout({ from: src, command: 'x', files: now.files }));
  fs.writeFileSync(path.join(src, 'a.test.mjs'), 'weakened\n');
  assert.notEqual(v.holdoutNow('demo').version, now.version);
  fs.rmSync(src, { recursive: true });
  assert.equal(v.holdoutNow('demo'), null, 'the source can no longer be read');
});

test('owner.mjs hands out the same functions', () => {
  for (const name of ['hashOf', 'Changed', 'versions', 'checkHoldoutSource', 'holdoutFiles', 'holdoutNow']) assert.equal(owner[name], v[name], name);
});

// Every local module reachable from `entry`, following import, export-from and import('…').
function reaches(entry) {
  const seen = new Set();
  const walk = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^\s*(?:(?:import|export)\s[^'";]*?\bfrom\s*|import\s*)['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]/gm)) walk(path.resolve(path.dirname(file), m[1] || m[2]));
  };
  walk(path.join(LIB, entry));
  return [...seen].map(f => path.relative(LIB, f).replace(/\\/g, '/'));
}

test('versions.mjs never reaches owner.mjs, dashboard.mjs or runner.mjs', () => {
  const forbidden = ['owner.mjs', 'dashboard.mjs', 'runner.mjs'];
  const graph = reaches('versions.mjs');
  assert.ok(graph.includes('card.mjs') && graph.includes('home.mjs'), 'the walk follows imports');
  assert.ok(reaches('dashboard.mjs').includes('runner.mjs'), 'and would see a forbidden one');
  assert.deepEqual(graph.filter(f => forbidden.includes(f)), []);
});

// ---------- what was on screen is what is approved (round 10, piece 2) ----------
// For each thing the owner sees that the version used to leave out: draw the Inbox item, change that thing, and the
// press made with the drawn version is refused and changes nothing; drawn again and unchanged, it goes through. The
// item comes from the queue and the press goes through the server, so the two must work out the same version.
const { paths, writeJson, readJson, config } = await import('../lib/home.mjs');
const decisions = await import('../lib/decisions.mjs');
const asks = await import('../lib/asks.mjs');
const checklist = await import('../lib/checklist.mjs');
const metrics = await import('../lib/metrics.mjs');
const inbox = await import('../lib/inbox.mjs');
const auditor = await import('../lib/auditor.mjs');
const gitx = await import('../lib/git.mjs');
const dashboard = await import('../lib/dashboard.mjs');
const { freePair, started } = await import('./free-pair.mjs');

const A = 'seen';
const repo = path.join(root, 'seen-repo');
const PIC = path.join(root, 'shot.png');
let server, base, cookie;
const inRepo = (...f) => path.join(repo, 'atelier', ...f);
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const commit = (rel, text) => { write(path.join(repo, rel), text); gitx.must(repo, 'add', '--', rel); gitx.must(repo, 'commit', '-q', '-m', rel); };
const item = (kind, id, tweak = s => s) => {
  const x = inbox.queueFor(tweak(metrics.status(A))).find(q => q.kind === kind && (id === undefined || q.id === id));
  assert.ok(x, `no ${kind} item in the Inbox`);
  return x;
};
// A new connection every time: this process is the server too, and building the queue blocks it. Past the server's
// keep-alive (about 6 s on a loaded PC) a reused connection is closed under the next request (ECONNRESET).
async function act(body) {
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie, connection: 'close' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const refused = async body => { const r = await act(body); assert.equal(r.status, 409, JSON.stringify(r.body)); assert.match(r.body.code, /changed|gone/); };
const goes = async body => { const r = await act(body); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
// Same name, same size, a later time: what a retaken picture looks like at its most alike.
const swap = file => { const at = new Date(fs.statSync(file).mtimeMs + 5000); fs.writeFileSync(file, fs.readFileSync(file).reverse()); fs.utimesSync(file, at, at); };
const BODY = 'What this is about, why it needs you and what happens once you answer, in enough words to pass the rule.';

test('server for the screen tests', async () => {
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Versions test';
  for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  commit('atelier/BRIEF.md', '# Brief\nThe first wording.\n');
  fs.writeFileSync(PIC, 'picture-bytes');
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { ...readJson(paths.repos, {}), [A]: repo });
  project.init(A);
  const log = console.log; console.log = () => {};
  for (;;) {
    const port = await freePair();
    base = `http://127.0.0.1:${port}`;
    server = dashboard.serve({ port, tailscale: false });
    try { await started(server); break; } catch { /* the port went meanwhile */ }
  }
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^atelier_session=/);
});
after(async () => { server?.closeAllConnections?.(); await new Promise(r => server ? server.close(r) : r()); });

test('an outcome to judge: its proof notes, and a picture swapped under the same name', async () => {
  const c = decisions.addCriterion(A, { statement: 'It works on the phone', kind: 'owner', verify: 'try it', serves: 'the charter', level: 'owner' });
  decisions.setStatus(A, c.id, 'awaiting-owner', 'lead');
  cards.save({ meta: { id: 'pr1', title: 'Build it', status: 'done', project: A, role: 'builder', criteria: c.id, iterations: '3' }, body: 'x' });
  const ev = path.join(paths.runs, 'pr1', 'evidence');
  write(path.join(ev, 'EVIDENCE.md'), '# Proof\n\nIt opens on the phone.\n');
  fs.copyFileSync(PIC, path.join(ev, 'shot.png'));
  const press = x => ({ action: 'criterion', project: A, id: c.id, verb: 'accept', version: x.version });
  const status = () => decisions.findCriterion(decisions.loadCriteria(A), c.id).status;

  let drawn = item('owner-criterion', c.id);
  assert.equal(drawn.proof.files[0].name, 'shot.png');
  write(path.join(ev, 'EVIDENCE.md'), '# Proof\n\nIt no longer opens.\n');
  await refused(press(drawn));

  drawn = item('owner-criterion', c.id);
  const stamp = drawn.proof.files[0].stamp;
  swap(path.join(ev, 'shot.png'));
  await refused(press(drawn));
  assert.equal(status(), 'awaiting-owner');

  drawn = item('owner-criterion', c.id);
  assert.notEqual(drawn.proof.files[0].stamp, stamp, 'the page gets a new address for the picture');
  await goes(press(drawn));
  assert.equal(status(), 'accepted');
});

test('a finding: how costly it would be to change later', async () => {
  const file = path.join(auditor.auditDir(A), 'findings.json');
  writeJson(file, [{ id: 'F-1', status: 'open', headline: 'A thing is off', severity: 'medium', reversibility: 'easy' }]);
  const press = x => ({ action: 'finding', project: A, id: 'F-1', verdict: 'dismiss', version: x.version });
  let drawn = item('finding', 'F-1');
  writeJson(file, [{ ...auditor.loadFindings(A)[0], reversibility: 'hard' }]);
  await refused(press(drawn));
  assert.equal(auditor.loadFindings(A)[0].status, 'open');
  drawn = item('finding', 'F-1');
  await goes(press(drawn));
  assert.notEqual(auditor.loadFindings(A)[0].status, 'open');
});

test('a gate on documents already on main: the document changed', async () => {
  const p = project.load(A); p.gates.brief = { status: 'requested', at: new Date().toISOString(), summary: 'Read the brief' }; project.save(p);
  const press = x => ({ action: 'gate-approve', project: A, phase: 'brief', quote: 'yes', version: x.version });
  let drawn = item('gate', undefined);
  assert.match(drawn.review.doc, /first wording/);
  commit('atelier/BRIEF.md', '# Brief\nRewritten after you looked.\n');
  await refused(press(drawn));
  assert.equal(project.load(A).gates.brief.status, 'requested');
  // The review is kept until the branch moves; draw until it shows the new document, as the page would.
  for (const end = Date.now() + 70_000; Date.now() < end && !/Rewritten/.test((drawn = item('gate', undefined)).review.doc);) await new Promise(r => setTimeout(r, 500));
  assert.match(drawn.review.doc, /Rewritten/);
  await goes(press(drawn));
  assert.equal(project.load(A).gates.brief.status, 'approved');
});

test('a commit landing while a gate is being read: its words and its version are still from one commit', t => {
  const p = project.load(A); p.gates.contracts = { status: 'requested', at: new Date().toISOString(), summary: 'Read the contracts' }; project.save(p);
  const doc = 'atelier/contracts/README.md';
  commit(doc, 'The words on screen.\n');
  const drawn = inbox.gateNow(A, 'contracts').version; // of the words as they stand before the read
  const real = childProcess.spawnSync;
  let landed = false;
  t.mock.method(childProcess, 'spawnSync', (cmd, args, opts) => {
    const out = real(cmd, args, opts);
    if (!landed && args[0] === 'show' && args[1].endsWith(`:${doc}`)) { landed = true; commit(doc, 'Written while it was read.\n'); }
    return out;
  });
  syncBuiltinESMExports();
  let review;
  try { review = inbox.reviewFor(A, 'contracts'); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.ok(landed, 'the commit landed during the read');
  assert.equal(review.doc, 'The words on screen.\n');
  assert.equal(v.versions.gate(project.load(A).gates.contracts, null, review.docs), drawn, 'the version is of the words read');
});

test('a plan: the default budget it shows, and the words of the outcomes it names', async () => {
  const c = decisions.addCriterion(A, { statement: 'The page is fast', kind: 'review', verify: '', serves: 'the charter', level: 'team' });
  const plan = id => cards.save({ meta: { id, title: 'Make it fast', status: 'planned', project: A, role: 'builder', criteria: c.id, iterations: '3' }, body: 'Make it fast.' });
  writeJson(paths.config, { ...readJson(paths.config, {}), maxParallel: 0 }); // approved, but the scheduler has no room to start it
  plan('pn1');
  const press = x => ({ action: 'plan-approve', id: x.id, version: x.version });
  const status = () => cards.load('pn1').meta.status;

  let drawn = item('plan', 'pn1');
  const p = project.load(A); p.budget = { ...p.budget, task: drawn.budgetLimit + 5 }; project.save(p);
  await refused(press(drawn));

  drawn = item('plan', 'pn1');
  const data = decisions.loadCriteria(A); data.criteria.find(x => x.id === c.id).statement = 'The page is fast enough'; decisions.saveCriteria(A, data);
  await refused(press(drawn));
  assert.equal(status(), 'planned');

  drawn = item('plan', 'pn1');
  await goes(press(drawn));
  assert.equal(status(), 'queued');
});

test('a change to who does what: the role it names', async () => {
  const c = project.recordRunChange(A, 'role', 'src/**', 'src/**, test/**', { role: 'lead', label: 'the lead' }, { role: 'builder', phrase: 'changed which files the builder may change' });
  const file = path.join(project.PROJECTS, A, 'run-changes.json');
  const press = x => ({ action: 'run-change-seen', project: A, id: c.id, version: x.version });
  const seen = () => !!project.runChanges(A).find(x => x.id === c.id).seen;
  let drawn = item('run-change', c.id);
  const stored = readJson(file); stored.changes.find(x => x.id === c.id).role = 'designer'; writeJson(file, stored);
  await refused(press(drawn));
  assert.equal(seen(), false);
  drawn = item('run-change', c.id);
  await goes(press(drawn));
  assert.equal(seen(), true);
});

test('looser gating on offer: the value it would change to, and whether it is still offered', async () => {
  const p = project.load(A); p.approvals = 50; p.approvalsAtDialChange = 0; p.overrules = []; project.save(p);
  let drawn = item('dial', undefined);
  const press = (x, value = x.to) => ({ action: 'dial', project: A, dial: x.dial, value, version: x.version });
  const now = () => project.load(A).trust;
  const before = now();
  await refused(press(drawn, 'something-else'));
  // The offer is withdrawn (a serious finding opens) before the press.
  const file = path.join(auditor.auditDir(A), 'findings.json');
  writeJson(file, [{ id: 'F-2', status: 'open', headline: 'Serious', severity: 'high' }]);
  await refused(press(drawn));
  assert.equal(now(), before);
  writeJson(file, []);
  drawn = item('dial', undefined);
  await goes(press(drawn));
  assert.equal(now(), drawn.to);
});

test('today’s budget used up: the limit it offers', async () => {
  const over = s => ({ ...s, budget: { ...s.budget, today: { ...s.budget.today, over: true } } });
  let drawn = item('budget', undefined, over);
  const press = (x, value = x.to) => ({ action: 'dial', project: A, dial: 'budgetDay', value, version: x.version });
  const day = () => project.dials(project.load(A)).budget.day;
  await refused(press(drawn, String(Number(drawn.to) + 100)));
  const p = project.load(A); p.budget = { ...p.budget, day: day() + 7 }; project.save(p);
  await refused(press(drawn));
  drawn = item('budget', undefined, over);
  await goes(press(drawn));
  assert.equal(day(), Number(drawn.to));
});

test('a message from the lead: an attached picture swapped under the same name', async () => {
  const a = asks.ask(A, { kind: 'feedback', title: 'Look at this', todo: 'Say what you think', body: BODY, attach: [`${PIC}=The screen`] });
  const press = x => ({ action: 'ask-answer', project: A, id: a.id, verdict: 'answer', text: 'fine', version: x.version });
  const stored = () => asks.all(A).find(x => x.id === a.id).status;
  inbox.setViews({ port: () => 1, sign: () => 'sig' });
  let drawn = item('ask', a.id);
  const url = drawn.ask.files[0].url;
  swap(path.join(asks.filesDir(A, a.id), drawn.ask.files[0].name));
  await refused(press(drawn));
  assert.equal(stored(), 'open');
  drawn = item('ask', a.id);
  assert.notEqual(drawn.ask.files[0].url, url, 'the page gets a new address for the picture');
  await goes(press(drawn));
  assert.equal(stored(), 'answered');
});

test('a checklist line to judge: its proof picture swapped under the same name', async () => {
  const r = checklist.propose(A, { goal: 'Try it', items: ['One thing'], cost: 40, noResearch: 'small' });
  checklist.decide(A, r.n, true, 'go');
  const id = checklist.current(A).items[0].id;
  checklist.ready(A, id, { how: 'open it', attach: [`${PIC}=It working`] });
  const press = x => ({ action: 'line-judge', project: A, id, verdict: 'accept', version: x.version });
  const stored = () => checklist.rounds(A).flatMap(x => x.items).find(x => x.id === id).status;
  let drawn = item('checklist-item', id);
  swap(path.join(checklist.filesDir(A, id), drawn.item.files[0].name));
  await refused(press(drawn));
  assert.equal(stored(), 'ready');
  drawn = item('checklist-item', id);
  await goes(press(drawn));
  assert.equal(stored(), 'accepted');
});

test('adopting the lead’s charter draft never overwrites a charter written meanwhile', async () => {
  write(inRepo('CHARTER-draft.md'), '# Charter (lead’s draft)\n\nWe make a small, careful thing for one person and keep it working.\n');
  const file = inRepo('CHARTER.md');
  const save = (x, more) => ({ action: 'charter-save', project: A, text: x.draft, version: x.version, ...more });
  let drawn = item('charter', undefined);
  write(file, '# Charter\nMine.\n'); // written after the page was drawn
  await refused(save(drawn, { base: drawn.base }));
  await refused(save(drawn)); // a page that says nothing about what it would replace
  assert.equal(fs.readFileSync(file, 'utf8'), '# Charter\nMine.\n');
  drawn = item('charter', undefined);
  const saved = await goes(save(drawn, { base: drawn.base }));
  assert.equal(saved.version, drawn.version, 'what was saved is what was on screen');
  await goes({ action: 'charter-approve', project: A, quote: 'yes', version: saved.version });
  assert.ok(project.load(A).charter);
});
