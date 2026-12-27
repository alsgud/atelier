// Agent mode (docs/agent-account-design.md sections 1, 2 and 6, step 2): with ATELIER_AGENT=1 the CLI writes drops
// into its run's out\ folder instead of owner files, waits for the owner side's receipt, and reads everything from
// the owner's read-only snapshot in view\ (never ~/.atelier\config.json).
// Covers: each drop command (request, msg, answer, ask, stop, cancel, close, resume) writes one drop of the right
// shape and nothing else, and lands through lib/ingest.mjs with the actor taken from the folder; every other "drop"
// row (gate and criteria requests, criteria, checklist, screen request, audit fixed, overrule, project changes, add,
// extend, approve, ask reply and withdraw) writes one drop of its shape, refusing another project, owner-only flags
// and bad input before sending (owner side stubbed until ingest accepts those kinds); a refusal reaches
// the agent as an error; a drop nobody ingests is reported as queued; owner-only and admin commands refuse with no
// drop and no write; read commands work from the view without writing to it; agent mode starts with no
// config.json present and takes settings from view\config.json; the view holds no secret file or field;
// assertOwner refuses agent code even inside asOwner.
// Runs the real CLI as a child process with an agent-side environment, and ingests owner side in this process, in
// a throwaway ATELIER_HOME.
//   node --test test/agent-mode.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-agentmode-'));
const HOME = path.join(root, 'home');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_AGENT;
const REPO = path.join(root, 'repo');
const AGENT_ROOT = path.join(root, 'agent');
const VIEW = path.join(AGENT_ROOT, 'view');
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(PKG, 'bin', 'atelier.mjs');
const SECRET = 'TOPSECRET-agentmode-9931';

fs.mkdirSync(REPO, { recursive: true });
fs.mkdirSync(path.join(HOME, 'board'), { recursive: true });
fs.writeFileSync(path.join(HOME, 'repos.json'), JSON.stringify({ alpha: REPO, beta: REPO }));
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ perProject: 5, agentRoot: AGENT_ROOT, telegramToken: SECRET, defaults: { base: 'main' } }));
const ingest = await import('../lib/ingest.mjs');
const view = await import('../lib/view.mjs');
const cards = await import('../lib/card.mjs');
const project = await import('../lib/project.mjs');
const messages = await import('../lib/messages.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

for (const alias of ['alpha', 'beta']) project.save({ ...project.init(alias), base: 'main' });
const task = (id, alias, role, extra = {}) => cards.save({ meta: { id, title: `${role} work`, status: 'running', project: alias, role, repo: REPO, base: 'main', iteration: 1, created: new Date().toISOString(), ...extra }, body: '' });
task('abcd', 'alpha', 'backend');
task('wxyz', 'alpha', 'frontend');
task('pqrs', 'alpha', 'frontend', { status: 'paused' });
task('efgh', 'beta', 'backend');

// Owner secrets the view must never carry.
fs.writeFileSync(path.join(HOME, 'dashboard-token'), SECRET);
fs.writeFileSync(path.join(HOME, 'sessions.json'), JSON.stringify({ s: SECRET }));
fs.writeFileSync(path.join(HOME, 'passkeys.json'), JSON.stringify({ k: SECRET }));
fs.writeFileSync(path.join(HOME, 'owner-signatures.jsonl'), JSON.stringify({ sig: SECRET }) + '\n');
fs.mkdirSync(path.join(HOME, 'projects', 'alpha', 'holdout'), { recursive: true });
fs.writeFileSync(path.join(HOME, 'projects', 'alpha', 'env.json'), JSON.stringify({ API_KEY: SECRET }));
fs.writeFileSync(path.join(HOME, 'projects', 'alpha', 'holdout', 'hidden.test.mjs'), `// ${SECRET}`);
fs.writeFileSync(path.join(HOME, 'projects', 'alpha', 'lead-transcript.txt'), SECRET);
{ const p = project.load('alpha'); p.holdoutRequest = { from: `C:\\${SECRET}`, command: 'node --test', files: [{ name: `${SECRET}.test.mjs`, sha: 'x' }] }; project.save(p); }

view.publish(VIEW);
for (const id of ['abcd', 'wxyz', 'lead-alpha']) fs.mkdirSync(path.join(AGENT_ROOT, 'runs', id), { recursive: true });

// Every file and folder under dir, with a hash of each file: what "nothing was written" is checked against.
function tree(dir) {
  const out = {};
  const walk = rel => {
    let list = [];
    try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) { out[r + '/'] = 'dir'; walk(r); } else out[r] = crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, r))).digest('hex');
    }
  };
  walk('');
  return out;
}
const ls = d => { try { return fs.readdirSync(d); } catch { return []; } };

// Run the CLI as agent code: only the variables the bridge gives it (no owner ATELIER_HOME). While it runs, each
// drop that appears is read, the owner home is snapshotted (so a direct write by the CLI would show), and then it
// is ingested owner side as the runner would. ingest: false leaves drops waiting.
// stub: true stands in for owner-side handling that lib/ingest.mjs doesn't have yet (the LATER kinds and the card
// actions add, extend, approve): it answers each drop with an ok receipt and records nothing.
function agent(argv, { task: t = '', role = '', project: alias = '', agentRoot = AGENT_ROOT, ingest: doIngest = true, stub = false, checkout = '', cwd = checkout } = {}) {
  const env = {
    SystemRoot: process.env.SystemRoot || '', Path: process.env.PATH || process.env.Path || '', PATH: process.env.PATH || process.env.Path || '',
    ATELIER_AGENT: '1', ATELIER_HOME: agentRoot, ATELIER_VIEW: path.join(agentRoot, 'view'),
    ...(t && { ATELIER_TASK: t }), ...(role && { ATELIER_ROLE: role }), ...(alias && { ATELIER_PROJECT: alias }),
    ...(checkout && { ATELIER_ROOT: checkout }),
  };
  const ownerBefore = tree(HOME), viewBefore = tree(path.join(agentRoot, 'view'));
  return new Promise(resolve => {
    const child = spawn(process.execPath, [CLI, ...argv], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...(cwd && { cwd }) });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    const drops = [], seen = new Set();
    let ownerAtDrop = null;
    const poll = setInterval(() => {
      const runs = path.join(agentRoot, 'runs');
      for (const id of ls(runs)) {
        const names = ls(path.join(runs, id, 'out')).filter(n => !n.endsWith('.tmp') && !seen.has(`${id}/${n}`));
        if (!names.length) continue;
        for (const n of names) { seen.add(`${id}/${n}`); drops.push({ run: id, name: n, body: JSON.parse(fs.readFileSync(path.join(runs, id, 'out', n), 'utf8')) }); }
        ownerAtDrop ??= tree(HOME);
        if (stub) {
          fs.mkdirSync(path.join(runs, id, 'receipts'), { recursive: true });
          for (const n of names) { fs.writeFileSync(path.join(runs, id, 'receipts', n), JSON.stringify({ name: n, ok: true, reason: '', ref: 'R-9' })); fs.rmSync(path.join(runs, id, 'out', n)); }
        } else if (doIngest) ingest.ingestRun(path.join(runs, id));
      }
    }, 40);
    child.on('close', code => {
      clearInterval(poll);
      resolve({ code, out: out.trim(), err: err.trim(), drops, ownerBefore, ownerAtDrop, viewBefore, viewAfter: tree(path.join(agentRoot, 'view')) });
    });
  });
}
const specialist = argv => agent(argv, { task: 'abcd', role: 'backend', project: 'alpha' });
const lead = argv => agent(argv, { role: 'lead', project: 'alpha' });

// One drop, of this shape, and no direct write: the owner home is as it was until ingest ran, and the view untouched.
function oneDrop(r, run, body) {
  assert.equal(r.drops.length, 1, `exactly one drop (stdout: ${r.out} stderr: ${r.err})`);
  const { wrote, ...rest } = r.drops[0].body;
  assert.equal(r.drops[0].run, run);
  assert.ok(!Number.isNaN(Date.parse(wrote)), 'the drop says when it was written');
  assert.deepEqual(rest, { v: 1, ...body });
  assert.deepEqual(r.ownerAtDrop, r.ownerBefore, 'the CLI wrote nothing in the owner home');
  assert.deepEqual(r.viewAfter, r.viewBefore, 'the CLI wrote nothing in the view');
}

test('a specialist\'s request is a drop, and lands on the board with the actor from the folder', async () => {
  const r = await specialist(['request', '--to', 'lead', 'Need the inbox contract to say what an empty queue returns.']);
  assert.equal(r.code, 0, r.err);
  oneDrop(r, 'abcd', { kind: 'request', to: 'lead', text: 'Need the inbox contract to say what an empty queue returns.' });
  const id = /\(request (\w+)\)/.exec(r.out)?.[1];
  assert.ok(id, r.out);
  assert.match(r.out, /^Sent to the lead \(request \w+\)/);
  const m = cards.load(id).meta;
  assert.equal(m.requested_by, 'abcd');
  assert.equal(m.actor, 'backend (task abcd)');
  assert.equal(m.status, 'requested');
});

test('--from can\'t name another task in agent mode', async () => {
  const r = await specialist(['request', '--to', 'lead', '--from', 'wxyz', 'pretend I am wxyz']);
  assert.equal(r.code, 1);
  assert.match(r.err, /--from can't name another task/);
  assert.equal(r.drops.length, 0);
});

test('a message is a drop, and reaches its teammate labelled with the real sender', async () => {
  const r = await specialist(['msg', '--to', 'wxyz', '--type', 'discovery', 'The collision API returns world coordinates.']);
  assert.equal(r.code, 0, r.err);
  oneDrop(r, 'abcd', { kind: 'msg', to: 'wxyz', type: 'discovery', text: 'The collision API returns world coordinates.' });
  const m = messages.all('alpha').at(-1);
  assert.equal(m.text, 'The collision API returns world coordinates.');
  assert.equal(m.from, 'abcd');
  assert.equal(m.actor, 'backend (task abcd)');
  assert.match(r.out, /^Sent \S+ to wxyz/);
});

test('a specialist stops itself through a drop; stopping a teammate is refused and the reason reaches it', async () => {
  const mine = await specialist(['stop', 'abcd']);
  assert.equal(mine.code, 0, mine.err);
  oneDrop(mine, 'abcd', { kind: 'card', action: 'stop', task: 'abcd' });
  assert.equal(cards.load('abcd').meta.status, 'paused');
  assert.equal(cards.load('abcd').meta.reason, 'stopped by the backend itself');
  cards.update('abcd', { status: 'running', reason: '' });
  const theirs = await specialist(['stop', 'wxyz']);
  assert.equal(theirs.code, 1);
  assert.match(theirs.err, /Refused: a specialist can only stop or cancel its own task/);
  assert.equal(cards.load('wxyz').meta.status, 'running');
});

test('the lead\'s answer, close, resume and cancel are drops, labelled as the lead\'s', async () => {
  const a = await lead(['answer', 'wxyz', 'Use world coordinates throughout.']);
  assert.equal(a.code, 0, a.err);
  oneDrop(a, 'lead-alpha', { kind: 'answer', task: 'wxyz', text: 'Use world coordinates throughout.' });
  const saved = fs.readFileSync(path.join(ingest.ANSWERS, 'wxyz.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).at(-1);
  assert.equal(saved.from, 'lead');
  assert.equal(saved.actor, 'lead (alpha)');

  const res = await lead(['resume', 'pqrs']);
  assert.equal(res.code, 0, res.err);
  oneDrop(res, 'lead-alpha', { kind: 'card', action: 'resume', task: 'pqrs' });
  assert.equal(cards.load('pqrs').meta.status, 'queued');

  const cl = await lead(['close', 'pqrs', 'done by hand']);
  assert.equal(cl.code, 0, cl.err);
  oneDrop(cl, 'lead-alpha', { kind: 'card', action: 'close', task: 'pqrs', note: 'done by hand' });
  assert.equal(cards.load('pqrs').meta.status, 'done');

  const noWhy = await lead(['cancel', 'wxyz']);
  assert.equal(noWhy.code, 1);
  assert.match(noWhy.err, /Refused: say why/);
  const c = await lead(['cancel', 'wxyz', '--why', 'replanned', '--note', 'split differently']);
  assert.equal(c.code, 0, c.err);
  oneDrop(c, 'lead-alpha', { kind: 'card', action: 'cancel', task: 'wxyz', why: 'replanned', note: 'split differently' });
  assert.equal(cards.load('wxyz').meta.status, 'failed');
  assert.equal(cards.load('wxyz').meta.reason, 'cancelled by the lead (replanned): split differently');
  cards.update('wxyz', { status: 'running', reason: '' });
});

test('the lead\'s ask is a drop with its attachment named inside the run folder; --run and outside files are refused', async () => {
  const leadRun = path.join(AGENT_ROOT, 'runs', 'lead-alpha');
  fs.mkdirSync(path.join(leadRun, 'shots'), { recursive: true });
  fs.writeFileSync(path.join(leadRun, 'shots', 'inbox.png'), 'png bytes');
  const body = 'The new Inbox shows one decision at a time, with the thing to decide right there. It needs you because it changes the screen you use most. Once you approve, it goes to main tonight.';
  const r = await lead(['ask', 'alpha', 'approval', 'Ship the new inbox?', '--body', body, '--do', 'Approve or say what to change',
    '--options', 'Ship | Wait', '--attach', `${path.join(leadRun, 'shots', 'inbox.png')}=The inbox`]);
  assert.equal(r.code, 0, r.err);
  oneDrop(r, 'lead-alpha', { kind: 'ask', type: 'approval', title: 'Ship the new inbox?', body, todo: 'Approve or say what to change', options: ['Ship', 'Wait'], evidence: [`${path.join('shots', 'inbox.png')}=The inbox`] });
  const id = /^Sent (A-\d+)/.exec(r.out)?.[1];
  assert.ok(id, r.out);
  const stored = JSON.parse(fs.readFileSync(path.join(HOME, 'projects', 'alpha', 'asks.json'), 'utf8'));
  const it = (stored.asks || stored).find(x => x.id === id);
  assert.equal(it.title, 'Ship the new inbox?');
  assert.ok(!it.run, 'no command to run');
  assert.equal(it.author || it.actor, 'lead (alpha)');

  const run = await lead(['ask', 'alpha', 'approval', 'Run it', '--run', 'del C:\\x']);
  assert.equal(run.code, 1);
  assert.match(run.err, /only the owner can add a command/);
  assert.equal(run.drops.length, 0);

  const outside = await lead(['ask', 'alpha', 'question', 'Look', '--attach', path.join(HOME, 'dashboard-token')]);
  assert.equal(outside.code, 1);
  assert.match(outside.err, /attach files from your run folder/);
  assert.equal(outside.drops.length, 0);
});

// A lead may only edit atelier/** and ignore files, so its pictures are in its own checkout, not its run folder:
// the command copies them into the run folder and sends the copies.
const CHECKOUT = path.join(root, 'checkout');
const put = (rel, text) => {
  const file = path.join(CHECKOUT, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const fromCheckout = (argv, extra = {}) => agent(argv, { role: 'lead', project: 'alpha', checkout: CHECKOUT, ...extra });
const inRun = entry => fs.readFileSync(path.join(AGENT_ROOT, 'runs', 'lead-alpha', entry.split('=')[0]), 'utf8');
const storedAsk = id => {
  const stored = JSON.parse(fs.readFileSync(path.join(HOME, 'projects', 'alpha', 'asks.json'), 'utf8'));
  return (stored.asks || stored).find(x => x.id === id);
};
const ASK = ['ask', 'alpha', 'question', 'Which inbox reads better?', '--body', 'Two pictures of the Inbox from my checkout. I need you to say which reads better, because the designer starts on the one you pick.', '--do', 'Say which one'];

test('a lead attaches from its checkout with ask, say and checklist ready: the copy is sent, caption and extension kept', async () => {
  const shot = put('atelier/shots/from checkout.png', 'checkout picture');
  const copied = /^from-checkout[\\/][0-9a-f]{12}[\\/]from-checkout\.png=The inbox$/;

  const ask = await fromCheckout([...ASK, '--attach', `${shot}=The inbox`]);
  assert.equal(ask.code, 0, ask.err);
  const [entry] = ask.drops[0].body.evidence;
  assert.match(entry, copied);
  assert.equal(inRun(entry), 'checkout picture');
  const kept = storedAsk(/^Sent (A-\d+)/.exec(ask.out)[1]);
  assert.deepEqual([kept.files, kept.captions], [['from-checkout.png'], { 'from-checkout.png': 'The inbox' }], 'ingest took the picture');
  // Named relative to where the lead stands, at the checkout's top and below it.
  const say = await fromCheckout(['say', 'alpha', 'Here it is', '--attach', 'atelier/shots/from checkout.png=The inbox']);
  assert.equal(say.code, 0, say.err);
  assert.match(say.drops[0].body.evidence[0], copied);
  const below = await fromCheckout(['say', 'alpha', 'And again', '--attach', 'from checkout.png=The inbox'], { cwd: path.dirname(shot) });
  assert.equal(below.code, 0, below.err);
  assert.match(below.drops[0].body.evidence[0], copied);

  const ready = await fromCheckout(['checklist', 'alpha', 'ready', 'C-1', '--how', 'Open the Inbox', '--attach', 'atelier/shots/from checkout.png=The inbox'], { stub: true });
  assert.equal(ready.code, 0, ready.err);
  assert.match(ready.drops[0].body.evidence[0], copied);
  assert.equal(inRun(ready.drops[0].body.evidence[0]), 'checkout picture');
});

test('files with the same name from different folders do not overwrite each other', async () => {
  const leadRun = path.join(AGENT_ROOT, 'runs', 'lead-alpha');
  fs.mkdirSync(leadRun, { recursive: true });
  fs.writeFileSync(path.join(leadRun, 'same.png'), 'run folder');
  put('one/same.png', 'first');
  put('two/same.png', 'second');
  put('two/copy/same.png', 'first');
  // The run folder's own file is named relative to it and wins, even though the lead stands in the checkout.
  const r = await fromCheckout([...ASK, '--attach', 'one/same.png=A | two/same.png=B | same.png=C | two/copy/same.png=D']);
  assert.equal(r.code, 0, r.err);
  const sent = r.drops[0].body.evidence;
  assert.deepEqual(sent.map(inRun), ['first', 'second', 'run folder', 'first']);
  assert.equal(sent[2], 'same.png=C');
  assert.equal(new Set(sent.map(e => path.basename(e.split('=')[0]))).size, 4, 'ingest files them by name');
  assert.equal(storedAsk(/^Sent (A-\d+)/.exec(r.out)[1]).files.length, 4);

  // A later command with the same name leaves an earlier copy, which may still be queued, as it was.
  put('one/same.png', 'changed');
  const next = await fromCheckout(['say', 'alpha', 'Newer', '--attach', 'one/same.png']);
  assert.equal(next.code, 0, next.err);
  assert.equal(inRun(next.drops[0].body.evidence[0]), 'changed');
  assert.equal(inRun(sent[0]), 'first');
});

test('from the checkout, what leads outside, a folder and .git are refused, with nothing sent or copied', async () => {
  const outsideDir = path.join(root, 'outside');
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, 'secret.png'), SECRET);
  put('ok.png', 'fine');
  put('.git/shot.png', 'git');
  put('sub/.GIT/shot.png', 'git');
  fs.mkdirSync(path.join(CHECKOUT, 'folder.png'), { recursive: true });
  fs.symlinkSync(outsideDir, path.join(CHECKOUT, 'away'), 'junction');
  fs.linkSync(path.join(outsideDir, 'secret.png'), path.join(CHECKOUT, 'hard.png'));
  const leadRun = path.join(AGENT_ROOT, 'runs', 'lead-alpha');
  const before = tree(leadRun);
  const cases = [
    [path.join(outsideDir, 'secret.png'), /attach files from your run folder .* or your project checkout .*put .* in your checkout first/],
    ['../outside/secret.png', /put \.\.\/outside\/secret\.png in your checkout first/],
    [path.join(HOME, 'dashboard-token'), /attach files from your run folder/],
    ['away/secret.png', /link or junction.*Attach a plain file from your project checkout/],
    ['hard.png', /hard link.*Attach a plain file/],
    ['folder.png', /it is a folder.*Attach a plain file/],
    ['.git/shot.png', /under \.git.*Attach a plain file/],
    ['sub/.GIT/shot.png', /under \.git/],
  ];
  for (const [file, says] of cases) {
    // A good file named first: one refusal stops the lot, before any copy is made.
    const r = await fromCheckout(['say', 'alpha', 'Look', '--attach', `ok.png | ${file}`]);
    assert.equal(r.code, 1, `${file} refused (stdout: ${r.out})`);
    assert.match(r.err, says, file);
    assert.equal(r.drops.length, 0, `${file} wrote no drop`);
    assert.deepEqual(tree(leadRun), before, `${file}: nothing copied`);
  }
  // Tasks keep the run-folder rule, whatever their checkout holds.
  const elsewhere = await agent(['say', 'alpha', 'Look', '--attach', path.join(CHECKOUT, 'ok.png')], { task: 'abcd', role: 'backend', project: 'alpha', checkout: CHECKOUT });
  assert.equal(elsewhere.code, 1);
  assert.match(elsewhere.err, /attach files from your run folder \(.*\): copy /);
  assert.equal(elsewhere.drops.length, 0);
});

// Every other "drop" row of the design's section 1 table: one drop each, the shape the owner side gets
// (runs/fnuj/DECISIONS.md), and no direct write anywhere.
test('the rest of the drop rows: gates, criteria, checklist, screen, audit, overrule, project changes, cards and ask replies', async () => {
  const leadRun = path.join(AGENT_ROOT, 'runs', 'lead-alpha');
  fs.writeFileSync(path.join(leadRun, 'try.png'), 'png bytes');
  const cases = [
    [['gate', 'alpha', 'design', 'request', '--summary', 'The Inbox design, ready for you.'], { kind: 'gate-request', phase: 'design', action: 'request', summary: 'The Inbox design, ready for you.' }, /design gate requested/],
    [['gate', 'alpha', 'brief', 'reopen', '--quote', 'owner: reopen the brief'], { kind: 'gate-request', phase: 'brief', action: 'reopen', quote: 'owner: reopen the brief' }, /asked the owner to reopen brief/],
    [['criteria', 'alpha', 'add', 'The suite passes', '--kind', 'test', '--level', 'team', '--verify', 'node --test', '--serves', 'AC-25'], { kind: 'criteria', action: 'add', statement: 'The suite passes', type: 'test', level: 'team', verify: 'node --test', serves: 'AC-25' }, /^Added R-9/],
    [['criteria', 'alpha', 'retire', 'AC-3', '--note', 'superseded by AC-25'], { kind: 'criteria', action: 'retire', id: 'AC-3', note: 'superseded by AC-25' }, /AC-3 retired/],
    [['criteria', 'alpha', 'request'], { kind: 'criteria-request' }, /review the draft criteria/],
    [['checklist', 'alpha', 'propose', 'Inbox round', '--items', 'Inbox | Bell ', '--by', '2026-12-30', '--finish', '2027-01-31', '--cost', '40', '--no-research', 'known ground'],
      // A lead on old instructions still passes dates: rounds have none (R-31), so they aren't sent and it's told once.
      { kind: 'checklist', action: 'propose', goal: 'Inbox round', items: ['Inbox', 'Bell'], cost: 40, noResearch: 'known ground' }, /Rounds have no dates any more[^\n]*\nRound sent/],
    [['checklist', 'alpha', 'ready', 'C-1', '--how', 'Open the Inbox', '--attach', 'try.png=The Inbox'], { kind: 'checklist', action: 'ready', id: 'C-1', how: 'Open the Inbox', evidence: ['try.png=The Inbox'] }, /C-1 is in the owner's Inbox/],
    [['checklist', 'alpha', 'add', 'A bell', '--owner', 'add a bell'], { kind: 'checklist', action: 'add', text: 'A bell', owner: 'add a bell' }, /Added R-9/],
    [['checklist', 'alpha', 'move', 'C-2', '--owner', 'later'], { kind: 'checklist', action: 'move', id: 'C-2', owner: 'later' }, /C-2 moves/],
    [['checklist', 'alpha', 'drop', 'C-3', '--owner', 'never'], { kind: 'checklist', action: 'drop', id: 'C-3', owner: 'never' }, /C-3 is dropped for good/],
    [['checklist', 'alpha', 'withdraw'], { kind: 'checklist', action: 'withdraw' }, /Withdrew/],
    [['audit', 'alpha', 'fixed', 'F-2', '--note', 'escaped now'], { kind: 'audit-fixed', id: 'F-2', note: 'escaped now' }, /F-2 marked fixed/],
    [['overrule', 'alpha', 'two screens → one screen'], { kind: 'overrule', text: 'two screens → one screen' }, /Logged the overrule/],
    [['project', 'role', 'add', 'alpha', 'designer', '--owns', 'dashboard/**, docs/**'], { kind: 'project-change', change: 'role-add', role: 'designer', owns: ['dashboard/**', 'docs/**'] }, /applies once they accept it/],
    [['project', 'role', 'add', 'alpha', 'designer', '--owns', ''], { kind: 'project-change', change: 'role-add', role: 'designer', owns: [] }, /applies once they accept it/],
    [['project', 'role', 'remove', 'alpha', 'frontend'], { kind: 'project-change', change: 'role-remove', role: 'frontend' }, /roster change/],
    [['project', 'setup', 'alpha', 'npm', 'ci'], { kind: 'project-change', change: 'setup', command: 'npm ci' }, /setup change/],
    [['project', 'suite', 'alpha', 'node --test test/*.test.mjs'], { kind: 'project-change', change: 'suite', command: 'node --test test/*.test.mjs' }, /suite change/],
    [['project', 'runenv', 'alpha', 'STT_PRIORITY=normal', 'OLD='], { kind: 'project-change', change: 'runenv', env: { STT_PRIORITY: 'normal', OLD: '' } }, /runenv change/],
    [['add', 'alpha', 'Build the bell', '--check', 'node --test test/bell.test.mjs', '--role', 'frontend', '--for', 'C-2', '--criteria', 'AC-25', '--budget', '8', '--after', 'abcd'],
      { kind: 'card', action: 'add', title: 'Build the bell', check: 'node --test test/bell.test.mjs', role: 'frontend', for: 'C-2', criteria: 'AC-25', budget: 8, after: ['abcd'] }, /^added R-9: Build the bell \[alpha · frontend\]/],
    [['extend', 'wxyz', '--iterations', '3', '--budget', '5'], { kind: 'card', action: 'extend', task: 'wxyz', iterations: 3, budget: 5 }, /wxyz extended/],
    [['approve', 'pqrs', '--check', 'node --test', '--for', 'C-1'], { kind: 'card', action: 'approve', task: 'pqrs', check: 'node --test', for: 'C-1' }, /pqrs approved/],
    [['ask', 'alpha', 'reply', 'A-1', 'Try it on the phone', '--tell'], { kind: 'ask-reply', id: 'A-1', text: 'Try it on the phone', tell: true }, /replied on A-1/],
    [['ask', 'alpha', 'withdraw', 'A-2'], { kind: 'ask-withdraw', id: 'A-2' }, /withdrew A-2/],
  ];
  // One at a time: they share the lead's folder, and each run's drops are told apart by when they appear.
  for (const [argv, body, said] of cases) {
    const r = await agent(argv, { role: 'lead', project: 'alpha', stub: true });
    assert.equal(r.code, 0, `${argv.join(' ')}: ${r.err}`);
    oneDrop(r, 'lead-alpha', body);
    assert.match(r.out, said, argv.join(' '));
  }

  const screen = await agent(['screen', 'request', '--why', 'check the window opens', '--minutes', '5'], { task: 'abcd', role: 'backend', project: 'alpha', stub: true });
  assert.equal(screen.code, 0, screen.err);
  oneDrop(screen, 'abcd', { kind: 'screen-request', why: 'check the window opens', minutes: 5 });
  assert.match(screen.out, /Asked the owner \(R-9\)/);
});

test('drop commands refuse before sending: another project, owner-only flags, bad input', async () => {
  const cases = [
    [['overrule', 'beta', 'not mine'], /you work on alpha, so you can't change beta/],
    [['gate', 'beta', 'design', 'request', '--summary', 'x'], /you work on alpha/],
    [['add', 'beta', 'Sneak', '--check', 'true'], /you work on alpha/],
    [['add', 'alpha', 'Merge it', '--check', 'true', '--autonomy', 'merge'], /--autonomy is the owner's to set/],
    [['add', 'alpha', 'No check'], /every task needs --check/],
    [['gate', 'alpha', 'design', 'request'], /--summary is required/],
    [['extend', 'wxyz', '--budget', 'lots'], /--budget needs a number/],
    [['project', 'runenv', 'alpha', '1BAD=x'], /not a setting/],
    [['project', 'role', 'add', 'alpha', 'wizard'], /no role template "wizard"/],
    [['checklist', 'alpha', 'ready', 'C-1', '--attach', `${path.join(HOME, 'dashboard-token')}=key`], /attach files from your run folder/],
    [['screen', 'request'], /only a task agent asks for the screen/],
  ];
  const results = await Promise.all(cases.map(([argv]) => lead(argv)));
  results.forEach((r, i) => {
    const what = cases[i][0].join(' ');
    assert.equal(r.code, 1, `${what} refused (stdout: ${r.out})`);
    assert.match(r.err, cases[i][1], what);
    assert.doesNotMatch(r.err, /needs the owner/, `${what} is a drop command, refused for its input`);
    assert.equal(r.drops.length, 0, `${what} wrote no drop`);
  });
});

test('a drop nobody ingests is reported as queued, not lost', async () => {
  const r = await agent(['request', '--to', 'lead', 'Anyone there?'], { task: 'abcd', role: 'backend', project: 'alpha', ingest: false });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'Queued; it reaches the board within a minute.');
  assert.equal(r.drops.length, 1);
  assert.ok(fs.existsSync(path.join(AGENT_ROOT, 'runs', 'abcd', 'out', r.drops[0].name)), 'the drop waits in out\\');
  ingest.ingestRun(path.join(AGENT_ROOT, 'runs', 'abcd'));
});

test('owner-only and admin commands refuse in agent mode, with no drop and no write', async () => {
  const cmds = [
    ['gate', 'alpha', 'brief', 'approve', '--quote', 'yes'], ['gate', 'alpha', 'brief', 'skip', '--quote', 'yes'],
    ['charter', 'alpha', 'approve', '--quote', 'ok'], ['criteria', 'alpha', 'approve', 'AC-1'], ['criteria', 'alpha', 'accept', 'AC-1'],
    ['ruling', 'alpha', 'add', 'Agents may merge'], ['holdout', 'alpha', 'set', REPO, '--command', 'node --test'],
    ['repo', 'add', 'evil', REPO], ['tick'], ['run', 'abcd'], ['init'], ['dashboard'], ['open'], ['foreman'], ['service', 'install'],
    ['app', 'install'], ['limits', 'on'], ['tidy'], ['land', 'abcd'], ['clean', 'abcd'], ['sync'], ['new', 'evil'],
    ['project', 'init', 'gamma'], ['project', 'trust', 'alpha', 'loose'], ['project', 'autonomy', 'alpha', 'merge'],
    ['audit', 'alpha', 'run'], ['audit', 'alpha', 'confirm', 'F-1'], ['screen', 'allow', 'S-1'], ['screen', 'decline', 'S-1'], ['events', '--mark'], ['view'],
    ['criteria', 'alpha', 'reject', 'AC-1'], ['project', 'model', 'alpha', 'opus'], ['project', 'base', 'alpha', 'v2'], ['project', 'guard', 'alpha', 'live', 'x'],
    ['project', 'env', 'alpha', 'import', REPO], ['project', 'parallel', 'alpha', '9'], ['project', 'role', 'promote', 'alpha', 'backend'], ['ruling', 'alpha', 'list'], ['constructor'],
  ];
  const results = await Promise.all(cmds.map(argv => lead(argv)));
  results.forEach((r, i) => {
    const what = cmds[i].join(' ');
    assert.equal(r.code, 1, `${what} refused (stdout: ${r.out})`);
    assert.match(r.err, /needs the owner/, what);
    assert.equal(r.drops.length, 0, `${what} wrote no drop`);
    assert.deepEqual(r.viewAfter, r.viewBefore, `${what} wrote nothing in the view`);
  });
  const owner = tree(HOME);
  assert.ok(!owner['projects/gamma.json'] && !fs.existsSync(path.join(HOME, 'projects', 'alpha', 'charter')), 'nothing owner-side changed');
  assert.equal(project.load('alpha').gates.brief, null);
  assert.equal(JSON.parse(fs.readFileSync(path.join(HOME, 'repos.json'), 'utf8')).evil, undefined);
});

test('read commands work from the view and write nothing there', async () => {
  view.publish(VIEW);
  const reads = [['list'], ['board', 'alpha'], ['show', 'abcd'], ['messages', 'alpha'], ['criteria', 'alpha', 'list'], ['checklist', 'alpha'], ['project', 'status', 'alpha'], ['limits'], ['roles'], ['asks', 'alpha'], ['digest']];
  const results = await Promise.all(reads.map(argv => specialist(argv)));
  results.forEach((r, i) => {
    const what = reads[i].join(' ');
    assert.equal(r.code, 0, `${what}: ${r.err}`);
    assert.equal(r.drops.length, 0, `${what} wrote no drop`);
    assert.deepEqual(r.viewAfter, r.viewBefore, `${what} wrote nothing in the view`);
  });
  assert.match(results[0].out, /abcd/);
  assert.match(results[3].out, /world coordinates/, 'messages come from the view');
});

test('agent mode starts with no config.json present, and makes none', async () => {
  const bare = path.join(root, 'bare');
  fs.mkdirSync(path.join(bare, 'runs', 'abcd'), { recursive: true });
  const l = await agent(['list'], { task: 'abcd', role: 'backend', project: 'alpha', agentRoot: bare });
  assert.equal(l.code, 0, l.err);
  assert.equal(l.out, 'board is empty');
  const r = await agent(['request', '--to', 'lead', 'Started with nothing'], { task: 'abcd', role: 'backend', project: 'alpha', agentRoot: bare });
  assert.equal(r.code, 0, r.err);
  oneDrop(r, 'abcd', { kind: 'request', to: 'lead', text: 'Started with nothing' });
  const made = Object.keys(tree(bare));
  assert.ok(!made.some(f => /config\.json$/.test(f)), `no config.json made (${made.join(', ')})`);
  assert.deepEqual(made.filter(f => !/^runs\/abcd\/(out|receipts)\/./.test(f)).sort(), ['runs/', 'runs/abcd/', 'runs/abcd/out/', 'runs/abcd/receipts/'].sort(), 'only the drop and its receipt were written');
});

test('settings come from view\\config.json, never the owner\'s config.json', async () => {
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(PKG, 'lib', 'home.mjs')).href)}).then(h => console.log(JSON.stringify({ per: h.config().perProject, file: h.paths.config, home: h.HOME, token: h.config().telegramToken ?? null, noTick: process.env.ATELIER_NO_TICK })))`;
  const out = await new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', probe], { env: { SystemRoot: process.env.SystemRoot || '', ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: VIEW }, windowsHide: true });
    let s = ''; child.stdout.on('data', d => { s += d; }); child.on('close', () => resolve(s));
  });
  const got = JSON.parse(out);
  assert.equal(got.per, 5, 'the owner\'s setting, published into the view');
  assert.equal(got.file, path.join(VIEW, 'config.json'));
  assert.equal(got.home, VIEW);
  assert.equal(got.token, null, 'a setting outside the allowlist never reaches the agent');
  assert.equal(got.noTick, '1');
});

test('the view holds the board, projects and messages but no secret file or field, and drops what is gone', () => {
  view.publish(VIEW);
  const files = tree(VIEW);
  for (const f of ['config.json', 'repos.json', 'board/abcd.md', 'projects/alpha.json', 'projects/alpha/messages.jsonl']) assert.ok(files[f], `${f} is in the view`);
  for (const f of Object.keys(files)) {
    assert.ok(!/dashboard-token|sessions|passkeys|owner-signatures|env\.json|holdout|lead-transcript|ingested|answers/.test(f), `${f} must not be in the view`);
    if (files[f] !== 'dir') assert.ok(!fs.readFileSync(path.join(VIEW, f), 'utf8').includes(SECRET), `${f} carries no secret`);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(VIEW, 'projects', 'alpha.json'), 'utf8')).holdoutRequest, undefined);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(VIEW, 'config.json'), 'utf8'))).sort(), ['agentRoot', 'defaults', 'perProject']);
  fs.rmSync(path.join(HOME, 'board', 'efgh.md'));
  const r = view.publish(VIEW);
  assert.ok(r.removed >= 1);
  assert.ok(!fs.existsSync(path.join(VIEW, 'board', 'efgh.md')), 'a card gone from the board is gone from the view');
  assert.throws(() => view.publish(HOME), /can't be ~\/\.atelier/);
});

test('assertOwner refuses agent code even inside asOwner, and caller() never says owner', async () => {
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(PKG, 'lib', 'owner.mjs')).href)}).then(o => {
    let a = '', b = '';
    try { o.asOwner(() => o.assertOwner('gate brief approve')); a = 'allowed'; } catch (e) { a = e.message; }
    try { o.assertOwner('charter approve'); b = 'allowed'; } catch (e) { b = e.message; }
    console.log(JSON.stringify({ a, b, who: o.asOwner(() => o.caller().role) }));
  })`;
  const out = await new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', probe], { env: { SystemRoot: process.env.SystemRoot || '', ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: VIEW }, windowsHide: true });
    let s = '', e = ''; child.stdout.on('data', d => { s += d; }); child.stderr.on('data', d => { e += d; }); child.on('close', () => resolve(s || e));
  });
  const got = JSON.parse(out);
  assert.match(got.a, /needs the owner/);
  assert.match(got.b, /needs the owner/);
  assert.notEqual(got.who, 'owner');
});

// ---- checks run as the agent (huem) ----
// The runner's checks run through agentgit.runAsAgent, so they used to inherit agent mode, and lib/home.mjs then
// ignored every test's own throwaway ATELIER_HOME for the read-only view: Atelier's own suite failed as the agent.
// A check gets no agent mode; an agent session (runAsAgent without check) still does.
const CHECK_PROBE = path.join(root, 'probe', 'home.test.mjs');
fs.mkdirSync(path.dirname(CHECK_PROBE), { recursive: true });
fs.mkdirSync(path.join(AGENT_ROOT, 'home', 'temp'), { recursive: true });
fs.writeFileSync(CHECK_PROBE, `import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const own = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-home-'));
process.env.ATELIER_HOME = own;
const h = await import(${JSON.stringify(pathToFileURL(path.join(PKG, 'lib', 'home.mjs')).href)});
test('a test gets its own ATELIER_HOME', () => {
  try {
    assert.equal(h.HOME, own, 'HOME is ' + h.HOME);
    assert.equal(h.AGENT, false);
    h.ensureHome();
    assert.ok(fs.existsSync(path.join(own, 'config.json')), 'writes land in the test home');
    assert.equal(process.env.ATELIER_NO_TICK, '1');
  } finally { fs.rmSync(own, { recursive: true, force: true }); }
});
`);
const probeCmd = `"${process.execPath}" --test "${CHECK_PROBE}"`;

test('a check run as the agent uses the test\'s own ATELIER_HOME; an agent session stays in agent mode', async () => {
  const before = tree(VIEW);
  process.env.ATELIER_AGENT_CLONES = '1';
  try {
    const runner = await import('../lib/runner.mjs');
    const agentgit = await import('../lib/agentgit.mjs');
    const check = runner.runCheck(probeCmd, root, 2);
    assert.ok(check.ok, `the check passes through runAsAgent:\n${check.tail}`);
    const session = agentgit.runAsAgent(probeCmd, [], { shell: true, cwd: root, timeout: 120_000 });
    assert.notEqual(session.status, 0, 'without check, it is an agent session: agent mode, HOME is the view');
    assert.match(`${session.stdout}${session.stderr}`, new RegExp(`HOME is ${VIEW.replace(/[\\.]/g, '\\$&')}`));
    const env = agentgit.checkEnv({ ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: VIEW, ATELIER_TASK: 't' });
    assert.deepEqual(env, { ATELIER_TASK: 't', ATELIER_NO_TICK: '1' });
  } finally { delete process.env.ATELIER_AGENT_CLONES; }
  assert.deepEqual(tree(VIEW), before, 'nothing was written to the view');
});

test('through the bridge, a check gets no agent mode', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const agentgit = await import('../lib/agentgit.mjs');
  const r = agentgit.runAsAgent(probeCmd, [], { shell: true, check: true, self: true, cwd: root, timeout: 120_000 });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});
