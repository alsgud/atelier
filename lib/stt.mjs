// Speech to text for the dashboard's mic buttons, with Parakeet on this PC (lib/stt_worker.py).
// The worker starts on the first mic press (the model takes ~15 s to load and ~3 GB of memory) and
// stops after STT_IDLE_MS without use, so it costs nothing while nobody is dictating.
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

let w = null; // { proc, ready: Promise, pending: Map, next, idle, model }

function start() {
  const py = python();
  if (!py) throw new Error('Speech isn’t set up on this PC yet. Run: atelier stt setup');
  const proc = spawn(py, [WORKER], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ATELIER_STT_QUANT: config().stt?.quantization || '' } });
  const me = { proc, pending: new Map(), next: 1, idle: null, model: null };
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
      if (m.id == null) { if (m.error) fail(new Error(m.error)); continue; }
      const p = me.pending.get(m.id); if (!p) continue;
      me.pending.delete(m.id);
      m.error ? p.rej(new Error(m.error)) : p.res(m.text || '');
    }
  });
  const gone = () => {
    if (w === me) w = null;
    fail(new Error('Parakeet stopped.'));
    for (const p of me.pending.values()) p.rej(new Error('Parakeet stopped.'));
    me.pending.clear();
  };
  proc.on('exit', gone); proc.on('error', gone);
  return me;
}

function touch(me) {
  clearTimeout(me.idle);
  me.idle = setTimeout(() => { if (!me.pending.size) stop(); else touch(me); }, STT_IDLE_MS);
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

// pcm: a Buffer of 16 kHz mono little-endian int16. final: tidy stutters and changes of mind.
export async function transcribe(pcm, { final = false } = {}) {
  await warm();
  const me = w;
  const id = me.next++;
  const raw = await new Promise((res, rej) => {
    me.pending.set(id, { res, rej });
    me.proc.stdin.write(JSON.stringify({ id, pcm: pcm.toString('base64') }) + '\n');
  });
  touch(me);
  return final ? { text: tidy(raw), raw } : { text: raw };
}

export function status() { return { setup: !!python(), loaded: !!w?.model, model: w?.model || null }; }
