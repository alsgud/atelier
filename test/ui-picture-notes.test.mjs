// The owner's notes on a spot of a picture (C-66; atelier/briefs/r9-areas-notes.md, piece 4), on a made-up project. The
// store itself is test/picture-notes.test.mjs. Here, the server: a signed-in read, signed pictures that serve nothing but
// the note's own files, a picture shown only as the version its `seen` names, and actions that refuse what the owner didn't
// see. Then the sums of a spot and its crop, how a note stands in its area (red only where it waits for the owner, words
// never as HTML), and the dashboard's own glue. Last, in the installed Edge or Chrome, headless, on a phone and a PC: mark,
// write, reload, send, a picture replaced meanwhile, before and after, "Not yet" and "Close the note". Without a browser
// that part is skipped.
//   node --test test/ui-picture-notes.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-notes-'))), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
// Only now, and never as an import above: those run first, and any that reaches lib/home.mjs would settle on the owner's own
// ~/.atelier. The check stops everything before a file is written, should that ever happen again.
assert.equal((await import('../lib/home.mjs')).HOME, HOME, 'this test must never run on the real Atelier home');
const { page } = await import('../dashboard/map/checks/dom.mjs'), { madeUp } = await import('../dashboard/map/checks/maps.mjs'), { areasOf } = await import('../lib/project-areas.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)), G = 'greengate', enc = encodeURIComponent;
const put = (file, x) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)); return file; };
const until = async (look, what, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const r = await look(); if (r) return r; } throw new Error(`waited ${ms / 1000} s for ${what}`); };
function png(w, h, rgb) {
  const crc = buf => { let c = ~0; for (const x of buf) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([n, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), part('IEND', Buffer.alloc(0))]);
}

let S, store, map;
const shotFile = name => path.join(HOME, 'runs', 'bb22', 'evidence', name), PIC = n => `p:bb22:screen ${n}.png`;
/* A shot of the made-up task; ago keeps the order, and so which one is the design now. */
function shot(n, bytes, ago = n) { const f = put(shotFile(`screen ${n}.png`), bytes), t = new Date(Date.now() - ago * 36e5); fs.utimesSync(f, t, t); }
/* What the lead hands over: a file of the project's own that isn't a picture on the map. */
let fixes = 0;
const fix = (id, text, rgb = [40, 120, 200]) => store.changed(G, id, { file: put(path.join(map.mapDir(G), `fix-${++fixes}.png`), png(320, 200, rgb)), text });

before(async () => {
  const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), repo = path.join(root, 'repo');
  map = await import('../lib/project-map.mjs'); store = await import('../lib/picture-notes.mjs');
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
  put(path.join(repo, 'shop/basket.js'), '// made up\n'); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'first');
  fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true }); put(path.join(HOME, 'repos.json'), { [G]: repo }); project.init(G);
  put(path.join(map.mapDir(G), 'names.json'), { subjects: [{ id: 'shop', name: 'The shop', paths: ['shop/'] }] });
  const now = new Date().toISOString();
  put(path.join(HOME, 'board', 'bb22.md'), `---\nid: bb22\ntitle: Draw the week’s box\nproject: ${G}\nrole: designer\nstatus: done\nfiles: shop/**\ncreated: ${now}\nupdated: ${now}\n---\nDo it.\n`);
  for (let n = 1; n <= 6; n++) shot(n, png(320, 200, [40 * n, 130, 90]));
  const port = await freePair(), base = `http://127.0.0.1:${port}`, log = console.log;
  console.log = () => {}; const server = dashboard.serve({ port, tailscale: false }); await started(server); console.log = log;
  server.keepAliveTimeout = 120_000; // or a test that waits a while finds its connection just closed
  await map.refreshMap(G, { force: true });
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' }), cookie = r.headers.get('set-cookie').split(';')[0];
  const ask = (p, o = {}) => fetch(base + p, { ...o, headers: { cookie, ...o.headers } });
  S = { port, base, server, cookie, ask, read: async (q = '') => (await ask(`/api/picture-notes/${G}${q}`)).json(),
    act: async body => { const a = await ask('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Atelier': '1' }, body: JSON.stringify({ project: G, ...body }) }); return { status: a.status, ...(await a.json()) }; },
    file: (p, at = port + 1) => fetch(`http://127.0.0.1:${at}${p}`) };
  S.pic = async n => (await S.read(`?picture=${enc(PIC(n))}`)).picture;
  S.add = async (n, more) => S.act({ action: 'picture-note', area: 'shop', picture: PIC(n), spot: SPOT, text: 'Bigger, please', seen: (await S.pic(n)).seen, ...more });
});
after(async () => {
  // Again and again: a connection the browser had just opened outlives the first go, and would hold this for two minutes.
  const cut = setInterval(() => S?.server.closeAllConnections(), 100); await new Promise(r => (S ? S.server.close(r) : r())); clearInterval(cut);
  await until(() => !fs.existsSync(path.join(HOME, 'projects', G, 'map', 'refresh.lock')), 'the last map to be made').catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});
const SPOT = { x: 0.2, y: 0.4, w: 0.1, h: 0.2 };

// ---------- the server ----------
test('notes are read only by a signed-in device and only of a project there is; the same version costs nothing', async () => {
  assert.equal((await fetch(`${S.base}/api/picture-notes/${G}`)).status, 401);
  for (const a of ['nothere', '..', `${G}/extra`]) assert.equal((await S.ask(`/api/picture-notes/${a}`)).status, 404, a);
  const { v, notes } = await S.read(); assert.deepEqual(notes, store.list(G)); assert.deepEqual(await S.read(`?v=${v}`), { v, same: true });
});

test('a picture to mark comes with its area and an address that shows only the version the note will name', async () => {
  const p = await S.pic(2); assert.equal(p.area, 'shop'); assert.equal(p.seen, store.pictureSeen(G, PIC(2))); assert.equal((await S.file(p.src)).status, 200);
  assert.equal((await S.read(`?picture=${enc('p:bb22:nothing.png')}`)).picture, null);
  shot(2, png(300, 220, [9, 9, 9]), 2); assert.equal((await S.file(p.src)).status, 404, 'a retake under the same name never shows at the old address'); const q = await S.pic(2); assert.notEqual(q.seen, p.seen); assert.equal((await S.file(q.src)).status, 200);
  const late = await S.add(2, { seen: p.seen }); assert.deepEqual([late.status, late.code], [409, 'changed']); assert.deepEqual(store.list(G), [], 'and nothing was sent');
});

test('sent, sent again and closed, each only on what the owner had on screen', async () => {
  const { result: id, status } = await S.add(3); assert.equal(status, 200); let n = store.get(G, id); assert.deepEqual([n.state, n.text, n.area, n.picture], ['sent', 'Bigger, please', 'shop', PIC(3)]); assert.deepEqual(n.spot, SPOT);
  const old = n.version; n = fix(id, 'Done'); for (const version of [old, undefined]) for (const action of ['picture-note-again', 'picture-note-close']) { const r = await S.act({ action, id, version, text: 'Still small' }); assert.deepEqual([r.status, r.code], [409, 'changed'], `${action} ${version}`); }
  assert.equal(store.get(G, id).state, 'changed'); assert.equal((await S.act({ action: 'picture-note-again', id, version: n.version, text: 'Still small' })).result, 'sent'); assert.equal(store.get(G, id).thread.at(-1).text, 'Still small');
  n = fix(id, 'Now?'); assert.equal((await S.act({ action: 'picture-note-close', id, version: n.version })).result, 'closed'); const r = await S.act({ action: 'picture-note-close', id, version: store.get(G, id).version }); assert.deepEqual([r.status, r.code], [409, 'gone']);
});

test('a note’s signed addresses serve its own two pictures under their names of now, and nothing else', async () => {
  const { result: id } = await S.add(4); fix(id, 'Done'); const n = (await S.read()).notes.find(x => x.id === id), was = n.after;
  for (const [src, file] of [[n.before, 'before'], [n.after, 'after']]) { const r = await S.file(src); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.deepEqual(Buffer.from(await r.arrayBuffer()), fs.readFileSync(store.noteFile(G, id, file))); }
  assert.equal((await S.file(n.before, S.port)).status, 404, 'not on the dashboard’s own address');
  const [, , sig, a, , , name] = n.before.split('/'), mapSig = (await S.pic(3)).src.split('/')[2];
  for (const p of [`/note/${sig}/${a}/${id}/closeUp/${id}-spot.png`, `/note/${sig}/${a}/${id}/before/${enc('../../dashboard-token')}`, `/note/${sig}/${a}/${id}/after/${name}`, `/note/${sig}/${a}/N-99/before/${name}`, `/note/${sig}/${a}/${id}/before/${name}/x`, `/note/${sig}/nothere/${id}/before/${name}`, `/note/${mapSig}/${a}/${id}/before/${name}`, `/note//${a}/${id}/before/${name}`]) assert.equal((await S.file(p)).status, 404, p);
  fix(id, 'Again'); assert.equal((await S.file(was)).status, 404, 'an older changed picture is not shown as the one of now');
  await S.act({ action: 'picture-note-close', id, version: store.get(G, id).version });
});

test('the lead’s areas.json is one of the map’s sources: an open page hears of it by itself', async () => {
  const read = async () => (await S.ask(`/api/map/${G}`)).json(), line = m => m.areas?.find(x => x.id === 'shop')?.line; await read();
  // The first look at a map refreshes it whatever changed. Only after two rounds of the sweep (4 s each) is the file what tells.
  await sleep(10_000); put(path.join(map.mapDir(G), 'areas.json'), { shop: { line: 'The box for a phone' } });
  await until(async () => line(await read()) === 'The box for a phone', 'the new line', 20_000); // well under the minute after which every map is looked at anyway
});

// ---------- the sums, and words ----------
const N = await import('../dashboard/map/notes.js');
test('a tap marks a small box round the finger, a drag the box from corner to corner, always inside the picture', () => {
  const inside = s => { for (const k of ['x', 'y', 'w', 'h']) assert.ok(s[k] >= 0 && s[k] <= 1, JSON.stringify(s)); assert.ok(s.x + s.w <= 1 + 1e-9 && s.y + s.h <= 1 + 1e-9 && s.w > 0 && s.h > 0, JSON.stringify(s)); return s; }, at = (x, y) => ({ x, y });
  const tap = inside(N.boxOf(at(0.5, 0.5), at(0.505, 0.5), 400, 800)); assert.ok(Math.abs(tap.x + tap.w / 2 - 0.5) < 1e-9); assert.ok(Math.abs(tap.w * 400 - tap.h * 800) < 1e-6, 'square on screen');
  const drag = inside(N.boxOf(at(0.6, 0.7), at(0.2, 0.3), 400, 800)); for (const [k, v] of Object.entries({ x: 0.2, y: 0.3, w: 0.4, h: 0.4 })) assert.ok(Math.abs(drag[k] - v) < 1e-9, k);
  for (const [a, b] of [[at(0, 0), at(0, 0)], [at(1, 1), at(1, 1)], [at(0.9, 0.9), at(1.6, 1.4)], [at(0.1, 0.1), at(-3, -3)], [at(1, 0.2), at(1, 0.9)], [at(-0.02, 0.5), at(-0.02, 0.5)]]) inside(N.boxOf(a, b, 390, 20)), inside(N.boxOf(a, b, 390, 844));
});

test('before and after are cropped to the same spot: it is in sight, the frame is filled where it can be, and equal pictures lie the same', () => {
  const n = { w: 1200, h: 760 }, f = { w: 180, h: 350 };
  for (const s of [{ x: 0, y: 0, w: 0.05, h: 0.05 }, { x: 0.95, y: 0.95, w: 0.05, h: 0.05 }, { x: 0.4, y: 0.4, w: 0.1, h: 0.1 }, { x: 0, y: 0, w: 1, h: 1 }]) {
    const c = N.crop(s, n, f); assert.deepEqual(N.crop(s, { ...n }, f), c); assert.ok(Math.abs(c.w / c.h - n.w / n.h) < 1e-9, 'never stretched');
    assert.ok(c.x + s.x * c.w >= -0.01 && c.x + (s.x + s.w) * c.w <= f.w + 0.01 && c.y + s.y * c.h >= -0.01 && c.y + (s.y + s.h) * c.h <= f.h + 0.01, `the spot is in the frame ${JSON.stringify([s, c])}`); if (c.w >= f.w) assert.ok(c.x <= 0 && c.x + c.w >= f.w - 0.01, 'no gap at the side');
  }
});

const note = (id, state, more) => ({ id, version: `${id}-${state}`, area: 'x', picture: 'p', spot: SPOT, text: 'Bigger', state, at: new Date().toISOString(), thread: [], before: '/b', after: null, ...more });
test('a note says how it stands, and of several the one that waits for the owner speaks', () => {
  assert.deepEqual(['sent', 'working', 'changed', 'closed'].map(s => N.word(note('N-1', s))), ['Sent', 'Being worked on', 'Changed, have a look', 'Closed']); assert.equal(N.word(note('N-1', 'sent', { thread: [{ from: 'owner' }] })), 'Sent again');
  assert.equal(N.first([note('N-1', 'changed'), note('N-2', 'sent'), note('N-3', 'working')]).id, 'N-1'); assert.equal(N.first([note('N-1', 'closed')]), null);
});

const APP = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), part = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return APP.slice(a, b); };
test('Activity says in a plain sentence that a note was closed', () => {
  const words = APP.slice(APP.indexOf('const EVENT_WORD ='), APP.indexOf('\n}\n', APP.indexOf('\nfunction eventWords(')) + 3), say = new Function('state', `${part('const cap1 =', 'const PHASES')}\n${words}\nreturn eventSay;`)({ projects: [] });
  const s = say({ type: 'picture-note-closed', msg: 'Picture note N-7 closed by the owner', actor: 'owner', project: G, id: G, task: null }), all = `${s.w} ${s.text}`.trim(); assert.equal(all, 'You closed your note on a picture');
});

test('the Map tab gives an area’s other pictures full addresses too, as it does the map’s own', async () => {
  const body = part('  async function ask(a, had) {', '\n  // While it can’t be reached'.replace('’', "'")), m = { v: '1', viewPort: 4748, nodes: [{ id: 'a', kind: 'pic', small: '/s/a', large: '/l/a' }, { id: 's', kind: 'part' }], areaPics: [{ id: 'b', kind: 'pic', small: '/s/b', large: '/l/b' }] };
  const ask = new Function('get', 'at', `let turn = 0, v, down, making; const last = new Map(), LONGEST = 1000; ${body}\nreturn ask;`)(async () => m, (port, p) => `http://pc:${port}${p}`), got = await ask(G); assert.deepEqual(got.areaPics[0], { id: 'b', kind: 'pic', small: 'http://pc:4748/s/b', large: 'http://pc:4748/l/b' }); assert.equal(got.nodes[0].large, 'http://pc:4748/l/a');
  delete m.areaPics; await ask(G); // an older server
});

// ---------- in its area ----------
test('a note shows on its picture’s frame and in the area’s list; only a changed one is red, and no words become HTML', async t => {
  const [shop] = await madeUp(), M = Object.assign({}, ...(await Promise.all(['base', 'things', 'story', 'sheet', 'map', 'area'].map(f => import(`../dashboard/map/${f}.js`))))), { V, $, $$ } = M, frames = async () => { for (let i = 0; i < 3; i++) { if (V.root) M.need(); await new Promise(r => setImmediate(() => setImmediate(r))); } };
  const P = page({ w: 1440, h: 900 }), sub = shop.nodes.find(x => x.main).id, opened = []; t.after(() => { M.unmount(); P.end(); });
  const m = structuredClone(shop); m.nodes = m.nodes.filter(x => x.kind !== 'pic'); m.areaPics = [0, 1, 2].map(i => ({ id: `p:zz${i}:s.png`, kind: 'pic', name: `Screen ${i}`, sub, t: Date.now() - i * 36e5, pic: 1, small: `/s/${i}`, large: `/l/${i}` })); m.areas = areasOf({ nodes: m.nodes, more: m.areaPics, set: {}, needs: new Set() }).areas;
  M.mount(P.box, { load: async () => m, onOpen: x => opened.push(x) }); await frames(); M.tapped(V.P.by[sub]); await frames(); $('.pm-go').click(); await frames();
  const area = V.area.root, chips = () => $$('.pm-ar-chip', area).map(c => c.textContent), reds = () => $$('.pm-ar-red', area).map(r => r.textContent), places = () => area.querySelectorAll('.pm-slot').length, was = places(), mine = state => [note('N-1', state, { area: sub, picture: 'p:zz1:s.png', text: '<b>Bigger</b>' }), note('N-2', 'sent', { area: 'elsewhere', picture: 'p:qq:s.png' })];
  assert.equal($('.pm-ar-notes', area).textContent, 'No notes on pictures yet'); assert.deepEqual(chips(), []); P.html.length = 0;
  for (const [state, words] of [['sent', 'Sent'], ['working', 'Being worked on']]) { M.notes(mine(state)); await frames(); assert.deepEqual(chips(), [words]); assert.deepEqual(reds(), []); assert.match($('.pm-ar-wait', area).textContent, /Nothing here waits for you/); }
  assert.ok($$('.pm-slot', area).some(s => /Your note: Being worked on\.$/.test(s.getAttribute('aria-label') || '')), 'said aloud too'); assert.equal($('.pm-ar-notes', area).textContent, 'Your notes on pictures: 1', 'only those of this area');
  M.notes(mine('changed')); await frames(); assert.deepEqual(chips(), ['Changed, have a look']); assert.ok(reds().length && reds().every(r => ['Changed, have a look', 'Waiting for you'].includes(r)), String(reds())); $('.pm-ar-ask', area).click(); assert.equal(opened.at(-1).note, 'N-1'); assert.equal(opened.at(-1).list[opened.at(-1).index].id, 'p:zz1:s.png');
  $('.pm-ar-notes', area).click(); const row = $$('.pm-to', $('.pm-ar-mine', area))[0]; assert.match(row.textContent, /“<b>Bigger<\/b>”/); assert.ok(!P.html.some(h => h.includes('Bigger')), 'as text'); row.click(); assert.equal(opened.length, 2);
  M.notes(mine('closed')); await frames(); assert.deepEqual(chips(), []); assert.deepEqual(reds(), []); assert.equal(places(), was, 'and no frame came or went');
});

// ---------- the whole way, in a browser ----------
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;
async function browser() {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(), errors = []; let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const late = setTimeout(() => no(new Error(`the browser didn’t answer ${method}`)), 15_000), over = f => x => { clearTimeout(late); f(x); }; waiting.set(++n, { ok: over(ok), no: over(no) }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    async page(w, h, hash) {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId), [name, value] = S.cookie.split('='), phone = w < 768;
      const size = (a, b) => to('Emulation.setDeviceMetricsOverride', { width: a, height: b, deviceScaleFactor: 1, mobile: phone });
      await to('Runtime.enable'); await to('Page.enable'); await to('Emulation.setFocusEmulationEnabled', { enabled: true }); // two pages at once, each as if it were in front
      await size(w, h); if (phone) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
      await to('Network.setCookie', { name, value, url: S.base }); await to('Page.navigate', { url: `${S.base}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      const see = (x, what) => until(() => run(x).catch(() => false), `${what} (${w} px)`, 12_000), there = q => `!!document.querySelector('${q}')?.getClientRects().length`;
      const mouse = (type, x, y) => to('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }), touch = (type, ...p) => to('Input.dispatchTouchEvent', { type, touchPoints: p });
      const tap = async (x, y) => { if (phone) { await touch('touchStart', { x, y }); await touch('touchEnd'); } else { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); } };
      /* A real press in the middle of what q names, once it stands still and is what lies there. */
      const press = async (q, down) => { const p = await see(`(async () => { const e = document.querySelector('${q}'), at = () => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, a = at(); await new Promise(r => setTimeout(r, 120)); const c = at(), top = document.elementFromPoint(...c); return a.join() === c.join() && (e === top || e.contains(top)) && c; })()`, `${q} to press`); await (down ? down(...p) : tap(...p)); return p; };
      return { run, see, there, size, tap, press, mouse, phone, to, type: text => to('Input.insertText', { text }), reload: () => to('Page.reload'), close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    } };
}

test('mark, write, send, compare, send back and close, by hand on a phone and a PC', { skip: SKIP, timeout: 150_000 }, async t => {
  const b = await browser(); t.after(() => b.close());
  await Promise.all([[390, 844, 5], [1440, 900, 6]].map(async ([w, h, n]) => {
    const p = await b.page(w, h, `#/p/${G}/map/shop`), said = `By hand at ${w}`, words = `document.querySelector('.pn-card textarea').value`, mine = () => store.list(G).find(x => x.text.startsWith(said));
    const openIt = async () => { await p.see(p.there('.pm-area'), 'the area at its address'); await p.run(`(() => { const s = [...document.querySelectorAll('.pm-area .pm-slot')].find(e => e.pic === ${JSON.stringify(PIC(n))}); s.scrollIntoView({ block: 'center' }); s.click(); })()`); await p.see(p.there('.pn-go'), 'the way to mark it'); };
    const spot = `(() => { const a = document.querySelector('.pn-on').getBoundingClientRect(), s = document.querySelector('.pn-spot').getBoundingClientRect(); return [(s.x + s.width / 2 - a.x) / a.width, (s.y + s.height / 2 - a.y) / a.height].map(v => Math.round(v * 50)).join(); })()`;
    await openIt(); await p.press('.pn-go'); await p.see(p.there('.pn-card'), 'the box to write in'); await p.press('.zm-it'); await p.see(p.there('.pn-spot'), 'the spot'); assert.equal(await p.run(spot), '25,25', 'where it was pressed'); await p.see('document.activeElement.tagName === "TEXTAREA"', 'the box ready for words'); await p.type(said);

    // Turned, reloaded, opened again: every letter and the spot are there.
    await p.size(h, w); await p.see(`innerWidth === ${h}`, 'the turn'); assert.equal(await p.run(words), said); await p.size(w, h); await p.reload(); await p.see('document.readyState === "complete" && !document.querySelector(".pn-card")', 'the reload'); await openIt(); assert.equal(await p.run(p.there('.pn-pin.is-half')), true, 'it says one isn’t sent yet');
    await p.press('.pn-go'); await p.see(p.there('.pn-spot'), 'the spot again'); assert.equal(await p.run(words), said); assert.equal(await p.run(spot), '25,25');

    // The picture is replaced under it: nothing goes, the new one shows, the words stay, and then it goes once.
    const src = await p.run(`document.querySelector('.zm-it').src`); shot(n, png(320, 200, [10, 10, n * 20])); await p.press('.pn-card .btn-primary'); await p.see(`/was replaced/.test(document.querySelector('.pn-card .pn-msg').textContent)`, 'word of the new picture'); assert.notEqual(await p.run(`document.querySelector('.zm-it').src`), src); assert.equal(await p.run(words), said); assert.equal(mine(), undefined);
    await p.press('.pn-card .btn-primary'); await p.see(p.there('.pn-pin.is-sent'), 'it sent'); assert.equal(store.list(G).filter(x => x.text === said).length, 1); assert.equal(await p.run(`Object.keys(localStorage).filter(k => k.startsWith('atelier-note:')).length`), 0, 'nothing half-written stays behind');

    // Changed: red words, before and after beside each other, the same place in one frame while the button is held.
    fix(mine().id, 'Made it bigger'); await p.see(p.there('.pn-pin.is-changed .pm-ar-red'), 'red words on the picture'); await p.press('.pn-pin.is-changed'); await p.see(p.there('.pn-look'), 'before and after'); await p.see(`[...document.querySelectorAll('.pn-frame img')].every(i => i.naturalWidth)`, 'both pictures');
    const [f1, f2] = await p.run(`[...document.querySelectorAll('.pn-frame')].map(f => { const r = f.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })`); assert.deepEqual([f1[1], f1[2], f1[3]], [f2[1], f2[2], f2[3]], 'side by side, the same size'); assert.ok(f2[0] >= f1[0] + f1[2]); assert.ok(await p.run('document.documentElement.scrollWidth <= innerWidth'));
    const shown = `[...document.querySelectorAll('.pn-frame')][1].querySelector('.pn-pic.is-b') && getComputedStyle([...document.querySelectorAll('.pn-frame')][1].querySelector('.pn-pic.is-b')).visibility`; assert.equal(await p.run(shown), 'visible');
    const at = await p.press('.pn-hold', (x, y) => (p.phone ? p.to('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) : p.mouse('mousePressed', x, y))); await p.see(`${shown} === 'hidden'`, 'before, while held'); await (p.phone ? p.to('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : p.mouse('mouseReleased', ...at)); await p.see(`${shown} === 'visible'`, 'after, when let go');

    // "Not yet" replaces its own button: that press is not one beside the picture, which would close it all.
    await p.press('.pn-do .btn-secondary'); await p.see(p.there('.pn-do textarea'), 'room to say what is wrong'); await p.type('Still too small'); await p.press('.pn-do .btn-primary'); await until(() => mine().state === 'sent', 'it sent back'); assert.equal(mine().thread.at(-1).text, 'Still too small');
    // The lead changes it twice, the second time under the owner's eyes: a press on its way to the old one does nothing.
    fix(mine().id, 'Bigger still'); await p.see(p.there('.pn-pin.is-changed'), 'it changed again'); await p.press('.pn-pin.is-changed'); await p.see(p.there('.pn-look'), 'before and after again'); await sleep(200); fix(mine().id, 'One more', [200, 40, 40]); await p.run(`[...document.querySelectorAll('.pn-do .btn')].at(-1).click()`); await p.see(`/One more/.test(document.querySelector('.pn-told').textContent)`, 'the newest, shown instead'); assert.equal(mine().state, 'changed');
    await sleep(1100); await p.press('.pn-do .btn-primary'); await until(() => mine().state === 'closed', 'it closed'); await p.see(`!document.querySelector('.pn-pin')`, 'its mark gone'); await p.press('.zm-x button'); await p.see(`!document.querySelector('.pn-on') && ${p.there('.pm-area')}`, 'back in the area'); await p.close();
  }));
  assert.deepEqual(b.errors, []);
});
