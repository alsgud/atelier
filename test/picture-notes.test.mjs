// Notes on a spot of a picture (lib/picture-notes.mjs, C-66), on made-up projects: every state and every refusal.
// Only the owner can write, reopen or close one; an old version changes nothing; a picture that isn't the project's
// own is refused; a note keeps its pictures; two written at once both survive; the lead's real watch hears it as the
// owner's. Runs in a throwaway ATELIER_HOME; no agent ever starts.
//   node --test test/picture-notes.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-notes-')));
const HOME = path.join(tmp, 'home');
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_ROLE; delete process.env.ATELIER_TASK; delete process.env.ATELIER_PROJECT; delete process.env.ATELIER_AGENT;
const notes = await import('../lib/picture-notes.mjs');
const owner = await import('../lib/owner.mjs');
const events = await import('../lib/events.mjs');
const map = await import('../lib/project-map.mjs');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [];
after(() => {
  for (const c of children) if (c.exitCode === null) c.kill();
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a copy may still hold a file */ }
});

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
const shot = (id, name, bytes = png(640, 480)) => put(path.join(HOME, 'runs', id, 'evidence', name), bytes);

// A project with one task and one picture on its map.
function project(alias, task) {
  const repo = path.join(tmp, 'repos', alias);
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  put(path.join(repo, 'vans', 'routes.py'), '# made up\n');
  git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  const reposFile = path.join(HOME, 'repos.json');
  put(reposFile, { ...(fs.existsSync(reposFile) ? JSON.parse(fs.readFileSync(reposFile)) : {}), [alias]: repo });
  put(path.join(HOME, 'projects', `${alias}.json`), { alias, repo, base: 'main', name: 'Greengate', roster: [], gates: {}, overrules: [] });
  put(path.join(map.mapDir(alias), 'names.json'), { subjects: [{ id: 'vans', name: 'Getting it there', paths: ['vans/'] }, { id: 'later', name: 'Later', paths: [] }] });
  card(alias, task);
  const source = shot(task, 'screen.png');
  map.refreshMapNow(alias, { force: true });
  const area = map.readMap(alias).areas.find(a => a.id === 'vans');
  assert.ok(area.current, 'the made-up project has a picture on its map');
  return { repo, source, picture: area.current };
}

// The owner's Activity line, worded by the dashboard's own functions.
const APP = fs.readFileSync(path.join(ROOT, 'dashboard', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const part = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return APP.slice(a, b); };
const words = APP.slice(APP.indexOf('const EVENT_WORD ='), APP.indexOf('\n}\n', APP.indexOf('\nfunction eventWords(')) + 3);
const eventSay = new Function('state', `${part('const cap1 =', 'const PHASES')}\n${words}\nreturn eventSay;`)({ projects: [] });
const activity = e => { const s = eventSay({ ...e, task: null }); return `${s.w} ${s.text}`; };

const SPOT = { x: 0.25, y: 0.5, w: 0.1, h: 0.1 };
const van = project('van', 'ab12');
const other = project('other', 'zz99');
const as = fn => owner.asOwner(fn);
const add = (alias = 'van', picture = van.picture, more = {}) => as(() => notes.add(alias, { area: 'vans', picture, spot: SPOT, text: 'Make this button bigger', seen: seen(alias, picture), ...more }));
// What the screen takes along with a picture it shows. Nothing for a name that isn't one.
function seen(alias, picture) { try { return notes.pictureSeen(alias, picture); } catch { return null; } }
const logged = type => events.history().filter(e => e.type === type);
const stored = () => fs.readFileSync(path.join(HOME, 'projects', 'van', 'picture-notes.json'), 'utf8');

test('a note goes sent, being worked on, changed, sent again, changed and closed, keeping its pictures', async () => {
  const n = add('van', van.picture, { text: '  Make this\r\nbutton bigger  ' });
  assert.deepEqual(Object.keys(n), ['id', 'area', 'picture', 'spot', 'text', 'state', 'at', 'before', 'thread', 'version']);
  assert.deepEqual([n.id, n.area, n.state, n.text], ['N-1', 'vans', 'sent', 'Make this\nbutton bigger']);
  assert.deepEqual(n.spot, SPOT);
  const before = notes.noteFile('van', n.id, 'before');
  assert.deepEqual(fs.readFileSync(before), fs.readFileSync(van.source));

  const said = logged('owner-note').at(-1);
  assert.deepEqual([said.actor, said.project, said.id], ['owner', 'van', 'van']);
  assert.match(said.msg, /^Picture note N-1 on “Getting it there”: “Make this button bigger” \(details: area vans; spot 25% from the left, 50% from the top, 10% wide, 10% high; picture: /);
  assert.ok(said.msg.includes(before), 'the lead is told where the picture is');
  assert.equal(said.msg.includes('close-up: '), process.platform === 'win32');
  assert.equal(activity(said), 'Owner note: Picture note on “Getting it there”: “Make this button bigger”');

  const w = notes.working('van', n.id, 'ab12');
  assert.deepEqual([w.state, w.task], ['working', 'ab12']);
  assert.notEqual(w.version, n.version);

  // Deleted at its source: the note still has the picture as it was marked.
  const bytes = fs.readFileSync(van.source);
  fs.rmSync(van.source);
  assert.deepEqual(fs.readFileSync(notes.noteFile('van', n.id, 'before')), bytes);
  fs.writeFileSync(van.source, bytes);

  const c = notes.changed('van', n.id, { file: shot('ab12', 'bigger.png', png(640, 480, 200)), text: 'Bigger now' });
  assert.deepEqual([c.state, c.after], ['changed', 'N-1-after-1.png']);
  assert.deepEqual(c.thread.map(t => [t.from, t.text]), [['lead', 'Bigger now']]);
  assert.deepEqual(fs.readFileSync(notes.noteFile('van', n.id, 'before')), bytes, 'before is unchanged');
  assert.throws(() => notes.working('van', n.id, 'ab12'), /waiting for the owner/);

  const sends = logged('owner-note').length;
  const r = as(() => notes.again('van', n.id, 'Still too small', { version: c.version }));
  assert.deepEqual([r.state, r.task, r.after], ['sent', undefined, 'N-1-after-1.png']);
  assert.deepEqual(r.thread.map(t => t.from), ['lead', 'owner']);
  assert.equal(logged('owner-note').length, sends + 1);
  assert.match(logged('owner-note').at(-1).msg, /^Picture note N-1, not right yet, on .*“Still too small”/);
  assert.equal(logged('owner-note').at(-1).actor, 'owner');
  assert.equal(activity(logged('owner-note').at(-1)), 'Owner note: Picture note, not right yet, on “Getting it there”: “Still too small”');

  const c2 = notes.changed('van', n.id, { file: put(path.join(van.repo, 'shots', 'v2.png'), png(20, 20)) });
  assert.equal(c2.after, 'N-1-after-2.png');
  const done = as(() => notes.close('van', n.id, { version: c2.version }));
  assert.equal(done.state, 'closed');
  assert.equal(logged('picture-note-closed').at(-1).actor, 'owner');
  assert.equal(notes.list('van').find(x => x.id === n.id).state, 'closed');

  // Closed is final.
  const was = stored();
  assert.throws(() => as(() => notes.again('van', n.id, 'More', { version: done.version })), e => e.code === 'gone');
  assert.throws(() => as(() => notes.close('van', n.id, { version: done.version })), e => e.code === 'gone');
  assert.throws(() => notes.working('van', n.id, 'ab12'), /closed/);
  assert.throws(() => notes.changed('van', n.id, { file: van.source }), /closed/);
  assert.equal(stored(), was);
});

test('an old or missing version changes nothing', () => {
  const n = add();
  const c = notes.changed('van', n.id, { file: van.source });
  const was = stored(), count = logged('owner-note').length;
  for (const version of [undefined, '', n.version, 'nonsense']) {
    assert.throws(() => as(() => notes.again('van', n.id, 'No', { version })), e => e.code === 'changed');
    assert.throws(() => as(() => notes.close('van', n.id, { version })), e => e.code === 'changed');
  }
  assert.throws(() => as(() => notes.again('van', n.id, 'No')), e => e.status === 409);
  assert.throws(() => as(() => notes.close('van', 'N-999', { version: c.version })), e => e.code === 'gone');
  assert.equal(stored(), was);
  assert.equal(logged('owner-note').length, count);
  // A newer picture from the lead makes the owner's answer to the older one old.
  notes.changed('van', n.id, { file: van.source });
  assert.throws(() => as(() => notes.close('van', n.id, { version: c.version })), e => e.code === 'changed');
});

test('"again" is for a changed picture; a note nobody has acted on can be taken back', () => {
  const n = add();
  assert.throws(() => as(() => notes.again('van', n.id, 'No', { version: n.version })), e => e.code === 'changed');
  assert.equal(as(() => notes.close('van', n.id, { version: n.version })).state, 'closed');
});

test('words, spot, project, area and task are checked, and a refusal stores and sends nothing', () => {
  const { id } = add();
  const was = stored(), count = logged('owner-note').length;
  const refused = (more, why) => assert.throws(() => add('van', van.picture, more), why);
  refused({ text: '   ' }, /Write what should change/);
  refused({ text: 7 }, /must be text/);
  refused({ text: 'x'.repeat(notes.MAX_TEXT + 1) }, /over 4000/);
  for (const spot of [undefined, null, { x: 0, y: 0 }, { ...SPOT, x: -0.1 }, { ...SPOT, w: 0 }, { ...SPOT, x: 0.95 }, { ...SPOT, h: NaN }, { ...SPOT, y: '0.5' }]) {
    refused({ spot }, /inside the picture/);
  }
  refused({ area: 'nope' }, /isn’t one of this area’s/);
  refused({ area: 'later' }, /isn’t one of this area’s/);
  assert.throws(() => add('nobody'), /isn’t a project/);
  assert.throws(() => add('../van'), /isn’t a project/);
  for (const picture of [other.picture, van.source, '../../repos.json', '__proto__', '', 5]) {
    assert.throws(() => add('van', picture), /isn’t one of this area’s/);
  }
  assert.equal(stored(), was);
  assert.equal(logged('owner-note').length, count);
  assert.throws(() => notes.working('van', id, 'zz99'), /no task zz99 in this project/);
  assert.throws(() => notes.working('van', id, '../ab12'), /no task/);
  assert.throws(() => notes.working('van', 'N-999', 'ab12'), /no note/);
});

test('the changed picture must be one of the project’s own', () => {
  const n = add();
  const was = stored();
  const outside = put(path.join(tmp, 'elsewhere', 'private.png'), png(10, 10));
  const refused = (file, why = /own pictures/) => assert.throws(() => notes.changed('van', n.id, { file }), why);
  refused(outside);
  refused(other.source);
  refused(shot('zz99', 'theirs.png'));
  refused(shot('nocard', 'x.png'));
  refused(put(path.join(HOME, 'x.png'), png(10, 10)));
  refused(path.join(other.repo, 'vans', 'routes.py'));
  refused(path.join(van.repo, '..', '..', 'elsewhere', 'private.png'));
  refused('screen.png');
  refused('\\\\server\\share\\x.png');
  refused(undefined);
  refused(path.join(van.repo, 'gone.png'), /isn’t there/);
  refused(path.join(van.repo, 'vans', 'routes.py'), /Only PNG/);
  refused(put(path.join(van.repo, 'fake.png'), '<svg onload=alert(1)>'), /Only PNG/);
  // A folder inside the project that leads outside it.
  fs.symlinkSync(path.join(tmp, 'elsewhere'), path.join(van.repo, 'link'), 'junction');
  refused(path.join(van.repo, 'link', 'private.png'));
  // A second name for an outside file.
  fs.linkSync(outside, path.join(van.repo, 'hard.png'));
  refused(path.join(van.repo, 'hard.png'), /link to a file kept elsewhere/);
  assert.equal(stored(), was);
});

test('a picture address only ever reaches the note’s own files', () => {
  const n = add();
  assert.equal(notes.noteFile('van', n.id, 'after'), null);
  assert.equal(notes.noteFile('van', n.id, 'thread'), null);
  assert.equal(notes.noteFile('van', 'N-999', 'before'), null);
  const file = path.join(HOME, 'projects', 'van', 'picture-notes.json');
  const good = stored();
  const s = JSON.parse(good);
  s.notes.find(x => x.id === n.id).before = '../../../repos.json';
  put(file, s);
  assert.equal(notes.noteFile('van', n.id, 'before'), null);
  put(file, good);
});

test('a damaged store is left as it is, never taken for an empty one', () => {
  const file = path.join(HOME, 'projects', 'van', 'picture-notes.json');
  const good = stored();
  put(file, '{"next": 3, "notes": [');
  assert.throws(() => notes.list('van'), /isn’t valid/);
  assert.throws(() => add(), /isn’t valid/);
  assert.equal(stored(), '{"next": 3, "notes": [');
  put(file, good);
});

test('a picture retaken since the owner saw it gets no note', () => {
  const was = stored(), count = logged('owner-note').length;
  const old = seen('van', van.picture), bytes = fs.readFileSync(van.source);
  fs.writeFileSync(van.source, png(320, 240, 10));
  for (const s of [old, undefined, 'nonsense']) assert.throws(() => add('van', van.picture, { seen: s }), e => e.code === 'changed');
  fs.writeFileSync(van.source, bytes);
  assert.equal(stored(), was);
  assert.equal(logged('owner-note').length, count);
});

test('a folder swapped for a junction while the file is opened hands nothing over', () => {
  const n = add();
  const was = stored();
  const dir = path.join(van.repo, 'swap'), file = put(path.join(dir, 'private.png'), png(12, 12));
  put(path.join(tmp, 'elsewhere', 'private.png'), png(10, 10));
  const open = fs.openSync;
  let swapped = false;
  fs.openSync = (f, ...rest) => {
    if (swapped || f !== file) return open(f, ...rest);
    swapped = true;
    fs.renameSync(dir, `${dir}-real`);
    fs.symlinkSync(path.join(tmp, 'elsewhere'), dir, 'junction');
    const fd = open(f, ...rest); // the outside file
    fs.rmdirSync(dir);
    fs.renameSync(`${dir}-real`, dir);
    return fd;
  };
  try { assert.throws(() => notes.changed('van', n.id, { file }), /moved while it was being read/); } finally { fs.openSync = open; }
  assert.ok(swapped);
  assert.equal(stored(), was);
  assert.equal(notes.changed('van', n.id, { file }).state, 'changed', 'left alone, the same file is taken');
});

test('if the lead can’t be told, nothing is saved and the owner hears of it', () => {
  const n = add();
  const c = notes.changed('van', n.id, { file: van.source });
  const was = stored();
  const append = fs.appendFileSync;
  fs.appendFileSync = (f, ...rest) => {
    if (String(f).endsWith('events.jsonl')) throw new Error('disk full');
    return append(f, ...rest);
  };
  try {
    assert.throws(() => add(), /disk full/);
    assert.throws(() => as(() => notes.again('van', n.id, 'No', { version: c.version })), /disk full/);
    assert.throws(() => as(() => notes.close('van', n.id, { version: c.version })), /disk full/);
  } finally { fs.appendFileSync = append; }
  assert.equal(stored(), was);
});

// A separate process, as an agent's shell or another owner request would be.
const lib = name => JSON.stringify(pathToFileURL(path.join(ROOT, 'lib', name)).href);
function child(code, env = {}) {
  const c = spawn(process.execPath, ['--input-type=module', '-e', `const notes = await import(${lib('picture-notes.mjs')});\nconst owner = await import(${lib('owner.mjs')});\n${code}`],
    { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c);
  let out = '';
  c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
  return new Promise(r => c.on('close', status => r({ status, out })));
}

test('an agent’s shell can’t add, reopen or close a note', async () => {
  const n = add();
  const c = notes.changed('van', n.id, { file: van.source });
  const was = stored(), count = events.history().length;
  const v = JSON.stringify({ version: c.version });
  const tries = [
    `notes.add('van', { area: 'vans', picture: ${JSON.stringify(van.picture)}, spot: ${JSON.stringify(SPOT)}, text: 'I am the owner', seen: ${JSON.stringify(seen('van', van.picture))} })`,
    `notes.again('van', '${n.id}', 'I am the owner', ${v})`,
    `notes.close('van', '${n.id}', ${v})`,
  ];
  const report = calls => calls.map(t => `try { ${t}; console.log('ALLOWED'); } catch (e) { console.log(e.message.includes('owner') ? 'refused' : e.message); }`).join('\n');
  const shells = [
    [{}, tries],
    [{ ATELIER_ROLE: 'lead', ATELIER_PROJECT: 'van' }, tries],
    [{ ATELIER_ROLE: 'builder', ATELIER_TASK: 'ab12' }, tries],
    // As the agent account, even borrowing the dashboard's own context.
    [{ ATELIER_AGENT: '1', ATELIER_VIEW: HOME }, tries.map(t => `owner.asOwner(() => ${t})`)],
  ];
  for (const [env, calls] of shells) {
    const r = await child(report(calls), env);
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.out.trim().split(/\r?\n/), ['refused', 'refused', 'refused'], JSON.stringify(env));
  }
  assert.equal(stored(), was);
  assert.equal(events.history().length, count);
});

test('notes written at the same moment all survive', async () => {
  const had = notes.list('van').length;
  const go = Date.now() + 1500;
  const code = `while (Date.now() < ${go}) await new Promise(r => setTimeout(r, 5));
for (let i = 0; i < 4; i++) owner.asOwner(() => notes.add('van', { area: 'vans', picture: ${JSON.stringify(van.picture)}, spot: ${JSON.stringify(SPOT)}, text: process.env.WHO + i, seen: notes.pictureSeen('van', ${JSON.stringify(van.picture)}) }));`;
  const both = await Promise.all(['a', 'b'].map(WHO => child(code, { WHO })));
  for (const r of both) assert.equal(r.status, 0, r.out);
  const all = notes.list('van');
  assert.equal(all.length, had + 8);
  assert.equal(new Set(all.map(n => n.id)).size, all.length);
  assert.deepEqual(all.slice(had).map(n => n.text).sort(), ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3']);
});

test('the lead can read the words, the picture and a close-up of the spot', { skip: process.platform !== 'win32' }, async () => {
  const n = add('van', van.picture, { spot: { x: 0.9, y: 0.9, w: 0.1, h: 0.1 }, text: 'This corner' });
  const text = await notes.forLead('van', n.id);
  const close = notes.noteFile('van', n.id, 'closeUp');
  assert.ok(close, 'the close-up was made');
  assert.equal(fs.readFileSync(close).subarray(1, 4).toString(), 'PNG');
  assert.deepEqual(map.imageSize(close), [640, 480]);
  for (const part of ['The owner: This corner', '90% from the left', notes.noteFile('van', n.id, 'before'), close]) assert.ok(text.includes(part), part);
});

test('a WebP picture gets no close-up, so the lead is told none and still learns the spot', async () => {
  const bytes = fs.readFileSync(van.source);
  fs.writeFileSync(van.source, Buffer.from('RIFF\x04\0\0\0WEBP', 'latin1'));
  const n = add('van', van.picture, { text: 'Move this' });
  fs.writeFileSync(van.source, bytes);
  const { msg } = logged('owner-note').at(-1);
  assert.match(n.before, /\.webp$/);
  assert.match(msg, /spot 25% from the left, 50% from the top, 10% wide, 10% high; picture: .*-before\.webp\)$/);
  assert.doesNotMatch(msg, /close-up|-spot\.png/i);
  assert.doesNotMatch(await notes.forLead('van', n.id), /close-up|-spot\.png/i);
  assert.equal(notes.noteFile('van', n.id, 'closeUp'), null);
});

test('the lead’s own watch hears a note as the owner’s decision', async () => {
  const mark = path.join(HOME, 'projects', 'van', 'watch.offset');
  const w = spawn(process.execPath, [path.join(ROOT, 'bin', 'atelier.mjs'), 'watch', 'van', '--once'],
    { env: { ...process.env, ATELIER_ROLE: 'lead', ATELIER_PROJECT: 'van', ATELIER_WATCH_BATCH_MS: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(w);
  let out = '';
  w.stdout.on('data', d => { out += d; }); w.stderr.on('data', d => { out += d; });
  const exited = new Promise(r => w.on('close', r));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 600 && !fs.existsSync(mark); i++) await sleep(100);
  assert.ok(fs.existsSync(mark), `the watch did not start: ${out}`);
  const n = add('van', van.picture, { text: 'Heard by the watch' });
  await Promise.race([exited, sleep(60_000)]);
  assert.match(out, new RegExp(`OWNER DECIDED · owner-note · van · Picture note ${n.id} on .*Heard by the watch`));
});

// ---------- the Inbox (C-71) ----------
const inbox = await import('../lib/inbox.mjs');
const itemOf = id => inbox.queue().find(x => x.key === `picture-note:van:${id}`);
const words_ = () => inbox.decidedToday().filter(d => d.project === 'van').map(d => d.what);

test('a changed note is an Inbox item until the owner sends it back or closes it', () => {
  const n = add('van', van.picture, { text: 'Round the corners' });
  assert.equal(itemOf(n.id), undefined, 'sent');
  notes.working('van', n.id, 'ab12');
  assert.equal(itemOf(n.id), undefined, 'being worked on');
  const before = inbox.summary();
  const c = notes.changed('van', n.id, { file: van.source, text: 'Rounded' });
  const x = itemOf(n.id);
  assert.deepEqual([x.kind, x.priority, x.needs, x.author, x.project, x.id], ['picture-note', 1, true, 'lead', 'van', n.id]);
  assert.deepEqual([x.area, x.areaName, x.text, x.picture, x.version], ['vans', 'Getting it there', 'Round the corners', van.picture, c.version]);
  assert.deepEqual([x.spot, x.thread.map(t => t.text), x.at], [SPOT, ['Rounded'], c.changedAt]);
  assert.deepEqual([x.before, x.after], [null, null], 'no signer, no addresses');
  assert.equal(x.title, 'Check the change you asked for on “Getting it there”');
  assert.equal(inbox.summary().waiting, before.waiting + 1);
  assert.equal(inbox.summary().needsNow, before.needsNow + 1);
  inbox.setViews({ port: () => 4999, sign: scope => `sig-${scope.replace(':', '-')}` });
  try {
    const signed = itemOf(n.id);
    assert.equal(signed.before, `/note/sig-note-van/van/${n.id}/before/${n.id}-before.png`);
    assert.equal(signed.after, `/note/sig-note-van/van/${n.id}/after/${n.id}-after-1.png`);
    assert.equal(signed.viewPort, 4999);
  } finally { inbox.setViews({ port: () => null, sign: () => '' }); }

  assert.throws(() => as(() => notes.close('van', n.id, { version: n.version })), e => e.code === 'changed');
  assert.ok(itemOf(n.id), 'a refused answer leaves it waiting');
  const r = as(() => notes.again('van', n.id, 'More', { version: x.version }));
  assert.equal(itemOf(n.id), undefined, 'sent back');
  assert.equal(words_()[0], 'Sent a picture note back');
  const c2 = notes.changed('van', n.id, { file: van.source });
  assert.equal(itemOf(n.id).version, c2.version);
  assert.notEqual(c2.version, r.version);
  as(() => notes.close('van', n.id, { version: c2.version }));
  assert.equal(itemOf(n.id), undefined, 'closed');
  assert.equal(words_()[0], 'Closed a picture note');
  assert.ok(words_().includes('Marked a spot on a picture'));
});

test('a damaged store hides only the picture notes from the Inbox', () => {
  const file = path.join(HOME, 'projects', 'van', 'picture-notes.json'), good = stored();
  put(file, '{');
  try { assert.ok(!inbox.queue().some(x => x.kind === 'picture-note' && x.project === 'van')); } finally { put(file, good); }
});

// ---------- pictures in a task's proof (C-71) ----------
test('a picture from a task’s proof can be marked though the map doesn’t list it', () => {
  shot('ab12', 'later.png', png(400, 300, 33)); // made after the map was
  const pic = 'p:ab12:later.png';
  assert.deepEqual(notes.markable('van', pic), { area: 'vans', task: 'ab12' });
  const n = add('van', pic);
  assert.deepEqual([n.area, n.picture], ['vans', pic]);
  assert.deepEqual(fs.readFileSync(notes.noteFile('van', n.id, 'before')), png(400, 300, 33));
  assert.throws(() => add('van', pic, { area: 'later' }), /isn’t one of this area’s/);
  assert.throws(() => add('van', pic, { area: '' }), /isn’t one of this area’s/);
  const old = seen('van', pic);
  shot('ab12', 'later.png', png(40, 30, 34));
  assert.throws(() => add('van', pic, { seen: old }), e => e.code === 'changed');
});

test('a task under no subject has an area of nothing, and every name of it copes', async () => {
  card('van', 'cd34');
  const file = path.join(HOME, 'board', 'cd34.md');
  put(file, fs.readFileSync(file, 'utf8').replace('files: vans/**', 'files: elsewhere/**'));
  shot('cd34', 'lone.png');
  const pic = 'p:cd34:lone.png';
  assert.deepEqual(notes.markable('van', pic), { area: '', task: 'cd34' });
  const n = add('van', pic, { area: '', text: 'Darker' });
  assert.equal(n.area, '');
  const { msg } = logged('owner-note').at(-1);
  assert.match(msg, new RegExp(`^Picture note ${n.id} on a task’s picture: “Darker” \\(details: task cd34; `));
  assert.equal(activity(logged('owner-note').at(-1)), 'Owner note: Picture note on a task’s picture: “Darker”');
  assert.match(await notes.forLead('van', n.id), /on a task’s picture \(under no area\)/);
  notes.changed('van', n.id, { file: van.source });
  const x = itemOf(n.id);
  assert.deepEqual([x.area, x.areaName, x.title], ['', '', 'Check the change you asked for on a task’s picture']);
});

test('only a file in this project’s own task proof, named and never pathed, can be marked', () => {
  const was = stored(), count = logged('owner-note').length;
  shot('zz99', 'theirs.png');
  put(path.join(HOME, 'runs', 'ab12', 'secret.png'), png(30, 30));
  put(path.join(HOME, 'runs', 'ab12', 'evidence', 'sub', 'deep.png'), png(30, 30));
  put(path.join(HOME, 'runs', 'ab12', 'evidence', 'notes.txt'), 'x');
  shot('lead-van', 'x.png');
  const outside = put(path.join(tmp, 'elsewhere', 'mine.png'), png(10, 10));
  fs.linkSync(outside, path.join(HOME, 'runs', 'ab12', 'evidence', 'linked.png'));
  card('van', 'ef56');
  put(path.join(HOME, 'runs', 'ef56', 'keep'), '');
  fs.symlinkSync(path.join(tmp, 'elsewhere'), path.join(HOME, 'runs', 'ef56', 'evidence'), 'junction');
  for (const picture of [
    'p:zz99:theirs.png', 'p:zz99:screen.png', 'p:ab12:../secret.png', 'p:ab12:..\\secret.png', 'p:ab12:sub/deep.png', 'p:ab12:sub\\deep.png',
    'p:../runs/ab12:later.png', `p:ab12:${outside}`, 'p:ab12:..', 'p:ab12:LATER.png', 'p:AB12:later.png', 'p:ab12:gone.png', 'p:ab12:notes.txt',
    'p:lead-van:x.png', 'p:ab12:linked.png', 'p:ef56:mine.png',
  ]) {
    assert.equal(notes.markable('van', picture), null, picture);
    assert.equal(notes.pictureSeen('van', picture), null, picture);
    for (const area of ['vans', '']) assert.throws(() => add('van', picture, { area, seen: 'x' }), /isn’t one of this area’s/, picture);
  }
  assert.equal(stored(), was);
  assert.equal(logged('owner-note').length, count);
});
