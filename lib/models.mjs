// When a model's own allowance runs out ("You've hit your Fable limit · resets Dec 22, 2am"), agents on it move to a
// fallback until it resets, instead of waiting days. The owner, 19 Dec: "allow any fable agents to downgrade into
// opus 5.5 as the fable credits run out". config.modelFallback maps a family to its stand-in; Fable and Mythos go
// to Opus 5.6 by default (5.6 since 22 Dec, when it came out). The record lives in ~/.atelier/model-limits.json so every process (runners, leads, the
// tick) sees the same thing.
import fs from 'node:fs';
import path from 'node:path';
import { paths, config } from './home.mjs';

const FILE = () => path.join(path.dirname(paths.events), 'model-limits.json');
const DEFAULT_FALLBACK = { fable: 'claude-opus-5-6', mythos: 'claude-opus-5-6' };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function familyOf(model) {
  const m = String(model || '').toLowerCase();
  return ['fable', 'mythos', 'opus', 'sonnet', 'haiku'].find(f => m.includes(f)) || '';
}

function read() { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { return {}; } }

// "resets Dec 22, 2am" → epoch ms, the next such date from now (local time; close enough for a multi-day limit).
// The plan-wide messages give only a time ("resets 2am"): the next time the clock shows it after `now`.
export function parseReset(text, now) {
  const m = String(text).match(/resets\s+(?:at\s+)?(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m || (m[1] && MONTHS[m[1].toLowerCase()] == null)) return null;
  let h = Number(m[3]) % 12; if ((m[5] || '').toLowerCase() === 'pm') h += 12;
  if (!m[5] && Number(m[3]) >= 12) h = Number(m[3]); // a 24-hour time
  const d = new Date(now);
  if (m[1]) d.setMonth(MONTHS[m[1].toLowerCase()], Number(m[2]));
  d.setHours(h, Number(m[4] || 0), 0, 0);
  if (!m[1]) { if (d.getTime() <= now) d.setDate(d.getDate() + 1); return d.getTime(); }
  if (d.getTime() < now - 86_400_000) d.setFullYear(d.getFullYear() + 1);
  return d.getTime();
}

// Reads an error for "hit your <Model> limit". Records it and returns the family, or '' if it isn't one.
// resetsAt (epoch seconds, from the API's rate_limit_info) wins over the words when given.
// A family with no stand-in (Opus, or any with modelFallback off) is recorded too, so others can see that a
// stand-in is itself out (the tick, before it restarts a lead onto it); it still returns '', as nothing can move.
export function noteLimit(text, { resetsAt, now = Date.now() } = {}) {
  const m = String(text || '').match(/hit your (\w+) limit/i);
  const fam = familyOf(m?.[1]);
  if (!fam) return '';
  const until = (Number(resetsAt) > 0 ? Number(resetsAt) * 1000 : null) || parseReset(text, now) || now + 6 * 3_600_000;
  const all = read();
  if (all[fam]?.until !== until) { all[fam] = { until, at: new Date(now).toISOString() }; fs.writeFileSync(FILE(), JSON.stringify(all, null, 2)); }
  return fallbackFor(fam) ? fam : '';
}

function fallbackFor(fam) {
  const cfg = config().modelFallback;
  if (cfg === 'off') return '';
  return (cfg && cfg[fam]) || DEFAULT_FALLBACK[fam] || '';
}

// Whether a family's stand-in can take its agents now: there is one, and its own allowance isn't used up as well.
export function standInReady(fam, now = Date.now()) {
  const to = fallbackFor(fam);
  return !!to && !outUntil(to, now);
}

// Until when this model's family is out (epoch ms), or 0.
export function outUntil(model, now = Date.now()) {
  const u = read()[familyOf(model)]?.until || 0;
  return u > now ? u : 0;
}

// The families the owner has ruled out (config.blockedModels, e.g. ["fable"]), whatever their allowance says.
function blockedFamilies() {
  const list = config().blockedModels;
  return Array.isArray(list) ? list.map(familyOf).filter(Boolean) : [];
}
export function blocked(model) { return !!model && blockedFamilies().includes(familyOf(model)); }

// What a blocked family runs instead. A block holds even with modelFallback off, so there is always an answer: the
// configured or built-in stand-in, else the pinned default. '' only if every one of those is blocked too.
function standInFor(fam) {
  return [fallbackFor(fam), DEFAULT_FALLBACK[fam], claudeDefault(), 'claude-opus-5-6'].find(m => m && !blocked(m)) || '';
}

export function blockedStatus() {
  return blockedFamilies().map(family => ({ family, to: standInFor(family) })).filter(x => x.to);
}

// The model to actually run: the one asked for, or its stand-in while that one is blocked or out.
export function effective(model, now = Date.now()) {
  if (!model) return model;
  if (blocked(model)) return standInFor(familyOf(model)) || model;
  if (!outUntil(model, now)) return model;
  const to = fallbackFor(familyOf(model));
  return to && !blocked(to) ? to : model;
}

// What a claude run gets when nothing names a model. Never the account's own default: on this plan that is Fable, and
// tasks that named no model quietly ran on it (18-19 Dec, the week's plan went on it). Pinned to Opus instead;
// config.claudeDefaultModel overrides it.
export function claudeDefault() { return config().claudeDefaultModel || 'claude-opus-5-6'; }

// The --model args for a claude run that names no model: the pinned default (or its stand-in while it is out).
export function defaultArgs(now = Date.now()) {
  return ['--model', effective(claudeDefault(), now)];
}

// claude args with --model swapped to its stand-in if needed (or added, when none is given). Returns the same array when nothing changes.
export function swapArgs(args) {
  if (!Array.isArray(args)) return args;
  const i = args.indexOf('--model');
  if (i < 0) { const add = defaultArgs(); return add.length ? [...add, ...args] : args; }
  if (!args[i + 1]) return args;
  const to = effective(args[i + 1]);
  if (to === args[i + 1]) return args;
  const out = args.slice(); out[i + 1] = to; return out;
}

export function status(now = Date.now()) {
  return Object.entries(read()).filter(([fam, v]) => v.until > now && fallbackFor(fam)).map(([fam, v]) => ({ family: fam, until: v.until, to: fallbackFor(fam) }));
}
