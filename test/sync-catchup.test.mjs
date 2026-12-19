// A task that lands while the lead saves a note must not leave this PC's copy and GitHub's split (the owner was
// asked to approve a merge each time). The runner moves the main checkout's base up after its push, and sync merges
// a diverged base when that is clean; neither ever loses uncommitted work. Real throwaway repos, bare "GitHub" remotes.
//   node --test test/sync-catchup.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-catchup-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
delete process.env.ATELIER_ROLE;
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'projects'), { recursive: true });
const { syncProject } = await import('../lib/sync.mjs');
const { mergeAndPush } = await import('../lib/runner.mjs');
const { paths, readJson, writeJson } = await import('../lib/home.mjs');
const events = await import('../lib/events.mjs');
const project = await import('../lib/project.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const identify = dir => { for (const [k, v] of [['user.email', 't@t'], ['user.name', 't'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v); };
const write = (dir, file, text) => fs.writeFileSync(path.join(dir, file), text);
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const commit = (dir, file, text = `${file}\n`) => { write(dir, file, text); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', file); };
const rev = (dir, ref = 'main') => git(dir, 'rev-parse', ref);

function makeProject(alias) {
  const origin = path.join(root, `${alias}-origin.git`), repo = path.join(root, alias);
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', '-c', 'core.autocrlf=false', origin, repo);
  identify(repo);
  commit(repo, 'a.txt');
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  project.save({ alias, autonomy: 'merge' });
  writeJson(paths.repos, { ...readJson(paths.repos, {}), [alias]: repo });
  return { origin, repo };
}
// A finished task in its own worktree, ready for the runner to land.
function task(alias, repo, file, text) {
  const wt = path.join(root, `${alias}-wt`);
  git(repo, 'worktree', 'add', '-q', '-b', `atelier/${alias}`, wt, 'main');
  commit(wt, file, text);
  return { id: alias, project: alias, repo, worktree: wt, branch: `atelier/${alias}`, base: 'main', check: 'node -e 0' };
}
// Someone else lands on GitHub.
function landElsewhere(alias, origin, file, text) {
  const other = path.join(root, `${alias}-other`);
  git(root, 'clone', '-q', '-c', 'core.autocrlf=false', origin, other);
  identify(other);
  commit(other, file, text);
  git(other, 'push', '-q', 'origin', 'main');
}
const told = alias => events.read().filter(e => e.id === alias && e.type === 'push-failed');
const land = m => { const lines = []; const [status] = mergeAndPush(m, l => lines.push(l)); assert.equal(status, 'done'); return lines.join('\n'); };

test('a landed task fast-forwards the main checkout, keeping unrelated uncommitted work', () => {
  const { origin, repo } = makeProject('landed');
  const m = task('landed', repo, 'feature.txt');
  write(repo, 'a.txt', 'the owner is editing\n');
  land(m);
  assert.equal(rev(repo), rev(origin));
  assert.equal(read(repo, 'feature.txt'), 'feature.txt\n');
  assert.equal(read(repo, 'a.txt'), 'the owner is editing\n');
  // So the lead's next note is simply ahead, and goes up.
  git(repo, 'add', 'feature.txt');
  write(repo, 'plan.md', 'note\n');
  git(repo, 'add', 'plan.md');
  git(repo, 'commit', '-q', '-m', 'note');
  syncProject('landed', []);
  assert.equal(rev(origin), rev(repo));
  assert.equal(told('landed').length, 0);
});

test('a landed task moves a base that is not checked out, without switching the checkout', () => {
  const { origin, repo } = makeProject('away');
  git(repo, 'checkout', '-q', '-b', 'side');
  const side = rev(repo, 'HEAD');
  land(task('away', repo, 'feature.txt'));
  assert.equal(rev(repo), rev(origin));
  assert.equal(git(repo, 'symbolic-ref', '--short', 'HEAD'), 'side');
  assert.equal(rev(repo, 'HEAD'), side);
});

test('a base checked out in another worktree is left alone', () => {
  const { origin, repo } = makeProject('held');
  const m = task('held', repo, 'feature.txt');
  git(repo, 'checkout', '-q', '-b', 'side');
  git(repo, 'worktree', 'add', '-q', path.join(root, 'held-main'), 'main');
  const before = rev(repo);
  assert.match(land(m), /left as it was/);
  assert.equal(rev(repo), before);
  assert.notEqual(rev(origin), before);
});

for (const [name, file, ignored] of [['edited', 'a.txt'], ['untracked', 'new.txt'], ['ignored', 'ledger.md', true]]) {
  test(`a landed task never overwrites an ${name} file in the main checkout`, () => {
    const alias = `ff-${name}`;
    const { origin, repo } = makeProject(alias);
    const m = task(alias, repo, file, 'from the task\n');
    if (ignored) write(repo, '.git/info/exclude', `${file}\n`);
    write(repo, file, 'only copy\n');
    const before = rev(repo);
    assert.match(land(m), /left as it was/);
    assert.equal(rev(repo), before);
    assert.equal(read(repo, file), 'only copy\n');
    assert.notEqual(rev(origin), before, 'the task still landed on GitHub');
  });
}

test('a base that is ahead and behind is merged and then pushed', () => {
  const { origin, repo } = makeProject('both');
  landElsewhere('both', origin, 'theirs.txt');
  commit(repo, 'ours.txt');
  write(repo, 'a.txt', 'the owner is editing\n');
  const changes = syncProject('both', []);
  assert.equal(rev(origin), rev(repo));
  assert.equal(git(origin, 'show', 'main:theirs.txt'), 'theirs.txt');
  assert.equal(git(origin, 'show', 'main:ours.txt'), 'ours.txt');
  assert.equal(git(origin, 'show', 'main:a.txt'), 'a.txt', 'uncommitted work is not committed');
  assert.equal(read(repo, 'a.txt'), 'the owner is editing\n');
  assert.ok(changes.some(c => /merged GitHub's main/.test(c)), changes.join('; '));
  assert.equal(told('both').length, 0);
});

// Each leaves the checkout and GitHub exactly as they were, and says so once however often the tick comes round.
function staysSplit(alias, { file, theirs = 'theirs\n', setup }) {
  const { origin, repo } = makeProject(alias);
  landElsewhere(alias, origin, file, theirs);
  commit(repo, 'ours.txt');
  setup(repo);
  const snapshot = () => [rev(repo), rev(origin), git(repo, 'status', '--porcelain'), read(repo, file)];
  const before = snapshot();
  syncProject(alias, []);
  assert.deepEqual(snapshot(), before);
  assert.ok(!fs.existsSync(path.join(repo, '.git/MERGE_HEAD')), 'no half-done merge');
  commit(repo, 'more.txt');
  syncProject(alias, []);
  assert.equal(told(alias).length, 1);
  assert.match(told(alias)[0].msg, /main here and on GitHub have both moved/);
  assert.equal(git(repo, 'stash', 'list'), '');
}

test('a conflict aborts cleanly and reports once', () => {
  staysSplit('conflict', { file: 'a.txt', setup: repo => commit(repo, 'a.txt', 'ours\n') });
});
test('an uncommitted change in the way stops the merge, even with autostash configured', () => {
  staysSplit('dirty', { file: 'a.txt', setup: repo => { git(repo, 'config', 'merge.autoStash', 'true'); write(repo, 'a.txt', 'half done\n'); } });
});
test('an ignored file in the way is not overwritten', () => {
  staysSplit('ledger', { file: 'ledger.md', setup: repo => { write(repo, '.git/info/exclude', 'ledger.md\n'); write(repo, 'ledger.md', 'only copy\n'); } });
});

test('an ignored file where an incoming folder would go is not deleted', () => {
  const { origin, repo } = makeProject('folder');
  const other = path.join(root, 'folder-other');
  git(root, 'clone', '-q', '-c', 'core.autocrlf=false', origin, other);
  identify(other);
  fs.mkdirSync(path.join(other, 'notes'));
  commit(other, 'notes/theirs.txt');
  git(other, 'push', '-q', 'origin', 'main');
  write(repo, '.git/info/exclude', 'notes\n');
  write(repo, 'notes', 'only copy\n');
  commit(repo, 'ours.txt');
  const before = rev(repo);
  syncProject('folder', []);
  assert.equal(read(repo, 'notes'), 'only copy\n');
  assert.equal(rev(repo), before);
  assert.equal(told('folder').length, 1);
});

test('a landed task does not delete an ignored file where its folder would go', () => {
  const { repo } = makeProject('ff-folder');
  const wt = path.join(root, 'ff-folder-wt');
  git(repo, 'worktree', 'add', '-q', '-b', 'atelier/ff-folder', wt, 'main');
  fs.mkdirSync(path.join(wt, 'notes'));
  commit(wt, 'notes/theirs.txt');
  write(repo, '.git/info/exclude', 'notes\n');
  write(repo, 'notes', 'only copy\n');
  land({ id: 'ff-folder', project: 'ff-folder', repo, worktree: wt, branch: 'atelier/ff-folder', base: 'main', check: 'node -e 0' });
  assert.equal(read(repo, 'notes'), 'only copy\n');
});

test("the owner's own unfinished merge is not aborted", () => {
  const { origin, repo } = makeProject('midmerge');
  git(repo, 'checkout', '-q', '-b', 'side');
  commit(repo, 'side.txt');
  git(repo, 'checkout', '-q', 'main');
  landElsewhere('midmerge', origin, 'theirs.txt');
  commit(repo, 'ours.txt');
  git(repo, 'merge', '-q', '--no-commit', '--no-ff', 'side');
  const head = rev(repo, 'MERGE_HEAD');
  syncProject('midmerge', []);
  assert.equal(rev(repo, 'MERGE_HEAD'), head);
  assert.equal(told('midmerge').length, 1);
});
