// What the lead does with areas and notes on pictures (round 9, C-65 and C-66; `atelier area`, `atelier note`), on
// made-up projects: a lead sets a line and the current picture, reads the owner's notes, takes one up and sends the
// changed picture, both with its own shell and through the drop folder under the agents' account; a picture from a
// task's own clone is accepted, one that isn't the project's is not; no command writes, reopens or closes a note;
// the agents' view holds the open notes' pictures and drops them once closed. Runs the real CLI in a throwaway
// ATELIER_HOME; no agent ever starts.
//   node --test test/area-commands.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-areacmd-')));
const HOME = path.join(tmp, 'home');
const AGENT_ROOT = path.join(tmp, 'agent');
const VIEW = path.join(AGENT_ROOT, 'view');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
for (const k of ['ATELIER_ROLE', 'ATELIER_TASK', 'ATELIER_PROJECT', 'ATELIER_AGENT', 'ATELIER_ROOT']) delete process.env[k];
fs.mkdirSync(HOME, { recursive: true });
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ agentRoot: AGENT_ROOT }));
const notes = await import('../lib/picture-notes.mjs');
const owner = await import('../lib/owner.mjs');
const map = await import('../lib/project-map.mjs');
const view = await import('../lib/view.mjs');
const ingest = await import('../lib/ingest.mjs');
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a copy may still hold a file */ } });

const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)); return file; };
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
function png(w, h, shade = 90) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.alloc(1 + w * 3, shade); row[0] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const card = (alias, id) => put(path.join(HOME, 'board', `${id}.md`),
  `---\nid: ${id}\ntitle: Build the van route planner ${id}\nproject: ${alias}\nrole: builder\nstatus: paused\nfiles: vans/**\ncreated: 2026-03-04T00:00:00Z\nupdated: 2026-03-06T00:00:00Z\n---\nPlain.\n`);
const proof = (id, name, shade) => put(path.join(AGENT_ROOT, 'runs', id, 'evidence', name), png(320, 240, shade));

// A project with one task and two pictures of it on its map.
function project(alias, task) {
  const repo = path.join(tmp, 'repos', alias);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  put(path.join(repo, 'vans', 'routes.py'), '# made up\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  const reposFile = path.join(HOME, 'repos.json');
  put(reposFile, { ...(fs.existsSync(reposFile) ? JSON.parse(fs.readFileSync(reposFile)) : {}), [alias]: repo });
  put(path.join(HOME, 'projects', `${alias}.json`), { alias, repo, base: 'main', name: 'Greengate', roster: [], gates: {} });
  put(path.join(map.mapDir(alias), 'names.json'), { subjects: [{ id: 'vans', name: 'Getting it there', paths: ['vans/'] }, { id: 'later', name: 'Later', paths: [] }] });
  card(alias, task);
  const older = proof(task, 'first.png', 40);
  fs.utimesSync(older, new Date('2026-03-04'), new Date('2026-03-04'));
  proof(task, 'second.png', 200);
  map.refreshMapNow(alias, { force: true });
  const area = map.readMap(alias).areas.find(a => a.id === 'vans');
  assert.equal(area.pics.length, 1, 'the made-up project has two pictures on its map');
  return { repo, current: area.current, other: area.pics[0] };
}
const van = project('van', 'ab12');
project('other', 'zz99');

const addNote = (alias, picture, text = 'Make this button bigger') => owner.asOwner(() => notes.add(alias, { area: 'vans', picture, spot: { x: 0.2, y: 0.3, w: 0.1, h: 0.1 }, text, seen: notes.pictureSeen(alias, picture) }));
const noteOf = (alias, id) => notes.get(alias, id);
const set = () => JSON.parse(fs.readFileSync(path.join(map.mapDir('van'), 'areas.json'), 'utf8'));

// The real CLI. agent: as a lead under the agents' account, with the owner side ingesting each drop as it appears.
function cli(argv, { alias = 'van', role = 'lead', agent = false, cwd = tmp } = {}) {
  const env = {
    SystemRoot: process.env.SystemRoot || '', Path: process.env.PATH || process.env.Path || '', PATH: process.env.PATH || process.env.Path || '',
    ...(agent ? { ATELIER_AGENT: '1', ATELIER_HOME: AGENT_ROOT, ATELIER_VIEW: VIEW } : { ATELIER_HOME: HOME, ATELIER_NO_TICK: '1' }),
    ...(role === 'lead' ? { ATELIER_ROLE: 'lead', ATELIER_PROJECT: alias } : role ? { ATELIER_TASK: role, ATELIER_PROJECT: alias } : {}),
  };
  return new Promise(resolve => {
    const child = spawn(process.execPath, [CLI, ...argv], { env, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const drops = [], seen = new Set();
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    const run = path.join(AGENT_ROOT, 'runs', `lead-${alias}`);
    const poll = agent && setInterval(() => {
      let names = [];
      try { names = fs.readdirSync(path.join(run, 'out')).filter(n => !n.endsWith('.tmp') && !seen.has(n)); } catch { return; }
      if (!names.length) return;
      for (const n of names) { seen.add(n); drops.push(JSON.parse(fs.readFileSync(path.join(run, 'out', n), 'utf8'))); }
      ingest.ingestRun(run);
    }, 40);
    child.on('close', code => { clearInterval(poll); resolve({ code, out: out.trim(), err: err.trim(), drops }); });
  });
}
const ok = r => { assert.equal(r.code, 0, r.err || r.out); return r; };
const refused = (r, why) => { assert.notEqual(r.code, 0, r.out); assert.match(r.err, why); return r; };

test('the lead lists the areas and sets a line and the current picture', async () => {
  const list = ok(await cli(['area', 'van']));
  assert.match(list.out, new RegExp(`vans  Getting it there: .*\\[now: ${van.current.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`));
  ok(await cli(['area', 'van', 'vans', '--line', 'Redrawing the delivery map', '--current', van.other]));
  assert.deepEqual(set(), { vans: { line: 'Redrawing the delivery map', current: van.other } });
  const one = ok(await cli(['area', 'van', 'vans']));
  assert.match(one.out, /vans {2}Getting it there: Redrawing the delivery map/, 'shown before the map refreshes');
  assert.ok(one.out.indexOf(van.other) < one.out.indexOf(van.current), 'the chosen picture is the design now');
  map.refreshMapNow('van', { force: true });
  const area = map.readMap('van').areas.find(a => a.id === 'vans');
  assert.equal(area.line, 'Redrawing the delivery map');
  assert.equal(area.current, van.other);
  ok(await cli(['area', 'van', 'vans', '--line', 'auto', '--current', 'auto']));
  assert.deepEqual(set(), {});
});

test('an area change is the lead’s alone, and a wrong one changes nothing', async () => {
  ok(await cli(['area', 'van', 'vans', '--line', 'Kept as it is']));
  refused(await cli(['area', 'van', 'vans', '--line', 'Mine now'], { role: 'ab12' }), /only the van lead/);
  refused(await cli(['area', 'van', 'vans', '--line', 'Mine now'], { role: '' }), /only the van lead/);
  refused(await cli(['area', 'van', 'vans', '--line', 'one two three four five six seven eight']), /seven words at most/);
  refused(await cli(['area', 'van', 'shed', '--line', 'Nothing']), /no area "shed"/);
  refused(await cli(['area', 'van', 'vans', '--current', 'pic:not-here']), /isn't one of this area's/);
  refused(await cli(['area', 'van', 'vans', '--line']), /needs a value/);
  refused(await cli(['area', 'van', '--line', 'Which one']), /say which area/);
  assert.deepEqual(set(), { vans: { line: 'Kept as it is' } });
  put(path.join(map.mapDir('van'), 'areas.json'), '{ broken');
  refused(await cli(['area', 'van', 'vans', '--line', 'Over it']), /can't be read, so nothing was changed/);
  fs.rmSync(path.join(map.mapDir('van'), 'areas.json'));
});

test('the lead reads a note, takes it up and sends the changed picture', async () => {
  const n = addNote('van', van.current);
  const read = ok(await cli(['note', 'van']));
  assert.match(read.out, new RegExp(`PICTURE NOTE ${n.id} \\(sent\\)[\\s\\S]*The owner: Make this button bigger[\\s\\S]*Picture as marked: .+-before\\.png`));
  ok(await cli(['note', 'van', 'working', n.id, 'ab12']));
  assert.equal(noteOf('van', n.id).task, 'ab12');
  const better = proof('ab12', 'better.png', 120);
  const r = ok(await cli(['note', 'van', 'changed', n.id, better, '--text', 'Made it twice as big']));
  assert.match(r.out, /the changed picture is with the owner/);
  const now = noteOf('van', n.id);
  assert.equal(now.state, 'changed');
  assert.equal(now.thread.at(-1).text, 'Made it twice as big');
  assert.ok(fs.readFileSync(notes.noteFile('van', n.id, 'after')).equals(fs.readFileSync(better)));
  assert.deepEqual(fs.readdirSync(map.mapDir('van')).filter(f => f.startsWith('incoming-')), [], 'the passing copy is gone');
  assert.match(ok(await cli(['note', 'van', 'show', n.id])).out, /\(changed\)[\s\S]*Last changed picture sent:/);
});

test('only this project’s lead answers a note, and nothing writes, reopens or closes one', async () => {
  const n = addNote('van', van.current, 'Wider please');
  const file = proof('ab12', 'wider.png', 130);
  for (const role of ['ab12', '']) {
    refused(await cli(['note', 'van', 'working', n.id, 'ab12'], { role }), /only the van lead/);
    refused(await cli(['note', 'van', 'changed', n.id, file], { role }), /only the van lead/);
  }
  refused(await cli(['note', 'van', 'working', n.id, 'ab12'], { alias: 'other' }), /only the van lead/);
  for (const verb of ['add', 'again', 'close']) {
    refused(await cli(['note', 'van', verb, n.id]), /owner's, in the dashboard/);
    refused(await cli(['note', 'van', verb, n.id], { agent: true }), /needs the owner/);
  }
  refused(await cli(['note', 'van', 'working', n.id, 'zz99']), /no task zz99 in this project/);
  refused(await cli(['note', 'van', 'changed', n.id, proof('zz99', 'theirs.png', 10)]), /isn’t one of this project’s own pictures/);
  refused(await cli(['note', 'van', 'changed', n.id, put(path.join(tmp, 'loose.png'), png(10, 10))]), /isn’t one of this project’s own pictures/);
  refused(await cli(['note', 'van', 'changed', n.id, path.join(tmp, 'nothing.png')]), /isn't there/);
  assert.equal(noteOf('van', n.id).state, 'sent');
});

test('the view holds the open notes and their pictures, and drops them once closed', async () => {
  const theirs = map.readMap('other').areas.find(a => a.id === 'vans').current;
  const mine = addNote('van', van.current, 'Darker'), other = addNote('other', theirs);
  view.publish(VIEW);
  const at = (alias, f) => path.join(VIEW, 'projects', alias, 'picture-notes', f);
  assert.ok(fs.existsSync(at('van', mine.before)));
  assert.ok(fs.readFileSync(at('other', other.before)).equals(fs.readFileSync(notes.noteFile('other', other.id, 'before'))));
  assert.ok(!fs.existsSync(path.join(VIEW, 'projects', 'van', 'map')), 'only the list of areas, not the map');
  const read = ok(await cli(['note', 'van', 'show', mine.id], { agent: true }));
  assert.ok(read.out.includes(`Picture as marked: ${at('van', mine.before)}`), read.out);
  assert.match(ok(await cli(['area', 'van'], { agent: true })).out, /vans {2}Getting it there/);
  owner.asOwner(() => notes.close('van', mine.id, { version: noteOf('van', mine.id).version }));
  view.publish(VIEW);
  assert.ok(!fs.existsSync(at('van', mine.before)), 'a closed note’s pictures leave the view');
  assert.ok(fs.existsSync(at('other', other.before)));
  fs.rmSync(path.join(HOME, 'projects', 'other', 'picture-notes.json'));
  view.publish(VIEW);
  assert.ok(!fs.existsSync(at('other', other.before)), 'and so does what is gone');
});

test('a lead under the agents’ account does the same through its drop folder', async () => {
  view.publish(VIEW);
  const set1 = ok(await cli(['area', 'van', 'vans', '--line', 'New delivery screens', '--current', van.other], { agent: true }));
  assert.equal(set1.drops[0].kind, 'area');
  assert.deepEqual(set(), { vans: { line: 'New delivery screens', current: van.other } });
  refused(await cli(['area', 'van', 'shed', '--line', 'Nothing'], { agent: true }), /no area "shed"/);
  refused(await cli(['area', 'other', 'vans', '--line', 'Theirs'], { agent: true }), /you can't change other/);

  const n = addNote('van', van.current, 'Rounder corners');
  view.publish(VIEW);
  ok(await cli(['note', 'van', 'working', n.id, 'ab12'], { agent: true }));
  assert.equal(noteOf('van', n.id).state, 'working');
  // The task's own clone, which lib/picture-notes.mjs itself would refuse.
  const inClone = put(path.join(AGENT_ROOT, 'clones', 'van', 'ab12', 'design', 'round.png'), png(64, 64, 70));
  const r = ok(await cli(['note', 'van', 'changed', n.id, path.join('design', 'round.png'), '--text', 'Rounded them'], { agent: true, cwd: path.join(AGENT_ROOT, 'clones', 'van', 'ab12') }));
  assert.equal(r.drops[0].file, inClone);
  assert.equal(noteOf('van', n.id).state, 'changed');
  assert.ok(fs.readFileSync(notes.noteFile('van', n.id, 'after')).equals(fs.readFileSync(inClone)));

  for (const file of [
    put(path.join(AGENT_ROOT, 'clones', 'other', 'zz99', 'theirs.png'), png(8, 8)),
    put(path.join(AGENT_ROOT, 'clones', 'van', 'zz99', 'planted.png'), png(8, 8)),
    put(path.join(AGENT_ROOT, 'view', 'peek.png'), png(8, 8)),
  ]) refused(await cli(['note', 'van', 'changed', n.id, file], { agent: true }), /isn’t one of this project’s own pictures/);
  const outside = path.join(tmp, 'outside');
  put(path.join(outside, 'secret.png'), png(8, 8));
  const link = path.join(AGENT_ROOT, 'runs', 'ab12', 'evidence', 'link');
  fs.symlinkSync(outside, link, 'junction');
  refused(await cli(['note', 'van', 'changed', n.id, path.join(link, 'secret.png')], { agent: true }), /link or junction/);
});
