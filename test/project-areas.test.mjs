// A project's areas (lib/project-areas.mjs, C-65), on made-up projects: subjects keep their order, the current picture
// is the lead's or else the newest, a ninth picture pushes the oldest into `older`, every picture stays reachable,
// untrusted words stay words, and small copies are made once, remade when the source changes and cleaned up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-areas-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const HOME = process.env.ATELIER_HOME;
const map = await import('../lib/project-map.mjs');
const { areasOf, smallCopies } = await import('../lib/project-areas.mjs');
const inbox = await import('../lib/inbox.mjs');
const cards = await import('../lib/card.mjs');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' || Buffer.isBuffer(text) ? text : JSON.stringify(text)); };
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}

// A real picture (the resizer has to open it): one flat colour, RGB or with see-through parts.
function png(w, h, { alpha = false, shade = 90 } = {}) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = alpha ? 6 : 2;
  const row = Buffer.alloc(1 + w * (alpha ? 4 : 3), shade); row[0] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const day = (n) => Date.parse('2026-03-01T00:00:00Z') + n * 864e5;
// A task's picture, taken on day n.
function shot(id, name, n, bytes = png(300, 220)) {
  const file = path.join(HOME, 'runs', id, 'evidence', name);
  put(file, bytes);
  fs.utimesSync(file, new Date(day(n)), new Date(day(n)));
  return file;
}
const card = (alias, id, over = {}) => put(path.join(HOME, 'board', `${id}.md`),
  `---\n${Object.entries({ id, title: `Build the van route planner ${id}`, project: alias, role: 'builder', status: 'running', files: 'vans/**', created: '2026-03-04T00:00:00Z', updated: '2026-03-06T00:00:00Z', ...over }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nPlain.\n`);

function project(alias) {
  const repo = path.join(tmp, 'repos', alias);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  for (const f of ['shop/basket.js', 'shop/pay.js', 'vans/routes.py', 'vans/days.py']) put(path.join(repo, f), '// made up\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  const repos = fs.existsSync(path.join(HOME, 'repos.json')) ? JSON.parse(fs.readFileSync(path.join(HOME, 'repos.json'))) : {};
  put(path.join(HOME, 'repos.json'), { ...repos, [alias]: repo });
  put(path.join(HOME, 'projects', `${alias}.json`), { alias, base: 'main', name: 'Greengate' });
  put(path.join(map.mapDir(alias), 'names.json'), { subjects: [{ id: 'vans', name: 'Getting it there', paths: ['vans/'] }, { id: 'shop', name: 'The shop', paths: ['shop/'] }, { id: 'later', name: 'Later', paths: [] }] });
}
const refresh = (alias) => { map.refreshMapNow(alias, { force: true }); assert.equal(map.mapState(alias).problem, undefined); return map.readMap(alias, { picture: (id, size) => `/p/${size}/${encodeURIComponent(id)}` }); };
const area = (m, id) => m.areas.find((a) => a.id === id);
const setAreas = (alias, v) => put(path.join(map.mapDir(alias), 'areas.json'), v);

test('areas follow the map’s subjects in their own order, and an empty one is listed with empty lists', () => {
  project('veg');
  card('veg', 'ab12');
  card('veg', 'cd34', { status: 'done', title: 'Paint the vans' });
  put(path.join(HOME, 'projects', 'veg', 'checklist.json'), [{ n: 1, at: '2026-03-03T00:00:00Z', items: [{ id: 'C-1', text: 'Swap one vegetable in the shop without calling anyone at all, please', status: 'open' }] }]);
  const m = refresh('veg');
  assert.deepEqual(m.areas.map((a) => a.id), ['vans', 'shop', 'later']);
  assert.deepEqual(area(m, 'later'), { id: 'later', line: '', current: null, pics: [], older: [], tasks: [], waiting: [] });
  assert.equal(area(m, 'shop').line, 'Swap one vegetable in the shop…', 'seven words at most, from the newest open idea');
  assert.equal(area(m, 'vans').line, 'Build the van route planner ab12');
  assert.deepEqual(area(m, 'vans').tasks, ['ab12'], 'finished work is not open');
  assert.equal(m.counts.unknownAreas, 0);
});

const lineOf = (words, mine) => areasOf({ nodes: [{ id: 's', main: true }, { id: 't1', kind: 'task', sub: 's', words, t: 1 }], set: mine === undefined ? {} : { s: { line: mine } } }).areas[0].line;

test('a long title is cut back to its last natural break, when three words or more stand before it', () => {
  for (const [title, line] of [
    ['Her boots made anew in clay: a second try at the soles', 'Her boots made anew in clay'],
    ['Sort the parcels by street, then by house number', 'Sort the parcels by street'],
    ['Draw the new map - with every bus stop on it', 'Draw the new map'],
    ['Draw the new map — with every bus stop on it', 'Draw the new map'],
    ['Draw the new map—with every bus stop on it', 'Draw the new map'],
    ['The kettle boils faster. Now the cups need warming too', 'The kettle boils faster'],
    ['Paint the shed door; the hinges can wait until spring', 'Paint the shed door'],
    ['Count the jars, label them, stack them by the back door', 'Count the jars, label them'],
    ['Water the tall plants in the porch, then rest', 'Water the tall plants in the porch'],
    ['Water the tall plants in the porch — then rest', 'Water the tall plants in the porch'],
  ]) assert.equal(lineOf(title), line, title);
});

test('with no such break, small words left dangling are dropped and an ellipsis says there is more', () => {
  for (const [title, line] of [
    ['Swap one vegetable in the shop without calling anyone', 'Swap one vegetable in the shop…'],
    ['Teach the oven to warm up in the morning', 'Teach the oven to warm up…'],
    ['Bring the old blue bicycle back to life again', 'Bring the old blue bicycle back…'],
    ['Boots: her brand new pair made of soft red leather', 'Boots: her brand new pair made…'],
    ['Make the made-up v2.5 rota of 1,000 shifts load quickly', 'Make the made-up v2.5 rota of 1,000…'],
    ['Put the gate back on Plan A before winter', 'Put the gate back on Plan A…'],
    ['Check the soup for salt (and for pepper) today please', 'Check the soup for salt…'],
    ['Compare the oat loaf vs. the rye loaf this week', 'Compare the oat loaf vs. the rye…'],
    ['Of the and to in a on the other hand', 'Of…'],
    ['Mend the two loose steps on on2 before Friday', 'Mend the two loose steps on on2…'],
    ['Mend the porch light and the bell & chime too', 'Mend the porch light and the bell…'],
  ]) assert.equal(lineOf(title), line, title);
});

test('a title of seven words or fewer, and the lead’s own line, are left as they were', () => {
  for (const title of ['Her boots made anew in clay: a', 'Where do the vans go to', 'Fix the gate, then the', 'Boots — made anew in clay for her']) assert.equal(lineOf(title), title);
  assert.equal(lineOf('Paint the vans.'), 'Paint the vans');
  assert.equal(lineOf('unused', 'Her boots made anew in clay: a'), 'Her boots made anew in clay: a');
  assert.equal(lineOf('unused', 'Testing the new route with every driver on board today'), 'Testing the new route with every driver');
});

test('work being worked on comes first, and what needs the owner is listed as waiting', () => {
  project('work');
  card('work', 'aa11', { status: 'planned', title: 'Plan the new depot' });
  card('work', 'bb22', { status: 'running' });
  card('work', 'cc33', { status: 'stalled' });
  put(path.join(HOME, 'events.jsonl'), ['aa11', 'bb22', 'cc33'].map((id) => JSON.stringify({ id, type: 'added', ts: '2026-03-04T00:00:00Z' })).join('\n') + '\n');
  put(path.join(HOME, 'projects', 'work', 'checklist.json'), [{ n: 1, status: 'active', at: '2026-03-03T00:00:00Z', items: [{ id: 'C-1', text: 'The shop takes a card', status: 'ready', readyAt: '2026-03-05T00:00:00Z' }] }]);
  const m = refresh('work');
  assert.equal(area(m, 'vans').tasks[0], 'bb22');
  assert.equal(area(m, 'vans').tasks[1], 'cc33', 'then what is stuck');
  assert.deepEqual(area(m, 'vans').waiting, ['aa11'], 'stuck work is the lead’s to sort out');
  assert.deepEqual(area(m, 'shop').waiting, ['C-1']);
  put(path.join(HOME, 'projects', 'work', 'asks.json'), [{ id: 'A-1', kind: 'question', status: 'open', task: 'cc33', thread: [] }]);
  assert.equal(map.refreshMapNow('work'), true, 'a new message is a change by itself');
  assert.ok(area(map.readMap('work'), 'vans').waiting.includes('cc33'), 'stuck work a message names does wait');
});

test('waiting is what the Inbox shows: outcomes to judge, questions that have reached the owner, plans not decided', () => {
  project('same');
  const t0 = Date.now(), at = new Date(t0).toISOString();
  const ask = (id, question) => { card('same', id, { status: 'needs-you', updated: at }); put(path.join(HOME, 'runs', id, 'QUESTIONS.md'), question); };
  ask('qa11', '## Which van colour?\nMy default: white\n');
  ask('qb22', '## Owner: which van colour?\nMy default: white\n');
  card('same', 'st33', { status: 'stalled' });
  card('same', 'pl44', { status: 'planned' });
  card('same', 'pl55', { status: 'planned' }); // put in a message the owner then sent back
  put(path.join(HOME, 'events.jsonl'), ['qa11', 'qb22', 'st33', 'pl44', 'pl55'].map((id) => JSON.stringify({ id, type: 'added', ts: at })).join('\n') + '\n');
  put(path.join(HOME, 'projects', 'same', 'asks.json'), [{ id: 'A-1', kind: 'approval', status: 'for-lead', plans: ['pl55'], answer: { verdict: 'changes' }, thread: [] }]);
  const criteria = [{ id: 'AC-1', level: 'owner', kind: 'owner', statement: 'The vans arrive on time', status: 'awaiting-owner', history: [{ at }] }];
  put(path.join(HOME, 'projects', 'same', 'criteria.json'), { criteria });
  const waiting = () => map.readMap('same').areas.flatMap((a) => a.waiting).sort();
  const listed = () => inbox.queueFor({ alias: 'same', tasks: cards.all().map((c) => c.meta).filter((t) => t.project === 'same'), criteria, findings: [], gates: {}, charter: { approvedAt: at } })
    .filter((x) => ['plan', 'question', 'owner-criterion'].includes(x.kind)).map((x) => x.id).sort();
  map.refreshMapNow('same', { now: t0 + 60_000 });
  assert.deepEqual(waiting(), ['AC-1', 'pl44', 'qb22']);
  assert.deepEqual(listed(), waiting());
  // Fifteen minutes on, the lead hasn't answered: that alone is a change, and the question is the owner's.
  const later = t0 + 16 * 60_000;
  assert.equal(map.refreshMapNow('same', { now: later }), true);
  assert.deepEqual(waiting(), ['AC-1', 'pl44', 'qa11', 'qb22']);
  const real = Date.now;
  Date.now = () => later;
  try { assert.deepEqual(listed(), waiting()); } finally { Date.now = real; }
});

test('the current picture is the newest, or the lead’s choice; unknown ids are counted and ignored', () => {
  project('pick'); card('pick', 'ef56');
  for (const [i, f] of ['a.png', 'b.png', 'c.png'].entries()) shot('ef56', f, i + 1);
  let a = area(refresh('pick'), 'vans');
  assert.equal(a.current, 'p:ef56:c.png');
  assert.deepEqual(a.pics, ['p:ef56:b.png', 'p:ef56:a.png']);
  setAreas('pick', { vans: { current: 'p:ef56:a.png', line: '  Testing the new <b>route</b> with every driver on board today  ' } });
  a = area(refresh('pick'), 'vans');
  assert.equal(a.current, 'p:ef56:a.png');
  assert.deepEqual(a.pics, ['p:ef56:c.png', 'p:ef56:b.png']);
  assert.equal(a.line, 'Testing the new <b>route</b> with every driver', 'the lead’s words, as plain text, seven at most');
  setAreas('pick', { vans: { current: 'no-such-picture' }, shop: { current: 'p:ef56:b.png' }, gone: { line: 'x' } });
  const m = refresh('pick');
  assert.equal(area(m, 'vans').current, 'p:ef56:c.png');
  assert.equal(area(m, 'shop').current, null, 'a picture of another subject isn’t this one’s design');
  assert.equal(m.counts.unknownAreas, 3);
  setAreas('pick', '{ half');
  assert.equal(map.refreshMapNow('pick', { force: true }), false);
  assert.match(map.mapState('pick').problem, /areas\.json isn’t valid/);
});

test('a ninth picture beside the current one pushes the oldest into older, and every picture can be opened', () => {
  project('many'); card('many', 'gh78');
  for (let i = 1; i <= 9; i++) shot('gh78', `s${i}.png`, i);
  shot('gh78', 'icon.png', 30, png(32, 32));
  const before = refresh('many'), a = area(before, 'vans');
  assert.equal(a.current, 'p:gh78:s9.png');
  assert.equal(a.pics.length, 8);
  assert.deepEqual(a.older, []);
  shot('gh78', 's10.png', 10);
  const m = refresh('many'), b = area(m, 'vans');
  assert.equal(b.current, 'p:gh78:s10.png');
  assert.equal(b.pics[0], 'p:gh78:s9.png');
  assert.deepEqual(b.older, ['p:gh78:s1.png']);
  const drawn = m.nodes.filter((n) => n.kind === 'pic').map((n) => n.id);
  assert.deepEqual(drawn.sort(), ['p:gh78:s10.png', 'p:gh78:s9.png'], 'the map still draws two a task');
  const known = new Set([...drawn, ...m.areaPics.map((p) => p.id)]);
  for (const id of [b.current, ...b.pics, ...b.older]) {
    assert.ok(known.has(id), id);
    assert.ok(map.pictureFile('many', id, 'large'), id);
  }
  assert.equal(m.areaPics[0].small, `/p/small/${encodeURIComponent(m.areaPics[0].id)}`);
  for (const p of m.areaPics) assert.ok(!m.places.pc[p.id], 'not placed on the map');
  assert.ok(![...known].some((id) => id.endsWith('icon.png')));
});

test('a map stored before areas existed gains them without moving anything', () => {
  const file = path.join(map.mapDir('many'), 'map.json'), old = JSON.parse(fs.readFileSync(file));
  const { areas, areaPics, ...rest } = old;
  put(file, { ...rest, v: 'old' });
  assert.deepEqual(map.readMap('many').areas, []);
  map.refreshMapNow('many', { force: true });
  const now = map.readMap('many');
  assert.equal(now.areas.length, 3);
  assert.deepEqual(now.places, old.places);
  assert.deepEqual(now.simple.places, old.simple.places);
});

test('small copies: made about 480 wide, once, again when the source changes, and removed with their picture', { skip: process.platform !== 'win32' && 'the resizer is Windows’ own' }, () => {
  project('small'); card('small', 'ij90');
  const big = shot('ij90', 'wide screen.png', 3, png(1600, 1000));
  shot('ij90', 'clear.png', 2, png(900, 600, { alpha: true }));
  shot('ij90', 'solid.png', 2, png(900, 600, { alpha: true, shade: 255 }));
  shot('ij90', 'little.png', 1);
  const first = refresh('small');
  const copy = (name) => map.pictureFile('small', `p:ij90:${name}`, 'small');
  assert.equal(path.extname(copy('wide screen.png')), '.jpg');
  assert.deepEqual(map.imageSize(copy('wide screen.png')), [480, 300]);
  assert.equal(path.extname(copy('clear.png')), '.png', 'see-through parts stay see-through');
  assert.equal(path.extname(copy('solid.png')), '.jpg', 'a see-through channel that isn’t used doesn’t count');
  assert.equal(copy('little.png'), map.pictureFile('small', 'p:ij90:little.png', 'large'), 'already small');
  assert.equal(map.pictureFile('small', 'p:ij90:wide screen.png', 'large'), fs.realpathSync(big));
  const folder = path.join(map.mapDir('small'), 'small'), made = () => fs.readdirSync(folder).map((f) => [f, fs.statSync(path.join(folder, f)).mtimeMs]);
  const once = made();
  assert.equal(once.length, 3);
  assert.equal(map.refreshMapNow('small', { force: true }), false, 'a copy is not news to the page');
  assert.deepEqual(made(), once);
  assert.equal(map.readMap('small').v.split('-')[0], first.v.split('-')[0]);

  const was = copy('wide screen.png');
  shot('ij90', 'wide screen.png', 4, png(1200, 900, { shade: 20 }));
  refresh('small');
  assert.notEqual(copy('wide screen.png'), was);
  assert.deepEqual(map.imageSize(copy('wide screen.png')), [480, 360]);
  assert.ok(!fs.existsSync(was));

  fs.rmSync(big);
  refresh('small');
  assert.equal(made().length, 2, 'the copy left with its picture');
});

test('a picture that can’t be copied keeps its full file, and isn’t tried again until it changes', () => {
  const dir = path.join(tmp, 'copies'), src = path.join(tmp, 'broken.png');
  put(src, 'not a picture');
  let asked = 0;
  const run = (jobs) => { asked += jobs.length; return new Map(jobs.map((_, i) => [i, null])); };
  const wanted = [{ id: 'x', src, wide: 1000 }];
  assert.deepEqual(smallCopies(dir, wanted, { run }), { files: {}, made: 0, due: false });
  smallCopies(dir, wanted, { run });
  assert.equal(asked, 1);
  put(src, 'still not a picture, but changed');
  smallCopies(dir, wanted, { run });
  assert.equal(asked, 2);
  // A resizer that can't start writes nothing off.
  put(src, 'changed once more, and longer than before');
  assert.deepEqual(smallCopies(dir, wanted, { run: () => null }), { files: {}, made: 0, due: false });
  smallCopies(dir, wanted, { run });
  assert.equal(asked, 3);
});

test('a picture the resizer never reached is tried again, not written off', () => {
  const dir = path.join(tmp, 'cut');
  const wanted = ['a', 'b', 'c'].map((id) => { const src = path.join(tmp, `cut-${id}.png`); put(src, id); return { id, src, wide: 1000 }; });
  // Cut off after saying no to the first.
  assert.equal(smallCopies(dir, wanted, { run: () => new Map([[0, null]]) }).due, true);
  let again = 0;
  smallCopies(dir, wanted, { run: (jobs) => { again = jobs.length; return new Map(); } });
  assert.equal(again, 2);
});

test('only a few copies a refresh: the rest follow on later ones, even with nothing else new', { skip: process.platform !== 'win32' && 'the resizer is Windows’ own' }, () => {
  project('lots'); card('lots', 'kl12');
  for (let i = 1; i <= 43; i++) shot('kl12', `n${i}.png`, i, png(600, 400));
  const count = () => fs.readdirSync(path.join(map.mapDir('lots'), 'small')).length;
  map.refreshMapNow('lots');
  assert.equal(count(), 40);
  assert.equal(map.pictureFile('lots', 'p:kl12:n43.png', 'small').endsWith('.jpg'), true, 'the current one is among the first');
  const stored = () => fs.statSync(path.join(map.mapDir('lots'), 'pictures-seen.json')).mtimeMs, worked = stored();
  assert.equal(map.refreshMapNow('lots'), false);
  assert.equal(count(), 43);
  assert.equal(stored(), worked, 'only the copies: the map isn’t worked out again');
  assert.ok(map.pictureFile('lots', 'p:kl12:n1.png', 'small').endsWith('.jpg'));
  const state = () => fs.readFileSync(path.join(map.mapDir('lots'), 'state.json'), 'utf8'), after = state();
  assert.equal(map.refreshMapNow('lots'), false);
  assert.equal(state(), after, 'nothing left to do: no work');
});

test('areasOf takes a list of subjects and odd lead files in its stride', () => {
  const nodes = [{ id: 's', kind: 'part', main: 1 }, { id: 'i', kind: 'idea', sub: 's', open: 0, words: 'done with', t: 1 }];
  for (const set of [null, [], 'x', { s: null }, { s: { line: 7, current: {} } }]) {
    const { areas } = areasOf({ nodes, set });
    assert.equal(areas[0].line, '', 'nothing open: no line is invented');
  }
});
