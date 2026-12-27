// The project map's data (lib/project-map.mjs), on made-up projects: it works with no names file, does nothing when
// nothing changed, reads the team branch and not the folder, keeps places, leaves text as plain text without keys or
// folders, keeps the last good map when a source breaks, and serves only its own pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-map-'));
process.env.ATELIER_HOME = path.join(tmp, 'home');
process.env.ATELIER_NO_TICK = '1';
const HOME = process.env.ATELIER_HOME;
const map = await import('../lib/project-map.mjs');
const { readFiles } = map; // moves to lib/git.mjs (TEMPORARY in project-map.mjs)
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' || Buffer.isBuffer(text) ? text : JSON.stringify(text)); };
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
const png = (w, h) => { const b = Buffer.alloc(64); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

const EVIL = '<img src=x onerror=alert(1)> & "quotes"';
const RULINGS = `# Rulings

## R-1: The shop opens with one big green button. The owner said 'one big green button and nothing else' about it.
_2026-03-02 · owner, chat: 'keep the first page to one button'_

## R-2: Vans go out on Tuesdays and Fridays only.
_2026-03-04 · owner, chat_
`;

// One made-up project: a vegetable box shop on the team branch "v2".
function project(alias, { base = 'v2' } = {}) {
  const repo = path.join(tmp, 'repos', alias);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  for (const f of ['shop/basket.js', 'shop/account.js', 'shop/pay.js', 'vans/routes.py', 'vans/days.py', 'vans/map.py']) put(path.join(repo, f), '// made up\n');
  put(path.join(repo, 'atelier/RULINGS.md'), RULINGS);
  put(path.join(repo, 'atelier/research/routes.md'), '# How vans pick their way\n\nEvery van takes the shortest road that still passes the school before nine.\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  git(repo, 'branch', base);
  const repos = fs.existsSync(path.join(HOME, 'repos.json')) ? JSON.parse(fs.readFileSync(path.join(HOME, 'repos.json'))) : {};
  put(path.join(HOME, 'repos.json'), { ...repos, [alias]: repo });
  put(path.join(HOME, 'projects', `${alias}.json`), { alias, base, name: 'Greengate' });
  put(path.join(HOME, 'projects', alias, 'criteria.json'), { criteria: [{ id: 'AC-1', statement: 'Nobody gets a vegetable they are allergic to, ever, in any box', level: 'owner', status: 'approved', history: [{ at: '2026-03-01T00:00:00Z', status: 'approved' }] }] });
  put(path.join(HOME, 'projects', alias, 'checklist.json'), [{ n: 1, at: '2026-03-03T00:00:00Z', items: [
    { id: 'C-1', text: 'Swap one vegetable in the shop without calling', status: 'open' },
    { id: 'C-2', text: `The vans never wait ${EVIL}`, status: 'accepted', judgedAt: '2026-03-05T00:00:00Z' },
    { id: 'C-3', text: 'An accepted shop wish with no day kept', status: 'accepted' },
  ] }]);
  return repo;
}
const card = (alias, id, over = {}, body = 'Do it, as R-2 says.') => put(path.join(HOME, 'board', `${id}.md`),
  `---\n${Object.entries({ id, title: `Build the van route planner ${id}`, project: alias, role: 'builder', status: 'running', files: 'vans/**', for: 'C-2', created: '2026-03-04T00:00:00Z', updated: '2026-03-06T00:00:00Z', ...over }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}\n`);
const read = (alias, f) => fs.readFileSync(path.join(map.mapDir(alias), f), 'utf8');
const nodesBy = (m) => Object.fromEntries(m.nodes.map((n) => [n.id, n]));

test('with no names file there is a map worth looking at: folders as subjects, names of four words', () => {
  project('veg'); card('veg', 'ab12');
  put(path.join(HOME, 'runs', 'ab12', 'evidence', 'planner.png'), png(800, 600));
  put(path.join(HOME, 'runs', 'ab12', 'evidence', 'icon.png'), png(32, 32));
  put(path.join(HOME, 'projects', 'veg', 'chat.jsonl'), [
    { id: 't1', at: '2026-03-06T00:00:00Z', from: 'owner', text: 'Can the vans leave a bit earlier on Fridays?', files: [] },
    { id: 't2', at: '2026-03-06T01:00:00Z', from: 'lead', text: 'Yes they can, I will change the vans.', files: [] },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n');

  assert.equal(map.refreshMapNow('veg'), true, map.mapState('veg').problem);
  const m = map.readMap('veg'), n = nodesBy(m);
  assert.deepEqual(m.nodes.filter((x) => x.main).map((x) => x.name).sort(), ['Research', 'Shop', 'Vans']);
  assert.equal(n['C-1'].name, 'Swap one vegetable in');
  assert.equal(n['C-1'].sub, 's-shop');
  assert.equal(n['C-1'].open, 1);
  assert.equal(n['C-2'].sub, 's-vans');
  assert.equal(n['C-3'].t, 0, 'no day kept: no time is made up');
  assert.equal(n['R-1'].said, 1);
  assert.equal(n['R-1'].words, 'keep the first page to one button');
  assert.equal(n['R-2'].sub, 's-vans');
  assert.equal(n['d:atelier/research/routes.md'].name, 'How vans pick their');
  assert.match(n['d:atelier/research/routes.md'].line, /shortest road/);
  assert.equal(n.ab12.kind, 'task');
  assert.equal(n.ab12.state, 'working');
  assert.equal(n['m:t1'].kind, 'said');
  assert.ok(!m.nodes.some((x) => x.words?.includes('I will change')), 'only the owner’s words');
  assert.ok(n['p:ab12:planner.png'], 'a picture a task made');
  assert.ok(!n['p:ab12:icon.png'], 'icons say nothing');
  assert.ok(m.counts.undated >= 1);
  assert.equal(n['AC-1'], undefined);
  assert.equal(m.counts.unplaced, 1, 'the allergy wish names no folder and no task worked on it: counted, not guessed');
  for (const l of m.links) { assert.ok(l.why); assert.ok(n[l.a] && n[l.b]); }
  for (const x of m.nodes) {
    assert.ok(m.places.pc[x.id] && m.places.phone[x.id], `${x.id} has a place in Full`);
    assert.ok(m.simple.places.pc.at[x.id] && m.simple.places.phone.at[x.id], `${x.id} has a place in Simple`);
  }
});

test('nothing changed means no work, and a runner’s heartbeat is not a change', () => {
  const before = fs.statSync(path.join(map.mapDir('veg'), 'map.json')).mtimeMs, state = read('veg', 'state.json');
  assert.equal(map.refreshMapNow('veg'), false);
  card('veg', 'ab12', { heartbeat: '2026-03-06T05:00:00Z', cost_usd: 3 });
  assert.equal(map.refreshMapNow('veg'), false);
  assert.equal(fs.statSync(path.join(map.mapDir('veg'), 'map.json')).mtimeMs, before);
  assert.equal(read('veg', 'state.json'), state);
});

test('readMap: the same version says so, pictures get the given addresses, a new address is a new version', () => {
  const sign = (s) => (id, size) => `/pic/${s}/${size}/${encodeURIComponent(id)}`;
  const a = map.readMap('veg', { picture: sign('one') });
  const pic = a.nodes.find((n) => n.kind === 'pic');
  assert.equal(pic.small, `/pic/one/small/${encodeURIComponent(pic.id)}`);
  assert.equal(pic.large, `/pic/one/large/${encodeURIComponent(pic.id)}`);
  assert.deepEqual(map.readMap('veg', { picture: sign('one'), v: a.v }), { v: a.v, same: true });
  assert.notEqual(map.readMap('veg', { picture: sign('two'), v: a.v }).v, a.v);
  assert.equal(map.pictureFile('veg', pic.id), fs.realpathSync(path.join(HOME, 'runs', 'ab12', 'evidence', 'planner.png')));
  assert.equal(map.pictureFile('veg', 'C-1'), null);
  assert.equal(map.pictureFile('veg', '../../repos.json'), null);
  assert.ok(!JSON.stringify(a).includes(path.basename(tmp)), 'no folder of this PC in the answer');
});

test('before a first map: building, and no nodes', () => {
  const m = map.readMap('nobody');
  assert.equal(m.building, true);
  assert.deepEqual(m.nodes, []);
  assert.throws(() => map.readMap('../x'), /isn’t a project name/);
});

test('the team branch is read, not the folder on disk', () => {
  const repo = project('branch'); // checked out on main; the team works on v2
  put(path.join(repo, 'atelier/RULINGS.md'), RULINGS + '\n## R-3: Only on main, never on the team branch of the shop.\n_2026-03-09 · owner_\n');
  git(repo, 'commit', '-qam', 'on main');
  put(path.join(repo, 'atelier/RULINGS.md'), RULINGS + '\n## R-4: Not even saved, only in the shop folder.\n_2026-03-09 · owner_\n');
  map.refreshMapNow('branch');
  const ids = map.readMap('branch').nodes.map((n) => n.id);
  assert.ok(ids.includes('R-2'));
  assert.ok(!ids.includes('R-3') && !ids.includes('R-4'));
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout;
  assert.equal(status.trim(), 'M atelier/RULINGS.md', 'the project’s repo is left as it was');
});

test('untrusted text stays plain text; keys, addresses and folders are taken out', () => {
  const n = nodesBy(map.readMap('veg'));
  assert.equal(n['C-2'].words, `The vans never wait ${EVIL}`);
  assert.equal(map.scrub('write to ann@example.com'), 'write to an email address');
  assert.equal(map.scrub('see C:\\Users\\Ann Smith\\Documents\\shop\\a.txt now'), 'see a folder on your PC now');
  assert.equal(map.scrub('in /home/ann/shop and ~/notes/x'), 'in a folder on your PC and a folder on your PC');
  assert.ok(!map.scrub('key sk-ant-api03-abcdefghijklmnopqrstuvwx').includes('abcdefgh'));
  assert.ok(!map.scrub('token: hunter2hunter2').includes('hunter2'));
  assert.equal(map.scrub('the @types/node package and/or R-4'), 'the @types/node package and/or R-4');
  // Voice and payment keys use an underscore; others are one long run of letters and digits.
  const hex = 'a1b2c3d4e5f6'.repeat(4);
  for (const key of [`sk_${hex}`, ['sk', 'live', 'Made0Up1'.repeat(3)].join('_'), ['pk', 'test', 'madeup12'.repeat(2)].join('_'), ['rk', 'live', 'madeup34'.repeat(2)].join('_'),`key_${hex}`, 'k3j9x2m7q4w8e1r5t6y0u9i2o7p3a8s4d1f6g5h0', 'K3J9X2M7Q4W8E1R5T6Y0U9I2O7P3A8S4D1F6G5H0']) {
    assert.equal(map.scrub(`use ${key} for vans`).includes(key.slice(-12)), false, key);
  }
  for (const plain of ['see atelier/research/project-map-data.md and lib/project-map-place.mjs', 'task_status_from_the_board_is_stale_again', 'risk_assessment-2026 for the sk_test_folder', 'ticket ab12 and AC-25', 'internationalisationandlocalisationtogether']) {
    assert.equal(map.scrub(plain), plain);
  }
  assert.equal(map.scrub('it is in D:\\stuff now. Make the call answer in one second and show pictures w/ sound'), 'it is in a folder on your PC now. Make the call answer in one second and show pictures w/ sound');
});

// Every secret here is made up.
const SLASHED = 'wQ7rTzK9mXb2/Lp4NvC8sHd1+YfG6jUe3AoRi5Bk';

test('a key with slashes and a password said in a sentence are hidden', () => {
  for (const key of [SLASHED, 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', `${SLASHED.slice(0, 38)}==`]) {
    assert.equal(map.scrub(`the key ${key} is for vans`), 'the key (a key, hidden) is for vans', key);
  }
  assert.equal(map.scrub('my password is hunter2, so log in'), 'my password is (hidden), so log in');
  assert.equal(map.scrub('The Wi-Fi password for the shop is "Tr0ub4dor&3".'), 'The Wi-Fi password for the shop is "(hidden)".');
  assert.equal(map.scrub('the pin was 4821.'), 'the pin was (hidden).');
  assert.equal(map.scrub('his secret’s now p@ssword!'), 'his secret’s now (hidden)');
  assert.equal(map.scrub('pin: 4821 and token=abc123def'), 'pin: (hidden) and token=(hidden)');
  assert.equal(map.scrub('password: swordfish'), 'password: (hidden)');
});

test('a colon or an extra word before the password doesn’t let it through', () => {
  for (const lead of [
    'my password is: ', 'my password is : ', 'my password is:', 'the password was = ', 'my password is - ', 'my password is just ',
    'the password is currently ', 'the password is now set to: ', 'I changed the password to ', 'the password for my home wifi network is ',
  ]) assert.equal(map.scrub(`${lead}hunter2`), `${lead}(hidden)`, lead);
  assert.equal(map.scrub('the pin is: 4821'), 'the pin is: (hidden)');
  assert.equal(map.scrub('the password: is hunter2'), 'the password: is (hidden)');
  for (const plain of ['the password is: wrong', 'the password is just wrong', 'the pin is: 4 digits', 'the password is set to expire', 'I changed the password to something longer']) {
    assert.equal(map.scrub(plain), plain);
  }
});

test('ordinary words about passwords, tokens and paths stay readable', () => {
  for (const plain of [
    'token: keep and pin: 4 digits', 'the password is wrong', 'my pin is 4 digits long', 'the password is 8-character at least',
    'the token is base64 encoded', 'the secret is in the sauce', 'pin: the card to the board',
    'see src/components/V2/UserProfileCard3/index for it', 'docs/Phase2/DesignReviewNotes/FinalDraft',
  ]) assert.equal(map.scrub(plain), plain);
  for (const path of ['D:\\stuff', 'C:\\Users\\Ann Smith\\shop', 'C:/Users/Ann Smith/shop', '~/notes']) {
    assert.equal(map.scrub(`it is in ${path} now and/or later, w/ sound`), 'it is in a folder on your PC now and/or later, w/ sound', path);
  }
});

test('those secrets don’t reach the stored map', () => {
  project('pasted');
  put(path.join(HOME, 'projects', 'pasted', 'chat.jsonl'), [
    { id: 't1', at: '2026-03-06T00:00:00Z', from: 'owner', text: 'For the vans my password is hunter2, keep it safe.', files: [], about: { id: 'C-2' } },
    { id: 't2', at: '2026-03-06T01:00:00Z', from: 'owner', text: `The vans upload with ${SLASHED} every night.`, files: [], about: { id: 'C-2' } },
    { id: 't3', at: '2026-03-06T02:00:00Z', from: 'owner', text: 'Depot side: my password is: hunter3, do not lose it.', files: [], about: { id: 'C-2' } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n');
  card('pasted', 'pw12', { title: 'Vans password is hunter2' });
  assert.equal(map.refreshMapNow('pasted'), true, map.mapState('pasted').problem);
  const stored = read('pasted', 'map.json');
  assert.ok(stored.includes('keep it safe') && stored.includes('every night') && stored.includes('do not lose it'));
  assert.ok(!stored.includes('hunter2') && !stored.includes('hunter3') && !stored.includes(SLASHED.slice(0, 12)) && !stored.includes(SLASHED.slice(-12)));
});

test('an edited card is noticed, and a worker that dies says so rather than building for ever', async () => {
  project('edit'); card('edit', 'gh78', {}, 'Plain.');
  assert.equal(map.refreshMapNow('edit'), true);
  card('edit', 'gh78', {}, 'Now as R-1 says.');
  assert.equal(map.refreshMapNow('edit'), true, 'the card names a decision now');
  project('dies');
  const had = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = '--require=./no-such-file'; // the child can't start
  try { assert.equal(await map.refreshMap('dies'), false); } finally { if (had === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = had; }
  assert.equal(map.mapState('dies').building, false);
  assert.match(map.mapState('dies').problem, /try again/);
});

test('with a names file: its names and subjects, chosen pictures, heard words, and nothing outside the run folders', () => {
  project('named'); card('named', 'cd34', { status: 'done' });
  put(path.join(HOME, 'runs', 'cd34', 'evidence', 'shot.l.png'), png(900, 600));
  put(path.join(HOME, 'runs', 'cd34', 'evidence', 'shot.s.png'), png(420, 280));
  put(path.join(tmp, 'private.png'), png(900, 600));
  const names = {
    name: 'Greengate',
    subjects: [{ id: 'shop', name: 'The shop', is: 'Where people choose', paths: ['shop/'], pieces: [['Basket', ['shop/basket.js']]] }, { id: 'vans', name: 'Getting it there', paths: ['vans/'] }],
    ideas: { 'C-1': ['Swap without calling', 'shop'], 'C-3': [null] },
    rules: { 'R-1': ['One green button', 'shop'] },
    keys: { 'C-1': ['Swap a vegetable'], 'R-1': ['One button', 'The first page has one button.'] },
    heard: { 'R-1': 'one button' },
    pics: [
      { id: 'first', src: path.join(HOME, 'runs', 'cd34', 'evidence', 'shot.l.png'), name: 'The first box', sub: 'shop', big: 2 },
      { id: 'spy', src: path.join(tmp, 'private.png'), name: 'Not ours', sub: 'shop' },
      { id: 'up', src: '../../../../private.png', name: 'Not ours either', sub: 'shop' },
    ],
  };
  put(path.join(map.mapDir('named'), 'names.json'), names);
  assert.equal(map.refreshMapNow('named'), true, map.mapState('named').problem);
  const m = map.readMap('named'), n = nodesBy(m);
  assert.equal(n['C-1'].name, 'Swap without calling');
  assert.equal(n['C-1'].key, 'Swap a vegetable');
  assert.equal(n['C-3'], undefined, 'left off by the names file');
  assert.equal(n['R-1'].plain, 'The first page has one button.');
  assert.equal(n['R-2'].sub, 'vans', 'a decision made after the names file is placed by itself');
  assert.equal(n['shop.0'].kind, 'piece');
  assert.equal(m.simple.places.pc.at['shop.0'], undefined, 'pieces are Full only');
  assert.ok(m.simple.places.pc.at['q:R-1']);
  assert.deepEqual(m.simple.heard, { 'R-1': 'one button' });
  assert.ok(n.first && !n.spy && !n.up);
  assert.notEqual(map.pictureFile('named', 'first', 'small'), map.pictureFile('named', 'first', 'large'));
  assert.equal(JSON.parse(read('named', 'names.json')).name, 'Greengate', 'the names file is never written');
  assert.deepEqual(JSON.parse(read('named', 'names.json')), names);
});

test('things added and removed: nothing that was placed moves, in the stored map', () => {
  const a = map.readMap('named');
  const rounds = JSON.parse(fs.readFileSync(path.join(HOME, 'projects', 'named', 'checklist.json')));
  rounds[0].items = rounds[0].items.filter((i) => i.id !== 'C-2');
  rounds[0].items.push(...Array.from({ length: 12 }, (_, i) => ({ id: `C-${10 + i}`, text: `New shop wish number ${i} for the basket`, status: 'open' })));
  put(path.join(HOME, 'projects', 'named', 'checklist.json'), rounds);
  assert.equal(map.refreshMapNow('named'), true);
  const b = map.readMap('named');
  assert.equal(nodesBy(b)['C-2'], undefined);
  assert.ok(nodesBy(b)['C-21']);
  const moved = (x, y) => Object.keys(x).filter((id) => y[id] && (x[id][0] !== y[id][0] || x[id][1] !== y[id][1]));
  assert.deepEqual(moved(a.places.pc, b.places.pc), []);
  assert.deepEqual(moved(a.simple.places.pc.at, b.simple.places.pc.at), []);
  assert.deepEqual(moved(a.simple.places.phone.at, b.simple.places.phone.at), []);
});

test('a broken source leaves the last good map and says why in one sentence', () => {
  const good = map.readMap('named'), file = path.join(HOME, 'projects', 'named', 'checklist.json'), was = fs.readFileSync(file);
  put(file, '[{ half');
  assert.equal(map.refreshMapNow('named'), false);
  const m = map.readMap('named');
  assert.match(m.problem, /checklist\.json isn’t valid/);
  assert.equal(m.nodes.length, good.nodes.length);
  assert.notEqual(m.v, good.v, 'an open page hears of the problem');
  assert.ok(!m.problem.includes(path.basename(tmp)));
  put(file, was);
  map.refreshMapNow('named', { force: true });
  assert.equal(map.readMap('named').problem, undefined);
});

test('a team branch that isn’t there is a problem, not an empty map', () => {
  project('gone');
  put(path.join(HOME, 'projects', 'gone.json'), { alias: 'gone', base: 'v9' });
  assert.equal(map.refreshMapNow('gone'), false);
  assert.match(map.mapState('gone').problem, /team branch \(v9\)/);
  assert.equal(map.mapState('gone').building, false);
});

test('refreshMap works it out in a child process and says whether it changed', async () => {
  project('child');
  const [a, b] = await Promise.all([map.refreshMap('child'), map.refreshMap('child')]);
  assert.equal(a, true, map.mapState('child').problem);
  assert.equal(b, true, 'asked twice at once: one piece of work');
  assert.ok(map.readMap('child').nodes.length > 5);
  assert.equal(await map.refreshMap('child'), false);
  assert.equal(map.mapState('child').building, false);
});

test('unnamed subjects stay as first drawn when folders grow, a new folder is added, and stopped work leaves', () => {
  const repo = project('grow'); card('grow', 'ef56');
  map.refreshMapNow('grow');
  const a = map.readMap('grow'), subs = (m) => m.nodes.filter((n) => n.main).map((n) => n.id).sort();
  assert.ok(nodesBy(a).ef56);
  for (let i = 0; i < 30; i++) put(path.join(repo, 'shop', 'screens', `s${i}.js`), '//\n');
  for (const f of ['bikes/a.js', 'bikes/b.js']) put(path.join(repo, f), '//\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'grew'); git(repo, 'branch', '-f', 'v2');
  card('grow', 'ef56', { status: 'paused', reason: 'stopped by the owner' });
  card('grow', 'gh78', { files: 'bikes/**', title: 'Fit the bikes with baskets' });
  assert.equal(map.refreshMapNow('grow'), true, map.mapState('grow').problem);
  const b = map.readMap('grow');
  assert.equal(nodesBy(b).ef56, undefined);
  assert.deepEqual(subs(b), [...subs(a), 's-bikes'].sort());
  for (const id of Object.keys(a.places.pc)) if (b.places.pc[id]) assert.deepEqual(b.places.pc[id].slice(0, 2), a.places.pc[id].slice(0, 2), id);
});

// Papers whose names and contents are the awkward cases for reading many files from git at once: a space, letters that
// aren't English, an empty file, and (in the second project) no rulings file at all. Dates are fixed so the map comes out
// the same every time.
const PAPERS = {
  'atelier/research/two words.md': '# Two words in a name\n\nThe vans can still find this paper although its name has a space.\n',
  'docs/research/café tour.md': '# Café tour\r\n\r\nEvery café on the round gets its box before the doors open.\r\n',
  'docs/research/stops.md': '# Where the vans stop\n\nThe van waits two minutes at each door and then moves on to the next.\n',
  'research/배달 길.md':'# 배달 길\n\nThe delivery road goes past the school and the old market every day.\n',
  'research/empty.md': '',
};
function awkward(alias) {
  const had = { ...process.env };
  process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = '2026-03-02T12:00:00Z';
  try {
    const repo = project(alias);
    for (const [f, text] of Object.entries(PAPERS)) put(path.join(repo, f), text);
    git(repo, '-c', 'core.autocrlf=false', 'add', '-A'); git(repo, 'commit', '-qm', 'papers'); git(repo, 'branch', '-f', 'v2');
    return repo;
  } finally {
    for (const k of ['GIT_AUTHOR_DATE', 'GIT_COMMITTER_DATE']) if (had[k] === undefined) delete process.env[k]; else process.env[k] = had[k];
  }
}
const NOW = Date.parse('2026-03-07T00:00:00Z');

test('the map is the same as when each file was read on its own', () => {
  awkward('same');
  assert.equal(map.refreshMapNow('same', { now: NOW }), true, map.mapState('same').problem);
  const m = map.readMap('same'), n = nodesBy(m);
  for (const f of Object.keys(PAPERS)) assert.ok(n[`d:${f}`], f);
  assert.match(n['d:docs/research/café tour.md'].line, /gets its box/);
  assert.equal(n['d:research/empty.md'].line, '');
  // Worked out by the code that ran one `git show` per file. A deliberate change to what a map says moves it: then take
  // the new value.
  assert.equal(m.v, '9f969c0ec4ece80e');
});

test('git starts five times for a first map and three for one of the same commit, however many files', () => {
  const trace = path.join(tmp, 'git-trace.jsonl');
  const starts = (alias) => {
    fs.rmSync(trace, { force: true });
    process.env.GIT_TRACE2_EVENT = trace;
    try { map.refreshMapNow(alias, { force: true, now: NOW }); } finally { delete process.env.GIT_TRACE2_EVENT; }
    assert.equal(map.mapState(alias).problem, undefined);
    return fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes('"event":"start"')).length;
  };
  const forget = (alias) => fs.rmSync(path.join(map.mapDir(alias), 'history.json'), { force: true });
  // for-each-ref, ls-tree, the papers' first days, the rulings' first days, every file in one cat-file.
  forget('same');
  assert.equal(starts('same'), 5);
  assert.equal(starts('same'), 3, 'the same commit: its history is not walked again');
  const repo = awkward('many');
  for (let i = 0; i < 30; i++) put(path.join(repo, `research/paper ${i}.md`), `# Paper ${i}\n`);
  git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'many'); git(repo, 'branch', '-f', 'v2');
  assert.equal(starts('many'), 5);
  assert.ok(map.readMap('many').nodes.filter((x) => x.kind === 'doc').length > 30);
});

test('history kept from an earlier commit gives the same map as walking it all again', () => {
  const repo = awkward('later');
  const save = (msg, day) => {
    process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = `${day}T12:00:00Z`;
    try { git(repo, 'add', '-A'); git(repo, 'commit', '-qm', msg); git(repo, 'branch', '-f', 'v2'); } finally { delete process.env.GIT_AUTHOR_DATE; delete process.env.GIT_COMMITTER_DATE; }
  };
  const history = path.join(map.mapDir('later'), 'history.json');
  const times = () => Object.fromEntries(map.readMap('later').nodes.filter((x) => x.kind === 'doc' || x.kind === 'rule').map((x) => [x.id, x.t]));
  const refresh = () => { map.refreshMapNow('later', { force: true, now: NOW }); assert.equal(map.mapState('later').problem, undefined); return times(); };
  refresh();
  // A renamed paper keeps its first day; a new paper and a new decision get theirs.
  git(repo, 'mv', 'research/배달 길.md', 'research/road.md');
  put(path.join(repo, 'research/new.md'), '# A new one\n');
  put(path.join(repo, 'atelier/RULINGS.md'), `${RULINGS}\n## R-3: The shop vans are painted green from now on.\n_2026-03-05 · owner_\n`);
  save('later', '2026-03-05');
  const onward = refresh();
  assert.equal(onward['d:research/road.md'], Date.parse('2026-03-02T12:00:00Z'));
  assert.equal(onward['R-3'], Date.parse('2026-03-05T12:00:00Z'));
  fs.rmSync(history);
  assert.deepEqual(refresh(), onward);
  // A rewritten branch: what was kept is for a commit that is no longer on it, so it is not used.
  git(repo, 'reset', '-q', '--soft', 'HEAD~1');
  save('rewritten', '2026-03-06');
  assert.equal(refresh()['R-3'], Date.parse('2026-03-06T12:00:00Z'));
});

test('many files are read as git show reads each one, and a missing one is left out', () => {
  const repo = awkward('files');
  const asked = [...Object.keys(PAPERS), 'atelier/RULINGS.md', 'research/not there.md', 'research'];
  const got = readFiles(repo, 'v2', asked);
  for (const f of [...Object.keys(PAPERS), 'atelier/RULINGS.md']) {
    assert.equal(got.get(f), spawnSync('git', ['show', `v2:${f}`], { cwd: repo, encoding: 'utf8' }).stdout, f);
  }
  assert.equal(got.size, 6, 'no entry for a missing file or a folder');
  assert.equal(readFiles(path.join(tmp, 'nowhere'), 'v2', ['a']), null);
});

test('a picture’s shape is read from its own header', () => {
  const f = path.join(tmp, 'x.png'); put(f, png(640, 480));
  assert.deepEqual(map.imageSize(f), [640, 480]);
  put(f, 'not a picture at all, only words here');
  assert.equal(map.imageSize(f), null);
});
