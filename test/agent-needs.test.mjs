// What would stop a project's tasks under the agents' own Windows account (lib/agent-needs.mjs, task xg4m): the
// cause seen on 21 Dec (a setup program that lives in the owner's user folder), what a lead needs to start, pytest's
// cache, the security add-on's Python, tools and folders the project's code reaches for, and keys that are the owner's
// to decide about. Everything is
// a throwaway home, user folder, agent root and repo; nothing runs as the account.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-needs-'));
process.env.ATELIER_HOME = path.join(tmp, 'state');
process.env.ATELIER_NO_TICK = '1';
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
// Hide the real PC's Python: agentcli.ownerPython finds it through these folders and PATH, and then the "no Python" warning rightly never shows.
for (const k of ['LOCALAPPDATA', 'APPDATA', 'ProgramFiles']) process.env[k] = path.join(tmp, 'none', k);
process.env.PATH = process.env.PATH.split(path.delimiter).filter(d => { try { return !fs.readdirSync(d).some(n => /^python3\d\d\.dll$/i.test(n)); } catch { return true; } }).join(path.delimiter);

const { agentNeeds, whyNot, programsIn, switchWarnings } = await import('../lib/agent-needs.mjs');

const write = (file, text = '') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const json = (file, value) => write(file, JSON.stringify(value));
const state = (...p) => path.join(process.env.ATELIER_HOME, ...p);
const exe = n => (process.platform === 'win32' ? `${n}.exe` : n);

// The owner's PC: uv and ffmpeg in their user folder, wide-tool installed for everyone but off the account's Path,
// node where both can reach it.
const home = path.join(tmp, 'Users', 'someone');
const ownerBin = path.join(home, '.local', 'bin'), shared = path.join(tmp, 'Programs', 'node'), wide = path.join(tmp, 'Programs', 'wide');
for (const n of ['uv', 'ffmpeg']) write(path.join(ownerBin, exe(n)));
write(path.join(shared, exe('node')));
write(path.join(wide, exe('wide-tool')));
const root = path.join(tmp, 'agent');
const opts = { root, home, ownerPath: [ownerBin, shared, wide].join(path.delimiter), accountPath: [path.join(root, 'tools', 'bin'), shared].join(path.delimiter) };
json(state('config.json'), {});
// What the switch-over publishes and a lead starts from: claude behind its shim, and a copy of Atelier with the relay.
const SHA = 'a'.repeat(40);
const claudeExe = write(path.join(root, 'tools', 'claude', '1-1', 'claude.exe'));
write(path.join(root, 'tools', 'bin', 'claude.cmd'), `@echo off\r\n"${claudeExe}" %*\r\n`);
write(path.join(root, 'tools', 'bin', 'atelier.cmd'), `@echo off\r\n"node" "${path.join(root, 'tools', 'atelier', SHA, 'bin', 'atelier.mjs')}" %*\r\n`);
const relay = write(path.join(root, 'tools', 'atelier', SHA, 'lib', 'agent-relay.mjs'));
// A python the account can run, for tests that are not about its absence.
const python = write(path.join(tmp, 'Programs', 'python', exe('python')));
opts.accountPath += path.delimiter + path.dirname(python);

const repos = {};
function project(alias, settings = {}, files = { 'readme.md': 'hello' }) {
  const repo = path.join(home, 'Documents', alias);
  for (const [f, text] of Object.entries(files)) write(path.join(repo, f), text);
  const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
  git('init', '-q', '-b', 'main'); git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'start');
  repos[alias] = repo;
  json(state('repos.json'), repos);
  json(state('projects', `${alias}.json`), { alias, roster: [{ role: 'backend', owns: [] }], gates: {}, base: 'main', ...settings });
}
const card = (id, meta) => write(state('board', `${id}.md`), `---\n${Object.entries({ id, status: 'queued', ...meta }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\ngoal\n`);
const ids = list => list.map(f => f.id);
const text = (list, id) => list.find(f => f.id === id)?.text || '';
// Every file under a folder with its contents, to prove a read left it alone.
const snapshot = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => path.join(d.parentPath, d.name)).sort().map(f => `${f}\n${fs.readFileSync(f, 'utf8')}`);

test('the 21 Dec cause: a setup program in the owner\'s user folder stops the project, and a copy for the account clears it', () => {
  project('voice', { name: 'Tuesday', setup: 'uv sync --all-extras', suite: 'uv run python scripts/run_suite.py' });
  const r = agentNeeds('voice', opts);
  assert.match(text(r.stops, 'program:uv'), /^Its setup command runs uv, which the agents' account can't open: it's in your user folder/);
  assert.match(r.stops.find(f => f.id === 'program:uv').fix, /its own copy of uv/);
  assert.match(whyNot('voice', opts), /^Tuesday can't work under the agents' own account yet\. .*uv/);
  write(path.join(root, 'tools', 'bin', exe('uv')));
  assert.ok(!ids(agentNeeds('voice', opts).stops).includes('program:uv'));
  fs.rmSync(path.join(root, 'tools', 'bin', exe('uv')));
});

test('a lead starts once claude and a copy of Atelier with the relay are published, however long its line is', () => {
  project('leads', { suite: 'node a.mjs' });
  assert.deepEqual(agentNeeds('leads', opts).stops, []);
  project('wordy', { suite: `node ${'a'.repeat(5000)}` });
  assert.deepEqual(agentNeeds('wordy', opts).stops, []);
  // A copy from before the relay refuses every start.
  fs.renameSync(relay, `${relay}.gone`);
  assert.match(text(agentNeeds('leads', opts).stops, 'lead:atelier'), /no up-to-date copy of Atelier/);
  fs.renameSync(`${relay}.gone`, relay);
  fs.renameSync(claudeExe, `${claudeExe}.gone`);
  assert.match(text(agentNeeds('leads', opts).stops, 'lead:claude'), /no copy of Claude Code/);
  fs.renameSync(`${claudeExe}.gone`, claudeExe);
  assert.match(whyNot('leads', { ...opts, root: path.join(tmp, 'empty'), accountPath: shared }), /can't start/);
});

test('pytest needs its cache switched off: a command that sets PYTEST_ADDOPTS its own way, or an environment without it, stops', () => {
  write(path.join(root, 'tools', 'bin', exe('uv')));
  project('py', { suite: 'uv run pytest' });
  assert.deepEqual(agentNeeds('py', opts).stops, []);
  assert.match(text(agentNeeds('py', { ...opts, env: {} }).stops, 'pytest-cache'), /PYTEST_ADDOPTS/);
  project('pyown', { suite: 'set PYTEST_ADDOPTS=-q && uv run pytest' });
  assert.deepEqual(ids(agentNeeds('pyown', opts).stops), ['pytest-cache']);
  project('pyvenv', { suite: '.venv\\Scripts\\python.exe -m pytest' });
  assert.deepEqual(agentNeeds('pyvenv', opts).stops, [], 'a python in the project\'s own .venv is its own file');
  assert.deepEqual(ids(agentNeeds('pyvenv', { ...opts, env: {} }).stops), ['pytest-cache']);
  project('nodeonly', { suite: 'node a.mjs' });
  assert.deepEqual(agentNeeds('nodeonly', { ...opts, env: {} }).stops, []);
  fs.rmSync(path.join(root, 'tools', 'bin', exe('uv')));
});

test('programs behind a setting or `call` are seen', () => {
  project('behind', { suite: 'call ffmpeg -version && X=1 uv run x' });
  assert.deepEqual(ids(agentNeeds('behind', opts).stops).sort(), ['program:ffmpeg', 'program:uv']);
});

test('no Python for the security add-on is a warning, never a stop; the two published add-ons are not called missing', () => {
  project('guarded', { roster: [{ role: 'backend', owns: [] }, { role: 'designer', owns: [] }] });
  const bare = { ...opts, accountPath: [path.join(root, 'tools', 'bin'), shared].join(path.delimiter), programFiles: path.join(tmp, 'no-programs') };
  const r = agentNeeds('guarded', bare);
  assert.match(text(r.limits, 'security-warnings'), /lose their security warnings.*Python 3/);
  assert.deepEqual(r.stops, []);
  assert.ok(!ids(r.limits).includes('plugins'), JSON.stringify(r.limits));
  assert.ok(!ids(agentNeeds('guarded', opts).limits).includes('security-warnings'));
  assert.match(switchWarnings(bare)[0], /^If you switch now, agents would lose their security warnings/);
  assert.deepEqual(switchWarnings(opts), []);
  // The launcher counts only with a Python installed for all users behind it.
  const launcher = path.dirname(write(path.join(tmp, 'Windows', exe('py'))));
  const viaPy = { ...bare, accountPath: [bare.accountPath, launcher].join(path.delimiter) };
  assert.ok(ids(agentNeeds('guarded', viaPy).limits).includes('security-warnings'));
  write(path.join(tmp, 'PF', 'Python312', 'python.exe'));
  assert.ok(!ids(agentNeeds('guarded', { ...viaPy, programFiles: path.join(tmp, 'PF') }).limits).includes('security-warnings'));
});

test('a tool installed for everyone but off the account\'s Path is a Path fix, not a copy', () => {
  project('wide', { suite: 'node a.mjs && wide-tool check' });
  const found = agentNeeds('wide', opts).stops.find(f => f.id === 'program:wide-tool');
  assert.match(found.text, /isn't on the agents' account's Path/);
  assert.match(found.fix, /agentPath/);
});

test('open tasks\' checks and live criteria count; finished tasks, and tools the owner lacks too, do not', () => {
  project('checks');
  card('aaaa', { project: 'checks', title: 'Cut the clip', check: 'ffmpeg -version' });
  card('bbbb', { project: 'checks', title: 'Old', status: 'done', check: 'uv run old' });
  card('cccc', { project: 'checks', title: 'Odd', check: 'nobody-has-this' });
  assert.match(text(agentNeeds('checks', opts).stops, 'program:ffmpeg'), /The check on "Cut the clip" runs ffmpeg/);
  assert.deepEqual(ids(agentNeeds('checks', opts).stops).filter(i => i.startsWith('program:')), ['program:ffmpeg']);
  json(state('projects', 'checks', 'criteria.json'), { criteria: [
    { id: 'AC-1', kind: 'test', status: 'approved', statement: 's', verify: 'uv run x', history: [] },
    { id: 'AC-2', kind: 'test', status: 'retired', statement: 's', verify: 'wide-tool', history: [] },
  ] });
  const now = agentNeeds('checks', opts).stops;
  assert.match(text(now, 'program:uv'), /The check for AC-1/);
  assert.ok(!ids(now).includes('program:wide-tool'));
});

test('code that opens the owner\'s folders or starts their tools is a limit; tests, missing folders and the repo itself are not', () => {
  write(path.join(home, '.tuesday', 'x'));
  write(path.join(home, 'Documents', 'assets', 'x'));
  write(path.join(home, 'Downloads', 'x'));
  project('code', {}, {
    'src/a.py': 'ROOT = Path.home() / ".tuesday" / "live"\nGONE = Path.home() / ".never-made"\n',
    'src/b.mjs': `const a = 'C:/Users/someone/Documents/assets/one.vrm';\nconst me = 'C:/Users/someone/Documents/code/data';\nexecFileSync('ffmpeg', ['-i', a]);\nspawnSync('node', ['x']);\n`,
    'tests/test_a.py': 'X = Path.home() / "Downloads"\n',
  });
  const { limits } = agentNeeds('code', opts);
  assert.deepEqual(ids(limits).filter(i => /^(folder|program):/.test(i)).sort(), ['folder:Documents\\assets', 'program:ffmpeg']);
  // The owner's own data is left out on purpose: said as that, not as something missing.
  assert.match(text(limits, 'left-out'), /^On purpose, its agents go without your own data \(\.tuesday\)\.$/);
  assert.match(text(limits, 'folder:Documents\\assets'), /src\/b\.mjs/);
});

test('keys are named for the owner to decide about, never shown, and settings that point into the user folder are said', () => {
  project('keys');
  json(state('projects', 'keys', 'env.json'), { env: { NOTES_API_KEY: 'hunter2-value', DB_PATH: path.join(home, 'db') } });
  const r = agentNeeds('keys', opts);
  assert.match(text(r.asks, 'keys'), /1 key of yours \(NOTES_API_KEY\)/);
  assert.match(text(r.limits, 'setting:DB_PATH'), /points inside your user folder/);
  assert.ok(!JSON.stringify(r).includes('hunter2-value'));
});

test('what the switch-over copies is not called missing, and the Obsidian key is left out on purpose, never a stop', () => {
  write(path.join(home, '.cache', 'huggingface', 'hub', 'models--pipecat-ai--smart-turn-v3', 'refs', 'main'));
  write(path.join(home, 'Documents', 'tuesday-assets', 'a.png'));
  const code = { 'a.py': 'M = Path.home() / ".cache" / "huggingface"\nfrom huggingface_hub import hf_hub_download\nA = Path.home() / "Documents" / "tuesday-assets"\n' };
  project('voice-assistant', {}, code);
  project('tuesday-opt-visual', {}, code);
  project('other', {}, code);
  const limits = alias => ids(agentNeeds(alias, opts).limits).filter(i => i === 'models' || i.startsWith('folder:')).sort();
  assert.deepEqual(limits('other'), ['folder:.cache', 'folder:Documents\\tuesday-assets', 'models']);
  assert.deepEqual(limits('voice-assistant'), ['folder:Documents\\tuesday-assets']);
  assert.deepEqual(limits('tuesday-opt-visual'), ['folder:.cache', 'models']);
  json(state('projects', 'voice-assistant', 'env.json'), { env: { OBSIDIAN_API_KEY: 'hunter2-value' } });
  const r = agentNeeds('voice-assistant', opts);
  assert.match(text(r.limits, 'left-out'), /On purpose, its agents go without your Obsidian key\./);
  assert.ok(!ids(r.asks).includes('keys'));
  assert.deepEqual(r.stops, []);
  assert.ok(!JSON.stringify(r).includes('hunter2-value'));
});

test('it only reads: nothing in Atelier\'s state, the repo or the agent side changes', () => {
  fs.mkdirSync(root, { recursive: true });
  const before = [state(), repos.voice, root].map(snapshot);
  agentNeeds('voice', opts);
  assert.deepEqual([state(), repos.voice, root].map(snapshot), before);
});

test('programsIn: each part\'s program, without cmd\'s own words, repo files or text inside quotes', () => {
  assert.deepEqual(programsIn('set X=1&& npm run validate && "C:\\Tools\\a b.exe" --x "one && two" | findstr ok'), process.platform === 'win32' ? ['npm', 'C:\\Tools\\a b.exe', 'findstr'] : ['npm', 'findstr']);
  assert.deepEqual(programsIn('VALIDATE_STRICT=1 npm test'), ['npm']);
  assert.deepEqual(programsIn('A="x y" B=2 python run.py && call ffmpeg -i a && @call npm test'), ['python', 'ffmpeg', 'npm']);
  assert.deepEqual(programsIn('.venv\\Scripts\\python.exe -m pytest'), ['.venv\\Scripts\\python.exe']);
  assert.deepEqual(programsIn('scripts/go.cmd'), []);
  assert.deepEqual(programsIn(''), []);
});
