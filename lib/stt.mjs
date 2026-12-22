// Speech to text for the dashboard's mic buttons, with Parakeet on this PC (lib/stt_worker.py).
// The worker starts when a text box with a mic is used and stops after STT_IDLE_MS without use, so it costs
// nothing while nobody is dictating. Owner, 23 Dec 2026: "very, very slow and delayed". Measured: the full-size
// model took 64-139 s to load on a busy PC, so the worker takes the int8 one when it is in the cache
// (config.stt.quantization: "none" for full size). One piece is with the worker at a time and the rest wait
// here, so the words you stopped on go ahead of the running guesses instead of queueing behind them.
// Python: config.stt.python, else ~/.atelier/stt/.venv (made by `atelier stt setup`).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { HOME, PKG, config } from './home.mjs';
import { tidy } from './speech-tidy.mjs';

const STT_IDLE_MS = 15 * 60_000;
const WORKER = path.join(PKG, 'lib', 'stt_worker.py');
export const VENV = path.join(HOME, 'stt', '.venv');

export function python() {
  const set = config().stt?.python;
  if (set) return set;
  const p = process.platform === 'win32' ? path.join(VENV, 'Scripts', 'python.exe') : path.join(VENV, 'bin', 'python');
  return fs.existsSync(p) ? p : null;
}

let w = null; // { proc, ready: Promise, queue: [], active: piece|null, idle, model }

let launch = (py, env) => spawn(py, [WORKER], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env });
// Tests put a stand-in worker here: no Python or model needed to check the queue.
export function useWorker(fn) { launch = fn; }

// The next waiting piece goes to the worker, which takes one at a time.
function pump(me) {
  if (me.active || !me.queue.length) return;
  me.active = me.queue.shift();
  me.proc.stdin.write(JSON.stringify({ id: me.active.id, pcm: me.active.pcm.toString('base64') }) + '\n');
}

function start() {
  const py = python();
  if (!py) throw new Error('Speech isn’t set up on this PC yet. Run: atelier stt setup');
  const proc = launch(py, { ...process.env, ATELIER_STT_QUANT: config().stt?.quantization || '' });
  const me = { proc, queue: [], active: null, next: 1, idle: null, model: null };
  let buf = '', ready, fail;
  me.ready = new Promise((res, rej) => { ready = res; fail = rej; });
  me.ready.catch(() => {});
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.ready) { me.model = m.model; ready(); continue; }
      if (m.detail) console.error(`Speech: ${m.detail}`);
      if (m.id == null) { if (m.error) fail(new Error(m.error)); continue; }
      const p = me.active; if (p?.id !== m.id) continue;
      me.active = null;
      m.error ? p.rej(new Error(m.error)) : p.res(m.text || '');
      pump(me);
    }
  });
  const gone = () => {
    if (w === me) w = null;
    const err = new Error('Speech on your PC stopped. Press the mic again.');
    fail(err);
    for (const p of [me.active, ...me.queue]) p?.rej(err);
    me.active = null; me.queue = [];
  };
  proc.on('exit', gone); proc.on('error', gone);
  proc.stdin.on?.('error', () => {}); // a write to a worker that just died: 'exit' reports it
  return me;
}

function touch(me) {
  clearTimeout(me.idle);
  me.idle = setTimeout(() => { if (!me.active && !me.queue.length) stop(); else touch(me); }, STT_IDLE_MS);
  me.idle.unref?.();
}

export function stop() { if (w) { const p = w.proc; w = null; try { p.kill(); } catch { /* gone */ } } }

// Load the model now (the mic was pressed): resolves once Parakeet can listen.
export async function warm() {
  if (!w) w = start();
  touch(w);
  await w.ready;
  return { model: w.model };
}

// A final piece the page cut at a breath may arrive with the words already heard of its sentence in front of the
// sound (dashboard/app.js, Mic): "ATLB", their length in bytes (uint32), the words padded to an even length.
function unpack(body) {
  if (body.length < 8 || body.toString('latin1', 0, 4) !== 'ATLB') return { before: '', pcm: body };
  const n = body.readUInt32LE(4);
  return { before: body.toString('utf8', 8, 8 + n), pcm: body.subarray(8 + n + (n & 1)) };
}

// body: a Buffer of 16 kHz mono little-endian int16. final: tidy stutters and changes of mind, together with any
// words that came with it, so a correction reaches back. text then covers both; raw is this piece alone.
export async function transcribe(body, { final = false } = {}) {
  const { before, pcm } = unpack(body);
  await warm();
  const me = w;
  if (!me) throw new Error('Speech on your PC stopped. Press the mic again.');
  // A guess that hasn't started is out of date as soon as anything newer arrives: answer it empty.
  me.queue = me.queue.filter(p => p.final || (p.res(''), false));
  const raw = await new Promise((res, rej) => {
    me.queue.push({ id: me.next++, pcm, final, res, rej });
    pump(me);
  });
  touch(me);
  return final ? { text: tidy(before ? `${before} ${raw}` : raw), raw } : { text: raw };
}

export function status() { return { setup: !!python(), loaded: !!w?.model, model: w?.model || null }; }
