// The dashboard keeps giving fresh news (2jxz): on 1 Jan the server gave only old copies for 85 s, and the page's own asks
// waited in line behind each other. Covers, on a real server with a real git and no load on the PC:
//   - a build whose git has finished, but whose output another program still holds open, ends and answers in seconds
//     (on Windows a program started at the same moment can inherit it, and the build waited until that program closed);
//   - a git that is only slow is not cut short: its words still arrive whole;
//   - while a git never ends, every answer is marked stale and leaves nothing out, and the log names the build and the program;
//   - two asks for the same address reach the server together (needs Edge or Chrome, else skipped).
// The held and slow gits are real ones in a partial clone: git fetches the file it lacks through a small script of ours.
//   node --test test/ui-fresh-reads.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { freePair, started } from './free-pair.mjs';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ui-fresh-reads-'))), HOME = path.join(root, 'home');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE', 'ATELIER_PROJECT']) delete process.env[k];
process.env.ATELIER_HOME = HOME;
process.env.ATELIER_NO_TICK = '1';
assert.equal((await import('../lib/home.mjs')).HOME, HOME, 'this test must never run on the real Atelier home');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms) => { for (const end = Date.now() + ms; ; await sleep(100)) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`); } };
const slash = f => f.replaceAll('\\', '/');
// Each project's git behaves in its own way, so the tests don't wait on each other's settings.
const KINDS = ['held', 'slow', 'endless'];
const holding = path.join(root, 'holding'); // the made-up other program runs until this file is gone
// Or for 100 s, longer than any wait below, so a test that is killed half-way leaves nothing running.
const HOLD_ON = `n=0; while [ -e "${slash(holding)}" ] && [ $n -lt 100 ]; do sleep 1; n=$((n+1)); done`;
let S, limits;

function repoGit(alias, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: path.join(root, alias), encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function makeRepo(alias) {
  const far = path.join(root, `${alias}.git`), set = (...x) => repoGit(alias, 'config', ...x), setFar = k => repoGit(alias, '--git-dir', far, 'config', k, 'true');
  fs.mkdirSync(path.join(root, alias));
  repoGit(alias, 'init', '-q', '-b', 'main'); repoGit(alias, 'init', '-q', '--bare', far);
  setFar('uploadpack.allowFilter'); setFar('uploadpack.allowAnySHA1InWant');
  repoGit(alias, 'remote', 'add', 'origin', slash(far));
  set('core.repositoryformatversion', '1'); set('extensions.partialClone', 'origin'); set('remote.origin.promisor', 'true');
}
// A new commit, so the next build reads the design again instead of remembering it. With a script, the design's words
// are then taken out of this clone, so git has to fetch them, and runs the script first.
function write(alias, words, script) {
  fs.mkdirSync(path.join(root, alias, 'atelier'), { recursive: true });
  fs.writeFileSync(path.join(root, alias, 'atelier', 'DESIGN.md'), `# Design\n\n${words}\n`);
  if (script) {
    const f = path.join(root, `${alias}.sh`);
    fs.writeFileSync(f, `${script}\nexec git-upload-pack "$@"\n`);
    repoGit(alias, 'config', 'remote.origin.uploadpack', `sh "${slash(f)}"`);
  }
  repoGit(alias, 'add', '-A');
  if (!script) { repoGit(alias, 'commit', '-q', '-m', words); return; }
  repoGit(alias, '--git-dir', path.join(root, `${alias}.git`), 'hash-object', '-w', path.join(root, alias, 'atelier', 'DESIGN.md'));
  // The commit is made while the file is still here (git looks), and the branch moves to it once the file is gone.
  const sha = repoGit(alias, 'rev-parse', ':atelier/DESIGN.md'), next = repoGit(alias, 'commit-tree', '-p', 'HEAD', '-m', words, repoGit(alias, 'write-tree'));
  fs.rmSync(path.join(root, alias, '.git', 'objects', sha.slice(0, 2), sha.slice(2)));
  repoGit(alias, 'update-ref', 'refs/heads/main', next);
}

before(async () => {
  const dashboard = await import('../lib/dashboard.mjs'), project = await import('../lib/project.mjs'), { paths, writeJson } = await import('../lib/home.mjs');
  // Shorter than the real ones, so the tests needn't wait half a minute; the reads workers are given the same.
  limits = dashboard.PROGRAM_LIMITS;
  if (limits) Object.assign(limits, { first: 3000, last: 10_000, build: 8000 });
  fs.mkdirSync(paths.board, { recursive: true }); fs.mkdirSync(path.join(HOME, 'projects'), { recursive: true });
  for (const a of KINDS) { makeRepo(a); write(a, 'The first words.'); }
  writeJson(paths.repos, Object.fromEntries(KINDS.map(a => [a, path.join(root, a)])));
  for (const a of KINDS) { const p = project.init(a); p.gates.design = { status: 'requested', at: new Date().toISOString(), summary: 'The design is ready.' }; project.save(p); }
  const port = await freePair(), log = console.log;
  console.log = () => {}; const server = dashboard.serve({ port, tailscale: false }); await started(server); console.log = log;
  server.keepAliveTimeout = 120_000;
  const base = `http://127.0.0.1:${port}`, r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ token: dashboard.token() }), redirect: 'manual' });
  S = { base, server, cookie: r.headers.get('set-cookie').split(';')[0] };
});
after(async () => {
  fs.rmSync(holding, { force: true });
  const cut = setInterval(() => S?.server.closeAllConnections(), 100); await new Promise(r => (S ? S.server.close(r) : r())); clearInterval(cut);
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
});

const read = async p => { const r = await fetch(S.base + p, { headers: { cookie: S.cookie } }); return { status: r.status, ...await r.json() }; };
const page = alias => read(`/api/project/${alias}?wait`);
const words = d => d.reviews?.design?.doc || '';
// The new words, asked for as the page does: again and again. Every answer before them must own up to being old.
const fresh = (alias, want, ms) => until(async () => {
  const d = await page(alias);
  if (words(d).includes(want)) return d;
  assert.ok(d.stale, 'an old copy is marked stale');
  return null;
}, `“${want}” on ${alias}`, ms);

test('a build whose git has finished, but whose output another program holds open, still ends', { timeout: 120_000 }, async () => {
  await fresh('held', 'The first words.', 30_000);
  fs.writeFileSync(holding, '');
  // git ends at once; the program it leaves behind keeps its error output open, as an inherited one does.
  write('held', 'The second words.', `(cd / && ${HOLD_ON}) >/dev/null </dev/null &`);
  await sleep(5200); // past the copy the server may answer with as it is
  const d = await fresh('held', 'The second words.', 45_000);
  assert.ok(fs.existsSync(holding), 'while the other program was still running');
  assert.equal(d.stale, undefined, 'and the answer is a fresh one');
  // The overview shares the lane: it was held up by the same build, for every project.
  await until(async () => { const o = await read('/api/overview?wait'); return !o.stale && o.projects.length === KINDS.length; }, 'a fresh overview', 30_000);
  fs.rmSync(holding, { force: true });
});

test('a git that is only slow is waited for, and its words arrive whole', { timeout: 120_000 }, async () => {
  await fresh('slow', 'The first words.', 30_000);
  assert.ok(limits, 'the server says how long it waits for a program');
  write('slow', 'The slow words.', `sleep ${Math.ceil(limits.first / 1000) + 2}`);
  await sleep(5200);
  const d = await fresh('slow', 'The slow words.', 60_000);
  assert.ok(words(d).startsWith('# Design'), 'from the first word');
});

test('while a git never ends, every answer owns up to being old, and fresh ones come back after it', { timeout: 120_000 }, async t => {
  const said = t.mock.method(console, 'error', () => {});
  assert.ok(limits, 'the server ends a program that never does');
  await fresh('endless', 'The first words.', 30_000);
  const waiting = o => o.queue.some(x => x.kind === 'gate' && x.project === 'endless');
  fs.writeFileSync(holding, '');
  write('endless', 'The last words.', HOLD_ON);
  await sleep(5200);
  // Longer than both limits together, so a build fails in here: never an overview that left the project out.
  let old = 0;
  for (const end = Date.now() + 16_000; Date.now() < end; await sleep(200)) {
    const o = await read('/api/overview?wait');
    assert.equal(o.status, 200);
    assert.ok(o.stale, 'not one of them can be fresh');
    assert.ok(waiting(o), 'and the item that waits is still in it');
    old++;
  }
  assert.ok(old > 2);
  assert.ok(said.mock.calls.some(c => /building (overview|project:endless) has taken 8 s so far/.test(c.arguments[0])), 'and the log says which build it is');
  fs.rmSync(holding, { force: true });
  await fresh('endless', 'The last words.', 45_000);
  await until(async () => { const o = await read('/api/overview?wait'); return !o.stale && waiting(o); }, 'a fresh overview', 30_000);
});

test('a program that never ends is an error that names it, never an empty answer', async () => {
  const { runEnding } = await import('../lib/dashboard.mjs');
  assert.ok(runEnding, 'the server ends a program that never does');
  const said = [], run = runEnding(spawnSync, { limits: { first: 300, last: 600 }, say: m => said.push(m) });
  assert.throws(() => run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true }), /didn’t finish/);
  assert.ok(said.some(m => /setInterval/.test(m)), 'and the log says which program');
  const ok = runEnding(spawnSync)(process.execPath, ['-e', 'process.stdout.write("all of it"); process.exitCode = 3'], { windowsHide: true, encoding: 'utf8' });
  assert.deepEqual([ok.status, ok.stdout, ok.error], [3, 'all of it', undefined], 'an ordinary answer is passed on as it is');
});

// ---------- the page ----------
const BROWSER = [process.env.ATELIER_TEST_BROWSER,
  ...['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].flatMap(v => process.env[v] ? [path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const SKIP = !BROWSER ? 'no Edge or Chrome on this machine' : typeof WebSocket !== 'function' ? 'needs Node 22 or newer' : false;

test('two asks for the same news reach the server together, not one after the other', { skip: SKIP, timeout: 120_000 }, async t => {
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(root, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => { let said = ''; const late = setTimeout(() => no(new Error('the headless browser didn’t start')), 30_000); child.stderr.on('data', d => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) { clearTimeout(late); ok(m[1]); } }); child.once('error', no); });
  const ws = new WebSocket(url), waiting = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = e => { const m = JSON.parse(e.data), w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  t.after(async () => { const gone = new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r))), late = setTimeout(() => child.kill(), 10_000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), [name, value] = S.cookie.split('=');
  await send('Network.setCookie', { name, value, url: S.base }, sessionId);
  await send('Page.navigate', { url: `${S.base}/#/inbox` }, sessionId);
  const run = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await until(() => run('typeof get === "function" && !!state').catch(() => false), 'the page', 60_000);
  // Every answer to this one address is held for 3 s, as the server holds an ask while it builds.
  const [answer] = S.server.listeners('request'), came = [], HOLD = 3000;
  S.server.removeListener('request', answer);
  S.server.on('request', (req, res) => { if (!req.url.endsWith('?wait&together')) return answer(req, res); came.push(Date.now()); setTimeout(() => answer(req, res), HOLD); });
  await run(`Promise.all([1, 2].map(() => get('/api/overview?wait&together'))).then(a => a.length)`);
  assert.equal(came.length, 2);
  assert.ok(came[1] - came[0] < HOLD / 2, `the second ask came ${came[1] - came[0]} ms after the first: it waited for the first one's answer`);
});
