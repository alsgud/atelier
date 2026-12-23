// The read-only copies of the test AI models and Tuesday's artwork for the agents' account (lib/agent-shares.mjs,
// task n4ag): only the fixed list is copied, links that lead outside are not followed, a half-made copy is never used,
// an unchanged source costs no copy, and only the one project that uses a copy is pointed at it. Everything is made-up
// files in a temporary folder; nothing of the owner's is read, and nothing runs as the account.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-shares-'));
process.env.ATELIER_HOME = path.join(tmp, 'state');
process.env.ATELIER_NO_TICK = '1';
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const shares = await import('../lib/agent-shares.mjs');
const bridge = await import('../lib/bridge.mjs');
const { SHARES, publishShares, publishShare, sharedDir, sharedEnv, startShares, wouldShare, checkSource, sharesDir } = shares;

const write = (file, text = 'x') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const windows = { skip: process.platform !== 'win32' && 'Windows only' };
const files = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => path.relative(dir, path.join(d.parentPath, d.name)).replace(/\\/g, '/')).sort();

let n = 0;
// A made-up owner: two models (one with files that must be left behind) and some artwork.
function owner() {
  const at = path.join(tmp, `case${++n}`), home = path.join(at, 'user'), root = path.join(at, 'agent');
  const hub = path.join(home, '.cache', 'huggingface', 'hub');
  const parakeet = path.join(hub, 'models--istupakov--parakeet-tdt-0.6b-v3-onnx', 'snapshots', 'abc');
  for (const f of ['config.json', 'vocab.txt', 'encoder-model.int8.onnx', 'encoder-model.onnx', 'encoder-model.onnx.data', 'decoder_joint-model.onnx', 'decoder_joint-model.int8.onnx']) write(path.join(parakeet, f), f);
  write(path.join(hub, 'models--istupakov--parakeet-tdt-0.6b-v3-onnx', 'refs', 'main'), 'abc');
  write(path.join(hub, 'models--istupakov--parakeet-tdt-0.6b-v3-onnx', 'blobs', 'b1'));
  write(path.join(hub, 'models--someone--private-model', 'snapshots', 'a', 'w.bin'));
  write(path.join(home, '.cache', 'huggingface', 'token'), 'made-up-token');
  write(path.join(home, 'Documents', 'voice-assistant', 'data', 'models', 'fastembed', 'models--nomic-ai--nomic-embed-text-v1.5', 'snapshots', 'n', 'config.json'));
  write(path.join(home, 'Documents', 'voice-assistant', 'data', 'memory.db'), 'made-up memory');
  const art = path.join(home, 'Documents', 'tuesday-assets');
  write(path.join(art, 'hair', 'one.png'), 'one');
  write(path.join(art, 'two.vrm'), 'two');
  write(path.join(home, '.tuesday', 'secret'), 'made-up secret');
  write(path.join(home, '.mem0', 'secret'), 'made-up secret');
  return { home, root, hub, art, secrets: path.join(home, '.tuesday') };
}
const artwork = SHARES.find(s => s.name === 'artwork');
const where = root => path.join(sharedDir(root, 'artwork'), 'tuesday-assets');

test('the list is fixed: two shares, one project each, nothing of the owner\'s own data or sign-ins', () => {
  assert.deepEqual(SHARES.map(s => [s.name, s.project]), [['models', 'voice-assistant'], ['artwork', 'tuesday-opt-visual']]);
  const from = SHARES.flatMap(s => s.parts.map(p => p.from.join('/')));
  assert.ok(from.every(f => !/\.tuesday|\.mem0|token|credential|\.env|obsidian/i.test(f)), from.join(' '));
});

test('only the listed models and the files their tests load are copied, with the artwork', () => {
  const o = owner();
  const r = publishShares(o);
  assert.deepEqual(r.errors, []);
  assert.equal(r.published, true);
  const models = files(sharedDir(o.root, 'models')).filter(f => f !== 'published.json');
  const p = 'hf/hub/models--istupakov--parakeet-tdt-0.6b-v3-onnx';
  assert.deepEqual(models, [
    'fastembed/models--nomic-ai--nomic-embed-text-v1.5/snapshots/n/config.json',
    `${p}/refs/main`,
    ...['config.json', 'decoder_joint-model.int8.onnx', 'encoder-model.int8.onnx', 'vocab.txt'].map(f => `${p}/snapshots/abc/${f}`),
  ]);
  assert.deepEqual(files(where(o.root)), ['hair/one.png', 'two.vrm']);
  assert.doesNotMatch(files(sharesDir(o.root)).join('\n'), /secret|token|memory|private-model/);
});

test('links and junctions that lead outside a shared folder are not followed', windows, () => {
  const o = owner();
  fs.symlinkSync(o.secrets, path.join(o.art, 'way-out'), 'junction');
  let fileLinks = true;
  try {
    fs.symlinkSync(path.join(o.secrets, 'secret'), path.join(o.art, 'out.txt'), 'file');
    fs.symlinkSync(path.join(o.art, 'two.vrm'), path.join(o.art, 'in.vrm'), 'file');
  } catch { fileLinks = false; } // a file link needs Developer Mode
  publishShares(o);
  assert.deepEqual(files(where(o.root)), fileLinks ? ['hair/one.png', 'in.vrm', 'two.vrm'] : ['hair/one.png', 'two.vrm']);
  if (fileLinks) assert.equal(fs.readFileSync(path.join(where(o.root), 'in.vrm'), 'utf8'), 'two');
});

test('a shared folder that is itself a junction to somewhere else is not shared at all', windows, () => {
  const o = owner();
  fs.rmSync(o.art, { recursive: true });
  fs.symlinkSync(o.secrets, o.art, 'junction');
  assert.equal(wouldShare('tuesday-opt-visual', 'artwork', o.home), false);
  publishShares(o);
  assert.equal(sharedDir(o.root, 'artwork'), '');
});

test('unchanged costs no copy; a change makes a new version that links what stayed, and the old one goes later', () => {
  const o = owner();
  publishShares(o);
  const first = sharedDir(o.root, 'artwork');
  assert.equal(publishShares(o).published, false);
  assert.equal(sharedDir(o.root, 'artwork'), first);
  write(path.join(o.art, 'two.vrm'), 'two, changed');
  assert.equal(publishShares(o).published, true);
  const second = sharedDir(o.root, 'artwork');
  assert.notEqual(second, first);
  assert.equal(fs.statSync(path.join(second, 'tuesday-assets', 'hair', 'one.png')).nlink, 2, 'linked, not copied again');
  assert.equal(fs.readFileSync(path.join(second, 'tuesday-assets', 'two.vrm'), 'utf8'), 'two, changed');
  assert.ok(fs.existsSync(first), 'a run may still be reading the old one');
  publishShares({ ...o, graceMs: 0 });
  assert.ok(!fs.existsSync(first));
  assert.deepEqual(files(where(o.root)), ['hair/one.png', 'two.vrm']);
});

test('an interrupted copy is never used: the one before stays, and the leftovers are cleared', t => {
  const o = owner();
  publishShares(o);
  const first = sharedDir(o.root, 'artwork');
  write(path.join(o.art, 'zz-three.png'), 'three');
  const copy = fs.copyFileSync;
  t.mock.method(fs, 'copyFileSync', (a, b) => { if (String(a).endsWith('zz-three.png')) throw new Error('the disk went away'); return copy(a, b); });
  assert.throws(() => publishShare(artwork, o), /disk went away/);
  t.mock.restoreAll();
  assert.equal(sharedDir(o.root, 'artwork'), first);
  // What a killed process leaves: a .tmp folder, and a pointer or folder with no stamp.
  const base = path.join(sharesDir(o.root), 'artwork');
  write(path.join(base, '.0123456789abcdef.1.tmp', 'tuesday-assets', 'half'), 'ha');
  write(path.join(base, 'fedcba9876543210', 'tuesday-assets', 'half'), 'ha');
  fs.writeFileSync(path.join(base, 'current.json'), JSON.stringify({ id: 'fedcba9876543210' }));
  assert.equal(sharedDir(o.root, 'artwork'), '');
  assert.deepEqual(sharedEnv(o.root, 'tuesday-opt-visual'), {});
  publishShares(o);
  assert.ok(!fs.existsSync(path.join(base, '.0123456789abcdef.1.tmp')));
  assert.deepEqual(files(where(o.root)), ['hair/one.png', 'two.vrm', 'zz-three.png']);
});

test('not enough disk room, or models over the agreed size, copies nothing and says why', () => {
  const o = owner();
  const r = publishShares({ ...o, free: () => 1000 });
  assert.equal(r.published, false);
  assert.match(r.errors.join(' '), /isn't room.*artwork/);
  assert.equal(sharedDir(o.root, 'artwork'), '');
  assert.deepEqual(files(sharesDir(o.root)), ['state.json']);
  const models = SHARES.find(s => s.name === 'models');
  assert.equal(models.limit, 4e9);
  assert.throws(() => publishShare({ ...models, limit: 3 }, o), /over the .* agreed/);
});

test('a trial or test Atelier copies nothing from the owner\'s real folder', () => {
  const real = os.userInfo().homedir;
  assert.throws(() => checkSource(real, path.join(tmp, 'state'), real), /copies nothing of yours/);
  checkSource(real, path.join(real, '.atelier'), real);
  checkSource(path.join(tmp, 'user'), path.join(tmp, 'state'), real);
  assert.equal(startShares({ root: path.join(tmp, 'agent'), home: real, force: true, start: () => assert.fail('started') }), false);
  assert.throws(() => publishShares({ root: bridge.AGENT_ROOT, home: path.join(tmp, 'user') }), /leaves .*atelier-agent alone/);
});

test('the scheduler only starts a process: not without something to share, not twice in a few minutes, not beside another', () => {
  const o = owner();
  const started = [];
  const start = (exe, args, opts) => { started.push({ args, opts }); return { unref() {} }; };
  assert.equal(startShares({ root: o.root, home: path.join(tmp, 'nobody'), start }), false);
  assert.equal(startShares({ ...o, start }), true);
  assert.deepEqual(started[0].args.slice(1), [o.root, o.home]);
  assert.equal(started[0].opts.detached, true);
  publishShares(o); // what that process does
  assert.equal(startShares({ ...o, start }), false, 'looked a moment ago');
  assert.equal(startShares({ ...o, start, force: true }), true);
  write(path.join(sharesDir(o.root), 'copying.lock'), String(process.pid));
  assert.equal(startShares({ ...o, start, force: true }), false);
  assert.equal(publishShares(o), null);
});

test('the started process makes the copies', async () => {
  const o = owner();
  assert.equal(startShares(o), true);
  const until = Date.now() + 60_000;
  while (!fs.existsSync(shares.stateFile(o.root)) || shares.copying(o.root)) {
    assert.ok(Date.now() < until, 'no copy after a minute');
    await new Promise(r => setTimeout(r, 100));
  }
  assert.deepEqual(files(where(o.root)), ['hair/one.png', 'two.vrm']);
});

test('only the project that uses a copy is pointed at it, only as the agent account, and never given the Obsidian key', () => {
  const o = owner();
  publishShares(o);
  const env = (project, account = 'atelier-agent') => bridge.agentEnv({ ATELIER_PROJECT: project, OBSIDIAN_API_KEY: 'made-up', HF_HOME: 'C:/somewhere/else' }, { root: o.root, account });
  const models = sharedDir(o.root, 'models');
  const voice = env('voice-assistant');
  assert.equal(voice.HF_HOME, path.join(models, 'hf'));
  assert.equal(voice.HF_HUB_OFFLINE, '1');
  assert.equal(voice.EMBED_CACHE_DIR, path.join(models, 'fastembed'));
  assert.equal(voice.TUESDAY_ASSETS, undefined);
  assert.equal(voice.OBSIDIAN_API_KEY, undefined);
  const visual = env('tuesday-opt-visual');
  assert.equal(visual.TUESDAY_ASSETS, where(o.root));
  assert.equal(visual.SHIBAHU_WORK, path.join(where(o.root), 'shibahu-work'));
  assert.equal(visual.HF_HOME, 'C:/somewhere/else', 'another project keeps its own setting');
  assert.equal(env('atelier-ui').TUESDAY_ASSETS, undefined);
  const asOwner = env('voice-assistant', '');
  assert.equal(asOwner.HF_HOME, 'C:/somewhere/else');
  assert.equal(asOwner.OBSIDIAN_API_KEY, 'made-up', 'runs as the owner are as they were');
});

// Through the real callers, not agentEnv with ATELIER_PROJECT passed by hand: that test stayed green while every
// check ran without the copies (n4ag review). Only the start of the bridge is stood in for, to read what it is sent.
test('the done-check, criteria and holdout runs are pointed at the project\'s copies, as the account only', windows, async t => {
  const { runCheck } = await import('../lib/runner.mjs');
  const decisions = await import('../lib/decisions.mjs');
  const project = await import('../lib/project.mjs');
  const { paths, writeJson } = await import('../lib/home.mjs');
  const o = owner();
  publishShares(o);
  const sent = [];
  const spawnSync = childProcess.spawnSync;
  t.mock.method(childProcess, 'spawnSync', (exe, args, opts) => {
    if (!/powershell/i.test(exe)) return spawnSync(exe, args, opts);
    sent.push(JSON.parse(opts.input.split('\n')[0]).env);
    return { status: 0, stdout: '', stderr: '' };
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); writeJson(paths.config, {}); });

  for (const alias of ['voice-assistant', 'tuesday-opt-visual']) project.save({ alias, runEnv: { MADE_UP_SETTING: alias } });
  writeJson(paths.config, { agentAccount: 'atelier-agent-test-nobody', agentRoot: o.root });
  const wt = path.join(o.root, 'wt');
  fs.mkdirSync(wt);
  decisions.saveCriteria('voice-assistant', { criteria: [{ id: 'AC-1', kind: 'test', verify: 'made-up', status: 'approved' }] });
  write(path.join(decisions.holdoutDir('voice-assistant'), 'holdout.json'), JSON.stringify({ command: 'made-up' }));

  runCheck('made-up', wt, 1, { project: 'voice-assistant' });
  runCheck('made-up', wt, 1, { project: 'tuesday-opt-visual' });
  decisions.verify('voice-assistant', wt, ['AC-1'], { timeoutMin: 1 });
  assert.equal(sent.length, 4, 'done-check twice, a criterion and the holdout');
  const [voice, visual, criterion, holdout] = sent;
  for (const env of [voice, criterion, holdout]) {
    assert.equal(env.HF_HOME, path.join(sharedDir(o.root, 'models'), 'hf'));
    assert.equal(env.EMBED_CACHE_DIR, path.join(sharedDir(o.root, 'models'), 'fastembed'));
    assert.equal(env.MADE_UP_SETTING, 'voice-assistant');
  }
  assert.equal(visual.TUESDAY_ASSETS, where(o.root));
  assert.equal(visual.HF_HOME, undefined);
  // Atelier's own suite and lib/guard.mjs read these, so a check still carries neither.
  for (const env of sent) assert.deepEqual([env.ATELIER_PROJECT, env.ATELIER_AGENT], [undefined, undefined]);
});
