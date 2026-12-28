// The project map inside the dashboard (C-58; atelier/briefs/r8-map-build.md, piece 3), on a made-up project. The server:
// GET /api/map/<alias> is signed in and read only, answers at once from the stored copy, makes the first map by itself and
// a new one when the project's sources change; its signed pictures serve nothing but the map's own; the ready names go in
// once and never over a file that is there; open pages hear of a change to the map's own files. The tab, in the installed
// Edge or Chrome, headless (no window, no dependencies, as test/ui-page-end.test.mjs): it is there on every project, fills
// its room on a PC and a phone without the page scrolling or the tab row moving, follows a task that finishes while it is
// open, names a thing to the lead without sending, and leaves nothing behind. Without a browser that part is skipped.
//   node --test test/ui-map-api.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-map-api-')), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
// What the Overview tab draws: the six-tab project page (atelier/cgwz, no LINE_WORD in app.js) has its own block.
const OVERVIEW = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').includes('const LINE_WORD = ') ? '.p-grid' : '.pp-over';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const put = (file, x) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)); };
const until = async (look, what, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const r = await look(); if (r) return r; } throw new Error(`waited ${ms / 1000} s for ${what}`); };

// ---------- a made-up vegetable box shop ----------
function png(w, h, [r, g, b]) {
  const crc = buf => { let c = ~0; for (const x of buf) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([n, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), part('IEND', Buffer.alloc(0))]);
}
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
const card = (id, over = {}) => { const now = new Date().toISOString(); put(path.join(HOME, 'board', `${id}.md`), `---\n${Object.entries({ id, title: `Build the van route planner ${id}`, project: 'greengate', role: 'builder', status: 'running', files: 'vans/**', for: 'C-2', iterations: 3, hours: 1, created: now, updated: now, ...over }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nDo it, as R-1 says.\n`); };
const wishes = [{ id: 'C-1', text: 'Swap one vegetable in the shop without calling', status: 'open' }, { id: 'C-2', text: 'The vans never wait at the school', status: 'open' }];
const checklist = items => put(path.join(HOME, 'projects', 'greengate', 'checklist.json'), [{ n: 1, at: '2026-03-03T00:00:00Z', status: 'building', items }]);

let S, dashboard, map;
before(async () => {
  dashboard = await import('../lib/dashboard.mjs');
  map = await import('../lib/project-map.mjs');
  const project = await import('../lib/project.mjs'), repo = path.join(root, 'repo');
  for (const f of ['shop/basket.js', 'shop/pay.js', 'shop/account.js', 'vans/routes.py', 'vans/days.py', 'vans/map.py']) put(path.join(repo, f), '// made up\n');
  put(path.join(repo, 'atelier/RULINGS.md'), '# Rulings\n\n## R-1: Vans go out on Tuesdays and Fridays only.\n_2026-03-04 · owner, chat_\n');
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true });
  put(path.join(HOME, 'repos.json'), { greengate: repo, 'voice-assistant': repo, 'tuesday-opt-visual': repo });
  for (const a of ['greengate', 'voice-assistant', 'tuesday-opt-visual']) project.init(a);
  checklist(wishes);
  card('aa11'); card('bb22', { status: 'done', title: 'Build the shop basket', files: 'shop/**', for: 'C-1' });
  fs.mkdirSync(path.join(HOME, 'runs', 'aa11'), { recursive: true });
  put(path.join(HOME, 'runs', 'bb22', 'evidence', 'basket now.png'), png(480, 300, [70, 130, 90]));
  put(path.join(HOME, 'runs', 'bb22', 'evidence', 'secret.txt'), 'not on the map');
  // Ready names for two projects; one of them has its own already.
  for (const n of ['voice', 'visual']) put(path.join(HOME, 'runs', '927u', 'seed', `${n}.names.json`), { subjects: [{ id: 's1', name: `Seeded ${n}`, paths: ['shop/'] }] });
  put(path.join(HOME, 'projects', 'tuesday-opt-visual', 'map', 'names.json'), { subjects: [{ id: 's1', name: 'Corrected by hand', paths: ['shop/'] }] });

  const port = await freePair(), base = `http://127.0.0.1:${port}`, log = console.log;
  console.log = () => {};
  const server = dashboard.serve({ port, tailscale: false });
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0], ask = (p, o = {}) => fetch(base + p, { headers: { cookie }, ...o });
  S = { port, base, server, cookie, ask, map: async (v = '', a = 'greengate') => (await ask(`/api/map/${a}${v ? `?v=${encodeURIComponent(v)}` : ''}`)).json(), file: (p, view = port + 1) => fetch(`http://127.0.0.1:${view}${p}`) };
});
after(async () => {
  S?.server.closeAllConnections?.();
  await new Promise(r => (S ? S.server.close(r) : r()));
  await until(() => !['greengate', 'voice-assistant', 'tuesday-opt-visual'].some(a => fs.existsSync(path.join(HOME, 'projects', a, 'map', 'refresh.lock'))), 'the last map to be made').catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});
const made = () => until(async () => { const m = await S.map(); return m.nodes?.length && m; }, 'the first map');

// ---------- the server ----------
test('only a signed-in device gets a map, only of a project there is, and only by reading', async () => {
  assert.equal((await fetch(`${S.base}/api/map/greengate`)).status, 401);
  for (const a of ['nothere', '..', '%2e%2e%2fgreengate', 'greengate/extra']) assert.equal((await S.ask(`/api/map/${a}`)).status, 404, a);
  assert.notEqual((await S.ask('/api/map/greengate', { method: 'POST' })).status, 200);
});

test('the first map is made by itself while the page is told so; after that the same version costs nothing', async () => {
  const first = await S.map();
  if (!first.nodes.length) { assert.equal(first.building, true); assert.equal(first.problem, undefined); }
  const m = await made();
  assert.ok(m.nodes.some(n => n.main)); assert.ok(m.nodes.some(n => n.id === 'aa11' && n.state === 'working')); assert.equal(m.building, false);
  assert.deepEqual(Object.keys(await S.map(m.v)).sort(), ['same', 'v', 'viewPort']);
});

test('a map picture opens by its signed address on the other port, and nothing else does', async () => {
  const m = await made(), pic = m.nodes.find(n => n.kind === 'pic');
  assert.ok(pic, 'the finished task’s picture is on the map');
  const r = await S.file(pic.small, m.viewPort);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal((await r.arrayBuffer()).byteLength, fs.statSync(path.join(HOME, 'runs', 'bb22', 'evidence', 'basket now.png')).size);
  const [, , sig, a, size, id] = pic.small.split('/');
  for (const p of [`/map/${sig}/${a}/${size}/${encodeURIComponent('p:bb22:secret.txt')}`, `/map/${sig}/${a}/${size}/${encodeURIComponent('../../../dashboard-token')}`, `/map/${sig}/${a}/huge/${id}`, `/map/${sig}/voice-assistant/${size}/${id}`, `/map/${sig}/${a}/${size}/${id}/x`,
    `/map/${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}/${a}/${size}/${id}`, `/map//${a}/${size}/${id}`]) assert.equal((await S.file(p)).status, 404, p);
  assert.equal((await S.file(pic.small, S.port)).status, 404, 'not on the dashboard’s own address');
});

test('while someone has it open, a change to the project reaches the map by itself, and nothing old moves', async () => {
  const m = await made(), at = JSON.stringify(m.places.pc['C-1']);
  checklist([...wishes, { id: 'C-3', text: 'Pay in the shop with a gift card', status: 'open' }]);
  const later = await until(async () => { const x = await S.map(m.v); return !x.same && x.nodes.some(n => n.id === 'C-3') && x; }, 'the new wish on the map');
  assert.notEqual(later.v, m.v); assert.equal(JSON.stringify(later.places.pc['C-1']), at);
});

// A task that finishes does several things within seconds. The map file is written a moment before the refresh ends: what
// changes just then once counted as told already, and the task stayed "working" on the map.
test('a change that comes while a refresh is under way is told too', async () => {
  await made(); const file = path.join(HOME, 'projects', 'greengate', 'map', 'map.json'), state = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).nodes.find(n => n.id === 'mid1')?.state; } catch { return undefined; } };
  let on = true; const looking = (async () => { while (on) { await S.map(); await sleep(500); } })(); // the open tab
  try {
    card('mid1', { status: 'running' }); while (state() !== 'working') await sleep(2);
    card('mid1', { status: 'done' }); await until(() => state() === 'done', 'the finish to be told', 25_000);
  } finally { on = false; await looking; fs.rmSync(path.join(HOME, 'board', 'mid1.md')); }
});

// The same while a map is made that this dashboard has not looked at yet: its first look used to trust that map's word that
// nothing had changed since. A long board (another project's cards) makes the last moment of a refresh long enough to hit.
test('a change that comes while the first map is being finished is told too', async () => {
  const a = 'voice-assistant', file = path.join(HOME, 'projects', a, 'map', 'map.json'), state = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).nodes.find(n => n.id === 'mid2')?.state; } catch { return undefined; } };
  assert.ok(!fs.existsSync(file), 'nobody has opened this one yet');
  const other = Array.from({ length: 900 }, (_, i) => `a${String(i).padStart(4, '0')}`), mid = status => card('mid2', { project: a, files: 'shop/**', status }); for (const id of other) card(id, { project: 'elsewhere', status: 'done' });
  let on = true, looking; mid('running');
  try {
    let made = false; const first = map.refreshMap(a).then(() => { made = true; }); while (state() !== 'working' && !made) await sleep(2);
    mid('done'); await first; for (const id of other) fs.rmSync(path.join(HOME, 'board', `${id}.md`)); other.length = 0;
    looking = (async () => { while (on) { await S.map('', a); await sleep(500); } })(); // now the tab is opened
    await until(() => state() === 'done', 'the finish to be told', 25_000);
  } finally { on = false; await looking; for (const id of [...other, 'mid2']) fs.rmSync(path.join(HOME, 'board', `${id}.md`), { force: true }); }
});

test('the ready names go in once, and never over names that are there', () => {
  const name = a => JSON.parse(fs.readFileSync(path.join(HOME, 'projects', a, 'map', 'names.json'), 'utf8')).subjects[0].name;
  assert.equal(name('voice-assistant'), 'Seeded voice'); assert.equal(name('tuesday-opt-visual'), 'Corrected by hand');
  assert.ok(!fs.existsSync(path.join(HOME, 'projects', 'greengate', 'map', 'names.json')));
});

test('open pages hear of a change to the map’s own files', () => {
  const dir = path.join(root, 'static'); put(path.join(dir, 'app.js'), 'x'); put(path.join(dir, 'map', 'map.js'), 'x');
  const day = n => new Date(Date.UTC(2026, 0, n)); for (const [f, n] of [['app.js', 2], ['map/map.js', 1], ['map', 1]]) fs.utimesSync(path.join(dir, f), day(n), day(n));
  const was = dashboard.version(dir); fs.utimesSync(path.join(dir, 'map', 'map.js'), day(3), day(3));
  assert.notEqual(dashboard.version(dir), was);
});

// ---------- the tab ----------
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
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    async page(w, h, hash) {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId), [name, value] = S.cookie.split('=');
      await to('Runtime.enable'); await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 }); if (w < 768) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
      await to('Network.setCookie', { name, value, url: S.base }); await to('Page.navigate', { url: `${S.base}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      return { run, until: (x, what) => until(() => run(x).catch(() => false), what, 25_000), close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    } };
}
const OPEN = '!!document.querySelector(".pm-map") && !document.querySelector(".pm-bare")';
const LOOK = `(() => { const r = q => document.querySelector(q)?.getBoundingClientRect(), m = r('.pm-map'), t = r('.p-tabs'), bar = r('.hf-tabs'), main = r('.hf-main');
  return { under: Math.round(m.top - t.bottom), foot: Math.round((bar.height ? bar.top : main.bottom) - m.bottom), high: Math.round(m.height), tab: Math.round(t.top), over: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, y: scrollY }; })()`;
// Every button at the map's foot: do its words spill, does it lie on a neighbour, can both its ends and its middle be pressed?
const FOOT = `many => {
  const { V } = M, m = V.m; if (many) { const task = m.nodes.find(n => n.id === 'aa11'), more = (n, state) => Array.from({ length: n }, (_, i) => ({ ...task, id: state + i, state, t: m.now })); M.update({ ...m, v: 'much', problem: 'Made up', nodes: [...m.nodes, ...more(12, 'stuck'), ...more(28, 'done')] }); }
  const l = [...document.querySelectorAll('.pm-low button')].filter(e => e.offsetWidth).map(e => ({ e, name: e.getAttribute('aria-label') || e.textContent, r: e.getBoundingClientRect() })), wrong = [];
  l.forEach(({ e, name, r }, i) => { if (e.scrollWidth > e.clientWidth + 1) wrong.push(name + ' spills'); if (i && l[i - 1].r.right > r.left + 1) wrong.push(name + ' lies on ' + l[i - 1].name);
    for (const x of [r.left + 6, r.left + r.width / 2, r.right - 6]) if (!e.contains(document.elementFromPoint(x, r.top + r.height / 2))) { wrong.push(name + ' cannot be pressed'); break; } });
  const wide = V.w; if (many) M.update({ ...m, v: 'as it was' }); return { wide, shown: l.map(x => x.name), wrong };
}`;
const INSIDE = `Promise.all(['base', 'story', 'map', 'sheet'].map(f => import('/map/' + f + '.js'))).then(l => { window.M = Object.assign({}, ...l); return true; })`;

test('the tab, on a PC and a phone', { skip: SKIP, timeout: 180_000 }, async t => {
  await made(); const b = await browser(); t.after(() => b.close());
  await Promise.all([[1440, 900], [390, 844]].map(async ([w, h]) => {
    const phone = w < 768, p = await b.page(w, h, '#/p/greengate/map'), is = async what => { await p.until('!document.getAnimations().some(a => a.effect.target?.closest?.("#tk") && a.effect.getTiming().iterations < 9)', 'the panel to arrive'); const r = await p.run(LOOK); assert.ok(Math.abs(r.under) <= 1 && Math.abs(r.foot) <= 1 && r.high > 400, `${w} ${what}: fills its room ${JSON.stringify(r)}`); assert.deepEqual([r.over, r.wide, r.y], [0, 0, 0], `${w} ${what}: the page doesn’t scroll`); return r; };
    await p.until(OPEN, 'the map from a link'); await p.until('document.querySelector(".p-lead") !== null', 'the page’s head'); assert.ok(await p.run(OPEN), 'and it is still there when the head comes'); await is('opened');
    assert.equal(await p.run('document.querySelector(".p-tabs .tab:nth-child(2)").textContent + document.querySelector(".p-tabs [aria-current]").textContent'), 'MapMap', 'after Overview');
    await p.run(INSIDE);

    // Named to the lead: an idea in words, a task by its chip. Nothing is sent.
    await p.run(`M.open(M.V.P.by['C-1']); document.querySelector('.pm-sheet .pm-main').click()`); await p.until('/^About the idea “.+”: $/.test(document.getElementById("tkSay").value) && document.activeElement.id === "tkSay"', 'the idea named in the message box');
    if (!phone) { // the panel is beside the map: name another thing, and it takes the first one's place
      await p.run(`M.close(); M.open(M.V.P.by['aa11']); document.querySelector('.pm-sheet .pm-main').click()`); await p.until('document.getElementById("tkSay").value === "" && document.querySelector("#tkWith .tk-about")?.dataset.v === "aa11"', 'the task as a chip');
      await p.run(`M.close(); M.open(M.V.P.by['R-1']); document.querySelector('.pm-sheet .pm-main').click()`); await p.until('/^About the decision/.test(document.getElementById("tkSay").value) && !document.querySelector("#tkWith .tk-about")', 'the decision instead');
      await is('beside the conversation');
      // With a story open as well, little is left for the buttons at the map's foot: each one shown is whole and can be pressed.
      await p.run(`M.close(); M.leave(); M.tapped(M.V.P.by['C-1'])`); await p.until('!!M.Story.now && !document.querySelector(".pm-story").getAnimations().length', 'the story beside the conversation');
      for (const wide of [0, 1000, 880, 768]) for (const many of [false, true]) { // as the window leaves it, then down to the narrowest a PC gets; with little and with much to tell
        if (wide) { await p.run(`document.querySelector('.p-map-in').style.width = '${wide}px'`); await p.until(`M.V.w === ${wide}`, `a map ${wide} px wide`); }
        const foot = await p.run(`(${FOOT})(${many})`); assert.ok(foot.shown.length >= 2 && foot.shown.includes('1 working'), `there is something to press ${JSON.stringify(foot)}`); assert.deepEqual(foot.wrong, [], `the foot of a map ${wide || foot.wide} px wide, ${many ? 'much' : 'little'} to tell`);
      }
      await p.run(`M.leave(); document.querySelector('.p-map-in').style.width = '800px'`); await p.until('M.V.w === 800 && document.querySelector(".pm-told-it").offsetWidth > 0', 'What happened is back without a story');
      await p.run(`document.querySelector('.pm-told-it').focus(); document.querySelector('.pm-told-it').click()`); await p.until('!!M.Story.now && document.activeElement.offsetWidth > 0 && !!document.activeElement.closest(".pm-map")', 'the keyboard still on the map when the pressed button makes way');
      await p.run(`document.querySelector('.p-map-in').style.width = ''; document.getElementById('tkSay').focus()`);
    }
    await p.run('Talk.open().then(() => document.querySelector("#tkHead [data-tk=close], #tkHead .tk-x, #tkHead .tk-back"))'); assert.ok(!fs.existsSync(path.join(HOME, 'projects', 'greengate', 'chat.jsonl')), 'nothing was sent');
    await p.run(phone ? 'history.back()' : 'document.querySelector("#tkHead .tk-x").click()'); await p.until('!document.querySelector(".hf").dataset.talk', 'the conversation closed'); await p.run('M.close()'); await is('after the conversation');

    // From a scrolled tab and back: the tab row stays where it was pressed.
    await p.run('location.hash = "#/p/greengate/tasks"'); await p.until('!!document.querySelector(".p-list") && !document.querySelector(".pm-map")', 'the tasks'); assert.equal(await p.run('document.querySelectorAll(".p-map-in").length'), 0, 'nothing of the map is left');
    await p.run('document.querySelector(".project").style.minHeight = "2000px"; scrollTo(0, 40)'); await sleep(100); const was = (await p.run('document.querySelector(".p-tabs").getBoundingClientRect().top'));
    await p.run('document.querySelector(".p-tabs .tab:nth-child(2)").click()'); await p.until(OPEN, 'the map again'); const now = await is('from a scrolled tab'); assert.ok(Math.abs(now.tab - was) <= 1, `${w}: the tab row stayed (${was}, ${now.tab})`);
    await p.run('document.querySelector(".p-tabs .tab:nth-child(1)").click()'); await p.until(`!!document.querySelector("${OVERVIEW}")`, 'the overview'); assert.ok(Math.abs(await p.run('document.querySelector(".p-tabs").getBoundingClientRect().top') - was) <= 1, `${w}: and back`);
    await p.close();
  }));

  // A task finishes while the map is open: it is told by itself, and the view stays exactly as it was.
  const p = await b.page(1440, 900, '#/p/greengate/map'); await p.until(OPEN, 'the map'); await p.run(INSIDE); await sleep(400);
  const cam = await p.run('JSON.stringify(M.V.cam)'); assert.equal(await p.run('M.V.P.by.aa11.state'), 'working');
  card('aa11', { status: 'done' }); await p.until('M.V.P.by.aa11.state === "done"', 'the task to finish on the map'); assert.equal(await p.run('JSON.stringify(M.V.cam)'), cam);
  assert.ok(await p.run(`fetch('/map/map.css').then(r => r.ok)`)); assert.deepEqual(b.errors, []);
});
