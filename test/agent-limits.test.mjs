// How many agents work at once, as the owner sets it (task 377t): owner.setAgentLimits and setProjectAgents (each
// number saved, back to shared, anything but a whole number 1 to 12 refused, agents refused, other config keys left
// alone, an unreadable config never replaced), the CLI refusing an agent's shell, the scheduler starting more than 3
// for one project set to 5 and stopping at the PC's number, and full speed leaving the numbers alone on the way off.
// Also the screen: the one control both Settings pages draw (atOnceField) and the every-project list, run from
// dashboard/app.js as the page runs them: shared or its own, the way back, and the note above the PC's number.
// Throwaway ATELIER_HOME; no runner or claude is started.
//   node --test test/agent-limits.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-limits-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'no-usage');
for (const k of ['ATELIER_AGENT', 'ATELIER_TASK', 'ATELIER_ROLE']) delete process.env[k];

const { paths, readJson, writeJson, ensureHome } = await import('../lib/home.mjs');
const cards = await import('../lib/card.mjs');
const project = await import('../lib/project.mjs');
const owner = await import('../lib/owner.mjs');
const events = await import('../lib/events.mjs');
const { tick } = await import('../lib/tick.mjs');

const pkg = f => fileURLToPath(new URL(`../${f}`, import.meta.url));
ensureHome();
const repo = path.join(root, 'repo');
fs.mkdirSync(repo);
writeJson(paths.repos, { shop: repo, docs: repo });
project.init('shop');
project.init('docs');

const START = { maxParallel: 9, perProject: 3, pace: { enabled: false, slack: 1 }, blockedModels: ['fable'], defaults: { hours: 2 }, other: { kept: true } };
const config = () => readJson(paths.config, null);
const text = () => fs.readFileSync(paths.config, 'utf8');
const set = (fn, ...args) => owner.asOwner(() => owner[fn](...args));
const own = alias => project.load(alias).parallel;

beforeEach(() => {
  writeJson(paths.config, START);
  for (const a of ['shop', 'docs']) { const p = project.load(a); delete p.parallel; project.save(p); }
  for (const c of cards.all()) fs.rmSync(cards.cardPath(c.meta.id));
  // Fresh stamps, so tick() doesn't start its own sync and effectiveness processes.
  for (const f of ['sync.stamp', 'effectiveness.stamp']) fs.writeFileSync(path.join(paths.runs, f), String(Date.now()));
});
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('each number saves, and no other config key changes', () => {
  set('setAgentLimits', { pc: 12 });
  assert.deepEqual(config(), { ...START, maxParallel: 12 });
  set('setAgentLimits', { each: '1' });
  assert.deepEqual(config(), { ...START, maxParallel: 12, perProject: 1 });
  assert.equal(set('setProjectAgents', 'shop', '5'), 5);
  assert.equal(own('shop'), 5);
  assert.equal(own('docs'), undefined);
  assert.deepEqual(config(), { ...START, maxParallel: 12, perProject: 1 }, 'a project’s number is kept with the project');
  const said = events.read().filter(e => e.type === 'parallel').map(e => e.msg);
  assert.ok(said.includes('most at once on this PC: 12'), said.join('\n'));
  assert.ok(said.includes('each project, unless set on its own: 1 at once'));
  assert.ok(said.includes('up to 5 tasks at once'));
});

test('back to shared removes the project’s own number, and it then follows the shared one', () => {
  set('setProjectAgents', 'shop', 7);
  assert.equal(set('setProjectAgents', 'shop', 'off'), 3);
  assert.equal('parallel' in project.load('shop'), false);
  set('setAgentLimits', { each: 6 });
  assert.equal(project.slots('shop'), 6);
});

test('0, 13, 2.5 and text are refused and nothing changes', () => {
  set('setProjectAgents', 'shop', 4);
  const was = text();
  for (const bad of [0, 13, -1, 2.5, '2.5', '0', '13', 'many', '', ' ', '1e1', true, null, [5], NaN]) {
    for (const call of [['setAgentLimits', { pc: bad }], ['setAgentLimits', { each: bad }], ['setAgentLimits', { pc: 5, each: bad }], ['setProjectAgents', 'shop', bad]]) {
      assert.throws(() => set(...call), /whole number from 1 to 12, so nothing was changed/, `${call[0]} ${JSON.stringify(bad)}`);
    }
  }
  assert.throws(() => set('setAgentLimits', {}), /Nothing was changed/);
  assert.throws(() => set('setProjectAgents', '../config', 5), /nothing was changed/);
  assert.equal(text(), was);
  assert.equal(own('shop'), 4);
});

test('a config that can’t be read stops the save and is not replaced', () => {
  for (const broken of ['{ "maxParallel": 3,', '[]']) {
    fs.writeFileSync(paths.config, broken);
    assert.throws(() => set('setAgentLimits', { pc: 4 }), /couldn’t read its settings file.*nothing was changed/);
    assert.equal(text(), broken);
  }
});

test('an agent is refused: a shell without the owner, the agents’ account, and the CLI', () => {
  const was = text();
  assert.throws(() => owner.setAgentLimits({ pc: 12 }), /owner/);
  assert.throws(() => owner.setProjectAgents('shop', 12), /owner/);
  writeJson(paths.config, { ...START, agentAccount: os.userInfo().username });
  assert.throws(() => set('setAgentLimits', { pc: 12 }), /needs the owner/);
  assert.throws(() => set('setProjectAgents', 'shop', 12), /needs the owner/);
  writeJson(paths.config, START);
  for (const value of ['12', 'off']) {
    const r = spawnSync(process.execPath, [pkg('bin/atelier.mjs'), 'project', 'parallel', 'shop', value], { encoding: 'utf8', env: { ...process.env, ATELIER_TASK: 'abcd' } });
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr + r.stdout, /owner/);
  }
  assert.equal(text(), was);
  assert.equal(own('shop'), undefined);
});

// Queued tasks of a project, on separate files so the one-writer rule doesn't hold them back.
const queue = (alias, n) => { for (let i = 0; i < n; i++) cards.save({ meta: { id: `${alias}-${i}`, title: `${alias} ${i}`, project: alias, status: 'queued', files: [`${alias}/${i}/**`], iteration: 0, iterations: 3, hours: 1 }, body: '' }); };
const pass = () => { const started = []; tick({ quiet: true, start: id => { started.push(id); return process.pid; } }); return started; };
const of = (ids, alias) => ids.filter(id => id.startsWith(`${alias}-`)).length;

test('the scheduler starts more than 3 for a project set to 5, and stops at the PC’s number', () => {
  set('setProjectAgents', 'shop', 5);
  queue('shop', 8);
  queue('docs', 8);
  const first = pass();
  assert.equal(of(first, 'shop'), 5);
  assert.equal(of(first, 'docs'), 3, 'the other project stays on the shared number');

  for (const c of cards.all()) cards.update(c.meta.id, { status: 'queued', pid: '' });
  set('setAgentLimits', { pc: 4 });
  assert.equal(pass().length, 4, 'the PC’s number always wins');

  set('setAgentLimits', { pc: 1 });
  assert.equal(pass().length, 0);
  assert.equal(cards.all().filter(c => c.meta.status === 'running').length, 4, 'lowering a number stops nothing');
});

const fullSpeed = (...args) => {
  const r = spawnSync(process.execPath, [pkg('atelier/scripts/full-speed.mjs'), ...args], { encoding: 'utf8', env: process.env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test('full speed: on leaves the numbers alone without --pc, and off leaves both as the owner has them', () => {
  fullSpeed('on');
  assert.deepEqual(config(), { ...START, blockedModels: [], pace: { enabled: false, slack: 1 } });
  set('setAgentLimits', { pc: 7, each: 5 });
  assert.match(fullSpeed('off'), /stays as it is.*Settings > Agents at once/);
  assert.deepEqual(config(), { ...START, maxParallel: 7, perProject: 5 });

  fullSpeed('on', '--pc', '11');
  assert.equal(config().maxParallel, 11);
  assert.equal(config().perProject, 5);
  fullSpeed('off');
  assert.equal(config().maxParallel, 11);
  assert.deepEqual(config().blockedModels, ['fable']);
});

test('full speed off leaves the numbers alone for a run saved by the older script too', () => {
  const saved = path.join(process.env.ATELIER_HOME, 'full-speed-before.json');
  writeJson(saved, { maxParallel: 3, perProject: 1, paceEnabled: true, blockedModels: ['fable'] });
  fullSpeed('off');
  assert.deepEqual(config(), { ...START, pace: { enabled: true, slack: 1 } });
});

// The dashboard's side: a real server on a spare port, the action Settings sends and the overview it draws from.
test('Settings saves through the dashboard: the overview says each number, refusals change nothing', async t => {
  const dashboard = await import('../lib/dashboard.mjs');
  const { freePair, started } = await import('./free-pair.mjs');
  const port = await freePair(), base = `http://127.0.0.1:${port}`;
  const log = console.log; console.log = () => {};
  const server = dashboard.serve({ port, tailscale: false });
  server.keepAliveTimeout = 120_000; // as in test/inbox.test.mjs: no ECONNRESET from a reused socket on a busy PC
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await started(server);
  console.log = log;
  const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const act = async (body, headers = { 'x-atelier': '1', cookie }) => {
    const r = await fetch(`${base}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ action: 'agents', ...body }) });
    return { status: r.status, body: await r.json() };
  };
  const shown = async () => {
    const o = await (await fetch(`${base}/api/overview?wait`, { headers: { cookie } })).json();
    return { ...o.agentsAtOnce, shop: o.projects.find(p => p.alias === 'shop').parallel };
  };

  assert.deepEqual(await shown(), { pc: 9, each: 3, shop: null });
  for (const [body, want] of [
    [{ pc: 6 }, { pc: 6, each: 3, shop: null }],
    [{ each: 2 }, { pc: 6, each: 2, shop: null }],
    [{ project: 'shop', slots: 8 }, { pc: 6, each: 2, shop: 8 }], // above the PC's number is accepted
    [{ project: 'shop', slots: 'off' }, { pc: 6, each: 2, shop: null }],
  ]) {
    const r = await act(body); // no Face ID: nothing is signed
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await shown(), want, JSON.stringify(body));
  }
  assert.deepEqual(config(), { ...START, maxParallel: 6, perProject: 2 });

  const was = text();
  for (const bad of [0, 13, 2.5, 'lots']) {
    for (const body of [{ pc: bad }, { each: bad }, { project: 'shop', slots: bad }]) {
      const r = await act(body);
      assert.notEqual(r.status, 200, JSON.stringify(body));
      assert.match(r.body.error, /whole number from 1 to 12, so nothing was changed/, JSON.stringify(body));
    }
  }
  assert.notEqual((await act({})).status, 200);
  assert.notEqual((await act({ project: 'nope', slots: 2 })).status, 200);
  assert.equal((await act({ pc: 1 }, { 'x-atelier': '1' })).status, 401, 'not signed in');
  assert.equal((await act({ pc: 1 }, { cookie })).status, 403, 'without the page’s header');
  assert.equal(text(), was);
  // A dashboard running as the agents' account is an agent, whatever it was sent.
  writeJson(paths.config, { ...config(), agentAccount: os.userInfo().username });
  const asAgent = text();
  for (const body of [{ pc: 1 }, { project: 'shop', slots: 1 }]) assert.match((await act(body)).body.error, /needs the owner/);
  assert.equal(text(), asAgent);
  assert.equal(own('shop'), undefined);
});

// The screen's side. app.js is CRLF and builds its pages as text, so the two builders are cut out and run alone.
const APP = fs.readFileSync(pkg('dashboard/app.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const at = APP.indexOf(from); assert.ok(at >= 0, `app.js has no ${from}`); return APP.slice(at, APP.indexOf(to, at) + to.length); };
const screen = vm.createContext({ esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), I: () => '', state: {} });
vm.runInContext(`${cut('function atOnceField(', '\n}\n')}\n${cut('const atOnceAll =', '\n  };\n')}\nthis.field = atOnceField; this.all = atOnceAll;`, screen);
const picked = html => html.match(/<option value="[^"]*" selected>([^<]*)</)?.[1];

test('screen: a project on the shared number says so, with its own numbers 1 to 12 to choose from', () => {
  const html = screen.field({ name: 'atonce:shop', label: 'shop', value: 'off', shared: 3, pc: 9 });
  assert.equal(picked(html), 'Shared number (3)');
  assert.equal(html.match(/<option /g).length, 13);
  assert.doesNotMatch(html, /Above the PC/);
  assert.match(html, /<label class="field-label" for="s-atonce-shop">shop<\/label>/);
});

test('screen: its own number shows as its own, and above the PC’s number there is a quiet note', () => {
  const html = screen.field({ name: 'atonce:shop', label: 'shop', value: 11, shared: 3, pc: 9 });
  assert.equal(picked(html), 'Its own: 11');
  assert.match(html, /Above the PC’s 9, so no more than 9 run\./);
  assert.match(html, /aria-describedby="s-atonce-shop-h"/);
  assert.match(html, /<option value="off">Shared number \(3\)/, 'the way back');
  assert.doesNotMatch(html, /field-error/);
});

test('screen: the PC’s own number has no shared choice, and one set by hand outside 1 to 12 still shows', () => {
  const html = screen.field({ name: 'atonce-pc', label: 'Most at once on this PC', value: 16 });
  assert.equal(picked(html), '16');
  assert.doesNotMatch(html, /Shared number|Above the PC/);
});

test('screen: every project lists the open ones, and says a shared number above the PC’s only once', () => {
  screen.state.projects = [{ alias: 'shop', parallel: null }, { alias: 'docs', parallel: 8 }, { alias: 'old', closed: true }];
  const html = screen.all({ pc: 3, each: 4 });
  assert.match(html, /Most at once on this PC[\s\S]*Each project, unless you set its own[\s\S]*>shop<[\s\S]*>docs</);
  assert.doesNotMatch(html, />old</);
  assert.deepEqual([...html.matchAll(/id="(s-[^"]*)-h"/g)].map(m => m[1]), ['s-atonce-each', 's-atonce-docs']);
});
