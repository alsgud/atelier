// Plan rate-limit snapshot. The foreman's status line writes it; runners read it to pace themselves.
import * as models from './models.mjs';
import { paths, readJson, writeJson, config } from './home.mjs';
import * as meter from './meter.mjs';

export function saveFromStatusline(input) {
  if (!input?.rate_limits) return;
  writeJson(paths.limits, { ...input.rate_limits, saved_at: Math.floor(Date.now() / 1000) });
}

// Headless runs report usage as `rate_limit_event` lines: utilization is 0-1, resetsAt epoch seconds.
export function saveFromStream(info) {
  const w = info?.unifiedWindows;
  if (!w) return;
  const conv = x => x && { used_percentage: x.utilization * 100, resets_at: x.resetsAt };
  writeJson(paths.limits, {
    ...snapshot(),
    ...(w.five_hour && { five_hour: conv(w.five_hour) }),
    ...(w.seven_day && { seven_day: conv(w.seven_day) }),
    saved_at: Math.floor(Date.now() / 1000),
  });
}

// Claude's own figures, with the 5-hour window measured by Atelier (lib/meter.mjs) when Claude doesn't report
// one (the Ultra plan reports only the week).
export function snapshot() {
  const s = readJson(paths.limits, null);
  if (s?.five_hour?.resets_at > Date.now() / 1000) return s;
  let m = null;
  try { m = meter.fiveHour(); } catch { /* unreadable transcripts: no 5-hour figure */ }
  return m ? { saved_at: Math.floor(Date.now() / 1000), ...(s || {}), five_hour: m } : s;
}

// Returns epoch seconds to wait until, or 0 if runners may go ahead.
// pace.enabled false: Atelier never holds work for the plan (the owner's switch, e.g. on a plan with room to spare). Its
// numbers stay, ready for when it's turned back on. A real usage-limit error from Claude still makes a run wait.
export const pacing = (pace = config().pace) => pace?.enabled !== false;
// How many points ahead of the even weekly pace is still let through: pace.slack, or 8 when it isn't set (or isn't a
// number of points). 8 let the week run well ahead before anything was held, so the owner can tighten it.
export const slackOf = pace => typeof pace?.slack === 'number' && pace.slack >= 0 ? pace.slack : 8;

// The lead's watch asks this before waking its lead. While Atelier holds work for the plan, team news waits (every
// wake re-reads the lead's whole session, from the same plan we are trying to save). The owner's decisions still come
// through at once, and take the waiting news with them. Returns (lines, isOwner) => true to keep waiting. The plan is
// looked at no more than every `everyMs`: the watch asks every 2 s and working out the hold can read transcripts.
export function watchGate({ everyMs = 60_000, until = waitUntil } = {}) {
  let at = -Infinity, holding = false;
  return (lines, isOwner) => {
    if (!lines.length || lines.some(e => isOwner(e.type))) return false;
    if (Date.now() - at >= everyMs) { at = Date.now(); holding = until() > 0; }
    return holding;
  };
}

export function waitUntil() {
  const { pace } = config();
  if (!pacing(pace)) return 0;
  const s = snapshot();
  if (!s) return 0;
  const now = Date.now() / 1000;
  const windows = [
    [s.five_hour, pace.fiveHour],
    [s.seven_day, pace.sevenDay],
  ];
  let until = 0;
  for (const [w, max] of windows) {
    // A line of 0 is off: the owner paces on the week alone (19 Dec, on Ultra).
    if (max > 0 && w && w.resets_at > now && w.used_percentage >= max) until = Math.max(until, w.resets_at + 60);
  }
  // Even weekly pace: by any point in the week, stay under the cap times the share of the week gone,
  // plus a little slack. Ahead of pace, hold until the line catches up.
  const wk = s.seven_day;
  if (pace.spread && wk && wk.resets_at > now) {
    const WEEK = 7 * 24 * 3600, SLACK = slackOf(pace);
    const start = wk.resets_at - WEEK;
    const allowed = pace.sevenDay * Math.min(1, (now - start) / WEEK) + SLACK;
    if (wk.used_percentage > allowed) {
      const catchUp = start + Math.min(1, (wk.used_percentage - SLACK) / pace.sevenDay) * WEEK;
      until = Math.max(until, Math.min(catchUp, wk.resets_at) + 60);
    }
  }
  return until;
}

// Claude's own "the plan is used up" error, as a session's last message: "You've hit your weekly limit · resets 2am
// (Australia/Sydney)", "hit your 5-hour limit", "You have hit your limit, resets ...", or a model's own limit
// ("hit your Opus limit"). Returns when it resets (epoch ms), or 0 if the text isn't such a message. `now` is when
// the message was written, so "2am" means the first 2am after it. With no time in the words, try again in an hour.
// 21 Dec: these name no model, so nothing recognised them and a lead was restarted into the same error 21 times.
export function planLimit(text, { now = Date.now() } = {}) {
  if (!/hit (?:your|the) (?:[\w-]+ ){0,2}limit/i.test(String(text || ''))) return 0;
  return models.parseReset(text, now) || now + 3_600_000;
}

export function describe() {
  const s = snapshot();
  if (!s) return 'limits: unknown until the first agent iteration or foreman turn';
  const when = sec => new Date(sec * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const fmt = (name, w) => w ? `${name} ${Math.round(w.used_percentage)}%${w.measured ? ` ($${Math.round(w.spent)} of $${w.window} in the last 5 hours, measured by Atelier)` : ''} (resets ${when(w.resets_at)})` : null;
  const age = Math.round((Date.now() / 1000 - s.saved_at) / 60);
  const { pace } = config();
  const held = waitUntil();
  return [fmt('5h', s.five_hour), fmt('7d', s.seven_day)].filter(Boolean).join(' · ') + ` · read ${age}m ago · ${!pacing(pace) ? 'plan limits off: Atelier never holds work for the plan' : `Atelier stops at ${pace.fiveHour > 0 ? `${pace.fiveHour}% (5h)` : 'no 5h line'} / ${pace.sevenDay}% (week)${pace.spread ? ', paced evenly over the week' : ''}`}${held ? ` · HOLDING until ${when(held)}` : ''}${models.status().map(x => ` · ${x.family} used up until ${when(x.until / 1000)}: its agents run on ${x.to}`).join('')}${models.blockedStatus().map(x => ` · ${x.family} blocked: its agents run on ${x.to}`).join('')}`;
}
