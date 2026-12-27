// Answers, plans, the charter, findings, the dials and the Face ID window are refused if they changed since the owner
// looked (audit 2026-12-20, finding 5; task 6xg7). Those screens used to send no version, so the server let a decision
// through unchecked. For each action, on a real dashboard with a made-up project: no version is refused, an old one is
// refused and changes nothing, the one the screen was drawn with works. Also that faceRisky() in the page knows the
// dials and hidden tests the server asks Face ID for, and that a Settings save never sends a version taken from an
// earlier save of another project or one already finished. A throwaway ATELIER_HOME; the scheduler's lock is held by
// this process, so approvals and answers never start an agent.
//   node --test test/ui-versions.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-versions-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Versions test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const auditor = await import('../lib/auditor.mjs');
const inbox = await import('../lib/inbox.mjs');
const gitx = await import('../lib/git.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'madeup', OTHER = 'second';
const repo = path.join(root, 'repo');
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); };
const charterFile = () => fs.readFileSync(path.join(repo, 'atelier', 'CHARTER.md'), 'utf8');

let server, base, cookie;
const act = async body => {
  const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-atelier': '1', cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const get = async p => (await fetch(`${base}/api/${p}`, { headers: { cookie } })).json();
const drawn = async () => (await get('overview?wait')).projects.find(p => p.alias === ALIAS);
const noVersion = r => { assert.equal(r.status, 409, JSON.stringify(r.body)); assert.equal(r.body.code, 'no-version'); };
const stale = r => { assert.equal(r.status, 409, JSON.stringify(r.body)); assert.match(r.body.code, /^(changed|gone)$/); };
const ok = r => assert.equal(r.status, 200, JSON.stringify(r.body));

const question = (id, text) => {
  const dir = path.join(paths.runs, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'QUESTIONS.md'), `# Questions\n\n## ${text}\nContext: made up.\n`);
};
const finding = (id, headline) => writeJson(path.join(auditor.auditDir(ALIAS), 'findings.json'),
  [{ id, status: 'open', severity: 'medium', headline, claim: headline, expected: 'a', observed: 'b', evidence: 'c' }]);

before(async () => {
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  write('atelier/CHARTER.md', '# Charter\n\nMake a made-up thing that does made-up work very well.\n');
  gitx.must(repo, 'add', '-A');
  gitx.must(repo, 'commit', '-q', '-m', 'charter');
  fs.mkdirSync(paths.board, { recursive: true });
  const second = path.join(root, 'repo2'); // a second project, for saves that follow one another across projects
  fs.mkdirSync(second);
  gitx.must(second, 'init', '-q', '-b', 'main');
  gitx.must(second, 'commit', '-q', '--allow-empty', '-m', 'start');
  writeJson(paths.repos, { [ALIAS]: repo, [OTHER]: second });
  project.init(ALIAS);
  project.init(OTHER);
  fs.writeFileSync(paths.tickLock, String(process.pid));
  cards.save({ meta: { id: 'qu1', title: 'Asks a question', status: 'needs-you', project: ALIAS, role: 'builder', iterations: '3', hours: '1' }, body: 'x' });
  question('qu1', 'Red or blue?');
  cards.save({ meta: { id: 'pl1', title: 'Build the thing', status: 'planned', project: ALIAS, role: 'builder', iterations: '4' }, body: 'The plan as first written.' });
  finding('F-1', 'The button does nothing');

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

test('an answer: refused without a version or for an older question, taken for the one on the task page', async () => {
  const old = (await get('task/qu1')).ask.version;
  assert.ok(old);
  noVersion(await act({ action: 'answer', id: 'qu1', text: 'Red.' }));
  question('qu1', 'Red, blue or green?');
  stale(await act({ action: 'answer', id: 'qu1', text: 'Red.', version: old }));
  assert.deepEqual(inbox.answers('qu1'), []);
  assert.equal(cards.load('qu1').meta.status, 'needs-you');
  await act({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' }); // the next read is fresh
  const seen = (await get('task/qu1')).ask;
  assert.equal(seen.title, 'Red, blue or green?');
  ok(await act({ action: 'answer', id: 'qu1', text: 'Green.', version: seen.version }));
  assert.equal(inbox.answers('qu1').length, 1);
});

test('an answer to a cancelled task says it was cancelled, with no version asked for', async () => {
  cards.save({ meta: { id: 'cx1', title: 'Was cancelled', status: 'failed', reason: 'cancelled by the lead (replanned)', project: ALIAS, role: 'builder' }, body: 'x' });
  const r = await act({ action: 'answer', id: 'cx1', text: 'Red.' });
  assert.notEqual(r.status, 200);
  assert.equal(r.body.error, 'That task was cancelled, so it takes no answer. Nothing was sent.');
  assert.deepEqual(inbox.answers('cx1'), []);
});

test('a plan: refused without a version or once the brief changed, approved as drawn', async () => {
  const old = (await get('task/pl1')).planVersion;
  assert.ok(old);
  noVersion(await act({ action: 'plan-approve', id: 'pl1' }));
  const c = cards.load('pl1');
  cards.save({ meta: c.meta, body: 'The plan, rewritten after the owner read it.' });
  stale(await act({ action: 'plan-approve', id: 'pl1', version: old }));
  assert.equal(cards.load('pl1').meta.status, 'planned');
  await act({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' });
  ok(await act({ action: 'plan-approve', id: 'pl1', version: (await get('task/pl1')).planVersion }));
  assert.notEqual(cards.load('pl1').meta.status, 'planned');
});

test('a finding: refused without a version or once it reads differently, judged as drawn', async () => {
  const old = (await get(`project/${ALIAS}`)).findings[0].version;
  assert.ok(old);
  const status = () => auditor.loadFindings(ALIAS)[0].status;
  noVersion(await act({ action: 'finding', project: ALIAS, id: 'F-1', verdict: 'dismiss' }));
  finding('F-1', 'The button deletes everything');
  stale(await act({ action: 'finding', project: ALIAS, id: 'F-1', verdict: 'dismiss', version: old }));
  assert.equal(status(), 'open');
  await act({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' });
  ok(await act({ action: 'finding', project: ALIAS, id: 'F-1', verdict: 'dismiss', version: (await get(`project/${ALIAS}`)).findings[0].version }));
  assert.equal(status(), 'dismissed');
});

test('the charter: approval refused without a version or for older words, taken for the words drawn', async () => {
  const old = (await get(`project/${ALIAS}`)).versions.charter;
  const approved = () => project.load(ALIAS).charter?.approvedAt;
  noVersion(await act({ action: 'charter-approve', project: ALIAS, quote: 'yes' }));
  write('atelier/CHARTER.md', '# Charter\n\nMake something else entirely, decided after the owner read the page.\n');
  stale(await act({ action: 'charter-approve', project: ALIAS, quote: 'yes', version: old }));
  assert.equal(approved(), undefined);
  // Saving over words the owner never saw is refused too, and the save says the version it made.
  stale(await act({ action: 'charter-save', project: ALIAS, text: 'mine', base: old }));
  assert.match(charterFile(), /something else entirely/);
  await act({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' });
  const now = (await get(`project/${ALIAS}`)).versions.charter;
  const saved = await act({ action: 'charter-save', project: ALIAS, text: '# Charter\n\nMake the made-up thing, in the owner’s own words.\n', base: now });
  ok(saved);
  ok(await act({ action: 'charter-approve', project: ALIAS, quote: 'yes', version: saved.body.version }));
  assert.ok(approved());
});

test('every setting: refused without a version or for an older value, saved at the drawn one, and says its new version', async () => {
  const cases = [
    ['trust', 'standard', 'loose', p => p.trust], ['autonomy', 'branch', 'pr', p => p.autonomy || 'pr'], ['reporting', 'daily', 'exceptions', p => project.dials(p).reporting],
    ['summaryStyle', 'technical', 'plain', p => project.dials(p).summaryStyle], ['ownerGates', 'brief', 'brief,design', p => String(project.dials(p).ownerGates)],
    ['budgetDay', '33', '44', p => String(project.dials(p).budget.day)], ['budgetTask', '7', '8', p => String(project.dials(p).budget.task)],
    ['leadModel', 'sonnet', 'fable', p => p.leadModel || ''],
  ];
  for (const [dial, first, second, read] of cases) {
    const body = { action: 'dial', project: ALIAS, dial, value: first }, was = read(project.load(ALIAS));
    const old = (await drawn()).versions[dial];
    assert.ok(old, dial);
    noVersion(await act(body));
    assert.equal(read(project.load(ALIAS)), was, `${dial} unchanged`);
    const r = await act({ ...body, version: old });
    ok(r);
    assert.equal(read(project.load(ALIAS)), first, dial);
    assert.equal(r.body.version, (await drawn()).versions[dial], `${dial}: an Undo names what the screen now draws`);
    stale(await act({ ...body, value: second, version: old }));
    assert.equal(read(project.load(ALIAS)), first, `${dial} unchanged by an old screen`);
    ok(await act({ ...body, value: second, version: r.body.version }));
  }
});

test('the Face ID window: refused without a version or for an older length, set at the one drawn', async () => {
  const length = async () => (await get('overview?wait')).graceMinutes;
  const was = await length(), set = (minutes, version) => act({ action: 'owner-grace', minutes, version });
  noVersion(await set(60));
  stale(await set(60, String(was + 1)));
  assert.equal(await length(), was);
  const r = await set(60, String(was));
  ok(r);
  assert.equal(r.body.version, '60');
  stale(await set(720, String(was)));
  assert.equal(await length(), 60);
});

test('faceRisky knows the hidden tests and the dials that need Face ID, so it is asked before the Undo wait', () => {
  const src = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const faceRisky = vm.runInNewContext(`(${/^function faceRisky[\s\S]*?\n}$/m.exec(src)[0]})`);
  assert.equal(faceRisky({ action: 'holdout', verdict: 'approve' }), true);
  assert.equal(faceRisky({ action: 'holdout', verdict: 'decline' }), false);
  for (const dial of ['ownerGates', 'trust', 'autonomy']) assert.equal(faceRisky({ action: 'dial', dial }), true, dial);
  for (const dial of ['budgetDay', 'budgetTask', 'reporting', 'summaryStyle', 'leadModel']) assert.equal(faceRisky({ action: 'dial', dial }), false, dial);
});

// The page's own functions, cut out of dashboard/app.js and run on made-up surroundings (there is no browser here).
const appJs = () => fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = re => { const m = re.exec(appJs()); assert.ok(m, String(re)); return m[0]; };
const fn = name => cut(new RegExp(`^(async )?function ${name}\\([\\s\\S]*?\\n}$`, 'm'));

test('the Face ID window control shows the length the page’s own refresh reads, at its version', async () => {
  const overview = await get('overview?wait');
  const page = vm.createContext({
    get: async () => overview, busy: () => false, Inbox: { pending: () => false }, route: async () => {}, location: {}, I: () => '', esc: String, graceEnds: String, graceArm: () => {}, graceRedraw: () => {},
  });
  vm.runInContext([
    'let state = null, refreshing = null, failedAt = 0, lastOk = 0, loadedVersion = "", graceUntilMs = 0, graceMin = null;',
    'const graceOpen = () => false;', cut(/^const GRACE_PICKS.*$/m), cut(/^const graceSpan.*$/m), cut(/^const gracePick.*$/m),
    cut(/^const graceHtml = [\s\S]*?\n};$/m), fn('graceSaw'), fn('refresh'),
  ].join('\n'), page);
  await vm.runInContext('refresh()', page);
  const html = vm.runInContext('graceHtml()', page);
  assert.match(html, new RegExp(`data-v="${overview.graceMinutes}"`));
  assert.match(html, new RegExp(`<option value="${overview.graceMinutes}" selected>`));
  assert.doesNotMatch(html, /disabled|Reading/);
});

test('a redraw keeps the owner’s charter words with the version they were written over, never the newer one', () => {
  let next_;
  const patchRegions = vm.runInNewContext(`(${fn('patchRegions')})`, {
    CSS: { escape: String }, keepPlace: f => f(), keepHeight: () => {},
    document: { activeElement: null, createElement: () => ({ content: { get firstElementChild() { return next_; } } }) },
  });
  // The page's own redraw of one region, from the drawing on screen to the new one.
  const redraw = (old, el) => {
    next_ = el;
    const region = { contains: () => false, querySelector: () => null, replaceWith: () => {}, querySelectorAll: s => (s.startsWith('textarea') ? old.querySelectorAll(s) : []) };
    patchRegions({ querySelector: () => region }, [['charter', 'new words']], new Map());
  };
  // One drawing of a form with one box: what it holds, what it was drawn with, and its version.
  const drawing = (id, text, v, typed = text) => {
    const save = { disabled: true };
    const form = { dataset: { v }, querySelector: () => save };
    const box = { id, value: typed, defaultValue: text, closest: () => form };
    return { form, box, save, querySelector: () => box, querySelectorAll: () => [box] };
  };
  const old = drawing('ch-text', 'first', 'v1', 'mine'), next = drawing('ch-text', 'newer', 'v2');
  redraw(old, next);
  assert.equal(next.box.value, 'mine');
  assert.equal(next.form.dataset.v, 'v1', 'a save or approval now is refused');
  assert.equal(next.form.dataset.next, 'v2');
  assert.equal(next.save.disabled, false);
  const third = drawing('ch-text', 'newest', 'v3');
  redraw(next, third);
  assert.equal(third.form.dataset.v, 'v1');
  // The box shows what is now saved (their own save landed): the new version.
  const saved = drawing('ch-text', 'mine', 'v4');
  redraw(third, saved);
  assert.equal(saved.form.dataset.v, 'v4');
  // Untouched, or another box beside a drawn text: the new drawing as it is.
  const quiet = drawing('ch-text', 'newer', 'v2');
  redraw(drawing('ch-text', 'first', 'v1'), quiet);
  assert.deepEqual([quiet.box.value, quiet.form.dataset.v], ['newer', 'v2']);
  const note = drawing('ch-q', '', 'v2');
  redraw(drawing('ch-q', '', 'v1', 'yes'), note);
  assert.deepEqual([note.box.value, note.form.dataset.v], ['yes', 'v2']);
});

// The page's own Settings saving, cut out of dashboard/app.js, posting to the real server. One page: `show` puts a
// project's Settings on screen with the version drawn from the overview; `choose` is what picking a value there does.
function settingsPage() {
  const screen = { project: '', controls: [], said: [], reply: null }; // `reply`: a promise that keeps replies waiting
  const post = async (body, opts = {}) => {
    const r = await act(body);
    await screen.reply;
    if (r.status !== 200) throw Object.assign(new Error(r.body.error), { status: r.status, code: r.body.code });
    opts.reply?.(r.body);
  };
  const page = vm.createContext({
    post, A: () => screen.project, hold: () => {}, stale: () => {}, redraw: () => {}, fail: e => e.message, CSS: { escape: String },
    toast: t => screen.said.push(t), isChanged: e => e.status === 409 && (e.code === 'changed' || e.code === 'gone'), saidChanged: e => e.code,
    document: { querySelectorAll: () => screen.controls },
  });
  vm.runInContext(cut(/^ {2}const sending = \{\};[\s\S]*?(?=^ {2}const DIAL_SEC)/m), page);
  return {
    screen,
    show: async (alias, dial) => {
      await act({ action: 'run-change-seen', project: alias, id: 'nothing', version: 'x' }); // the next read is fresh
      const drawnNow = (await get('overview?wait')).projects.find(p => p.alias === alias);
      screen.project = alias;
      screen.controls = [{ name: dial, dataset: { v: drawnNow.versions[dial] } }];
      return screen.controls[0];
    },
    choose: (el, value) => page.save(el, { action: 'dial', project: screen.project, dial: el.name, value, version: el.dataset.v }, () => {}),
  };
}
const setTrust = (alias, trust) => { const p = project.load(alias); p.trust = trust; project.save(p); };
const trust = alias => project.load(alias).trust;

test('the same dial on two projects in a row: the second is saved at the version it drew', async () => {
  setTrust(ALIAS, 'strict'); setTrust(OTHER, 'strict');
  const page = settingsPage();
  assert.ok(await page.choose(await page.show(ALIAS, 'trust'), 'standard'));
  assert.ok(await page.choose(await page.show(OTHER, 'trust'), 'standard'), page.screen.said.join());
  assert.deepEqual([trust(ALIAS), trust(OTHER)], ['standard', 'standard']);
});

test('an old screen of the second project is refused after a save on the first, and changes nothing', async () => {
  setTrust(ALIAS, 'strict'); setTrust(OTHER, 'strict');
  const page = settingsPage();
  await page.choose(await page.show(ALIAS, 'trust'), 'standard');
  const old = await page.show(OTHER, 'trust');
  setTrust(OTHER, 'standard'); // changed elsewhere, to the value the first project now has
  assert.equal(await page.choose(old, 'loose'), null);
  assert.equal(trust(OTHER), 'standard');
});

test('a finished save is forgotten: the next choice goes at the version on its screen, whatever that is', async () => {
  setTrust(ALIAS, 'strict');
  const page = settingsPage();
  const el = await page.show(ALIAS, 'trust'), strict = el.dataset.v;
  await page.choose(el, 'standard'); // the control now says the version of Standard
  setTrust(ALIAS, 'strict'); // set back elsewhere
  assert.equal(await page.choose(el, 'loose'), null, 'the old screen, still showing Standard, is refused');
  assert.equal(trust(ALIAS), 'strict');
  el.dataset.v = strict; // redrawn: it shows Strict again, which is what is stored
  assert.ok(await page.choose(el, 'standard'), page.screen.said.join());
  el.dataset.v = strict; // another window, drawn before that save and still showing Strict
  assert.equal(await page.choose(el, 'loose'), null);
  assert.equal(trust(ALIAS), 'standard');
});

test('quick choices on one dial, made before the first comes back, all work', async () => {
  setTrust(ALIAS, 'strict');
  const page = settingsPage();
  const el = await page.show(ALIAS, 'trust');
  const two = [page.choose(el, 'standard'), page.choose(el, 'loose')];
  assert.ok((await Promise.all(two)).every(Boolean), page.screen.said.join());
  assert.equal(trust(ALIAS), 'loose');
  // A third, made once the first is back (its control now says the version the first made) with the second still out.
  const first = page.choose(el, 'strict'), second = page.choose(el, 'standard');
  await first;
  assert.ok(await page.choose(el, 'loose'), page.screen.said.join());
  assert.ok(await second);
  assert.equal(trust(ALIAS), 'loose');
});

test('a save that comes back after another project is on screen leaves that project’s controls alone', async () => {
  setTrust(ALIAS, 'strict'); setTrust(OTHER, 'strict');
  const page = settingsPage();
  let back;
  page.screen.reply = new Promise(r => { back = r; });
  const going = page.choose(await page.show(ALIAS, 'trust'), 'standard');
  const theirs = await page.show(OTHER, 'trust'), drawnAt = theirs.dataset.v;
  back();
  await going;
  assert.equal(theirs.dataset.v, drawnAt);
});

// Amounts save by another road (on Enter or leaving the box), so they are tried through it: amountSave, on fake boxes.
function amountPage() {
  const screen = { project: ALIAS, box: null, said: [], shown: [] };
  const box = (version, was) => {
    const fld = { querySelector: s => (s === '.f-saved' ? { classList: { add: () => {}, remove: () => {} } } : null) };
    const section = { contains: () => false };
    return {
      id: 's-budgetDay', value: was, dataset: { amount: 'budgetDay', v: version, was }, removeAttribute: () => {}, setAttribute: () => {}, blur: () => {},
      closest: s => (s === '.field' ? fld : s === '[data-r]' ? section : { insertAdjacentHTML: (_, h) => screen.shown.push(h) }),
    };
  };
  const post = async (body, opts = {}) => {
    const r = await act(body);
    if (r.status !== 200) throw Object.assign(new Error(r.body.error), { status: r.status, code: r.body.code });
    opts.reply?.(r.body);
  };
  const page = vm.createContext({
    post, A: () => screen.project, $: () => screen.box, hold: () => {}, stale: () => {}, redraw: async () => {}, fail: e => e.message,
    toast: t => screen.said.push(t), isChanged: e => e.status === 409 && (e.code === 'changed' || e.code === 'gone'), saidChanged: e => e.code,
    proj: () => ({ budget: { day: 25 } }), I: () => '', esc: String, document: { activeElement: null, querySelectorAll: () => [] }, setTimeout, clearTimeout,
  });
  vm.runInContext(cut(/^ {2}const sending = \{\};[\s\S]*?(?=^ {2}async function save)/m), page);
  vm.runInContext(cut(/^ {2}async function amountSave\([\s\S]*?^ {2}}$/m), page);
  return { screen, box, save: el => page.amountSave(el) };
}
const dayBudget = () => project.dials(project.load(ALIAS)).budget.day;
const dayVersion = async () => { await act({ action: 'run-change-seen', project: ALIAS, id: 'nothing', version: 'x' }); return (await drawn()).versions.budgetDay; };

test('two figures entered before the first is saved both work', async () => {
  const page = amountPage();
  const el = page.screen.box = page.box(await dayVersion(), String(dayBudget()));
  el.value = '41';
  const first = page.save(el);
  el.value = '42';
  await Promise.all([first, page.save(el)]);
  assert.deepEqual(page.screen.shown, []);
  assert.equal(dayBudget(), 42);
});

test('a refused figure is never put in another project’s box', async () => {
  const page = amountPage();
  const el = page.screen.box = page.box('an-older-version', String(dayBudget()));
  el.value = '90';
  const going = page.save(el);
  page.screen.project = OTHER;
  const theirs = page.screen.box = page.box('theirs', '15');
  await going;
  assert.equal(theirs.value, '15');
  assert.deepEqual(page.screen.shown, []);
  assert.match(page.screen.said.join(), /wasn’t saved/);
});
