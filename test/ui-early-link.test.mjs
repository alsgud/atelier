// An Inbox link always opens what is waiting, and the pop-up message never covers a button (C-79, piece 4 of
// atelier/briefs/r11-reliable.md): made-up projects on a real server, in the installed Edge or Chrome, headless, on a PC
// and a phone, dark and light. The faults: a link opened before the page had heard of its item said "Already decided",
// and went on saying so once the item was there; and on a PC the message lay over the Inbox's main button.
// Without a browser this is skipped.
//   node --test test/ui-early-link.test.mjs        (SHOTS=<folder> also keeps a picture of every state; THEME=light or dark for all of the message's)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-early-link-'))), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
// Set before anything that reaches lib/home.mjs is loaded, and checked before a file is written.
assert.equal((await import('../lib/home.mjs')).HOME, HOME, 'this test must never run on the real Atelier home');

const SHOTS = process.env.SHOTS || '';
const sleep = ms => new Promise(r => setTimeout(r, ms)), G = 'greengate', enc = encodeURIComponent;
const put = (file, x) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof x === 'string' ? x : JSON.stringify(x)); return file; };
const until = async (look, what, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const r = await look(); if (r) return r; } throw new Error(`waited ${ms / 1000} s for ${what}`); };
const SIZES = [[1440, 900, 'dark'], [1440, 900, 'light'], [390, 844, 'dark'], [390, 844, 'light']];
let S, asks;
const ask = (title, more = {}) => {
  const a = asks.ask(G, { kind: 'question', title, todo: 'Pick one', options: ['Morning', 'Evening'], body: 'The shop can send its summary once a day. Pick when, and the team builds it this week. Nothing else waits on it.', separate: true, ...more });
  return { id: a.id, key: `ask:${G}:${a.id}` };
};
// The key the next one will have: a link can be sent, and opened, before the page hears of the item.
const nextKey = (ahead = 1) => `ask:${G}:A-${Math.max(0, ...asks.all(G).map(a => Number(a.id.slice(2)))) + ahead}`;

before(async () => {
  const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), cards = await import('../lib/card.mjs'), { paths } = await import('../lib/home.mjs');
  asks = await import('../lib/asks.mjs');
  const repos = {}, now = new Date().toISOString();
  for (const a of [G, 'harbour', 'lantern', 'orchard', 'quarry', 'tidewater', 'willow']) {
    const repo = path.join(root, a), git = (...x) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...x], { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
    put(path.join(repo, 'atelier/CHARTER.md'), `# Charter\n\n${'A made-up shop, told in a few plain lines.\n\n'.repeat(12)}`); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'first');
    repos[a] = repo;
  }
  fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true }); fs.mkdirSync(paths.board, { recursive: true }); put(paths.repos, repos);
  for (const a of Object.keys(repos)) project.init(a);
  const card = (id, title, status) => cards.save({ meta: { id, title, status, project: G, role: 'builder', iterations: '3', hours: '1', budget: '10', created: now }, body: `# ${title}\n\n${'Keep one shared list for the whole shop.\n\n'.repeat(20)}` });
  card('aa11', 'Plan the van route', 'planned'); card('bb22', 'Draw the order form', 'needs-you'); card('cc33', 'Tidy the odds and ends', 'done');
  for (let i = 0; i < 6; i++) card(`dd4${i}`, `Bake batch number ${i + 1}`, 'done');
  put(path.join(HOME, 'runs', 'bb22', 'QUESTIONS.md'), '# Questions\n\n## Which colour should the form be?\nContext: made up.\nOptions: A) Red B) Blue\n');
  const port = await freePair(), log = console.log;
  console.log = () => {}; const server = dashboard.serve({ port, tailscale: false }); await started(server); console.log = log;
  server.prependListener('request', (req, res) => { if (!req.url.startsWith('/api/overview')) return; const r = { at: Date.now(), took: 0 }; served.push(r); res.once('close', () => { r.took = Math.max(1, Date.now() - r.at); }); });
  server.keepAliveTimeout = 120_000; // or a test that waits a while finds its connection just closed
  const base = `http://127.0.0.1:${port}`, r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  S = { base, server, cookie: r.headers.get('set-cookie').split(';')[0] };
});
after(async () => {
  const cut = setInterval(() => S?.server.closeAllConnections(), 100); await new Promise(r => (S ? S.server.close(r) : r())); clearInterval(cut);
  await until(() => !fs.existsSync(path.join(HOME, 'projects', G, 'map', 'refresh.lock')), 'the last map to be made').catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

// ---------- a headless browser, as in test/ui-note-inbox.test.mjs ----------
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;
let profiles = 0;
// What each page asked the server for, and what came back: kept so that a wait that runs out can say what happened. It
// goes round the page's fetch last, so it sees what the page sees, made-up answers too.
const WATCHED = `{ const real = window.fetch, reads = window.readsMade = []; window.fetch = async (u, o) => { if (!String(u).startsWith('/api/overview')) return real(u, o);
  const from = performance.now(), r = { at: Math.round(from), wait: String(u).includes('wait'), took: null, said: 'no answer' }, end = said => { r.took = Math.round(performance.now() - from); r.said = said; }; reads.push(r);
  try { const a = await real(u, o); r.said = 'answer begun, not ended'; a.clone().json().then(j => end(!a.ok ? 'HTTP ' + a.status : j.stale ? 'stale' : 'fresh'), e => end(String(e))); return a; } catch (e) { end(String(e)); throw e; } }; }`;
// The same from the server's side, to tell a read the server never answered from one the page never got.
const served = [];
const serverSaid = () => { const open = served.filter(r => !r.took), took = served.filter(r => r.took).map(r => r.took); return `the server had ${served.length} overview reads from all pages, the slowest ${Math.max(0, ...took)} ms, ${open.length} still open${open.length ? ` (for ${open.map(r => Date.now() - r.at).join(', ')} ms)` : ''}`; };
async function browser() {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, `profile-${++profiles}`)}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(), errors = []; let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const late = setTimeout(() => no(new Error(`the browser didn’t answer ${method}`)), 20_000), over = f => x => { clearTimeout(late); f(x); }; waiting.set(++n, { ok: over(ok), no: over(no) }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return { errors,
    async close() { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); },
    // `first`: script to run before the page's own.
    async page(w, h, theme, hash, first = '') {
      const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), to = (m, p) => send(m, p, sessionId), [name, value] = S.cookie.split('='), phone = w < 768;
      await to('Runtime.enable'); await to('Page.enable'); await to('Emulation.setFocusEmulationEnabled', { enabled: true }); // several pages at once, each as if it were in front
      await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone }); if (phone) await to('Emulation.setTouchEmulationEnabled', { enabled: true });
      await to('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('atelier-theme', '${theme}'); } catch { /* about:blank */ }\n${first}\n${WATCHED}` });
      await to('Network.setCookie', { name, value, url: S.base }); await to('Page.navigate', { url: `${S.base}/${hash}` });
      const run = async expression => { const r = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
      // The Inbox keeps what it is looking for to itself (S in app.js), so it is read from the scope of one of its functions.
      const seeking = async () => {
        const props = async o => to('Runtime.getProperties', { objectId: o.objectId, ownProperties: true }), value = (r, name) => r.result.find(x => x.name === name)?.value;
        const scopes = (await props((await to('Runtime.evaluate', { expression: 'Inbox.show' })).result)).internalProperties.find(x => x.name === '[[Scopes]]').value;
        const own = value(await props(value(await props(scopes), '0')), 'S');
        return (await to('Runtime.callFunctionOn', { objectId: own.objectId, returnByValue: true, functionDeclaration: 'function () { const { seek, stale, open, active } = this; return { seek, stale, open, active }; }' })).result.value;
      };
      const story = async () => {
        const or = (p, no) => p.then(JSON.stringify, e => `${no}: ${e.message}`);
        const [page, inbox, reads] = await Promise.all([or(run(`({ says: document.querySelector('#ttl')?.textContent || null, state: !!state, stale: !!state?.stale, failedAt: failedAt && Math.round(failedAt - performance.timeOrigin), refreshing: !!refreshing, hidden: document.hidden, openFor: Math.round(performance.now()), sinceLoad: new Date(performance.timeOrigin).toISOString() })`), 'the page didn’t say'), or(seeking(), 'the Inbox didn’t say'), run('readsMade').catch(e => e.message)]);
        // The first reads and the last ones: a page that asks for 90 s makes hundreds.
        const some = Array.isArray(reads) ? reads.length > 24 ? [...reads.slice(0, 8), null, ...reads.slice(-15)] : reads : [];
        return [`page: ${page}`, `Inbox: ${inbox}`, `overview reads by this page: ${Array.isArray(reads) ? `${reads.length}${some.map(r => !r ? '\n    …' : `\n    at ${r.at} ms${r.wait ? ', wait' : ''}: ${r.said}${r.took === null ? '' : ` after ${r.took} ms`}`).join('')}` : reads}`, serverSaid(), `errors in the browser: ${errors.join(' | ') || 'none'}`].join('\n  ');
      };
      const see = async (x, what, ms = 20_000) => { let threw = ''; try { return await until(() => run(x).then(v => { threw = ''; return v; }, e => { threw = e.message; return false; }), `${what} (${w} px, ${theme})`, ms); } catch (e) { throw new Error(`${e.message}\n  ${threw ? `the last look failed: ${threw}\n  ` : ''}${await story()}`); } };
      const mouse = (type, x, y) => to('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 }), touch = (type, ...p) => to('Input.dispatchTouchEvent', { type, touchPoints: p });
      const tap = async (x, y) => { if (phone) { await touch('touchStart', { x, y }); await touch('touchEnd'); } else { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); } };
      // A real press in the middle of what q names, once it stands still and is what lies there.
      const press = async q => { await see(`(() => { const e = document.querySelector('${q}'); e?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); return !!e; })()`, q); await tap(...await see(`(async () => { const e = document.querySelector('${q}'), at = () => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, a = at(); await new Promise(r => setTimeout(r, 120)); const c = at(), top = document.elementFromPoint(...c); return a.join() === c.join() && (e === top || e.contains(top)) && c; })()`, `${q} to press`)); };
      const shot = async file => { if (!SHOTS) return; const { data } = await to('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${file}-${w}-${theme}.png`), Buffer.from(data, 'base64')); };
      return { run, see, story, press, tap, mouse, shot, to, phone, go: hash => run(`location.hash = ${JSON.stringify(hash)}; true`), type: text => to('Input.insertText', { text }), text: q => run(`document.querySelector('${q}')?.innerText || ''`), close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    } };
}

// ---------- an early link ----------
const READY = 'typeof state !== "undefined" && !!state';
const GONE = /Already decided/, LOOKING = /Looking for this/;
const OPEN = title => `document.querySelector('.focus #ttl')?.textContent === ${JSON.stringify(title)} && !!document.querySelector('.dock [data-act="primary"]')`;

// Without the page's own news every 15 s: what opens then was found by looking for it.
const NO_NEWS = `{ const real = window.setInterval; window.setInterval = (f, ms, ...a) => (ms === 15000 ? 0 : real(f, ms, ...a)); }`;
test('a link opened before its item is there says it is looking, and opens the item as soon as it comes', { skip: SKIP, timeout: 120_000 }, async t => {
  ask('Something else waiting');
  const b = await browser(); t.after(() => b.close());
  const pages = await Promise.all(SIZES.map(([w, h, theme], i) => b.page(w, h, theme, `#/inbox/${enc(nextKey(i + 1))}`, NO_NEWS)));
  await Promise.all(pages.map(async p => {
    await p.see(`${READY} && !!document.querySelector('.focus #ttl')`, 'the Inbox');
    const said = await p.text('.focus'); await p.shot('link-early');
    assert.match(said, LOOKING); assert.doesNotMatch(said, GONE); assert.equal(await p.run(`document.querySelectorAll('[data-act]').length`), 0, 'nothing to press yet');
  }));
  const titles = SIZES.map((_, i) => `When should summary ${i + 1} go out?`); titles.forEach(x => ask(x));
  await Promise.all(pages.map(async (p, i) => {
    await p.see(OPEN(titles[i]), 'the item to open by itself', 45_000); // as long as a busy PC takes to read
    assert.equal(await p.run('scrollY'), 0); assert.doesNotMatch(await p.text('.focus'), GONE); await p.shot('link-opened');
  }));
  assert.deepEqual(b.errors, []);
});

// A full suite on a busy PC once ran out of the wait with four pages loading at once. So the pages are made two at a
// time, and each is drawn before the wait for its word starts. The waits are long because nothing here measures speed:
// a page that looks for ever still fails them. Most of the test's usual 35 s is the last step: what comes back is found
// by the page's own news every 15 s, and the first of those is answered from the copy the server had, so it takes two.
const DRAWN = `${READY} && !!document.querySelector('.focus #ttl')`;
const SAYS_GONE = `/Already decided/.test(document.querySelector('.focus')?.innerText || '')`;
test('an item that really is gone says so, and one that comes back later still opens', { skip: SKIP, timeout: 480_000 }, async t => {
  const b = await browser(); t.after(() => b.close());
  const pages = [];
  for (let i = 0; i < SIZES.length; i += 2) {
    const two = await Promise.all(SIZES.slice(i, i + 2).map(([w, h, theme]) => b.page(w, h, theme, `#/inbox/${enc(`ask:${G}:A-900`)}`)));
    await Promise.all(two.map(async p => {
      await p.see(DRAWN, 'the Inbox', 90_000);
      await p.see(SAYS_GONE, 'word that it is gone', 90_000);
      assert.doesNotMatch(await p.text('.focus'), LOOKING); await p.shot('link-gone');
      await sleep(2500); assert.match(await p.text('.focus'), GONE, 'and it stays');
    }));
    pages.push(...two);
  }
  // The very item turns up after all (made with that number).
  const file = path.join(HOME, 'projects', G, 'asks.json'), list = JSON.parse(fs.readFileSync(file, 'utf8')), one = { ...list[0], id: 'A-900', title: 'Back again', thread: [], status: 'open' };
  fs.writeFileSync(file, JSON.stringify([...list, one]));
  await Promise.all(pages.map(p => p.see(OPEN('Back again'), 'it to open', 90_000)));
  fs.writeFileSync(file, JSON.stringify(list));
  assert.deepEqual(b.errors, []);
});

// The server's own way of answering (cachedRead in lib/dashboard.mjs) on a PC so busy that a read takes 7 s: it waits 4 s
// for a new one, then gives the old one marked stale. The page asked again only 5 s later, when the read it had been
// waiting for was already too old, so it got a stale one every time and never stopped looking.
const SLOW = `{ const real = window.fetch, wait = ms => new Promise(r => setTimeout(r, ms)); let at = -Infinity, copy = null, building = null;
  const build = () => building ||= (async () => { const from = performance.now(), j = await (await real('/api/overview')).json(); if (copy) await wait(7000); delete j.stale; copy = j; at = from; building = null; })();
  window.fetch = async (u, o) => { if (!String(u).startsWith('/api/overview')) return real(u, o); if (!copy) await build(); let stale = false;
    if (performance.now() - at > 5000) { const b = build(); if (String(u).includes('wait')) stale = !(await Promise.race([b.then(() => true), wait(4000)])); }
    return new Response(JSON.stringify(stale ? { stale, ...copy } : copy), { status: 200, headers: { 'Content-Type': 'application/json' } }); }; }`;
test('on a PC so busy that every read is slow, it still ends by saying the item is gone', { skip: SKIP, timeout: 240_000 }, async t => {
  const b = await browser(); t.after(() => b.close());
  const pages = await Promise.all([SIZES[0], SIZES[3]].map(([w, h, theme]) => b.page(w, h, theme, `#/inbox/${enc(`ask:${G}:A-901`)}`, SLOW)));
  await Promise.all(pages.map(async p => { await p.see(DRAWN, 'the Inbox', 90_000); await p.see(SAYS_GONE, 'word that it is gone', 90_000); }));
  assert.deepEqual(b.errors, []);
});

// What kept the page looking for ever, made up at its edge (e554): a read that never comes back (its own first one, or the
// one it looks with, while its other reads go on), and reads that always end just after a stale answer went out: 8.35 s,
// where the page asks again 0.25 s after an answer that took 4 s. And the other way round: with nothing but old copies, or
// nothing but errors, it must go on looking, because the server has not really said that the item is gone.
const EDGE = answer => `{ const real = window.fetch; let n = 0; window.fetch = async (u, o) => { if (!String(u).startsWith('/api/overview')) return real(u, o); n++; ${answer} return real(u, o); }; }`;
const LOST = n => EDGE(`if (n === ${n}) return new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(o.signal.reason)));`);
const OLD_COPIES = EDGE(`if (n > 1) return new Response(JSON.stringify({ ...await (await real(u, o)).json(), stale: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });`);
const ERRORS = EDGE(`if (n > 1) return new Response('{}', { status: 500 });`);
test('a read that never comes back, or always ends too late, does not keep it looking; old copies and errors do', { skip: SKIP, timeout: 300_000 }, async t => {
  const b = await browser(); t.after(() => b.close());
  const open = (i, first) => { const [w, h, theme] = SIZES[i]; return b.page(w, h, theme, `#/inbox/${enc(`ask:${G}:A-902`)}`, first); };
  const gone = (p, why) => p.see(SAYS_GONE, `word that it is gone, with ${why}`, 90_000);
  const two = await Promise.all([open(0, LOST(2)), open(3, SLOW.replace('wait(7000)', 'wait(8350)'))]);
  await Promise.all([gone(two[0], 'a read lost while it looks'), gone(two[1], 'reads that end too late')]);
  await Promise.all(two.map(p => p.close()));
  const [first, old, errors] = await Promise.all([open(0, LOST(1)), open(1, OLD_COPIES), open(3, ERRORS)]);
  await Promise.all([old, errors].map(p => p.see(DRAWN, 'the Inbox', 90_000)));
  await gone(first, 'the first read lost'); // over half a minute, for the other two to go wrong in
  for (const p of [old, errors]) { const said = await p.text('.focus'); assert.match(said, LOOKING, await p.story()); assert.doesNotMatch(said, GONE); }
  assert.deepEqual(b.errors, []);
});

test('its coming never takes the owner from what they opened or are typing since', { skip: SKIP, timeout: 120_000 }, async t => {
  const other = ask('What the owner opened instead'), b = await browser(); t.after(() => b.close());
  const [desk, phone, away, chat] = await Promise.all([[1440, 900], [390, 844], [1440, 900], [1440, 900]].map(([w, h]) => b.page(w, h, 'dark', `#/inbox/${enc(nextKey())}`)));
  const all = [desk, phone, away, chat];
  await Promise.all(all.map(p => p.see(`${READY} && /Looking for this/.test(document.querySelector('.focus')?.innerText)`, 'it looking')));
  await Promise.all([
    ...[desk, phone].map(async p => { await p.press(`.qitem[data-id="${other.key}"]`); await p.see(OPEN('What the owner opened instead'), 'the other item'); await sleep(900); await p.press('#note'); await p.type('Half a thou'); }),
    away.go('#/settings'),
    // A box of the owner's own beside the screen, as the talk with a lead is.
    chat.run(`(() => { const e = document.createElement('textarea'); e.id = 'mine'; e.style.cssText = 'position:fixed;right:20px;bottom:200px'; document.body.append(e); e.focus(); })()`),
  ]);
  await chat.type('Half a thou');
  const late = ask('The one that came late'), here = `(async () => { await refresh(true); return state.queue.some(q => q.key === '${late.key}'); })()`;
  await Promise.all(all.map(p => p.see(here, 'word of it'))); await sleep(700);
  for (const p of [desk, phone]) {
    assert.ok(await p.run(OPEN('What the owner opened instead')));
    assert.deepEqual(await p.run(`[document.activeElement.id, document.querySelector('#note').value]`), ['note', 'Half a thou']);
    assert.ok(await p.run(`!!document.querySelector('.qitem[data-id="${late.key}"]')`), 'it waits in the list');
  }
  assert.equal(await away.run('location.hash'), '#/settings'); assert.equal(await away.run(`!!document.querySelector('.sets')`), true);
  await chat.see(OPEN('The one that came late'), 'it open beside the box');
  assert.deepEqual(await chat.run(`[document.activeElement.id, document.querySelector('#mine').value]`), ['mine', 'Half a thou']);
  assert.deepEqual(b.errors, []);
});

// ---------- the pop-up message ----------
// Every kind of item the Inbox can hold, made up at the page's edge: the server's own answer with these waiting in it.
const AT = new Date(Date.now() - 3_600_000).toISOString(), LONG = 'Keep one shared list for the whole shop and send the morning summary before opening.\n\n'.repeat(9);
const base = (kind, more) => ({ kind, project: G, key: `${kind}:${G}:1`, id: '1', title: `Something about ${kind}`, detail: LONG, at: AT, needs: false, version: 'v1', ...more });
const lead = (n, kind, more) => base('ask', { key: `ask:${G}:Z-${n}`, title: `An item from the lead, number ${n}`, ask: { id: `Z-${n}`, kind, title: 'From the lead', body: LONG, thread: [], status: 'open', files: [], captions: [], links: [], ...more } });
const line = { id: 'C-1', text: 'Order bread online', status: 'ready', how: 'Open the shop and order.' }, round = { n: 2, goal: 'Order bread', status: 'proposed', why: 'It saves a call.', items: [line], cost: 4, spent: 0, noResearch: 'small' };
const QUEUE = [
  base('gate', { phase: 'spec', needs: true, review: { doc: LONG, files: 1 } }), base('gate-reopen', { phase: 'spec', why: 'A page is missing.', by: 'the lead' }), base('budget', { to: '15', limit: 10, spent: 11, split: {} }),
  base('question', { id: 'bb22', role: 'builder', context: LONG, options: ['Red', 'Blue'], taskTitle: 'Draw the order form' }), base('owner-criterion', { proof: null }), base('finding', { impact: 'Orders could be lost.', severity: 'medium' }),
  base('charter-tampered', { changes: [{ section: 'Making', removed: ['x'], added: ['y'] }], sectionsChanged: 1 }), base('charter', { text: `# Charter\n\n${LONG}` }), base('team-idle', { why: [{ text: 'Two tasks are left.' }], nudged: AT }),
  base('holdout', { files: ['a.test.mjs'], command: 'node --test' }), base('run-change', { pending: true, what: 'suite', from: 'a', to: 'b' }), base('screen-notice', { role: 'builder', app: 'Paint', closed: true }),
  base('screen', { role: 'builder', why: 'To show the form.', minutes: 5, taskTitle: 'A task' }), base('criterion', { statement: 'Bread arrives warm.' }), base('criteria', { id: 'AC-1,AC-2', statements: ['Bread arrives warm.', 'Orders are never lost.'], versions: ['a', 'b'] }),
  base('plan', { id: 'aa11', role: 'builder', brief: LONG, iterations: 4, criteria: '' }), base('dial', { dial: 'trust', current: 'strict', to: 'standard', why: 'It has earned it.' }),
  lead(1, 'approval'), lead(2, 'approval', { run: { command: 'node build.mjs', shell: 'powershell', state: 'waiting' } }), lead(3, 'question', { options: ['Red', 'Blue', 'Green'] }), lead(4, 'feedback'), lead(5, 'update'),
  base('checklist', { round }), base('checklist-item', { item: line, round }),
  base('picture-note', { id: 'N-1', text: 'Bigger, please', thread: [{ from: 'lead', at: AT, text: 'Done' }], spot: { x: 0, y: 0, w: 1, h: 1 }, before: null, after: null }),
  base('github'), base('agent-signin'), base('claude-app'),
];
const FAKE = `{ const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (!String(u).startsWith('/api/overview')) return r; const j = await r.json(), q = ${JSON.stringify(QUEUE)}; j.queue = q; j.summary = { ...j.summary, waiting: q.length, needsNow: 1 }; return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } }); }; }`;
const SAY = 'This changed since you opened it, so nothing was done: look at the new version.';
// Everything that can be pressed and is under the message, looked for every few pixels with the message out of the way.
// Rows of a list are let off where the screen can be nothing but rows, edge to edge: Projects, and anything under 1024. On a PC the rest of the row can still be pressed.
const COVERED = `(() => { const letOff = e => { if (innerWidth >= 1024 && !document.querySelector('.pj-list')) return false; const row = e.closest('.row') || e, r = row.getBoundingClientRect(); return r.width > 300 && row.matches('.row, :is(a, button):not(.btn), summary') && !row.closest('.hf-side, .hf-rail, .hf-tabs, .hf-top, .p-tabs, .page-head, .hf-head, .dock, .t-dock') && (innerWidth < 768 || r.right - t.right > 100 || t.left - r.left > 100); }; const box = document.querySelector('#toasts'), t = box.firstElementChild?.getBoundingClientRect(); if (!t) return 'no message';
  if (t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight) return 'off the screen'; box.style.visibility = 'hidden'; const out = new Set();
  for (let x = t.left; x < t.right; x += 6) for (let y = t.top; y < t.bottom; y += 4) { const e = document.elementFromPoint(x, y)?.closest('a[href], button, input, textarea, select, summary, label, [role="button"], .dock, .t-dock'); if (e && !letOff(e)) out.add((e.getAttribute('aria-label') || e.innerText || e.className).trim().replace(/\\s+/g, ' ').slice(0, 50)); }
  box.style.visibility = ''; return [...out]; })()`;
// Where everything on the page stands: the message must not move any of it.
const PLACES = `JSON.stringify([scrollX, scrollY, document.documentElement.scrollHeight, ...[...document.querySelectorAll('.hf-side, .hf-rail, #view, #view > *, .dock, .t-dock, #view h1, #view h2, .qitem, .p-tabs')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })])`;
const SCREENS = [['overview', `#/p/${G}/overview`], ['work', `#/p/${G}/work`], ['outcomes', `#/p/${G}/outcomes`], ['docs', `#/p/${G}/docs`], ['map', `#/p/${G}/map`], ['project-settings', `#/settings?p=${G}`], ['task-plan', '#/t/aa11'], ['task-question', '#/t/bb22'], ['task-done', '#/t/cc33'], ['settings', '#/settings'], ['projects', '#/projects'], ['activity', '#/activity'],
  ['office', '#/office'], ['effectiveness', '#/effectiveness'], ['overview-talk', `#/p/${G}/overview`, true], ['inbox-talk', `#/inbox/${enc(`finding:${G}:1`)}`, true]]; // true: with a conversation open. Last, because it stays open.

const PC = [[1440, 900, 'dark'], [1280, 800, 'light'], [820, 1100, 'dark']];
// Each page does its own part of the list, all at once; a page's steps wait only on itself.
async function survey(t, sizes, parts, each) {
  const b = await browser(); t.after(() => b.close());
  const wrong = [];
  await Promise.all(sizes.flatMap(([w, h, theme]) => parts.map(async part => {
    const p = await b.page(w, h, process.env.THEME || theme, '#/inbox', FAKE);
    await p.see(`${READY} && !!document.querySelector('.dock')`, 'the Inbox');
    for (const x of part) await each(p, x, (name, what) => wrong.push(`${w} ${name}: ${what}`));
    await p.close();
  })));
  assert.deepEqual(wrong.sort(), []); assert.deepEqual(b.errors, []);
}
// It stays up until it is closed: on a busy PC it had gone by itself, after 3 s, before it was measured.
const SHOW = `(async () => { document.querySelector('.toast-close')?.click(); toast(${JSON.stringify(SAY)}, { error: true }); clearTimeout(toast.timer); await new Promise(r => setTimeout(r, 300)); return true; })()`;
// At rest: a move starts at the next frame, and on a busy PC it can still be under way after any fixed wait.
const REST = `(async () => { const frame = () => new Promise(r => requestAnimationFrame(r)); await frame(); await frame(); await frame(); await Promise.all(document.querySelector('#toasts').getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))); return true; })()`;
async function look(p, name, bad) {
  const was = await p.run(PLACES); await p.run(SHOW); await p.run(REST); await p.shot(`pop-${name}`);
  const over = await p.run(COVERED), now = await p.run(PLACES);
  if (over.length) bad(name, [].concat(over).join(' | '));
  if (was !== now) bad(name, 'something moved');
}
const BOTTOM = 'scrollTo({ top: 1e6, behavior: "instant" }), scrollY > 4';
const split = (list, n) => Array.from({ length: n }, (_, i) => list.filter((_, j) => j % n === i));

test('the message covers no button on any kind of Inbox item, and moves nothing', { skip: SKIP, timeout: 170_000 }, t => survey(t, [...PC, [390, 844, 'dark']], split(QUEUE, 2), async (p, q, bad) => {
  await p.go(`#/inbox/${enc(q.key)}`);
  await p.see(`document.querySelector('.qitem[aria-current="true"]')?.dataset.id === ${JSON.stringify(q.key)} && !document.documentElement.dataset.vt`, q.key);
  const name = `inbox-${q.kind}${q.ask ? `-${q.ask.kind}${q.ask.run ? '-run' : ''}` : ''}`;
  await look(p, name, bad);
  if (q === QUEUE[0] && await p.run(BOTTOM)) { await sleep(150); await look(p, `${name}-end`, bad); await p.run('scrollTo({ top: 0, behavior: "instant" }); true'); }
}));

test('nor on a project’s pages, a task’s page, Settings and the lists, at either end or on the way', { skip: SKIP, timeout: 170_000 }, t => survey(t, [...PC, [390, 844, 'light']], split(SCREENS, 2), async (p, [name, hash, talk], bad) => {
  await p.go(hash); await sleep(400);
  await p.see(`!document.querySelector('[aria-busy="true"]') && !document.documentElement.dataset.vt`, name); await sleep(500);
  if (talk) { await p.press(await p.run('innerWidth < 768') ? '#tabs button[data-talk]' : '#view button[data-talk]'); await p.see(`!!document.querySelector('#tkSay')?.offsetWidth`, 'the conversation'); await sleep(500); }
  await look(p, name, bad);
  // Scrolled along under the message as it stands: it steps aside when a button comes.
  for (let y = 60; y <= 300 && await p.run(`scrollTo({ top: ${y}, behavior: 'instant' }), scrollY === ${y}`); y += 80) {
    await p.run(SHOW.replace(/toast\(.*?\); clearTimeout.*?; await/, 'if (!document.querySelector(".toast")) toast("Saved."); clearTimeout(toast.timer); await')); await p.run(`scrollTo({ top: ${y + 35}, behavior: 'instant' }); true`); await sleep(100); await p.run(REST);
    const over = await p.run(COVERED); if (over.length) bad(`${name}, scrolled`, [].concat(over).join(' | '));
  }
  if (await p.run(BOTTOM)) { await sleep(150); await look(p, `${name}-end`, bad); }
}));

test('it stays where the owner dragged it, unless a button is there', { skip: SKIP, timeout: 60_000 }, async t => {
  const b = await browser(); t.after(() => b.close());
  const p = await b.page(1440, 900, 'dark', '#/inbox', FAKE), box = `(r => [r.x, r.y].map(Math.round))(document.querySelector('#toasts').getBoundingClientRect())`;
  await p.see(`${READY} && !!document.querySelector('.dock')`, 'the Inbox');
  const key = QUEUE.find(q => q.kind === 'finding').key; await p.go(`#/inbox/${enc(key)}`);
  await p.see(`document.querySelector('.qitem[aria-current="true"]')?.dataset.id === ${JSON.stringify(key)} && !document.documentElement.dataset.vt`, 'the item'); await sleep(300);
  const drag = async (x, y) => { // the message's corner, taken to x, y
    await p.run(SHOW); const [fx, fy] = await p.run(box);
    await p.mouse('mouseMoved', fx + 60, fy + 25); await p.mouse('mousePressed', fx + 60, fy + 25);
    for (let i = 1; i <= 8; i++) { await p.to('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fx + 60 + (x - fx) * i / 8, y: fy + 25 + (y - fy) * i / 8, button: 'left', buttons: 1 }); await sleep(40); }
    for (let i = 0; i < 6; i++) { await p.to('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 60 + i % 2, y: y + 25, button: 'left', buttons: 1 }); await sleep(40); } // let go at rest: a fast one is a flick, which closes it
    await p.mouse('mouseReleased', x + 60, y + 25); await p.mouse('mouseMoved', 700, 720); await sleep(500);
  };
  await drag(400, 500); assert.deepEqual(await p.run(box), [401, 500], 'where it was put');
  await p.run(SHOW); assert.deepEqual(await p.run(box), [401, 500], 'and the next one too');
  await drag(300, 800); await sleep(300); assert.deepEqual(await p.run(COVERED), [], 'not on the main button');
  await p.run(SHOW); assert.deepEqual(await p.run(COVERED), [], 'nor the next one'); assert.ok((await p.run(box))[1] > 450, 'but near it');
  assert.deepEqual(b.errors, []);
});
