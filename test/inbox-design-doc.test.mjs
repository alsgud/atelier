// A design up for approval carries its text into the Inbox when it has no pictures (audit F-37); a picture-led
// design stays picture-led (review.doc empty). Covers the gate review object built in lib/inbox.mjs queue().
// Throwaway ATELIER_HOME and git repo; nothing starts an agent.
//   node --test test/inbox-design-doc.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-inbox-design-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 'Inbox test';
for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 'test@example.invalid';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const cards = await import('../lib/card.mjs');
const gitx = await import('../lib/git.mjs');
const inbox = await import('../lib/inbox.mjs');

const ALIAS = 'dsgnp';
const repo = path.join(root, 'repo');
const commit = (msg, rel, data) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), data); gitx.must(repo, 'add', '--', rel); gitx.must(repo, 'commit', '-q', '-m', msg); };
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const gateDoc = () => inbox.queue().find(x => x.kind === 'gate' && x.review)?.review;

test('a design with no pictures shows its text; with pictures it stays empty', () => {
  fs.mkdirSync(repo, { recursive: true });
  gitx.must(repo, 'init', '-q', '-b', 'main');
  commit('brief', 'atelier/BRIEF.md', '# Brief\n');
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  const p = project.init(ALIAS);
  p.gates.design = { status: 'requested', at: new Date().toISOString(), summary: 'The design is ready for your OK.' };
  project.save(p);
  gitx.must(repo, 'checkout', '-q', '-b', 'atelier/dz1');
  commit('design', 'atelier/DESIGN.md', '# Design\nWords only.\n');
  gitx.must(repo, 'checkout', '-q', 'main');
  cards.save({ meta: { id: 'dz1', title: 'Design', status: 'review', project: ALIAS, repo, role: 'designer', phase: 'design', branch: 'atelier/dz1', iterations: '3' }, body: 'Brief.' });

  let r = gateDoc();
  assert.equal(r.imageCount, 0);
  assert.equal(r.doc, '# Design\nWords only.\n');

  gitx.must(repo, 'checkout', '-q', 'atelier/dz1');
  commit('picture', 'atelier/design/screens/home-1440.png', 'not really a png');
  gitx.must(repo, 'checkout', '-q', 'main');
  r = gateDoc();
  assert.ok(r.imageCount > 0);
  assert.equal(r.doc, '');
});
