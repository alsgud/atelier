// A changed picture note in the Inbox, and a task's own pictures in the app's full-screen viewer (C-71; piece 5 of
// atelier/briefs/r10-finish-and-protect.md): a made-up project on a real server, in the installed Edge or Chrome, headless,
// on a phone and a PC, dark and light. A note the lead changed comes to the Inbox, is sent back, comes again under the same
// key and is closed; a task's picture is marked although no area has it; a recording plays; ordinary pictures in a
// conversation, on the map and in the Inbox open as before. Without a browser this is skipped.
//   node --test test/ui-note-inbox.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-note-inbox-'))), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
// Set before anything that reaches lib/home.mjs is loaded, and checked before a file is written.
assert.equal((await import('../lib/home.mjs')).HOME, HOME, 'this test must never run on the real Atelier home');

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

// Two tasks: bb22 is under a subject of the map, cc33 under none.
const SIZES = [[390, 844, 'dark'], [390, 844, 'light'], [1440, 900, 'dark'], [1440, 900, 'light']], SPOT = { x: 0.2, y: 0.4, w: 0.1, h: 0.2 };
let S, store, map, asks, chat, fixes = 0;
const proof = (task, name) => path.join(HOME, 'runs', task, 'evidence', name);
const fix = (id, text, bytes = png(320, 200, [40, 120, 200])) => store.changed(G, id, { file: put(path.join(map.mapDir(G), `fix-${++fixes}.png`), bytes), text });

before(async () => {
  const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), repo = path.join(root, 'repo');
  map = await import('../lib/project-map.mjs'); store = await import('../lib/picture-notes.mjs'); asks = await import('../lib/asks.mjs'); chat = await import('../lib/chat.mjs');
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
  put(path.join(repo, 'shop/basket.js'), '// made up\n'); put(path.join(repo, 'atelier/CHARTER.md'), '# Charter\n\nA made-up shop.\n'); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'first');
  fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true }); put(path.join(HOME, 'repos.json'), { [G]: repo }); project.init(G);
  put(path.join(map.mapDir(G), 'names.json'), { subjects: [{ id: 'shop', name: 'The shop', paths: ['shop/'] }] });
  const now = new Date().toISOString(), card = (id, title, files) => put(path.join(HOME, 'board', `${id}.md`), `---\nid: ${id}\ntitle: ${title}\nproject: ${G}\nrole: designer\nstatus: done\n${files}created: ${now}\nupdated: ${now}\n---\nDo it.\n`);
  card('bb22', 'Draw the week’s box', 'files: shop/**\n'); card('cc33', 'Tidy the odds and ends', '');
  for (let n = 1; n <= 4; n++) put(proof('bb22', `screen ${n}.png`), png(320, 200, [40 * n, 130, 90]));
  for (const [i, name] of ['basket.png', 'checkout-390.png', 'end.png', 'start.png'].entries()) put(proof('cc33', name), png(320, 200, [90, 50 * i, 130]));
  const port = await freePair(), base = `http://127.0.0.1:${port}`, log = console.log;
  console.log = () => {}; const server = dashboard.serve({ port, tailscale: false }); await started(server); console.log = log;
  server.keepAliveTimeout = 120_000; // or a test that waits a while finds its connection just closed
  await map.refreshMap(G, { force: true });
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' }), cookie = r.headers.get('set-cookie').split(';')[0];
  const ask = (p, o = {}) => fetch(base + p, { ...o, headers: { cookie, ...o.headers } });
  S = { base, server, cookie,
    async add(picture, text) {
      const p = (await (await ask(`/api/picture-notes/${G}?picture=${enc(picture)}`)).json()).picture;
      const a = await ask('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Atelier': '1' }, body: JSON.stringify({ action: 'picture-note', project: G, area: p.area, picture, spot: SPOT, text, seen: p.seen }) }), j = await a.json();
      assert.equal(a.status, 200, JSON.stringify(j)); return j.result;
    } };
});
after(async () => {
  // Again and again: a connection the browser had just opened outlives the first go, and would hold this for two minutes.
  const cut = setInterval(() => S?.server.closeAllConnections(), 100); await new Promise(r => (S ? S.server.close(r) : r())); clearInterval(cut);
  await until(() => !fs.existsSync(path.join(HOME, 'projects', G, 'map', 'refresh.lock')), 'the last map to be made').catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- a headless browser, as in test/ui-picture-notes.test.mjs ----------
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;
let profiles = 0;
async function browser() {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, `profile-${++profiles}`)}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(), errors = []; let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const late = setTimeout(() => no(new Error(`the browser didn’t answer ${method}`)), 15_000), over = f => x => { clearTimeout(late); f(x); }; waiting.set(++n, { ok: over(ok), no: over(no) }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    async page(w, h, theme, hash) {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId), [name, value] = S.cookie.split('='), phone = w < 768;
      await to('Runtime.enable'); await to('Page.enable'); await to('Emulation.setFocusEmulationEnabled', { enabled: true }); // several pages at once, each as if it were in front
      await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone }); if (phone) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
      await to('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('atelier-theme', '${theme}'); } catch { /* about:blank */ }` });
      await to('Network.setCookie', { name, value, url: S.base }); await to('Page.navigate', { url: `${S.base}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      // Long, because beside the other test files a busy PC draws these pages many times slower.
      const see = (x, what) => until(() => run(x).catch(() => false), `${what} (${w} px, ${theme})`, 60_000), there = q => `!!document.querySelector('${q}')?.getClientRects().length`;
      const mouse = (type, x, y) => to('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }), touch = (type, ...p) => to('Input.dispatchTouchEvent', { type, touchPoints: p });
      const tap = async (x, y) => { if (phone) { await touch('touchStart', { x, y }); await touch('touchEnd'); } else { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); } };
      /* A real press in the middle of what q names, once it stands still and is what lies there. */
      const press = async (q, { scroll = false } = {}) => { if (scroll) await see(`(() => { const e = document.querySelector('${q}'); e?.scrollIntoView({ block: 'center', behavior: 'instant' }); return !!e; })()`, q); const p = await see(`(async () => { const e = document.querySelector('${q}'), at = () => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, a = at(); await new Promise(r => setTimeout(r, 120)); const c = at(), top = document.elementFromPoint(...c); return a.join() === c.join() && (e === top || e.contains(top)) && c; })()`, `${q} to press`); await tap(...p); return p; };
      /* The time to undo stands still while the pointer lies on its message. */
      const aside = () => (phone ? null : to('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 }));
      const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await to('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
      return { run, see, there, press, aside, key, phone, to, type: text => to('Input.insertText', { text }), text: q => run(`document.querySelector('${q}')?.innerText || ''`), close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    } };
}

const LOADED = `(i => i.length === 3 && i.every(x => x.naturalWidth))([...document.querySelectorAll('.pn-in .pn-frame img')])`;
/* What scrolls by itself inside the open item, which on a phone must be nothing but the page. */
const INSIDE = `[...document.querySelectorAll('.focus, .focus *')].filter(e => e.tagName !== 'TEXTAREA' && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map(e => e.className)`;
const REACH = `['primary', 'secondary'].every(a => { const b = document.querySelector('.dock [data-act="' + a + '"]'), r = b.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.height >= (innerWidth < 768 ? 44 : 30) && (at === b || b.contains(at)); })`;

test('a changed note comes to the Inbox, is sent back, comes again and is closed', { skip: SKIP, timeout: 360_000 }, async t => {
  const ids = []; for (let n = 1; n <= 4; n++) { const id = await S.add(`p:bb22:screen ${n}.png`, `Bigger, please ${n}`); fix(id, `First answer ${n}`); ids.push(id); }
  const b = await browser(); t.after(() => b.close());
  await Promise.all(SIZES.map(async ([w, h, theme], i) => {
    const id = ids[i], key = `picture-note:${G}:${id}`, note = () => store.get(G, id), p = await b.page(w, h, theme, `#/inbox/${enc(key)}`), row = `.qitem[data-id="${key}"]`, dock = a => `.dock [data-act="${a}"]`;
    await p.see(LOADED, 'before and after'); assert.equal(await p.run('document.documentElement.dataset.theme'), theme);
    const said = await p.text('.focus'); for (const words of ['Review this', 'You asked', `Bigger, please ${i + 1}`, 'The lead says', `First answer ${i + 1}`]) assert.ok(said.includes(words), words); assert.doesNotMatch(said, /Just so you know|Nothing to decide|Open the project to act/);
    const [f1, f2] = await p.run(`[...document.querySelectorAll('.pn-in .pn-frame')].map(f => { const r = f.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })`); assert.deepEqual(f1.slice(1), f2.slice(1), 'side by side, the same size'); assert.ok(f2[0] >= f1[0] + f1[2] && f1[2] > 120 && f1[3] >= 200, String([f1, f2]));
    assert.deepEqual(await p.run(`[...document.querySelectorAll('.pn-in .pn-frame')].map(f => !f.querySelector('.pn-ring').hidden)`), [true, true], 'the same place is marked on both');
    assert.ok(await p.run('document.documentElement.scrollWidth <= innerWidth')); if (p.phone) assert.deepEqual(await p.run(INSIDE), []); assert.ok(await p.run(REACH), 'both buttons in reach');

    // Each opens whole, over the window, and closing it leaves the owner where they were.
    await p.press('.pn-open[data-which="after"]', { scroll: true }); await p.see(`document.querySelector('.zm-it')?.naturalWidth && /After/.test(document.querySelector('.zm-cap').textContent)`, 'the whole picture'); assert.equal(await p.run(p.there('.pn-go')), false, 'not a picture to mark'); await p.press('.zm-x button'); await p.see(`!document.querySelector('.zm-it') && document.activeElement?.dataset.which === 'after'`, 'back on it');

    // "Not yet" needs words; "Close the note" would lose them, so it says so and does nothing.
    await p.press(dock('secondary')); await p.see(`/still wrong/.test(document.querySelector('#noteErr')?.textContent)`, 'what is missing'); await p.press('#note'); await p.type(`Still too small ${i + 1}`);
    await p.press(dock('primary')); await p.see(`/doesn’t send these words/.test(document.querySelector('#noteErr')?.textContent)`, 'why it doesn’t close'); assert.equal(note().state, 'changed'); assert.equal(await p.run(`document.querySelector('#note').value`), `Still too small ${i + 1}`);

    // Sent back, taken back with the words still there, and sent back again.
    await p.press(dock('secondary')); await p.press('[data-act="toast-undo"]'); await p.see(`document.querySelector('#note')?.value === 'Still too small ${i + 1}' && !document.querySelector('#toasts').firstChild`, 'the words, back with the item'); assert.equal(note().state, 'changed', 'nothing went');
    await sleep(700); await p.press(dock('secondary')); await p.aside(); await until(() => note().state === 'sent', 'it sent back', 20_000); assert.equal(note().thread.at(-1).text, `Still too small ${i + 1}`);

    // The lead is quick: the page may never have seen it gone. It comes again, and no old answer stands under the new remark.
    fix(id, `Second answer ${i + 1}`); await p.see(`(async () => { await refresh(); return ${p.there(row)} || document.querySelector('.pn-in') && /Second answer ${i + 1}/.test(document.querySelector('.focus').innerText); })()`, 'the note again');
    if (!(await p.text('.focus')).includes(`Second answer ${i + 1}`)) await p.press(row, { scroll: true });
    await p.see(`/Second answer ${i + 1}/.test(document.querySelector('.focus').innerText) && ${LOADED}`, 'the new answer');
    const again = await p.text('.focus'); assert.ok(again.indexOf(`Still too small ${i + 1}`) > again.indexOf(`Bigger, please ${i + 1}`) && again.indexOf('Second answer') > again.indexOf('Still too small'), again); assert.ok(!again.includes('First answer'), 'the old answer waits in its fold');
    assert.ok((await p.run(`document.querySelector('.focus details').textContent`)).includes(`First answer ${i + 1}`));

    // It changes under the owner's eyes, to a picture of another shape: said, the words kept, and no box that claims a place.
    await sleep(700); await p.press('#note'); await p.type('Hm'); fix(id, `Third answer ${i + 1}`, png(200, 320, [200, 40, 40])); await p.see(`(async () => { await refresh(); return /This changed since/.test(document.querySelector('.dock').innerText) && /Third answer/.test(document.querySelector('.focus').innerText) && ${LOADED}; })()`, 'word of the newer change'); assert.equal(await p.run(`document.querySelector('#note').value`), 'Hm');
    await p.see(p.there('.pn-other'), 'why both are whole'); assert.deepEqual(await p.run(`[...document.querySelectorAll('.pn-in .pn-frame')].map(f => !f.querySelector('.pn-ring').hidden)`), [true, false]);
    assert.ok(await p.run(`[...document.querySelectorAll('.pn-in .pn-frame')].every(f => { const a = f.getBoundingClientRect(), b = f.querySelector('img').getBoundingClientRect(); return b.x >= a.x - 1 && b.y >= a.y - 1 && b.right <= a.right + 1 && b.bottom <= a.bottom + 1; })`), 'both whole');

    await sleep(1100); await p.run(`(() => { const n = document.querySelector('#note'); n.value = ''; n.dispatchEvent(new Event('input', { bubbles: true })); })()`); await p.press(dock('primary')); await p.aside(); await until(() => note().state === 'closed', 'it closed', 20_000).catch(async e => { throw new Error(`${e.message} (${w} ${theme})\n${await p.text('.dock')}\n${await p.text('#toasts')}\n${await p.run('location.hash')} ${JSON.stringify(note())}`); });
    await p.see(`(async () => { await refresh(); return !document.querySelector('${row}') && !/Third answer ${i + 1}/.test(document.querySelector('.focus')?.innerText || ''); })()`, 'the note gone'); await p.close();
  }));
  assert.deepEqual(b.errors, []);
});

/* A second of a made-up recording, by the browser's own recorder. */
const RECORD = `(async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'), r = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' }), got = []; r.ondataavailable = e => got.push(e.data); r.start(); for (let i = 0; i < 30; i++) { g.fillStyle = 'hsl(' + i * 12 + ' 50% 40%)'; g.fillRect(0, 0, 320, 200); await new Promise(f => setTimeout(f, 50)); } await new Promise(f => { r.onstop = f; r.stop(); }); let s = ''; for (const b of new Uint8Array(await new Blob(got).arrayBuffer())) s += String.fromCharCode(b); return btoa(s); })()`;
test('a task’s pictures open in the app’s viewer, all of them, can be marked without an area, and its recording plays', { skip: SKIP, timeout: 240_000 }, async t => {
  const b = await browser(); t.after(() => b.close()); const first = await b.page(400, 300, 'dark', '#/projects'); await first.see('document.readyState === "complete"', 'a page to record on'); put(proof('cc33', 'walk.webm'), Buffer.from(await first.run(RECORD), 'base64')); await first.close();
  await Promise.all([[390, 844, 'light', 'end.png', 'End'], [1440, 900, 'dark', 'start.png', 'Start']].map(async ([w, h, theme, file, name]) => {
    const p = await b.page(w, h, theme, '#/t/cc33'), cap = () => p.text('.zm-cap'), shot = f => `.t-proof [data-shot="cc33/${f}"]`, pic = `p:cc33:${file}`;
    await p.see(p.there(shot('basket.png')), 'the proof'); assert.equal(await p.run(`document.querySelectorAll('dialog img, #t-lb').length`), 0, 'the old viewer is gone');

    // Every one of them, a step at a time, each with its name and its place in the row.
    await p.press(shot('basket.png'), { scroll: true }); await p.see(`document.querySelector('.zm-it')?.naturalWidth`, 'the picture'); assert.match((await cap()).replace(/\s+/g, ' '), /^Basket 1 of 5$/); const names = [];
    for (let i = 1; i <= 5; i++) { await p.see(`document.querySelector('.zm-cap').textContent.includes('${i} of 5')`, `number ${i}`); names.push((await cap()).split('\n')[0].trim()); if (i < 5) await p.key('ArrowRight', 39); } assert.deepEqual([...names].sort(), ['Basket', 'Checkout 390', 'End', 'Start', 'Walk']);

    // One is marked. Its task is under no subject, and nothing on the way speaks of an area.
    for (let i = 0; i < 5 && !(await cap()).startsWith(name); i++) { await p.key('ArrowLeft', 37); await sleep(150); } await p.see(p.there('.pn-go'), 'the way to mark it');
    await p.press('.pn-go'); await p.see(p.there('.pn-card'), 'the box to write in'); await p.press('.zm-it'); await p.see('document.activeElement.tagName === "TEXTAREA"', 'the box ready for words'); await p.type(`Marked at ${w}`); assert.doesNotMatch(await p.text('#tkOver'), /\barea\b/i); await p.press('.pn-card .btn-primary'); await p.see(p.there('.pn-pin.is-sent'), 'it sent');
    const n = store.list(G).find(x => x.text === `Marked at ${w}`); assert.deepEqual([n.picture, n.area, n.state], [pic, '', 'sent']);
    await p.press('.zm-x button'); await p.see(`!document.querySelector('.zm-it') && document.activeElement?.dataset.shot === 'cc33/basket.png'`, 'back on the frame it came from');

    // The recording plays, and Back closes it.
    await p.press(shot('walk.webm'), { scroll: true }); await p.see(`(v => v?.tagName === 'VIDEO' && v.currentTime > 0.2)(document.querySelector('.zm-it'))`, 'the recording playing').catch(async e => { throw new Error(`${e.message}: ${await p.run(`(v => v?.tagName === 'VIDEO' ? JSON.stringify({ readyState: v.readyState, error: v.error && [v.error.code, v.error.message], duration: String(v.duration), paused: v.paused, currentTime: v.currentTime }) : 'no video is open')(document.querySelector('.zm-it'))`)}`); });assert.equal(await p.run(p.there('.pn-go')), false, 'a recording isn’t marked'); assert.equal(await p.run(p.there('.zm-v')), true); await p.run('history.back()'); await p.see(`!document.querySelector('.zm-it')`, 'the page again'); assert.equal(await p.run('location.hash'), '#/t/cc33');

    // The lead changes it: the Inbox says whose picture it is without an area, and it is closed there.
    fix(n.id, 'Done as you asked'); const item = `picture-note:${G}:${n.id}`; await p.see(`(async () => { await refresh(); return state.queue.some(q => q.key === '${item}'); })()`, 'word of the change'); await p.run(`location.hash = ${JSON.stringify(`#/inbox/${enc(item)}`)}`); await p.see(`${LOADED} && /Marked at ${w}/.test(document.querySelector('.focus').innerText)`, 'it in the Inbox'); const said = await p.text('.focus'); assert.match(said, /a task’s picture/); assert.doesNotMatch(said, /\barea\b|“”/i);
    await sleep(500); await p.press('.dock [data-act="primary"]'); await p.aside(); await until(() => store.get(G, n.id).state === 'closed', 'it closed', 20_000); await p.close();
  }));
  assert.deepEqual(b.errors, []);
});

test('ordinary pictures in the Inbox, in a conversation and on the map open as before, without a line of words on them', { skip: SKIP, timeout: 180_000 }, async t => {
  const two = [1, 2].map(n => put(path.join(root, `plain-${n}.png`), png(320, 200, [n * 90, 90, 40]))), ask = asks.ask(G, { kind: 'feedback', title: 'Which one?', body: 'These are two made-up pictures of the shop. The team needs your pick to go on. Once you say which, it builds that one.', todo: 'Pick one', attach: two.map((f, i) => `${f}=Plain ${i + 1}`) }); chat.say(G, { text: 'Here they are', attach: two.map((f, i) => `${f}=Plain ${i + 1}`) });
  const b = await browser(); t.after(() => b.close());
  await Promise.all([[390, 844, 'dark'], [1440, 900, 'light']].map(async ([w, h, theme]) => {
    const p = await b.page(w, h, theme, '#/projects'), key = `ask:${G}:${ask.id}`, opened = `document.querySelector('.zm-it')?.naturalWidth === 320 && document.querySelector('.zm-cap').hidden`, shut = async () => { await p.press('.zm-x button'); await p.see(`!document.querySelector('.zm-it')`, 'it closed'); };
    await p.see(`(async () => { await refresh(); return state.queue.some(q => q.key === '${key}'); })()`, 'the lead’s message'); await p.run(`location.hash = '#/inbox/${enc(key)}'`);
    await p.see(`document.querySelectorAll('.focus a.frame img').length === 2`, 'the lead’s pictures'); await p.press('.focus a.frame', { scroll: true }); await p.see(opened, 'an Inbox picture'); await p.key('ArrowRight', 39); await p.see(`/2 of 2/.test(document.querySelector('[data-say]').textContent)`, 'the next one'); await shut();
    await p.run(`Talk.open('${G}')`); await p.press('#tkThread [data-tk="file"]', { scroll: true }); await p.see(opened, 'a picture of the conversation'); await shut();
    if (p.phone) { await p.run('history.back()'); await sleep(300); } else await p.run(`Talk.open('${G}')`);
    await p.run(`location.hash = '#/p/${G}/map/shop'`); await p.see(p.there('.pm-area .pm-slot'), 'the area'); await p.run(`(() => { const s = [...document.querySelectorAll('.pm-area .pm-slot')].find(e => e.pic); s.scrollIntoView({ block: 'center' }); s.click(); })()`); await p.see(`${opened} && ${p.there('.pn-go')}`, 'a picture of the map, ready to mark'); await shut(); await p.close();
  }));
  assert.deepEqual(b.errors, []);
});
