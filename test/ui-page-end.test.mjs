// The page never scrolls past the end of the app (C-61). The owner saw the whole app slid up over black space with a
// long conversation open: each message's hidden screen-reader label is position:absolute, and the conversation's
// scroller was not its container, so the labels were not clipped by it and stretched the page. Layout decides this, so
// a real browser is the test: a throwaway dashboard (its own ATELIER_HOME, no tick) with 200 messages, in the
// installed Edge or Chrome, headless (no window, no dependencies: it is driven over its debugging socket). Every
// screen, at three window sizes, with the conversation closed, beside the page, full, and as the phone's own screen.
// Without a browser, or before Node 22 (no WebSocket), that part is skipped and only the style rule is checked.
//   node --test test/ui-page-end.test.mjs
//   PAGE_END_EVIDENCE=<folder>  also writes the table (table.md) and a screenshot of the PC picture there
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-page-end-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const EVIDENCE = process.env.PAGE_END_EVIDENCE;

test('the conversation scroller holds its own hidden labels', () => {
  const css = fs.readFileSync(new URL('../dashboard/talk.css', import.meta.url), 'utf8');
  assert.match(css, /\n\.tk-scroll \{[^}]*position: relative;/);
});

const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [
    path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;

// ---------- the browser, over its debugging socket ----------
async function browser() {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, 'profile')}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => {
    let said = '';
    const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000);
    child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } });
    child.once('error', no);
  });
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const waiting = new Map(), errors = [];
  let n = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const close = async () => {
    const gone = new Promise(r => child.exitCode !== null ? r() : child.once('exit', r));
    send('Browser.close').catch(() => {});
    const late = setTimeout(() => child.kill(), 10_000);
    await gone;
    clearTimeout(late);
    ws.close();
  };
  async function page(base, cookie, { w, h }) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const to = (method, params) => send(method, params, sessionId);
    const phone = w < 768;
    await to('Runtime.enable');
    await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone });
    if (phone) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
    const [name, value] = cookie.split('=');
    await to('Network.setCookie', { name, value, url: base });
    await to('Page.navigate', { url: `${base}/#/inbox` });
    const run = async expression => {
      const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expression, what) => {
      for (let i = 0; i < 200; i++) { if (await run(expression).catch(() => false)) return; await sleep(100); }
      throw new Error(`waited 20 s for ${what}`);
    };
    await until('typeof Talk !== "undefined" && !!document.querySelector("#view *") && !!state', 'the dashboard');
    return { run, until, to, close: () => send('Target.disposeBrowserContext', { browserContextId }) };
  }
  return { page, close, errors };
}

// ---------- what is measured, in the page ----------
// over: how far the page scrolls beyond the end of the app. loose: hidden or placed things inside a scroller that is not
// their container, so it neither clips nor scrolls them (the fault itself, also where the page is still tall enough).
const MEASURE = `(() => {
  scrollTo(0, 1e7);
  const end = Math.max(innerHeight, document.querySelector('.hf').getBoundingClientRect().bottom + scrollY);
  const over = Math.max(0, Math.round(document.documentElement.scrollHeight - end));
  const loose = new Set();
  for (const n of document.body.querySelectorAll('*')) {
    if (getComputedStyle(n).position !== 'absolute' || !n.offsetParent) continue;
    for (let p = n.parentElement; p && p !== n.offsetParent && p !== document.body; p = p.parentElement)
      if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowY)) { loose.add((n.getAttribute('class') || n.tagName) + ' in ' + (p.id || p.getAttribute('class'))); break; }
  }
  const seen = { over, loose: [...loose], talk: document.querySelector('.hf').dataset.talk || 'closed', messages: document.querySelectorAll('#tkThread .tk-m').length };
  scrollTo(0, 0);
  return seen;
})()`;
// The screen has drawn: nothing says it is loading, and its height has stopped changing.
const SETTLED = `new Promise(done => { let last = -1, same = 0, n = 0; const look = () => {
  const h = document.documentElement.scrollHeight, busy = document.querySelector('#view [aria-busy="true"], .tk-sk');
  same = h === last && !busy ? same + 1 : 0; last = h;
  if (same >= 3 || ++n > 100) done(true); else setTimeout(look, 60); }; look(); })`;

// ---------- the made-up atelier ----------
async function atelier() {
  const { paths, writeJson } = await import('../lib/home.mjs');
  const project = await import('../lib/project.mjs');
  const cards = await import('../lib/card.mjs');
  const dashboard = await import('../lib/dashboard.mjs');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'atelier'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'atelier', 'BRIEF.md'), `# Brief\n\n${'A line of the brief that is long enough to wrap.\n\n'.repeat(60)}`);
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { demo: repo });
  project.init('demo');
  const old = new Date(Date.now() - 3_600_000).toISOString();
  for (let i = 1; i <= 8; i++) {
    cards.save({ meta: { id: `pe${i}`, title: `Task number ${i}`, status: i < 4 ? 'needs-you' : 'done', reason: 'Which sound should it make?', project: 'demo', role: 'builder', iterations: '3', hours: '1', updated: old }, body: 'Do the thing.' });
    fs.mkdirSync(path.join(paths.runs, `pe${i}`), { recursive: true });
    fs.writeFileSync(path.join(paths.runs, `pe${i}`, 'QUESTIONS.md'), '# QUESTIONS\n\n## Which sound should it make?\nContext: two are ready.\nOptions: A) chime B) knock\nMy default: A\n');
    const f = path.join(paths.board, `pe${i}.md`);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^updated: .*$/m, `updated: ${old}`));
  }
  const chatFile = path.join(project.PROJECTS, 'demo', 'chat.jsonl');
  let said = 0;
  const say = count => {
    for (let i = 0; i < count; i++) {
      said++;
      fs.appendFileSync(chatFile, `${JSON.stringify({ id: `t${said}`, at: new Date(Date.now() - (1000 - said) * 60_000).toISOString(), from: said % 3 ? 'lead' : 'owner', text: `Message ${said}. The work is going well and here is a sentence about it.`, files: [] })}\n`);
    }
  };
  fs.mkdirSync(path.dirname(chatFile), { recursive: true });
  say(200);
  const port = await freePair(), base = `http://127.0.0.1:${port}`;
  const log = console.log;
  console.log = () => {};
  const server = dashboard.serve({ port, tailscale: false });
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  return { base, server, say, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

const SCREENS = ['#/inbox', '#/inbox/*', '#/office', '#/projects', '#/activity', '#/effectiveness', '#/settings', '#/new',
  '#/p/demo/overview', '#/p/demo/messages', '#/p/demo/tasks', '#/p/demo/outcomes', '#/p/demo/audits', '#/p/demo/docs', '#/t/pe1', '#/t/pe5'];
const SIZES = [{ w: 1890, h: 1040 }, { w: 1440, h: 900 }, { w: 390, h: 844 }];

test('no screen scrolls past the end of the app, with a long conversation closed or open', { skip: SKIP, timeout: 600_000 }, async t => {
  const rows = [], bad = [];
  const home = await atelier();
  let b;
  t.after(async () => {
    await b?.close();
    home.server.closeAllConnections?.();
    await new Promise(r => home.server.close(r));
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
    catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
  });
  b = await browser();
  // The three window sizes side by side, each in its own browser context: a third of the time.
  await Promise.all(SIZES.map(async size => {
    const phone = size.w < 768, label = `${size.w} x ${size.h}`;
    const p = await b.page(home.base, home.cookie, size);
    const look = async (screen, state) => {
      const r = await p.run(MEASURE);
      rows.push({ size: label, screen, state, ...r });
      if (r.over || r.loose.length) bad.push(`${label} ${screen} (${state}): ${r.over} px past the end${r.loose.length ? `; loose: ${r.loose.join(', ')}` : ''}`);
      return r;
    };
    const go = async hash => { await p.run(`location.hash = ${JSON.stringify(hash)}`); await sleep(150); await p.run(SETTLED); };
    const talk = async as => {
      await p.run(`Talk.open('demo', { as: '${as}', push: false })`);
      await p.until('document.querySelectorAll("#tkThread .tk-m").length > 0', 'the conversation');
      await p.run(SETTLED);
    };
    const first = await p.run(`fetch('/api/overview?wait').then(r => r.json()).then(o => o.queue[0].id)`);
    const screens = SCREENS.map(s => s.replace('*', encodeURIComponent(first)));
    for (const screen of screens) {
      await go(screen);
      await look(screen, 'closed');
    }
    // The phone shows the conversation as its own screen; a PC beside the page, or full.
    for (const as of phone ? ['panel'] : ['panel', 'full']) {
      const name = phone ? 'its own screen' : as;
      await talk(as);
      // All 200 messages: the conversation loads 50 at a time as you scroll back.
      await p.until('(document.getElementById("tkScroll").scrollTop = 0, document.querySelectorAll("#tkThread .tk-m").length >= 200)', 'the older messages');
      for (const screen of screens) {
        await go(screen);
        // On a phone, going to another screen leaves the conversation: open it again over that screen.
        if (phone) await talk(as);
        const r = await look(screen, name);
        assert.ok(r.messages >= 200 && r.talk !== 'closed', `${label} ${screen}: the conversation is open with its messages (${r.talk}, ${r.messages})`);
      }
    }
    await go('#/inbox');
    await talk('panel');
    const had = await p.run('document.querySelectorAll("#tkThread .tk-m").length');
    home.say(1);
    await p.until(`document.querySelectorAll("#tkThread .tk-m").length > ${had}`, 'the new message');
    await look('#/inbox', 'after a new message');
    // Away: every request fails until the page says so, then they work again.
    await p.run('window.realFetch = fetch; window.fetch = () => Promise.reject(new TypeError("away")); refresh().catch(() => {})');
    await p.until('document.body.textContent.includes("Retrying") || document.body.textContent.includes("No connection")', '“Retrying”');
    await look('#/inbox', 'away (Retrying)');
    await p.run('window.fetch = window.realFetch; refresh().catch(() => {})');
    await sleep(2500);
    await look('#/inbox', 'back again');
    if (EVIDENCE && size.w === 1890) {
      await p.run('scrollTo(0, 1e7)');
      await sleep(600);
      const { data } = await p.to('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(EVIDENCE, { recursive: true });
      fs.writeFileSync(path.join(EVIDENCE, 'inbox-1890x1040-scrolled-to-the-end.png'), Buffer.from(data, 'base64'));
    }
    await p.close();
  }));
  // Rows arrived interleaved: back into one window size after another.
  rows.sort((a, c) => SIZES.findIndex(x => a.size.startsWith(`${x.w} `)) - SIZES.findIndex(x => c.size.startsWith(`${x.w} `)));
  if (EVIDENCE) {
    fs.mkdirSync(EVIDENCE, { recursive: true });
    const table = ['| window | screen | conversation | px past the end | labels outside their scroller |', '|---|---|---|---|---|',
      ...rows.map(r => `| ${r.size} | ${r.screen} | ${r.state} | ${r.over} | ${r.loose.join(', ') || '-'} |`)];
    fs.writeFileSync(path.join(EVIDENCE, 'table.md'), `${table.join('\n')}\n`);
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(b.errors, [], 'no errors in the page');
});
