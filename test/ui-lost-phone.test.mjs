// "I've lost this phone" in Settings on the PC (C-76, piece 5 of atelier/briefs/r11-reliable.md): the owner removes the
// Face ID of a phone they no longer have, and is told how to add the new one. A real dashboard on a made-up home, in the
// installed Edge or Chrome, headless. Windows' own prompt is replaced by askForTests and NEVER comes up: the real asker
// also refuses inside any test. Covers yes, no, no answer, a PC that wouldn't ask, every other refusal's words, the
// waiting, the keyboard, another address, and Activity's heading. Also here, from the same piece: one screen switch
// interrupting another is not a page error, and a failed suite that names a file with "pass" in it reads as failed.
// Without a browser this is skipped.
//   node --test test/ui-lost-phone.test.mjs        (SHOTS=<folder> also keeps a picture of every state)
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-lost-'))), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
// Set before anything that reaches lib/home.mjs is loaded, and checked before a file is written.
const home = await import('../lib/home.mjs');
assert.equal(home.HOME, HOME, 'this test must never run on the real Atelier home');
const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), asks = await import('../lib/asks.mjs');
const passkeys = await import('../lib/passkeys.mjs'), recovery = await import('../lib/passkey-recover.mjs');

const SHOTS = process.env.SHOTS || '', sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (look, what, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) { const r = await look(); if (r) return r; } throw new Error(`waited ${ms / 1000} s for ${what}`); };
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;
const ELSEWHERE = 'pc.tailnet.test'; // a name for this PC that isn't localhost, as a phone would use

let server, port, cookie, asked, answer, B;
before(async () => {
  home.ensureHome();
  fs.mkdirSync(path.join(root, 'repo'), { recursive: true });
  fs.mkdirSync(home.paths.board, { recursive: true });
  home.writeJson(home.paths.repos, { greengate: path.join(root, 'repo') });
  project.init('greengate');
  for (const title of ['When should the summary go out?', 'Which van goes first?', 'What colour is the form?']) asks.ask('greengate', { kind: 'question', title, todo: 'Pick one', options: ['Morning', 'Evening'], body: 'The shop can send its summary once a day. Pick when, and the team builds it this week. Nothing else waits on it.', separate: true });
  port = await freePair();
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false }); server.keepAliveTimeout = 120_000;
  await started(server); console.log = log;
  if (!SKIP) B = await browser();
});
beforeEach(async () => {
  asked = 0; answer = 'yes';
  recovery.askForTests(() => { asked++; return typeof answer === 'function' ? answer() : answer; });
  home.writeJson(passkeys.FILE, [['lost', 'iPhone 14'], ['other', 'iPad']].map(([id, label]) => ({ id, spki: 'k', label, created: Date.now() - 9 * 86_400_000, lastUsed: Date.now() - 86_400_000 })));
  const r = await fetch(`http://127.0.0.1:${port}/login`, { method: 'POST', headers: { connection: 'close' }, body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  cookie = r.headers.get('set-cookie').split(';')[0].split('=');
  dashboard.sessions.endOthers(cookie[1]);
});
after(async () => {
  recovery.askForTests(null);
  await B?.close();
  const cut = setInterval(() => server?.closeAllConnections(), 100); await new Promise(r => (server ? server.close(r) : r())); clearInterval(cut);
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- a headless browser, as in test/ui-early-link.test.mjs ----------
async function browser() {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, 'profile')}`, `--host-resolver-rules=MAP ${ELSEWHERE} 127.0.0.1`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(), errors = []; let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    async page(t, { w = 1440, h = 900, theme = 'dark', hash = '#/settings', host = '127.0.0.1', first = '' } = {}) {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId);
      t.after(() => send('Target.disposeBrowserContext', { browserContextId }));
      errors.length = 0;
      await to('Runtime.enable'); await to('Page.enable'); await to('Emulation.setFocusEmulationEnabled', { enabled: true });
      await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await to('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('atelier-theme', '${theme}'); } catch { /* about:blank */ }\n${first}` });
      await to('Network.setCookie', { name: cookie[0], value: cookie[1], url: `http://${host}:${port}` }); await to('Page.navigate', { url: `http://${host}:${port}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      const see = (x, what, ms) => until(() => run(x).catch(() => false), `${what} (${w} px, ${theme})`, ms);
      const text = q => run(`(document.querySelector(${JSON.stringify(q)})?.innerText || '').replace(/\\s+/g, ' ').trim()`);
      // A real press in the middle of what q names, once it stands still and is what lies there.
      const press = async q => {
        const [x, y] = await see(`(async () => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const at = () => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, a = at(); await new Promise(r => setTimeout(r, 100)); const c = at(), top = document.elementFromPoint(...c); return e.isConnected && a.join() === c.join() && (e === top || e.contains(top)) && c; })()`, `${q} to press`);
        for (const type of ['mousePressed', 'mouseReleased']) await to('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
      };
      const enter = async () => { for (const type of ['keyDown', 'keyUp']) await to('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) }); };
      const shot = async (name, at = '.s-pk') => { if (!SHOTS) return; await run(`document.querySelector('${at}')?.scrollIntoView({ block: 'center', behavior: 'instant' }); new Promise(r => setTimeout(r, 400))`); const { data } = await to('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}-${w}-${theme}.png`), Buffer.from(data, 'base64')); };
      await see('typeof state !== "undefined" && !!state && !!document.querySelector("#view *")', 'the dashboard', 60_000);
      if (hash === '#/settings') await see(`document.querySelectorAll('.s-pk .s-dev').length > 0`, 'the Face ID list');
      return { run, see, press, enter, shot, text };
    } };
}
const OPEN = '[data-sa="lost:open:lost"]', GO = '[data-sa="lost:go"]', CLOSE = '[data-sa="lost:close"]', PANEL = '#s-lost';
const stored = () => passkeys.stored().map(p => p.id);
const says = (p, re, what) => until(async () => re.test(await p.text(PANEL)), what);
const opened = async (t, o) => { const p = await B.page(t, o); await p.press(OPEN); await says(p, /Windows asks you to confirm/, 'what will happen'); return p; };

// ---------- one switch on top of another ----------
// Each started slide is noted, never its `ready`: looking at that would itself handle the error this is about.
const NOTE = `{ const real = document.startViewTransition; window.slides = []; document.startViewTransition = function (f) { slides.push(document.documentElement.dataset.vt); return real.call(document, f); }; }`;
const settled = async p => { await sleep(1200); await p.see('!document.documentElement.dataset.vt', 'the slides to end'); };

test('a screen switch on top of another screen switch is no page error', { skip: SKIP, timeout: 120_000 }, async t => {
  const p = await B.page(t, { hash: '#/activity', first: NOTE });
  await settled(p); await p.run('slides.length = 0');
  await p.run(`new Promise(done => { addEventListener('hashchange', () => { location.hash = '#/settings'; done(true); }, { once: true }); location.hash = '#/projects'; })`);
  await settled(p);
  assert.deepEqual(await p.run('slides'), ['tab', 'tab']);
  assert.equal(await p.run(`document.querySelector('#view h1').textContent`), 'Settings');
  assert.deepEqual(B.errors, []);
});

test('a screen switch on top of the Inbox’s own slide is no page error', { skip: SKIP, timeout: 120_000 }, async t => {
  const p = await B.page(t, { hash: '#/inbox', first: NOTE });
  await p.see(`document.querySelectorAll('.qitem').length > 1`, 'the Inbox’s list');
  await settled(p); await p.run('slides.length = 0');
  await p.run(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true })); location.hash = '#/projects'; true`);
  await settled(p);
  assert.deepEqual(await p.run('slides'), ['next', 'tab']);
  assert.deepEqual(B.errors, []);
});

test('a full suite that failed on a file named “pass…” reads as failed', { skip: SKIP, timeout: 60_000 }, async t => {
  const p = await B.page(t, { hash: '#/activity' });
  const say = msg => p.run(`eventSay({ type: 'suite', id: 'x', task: null, msg: ${JSON.stringify(msg)} }).w`);
  assert.equal(await say('full suite FAILS: test/passkeys.test.mjs "a new phone"'), 'The full test suite failed');
  assert.equal(await say('full suite passes'), 'The full test suite passes');
});

// ---------- the lost phone ----------
for (const theme of ['dark', 'light']) test(`yes: told first, waiting said, then removed and how to add the new phone (${theme})`, { skip: SKIP, timeout: 120_000 }, async t => {
  dashboard.sessions.create({ userAgent: 'iPhone' }); dashboard.sessions.create({ userAgent: 'iPad' });
  let yes; answer = () => new Promise(r => { yes = () => r('yes'); });
  const p = await B.page(t, { theme }); await p.shot('1-before');
  assert.equal(await p.text(PANEL), '', 'nothing is open until it is pressed');
  await p.run(`document.querySelector('${OPEN}').scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
  const y = await p.run('scrollY');
  await p.press(OPEN);
  await says(p, /Remove Face ID for “iPhone 14”/, 'what will happen');
  const told = await p.text(PANEL);
  assert.equal(await p.run('scrollY'), y, 'the page doesn’t move');
  assert.match(told, /this Face ID is removed and every other device is signed out/);
  assert.match(told, /Filter Manager Control Program, by Microsoft Windows/);
  assert.match(told, /Windows only asks right after you press.*say No/);
  assert.equal(asked, 0, 'Windows isn’t asked by opening it'); await p.shot('2-told');
  await p.press(GO);
  await says(p, /Windows is asking you now/, 'the waiting');
  await until(() => yes, 'the question'); assert.equal(asked, 1);
  assert.equal(await p.run(`document.querySelectorAll('#s-lost button:not(:disabled), .s-pk [data-sa^="lost:open"]:not(:disabled)').length`), 0, 'nothing to press twice');
  assert.deepEqual(stored(), ['lost', 'other']); await p.shot('3-waiting');
  // Still said after looking at another screen and coming back.
  await p.run(`location.hash = '#/activity'; true`); await p.see(`!!document.querySelector('.acts')`, 'Activity');
  await p.run(`location.hash = '#/settings'; true`); await says(p, /Windows is asking you now/, 'the waiting again');
  yes();
  await says(p, /“iPhone 14” is removed/, 'the end');
  const end = await p.text(PANEL);
  assert.match(end, /2 other devices were signed out/); assert.match(end, /Add Face ID on this device/); assert.match(end, /from “iPad” first/);
  assert.deepEqual(stored(), ['other']);
  await p.see(`document.querySelectorAll('.s-pk .s-dev').length === 1 && document.querySelectorAll('[data-dev-end]').length === 1`, 'the lists without it');
  await p.shot('4-removed');
  await p.press('#s-lost [data-pair]');
  await p.see(`/Enter this code/.test(document.querySelector('#s-pair').innerText)`, 'a code for the new phone');
  await p.press(CLOSE); await p.see(`!document.querySelector('#s-lost')`, 'it to close');
  await p.run(`location.hash = '#/activity'; true`);
  await p.see(`[...document.querySelectorAll('.act-l')].some(e => /^Lost phone removed: Face ID “iPhone 14” was removed on this PC/.test(e.innerText))`, 'Activity’s own heading');
  await p.shot('5-activity', '.acts');
  assert.deepEqual(B.errors, []);
});

test('with no Face ID left it says approvals need only a sign-in until the new phone is added', { skip: SKIP, timeout: 60_000 }, async t => {
  home.writeJson(passkeys.FILE, passkeys.stored().filter(k => k.id === 'lost'));
  const p = await opened(t); await p.press(GO);
  await says(p, /approvals need only a signed-in device/, 'the warning');
  const end = await p.text(PANEL);
  assert.match(end, /No other device was signed in/); assert.doesNotMatch(end, / first/);
  assert.deepEqual(stored(), []); await p.shot('6-none-left');
});

for (const [said, first, next] of [
  ['no', /Windows didn’t get a Yes, so nothing was removed\./, /try again in 5 minutes/],
  ['none', /Nobody answered Windows within 2 minutes, so nothing was removed\./, /try again in 5 minutes/],
  ['cannot', /This PC wouldn’t really ask you, so nothing was removed\./, /move the slider up/]]) for (const theme of ['dark', 'light']) test(`${said}: nothing is removed, and it says why and what next (${theme})`, { skip: SKIP, timeout: 60_000 }, async t => {
  answer = said;
  const p = await opened(t, { theme }); await p.press(GO);
  await says(p, first, 'the refusal');
  assert.match(await p.text(PANEL), next);
  assert.equal(await p.run(`!!document.querySelector('#s-lost [role="alert"]')`), true);
  assert.deepEqual(stored(), ['lost', 'other']); await p.shot(`7-${said}`);
  // Windows can be asked again at once only where it never was.
  assert.equal(await p.run(`!!document.querySelector('${GO}')`), said === 'cannot');
  // Once the 5 minutes are over the words about them go by themselves, at the page's next look.
  if (said !== 'cannot') { await p.run(`{ const now = Date.now; Date.now = () => now() + 301_000; Settings.show(); Date.now = now; } true`); await says(p, /Windows asks you to confirm/, 'the start again'); }
  await p.press(CLOSE); await p.press(OPEN); await says(p, /Windows asks you to confirm/, 'it to open afresh');
  answer = 'yes'; await p.press(GO);
  if (said === 'cannot') await says(p, /is removed/, 'the second try');
  else { await says(p, /won’t be asked again yet\. Try again in 5 minutes/, 'the 5 minutes'); assert.equal(asked, 1); }
  assert.deepEqual(B.errors, []);
});

test('a second page, a passkey gone meanwhile, an older dashboard and a lost connection each say what to do', { skip: SKIP, timeout: 120_000 }, async t => {
  let yes; answer = () => new Promise(r => { yes = () => r('yes'); });
  const one = await opened(t), two = await opened(t);
  await one.press(GO); await until(() => yes, 'the question');
  await two.press(GO); await says(two, /Windows is already asking about this\. Answer that prompt first/, 'already asking');
  yes(); await says(one, /is removed/, 'the first page’s end');
  await two.press(GO); await says(two, /isn’t stored here any more/, 'an unknown one');
  await two.see(`document.querySelectorAll('.s-pk .s-dev').length === 1`, 'the list read again');
  const three = await B.page(t);
  const stub = body => three.run(`{ window.real ||= window.fetch; window.fetch = (u, x) => String(u).endsWith('/recover') ? ${body} : real(u, x); } true`);
  await three.press('[data-sa="lost:open:other"]'); await stub(`Promise.resolve(new Response('{"error":"unknown"}', { status: 404 }))`);
  await three.press(GO); await says(three, /older than this page.*Restart the dashboard/, 'an older dashboard');
  await stub(`Promise.reject(new TypeError('Failed to fetch'))`);
  await three.press(GO); await says(three, /may or may not have been removed.*reload this page/, 'a lost connection');
  assert.doesNotMatch(await three.text(PANEL), /Tailscale/);
  assert.deepEqual(stored(), ['other']);
});

test('from the keyboard: Enter opens it, focus goes in, and Cancel gives it back', { skip: SKIP, timeout: 60_000 }, async t => {
  const p = await B.page(t);
  await p.run(`document.querySelector('${OPEN}').focus(); true`); await p.enter();
  await p.see(`document.activeElement?.id === 's-lost'`, 'focus on the words');
  assert.equal(await p.run(`document.querySelector('${OPEN}').getAttribute('aria-expanded')`), 'true');
  await p.run(`document.querySelector('${CLOSE}').focus(); true`); await p.enter();
  await p.see(`!document.querySelector('#s-lost') && document.activeElement?.matches('${OPEN}')`, 'focus back on the button');
  assert.equal(asked, 0);
});

test('it fits narrow windows on the PC, and isn’t offered at any other address', { skip: SKIP, timeout: 120_000 }, async t => {
  for (const w of [820, 390, 360]) {
    const p = await opened(t, { w, h: 844 });
    assert.equal(await p.run(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.s-pk *')].every(e => e.getBoundingClientRect().right <= innerWidth)`), true, `${w} px`);
    await p.shot('8-narrow');
  }
  const phone = await B.page(t, { host: ELSEWHERE, w: 390, h: 844 });
  assert.equal(await phone.run(`location.hostname`), ELSEWHERE);
  assert.equal(await phone.run(`document.querySelectorAll('[data-pk-remove]').length`), 2, 'the usual Remove is there');
  assert.equal(await phone.run(`document.querySelectorAll('[data-sa^="lost:"]').length`), 0);
  assert.doesNotMatch(await phone.text('.s-pk'), /lost this phone/i);
});
