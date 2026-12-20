// Nothing committed stays stranded on the PC (audit 20 Dec, findings 17 and 18): the branch the main checkout is on
// is pushed when it is simply ahead of GitHub, never when it has diverged; cancelling a task commits what is left in
// its folder before tidying archives it. Throwaway ATELIER_HOME, with local bare repos standing in for GitHub.
//   node --test test/stranded-work.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-stranded-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_ROLE;
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'projects'), { recursive: true });
const { syncProject } = await import('../lib/sync.mjs');
const { paths, readJson, writeJson } = await import('../lib/home.mjs');
const tidy = await import('../lib/tidy.mjs');
const cards = await import('../lib/card.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const CLI = fileURLToPath(new URL('../bin/atelier.mjs', import.meta.url));
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const identify = dir => { for (const [k, v] of [['user.email', 't@t'], ['user.name', 't'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v); };
const commit = (dir, file) => { fs.writeFileSync(path.join(dir, file), `${file}\n`); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', file); };

// A "GitHub" repo and this PC's clone of it, registered as a project.
function makeProject(alias, extra = {}) {
  const origin = path.join(root, `${alias}-origin.git`), repo = path.join(root, alias);
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, repo);
  identify(repo);
  commit(repo, 'a.txt');
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  project.save({ alias, autonomy: 'merge', ...extra });
  writeJson(paths.repos, { ...readJson(paths.repos, {}), [alias]: repo });
  return { origin, repo };
}
// Base is v2 while the checkout stays on main, as in voice-assistant.
function splitProject(alias, extra) {
  const p = makeProject(alias, { base: 'v2', ...extra });
  git(p.repo, 'push', '-q', 'origin', 'main:refs/heads/v2');
  git(p.repo, 'branch', '-q', 'v2', 'main');
  return p;
}
const eventsFor = (alias, type) => events.read().filter(e => e.id === alias && e.type === type);

test('a checkout branch that is simply ahead is pushed', () => {
  const { origin, repo } = splitProject('ahead');
  commit(repo, 'plan.md');
  const changes = syncProject('ahead', []);
  assert.equal(git(origin, 'rev-parse', 'main'), git(repo, 'rev-parse', 'main'));
  assert.ok(changes.some(c => /pushed 1 commit\(s\) on main/.test(c)), changes.join('; '));
  assert.deepEqual(syncProject('ahead', []), [], 'nothing left to push');
});

// main has a commit on GitHub and a different one on this PC.
function divergedProject(alias) {
  const p = splitProject(alias);
  const other = path.join(root, `${alias}-other`);
  git(root, 'clone', '-q', p.origin, other);
  identify(other);
  commit(other, 'theirs.txt');
  git(other, 'push', '-q', 'origin', 'main');
  commit(p.repo, 'ours.txt');
  return p;
}

test('a diverged checkout branch is left alone and reported once', () => {
  const { origin, repo } = divergedProject('split');
  const theirs = git(origin, 'rev-parse', 'main');

  syncProject('split', []);
  commit(repo, 'more.txt'); // the counts change; the message must not
  syncProject('split', []);
  assert.equal(git(origin, 'rev-parse', 'main'), theirs, 'never forced');
  const told = eventsFor('split', 'push-failed');
  assert.equal(told.length, 1);
  assert.match(told[0].msg, /main here and on GitHub have both moved/);
});

// git runs uploadpack through a shell to serve a fetch, so this is how a fetch is made to fail on purpose.
test('git failing once during a pass is retried, not reported', () => {
  const { repo } = divergedProject('blip');
  const flag = path.join(root, 'blip-fail-once').replaceAll('\\', '/');
  git(repo, 'config', 'remote.origin.uploadpack', `test -f '${flag}' && rm '${flag}' && exit 1; git-upload-pack`);
  fs.writeFileSync(flag, '');

  syncProject('blip', []);
  assert.ok(!fs.existsSync(flag), 'the first fetch did fail');
  fs.writeFileSync(flag, '');
  syncProject('blip', []);
  const told = eventsFor('blip', 'push-failed').map(e => e.msg);
  assert.equal(told.length, 1, JSON.stringify(told));
  assert.match(told[0], /have both moved/);
});

test('an outage between passes does not report the same divergence again', () => {
  const { repo } = divergedProject('outage');
  syncProject('outage', []);
  git(repo, 'config', 'remote.origin.uploadpack', 'false');
  syncProject('outage', []);
  syncProject('outage', []);
  git(repo, 'config', '--unset', 'remote.origin.uploadpack');
  syncProject('outage', []);
  const told = eventsFor('outage', 'push-failed').map(e => e.msg);
  assert.equal(told.filter(m => /have both moved/.test(m)).length, 1, JSON.stringify(told));
  assert.match(told[1], /can't reach GitHub/);
  assert.match(project.load('outage').github.problem, /have both moved/, 'the problem is still shown once GitHub is back');
});

test("a checkout branch GitHub doesn't have, or one in a pr or branch project, stays here", () => {
  const fresh = splitProject('unpublished');
  git(fresh.repo, 'checkout', '-q', '-b', 'experiment', '--track', 'origin/main');
  commit(fresh.repo, 'wip.txt');
  const main = git(fresh.origin, 'rev-parse', 'main');
  syncProject('unpublished', []);
  assert.equal(git(fresh.origin, 'branch', '--list', 'experiment'), '', 'not published');
  assert.equal(git(fresh.origin, 'rev-parse', 'main'), main, 'nor pushed to the branch it tracks');

  for (const autonomy of ['pr', 'branch']) {
    const p = splitProject(`${autonomy}only`, { autonomy });
    const before = git(p.origin, 'rev-parse', 'main');
    commit(p.repo, 'local.txt');
    syncProject(`${autonomy}only`, []);
    assert.equal(git(p.origin, 'rev-parse', 'main'), before, autonomy);
  }
});

const { origin, repo } = makeProject('work');
const hourAgo = () => new Date(Date.now() - 3600_000).toISOString();
function writeCard(meta) {
  fs.writeFileSync(cards.cardPath(meta.id), cards.serialize({ meta: { title: meta.id, repo, base: 'main', branch: `atelier/${meta.id}`, updated: hourAgo(), ...meta }, body: '' }));
}
function task(id, meta = {}) {
  const wt = path.join(root, 'wt', id);
  git(repo, 'worktree', 'add', '-q', '-b', `atelier/${id}`, wt, 'main');
  writeCard({ id, status: 'paused', worktree: wt, ...meta });
  return wt;
}
const cancel = id => {
  const r = spawnSync(process.execPath, [CLI, 'cancel', id], { encoding: 'utf8', env: process.env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test('cancelling a task commits its leftover work, and tidying keeps it as a tag', () => {
  const wt = task('cxl1');
  fs.writeFileSync(path.join(wt, 'a.txt'), 'edited\n');
  fs.writeFileSync(path.join(wt, 'new.txt'), 'only copy\n');
  fs.mkdirSync(path.join(wt, 'atelier/design/proof'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'atelier/design/proof/shot.png'), 'png');

  cancel('cxl1');
  assert.equal(git(wt, 'status', '--porcelain'), '');
  assert.equal(git(wt, 'log', '-1', '--format=%s'), 'atelier(cxl1): saved at cancel');
  assert.equal(git(wt, 'show', 'HEAD:new.txt'), 'only copy');
  assert.equal(git(wt, 'show', 'HEAD:a.txt'), 'edited');
  assert.equal(git(wt, 'ls-files', 'atelier'), '', 'screenshots stay out of git...');
  assert.ok(fs.existsSync(path.join(process.env.ATELIER_HOME, 'runs/cxl1/evidence/from-worktree/atelier/design/proof/shot.png')), '...and reach the run folder');
  assert.equal(eventsFor('cxl1', 'saved').length, 1);

  const tip = git(wt, 'rev-parse', 'HEAD');
  tidy.pass({ all: true }); // too soon: the grace period
  writeCard({ ...cards.load('cxl1').meta, updated: hourAgo() });
  assert.deepEqual(tidy.pass({ all: true }).tidied, ['cxl1']);
  assert.ok(!fs.existsSync(wt));
  assert.equal(git(origin, 'rev-parse', 'archive/cxl1'), tip);
});

test('the lead can cancel with a reason, and their leftover work is saved too', () => {
  const wt = task('cxl5');
  fs.writeFileSync(path.join(wt, 'new.txt'), 'only copy\n');
  const r = spawnSync(process.execPath, [CLI, 'cancel', 'cxl5', '--why', 'replanned'], { encoding: 'utf8', env: { ...process.env, ATELIER_ROLE: 'lead' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(cards.load('cxl5').meta.cancel_why, 'replanned');
  assert.equal(git(wt, 'show', 'HEAD:new.txt'), 'only copy');
});

test('a clean folder gets no commit', () => {
  const wt = task('cxl2');
  const head = git(wt, 'rev-parse', 'HEAD');
  cancel('cxl2');
  assert.equal(git(wt, 'rev-parse', 'HEAD'), head);
  assert.equal(eventsFor('cxl2', 'saved').length, 0);
});

test('when the work cannot be saved the cancel goes through, says so, and tidying keeps the folder', () => {
  const wt = task('cxl3');
  fs.writeFileSync(path.join(wt, 'new.txt'), 'only copy\n');
  // What a git process killed with its runner leaves behind.
  fs.writeFileSync(path.join(git(wt, 'rev-parse', '--absolute-git-dir'), 'index.lock'), '');

  assert.match(cancel('cxl3'), /couldn't save the uncommitted work/);
  assert.equal(cards.load('cxl3').meta.status, 'failed');
  assert.equal(eventsFor('cxl3', 'save-failed').length, 1);
  writeCard({ ...cards.load('cxl3').meta, updated: hourAgo() });
  const p = tidy.pass({ all: true, dryRun: true }).plans.find(p => p.m.id === 'cxl3');
  assert.match(p.skip, /uncommitted changes/, 'an untracked file alone keeps it');
  assert.ok(fs.existsSync(path.join(wt, 'new.txt')));
});

test('saving at cancel never commits off the task branch or in the main checkout', () => {
  const wt = task('cxl4');
  git(wt, 'checkout', '-q', '--detach');
  fs.writeFileSync(path.join(wt, 'new.txt'), 'x\n');
  assert.match(tidy.saveAtCancel(cards.load('cxl4').meta, path.join(root, 'run')).problem, /not atelier\/cxl4/);

  fs.writeFileSync(path.join(repo, 'owner.txt'), 'the owner\'s own\n');
  const head = git(repo, 'rev-parse', 'HEAD');
  assert.equal(tidy.saveAtCancel({ id: 'x', repo, branch: 'main', worktree: repo }, path.join(root, 'run')).saved, false);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
});
