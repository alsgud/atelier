// Leftover Atelier helpers close by themselves (lib/reap.mjs, task huac): which processes a sweep ends (orphan
// watches, stuck ticks, finished tasks' runners, duplicate runners, agents a dead runner left, stray status line
// helpers, agent MCP servers whose claude is gone), what it never ends (dashboard, leads, a live claude's or the
// owner's MCP servers, live work, the owner's own programs), the one quiet event, and tick's pacing.
// Every process here is made up: the lister and the killer are injected, so no real process is touched.
//   node --test test/reap.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-reap-')));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';

const { paths, ensureHome, readJson } = await import('../lib/home.mjs');
const reap = await import('../lib/reap.mjs');
ensureHome();
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
beforeEach(() => { for (const f of ['reap.json', 'reap.stamp', 'reap.log']) fs.rmSync(path.join(paths.runs, f), { force: true }); });

const NOW = Date.parse('2026-12-21T12:00:00Z');
const ago = min => NOW - min * 60_000;
const NODE = '"C:\\Program Files\\nodejs\\node.exe"';
const CLI = 'C:\\Users\\o\\Documents\\atelier\\bin\\atelier.mjs';
const NPM_CLI = 'C:\\Users\\o\\AppData\\Roaming\\npm/node_modules/atelier/bin/atelier.mjs';
const AGENT_CLAUDE = 'claude --model claude-opus-5-5 -p --output-format stream-json --verbose --append-system-prompt-file C:\\Users\\o\\Documents\\atelier\\prompts\\standing-orders.md --settings "{}" --mcp-config=C:\\Users\\o\\.atelier\\runs\\x\\mcp.json';
const ACCOUNT_CLAUDE = '"C:\\atelier-agent\\tools\\bin\\claude.exe" -p --output-format stream-json --append-system-prompt-file C:\\atelier-agent\\tools\\atelier\\9b536410c4dfec0e8de65871e0e0c009280fd55a\\prompts\\standing-orders.md';
const LEAD_CLAUDE = 'claude --remote-control "ui lead" --permission-mode dontAsk --append-system-prompt-file C:\\Users\\o\\.atelier\\projects\\ui.lead.md';
const MCP = 'C:\\Windows\\system32\\cmd.exe /d /s /c playwright-mcp --headless --isolated --config C:\\Users\\o\\Documents\\atelier\\lib\\playwright-gpu.json';

// A small PC: the shell this sweep came from, the desktop app, a lead with its watch, the dashboard.
const p = (pid, ppid, name, cmd, created = ago(30)) => ({ pid, ppid, name, cmd, created });
const base = () => [
  p(4, 0, 'System', '', ago(9000)),
  p(100, 4, 'explorer.exe', 'C:\\Windows\\explorer.exe', ago(9000)),
  p(110, 100, 'claude.exe', '"C:\\Program Files\\WindowsApps\\Claude_1\\app\\claude.exe"', ago(900)),
  p(200, 100, 'cmd.exe', 'cmd.exe /k title ui lead && atelier lead ui', ago(600)),
  p(201, 999, 'claude.exe', LEAD_CLAUDE, ago(600)), // its launcher has exited: still the live lead
  p(202, 201, 'powershell.exe', 'powershell -NoProfile -Command ...', ago(5)),
  p(203, 202, 'node.exe', `${NODE} ${NPM_CLI} watch ui --once`, ago(5)),
  p(210, 201, 'cmd.exe', MCP, ago(600)),
  p(300, 998, 'node.exe', `${NODE} "${CLI}" dashboard --port 4747`, ago(300)),
  p(301, 300, 'node.exe', `${NODE} "${CLI}" tick`, ago(0.1)),
];
const board = (...metas) => new Map(metas.map(m => [m.id, { updated: new Date(ago(10)).toISOString(), ...m }]));
const classify = (procs, opts = {}) => reap.classify(procs, { now: NOW, self: 99999, board: new Map(), ...opts });
const pids = r => r.targets.map(t => t.pid).sort((a, b) => a - b);

test('a quiet PC: nothing is a leftover', () => {
  assert.deepEqual(pids(classify(base())), []);
});

test('a watch whose lead has gone is ended; a live watch is not', () => {
  const r = classify([...base(), p(400, 777, 'node.exe', `${NODE} ${NPM_CLI} watch old --once`)]);
  assert.deepEqual(pids(r), [400]);
  assert.match(r.targets[0].why, /watch for old/);
});

test('a parent pid reused by a newer process does not keep an orphan watch alive', () => {
  const r = classify([...base(), p(500, 4, 'notepad.exe', 'notepad', ago(1)), p(401, 500, 'node.exe', `${NODE} ${CLI} watch old`, ago(20))]);
  assert.deepEqual(pids(r), [401]);
});

test('a tick older than 10 minutes is ended with its tree; a young one and this sweep are not', () => {
  const procs = [...base(), p(410, 4, 'node.exe', `${NODE} "${CLI}" tick`, ago(45)), p(411, 410, 'powershell.exe', 'powershell gh pr view', ago(44)),
    p(412, 4, 'node.exe', `${NODE} "${CLI}" tick`, ago(11))];
  assert.deepEqual(pids(classify(procs, { self: 412 })), [410]);
  const r = classify(procs);
  assert.deepEqual(pids(r), [410, 412]);
  assert.deepEqual(r.targets.find(t => t.pid === 410).tree, [411]);
});

test('runners: a finished task\'s runner is ended, a running task\'s is kept, a just-finished one gets a moment', () => {
  const procs = [...base(),
    p(420, 0, 'node.exe', `${NODE} ${CLI} run done1`), p(421, 420, 'claude.exe', AGENT_CLAUDE),
    p(422, 0, 'node.exe', `${NODE} ${CLI} run fail1`), p(423, 0, 'node.exe', `${NODE} ${CLI} run stop1`),
    p(424, 0, 'node.exe', `${NODE} ${CLI} run live1`), p(425, 0, 'node.exe', `${NODE} ${CLI} run fresh1`),
    p(426, 0, 'node.exe', `${NODE} ${CLI} run paused1`), p(427, 0, 'node.exe', `${NODE} ${CLI} run unknown1`)];
  const b = board({ id: 'done1', status: 'done' }, { id: 'fail1', status: 'failed', reason: 'cancelled by the lead' }, { id: 'stop1', status: 'paused', reason: 'stopped by owner' },
    { id: 'live1', status: 'running', pid: 424 }, { id: 'fresh1', status: 'done', updated: new Date(ago(0.5)).toISOString() },
    { id: 'paused1', status: 'paused', reason: 'daily budget' });
  const r = classify(procs, { board: b });
  assert.deepEqual(pids(r), [420, 422, 423]);
  assert.deepEqual(r.targets.find(t => t.pid === 420).tree, [421]);
  assert.match(r.targets.find(t => t.pid === 422).why, /cancelled/);
  assert.match(r.targets.find(t => t.pid === 423).why, /stopped/);
});

test('duplicate runners: the one holding runner.lock stays, the others go', () => {
  const procs = [...base(), p(430, 0, 'node.exe', `${NODE} ${CLI} run dup1`, ago(5)), p(431, 0, 'node.exe', `${NODE} ${CLI} run dup1`, ago(9)),
    p(432, 0, 'node.exe', `${NODE} ${CLI} run dup1`, ago(1))];
  const b = board({ id: 'dup1', status: 'running', pid: 431 });
  assert.deepEqual(pids(classify(procs, { board: b, lockHolder: id => (id === 'dup1' ? 430 : 0) })), [431, 432]);
  // Nobody holds the lock: the card's runner stays.
  assert.deepEqual(pids(classify(procs, { board: b })), [430, 432]);
});

test('agents a dead runner left (as the owner or the agent account) are ended; the owner\'s own claude sessions are not', () => {
  const procs = [...base(),
    p(440, 888, 'claude.exe', AGENT_CLAUDE), p(441, 440, 'cmd.exe', MCP), p(442, 441, 'node.exe', 'node playwright-mcp/cli.js'),
    p(443, 887, 'powershell.exe', 'powershell.exe -NoProfile -File C:\\Users\\o\\Documents\\atelier\\lib\\bridge.ps1'), p(444, 443, 'claude.exe', ACCOUNT_CLAUDE),
    p(445, 886, 'claude.exe', '"C:\\Users\\o\\AppData\\Local\\Claude-Data\\claude-code\\claude.exe" --output-format stream-json --verbose'),
    p(446, 885, 'claude.exe', 'claude -p "summarise this"'),
    p(447, 884, 'node.exe', 'node vite preview --port 4794')];
  const r = classify(procs);
  assert.deepEqual(pids(r), [440, 443]);
  // The MCP server under the dead runner's claude is not ended in a tree kill: spared, and the rest go one by one.
  const t = r.targets.find(x => x.pid === 440);
  assert.deepEqual(t.spared, [441]);
});

// The shapes a live agent with playwright has on this PC (Get-CimInstance, 21 Dec): its claude carries --mcp-config,
// and the server is npx's shell and node, then playwright-mcp's shell and node.
const NPX_SHELL = 'C:\\Windows\\system32\\cmd.exe /d /e:on /v:off /s /c "npx ^"-y^" ^"@playwright/mcp@0.0.83^" ^"--headless^" ^"--config^" ^"C:\\Users\\o\\Documents\\atelier\\lib\\playwright-gpu.json^""';
const NPX_NODE = '"C:\\Program Files\\nodejs\\\\node.exe"  "C:\\Program Files\\nodejs\\\\node_modules\\npm\\bin\\npx-cli.js" "-y" "@playwright/mcp@0.0.83" "--headless" "--config" "C:\\Users\\o\\Documents\\atelier\\lib\\playwright-gpu.json"';
const MCP_NODE = '"node"   "C:\\Users\\o\\AppData\\Local\\npm-cache\\_npx\\381c\\node_modules\\.bin\\\\..\\@playwright\\mcp\\cli.js" --headless --isolated';
const mcpChain = (claude, base) => [p(base, claude, 'cmd.exe', NPX_SHELL), p(base + 1, base, 'node.exe', NPX_NODE), p(base + 2, base + 1, 'cmd.exe', MCP), p(base + 3, base + 2, 'node.exe', MCP_NODE)];

test('an agent claude with --mcp-config is not an MCP server: it goes with a cancelled runner, and when orphaned', () => {
  for (const x of [NPX_SHELL, NPX_NODE, MCP, MCP_NODE]) assert.equal(reap.isProtected({ name: 'node.exe', cmd: x }), true, x);
  assert.equal(reap.isProtected({ name: 'claude.exe', cmd: AGENT_CLAUDE }), false);
  // A cancelled task's runner takes its claude with it; only the MCP server under the claude is spared.
  const cancelled = [...base(), p(500, 0, 'node.exe', `${NODE} ${CLI} run gone1`), p(501, 500, 'claude.exe', AGENT_CLAUDE),
    p(503, 501, 'cmd.exe', 'cmd /c npm test'), ...mcpChain(501, 510)];
  const r = classify(cancelled, { board: board({ id: 'gone1', status: 'failed', reason: 'cancelled by the lead' }) });
  assert.deepEqual(pids(r), [500]);
  assert.deepEqual(r.targets[0].tree.sort(), [501, 503]);
  assert.deepEqual(r.targets[0].spared, [510]);
  // Its runner already gone: the orphaned claude is ended.
  const orphan = [...base(), p(501, 888, 'claude.exe', AGENT_CLAUDE), ...mcpChain(501, 510)];
  const o = classify(orphan);
  assert.deepEqual(pids(o), [501]);
  assert.deepEqual(o.targets[0].spared, [510]);
});

test('a runner\'s descendant seen in one sweep is ended once its runner has gone; a stranger with the same pid is not', () => {
  const live = [...base(), p(450, 0, 'node.exe', `${NODE} ${CLI} run t1`, ago(20)), p(451, 450, 'cmd.exe', 'cmd /c npm test', ago(10)), p(452, 451, 'node.exe', 'node --test', ago(10))];
  const b = board({ id: 't1', status: 'running', pid: 450 });
  const first = classify(live, { board: b });
  assert.deepEqual(pids(first), []);
  assert.equal(first.remember[451], ago(10));
  const later = [...base(), p(451, 450, 'cmd.exe', 'cmd /c npm test', ago(10)), p(452, 451, 'node.exe', 'node --test', ago(10))];
  const second = classify(later, { board: b, known: first.remember });
  assert.deepEqual(pids(second), [451]);
  assert.deepEqual(second.targets[0].tree, [452]);
  // Pid 451 reused by something else entirely: not ours.
  const reused = [...base(), p(451, 450, 'notepad.exe', 'notepad', ago(2))];
  assert.deepEqual(pids(classify(reused, { board: b, known: first.remember })), []);
});

// The owner's own tools: same servers, without Atelier's browser settings.
const OWN_MCP = 'C:\\Windows\\system32\\cmd.exe /d /s /c playwright-mcp --headless';

test('a status line helper whose parent is gone is ended; one still being waited for is not', () => {
  const r = classify([...base(), p(480, 777, 'node.exe', `${NODE} ${NPM_CLI} statusline`),
    p(481, 110, 'cmd.exe', 'cmd /c atelier statusline'), p(482, 481, 'node.exe', `${NODE} ${NPM_CLI} statusline`)]);
  assert.deepEqual(pids(r), [480]);
  assert.match(r.targets[0].why, /status line/);
});

test('an agent\'s MCP server whose claude is gone is ended with its tree, browser included', () => {
  const procs = [...base(), ...mcpChain(888, 510), p(514, 513, 'chrome.exe', 'chrome.exe --remote-debugging-pipe')];
  const r = classify(procs);
  assert.deepEqual(pids(r), [510]);
  assert.deepEqual(r.targets[0].tree, [511, 512, 513, 514]);
  assert.deepEqual(r.targets[0].spared, []);
  const killed = [];
  reap.sweep({ list: () => procs, kill: (pid, o) => { killed.push([pid, o.tree]); return { ok: true }; }, now: NOW, self: 99999, board: new Map(), emit: () => {} });
  assert.deepEqual(killed, [[510, true]]);
  // The agent account's copy of the settings file counts too.
  const copy = 'node C:\\x\\@playwright\\mcp\\cli.js --config C:\\atelier-agent\\tools\\atelier\\9b536410\\lib\\playwright-gpu.json';
  assert.deepEqual(pids(classify([...base(), p(520, 888, 'node.exe', copy)])), [520]);
});

test('an MCP server whose claude is alive is never ended, even while the runner around it goes', () => {
  const procs = [...base(), p(500, 0, 'node.exe', `${NODE} ${CLI} run live1`), p(501, 500, 'claude.exe', AGENT_CLAUDE), ...mcpChain(501, 510)];
  assert.deepEqual(pids(classify(procs, { board: board({ id: 'live1', status: 'running', pid: 500 }) })), []);
  const cancelled = classify(procs, { board: board({ id: 'live1', status: 'failed' }) });
  assert.deepEqual(cancelled.targets.map(t => [t.pid, t.tree, t.spared]), [[500, [501], [510]]]);
});

test('an MCP server without Atelier\'s settings is ended only if it was seen under an agent', () => {
  const orphan = [p(531, 530, 'cmd.exe', OWN_MCP), p(532, 531, 'node.exe', 'node playwright-mcp/cli.js')];
  assert.deepEqual(pids(classify([...base(), ...orphan])), []); // the owner's own
  const b = board({ id: 't3', status: 'running', pid: 500 });
  const first = classify([...base(), p(500, 0, 'node.exe', `${NODE} ${CLI} run t3`), p(530, 500, 'claude.exe', AGENT_CLAUDE), ...orphan], { board: b });
  const later = classify([...base(), ...orphan], { board: b, known: first.remember });
  assert.deepEqual(pids(later), [531]);
  assert.deepEqual(later.targets[0].tree, [532]);
});

test('never ended even with a dead parent: the dashboard, a lead, the owner\'s MCP servers, Atelier\'s own MCP, this sweep', () => {
  const procs = [...base(),
    p(460, 0, 'node.exe', `${NODE} "${CLI}" dashboard --port 4747`), p(461, 0, 'claude.exe', LEAD_CLAUDE),
    p(462, 0, 'node.exe', `${NODE} ${CLI} lead ui`), p(463, 0, 'cmd.exe', OWN_MCP), p(464, 0, 'node.exe', `${NODE} ${CLI} mcp --port 4747`),
    p(465, 0, 'node.exe', `${NODE} ${CLI} reap`, ago(30))];
  // Seen under a runner before (which would end anything else), except the owner's MCP server.
  const known = Object.fromEntries(procs.filter(x => x.pid >= 460 && x.pid !== 463).map(x => [x.pid, x.created]));
  assert.deepEqual(pids(classify(procs, { known, self: 465 })), []);
});

test('sweep: ends each leftover with its tree, remembers, logs, and emits one quiet event', () => {
  const procs = [...base(), p(400, 777, 'node.exe', `${NODE} ${NPM_CLI} watch old --once`), p(410, 4, 'node.exe', `${NODE} "${CLI}" tick`, ago(45)),
    p(470, 0, 'node.exe', `${NODE} ${CLI} run t2`), p(471, 470, 'node.exe', 'node --test')];
  const killed = [], said = [];
  const r = reap.sweep({ list: () => procs, kill: (pid, o) => { killed.push([pid, o.tree]); return { ok: true }; }, now: NOW, self: 99999,
    board: board({ id: 't2', status: 'running', pid: 470 }), lockHolder: () => 0, emit: m => said.push(m) });
  assert.deepEqual(killed.sort((a, b) => a[0] - b[0]), [[400, true], [410, true]]);
  assert.deepEqual(said, ['closed 2 leftover helpers']);
  assert.equal(r.ended.length, 2);
  assert.equal(readJson(path.join(paths.runs, 'reap.json'), {}).known[471], ago(30));
  assert.match(fs.readFileSync(path.join(paths.runs, 'reap.log'), 'utf8'), /ended 400 node\.exe: watch for old/);
});

test('sweep: nothing left over means no event; a refusal is reported, not thrown, and not counted', () => {
  const said = [];
  reap.sweep({ list: base, kill: () => assert.fail('nothing to end'), now: NOW, self: 99999, board: new Map(), emit: m => said.push(m) });
  assert.deepEqual(said, []);
  const procs = [...base(), p(443, 887, 'powershell.exe', 'powershell.exe -File C:\\x\\atelier\\lib\\bridge.ps1'), p(440, 888, 'claude.exe', AGENT_CLAUDE)];
  const r = reap.sweep({ list: () => procs, kill: pid => (pid === 443 ? { ok: false, error: 'Windows refused (another account\'s program)' } : { ok: true }),
    now: NOW, self: 99999, board: new Map(), emit: m => said.push(m) });
  assert.deepEqual(said, ['closed 1 leftover helper']);
  assert.equal(r.failed[0].pid, 443);
  assert.ok(reap.report(r).some(l => /Could not end .*443.*refused/.test(l)), reap.report(r).join('\n'));
});

test('sweep with a protected process inside a tree: the others are ended one by one, deepest first', () => {
  const procs = [...base(), p(440, 888, 'claude.exe', AGENT_CLAUDE), p(441, 440, 'cmd.exe', MCP), p(445, 440, 'cmd.exe', 'cmd /c npm test'), p(446, 445, 'node.exe', 'node --test')];
  const killed = [];
  reap.sweep({ list: () => procs, kill: (pid, o) => { killed.push([pid, o.tree]); return { ok: true }; }, now: NOW, self: 99999, board: new Map(), emit: () => {} });
  assert.deepEqual(killed, [[446, false], [445, false], [440, false]]);
});

test('dry run: reports, ends nothing, says nothing, remembers nothing', () => {
  const said = [];
  const r = reap.sweep({ list: () => [...base(), p(400, 777, 'node.exe', `${NODE} ${CLI} watch old`)], kill: () => assert.fail('dry run'), dryRun: true,
    now: NOW, self: 99999, board: new Map(), emit: m => said.push(m) });
  assert.deepEqual(said, []);
  assert.equal(fs.existsSync(path.join(paths.runs, 'reap.json')), false);
  assert.ok(reap.report(r).some(l => /^Would end node\.exe 400/.test(l)));
});

test('tickPass: at most one sweep every few minutes, and never from a throwaway home unless forced', () => {
  const spawned = [];
  const spawn = a => spawned.push(a);
  assert.equal(reap.ownsMachine(), false);
  assert.equal(reap.tickPass({ spawn }), false);
  assert.equal(reap.tickPass({ spawn, force: true }), true);
  assert.equal(reap.tickPass({ spawn, force: true }), false);
  assert.equal(reap.tickPass({ spawn, force: true, now: Date.now() + reap.PACE_MS + 1000 }), true);
  assert.deepEqual(spawned, [[], []]);
});

// What tick starts: the file itself as a script. --dry-run reads the real process list (one listing) but ends nothing
// and writes nothing, so this is safe to run on any PC.
test('node lib/reap.mjs --dry-run reports without ending or remembering anything', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = fileURLToPath(new URL('../lib/reap.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, '--dry-run'], { encoding: 'utf8', env: { ...process.env }, timeout: 90_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Looked at \d+ programs\./);
  assert.equal(fs.existsSync(path.join(paths.runs, 'reap.json')), false);
  assert.equal(fs.existsSync(path.join(paths.runs, 'reap.log')), false);
});
