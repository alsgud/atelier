// Dictation keeps up (owner, 23 Dec 2026: "very, very slow and delayed"). Covers lib/stt.mjs's queue with a
// stand-in worker (final pieces go first, out-of-date guesses are dropped, a dead worker is said so) and the
// dashboard's Mic block run against a tiny fake page: the box says when speech is loading or has failed, long
// talk is cut at a breath without stopping a "no wait, …" from reaching back over the cut, and a focused box
// loads the model early. No Python, model or browser needed.
//   node --test test/stt.test.mjs
import { test, after } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-stt-'));
process.env.ATELIER_HOME = root;
process.env.ATELIER_NO_TICK = '1';
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ stt: { python: 'stand-in' } }));
const stt = await import('../lib/stt.mjs');
after(() => { stt.stop(); fs.rmSync(root, { recursive: true, force: true }); });

const tick = () => new Promise(r => setImmediate(r));
// A worker that answers only when the test says so.
function standIn() {
  const worker = { sent: [], env: null };
  stt.useWorker((py, env) => {
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stdin = { write: l => worker.sent.push(JSON.parse(l)), on() {} };
    proc.kill = () => proc.emit('exit');
    worker.env = env; worker.proc = proc;
    worker.say = m => proc.stdout.write(JSON.stringify(m) + '\n');
    setImmediate(() => worker.say({ ready: true, model: 'stand-in' }));
    return proc;
  });
  worker.answer = async text => { worker.say({ id: worker.sent.at(-1).id, text }); await tick(); };
  return worker;
}
const piece = n => Buffer.alloc(3200, n);
const audio = s => Buffer.from(s.pcm, 'base64')[0];
// What the page's Mic sends for a piece that carries on a sentence.
function packed(words, pcm) {
  const text = Buffer.from(words), head = Buffer.alloc(8);
  head.write('ATLB'); head.writeUInt32LE(text.length, 4);
  return Buffer.concat([head, text, Buffer.alloc(text.length & 1), pcm]);
}

test('the final piece goes ahead of guesses, and an out-of-date guess is dropped', async () => {
  stt.stop();
  const w = standIn();
  const first = stt.transcribe(piece(1));
  await tick(); await tick();
  assert.equal(w.sent.length, 1, 'one piece at a time is with the worker');
  const old = stt.transcribe(piece(2));
  await tick();
  const final = stt.transcribe(piece(3), { final: true });
  const late = stt.transcribe(piece(4));
  assert.deepEqual(await old, { text: '' }, 'the waiting guess is answered empty, not run');
  await tick();
  await w.answer('one');
  assert.equal(audio(w.sent[1]), 3, 'the final is next');
  await w.answer('um, three three');
  await w.answer('four');
  assert.deepEqual(await first, { text: 'one' });
  assert.equal((await final).raw, 'um, three three');
  assert.deepEqual(await late, { text: 'four' });
  assert.deepEqual(w.sent.map(audio), [1, 3, 4]);
});

test('final pieces are never dropped', async () => {
  stt.stop();
  const w = standIn();
  const all = [1, 2, 3].map(n => stt.transcribe(piece(n), { final: true }));
  await tick(); await tick();
  for (const text of ['A.', 'B.', 'C.']) await w.answer(text);
  assert.deepEqual((await Promise.all(all)).map(r => r.text), ['A.', 'B.', 'C.']);
});

test('a final piece is tidied together with the sentence it carries on', async () => {
  stt.stop();
  const w = standIn();
  const got = stt.transcribe(packed('Then send the report to John.', piece(1)), { final: true });
  await tick(); await tick();
  assert.equal(w.sent[0].pcm, piece(1).toString('base64'), 'the worker gets the sound alone');
  await w.answer('No wait, send it to Sarah.');
  assert.deepEqual(await got, { text: 'Then send it to Sarah.', raw: 'No wait, send it to Sarah.' });
});

test('a worker that dies fails what was waiting, in plain words, and the next press starts another', async () => {
  stt.stop();
  const w = standIn();
  const a = stt.transcribe(piece(1), { final: true }), b = stt.transcribe(piece(2), { final: true });
  const both = Promise.all([assert.rejects(a, /Press the mic again/), assert.rejects(b, /Press the mic again/)]);
  await tick(); await tick();
  w.proc.emit('exit');
  await both;
  const again = standIn();
  assert.deepEqual(await stt.warm(), { model: 'stand-in' });
  assert.equal(again.env.ATELIER_STT_QUANT, '', 'unset: the worker picks int8 if it is cached');
});

// The real worker script, with stand-ins for numpy and the model that only count samples: any Python will do.
test('the worker puts quiet in front of each piece, tries again when it hears nothing, and skips a click', t => {
  const py = ['python', 'python3'].find(p => spawnSync(p, ['-c', ''], { windowsHide: true }).status === 0);
  if (!py) return t.skip('no Python on this PC');
  const stubs = fs.mkdtempSync(path.join(root, 'stubs-'));
  fs.writeFileSync(path.join(stubs, 'numpy.py'), [
    'float32 = None',
    'class A(list):',
    '    size = property(len)',
    '    def astype(self, t): return self',
    '    def __truediv__(self, n): return self',
    'def frombuffer(b, dtype): return A([1] * (len(b) // 2))',
    'def zeros(n, dtype): return A([0] * n)',
    'def concatenate(parts): return A(x for p in parts for x in p)',
  ].join('\n'));
  fs.writeFileSync(path.join(stubs, 'onnxruntime.py'), 'class SessionOptions: pass\n');
  fs.writeFileSync(path.join(stubs, 'onnx_asr.py'), [
    'class M:',
    '    def recognize(self, x, sample_rate):',
    // Like int8 on some clear speech: a 5000-sample piece with nothing after it is heard as nothing.
    '        if 1 in x and len(x) - x.index(1) == 5000: return ""',
    '        return "%d %d" % (len(x), x.index(1) if 1 in x else -1)',
    'def load_model(*a, **k): return M()',
  ].join('\n'));
  const asked = [[1, 8000], [2, 100], [3, 10000]].map(([id, bytes]) => ({ id, pcm: Buffer.alloc(bytes).toString('base64') }));
  const r = spawnSync(py, [fileURLToPath(new URL('../lib/stt_worker.py', import.meta.url))], {
    input: asked.map(a => JSON.stringify(a) + '\n').join(''), encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONPATH: stubs },
  });
  assert.deepEqual(r.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l)).slice(1), [{ id: 1, text: '20000 16000' }, { id: 2, text: '' }, { id: 3, text: '21000 8000' }], r.stderr);
});

test('a model that won’t load is said in plain words, with the reason kept for the console', t => {
  const py = ['python', 'python3'].find(p => spawnSync(p, ['-c', ''], { windowsHide: true }).status === 0);
  if (!py) return t.skip('no Python on this PC');
  const stubs = fs.mkdtempSync(path.join(root, 'stubs-'));
  fs.writeFileSync(path.join(stubs, 'numpy.py'), 'float32 = None\n');
  fs.writeFileSync(path.join(stubs, 'onnxruntime.py'), 'class SessionOptions: pass\n');
  fs.writeFileSync(path.join(stubs, 'onnx_asr.py'), 'def load_model(*a, **k): raise OSError("no cached snapshot, set HF_HUB_OFFLINE=0")\n');
  const r = spawnSync(py, [fileURLToPath(new URL('../lib/stt_worker.py', import.meta.url))], {
    input: '', encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONPATH: stubs },
  });
  const said = JSON.parse(r.stdout.trim());
  assert.equal(said.error, 'Speech couldn’t load on your PC. To see why, run “atelier stt setup” there.', r.stderr);
  assert.match(said.detail, /no cached snapshot/);
});

// ---------- the Mic block of dashboard/app.js ----------
const app = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const from = app.indexOf('const Mic = (() => {');
const block = app.slice(from, app.indexOf('\n})();', from) + 6);

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.parentElement = null; this.dataset = {}; this.style = { setProperty() {} }; this.value = ''; this.placeholder = ''; this.textContent = ''; this.isConnected = true; this.names = new Set(); this.on = {}; }
  set className(v) { this.names = new Set(v.split(' ')); }
  get classList() { const n = this.names; return { add: c => n.add(c), contains: c => n.has(c), toggle: (c, v) => v ? n.add(c) : n.delete(c) }; }
  get nextElementSibling() { const k = this.parentElement?.kids; return k?.[k.indexOf(this) + 1] || null; }
  after(el) { const k = this.parentElement.kids; el.parentElement = this.parentElement; k.splice(k.indexOf(this) + 1, 0, el); }
  remove() { const k = this.parentElement.kids; k.splice(k.indexOf(this), 1); }
  matches(s) { return this.tag === 'textarea' && s === 'textarea[data-mic]' && !!this.dataset.mic; }
  setAttribute() {} getAttribute() { return ''; } setSelectionRange() {} setRangeText(t) { this.value += t; } dispatchEvent() {} focus() {}
  addEventListener(type, f) { this.on[type] = f; }
}

// routes: query -> what the PC answers ('' = a guess, '?final', '?warm'). A function may return a promise.
function page(routes, { used = false } = {}) {
  const host = new El('div'), ta = new El('textarea'), seen = { calls: [], toasts: [], timers: [], doc: {} };
  ta.parentElement = host; host.kids.push(ta);
  let now = 1000, proc;
  const store = new Map(used ? [['atelier.mic', '1']] : []);
  const ctx = {
    document: {
      querySelectorAll: () => ta.dataset.mic ? [] : [ta], getElementById: () => null, createElement: t => new El(t), body: host, activeElement: null,
      addEventListener: (t, f) => { seen.doc[t] = f; }, execCommand: () => false,
    },
    window: {
      isSecureContext: true,
      AudioContext: class { sampleRate = 16000; createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { return proc = { connect() {}, disconnect() {} }; } close() { return Promise.resolve(); } },
    },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    TextEncoder,
    fetch: async (url, o) => {
      const q = url.slice('/api/stt'.length);
      seen.calls.push(q);
      const body = await (typeof routes[q] === 'function' ? routes[q](o.body) : routes[q]);
      return { ok: !body.error, status: body.error ? 503 : 200, json: async () => body };
    },
    toast: m => seen.toasts.push(m), I: () => '', performance: { now: () => now },
    matchMedia: () => ({ matches: true }), MutationObserver: class { observe() {} }, addEventListener() {},
    setTimeout: (f, ms) => { seen.timers.push({ f, ms }); return 0; }, queueMicrotask, Event: class {},
  };
  vm.runInNewContext(`${block}\nglobalThis.Mic = Mic;`, ctx);
  const button = ta.nextElementSibling;
  return {
    ta, seen, store,
    note: () => host.kids.find(k => k.names.has('mic-note'))?.textContent || '',
    async press() { button.on.click({ preventDefault() {}, stopPropagation() {} }); await tick(); await tick(); },
    // Feeds the mic 0.1 s at a time: loud is speech, quiet is a pause.
    async hear(seconds, loud) {
      for (let i = 0; i < Math.round(seconds * 10); i++) {
        now += 100;
        const x = new Float32Array(1600).fill(loud ? 0.3 : 0);
        proc.onaudioprocess({ inputBuffer: { getChannelData: () => x } });
        await tick();
      }
    },
    async slowTimers() { for (const t of seen.timers.splice(0)) t.f(); await tick(); },
    focus() { seen.doc.focusin({ target: ta }); },
  };
}
const fine = { '?warm': { model: 'm' }, '': { text: 'hello' }, '?final': { text: 'Hello.' } };

test('while the model loads the box says so, and stops saying it once ready', async () => {
  let ready;
  const p = page({ ...fine, '?warm': () => new Promise(r => { ready = r; }) });
  await p.press();
  assert.equal(p.note(), '', 'no flash before we know it is slow');
  await p.slowTimers();
  assert.match(p.note(), /Still loading speech on your PC\. Keep talking/);
  ready({ model: 'm' }); await tick(); await tick();
  assert.equal(p.note(), '');
});

test('a failed guess is said under the box, not swallowed, and clears when the next one works', async () => {
  let broken = true;
  const p = page({ ...fine, '': () => broken ? { error: 'Parakeet could not read that.' } : { text: 'hello' } });
  await p.press();
  await p.hear(1, true);
  assert.equal(p.note(), 'Parakeet could not read that.');
  broken = false;
  await p.hear(1, true);
  assert.equal(p.note(), '');
  assert.equal(p.ta.value, 'hello');
});

test('a load that fails is said in the PC’s own words', async () => {
  const p = page({ '?warm': { error: 'Speech isn’t set up on this PC yet. Run: atelier stt setup' } });
  await p.press();
  assert.deepEqual(p.seen.toasts, ['Speech isn’t set up on this PC yet. Run: atelier stt setup']);
});

test('a short pause ends a long piece but not a short one', async () => {
  const p = page(fine);
  const finals = () => p.seen.calls.filter(c => c === '?final').length;
  await p.press();
  await p.hear(3, true); await p.hear(0.4, false); await p.hear(1, true);
  assert.equal(finals(), 0, 'a breath early on keeps the sentence together');
  await p.hear(5, true); await p.hear(0.4, false);
  assert.equal(finals(), 1, 'after 8 s a breath is enough');
});

test('talk with no pause at all is still cut, at 15 s', async () => {
  const p = page(fine);
  await p.press();
  await p.hear(14.5, true);
  assert.ok(!p.seen.calls.includes('?final'));
  await p.hear(1, true);
  assert.ok(p.seen.calls.includes('?final'));
});

// The page and lib/stt.mjs together: the stand-in worker "hears" the next of `heard` for each final piece.
async function dictate(heard, talk) {
  stt.stop();
  const w = standIn();
  const p = page({
    ...fine,
    '?final': async body => {
      const got = stt.transcribe(Buffer.from(body), { final: true });
      await tick(); await tick();
      await w.answer(heard.shift());
      return got;
    },
  });
  await p.press();
  await talk(p);
  await p.press();
  for (let i = 0; i < 10; i++) await tick();
  return p.ta.value;
}

test('a change of mind after a breath still replaces what it corrects', async () => {
  const text = await dictate(['Fix the menu. Then send the report to John.', 'No wait, send it to Sarah.'], async p => {
    await p.hear(8.5, true); await p.hear(0.4, false); await p.hear(1.5, true);
  });
  assert.equal(text, 'Fix the menu. Then send it to Sarah.');
});

test('a sentence cut twice is still one sentence, and capitals are not added where it was cut', async () => {
  const text = await dictate(['make the header', 'red and', 'the footer blue.'], async p => {
    await p.hear(15.2, true); await p.hear(15.2, true); await p.hear(1, true);
  });
  assert.equal(text, 'Make the header red and the footer blue.');
});

test('a real pause ends what a correction can reach', async () => {
  const text = await dictate(['Send the report to John.', 'No wait, send it to Sarah.'], async p => {
    await p.hear(8.5, true); await p.hear(1.2, false); await p.hear(1.5, true);
  });
  assert.equal(text, 'Send the report to John. Send it to Sarah.');
});

test('a focused box loads the model early, only on a device that has dictated before', async () => {
  const fresh = page(fine);
  fresh.focus(); await tick();
  assert.deepEqual(fresh.seen.calls, []);
  await fresh.press();
  assert.equal(fresh.store.get('atelier.mic'), '1');
  const again = page(fine, { used: true });
  again.focus(); again.focus(); await tick();
  assert.deepEqual(again.seen.calls, ['?warm'], 'once, not on every focus');
});
