// Videos and sound in the Inbox play on iPhone (C-43): iOS asks for a file in byte ranges and won't play an mp4
// whose index is at the end without them. Checks the three signed file routes on the view port (task evidence, an
// ask's files, a round's files): ranges, bad ranges, plain GET, HEAD, the signature check, and that a connection
// closed half way closes the file. Runs a real dashboard in a throwaway ATELIER_HOME.
//   node --test test/video-ranges.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-ranges-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { paths, writeJson } = await import('../lib/home.mjs');
const project = await import('../lib/project.mjs');
const asks = await import('../lib/asks.mjs');
const checklist = await import('../lib/checklist.mjs');
const dashboard = await import('../lib/dashboard.mjs');

const ALIAS = 'ranges';
const SIZE = 1000;
const BYTES = crypto.randomBytes(SIZE);
const BIG = 32 * 1024 * 1024; // more than the sockets buffer, so an aborted download is still being read

let server, view;
// Every file the server opens to send, so a test can see it was closed again.
const opened = [];
const createReadStream = fs.createReadStream;

const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const portFree = p => new Promise(r => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); });
const freePair = async () => { for (;;) { const p = await freePort(); if (p < 65535 && await portFree(p + 1)) return p; } };

const put = (dir, name, bytes) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), bytes); };
const sig = scope => dashboard.viewSig(scope);
const ROUTES = {
  evidence: (name, s = sig('task:vid1')) => `${view}/evidence/${s}/vid1/${name}`,
  ask: (name, s = sig(`ask:${ALIAS}`)) => `${view}/ask/${s}/${ALIAS}/A-1/${name}`,
  round: (name, s = sig(`round:${ALIAS}`)) => `${view}/round/${s}/${ALIAS}/C-1/${name}`,
};
const get = async (url, range, more = {}) => {
  const r = await fetch(url, { ...more, headers: { ...(range && { range }), ...more.headers } });
  return { status: r.status, headers: r.headers, body: Buffer.from(await r.arrayBuffer()) };
};

before(async () => {
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { [ALIAS]: repo });
  project.init(ALIAS);
  for (const dir of [path.join(paths.runs, 'vid1', 'evidence'), asks.filesDir(ALIAS, 'A-1'), checklist.filesDir(ALIAS, 'C-1')]) {
    put(dir, 'clip.mp4', BYTES);
    put(dir, 'clip.webm', BYTES);
    put(dir, 'sound.wav', BYTES);
    put(dir, 'empty.mp4', Buffer.alloc(0));
    put(dir, 'long.mp4', Buffer.alloc(BIG));
    fs.mkdirSync(path.join(dir, 'folder.mp4'));
  }
  fs.createReadStream = (...a) => { const s = createReadStream(...a); opened.push(s); return s; };
  const port = await freePair();
  view = `http://127.0.0.1:${port + 1}`;
  const log = console.log; console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  await new Promise(r => server.listening ? r() : server.once('listening', r));
  console.log = log;
});

after(async () => {
  fs.createReadStream = createReadStream;
  server?.closeAllConnections?.();
  await new Promise(r => server ? server.close(r) : r());
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

for (const [route, at] of Object.entries(ROUTES)) {
  test(`${route}: a plain GET sends the whole file and says it takes ranges`, async () => {
    for (const [name, type] of [['clip.mp4', 'video/mp4'], ['clip.webm', 'video/webm'], ['sound.wav', 'audio/wav']]) {
      const r = await get(at(name));
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), type);
      assert.equal(r.headers.get('content-length'), String(SIZE));
      assert.equal(r.headers.get('accept-ranges'), 'bytes');
      assert.equal(r.headers.get('cache-control'), 'no-cache');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
      assert.ok(r.body.equals(BYTES));
    }
  });

  test(`${route}: a range gets 206 with exactly those bytes`, async () => {
    for (const [range, from, to] of [
      ['bytes=0-1', 0, 1], ['bytes=100-199', 100, 199], ['bytes=0-', 0, 999], ['bytes=600-', 600, 999],
      ['bytes=-10', 990, 999], ['bytes=-5000', 0, 999], ['bytes=990-5000', 990, 999], ['bytes=999-999', 999, 999],
    ]) {
      const r = await get(at('clip.mp4'), range);
      assert.equal(r.status, 206, range);
      assert.equal(r.headers.get('content-range'), `bytes ${from}-${to}/${SIZE}`, range);
      assert.equal(r.headers.get('content-length'), String(to - from + 1), range);
      assert.equal(r.headers.get('content-type'), 'video/mp4', range);
      assert.equal(r.headers.get('accept-ranges'), 'bytes', range);
      assert.ok(r.body.equals(BYTES.subarray(from, to + 1)), range);
    }
  });

  test(`${route}: a bad range gets 416 and no bytes`, async () => {
    for (const range of ['bytes=1000-', 'bytes=2000-3000', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=abc', 'bytes=1-2x', 'bytes=']) {
      const r = await get(at('clip.mp4'), range);
      assert.equal(r.status, 416, range);
      assert.equal(r.headers.get('content-range'), `bytes */${SIZE}`, range);
      assert.equal(r.body.length, 0, range);
    }
    const empty = await get(at('empty.mp4'), 'bytes=0-');
    assert.equal(empty.status, 416);
    assert.equal(empty.headers.get('content-range'), 'bytes */0');
  });

  test(`${route}: HEAD sends the headers and no body`, async () => {
    const r = await get(at('clip.mp4'), null, { method: 'HEAD' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), String(SIZE));
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.equal(r.body.length, 0);
    assert.equal((await get(at('nothing.mp4'), null, { method: 'HEAD' })).status, 404);
  });

  test(`${route}: a range doesn't get past the signature, and a folder is not a file`, async () => {
    for (const s of ['', 'zzzzzzzz.AAAAAAAAAAAAAAAAAAAAAA', sig('task:other')]) {
      const r = await get(at('clip.mp4', s), 'bytes=0-1');
      assert.equal(r.status, 404);
      assert.equal(r.body.toString(), 'not found');
    }
    assert.equal((await get(at('folder.mp4'))).status, 404);
  });
}

test('several ranges, another unit, or an If-Range we can\'t match get the whole file', async () => {
  for (const [range, headers] of [['bytes=0-1,5-6'], ['items=0-1'], ['bytes=0-1', { 'if-range': '"old"' }]]) {
    const r = await get(ROUTES.evidence('clip.mp4'), range, { headers });
    assert.equal(r.status, 200, range);
    assert.ok(r.body.equals(BYTES), range);
  }
});

test('an empty file is sent as an empty 200', async () => {
  const r = await get(ROUTES.evidence('empty.mp4'));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-length'), '0');
  assert.equal(r.body.length, 0);
});

test('a connection closed half way closes the file', async () => {
  for (const range of [null, 'bytes=10-']) {
    opened.length = 0;
    await new Promise((resolve, reject) => {
      const req = http.get(ROUTES.evidence('long.mp4'), { headers: range ? { range } : {} }, res => res.once('data', () => { req.destroy(); resolve(); }));
      req.on('error', reject);
    });
    assert.equal(opened.length, 1);
    for (let i = 0; i < 100 && !opened[0].closed; i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(opened[0].closed, 'the file is still open');
    assert.ok(opened[0].bytesRead < BIG, 'it read on to the end after the connection closed');
  }
});
