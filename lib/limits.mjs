// Plan rate-limit snapshot. The foreman's status line writes it; runners read it to pace themselves.
import * as models from './models.mjs';
import { paths, readJson, writeJson, config, STRICT } from './home.mjs';
import * as meter from './meter.mjs';
import * as events from './events.mjs';
import { assertOwner } from './owner.mjs';

export function saveFromStatusline(input) {
  if (!input?.rate_limits) return;
  writeJson(paths.limits, remember({ ...input.rate_limits, saved_at: Math.floor(Date.now() / 1000) }));
}

// The week's figure over the last few hours, kept beside the snapshot as week_history { resets_at, samples: [[epoch
// seconds, percent], ...] }. The strict pace's 5-hour line needs "how much of the week went in the last 5 hours", and
// Claude only ever reports the running total, so each save notes it: at most one sample every 5 minutes, the last
// 5 hours' worth plus the one before them (the figure to measure from). A new week starts a new list.
const WEEK = 7 * 24 * 3600, FIVE_H = 5 * 3600;
export function remember(next, prev = readJson(paths.limits, null)) {
  const wk = next.seven_day, t = next.saved_at;
  if (!(wk?.resets_at > 0)) return prev?.week_history ? { ...next, week_history: prev.week_history } : next;
  const old = prev?.week_history;
  let samples = old && Math.abs(old.resets_at - wk.resets_at) < 3600 ? old.samples.filter(x => x[0] <= t) : [];
  if (!samples.length || t - samples[samples.length - 1][0] >= 300) samples.push([t, wk.used_percentage]);
  const from = samples.findLastIndex(x => x[0] <= t - FIVE_H);
  if (from > 0) samples = samples.slice(from);
  return { ...next, week_history: { resets_at: wk.resets_at, samples } };
}

// Headless runs report usage as `rate_limit_event` lines: utilization is 0-1, resetsAt epoch seconds.
export function saveFromStream(info) {
  const w = info?.unifiedWindows;
  if (!w) return;
  const conv = x => x && { used_percentage: x.utilization * 100, resets_at: x.resetsAt };
  writeJson(paths.limits, remember({
    ...snapshot(),
    ...(w.five_hour && { five_hour: conv(w.five_hour) }),
    ...(w.seven_day && { seven_day: conv(w.seven_day) }),
    saved_at: Math.floor(Date.now() / 1000),
  }));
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
// `at` (epoch seconds), `pace` and `snap` are for tests and for showing what another setting would do (a fake clock
// and snapshot); everything else calls it bare.
export function waitUntil({ at, pace = config().pace, snap } = {}) {
  if (!pacing(pace)) return 0;
  const s = snap || snapshot();
  if (!s) return 0;
  const now = at ?? Date.now() / 1000;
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
    // 8 points of slack unless pace.slack says otherwise; the strict pace sets it to 1.
    const SLACK = pace.slack === undefined || pace.slack === null || !(Number(pace.slack) >= 0) ? 8 : Number(pace.slack);
    const start = wk.resets_at - WEEK;
    const allowed = pace.sevenDay * Math.min(1, (now - start) / WEEK) + SLACK;
    if (wk.used_percentage > allowed) {
      const catchUp = start + Math.min(1, (wk.used_percentage - SLACK) / pace.sevenDay) * WEEK;
      until = Math.max(until, Math.min(catchUp, wk.resets_at) + 60);
    }
  }
  // Strict pace (22 Dec: the week was running ahead and only the weekly line held anything): the last 5 hours may
  // use no more than an even share of the week, pace.sevenDay x 5/168 percent of it.
  if (pace.strict) until = Math.max(until, fiveHourShare(s, pace, now));
  return until;
}

// The strict pace, on or off (`atelier limits strict|normal`). Strict: 1 point of slack on the even weekly pace
// instead of 8, the 5-hour line above, and fewer tasks at once (home.config applies STRICT's caps while the switch is
// on, so maxParallel and perProject in the file are never touched and come back by themselves). Normal puts the
// slack back to 8. The owner's decision, like every other plan setting (owner.mjs imports the runner, which imports
// this file: fine, as neither uses the other until called).
export function setStrict(on) {
  assertOwner('set plan limits');
  const cfg = readJson(paths.config, {});
  // weekDollars is written on the first switch so the owner can see and change it; `normal` leaves it for next time.
  cfg.pace = { ...cfg.pace, strict: !!on, slack: on ? STRICT.slack : 8, ...(on ? { spread: true, enabled: true, weekDollars: Number(cfg.pace?.weekDollars) > 0 ? cfg.pace.weekDollars : STRICT.weekDollars } : {}) };
  writeJson(paths.config, cfg);
  const now = config();
  events.emit('atelier', 'pace', on
    ? `strict pace: the week stays within ${STRICT.slack} point of an even pace and the last 5 hours within an even share of it; at most ${now.maxParallel} tasks at once, ${now.perProject} per project`
    : `normal pace: up to ${now.maxParallel} tasks at once, ${now.perProject} per project`);
  return now;
}

// How much of the week the last 5 hours used (in percent of the week), and when that is back under `line`.
// Measured as the week figure's rise since the sample 5 hours back (week_history). `covered` is false when the
// samples don't reach back 5 hours (strict was just switched on): `used` is then only part of the 5 hours.
export function weekUseLastFiveHours(s, now, line = Infinity) {
  const wk = s?.seven_day;
  if (!(wk?.resets_at > now)) return null;
  const start = wk.resets_at - WEEK, back = now - FIVE_H, cur = wk.used_percentage;
  const h = s.week_history;
  const kept = h && Math.abs(h.resets_at - wk.resets_at) < 3600 ? h.samples.filter(x => x[0] > start && x[0] <= now) : [];
  // The snapshot itself is the newest sample, and the week began at nothing.
  const real = [...kept, [Math.min(s.saved_at || now, now), cur]].sort((a, b) => a[0] - b[0]);
  const covered = start >= back || real[0][0] <= back;
  const samples = covered ? [[start, 0], ...real] : real;
  const base = samples.findLast(x => x[0] <= back) || samples[0];
  const used = Math.max(0, cur - base[1]);
  // Back under the line once the 5 hours are measured from a sample that leaves no more than `line` up to now.
  return { used, covered, until: used > line ? samples.find(x => cur - x[1] <= line)[0] + FIVE_H : 0 };
}

// The strict 5-hour line. Without 5 hours of week samples (strict was just switched on mid-week), what the samples do
// show still counts, and Atelier's own dollar meter stands in for the rest: the last 5 hours' spend as a share of a
// whole week's dollars, pace.weekDollars. Nothing reports a week in dollars; 3000 is the lead's figure (21 Dec: about
// $2,900 of measured spend took the plan from 0 to about 98%), and the owner can change it in config.json.
function fiveHourShare(s, pace, now) {
  const line = pace.sevenDay * 5 / 168;
  const u = weekUseLastFiveHours(s, now, line);
  let until = u?.until ? Math.min(u.until, s.seven_day.resets_at) + 60 : 0;
  const m = s.five_hour, week = Number(pace.weekDollars) > 0 ? Number(pace.weekDollars) : STRICT.weekDollars;
  // Held until the oldest spend leaves the meter's 5 hours, then measured again.
  if (!u?.covered && m?.measured && m.resets_at > now && m.spent / week * 100 > line) until = Math.max(until, m.resets_at + 60);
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
  return [fmt('5h', s.five_hour), fmt('7d', s.seven_day)].filter(Boolean).join(' · ') + ` · read ${age}m ago · ${!pacing(pace) ? 'plan limits off: Atelier never holds work for the plan' : `Atelier stops at ${pace.fiveHour > 0 ? `${pace.fiveHour}% (5h)` : 'no 5h line'} / ${pace.sevenDay}% (week)${pace.spread ? ', paced evenly over the week' : ''}${pace.strict ? `, strict pace: the last 5 hours may use ${Math.round(pace.sevenDay * 500 / 168) / 100}% of the week, ${config().maxParallel} tasks at once` : ''}`}${held ? ` · HOLDING until ${when(held)}` : ''}${models.status().map(x => ` · ${x.family} used up until ${when(x.until / 1000)}: its agents run on ${x.to}`).join('')}`;
}
