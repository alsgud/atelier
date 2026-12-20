// The runner readies a project's lessons file through home.lessonsFile(): when agents' files move to their own side,
// the lessons earlier tasks wrote go with them (request md6n; before, the runner started an empty file there).
// Runs the real CLI in a throwaway ATELIER_HOME. The card allows 0 iterations, so no agent ever starts.
// agentRoot stands in for the agent side, so no agent account is needed.
//   node --test test/runner.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atelier.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-runner-'));
const repo = path.join(root, 'proj');
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held */ } });

before(() => {
  fs.mkdirSync(repo);
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: repo, windowsHide: true }).status, 0);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git('add', '.');
  git('commit', '-qm', 'first');
});

// A home with the given config and owner-side lessons, after one task has been run in it.
function ran(name, config, owned) {
  const home = path.join(root, name);
  for (const d of ['board', 'runs', 'worktrees', 'lessons', 'foreman']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  if (owned) fs.writeFileSync(path.join(home, 'lessons', 'proj.md'), owned);
  const meta = { id: name, title: name, status: 'queued', repo, base: 'main', autonomy: 'branch', where: 'local', check: 'node -v', iterations: 0, hours: 1 };
  const lines = Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join('\n');
  fs.writeFileSync(path.join(home, 'board', `${name}.md`), `---\n${lines}\n---\n\ngoal\n`);
  const env = { ...process.env, ATELIER_HOME: home, ATELIER_NO_TICK: '1', ATELIER_ROLE: '', ATELIER_AGENT: '', ATELIER_CLAUDE: path.join(root, 'no-such-claude') };
  const r = spawnSync(process.execPath, [CLI, 'run', name], { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  return home;
}

const read = file => fs.readFileSync(file, 'utf8');
const OWNED = '# Lessons — proj\n- run tests with the glob\n';

test('agent side: the first run starts its lessons from the owner-side file', () => {
  const agent = path.join(root, 'agent');
  const home = ran('moved', { agentRoot: agent }, OWNED);
  assert.equal(read(path.join(agent, 'lessons', 'proj.md')), OWNED);
  assert.equal(read(path.join(home, 'lessons', 'proj.md')), OWNED);
});

test('no agent side: the one lessons file is left as it was, or made if missing', () => {
  assert.equal(read(path.join(ran('kept', {}, OWNED), 'lessons', 'proj.md')), OWNED);
  assert.equal(read(path.join(ran('fresh', {}), 'lessons', 'proj.md')), '# Lessons — proj\n');
});
