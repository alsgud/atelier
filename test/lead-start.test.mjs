// `atelier lead` trusts its saved process number only when that process really is that project's lead: after a crash
// or a reboot Windows hands the number to another program, and the command used to say "already running" and start
// nothing. The launches run the real `atelier lead` on the agent path, with a stand-in for claude that notes its
// arguments. Also: the lead's launch settings, now in lib/agentcli.mjs.
//   node --test test/lead-start.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadstart-'));
const home = path.join(tmp, 'home'), agentRoot = path.join(tmp, 'agent');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(home, 'board'), { recursive: true });
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot }));
const project = await import('../lib/project.mjs');
const { isLeadProcess } = await import('../lib/tick.mjs');
const { leadSettings } = await import('../lib/agentcli.mjs');

// Stand-ins for other programs: each only stays alive, well past the longest a start may take (180 s); `after` ends them.
const running = [];
const sleeper = (...args) => {
  const p = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true });
  running.push(p);
  return p;
};
const fakeCli = path.join(tmp, 'other', 'atelier.mjs');
fs.mkdirSync(path.dirname(fakeCli), { recursive: true });
fs.writeFileSync(fakeCli, 'setTimeout(() => {}, 600000);\n');
after(async () => {
  await Promise.all(running.map(p => new Promise(done => { if (p.exitCode !== null || p.signalCode) return done(); p.once('exit', done); p.kill(); })));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
  assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
}
fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ demo: repo }));
project.init('demo');
fs.mkdirSync(path.join(home, 'projects', 'demo'), { recursive: true });

const seen = path.join(tmp, 'seen.jsonl'), stub = path.join(tmp, 'claude.mjs');
fs.writeFileSync(stub, `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)) + '\\n');\n`);

// `atelier lead demo` with `pid` left behind as the lead's own: what it said, and what it launched.
function lead(pid) {
  fs.rmSync(seen, { force: true });
  fs.writeFileSync(path.join(home, 'projects', 'demo', 'lead.loop'), String(pid));
  // A start takes 10 to 19 s with the PC at full load and has passed 60 s. The limit only stops a hang.
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [CLI, 'lead', 'demo'], {
    env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: stub }, windowsHide: true, encoding: 'utf8', timeout: 180_000,
  });
  // A cut-off start has no exit status, so without this it reads only as "null !== 0".
  assert.notEqual(r.error?.code, 'ETIMEDOUT', `\`atelier lead\` timed out after ${Math.round((Date.now() - t0) / 1000)} s and was cut off\n${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return { out: r.stdout, launched: fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [] };
}

test('a saved number now belonging to another program does not stop the lead starting', () => {
  const { out, launched } = lead(sleeper('-e', 'setTimeout(() => {}, 600000)').pid);
  assert.doesNotMatch(out, /already running/);
  assert.equal(launched.length, 1, out);
  const args = launched[0];
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]).permissions, leadSettings('demo').permissions);
});

test('nor does one now belonging to another project\'s lead', () => {
  const { out, launched } = lead(sleeper(fakeCli, 'lead', 'other').pid);
  assert.doesNotMatch(out, /already running/);
  assert.equal(launched.length, 1, out);
});

test('this project\'s own lead, still running, is not started twice', () => {
  const p = sleeper(fakeCli, 'lead', 'demo');
  const { out, launched } = lead(p.pid);
  assert.match(out, new RegExp(`the demo lead is already running \\(pid ${p.pid}\\)`));
  assert.deepEqual(launched, []);
});

test('isLeadProcess: only that project\'s `atelier lead`; in doubt it counts as running', () => {
  const one = (name, cmd) => () => [{ pid: 7, ppid: 1, name, cmd }];
  const node = cmd => one('node.exe', cmd);
  assert.equal(isLeadProcess('demo', 7, node('"C:\\n\\node.exe" "C:\\a b\\bin\\atelier.mjs" lead demo')), true);
  assert.equal(isLeadProcess('demo', 7, node('node C:\\x\\bin\\atelier.mjs lead demo2')), false);
  assert.equal(isLeadProcess('demo', 7, node('node C:\\x\\bin\\atelier.mjs watch demo')), false);
  assert.equal(isLeadProcess('demo', 7, node('node server.js')), false);
  assert.equal(isLeadProcess('demo', 7, one('svchost.exe', '')), false, 'a system program whose line can\'t be read');
  assert.equal(isLeadProcess('demo', 7, node('')), true, 'a node whose line can\'t be read');
  assert.equal(isLeadProcess('demo', 7, () => []), false);
  assert.equal(isLeadProcess('demo', 7, () => { throw new Error('no listing'); }), true);
});

test('the lead\'s settings name its own project in the hooks', () => {
  const s = leadSettings('demo');
  assert.equal(s.hooks.SessionStart[0].hooks[0].command, 'atelier lead-context demo');
  assert.equal(s.hooks.Stop[0].hooks[0].command, 'atelier lead-stop demo');
  assert.ok(s.hooks.PreToolUse.length);
});
