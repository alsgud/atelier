// The lead's model: the project's leadModel, else config.leadModel, else Opus 5.6, never the team model; passed as
// --model at the first launch and at every restart, with a used-up model swapped for its stand-in. The launches run
// the real `atelier lead` on the agent path, with a stand-in for claude that notes its arguments.
//   node --test test/lead-model.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-leadmodel-'));
const home = path.join(tmp, 'home'), agentRoot = path.join(tmp, 'agent');
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(home, 'board'), { recursive: true });
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
const setConfig = extra => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ agentRoot, ...extra }));
setConfig({});
const project = await import('../lib/project.mjs');
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const limitsFile = path.join(home, 'model-limits.json');
const useUp = (...families) => fs.writeFileSync(limitsFile, JSON.stringify(Object.fromEntries(families.map(f => [f, { until: Date.now() + 3600_000 }]))));
const flag = (args, f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };

const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.name', 'Owner'], ['config', 'user.email', 'owner@example.invalid'], ['commit', '-q', '--allow-empty', '-m', 'first']]) {
  assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0, `git ${a[0]}`);
}
fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify({ demo: repo }));
project.init('demo');
const set = fields => { const p = project.load('demo'); delete p.model; delete p.leadModel; project.save({ ...p, ...fields }); };

// The stand-in claude: appends its arguments, and on its first run asks for a restart, as the dashboard does.
const seen = path.join(tmp, 'seen.jsonl'), stub = path.join(tmp, 'claude.mjs');
fs.writeFileSync(stub, `import fs from 'node:fs';
const first = !fs.existsSync(${JSON.stringify(seen)});
fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)) + '\\n');
if (first) fs.writeFileSync(${JSON.stringify(path.join(home, 'projects', 'demo', 'lead.restart'))}, '1');
`);
// One `atelier lead`: the arguments of its first launch and of the restart.
function launches() {
  fs.rmSync(seen, { force: true });
  // The last launch has ended, but its pid is still noted here. In a busy suite Windows can give that pid to another
  // process, and the command then says "already running", exits 0 and launches nothing.
  fs.rmSync(path.join(home, 'projects', 'demo', 'lead.loop'), { force: true });
  // A start takes 10 to 19 s with the PC at full load and has passed 60 s. The limit only stops a hang.
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [CLI, 'lead', 'demo'], {
    env: { ...process.env, ATELIER_AGENT_CLONES: '1', ATELIER_LEAD_CLAUDE: stub }, windowsHide: true, encoding: 'utf8', timeout: 180_000,
  });
  // A cut-off start has no exit status, so without this it reads only as "null !== 0".
  assert.notEqual(r.error?.code, 'ETIMEDOUT', `\`atelier lead\` timed out after ${Math.round((Date.now() - t0) / 1000)} s and was cut off\n${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(seen), `nothing was launched: ${r.stdout}`);
  const runs = fs.readFileSync(seen, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(runs.length, 2, 'a first launch and a restart');
  assert.match(runs[1].at(-1), /^Fresh restart/);
  return runs;
}

test('the order: the project\'s leadModel, then config.leadModel, then Opus 5.6; a team model is not the lead\'s', () => {
  fs.rmSync(limitsFile, { force: true });
  set({});
  assert.equal(project.leadModel('demo'), 'claude-opus-5-6');
  set({ model: { id: 'claude-fable-5-2', effort: 'high' } });
  assert.equal(project.leadModel('demo'), 'claude-opus-5-6');
  setConfig({ leadModel: 'opus' });
  assert.equal(project.leadModel('demo'), 'opus');
  set({ leadModel: 'sonnet', model: { id: 'claude-fable-5-2' } });
  assert.equal(project.leadModel('demo'), 'sonnet');
  setConfig({});
});

test('lead-model sets one project\'s lead, refuses a name that is no model, and off returns to the default', () => {
  fs.rmSync(limitsFile, { force: true });
  set({});
  project.setLeadModel('demo', 'sonnet');
  assert.equal(project.leadLine('demo'), 'lead on sonnet (set for this project)');
  for (const bad of ['sonet', 'gpt-5', '', 'sonnet; rm -rf /']) assert.throws(() => project.setLeadModel('demo', bad), /isn't a model name/, bad);
  assert.equal(project.load('demo').leadModel, 'sonnet', 'a refused name changes nothing');
  project.setLeadModel('demo', 'off');
  assert.ok(!('leadModel' in project.load('demo')));
  assert.equal(project.leadLine('demo'), 'lead on claude-opus-5-6 (the default)');
});

test('the command: a shell that isn\'t the owner\'s reads the lead model but can\'t change it, and status shows it', () => {
  fs.rmSync(limitsFile, { force: true });
  set({});
  const cli = (...args) => spawnSync(process.execPath, [CLI, 'project', ...args], { env: { ...process.env }, windowsHide: true, encoding: 'utf8', timeout: 60_000 });
  const change = cli('lead-model', 'demo', 'sonnet');
  assert.notEqual(change.status, 0);
  assert.match(change.stderr, /owner's decision/);
  assert.ok(!('leadModel' in project.load('demo')));
  const read = cli('lead-model', 'demo');
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /demo: lead on claude-opus-5-6 \(the default\)/);
  project.setLeadModel('demo', 'sonnet');
  assert.match(cli('status', 'demo').stdout, /^Model: lead on sonnet \(set for this project\)$/m);
  set({});
});

test('a lead with nothing set is launched and restarted on Opus 5.6, with no effort', () => {
  fs.rmSync(limitsFile, { force: true });
  set({});
  for (const args of launches()) {
    assert.equal(flag(args, '--model'), 'claude-opus-5-6');
    assert.ok(!args.includes('--effort'));
  }
});

test('a project with a team model still has its lead on Opus 5.6, keeping the team\'s effort', () => {
  set({ model: { id: 'claude-fable-5-2', effort: 'high' } });
  for (const args of launches()) {
    assert.equal(flag(args, '--model'), 'claude-opus-5-6');
    assert.equal(flag(args, '--effort'), 'high');
  }
});

test("the tick's restart message names the lead's model, not the team's", async () => {
  set({ model: { id: 'claude-fable-5-2' } });
  useUp('fable');
  const tick = await import('../lib/tick.mjs');
  const events = await import('../lib/events.mjs');
  const dir = path.join(home, 'projects', 'demo');
  // A stand-in lead whose last turn, ten minutes ago, hit the Fable limit.
  const lead = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  try {
    // The launches above leave a dead lead.loop behind; clear it so this test's backdated lead.pid is not read as a reused pid.
    fs.rmSync(path.join(dir, 'lead.loop'), { force: true });
    fs.writeFileSync(path.join(dir, 'lead.wanted'), '');
    fs.writeFileSync(path.join(dir, 'lead.pid'), String(lead.pid));
    const old = new Date(Date.now() - 3600_000);
    fs.utimesSync(path.join(dir, 'lead.pid'), old, old);
    const transcript = path.join(tmp, 'lead.jsonl');
    fs.writeFileSync(transcript, JSON.stringify({ type: 'assistant', isApiErrorMessage: true, timestamp: new Date(Date.now() - 600_000).toISOString(),
      message: { content: [{ type: 'text', text: "You've hit your Fable limit · resets 2am" }] } }) + '\n');
    fs.writeFileSync(path.join(dir, 'lead-transcript.txt'), transcript);
    tick.restartErroredLeads([], { reachable: () => true });
    assert.match(events.history().map(e => e.msg).join('\n'), /restarting it on claude-opus-5-6/);
  } finally { lead.kill(); }
});

test('a lead model that is used up gets its stand-in, at the launch and the restart', () => {
  set({ leadModel: 'claude-fable-5-2' });
  useUp('fable');
  for (const args of launches()) assert.equal(flag(args, '--model'), 'claude-opus-5-6');
  setConfig({ modelFallback: { fable: 'sonnet' } });
  assert.equal(project.leadModel('demo'), 'sonnet');
  setConfig({});
  fs.rmSync(limitsFile, { force: true });
  assert.equal(project.leadModel('demo'), 'claude-fable-5-2', 'back once it resets');
});
