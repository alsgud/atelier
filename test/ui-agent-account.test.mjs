// Settings > Agents' account (task msnr): what switching would cost is said under the Switch button, and why a switch
// was refused stays there, one reason a line, until the owner tries again or leaves. The server part runs on a real
// dashboard in a throwaway ATELIER_HOME with the PC's Python hidden; the page part runs dashboard/app.js's own code.
// Nothing switches the account on.
//   node --test test/ui-agent-account.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { freePair, started } from './free-pair.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-acct-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
// The warning is for a PC where the agents' account finds no Python: hide this PC's from the check.
for (const k of ['LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'USERPROFILE']) process.env[k] = path.join(root, k);
const pathKey = Object.keys(process.env).find(k => k.toUpperCase() === 'PATH');
process.env[pathKey] = process.env[pathKey].split(path.delimiter).filter(d => {
  try { return !fs.readdirSync(d).some(n => /^(python|py)[\d.]*\.(exe|dll)$/i.test(n)); } catch { return true; }
}).join(path.delimiter);

const { paths, writeJson, ensureHome } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const credFile = path.join(process.env.ATELIER_HOME, 'agent-account.xml');
const cfg = extra => writeJson(paths.config, { agentRoot: path.join(root, 'agent'), ...extra });
let server, base, cookie;

before(async () => {
  ensureHome?.();
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { shop: repo });
  project.init('shop'); // its team gets the security add-on, whose hooks need a Python
  cfg({});
  fs.writeFileSync(credFile, '<saved password>');
  const port = await freePair();
  base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000;
  await started(server);
  console.log = log;
  const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  await new Promise(r => server ? server.close(r) : r());
  server?.closeAllConnections?.();
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

const read = async url => (await fetch(`${base}${url}`, { headers: { cookie } })).json();
const WARNING = /^If you switch now, agents would lose their security warnings/;

test('ready and not switching: the server says what switching would cost, to Settings’ own read only', async () => {
  assert.match(dashboard.agentAccountState().warnings[0], WARNING);
  assert.match((await read('/api/agent-account')).warnings[0], WARNING);
  const overview = await read('/api/overview?wait');
  assert.equal(overview.agentAccount.state, 'ready');
  assert.equal('warnings' in overview.agentAccount, false, 'no other screen pays for the check');
  assert.equal((await fetch(`${base}/api/agent-account`)).status, 401, 'signed in only');
});

test('no warnings while switching, once on, or with no account set up', () => {
  cfg({ agentAccountPending: new Date().toISOString() });
  assert.equal('warnings' in dashboard.agentAccountState(), false);
  cfg({ agentAccount: 'atelier-agent-test-nobody' });
  assert.equal('warnings' in dashboard.agentAccountState(), false);
  cfg({});
  fs.rmSync(credFile);
  assert.equal('warnings' in dashboard.agentAccountState(), false);
  fs.writeFileSync(credFile, '<saved password>');
});

// ---------- the page ----------
const SRC = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
const piece = (head, close) => {
  const start = SRC.indexOf(head);
  assert.ok(start >= 0, `${head.trim()} is in app.js`);
  const end = SRC.indexOf(close, start);
  assert.ok(end > start, `${head.trim()} ends with ${JSON.stringify(close)}`);
  return SRC.slice(start, end + close.length);
};
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The section's own code with the page around it stood in: `server(body)` answers post(), by resolving or throwing.
function page(server = async () => true, warnings = []) {
  const said = { toasts: [], shows: 0, warnings };
  const handlers = {};
  const ctx = {
    esc, I: () => '', cap1: s => s, longAgo: () => 'now', hash: '#/settings', said,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    document: { addEventListener: (type, fn) => { handlers[type] = fn; }, querySelector: () => null },
    fetch: async () => ({ ok: true, json: async () => ({ warnings }) }),
    post: server, toast: (t) => said.toasts.push(t), refresh: async () => {}, faceRisky: () => false, faceOn: () => true,
    state: {}, hold: () => {}, parts: new Map(), A: () => '', show: () => { said.shows++; },
  };
  ctx.q = () => new URLSearchParams(ctx.hash.split('?')[1] || '');
  ctx.here = () => ctx.hash.split('?')[0] === '#/settings';
  vm.createContext(ctx);
  vm.runInContext(`${piece('async function act(body', '\n}\n')}
${piece('  let acctWarn = []', '\n  // ── Every project ──')}
${piece("  document.addEventListener('click', async e => {\n    const nav = e.target.closest('.sets .s-nav", '\n  });\n')}
this.line = acctLine; this.load = loadWarnings;`, ctx);
  const button = {
    dataset: { sa: 'acct-on' }, innerHTML: 'Switch', isConnected: true, disabled: false,
    closest: () => ({ querySelector: () => null }), setAttribute() {}, removeAttribute() {},
  };
  const click = () => handlers.click({ target: { closest: s => (s === '.sets [data-sa]' ? button : null) } });
  const leave = hash => { ctx.hash = hash; handlers.hashchange(); };
  return { said, click, leave, html: (a = {}) => ctx.line({ state: 'ready', canSwitch: true, running: 0, ...a }), load: () => ctx.load(true) };
}
const lines = html => [...html.matchAll(/<p class="field-(?:help|error)">(.*?)<\/p>/g)].map(m => m[1].replace(/<\/?(span|b)>/g, ''));

test('the warnings show under the Switch button, escaped, and only while the switch is on offer', async () => {
  const p = page(undefined, ['If you switch now, <img> is lost.']);
  await p.load();
  const html = p.html();
  assert.ok(html.indexOf('data-sa="acct-on"') < html.indexOf('If you switch now, &lt;img&gt; is lost.'), html);
  assert.doesNotMatch(html, /<img>/);
  for (const other of [{ switching: 'x' }, { state: 'signed-in' }, { state: 'none' }]) assert.doesNotMatch(p.html(other), /If you switch now/);
});

const REFUSAL = 'Nothing was changed. Tuesday can\'t work under the agents\' own account yet. Its setup command runs uv, which isn\'t on the agents\' account\'s Path (it\'s at C:\\Program Files\\uv\\uv.exe). The check on "Cut it. Then <b>ship</b>" runs ffmpeg, which isn\'t installed anywhere Atelier can see. voice-lab can\'t work under the agents\' own account yet. Its full test suite runs uv, which isn\'t installed anywhere Atelier can see. The switch that was waiting has been cancelled.';
const refuse = async () => { throw Object.assign(new Error(REFUSAL), { status: 500 }); };

test('a refused switch keeps its reasons in the section, one a line, escaped, with no toast', async () => {
  const p = page(refuse);
  await p.click();
  assert.deepEqual(p.said.toasts, []);
  const html = p.html();
  const got = lines(html.slice(html.indexOf('class="acct-why"')));
  assert.deepEqual(got.map(s => s.slice(0, 22)), [
    'Nothing was changed.', 'Tuesday can\'t work und', 'Its setup command runs', 'The check on &quot;Cut', 'voice-lab can\'t work u', 'Its full test suite ru', 'The switch that was wa',
  ]);
  assert.match(html, /<b>voice-lab can't work under the agents' own account yet\.<\/b>/);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /<b>ship/);
  assert.ok(html.indexOf('data-sa="acct-on"') < html.indexOf('acct-why'), 'under the button');
  assert.equal(p.html(), html, 'still there after a redraw');
});

test('the reasons go when the owner tries again, or leaves Settings', async () => {
  let answer = refuse;
  const p = page(body => answer(body));
  await p.click();
  assert.match(p.html(), /acct-why/);
  let during = '';
  answer = async () => { during = p.html(); return 'switching'; };
  await p.click();
  assert.doesNotMatch(during, /acct-why/, 'gone as soon as the next try starts');
  assert.doesNotMatch(p.html(), /acct-why/);
  for (const away of ['#/inbox', '#/settings?p=shop']) {
    answer = refuse;
    p.leave('#/settings');
    await p.click();
    assert.match(p.html(), /acct-why/);
    p.leave(away);
    assert.doesNotMatch(p.html(), /acct-why/, away);
  }
});

test('a stale page, a missing Face ID, no connection, or an answer after leaving still use the toast', async () => {
  for (const [message, status] of [['This item changed.', 409], ['Confirm with Face ID.', 403], ['Failed to fetch', 0]]) {
    const p = page(async () => { throw Object.assign(new Error(message), { status }); });
    await p.click();
    assert.equal(p.said.toasts.length, 1, message);
    assert.doesNotMatch(p.html(), /acct-why/);
  }
  let p;
  p = page(async () => { p.leave('#/inbox'); return refuse(); });
  await p.click();
  assert.equal(p.said.toasts.length, 1);
  assert.doesNotMatch(p.html(), /acct-why/);
});
