// Backing up a task that works in an agent's own clone (ATELIER_AGENT_CLONES=1, lib/agentgit.mjs): sync pushes the
// owner repo's accepted atelier/<id> only. Commits the runner hasn't taken yet, or a rewritten tip it refused, never
// reach GitHub, and no owner git runs in the agent's checkout (a trap planted there records who ran it).
//   node --test test/sync-clones.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-syncclones-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_ROLE;
for (const d of ['board', 'projects']) fs.mkdirSync(path.join(process.env.ATELIER_HOME, d), { recursive: true });
const agentRoot = path.join(root, 'agent');
fs.mkdirSync(path.join(agentRoot, 'home', 'temp'), { recursive: true });
fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'config.json'), JSON.stringify({ agentRoot }));
const { syncProject } = await import('../lib/sync.mjs');
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const ag = await import('../lib/agentgit.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const agentCommit = (wt, file, ...extra) => {
  fs.writeFileSync(path.join(wt, file), `${file}\n`);
  ag.agentMust(wt, 'add', '-A');
  ag.agentMust(wt, 'commit', '-q', ...extra, '-m', file);
  return ag.agentMust(wt, 'rev-parse', 'HEAD');
};

test("sync backs up only the branch the owner accepted from the agent's clone", () => {
  process.env.ATELIER_AGENT_CLONES = '1';
  try {
    const origin = path.join(root, 'origin.git'), repo = path.join(root, 'repo');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'clone', '-q', origin, repo);
    for (const [k, v] of [['user.email', 't@t'], ['user.name', 't'], ['commit.gpgsign', 'false']]) git(repo, 'config', k, v);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'start'); git(repo, 'push', '-q', '-u', 'origin', 'main');
    project.save({ alias: 'cl', autonomy: 'pr' });
    writeJson(paths.repos, { cl: repo });

    const meta = { id: 'sc1', project: 'cl', repo, base: 'main', branch: 'atelier/sc1', status: 'running' };
    const { worktree: wt } = ag.ensureCheckout(meta);
    const tg = ag.taskGit(meta, wt);
    tg.collect();
    const board = [{ meta: { ...meta, worktree: wt } }];

    const hits = path.join(root, 'hits.txt').replace(/\\/g, '/'), mark = path.join(root, 'mark.sh').replace(/\\/g, '/');
    fs.writeFileSync(mark, `#!/bin/sh\necho "\${ATELIER_AGENT:-owner} $1" >> "${hits}"\nexit 0\n`);
    ag.agentMust(ag.layout('cl').repo, 'config', 'core.fsmonitor', `sh '${mark}' fsmonitor`);

    const taken = agentCommit(wt, 'one.txt');
    assert.equal(tg.collect().ok, true);
    agentCommit(wt, 'two.txt'); // not taken yet
    syncProject('cl', board);
    assert.equal(git(origin, 'rev-parse', 'atelier/sc1'), taken, 'GitHub has what the owner accepted, not the untaken commit');

    // The agent rewrites what was taken: the runner refuses it, and sync pushes nothing new.
    ag.agentMust(wt, 'reset', '-q', '--hard', 'HEAD~2');
    agentCommit(wt, 'other.txt');
    assert.equal(tg.collect().ok, false);
    syncProject('cl', board);
    assert.equal(git(origin, 'rev-parse', 'atelier/sc1'), taken, 'a refused tip never leaves the PC');

    const seen = fs.existsSync(hits) ? fs.readFileSync(hits, 'utf8').split('\n').filter(Boolean) : [];
    assert.ok(seen.some(l => l.startsWith('1 ')), `the trap is live for the agent (${seen.join(', ')})`);
    assert.deepEqual(seen.filter(l => !l.startsWith('1 ')), [], 'no owner git ran in the clone');
  } finally {
    delete process.env.ATELIER_AGENT_CLONES;
  }
});
