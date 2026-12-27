// Names that keep themselves (lib/project-map-names.mjs), with a stand-in for the model (no real calls): new things get
// a keyword and a subject once a day in one batch, nothing that has a name is renamed or moved, a map nobody has named
// waits to be opened, offline and over-budget keep the plain names, and the tokens count in the project's meter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-names-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const HOME = process.env.ATELIER_HOME;

// The stand-in: records how it was called, then names every thing it is given into the first subject. MODE says to
// behave otherwise.
const CALLS = path.join(tmp, 'calls.jsonl'), MODE = path.join(tmp, 'mode');
const stand = path.join(tmp, 'model.mjs');
fs.writeFileSync(stand, `
import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
const mode = fs.existsSync(${JSON.stringify(MODE)}) ? fs.readFileSync(${JSON.stringify(MODE)}, 'utf8') : '';
fs.appendFileSync(${JSON.stringify(CALLS)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
if (mode === 'offline') { process.stderr.write('getaddrinfo ENOTFOUND'); process.exit(1); }
const rows = (from, to) => (input.split(from)[1] || '').split(to)[0].split('\\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const subjects = rows('Subjects:', 'Things:'), things = rows('Things:', '\\u0000');
const answer = { things: {} };
if (input.includes('This project has no subjects yet')) answer.subjects = { a: { name: 'Orders', is: 'What people buy' }, b: { name: 'Delivery', is: 'How it arrives' } };
else if (input.includes('named after folders')) answer.subjects = Object.fromEntries(subjects.map((s) => [s.id, { name: 'Better ' + s.name, is: 'Said plainly' }]));
for (const t of things) answer.things[t.id] = { key: 'Key for ' + t.id + ' and much more besides', sub: /nowhere/.test(t.text) ? undefined : answer.subjects && !subjects.length ? 'b' : subjects[0].id };
const text = mode === 'garbage' ? 'Sorry, I cannot.' : mode === 'evil' ? JSON.stringify({ things: Object.fromEntries(things.map((t) => [t.id, { key: 'mail bob@example.com now', sub: '../nope' }])) }) : JSON.stringify(answer);
process.stdout.write(JSON.stringify({ type: 'result', result: text, total_cost_usd: 0.02, usage: { input_tokens: 700, output_tokens: 80 } }) + '\\n');
`);
process.env.ATELIER_CLAUDE = stand;

const map = await import('../lib/project-map.mjs');
const { nameNew } = await import('../lib/project-map-names.mjs');
const budget = await import('../lib/budget.mjs');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text)); };
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const calls = () => (fs.existsSync(CALLS) ? fs.readFileSync(CALLS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const sent = (call) => call.input.split('Things:')[1].split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l).id);
const mode = (m) => (m ? fs.writeFileSync(MODE, m) : fs.rmSync(MODE, { force: true }));
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
// NOW is local midday, not the clock: the tests add up to 3 h and a day to it, and from about 21:00 a real NOW + 3 h
// falls on the next local day, which turns "already done today" into a new call. Midday keeps every step on one day.
const DAY = 864e5, NOW = new Date().setHours(12, 0, 0, 0);

function project(alias, { files = ['shop/basket.js', 'shop/pay.js', 'vans/days.py', 'vans/map.py'], extra = {} } = {}) {
  const repo = path.join(tmp, 'repos', alias);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  for (const f of files) put(path.join(repo, f), '// SECRET-CODE-LINE\n');
  for (const [f, text] of Object.entries(extra)) put(path.join(repo, f), text);
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  const repos = fs.existsSync(path.join(HOME, 'repos.json')) ? json(path.join(HOME, 'repos.json')) : {};
  put(path.join(HOME, 'repos.json'), { ...repos, [alias]: repo });
  put(path.join(HOME, 'projects', `${alias}.json`), { alias, name: 'Greengate' });
  wishes(alias, ['Swap one vegetable in the shop without calling']);
  return repo;
}
const wishes = (alias, texts) => put(path.join(HOME, 'projects', alias, 'checklist.json'),
  [{ n: 1, at: '2026-03-03T00:00:00Z', items: texts.map((text, i) => ({ id: `C-${i + 1}`, text, status: 'open' })) }]);
const namesFile = (alias, f) => path.join(map.mapDir(alias), f);
const nodes = (alias) => Object.fromEntries(map.readMap(alias).nodes.map((n) => [n.id, n]));
const LEAD = {
  name: 'Greengate',
  subjects: [{ id: 'shop', name: 'The shop', paths: ['shop/'] }, { id: 'vans', name: 'Getting it there', paths: ['vans/'] }],
  ideas: { 'C-1': ['Swap without calling', 'vans'] },
};

test('new things get a keyword and a subject in one small call, and nothing named is renamed or moved', async () => {
  project('lead');
  put(namesFile('lead', 'names.json'), LEAD);
  wishes('lead', ['Swap one vegetable in the shop without calling', 'Nobody gets a thing they are allergic to, ever', 'The shop remembers what I bought last week']);
  assert.equal(map.refreshMapNow('lead'), true, map.mapState('lead').problem);
  const before = map.readMap('lead');
  assert.equal(nodes('lead')['C-2'], undefined, 'no subject yet: not on the map');
  assert.equal(nodes('lead')['C-3'].name, 'The shop remembers what');

  const r = await nameNew('lead');
  assert.equal(r.ran, true, r.why);
  assert.equal(r.tokens, 780);
  const [call] = calls().slice(-1);
  assert.deepEqual(sent(call).sort(), ['C-2', 'C-3'], 'only what has no name');
  assert.ok(!call.input.includes('SECRET-CODE-LINE') && !call.input.includes('basket.js'), 'never code');
  assert.equal(call.args[call.args.indexOf('--model') + 1], 'haiku');
  assert.equal(call.args[call.args.indexOf('--tools') + 1], '');
  for (const flag of ['--no-session-persistence', '--strict-mcp-config', '--system-prompt']) assert.ok(call.args.includes(flag), flag);

  const n = nodes('lead');
  assert.equal(n['C-1'].name, 'Swap without calling');
  assert.equal(n['C-1'].sub, 'vans');
  assert.equal(n['C-2'].name, 'Key for C-2 and', 'four words at most');
  assert.equal(n['C-2'].sub, 'shop');
  assert.equal(n['C-3'].name, 'Key for C-3 and');
  assert.deepEqual(json(namesFile('lead', 'names.json')), LEAD, 'the lead’s file is never written');
  const after = map.readMap('lead');
  for (const [id, p] of Object.entries(before.places.pc)) assert.deepEqual(after.places.pc[id].slice(0, 2), p.slice(0, 2), `${id} stayed`);
  for (const [id, p] of Object.entries(before.simple.places.pc.at)) assert.deepEqual(after.simple.places.pc.at[id].slice(0, 2), p.slice(0, 2), `${id} stayed in Simple`);

  // What the lead writes later wins over the machine's name.
  put(namesFile('lead', 'names.json'), { ...LEAD, ideas: { ...LEAD.ideas, 'C-3': ['Remembers last week', 'shop'] } });
  map.refreshMapNow('lead');
  assert.equal(nodes('lead')['C-3'].name, 'Remembers last week');
});

test('each call’s tokens and cost are written down for the project', () => {
  const [used] = json(namesFile('lead', 'name-usage.json'));
  assert.deepEqual({ model: used.model, things: used.things, tokens: used.tokens, cost: used.cost }, { model: 'haiku', things: 2, tokens: 780, cost: 0.02 });
});

test('the tokens count in the project’s meter, and the split still adds up', () => {
  for (const s of [budget.total('lead'), budget.today('lead')]) {
    assert.equal(s.spent, 0.02);
    assert.equal(s.tasks, 0.02, 'the naming call is folded into tasks');
    assert.equal(s.tasks + s.lead + s.audits, s.spent);
  }

  // Yesterday’s call counts in the total but not in today’s; the file is restored after, for the tests below.
  const usageFile = namesFile('lead', 'name-usage.json'), kept = fs.readFileSync(usageFile, 'utf8');
  try {
    put(usageFile, [...JSON.parse(kept), { at: NOW - 2 * DAY, model: 'haiku', things: 1, tokens: 300, cost: 0.5 }]);
    const t = budget.total('lead'), d = budget.today('lead');
    assert.equal(t.tasks, 0.52);
    assert.equal(t.spent, 0.52);
    assert.equal(d.tasks, 0.02, 'only today’s call');
    assert.equal(d.spent, 0.02);
    assert.equal(t.tasks + t.lead + t.audits, t.spent);
    assert.equal(d.tasks + d.lead + d.audits, d.spent);

    // A broken file counts as nothing, and the meter still reads.
    put(usageFile, '[{"at": 1, "cost": ');
    assert.equal(budget.total('lead').tasks, 0);
    assert.equal(budget.today('lead').tasks, 0);
  } finally { put(usageFile, kept); }
  assert.equal(budget.total('lead').spent, 0.02, 'restored');
});

test('at most once a day, and only when something new exists', async () => {
  const n = calls().length;
  assert.equal((await nameNew('lead', { now: NOW + 2 * DAY })).why, 'nothing new');
  wishes('lead', ['Swap one vegetable in the shop without calling', 'Nobody gets a thing they are allergic to, ever', 'The shop remembers what I bought last week', 'Send a text the evening before the box']);
  map.refreshMapNow('lead');
  assert.equal((await nameNew('lead')).why, 'already done today');
  assert.equal(calls().length, n);
  assert.equal((await nameNew('lead', { now: NOW + DAY })).ran, true);
  assert.deepEqual(sent(calls().at(-1)), ['C-4'], 'what was named is not sent again');
});

test('offline, over budget, or an unreadable answer: the plain names stay and it tries later', async () => {
  project('off'); put(namesFile('off', 'names.json'), LEAD);
  wishes('off', ['x', 'The shop remembers what I bought last week']);
  map.refreshMapNow('off');
  mode('offline');
  let r = await nameNew('off', { now: NOW });
  assert.equal(r.ran, false);
  assert.equal(nodes('off')['C-2'].name, 'The shop remembers what');
  assert.equal((await nameNew('off', { now: NOW + 60_000 })).why, 'the last try failed; trying again later');
  assert.ok(!fs.existsSync(namesFile('off', 'name-usage.json')), 'nothing was spent');

  mode('');
  put(path.join(HOME, 'projects', 'off.json'), { alias: 'off', name: 'Greengate', budget: { day: 0.01 } });
  put(path.join(HOME, 'projects', 'off', 'lead-usage.json'), { day: new Date(new Date().setHours(0, 0, 0, 0)).toISOString().slice(0, 10), sessions: { s1: { cost: 0.02, tokens: 1 } } });
  const n = calls().length;
  assert.equal((await nameNew('off', { now: NOW + 2 * 3600e3 })).why, 'the project has used today’s budget');
  assert.equal(calls().length, n);

  put(path.join(HOME, 'projects', 'off.json'), { alias: 'off', name: 'Greengate' });
  mode('garbage');
  r = await nameNew('off', { now: NOW + 2 * 3600e3 });
  assert.equal(r.why, 'the model gave no usable answer');
  assert.equal(json(namesFile('off', 'name-usage.json')).length, 1, 'spent tokens are written down');
  assert.equal((await nameNew('off', { now: NOW + 3 * 3600e3 })).why, 'already done today');
  mode('');
  assert.equal((await nameNew('off', { now: NOW + DAY })).ran, true);
  assert.equal(nodes('off')['C-2'].name, 'Key for C-2 and');
});

test('the model’s words are cleaned, and it can only choose a subject from the list', async () => {
  project('evil'); put(namesFile('evil', 'names.json'), LEAD);
  wishes('evil', ['x', 'Nobody gets a thing they are allergic to, ever']);
  map.refreshMapNow('evil');
  mode('evil');
  assert.equal((await nameNew('evil')).ran, true);
  mode('');
  const auto = json(namesFile('evil', 'auto-names.json'));
  assert.ok(!JSON.stringify(auto).includes('bob@'));
  assert.equal(auto.things['C-2'].sub, undefined);
  assert.equal(nodes('evil')['C-2'], undefined, 'still counted, not guessed');
});

test('a project nobody has named waits to be opened, then has its subjects drafted once', async () => {
  project('new');
  map.refreshMapNow('new');
  const n = calls().length, before = map.readMap('new');
  assert.equal((await nameNew('new')).why, 'nobody has opened this map yet');
  assert.equal(calls().length, n);
  map.readMap('new', { picture: () => null }); // as the dashboard asks
  assert.equal((await nameNew('new')).ran, true);
  const after = map.readMap('new'), names = after.nodes.filter((x) => x.main).map((x) => x.name);
  assert.ok(names.every((x) => x.startsWith('Better ')), names.join());
  for (const [id, p] of Object.entries(before.places.pc)) if (after.places.pc[id]) assert.deepEqual(after.places.pc[id].slice(0, 2), p.slice(0, 2), `${id} stayed`);

  wishes('new', ['Swap one vegetable in the shop without calling', 'Send a text the evening before the box']);
  map.refreshMapNow('new');
  assert.equal((await nameNew('new', { now: NOW + DAY })).ran, true);
  assert.ok(!calls().at(-1).input.includes('named after folders'), 'subjects are drafted once');
  assert.ok(map.readMap('new').nodes.filter((x) => x.main).every((x) => x.name.startsWith('Better ')), 'and kept');
});

test('a project with no folders gets subjects made from what is in it', async () => {
  project('flat', { files: ['app.js', 'index.html'] });
  wishes('flat', ['People can order a box from their phone', 'Vans show where they are on the day']);
  map.refreshMapNow('flat');
  map.markOpened('flat');
  assert.equal((await nameNew('flat')).ran, true);
  const m = map.readMap('flat');
  assert.deepEqual(m.nodes.filter((x) => x.main).map((x) => x.name), ['Delivery'], 'only subjects with something on them');
  assert.equal(nodes('flat')['C-1'].sub, 's-a2');
  assert.equal(m.counts.unplaced, 0);
});

const places = (m, id) => [m.places.pc[id]?.slice(0, 2), m.simple.places.pc.at[id]?.slice(0, 2), m.simple.places.phone.at[id]?.slice(0, 2)];

test('drafted subjects stay, with their things in the same places, when a project’s first folders arrive', async () => {
  const repo = project('grow', { files: ['app.js'] });
  const first = ['People can order a box from their phone', 'Get a text the evening before'];
  wishes('grow', first);
  map.refreshMapNow('grow');
  map.markOpened('grow');
  assert.equal((await nameNew('grow')).ran, true);
  const before = map.readMap('grow');

  // More new folders with something on them than there were drafted subjects.
  for (const f of ['kitchen', 'billing', 'garden']) for (const g of ['a.js', 'b.js']) put(path.join(repo, f, g), 'x');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'code');
  wishes('grow', [...first, 'The kitchen has a wall screen', 'Billing is never wrong', 'A garden page for the growers']);
  map.refreshMapNow('grow');
  const after = map.readMap('grow');
  assert.deepEqual(after.nodes.filter((x) => x.main).map((x) => x.name).sort(), ['Billing', 'Delivery', 'Garden', 'Kitchen']);
  for (const id of ['s-a2', 'C-1', 'C-2']) {
    assert.equal(nodes('grow')[id].sub, 's-a2', id);
    assert.equal(nodes('grow')[id].name, before.nodes.find((x) => x.id === id).name, id);
    assert.deepEqual(places(after, id), places(before, id), `${id} stayed`);
  }
});

test('a thing whose machine-chosen subject is gone is asked again once and keeps its keyword', async () => {
  project('later');
  wishes('later', ['Get a text the evening before', 'This one belongs nowhere at all', 'The vans ring the bell']);
  map.refreshMapNow('later');
  map.markOpened('later');
  assert.equal((await nameNew('later')).ran, true);
  assert.equal(nodes('later')['C-1'].sub, 's-shop');
  assert.equal(nodes('later')['C-3'].sub, 's-vans', 'from its words');

  put(namesFile('later', 'names.json'), { subjects: [{ id: 'boxes', name: 'Boxes' }, { id: 'road', name: 'On the road' }] });
  const auto = json(namesFile('later', 'auto-names.json'));
  put(namesFile('later', 'auto-names.json'), { ...auto, day: 'before' }); // the next day
  const n = calls().length;
  await map.refreshMap('later', { force: true });
  await map.naming('later');
  assert.equal(calls().length, n + 1);
  assert.deepEqual(sent(calls().at(-1)).sort(), ['C-1', 'C-3'], 'not the one the model left without a subject');
  assert.equal(nodes('later')['C-1'].sub, 'boxes');
  assert.equal(nodes('later')['C-1'].name, 'Key for C-1 and');
  assert.equal(nodes('later')['C-3'].name, 'Key for C-3 and');
  assert.equal(nodes('later')['C-2'], undefined);
  assert.equal((await nameNew('later', { now: NOW + 2 * DAY })).why, 'nothing new');
});

test('a refresh starts the naming by itself, in its own process', async () => {
  project('auto'); put(namesFile('auto', 'names.json'), LEAD);
  wishes('auto', ['x', 'The shop remembers what I bought last week']);
  const n = calls().length;
  assert.equal(await map.refreshMap('auto'), true, map.mapState('auto').problem);
  await map.naming('auto');
  assert.equal(calls().length, n + 1);
  assert.equal(nodes('auto')['C-2'].name, 'Key for C-2 and');
  await map.refreshMap('auto', { force: true });
  await map.naming('auto');
  assert.equal(calls().length, n + 1);
});

test('a trial dashboard never calls a real model, and the owner can turn naming off', async () => {
  project('quiet'); put(namesFile('quiet', 'names.json'), LEAD);
  wishes('quiet', ['x', 'The shop remembers what I bought last week']);
  const n = calls().length;
  delete process.env.ATELIER_CLAUDE; // NO_TICK is set: no child is started at all
  await map.refreshMap('quiet'); await map.naming('quiet');
  process.env.ATELIER_CLAUDE = stand;
  put(path.join(HOME, 'config.json'), { mapNames: false });
  assert.match((await nameNew('quiet')).why, /turned off/);
  assert.equal(calls().length, n);
  assert.ok(!fs.existsSync(namesFile('quiet', 'auto-names.json')));
});
