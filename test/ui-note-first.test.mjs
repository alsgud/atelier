// A note stops the command (C-68), and rounds without dates (C-69, ruling R-31). On 25 Dec 2026 the owner twice pressed
// Approve on an item that runs a command, with a note beginning "no ...", and it ran. Now the page asks Run it or Don't
// run it, and the server refuses an approval with a note unless the page says the owner confirmed it. Here: the server
// rule on a real dashboard with a made-up project, whose command only writes a file in this test's own folder; the
// page's own decide() from dashboard/app.js; the round card; and the CSS slip that laid the task page's answer box
// over the last suggested answer. A throwaway ATELIER_HOME; this process holds the scheduler's lock.
//   node --test test/ui-note-first.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-note-first-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Note test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const asks = await import('../lib/asks.mjs');
const owner = await import('../lib/owner.mjs');
const passkeys = await import('../lib/passkeys.mjs');
const gitx = await import('../lib/git.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'madeup';
const BODY = 'A body long enough to pass the rule that every item explains itself to the owner in full, standing alone.';
const repo = path.join(root, 'repo');
let server, base, cookie, made = 0;
const act = async body => {
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const now = id => asks.all(ALIAS).find(a => a.id === id);
const answer = (id, more) => act({ action: 'ask-answer', project: ALIAS, id, verdict: 'approve', version: owner.versions.ask(now(id)), ...more });
const until = async (what, ok) => { for (const end = Date.now() + 60_000; !ok();) { if (Date.now() > end) assert.fail(`never happened: ${what}`); await new Promise(r => setTimeout(r, 100)); } };
// An item whose command writes one file, in this test's folder only.
function command() {
  const file = path.join(root, `ran-${++made}.txt`).replace(/\\/g, '/');
  const a = asks.ask(ALIAS, { kind: 'approval', title: `Write file ${made}`, todo: 'Approve it', body: BODY, separate: true, run: { command: `node -e "require('fs').writeFileSync(process.argv[1],'ran')" "${file}"` } });
  return { id: a.id, ran: () => fs.existsSync(file) };
}
const refused = r => {
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'note-first');
  assert.match(r.body.error, /nothing has started/);
};
const untouched = a => { assert.equal(now(a.id).status, 'open'); assert.equal(now(a.id).run.state, 'waiting'); assert.deepEqual(now(a.id).thread, []); assert.ok(!a.ran()); };

before(async () => {
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  gitx.must(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  fs.mkdirSync(paths.board, { recursive: true });
  fs.mkdirSync(paths.runs, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
  fs.writeFileSync(paths.tickLock, String(process.pid));
  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000;
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  server?.closeAllConnections?.();
  await new Promise(r => server ? server.close(r) : r());
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- the server's rule ----------
test('approving a command with a note runs nothing until the owner confirms it', async () => {
  const a = command();
  refused(await answer(a.id, { text: 'no, wait until tonight' }));
  refused(await answer(a.id, { text: '  no  ' }));
  refused(await act({ action: 'ask-answer', project: ALIAS, id: a.id.toLowerCase(), verdict: 'approve', text: 'no' })); // an old page: no version, any spelling
  for (const confirmed of ['true', 1, false, null]) refused(await answer(a.id, { text: 'no', confirmed })); // only a real yes
  untouched(a);
  const r = await answer(a.id, { text: 'no hurry, but go on', confirmed: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await until('the confirmed command ran', a.ran);
  await until('its result was kept', () => now(a.id).run.state !== 'running');
  assert.ok(now(a.id).thread.some(t => t.from === 'owner' && t.text === 'no hurry, but go on'), 'the lead gets the note');
});

test('Don’t run it is Not yet with the note, and never runs', async () => {
  const a = command();
  const r = await answer(a.id, { verdict: 'decline', text: 'no, not today' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(now(a.id).answer.verdict, 'decline');
  assert.equal(now(a.id).answer.text, 'no, not today');
  assert.equal(now(a.id).run.state, 'not-run');
  assert.ok(!a.ran());
});

test('with no note, or only spaces, approving works as before', async () => {
  for (const text of ['', '   ', undefined]) {
    const a = command();
    const r = await answer(a.id, { text });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await until('the command ran', a.ran);
    await until('its result was kept', () => now(a.id).run.state !== 'running');
  }
});

test('confirming does not skip the version check', async () => {
  const a = command();
  for (const confirmed of [true, undefined]) {
    const r = await answer(a.id, { text: 'no', confirmed, version: 'older' });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'changed');
  }
  const bare = await answer(a.id, { text: 'no', confirmed: true, version: undefined });
  assert.notEqual(bare.status, 200, 'a command still needs the version that was read');
  untouched(a);
});

test('plans approved with a note don’t start either, until confirmed', async () => {
  for (const id of ['pa', 'pb']) cards.save({ meta: { id, title: `Plan ${id}`, status: 'planned', project: ALIAS, role: 'builder', iterations: '4' }, body: 'Made up.' });
  const a = asks.ask(ALIAS, { kind: 'approval', title: 'Two plans', todo: 'Approve these 2 plans', body: BODY, plans: ['pa', 'pb'] });
  refused(await answer(a.id, { text: 'not pb' }));
  assert.equal(now(a.id).status, 'open');
  assert.deepEqual(['pa', 'pb'].map(id => cards.load(id).meta.status), ['planned', 'planned']);
  const r = await answer(a.id, { text: 'fine, both', confirmed: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(['pa', 'pb'].every(id => cards.load(id).meta.status !== 'planned'));
});

test('an approval that starts nothing takes a note as before', async () => {
  const a = asks.ask(ALIAS, { kind: 'approval', title: 'Use the blue one', todo: 'Approve the colour', body: BODY, separate: true });
  assert.equal((await answer(a.id, { text: 'but a little darker' })).status, 200);
  assert.equal(now(a.id).answer.verdict, 'approve');
});

test('the question comes before Face ID, which is asked only for Run it', async () => {
  const a = command();
  writeJson(passkeys.FILE, [{ id: 'made-up', label: 'Made-up phone', spki: 'made-up' }]);
  try {
    refused(await answer(a.id, { text: 'no' }));
    const r = await answer(a.id, { text: 'no', confirmed: true });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'needs-face-id');
    untouched(a);
  } finally { fs.rmSync(passkeys.FILE); }
});

// ---------- the page ----------
const read = f => fs.readFileSync(new URL(`../dashboard/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const APP = read('app.js');
const cut = re => { const m = re.exec(APP); assert.ok(m, `${re} is in app.js`); return m[0]; };
const HELPERS = [/^const esc = .*$/m, /^const money = .*$/m, /^const RUN_STATE = .*$/m, /^function askRun[\s\S]*?^}$/m, /^const askStarts = .*$/m, /^const noteFirst = .*$/m].map(cut).join('\n');

// decide(), the question and going back, as the page runs them, over one open item.
function inboxPage(ask, note) {
  const nodes = { note: { value: note, focus() {}, setSelectionRange() {} } };
  const x = { id: 'k', project: ALIAS, q: { kind: 'ask', version: 'v1', ask }, dock: { rejectNeedsNote: true, primaryNoNote: true, required: 'Say why', send: (w, text) => ({ action: 'ask-answer', project: ALIAS, id: 'A-1', verdict: w === 'secondary' ? 'decline' : 'approve', text }), done: 'x', toast: 'x', log: 'x' } };
  const page = {
    clock: 10_000, faces: 0,
    S: { active: true, open: 'k', dock: 'ready', note: '', choice: '', hidden: new Map(), decided: [], items: [x], shown: x, ghost: null },
    list: () => page.S.items, failedAt: 0,
    $: id => (id === 'note' && page.S.dock === 'confirm' ? null : nodes[id] || null),
    document: { querySelector: () => null, querySelectorAll: () => [] },
    CSS: { escape: s => s }, tok: () => 0, wait: async () => {}, toTop() {}, setHash() {}, renderChrome() {}, focusTitle() {},
    closeToast() {}, showToast() {}, commit() {}, refresh: async () => {}, sync() {}, vt: () => '', titleWords: s => s, I: () => '',
    faceRisky: () => page.faceId, faceOn: () => page.faceId, faceId: false, faceFirst: async body => { page.faces++; return { body }; },
    transition: async (kind, update) => update(),
    render: () => { page.html = page.S.dock === 'confirm' ? page.confirmDock(page.S.asked.q.ask, '', '') : ''; },
    Date: { now: () => page.clock },
  };
  vm.createContext(page);
  vm.runInContext(`${HELPERS}\nlet last = null, deciding = false;\n${[/^ {2}function confirmDock[\s\S]*?^ {2}}$/m, /^ {2}function askFirst[\s\S]*?^ {2}}$/m, /^ {2}function editNote[\s\S]*?^ {2}}$/m, /^ {2}async function decide\([\s\S]*?^ {2}}$/m].map(cut).join('\n')}\nObject.assign(this, { decide, confirmDock, editNote });`, page);
  page.sent = () => page.S.hidden.get('k')?.body;
  return page;
}
const RUN = { kind: 'approval', run: { command: 'node move.mjs --all', shell: 'powershell', cwd: 'C:/shop', state: 'waiting' } };
const plain = o => JSON.parse(JSON.stringify(o));

test('page: Approve with a note asks, with the note, the command and two equal choices', async () => {
  const p = inboxPage(RUN, 'no, <b>wait</b>');
  p.faceId = true;
  await p.decide('primary');
  assert.equal(p.sent(), undefined, 'nothing is sent');
  assert.equal(p.faces, 0, 'Face ID is not asked for yet');
  assert.match(p.html, /no, &lt;b&gt;wait&lt;\/b&gt;/);
  assert.match(p.html, /node move\.mjs --all/);
  const buttons = [...p.html.matchAll(/<button class="([^"]+)" data-act="(primary|secondary)">([^<]+)</g)].map(m => m.slice(1));
  assert.deepEqual(buttons, [['btn btn-secondary', 'primary', 'Run it'], ['btn btn-secondary', 'secondary', 'Don’t run it']]);
  await p.decide('primary');
  assert.equal(p.sent(), undefined, 'the second tap of a double tap is not an answer');
  p.clock += 1000;
  await p.decide('primary');
  assert.deepEqual(plain(p.sent()), { action: 'ask-answer', project: ALIAS, id: 'A-1', verdict: 'approve', text: 'no, <b>wait</b>', confirmed: true, version: 'v1' });
  assert.equal(p.faces, 1);
});

test('page: Don’t run it sends the note as Not yet; Edit note keeps the words', async () => {
  const p = inboxPage(RUN, 'no thanks');
  await p.decide('primary');
  p.editNote();
  assert.equal(p.S.dock, 'ready');
  assert.equal(p.S.note, 'no thanks');
  await p.decide('primary');
  p.clock += 1000;
  await p.decide('secondary');
  assert.deepEqual(plain(p.sent()), { action: 'ask-answer', project: ALIAS, id: 'A-1', verdict: 'decline', text: 'no thanks', version: 'v1' });
});

test('page: what is confirmed is the version the question showed, not one that arrived meanwhile', async () => {
  const p = inboxPage(RUN, 'no');
  await p.decide('primary');
  p.S.items = [{ ...p.S.items[0], q: { ...p.S.items[0].q, version: 'v2', ask: { ...RUN, run: { ...RUN.run, command: 'other' } } } }];
  p.clock += 1000;
  await p.decide('primary');
  assert.equal(p.sent().version, 'v1');
});

test('page: plans are named; no note, or nothing to start, asks nothing', async () => {
  const p = inboxPage({ kind: 'approval', plans: [{ id: 'a', title: 'Opening hours' }, { id: 'b', title: 'Order form' }] }, 'not the second');
  await p.decide('primary');
  assert.match(p.html, /Start the 2 plans anyway\?/);
  assert.match(p.html, /<li>Opening hours<\/li><li>Order form<\/li>/);
  for (const [ask, note] of [[RUN, ''], [{ kind: 'approval' }, 'a note']]) {
    const q = inboxPage(ask, note);
    await q.decide('primary');
    assert.equal(q.sent().verdict, 'approve');
    assert.equal(q.sent().confirmed, undefined);
  }
});

// ---------- the round, without dates ----------
// The six-tab project page (atelier/cgwz) draws the round's lines with Rows, where today's page has LINE_WORD.
const TABS = !APP.includes('const LINE_WORD = ');
const LINES = TABS ? [/^const taskStatus = .*$/m, /^const Rows = [\s\S]*?^}\)\(\);$/m] : [/^const LINE_WORD = .*$/m];
// What Rows reads from the rest of the page.
const ROWS = TABS ? { I: () => '', when: () => '', longAgo: () => '', titleWords: String, cap1: String, reasonWords: () => '', askOf: () => ({}), screenAsk: () => false, NOT_DONE: /cancelled/i, state: { queue: [] }, Inbox: { isHidden: () => false } } : {};
const rounds = vm.runInNewContext(`${[/^const esc = .*$/m, /^const money = .*$/m, /^const roundLines = .*$/m, /^const tokenWords = .*$/m, /^function roundFacts[\s\S]*?^}$/m, ...LINES, /^function roundCard[\s\S]*?^}$/m].map(cut).join('\n')}\n({ roundFacts, card: r => roundCard({ checklist: r }) })`, ROWS);
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const items = ['accepted', 'ready', 'sent-back', 'open', 'moved', 'dropped'].map((status, i) => ({ id: `C-${i}`, text: `Line ${i}`, status }));
const ROUND = { n: 2, goal: 'Order bread', status: 'active', cost: 40, spent: 12.5, items };

test('a round says how far along it is and what it costs, and never a date', () => {
  assert.equal(words(rounds.roundFacts(ROUND)), 'How far along 2 of 4 built · 1 accepted Cost agreed about $40 Spent so far $12.50');
  assert.match(words(rounds.roundFacts({ ...ROUND, tokens: 3_240_000 })), /Spent so far \$12\.50 and 3\.2 million tokens$/);
  assert.match(words(rounds.roundFacts({ ...ROUND, spent: 0, tokens: 45_000 })), /Spent so far 45 thousand tokens$/);
  assert.equal(words(rounds.roundFacts({ ...ROUND, status: 'proposed', spent: 0, items: items.map(i => ({ ...i, status: 'open' })) })), 'How far along 0 of 6 built · 0 accepted Costs about $40');
  const old = { ...ROUND, by: '2026-12-30', finish: '2027-02-14' };
  assert.equal(rounds.card(old), rounds.card(ROUND), 'an old round with dates draws just the same');
  assert.doesNotMatch(words(rounds.card(old)), /Ready for you by|done by|Invalid|undefined|Dec|Feb|202\d/);
});

test('an old approval in the activity list no longer ends with its target date', () => {
  const say = vm.runInNewContext(`${cut(/^ {2}const m = e\.type === 'checklist-approved'.*?;$/m).replace(/, task = .*$/, ';')} m`, { e: { type: 'checklist-approved', msg: 'round 2 "Order bread" APPROVED: build C-1, C-2 by 2026-12-30. Owner\'s note: go' } });
  assert.equal(say, 'round 2 "Order bread" APPROVED: build C-1, C-2. Owner\'s note: go');
});

// ---------- the answer box and the last suggested answer ----------
test('the mic never un-sticks the task page’s answer box', () => {
  // .mic-host lands on the answer form, and mic.css loads after task.css: its position: relative beat the form's sticky,
  // and the form was drawn lifted onto the last answer. Here the page's own order and weights decide which rule wins.
  const sheets = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  assert.ok(sheets.includes('mic.css') && sheets.includes('task.css'));
  let won = { weight: -1 };
  for (const f of sheets) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const position = body.match(/(?:^|;)\s*position:\s*([\w-]+)/)?.[1];
      if (!position) continue;
      for (const s of selectors.split(',').map(x => x.trim())) {
        if (!/^(\.dock|\.t-dock|\.mic-host)+$/.test(s)) continue; // the rules that match <form class="dock t-dock mic-host">
        const weight = s.match(/\./g).length;
        if (weight >= won.weight) won = { weight, position, s, f };
      }
    }
  }
  assert.equal(won.position, 'sticky', `${won.f}: ${won.s} wins`);
});

// ---------- the question has no scroll of its own ----------
test('the question shows the whole note and every plan, with no scroll inside it', () => {
  // On a phone the note and the plans once sat in small scrolling boxes: "Start the 10 plans anyway?" listed nine.
  // Only the command keeps the scroll it has everywhere (.m-cmd in project.css).
  let seen = 0;
  for (const [, f] of read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\.dock-ask|\.m-you\b/.test(selectors)) continue;
      seen++;
      assert.doesNotMatch(body, /(?:^|[;\s])(?:max-height|max-block-size|height|overflow(?:-y)?|-webkit-line-clamp)\s*:/, `${f}: ${selectors.trim()}`);
    }
  }
  assert.ok(seen > 5, 'the question’s rules were found');
});
