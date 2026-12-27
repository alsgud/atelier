// Atelier's own rolling 5-hour meter, for plans where Claude doesn't report a 5-hour window (Ultra reports only
// the week). It adds up the API-equivalent cost of every Claude Code message on this PC in the last 5 hours —
// agents, leads and the owner's own sessions, as the plan's window counted them — and turns it into the same
// shape as Claude's window: { used_percentage, resets_at, measured }, where 100% is config.pace.fiveHourWindow
// dollars. On the Max plan a full 5-hour window came to about $125 this way (median of 39 windows, Dec 2026);
// Ultra is twice that.
//
// Transcripts are read incrementally (only bytes added since the last look), and the per-message costs of the
// last 5 hours are kept in ~/.atelier/meter.json, so a check costs a directory walk and a few appended lines.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOME, config, readJson } from './home.mjs';
import * as usage from './usage.mjs';

// Where ended leads' transcripts are moved to (lib/lead-chats.mjs). Named here because their spend still counts.
export const LEAD_CHATS = path.join(HOME, 'lead-chats');
const WINDOW_MS = 5 * 3600e3;
const FILE = path.join(HOME, 'meter.json');
const ROOT = () => process.env.ATELIER_CLAUDE_PROJECTS || path.join(os.homedir(), '.claude', 'projects');

// tokens × the $/token this PC's runs are charged for that model; an unknown model is priced at the dearest
// known rate, so the meter errs towards holding work rather than overspending.
function pricer() {
  // With no finished runs yet, a Sonnet run's blended rate (about $0.43 per million tokens, mostly cache reads).
  const rates = usage.modelRates(), top = Math.max(0, ...Object.values(rates)) || 4.3e-7;
  return (model, u) => {
    const g = k => Number(u[k]) || 0;
    // Fable and Mythos list at twice Opus per token, so before their first finished run they count double.
    const guess = /fable|mythos/i.test(String(model)) ? top * 2 : top;
    return (g('input_tokens') + g('output_tokens') + g('cache_read_input_tokens') + g('cache_creation_input_tokens')) * (rates[model] || guess);
  };
}

function* transcripts(dir, since) {
  let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) yield* transcripts(p, since);
    else if (d.name.endsWith('.jsonl')) { let st; try { st = fs.statSync(p); } catch { continue; } if (st.mtimeMs >= since) yield [p, st.size]; }
  }
}

// Every message's [time, cost] in the last 5 hours, newest data read from disk.
export function recent(now = Date.now()) {
  const since = now - WINDOW_MS;
  const db = readJson(FILE, null) || { files: {} };
  const price = pricer();
  const seen = new Set();
  // Ended leads' transcripts are moved out of Claude's folder (lib/lead-chats.mjs); their spend still happened.
  for (const [p, size] of [...transcripts(ROOT(), since), ...transcripts(LEAD_CHATS, since)]) {
    seen.add(p);
    const f = db.files[p] && db.files[p].offset <= size ? db.files[p] : { offset: 0, msgs: {} };
    if (size > f.offset) {
      const fd = fs.openSync(p, 'r');
      try {
        const buf = Buffer.alloc(size - f.offset);
        fs.readSync(fd, buf, 0, buf.length, f.offset);
        const text = buf.toString('utf8'), end = text.lastIndexOf('\n');
        if (end >= 0) {
          for (const line of text.slice(0, end).split('\n')) {
            if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
            let e; try { e = JSON.parse(line); } catch { continue; }
            if (e.type !== 'assistant' || !e.message?.usage || !e.timestamp) continue;
            const t = Date.parse(e.timestamp);
            if (t < since) continue;
            // One reply can be written as several lines with the same message id: count it once.
            f.msgs[e.message.id || e.uuid] = [t, price(e.message.model, e.message.usage)];
          }
          f.offset += Buffer.byteLength(text.slice(0, end + 1));
        }
      } finally { fs.closeSync(fd); }
    }
    for (const [k, [t]] of Object.entries(f.msgs)) if (t < since) delete f.msgs[k];
    db.files[p] = f;
  }
  for (const p of Object.keys(db.files)) if (!seen.has(p)) delete db.files[p];
  const tmp = `${FILE}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); } catch { try { fs.unlinkSync(tmp); } catch { /* gone */ } } // another process got there: next look
  return Object.values(db.files).flatMap(f => Object.values(f.msgs)).sort((a, b) => a[0] - b[0]);
}

let memo = { at: 0, v: null };
// Claude's five_hour shape, or null when no window size is set. resets_at: while past the pause line, when
// enough old spend has left the window to be back under it; otherwise when the oldest spend leaves.
export function fiveHour(now = Date.now()) {
  const { pace } = config(), full = Number(pace?.fiveHourWindow);
  if (!(full > 0)) return null;
  if (now - memo.at < 30_000 && memo.v) return memo.v;
  const msgs = recent(now), spent = msgs.reduce((a, m) => a + m[1], 0);
  const line = full * (Number(pace.fiveHour) || 100) / 100;
  let resets = msgs.length ? msgs[0][0] + WINDOW_MS : now + WINDOW_MS;
  if (spent >= line) {
    let left = spent;
    for (const [t, c] of msgs) { left -= c; if (left < line) { resets = t + WINDOW_MS; break; } }
  }
  const v = { used_percentage: spent / full * 100, resets_at: Math.ceil(resets / 1000), measured: true, spent: Math.round(spent * 100) / 100, window: full };
  memo = { at: now, v };
  return v;
}
