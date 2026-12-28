// Runs atelier/scripts/remove-test-project.ps1 for real, against a made-up home (ATELIER_HOME in a mkdtemp folder).
// Covers: the clean move, the second run, each refusal (repos.json, a card, an extra file), and -DryRun.
// The script is Windows PowerShell 5.1 and only runs on Windows; the test never reads the owner's real home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'atelier', 'scripts', 'remove-test-project.ps1');

function run(home, ...args) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args], {
    env: { ...process.env, ATELIER_HOME: home },
    encoding: 'utf8',
  });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

// A made-up home holding the greengate project as the test left it.
function makeHome({ repos = {}, card = null, extra = null } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rtp-'));
  fs.mkdirSync(path.join(home, 'board'), { recursive: true });
  fs.mkdirSync(path.join(home, 'projects'), { recursive: true });
  fs.writeFileSync(path.join(home, 'repos.json'), JSON.stringify(repos));
  fs.writeFileSync(path.join(home, 'projects', 'greengate.json'), '{"alias":"greengate"}');
  const map = path.join(home, 'projects', 'greengate', 'map');
  fs.mkdirSync(map, { recursive: true });
  for (const f of ['areas.json', 'names.json', 'state.json']) fs.writeFileSync(path.join(map, f), '{}');
  fs.writeFileSync(path.join(map, 'opened'), '');
  if (card !== null) fs.writeFileSync(path.join(home, 'board', 'ab12.md'), card);
  if (extra !== null) fs.writeFileSync(path.join(home, 'projects', 'greengate', extra), 'x');
  return home;
}

const removedDirs = home => fs.existsSync(path.join(home, 'removed')) ? fs.readdirSync(path.join(home, 'removed')) : [];

test('moves the project file and folder into removed\\greengate-<stamp>, then the second run says it is gone', () => {
  const home = makeHome();
  try {
    const r = run(home);
    assert.equal(r.code, 0, r.out);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate.json')), false);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate')), false);
    const dirs = removedDirs(home);
    assert.equal(dirs.length, 1);
    assert.match(dirs[0], /^greengate-\d{8}-\d{6}$/);
    const dest = path.join(home, 'removed', dirs[0]);
    assert.equal(fs.readFileSync(path.join(dest, 'greengate.json'), 'utf8'), '{"alias":"greengate"}');
    for (const f of ['areas.json', 'names.json', 'state.json', 'opened']) {
      assert.equal(fs.existsSync(path.join(dest, 'greengate', 'map', f)), true, f);
    }
    assert.match(r.out, /Moved .*greengate\.json to/);
    assert.match(r.out, /Moved .*projects[\\/]greengate to/);

    const again = run(home);
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /already gone/);
    assert.deepEqual(removedDirs(home), dirs, 'second run moves nothing');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('moves only the file when only the file is there, and only the folder when only the folder is there', () => {
  const onlyFile = makeHome();
  const onlyFolder = makeHome();
  try {
    fs.rmSync(path.join(onlyFile, 'projects', 'greengate'), { recursive: true, force: true });
    const a = run(onlyFile);
    assert.equal(a.code, 0, a.out);
    assert.equal(fs.existsSync(path.join(onlyFile, 'projects', 'greengate.json')), false);
    const dirA = path.join(onlyFile, 'removed', removedDirs(onlyFile)[0]);
    assert.equal(fs.existsSync(path.join(dirA, 'greengate.json')), true);
    assert.equal(fs.existsSync(path.join(dirA, 'greengate')), false);

    fs.rmSync(path.join(onlyFolder, 'projects', 'greengate.json'));
    const b = run(onlyFolder);
    assert.equal(b.code, 0, b.out);
    assert.equal(fs.existsSync(path.join(onlyFolder, 'projects', 'greengate')), false);
    const dirB = path.join(onlyFolder, 'removed', removedDirs(onlyFolder)[0]);
    assert.equal(fs.existsSync(path.join(dirB, 'greengate', 'map', 'areas.json')), true);
  } finally {
    fs.rmSync(onlyFile, { recursive: true, force: true });
    fs.rmSync(onlyFolder, { recursive: true, force: true });
  }
});

test('refuses when repos.json still names greengate, and moves nothing', () => {
  const home = makeHome({ repos: { greengate: { path: 'C:\\x' } } });
  try {
    const r = run(home);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /repos\.json/);
    assert.match(r.out, /Nothing was moved/);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate.json')), true);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate', 'map', 'opened')), true);
    assert.equal(fs.existsSync(path.join(home, 'removed')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('refuses when a card on the board has the line project: greengate', () => {
  const home = makeHome({ card: '---\ntitle: Real work\nproject: greengate\nstatus: busy\n' });
  try {
    const r = run(home);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /card on the board/);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate.json')), true);
    assert.equal(fs.existsSync(path.join(home, 'removed')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('refuses when the project folder holds a file other than the four map files, and moves nothing', () => {
  const home = makeHome({ extra: 'notes.md' });
  try {
    const r = run(home);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /notes\.md/);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate.json')), true);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate', 'notes.md')), true);
    assert.equal(fs.existsSync(path.join(home, 'removed')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('-DryRun says what would move and moves nothing; a refusal still refuses under -DryRun', () => {
  const home = makeHome();
  try {
    const r = run(home, '-DryRun');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Dry run/);
    assert.match(r.out, /Would move .*greengate\.json/);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate.json')), true);
    assert.equal(fs.existsSync(path.join(home, 'projects', 'greengate', 'map', 'state.json')), true);
    assert.equal(fs.existsSync(path.join(home, 'removed')), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  const bad = makeHome({ repos: { greengate: {} } });
  try {
    const r = run(bad, '-DryRun');
    assert.notEqual(r.code, 0, r.out);
    assert.equal(fs.existsSync(path.join(bad, 'projects', 'greengate.json')), true);
  } finally {
    fs.rmSync(bad, { recursive: true, force: true });
  }
});
