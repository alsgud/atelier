// Overview and the map agree on who has gone quiet (C-73, atelier/briefs/r10-finish-and-protect.md, piece 6). Overview
// knows from the live status; the stored map can't. One made-up task goes quiet and comes back while it is read on
// Overview, on the map in both views and in its area, on a PC and a phone: the same words, not counted or lit as
// working, neither lilac nor red, and nothing on the map moves or loads again. A throwaway dashboard (its own
// ATELIER_HOME, no tick) in the installed Edge or Chrome, headless, driven over its debugging socket as
// test/ui-page-end.test.mjs does. Without a browser, or before Node 22 (no WebSocket), it is skipped.
//   node --test test/ui-map-quiet.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-map-quiet-')), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const put = (file, x) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)); };
const until = async (look, what, ms = 40_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const r = await look(); if (r) return r; } throw new Error(`waited ${ms / 1000} s for ${what}`); };
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;

// ---------- a made-up vegetable box shop: two tasks at work on the vans, one picture of them ----------
function png(w, h, [r, g, b]) {
  const crc = buf => { let c = ~0; for (const x of buf) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([n, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), part('IEND', Buffer.alloc(0))]);
}
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
const card = (id, title, over = {}) => { const now = new Date().toISOString(); put(path.join(HOME, 'board', `${id}.md`), `---\n${Object.entries({ id, title, project: 'greengate', role: 'builder', status: 'running', files: 'vans/**', for: 'C-2', iterations: 3, hours: 1, created: now, updated: now, ...over }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nDo it.\n`); };
const logOf = id => path.join(HOME, 'runs', id, 'iter-01.jsonl');
// The task's own log is what Overview goes by: untouched for a while, the task has gone quiet.
const quietFor = (min, id = 'aa11') => { const t = new Date(Date.now() - min * 60_000); fs.utimesSync(logOf(id), t, t); };

async function atelier() {
  const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), repo = path.join(root, 'repo');
  for (const f of ['shop/basket.js', 'shop/pay.js', 'vans/routes.py', 'vans/days.py']) put(path.join(repo, f), '// made up\n');
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true });
  put(path.join(HOME, 'repos.json'), { greengate: repo });
  project.init('greengate');
  put(path.join(HOME, 'projects', 'greengate', 'checklist.json'), [{ n: 1, at: '2026-03-03T00:00:00Z', status: 'building', items: [{ id: 'C-1', text: 'Swap one vegetable in the shop without calling', status: 'open' }, { id: 'C-2', text: 'The vans never wait at the school', status: 'open' }] }]);
  card('aa11', 'Plan the van route'); card('aa12', 'Pick the delivery days');
  card('cc33', 'Draw the van stops', { status: 'done' }); put(path.join(HOME, 'runs', 'cc33', 'evidence', 'stops.png'), png(480, 300, [70, 130, 90]));
  for (const id of ['aa11', 'aa12']) put(logOf(id), `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the routes.' }] } })}\n`);
  const port = await freePair(), base = `http://127.0.0.1:${port}`, log = console.log;
  console.log = () => {};
  const server = dashboard.serve({ port, tailscale: false });
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  return { base, server, cookie: r.headers.get('set-cookie').split(';')[0] };
}

async function browser(home) {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(), errors = []; let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    async page(w, h, hash) {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId), [name, value] = home.cookie.split('=');
      await to('Runtime.enable'); await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 }); if (w < 768) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
      await to('Network.setCookie', { name, value, url: home.base }); await to('Page.navigate', { url: `${home.base}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      // hear: the same, asking the page to read afresh each time, rather than sitting out its 15 s between reads.
      const see = (x, what) => until(() => run(x).catch(() => false), what);
      return { run, until: see, hear: (x, what) => see(`refresh(true).then(() => !!(${x}))`, what), close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    } };
}

// The task's row on Overview, in words; '' until it is there.
const ROW = `([...document.querySelectorAll('.pp-over .row')].find(e => e.textContent.includes('Plan the van route'))?.textContent || '')`;
const INSIDE = `Promise.all(['base', 'story', 'map', 'simple'].map(f => import('/map/' + f + '.js'))).then(l => { window.M = Object.assign({}, ...l); return true; })`;
// Everything that must hold still: where each thing stands, and the camera.
const PLACES = `JSON.stringify([M.V.cam, M.V.P.all.map(o => [o.id, o.x, o.y, o.w, o.h, o.tilt])])`;
const FOOT = `[...document.querySelectorAll('.pm-status button')].map(b => b.getAttribute('aria-label'))`;
const TILE = `[...document.querySelectorAll('.pm-ar-task')].find(e => e.textContent.includes('Plan the van route'))`;
const AREA = `(() => { const t = ${TILE}, lit = getComputedStyle(document.documentElement).getPropertyValue('--active').trim(), needs = getComputedStyle(document.documentElement).getPropertyValue('--needs').trim(), probe = c => { const e = document.body.appendChild(document.createElement('i')); e.style.color = c; const r = getComputedStyle(e).color; e.remove(); return r; }, shade = getComputedStyle(t.querySelector('.pm-frame')).boxShadow + getComputedStyle(t.querySelector('.pm-ar-cap .pm-win')).color;
  return { text: t.querySelector('small').textContent, head: t.closest('section').querySelector('h3').textContent, lit: t.classList.contains('pm-ar-lit'), coloured: [probe(lit), probe(needs)].some(c => shade.includes(c)) }; })()`;

test('the same task goes quiet and comes back, on Overview, the map and its area', { skip: SKIP, timeout: 420_000 }, async t => {
  const home = await atelier(); let b;
  t.after(async () => {
    await b?.close();
    home.server.closeAllConnections?.();
    await new Promise(r => home.server.close(r));
    await until(() => !fs.existsSync(path.join(HOME, 'projects', 'greengate', 'map', 'refresh.lock')), 'the last map to be made').catch(() => {});
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
  });
  b = await browser(home);
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    quietFor(52);
    const p = await b.page(w, h, '#/p/greengate/overview');
    const go = hash => p.run(`location.hash = ${JSON.stringify(hash)}; true`);
    await p.until('typeof state !== "undefined" && !!state', 'the dashboard'); await p.hear(`${ROW}.includes('Gone quiet')`, `${w}: Overview to say it`);

    // The map opened from there says the same, in both views.
    await go('#/p/greengate/map'); await p.until('!!document.querySelector(".pm-map") && !document.querySelector(".pm-bare")', 'the map'); await p.run(INSIDE);
    await p.run(`document.querySelector('.pm-seg [data-v="full"]').click(); true`);
    await p.until('M.V.P.by.aa11?.state === "quiet"', `${w}: the map to hear of it`); await sleep(500);
    assert.deepEqual((await p.run(FOOT)).filter(x => /quiet|working/.test(x)), ['1 working', '1 gone quiet'], `${w}: counted apart`);
    const mark = `[...document.querySelectorAll('.pm-live')].find(e => e.getAttribute('aria-label').includes('Gone quiet'))`;
    assert.deepEqual(await p.run(`[${mark}.classList.contains('pm-hush'), getComputedStyle(${mark}.querySelector('.pm-glass')).animationName, document.querySelectorAll('.pm-live').length]`), [true, 'none', 2], `${w}: its window is dark and still`);
    await p.run('M.tapped(M.V.P.by.aa11); true'); await p.until('document.querySelector(".pm-story")?.textContent.includes("gone quiet")', 'its story to say it');
    assert.equal(await p.run('document.querySelector(".pm-story .pm-at.pm-work") === null'), true); await p.run('M.leave(); true'); await sleep(800);
    for (const view of ['full', 'simple']) {
      await p.run(`document.querySelector('.pm-seg [data-v="${view}"]').click(); true`); await sleep(900);
      const before = await p.run(PLACES);
      quietFor(0); await p.hear('M.V.P.by.aa11.state === "working"', `${w} ${view}: it to come back`); await sleep(300);
      assert.deepEqual((await p.run(FOOT)).filter(x => /quiet|working/.test(x)), ['2 working'], `${w} ${view}`);
      assert.equal(await p.run(PLACES), before, `${w} ${view}: nothing moved when it came back`);
      quietFor(52); await p.hear('M.V.P.by.aa11.state === "quiet"', `${w} ${view}: quiet again`); await sleep(300);
      assert.equal(await p.run(PLACES), before, `${w} ${view}: nor when it went quiet`);
    }
    // A sign is pressed, its task opened, and the last thing under the sign changes state. Nobody touched the page, so the
    // camera and what is open stay; the owner's own Escape still closes it and goes back to the view from before the sign.
    const CAM = 'JSON.stringify(M.V.cam)', OPEN = `JSON.stringify([M.V.ui.story.hidden ? '' : M.V.ui.story.textContent.includes('Plan the van route'), M.V.ui.sheet.hidden ? '' : M.V.opened?.id])`, NOTHING = '["",""]';
    const escape = () => p.run(`M.V.ui.box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
    const both = async (first, second, what) => { quietFor(first, 'aa11'); quietFor(second, 'aa12'); await p.hear(`M.V.P.by.aa11.state === "${first ? 'quiet' : 'working'}" && M.V.P.by.aa12.state === "${second ? 'quiet' : 'working'}"`, what); };
    for (const view of w < 768 ? ['full'] : ['full', 'simple']) {
      await p.run(`document.querySelector('.pm-seg [data-v="${view}"]').click(); true`); await sleep(800);
      // [the sign, how long aa11 has been silent before and after, how long aa12 has]: each empties the group pressed.
      for (const [sign, was, then, other] of [['1 working', 0, 52, 52], ['1 gone quiet', 52, 0, 0]]) {
        const at = `${w} ${view}, "${sign}" pressed`;
        await both(was, other, `${at}: the states before`); await sleep(300);
        const home = await p.run(CAM);
        await p.run(`document.querySelector('.pm-status [aria-label="${sign}"]').click(); true`); await sleep(800);
        assert.notEqual(await p.run(CAM), home, `${at}: the sign moves the camera`);
        for (let i = 0; i < 2 && await p.run(OPEN) === NOTHING; i++) { await p.run('M.tapped(M.V.P.by.aa11); true'); await sleep(800); }
        const cam = await p.run(CAM), open = await p.run(OPEN);
        assert.notEqual(open, NOTHING, `${at}: the task opens`);
        await both(then, other, `${at}: its state to change`); await sleep(800);
        assert.equal(await p.run(CAM), cam, `${at}: the map stays where it is`);
        assert.equal(await p.run(OPEN), open, `${at}: what was open stays open`);
        assert.equal(await p.run(`/gone quiet/i.test((M.V.ui.story.hidden ? M.V.ui.sheet : M.V.ui.story).textContent)`), !!then, `${at}: and says how it is now`);
        assert.deepEqual(await p.run(`[M.V.ui.found.hidden, document.querySelectorAll('.pm-status [aria-pressed="true"]').length]`), [true, 0], `${at}: the sign has gone out`);
        for (let i = 0; i < 3 && (await p.run(OPEN) !== NOTHING || await p.run(CAM) !== home); i++) { await escape(); await sleep(800); }
        assert.deepEqual([await p.run(OPEN), await p.run(CAM)], [NOTHING, home], `${at}: Escape still closes and goes back`);
      }
    }
    await both(52, 0, `${w}: one gone quiet, one at work again`); await sleep(300);

    // Simple draws on a canvas: what its line under the subject is made from, and the words in the subject's story.
    assert.deepEqual(await p.run('M.Simple.note(M.V.P.by[M.V.P.by.aa11.sub]).filter(([k]) => k === "work" || k === "hush").map(([k]) => k)'), ['work', 'hush'], `${w}: one at work, one gone quiet`);
    await p.run('M.tapped(M.V.P.by[M.V.P.by.aa11.sub]); true'); await p.until('/1 being worked on, 1 gone quiet/.test(document.querySelector(".pm-nowline")?.textContent)', 'the subject’s story to count both'); await p.run('M.leave(); true'); await sleep(600);

    // With stuck work too there are four things to count at the foot, more than a phone holds: what is finished makes way.
    for (const wide of w < 768 ? [390, 375, 360] : [1440]) {
      await p.run(`document.querySelector('.p-map-in').style.width = '${wide < 768 ? wide + 'px' : ''}'; true`); await p.until(`M.V.w === ${wide < 768 ? wide : 'M.V.root.clientWidth'}`, 'the width'); await sleep(200);
      const spill = await p.run(`(() => { const m = M.V.m, task = m.nodes.find(n => n.id === 'aa11'); const more = structuredClone(m); more.v = 'stuck too'; more.nodes.push({ ...task, id: 'st1', state: 'stuck' });
        for (const at of [more.places.pc, more.places.phone, more.simple.places.pc.at, more.simple.places.phone.at]) at.st1 = at.aa11; M.update(more);
        const s = document.querySelector('.pm-status'), low = document.querySelector('.pm-low'), r = [...low.querySelectorAll('button')].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()), edge = document.querySelector('.pm-map').getBoundingClientRect().right;
        const out = { signs: [...s.querySelectorAll('button')].map(e => e.getAttribute('aria-label')), over: r.filter((x, i) => x.right > edge + 1 || (i && r[i - 1].right > x.left + 1)).length }; M.update({ ...m, v: 'as it was' }); return out; })()`);
      assert.ok(spill.signs.includes('1 gone quiet') && spill.signs.includes('1 stuck'), `${wide}: ${spill.signs}`); assert.equal(spill.over, 0, `${wide}: the foot of the map fits ${spill.signs}`);
    }
    await p.run(`document.querySelector('.p-map-in').style.width = ''; true`); await sleep(400);

    // Its area, open while it comes back and goes again: the words and the light change, the pictures stay as they are.
    const sub = await p.run('M.V.P.by.aa11.sub'); await go(`#/p/greengate/map/${encodeURIComponent(sub)}`);
    await p.until(`!!(${TILE}) && !!document.querySelector('.pm-area img')`, `${w}: the area`); await sleep(600);
    let a = await p.run(AREA);
    assert.equal(a.text, 'Builder. Gone quiet'); assert.equal(await p.run(`(e => e.scrollWidth <= e.clientWidth)((${TILE}).querySelector('small'))`), true, `${w}: the words are whole`);assert.equal(a.head, 'Being worked on: 1, gone quiet: 1'); assert.deepEqual([a.lit, a.coloured], [false, false], `${w}: neither lilac nor red`);
    await p.run('window.pics = [...document.querySelectorAll(".pm-area img")]; true');
    const same = 'window.pics.length > 0 && [...document.querySelectorAll(".pm-area img")].every((e, i) => e === window.pics[i])';
    quietFor(0); await p.hear(`!(${TILE}).textContent.includes('Gone quiet')`, `${w}: the area to hear it came back`);
    a = await p.run(AREA); assert.equal(a.head, 'Being worked on'); assert.equal(a.lit, true); assert.equal(await p.run(same), true, `${w}: no picture loaded again`);
    await go('#/p/greengate/overview'); await p.hear(`${ROW}.includes('Working')`, `${w}: Overview agrees it is back`); assert.equal(await p.run(`${ROW}.includes('Gone quiet')`), false);
    // Gone quiet while the map was away: the next visit says so from the start.
    quietFor(52); await p.hear(`${ROW}.includes('Gone quiet')`, `${w}: Overview again`);
    await go(`#/p/greengate/map/${encodeURIComponent(sub)}`); await p.until(`(${TILE})?.textContent.includes('Gone quiet')`, `${w}: the area from the start`);
    await p.close();
  }
  assert.deepEqual(b.errors, [], 'no errors in the page');
});
