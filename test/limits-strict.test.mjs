// The strict pace (`atelier limits strict`, task k58e): 1 point of slack on the even weekly pace, a 5-hour line at
// an even share of the week, fewer tasks at once, and a running task that waits between iterations while held.
// Fake snapshots and a fake clock throughout; strict and normal round-trip the config.
//   node --test test/limits-strict.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-strict-'));
process.env.ATELIER_HOME = home;
process.env.ATELIER_NO_TICK = '1';
const { config, paths, readJson, writeJson, ensureHome } = await import('../lib/home.mjs');
const limits = await import('../lib/limits.mjs');
const owner = await import('../lib/owner.mjs');
const runner = await import('../lib/runner.mjs');
ensureHome();
after(() => { runner.launchForTests(null); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); });

const H = 3600, WEEK = 168 * H;
const NOW = 1_800_000_000;
// A week that began `hoursIn` hours before NOW, at `used` percent, with the week figure's history as [hoursAgo, percent].
const snap = (hoursIn, used, history = [], extra = {}) => {
  const resets_at = NOW - hoursIn * H + WEEK;
  return { seven_day: { used_percentage: used, resets_at }, saved_at: NOW, week_history: { resets_at, samples: history.map(([ago, pct]) => [NOW - ago * H, pct]) }, ...extra };
};
const NORMAL = { fiveHour: 0, sevenDay: 100, spread: true };
const STRICT = { ...NORMAL, strict: true, slack: 1 };
const wait = (pace, s, at = NOW) => limits.waitUntil({ at, pace, snap: s });

test('the weekly slack is 8 points unless pace.slack says otherwise', () => {
  // Day 3.5 of 7: an even pace is 50%.
  const s = snap(84, 55, [[6, 55]]);
  assert.equal(wait(NORMAL, s), 0, '55% is inside 50 + 8');
  assert.equal(wait({ ...NORMAL, slack: 1 }, s), NOW - 84 * H + 0.54 * WEEK + 60, 'past 50 + 1: held until the even line reaches 54');
  assert.equal(wait({ ...NORMAL, slack: 6 }, s), 0);
  assert.ok(wait(NORMAL, snap(84, 59, [[6, 59]])) > NOW, 'and 59% is past 50 + 8 as before');
});

test('strict: ahead of the 5-hour share holds, behind runs', () => {
  // 100 x 5/168 = 2.98% of the week per 5 hours. Week well behind its even pace (20% at half way) in every case.
  assert.equal(wait(STRICT, snap(84, 20, [[6, 18], [3, 19]])), 0, '2 points in the last 5 hours: runs');
  assert.equal(wait(NORMAL, snap(84, 20, [[6, 15], [3, 16], [1, 18]])), 0, 'normal has no such line');
  // 5 points in the last 5 hours. Measured from the sample 3 hours ago it is 4, from 1 hour ago 2: free again 5 hours
  // after that one.
  assert.equal(wait(STRICT, snap(84, 20, [[6, 15], [3, 16], [1, 18]])), NOW + 4 * H + 60);
  // The line follows pace.sevenDay: at 50 it is 1.49%.
  assert.ok(wait({ ...STRICT, sevenDay: 50 }, snap(84, 20, [[6, 18], [3, 19]])) > NOW);
});

test('strict: a hold on the 5-hour share ends by itself as the busy hours pass', () => {
  const s = snap(84, 20, [[6, 15], [3, 16], [1, 18]]);
  const until = wait(STRICT, s);
  assert.ok(wait(STRICT, s, until - 120) > 0, 'still held just before');
  // Nothing ran meanwhile, so the snapshot is unchanged; only the clock moved (and the week is 4 hours further on).
  assert.equal(wait(STRICT, s, until), 0);
});

test('strict: in the first 5 hours of a week, everything used so far counts', () => {
  assert.ok(wait(STRICT, snap(1.4, 5)) > NOW, '5% in 1.4 hours is ahead of 2.98% per 5 hours');
  assert.equal(wait(STRICT, snap(3, 1.5)), 0, '1.5% in 3 hours is under the 5-hour share and inside the 1 point of slack');
  assert.equal(wait(NORMAL, snap(1.4, 5)), 0, 'normal lets it run on its 8 points of slack');
});

test('strict: last week\'s samples are not measured against this week', () => {
  const s = snap(84, 20, [[6, 18], [3, 19]]);
  s.week_history.resets_at -= WEEK;
  assert.equal(limits.weekUseLastFiveHours(s, NOW).covered, false);
  assert.equal(wait(STRICT, s), 0);
});

test('strict: with no 5 hours of samples yet, Atelier\'s dollar meter stands in', () => {
  const metered = pct => ({ five_hour: { used_percentage: pct, resets_at: NOW + 2 * H, measured: true, spent: pct * 2.5, window: 250 } });
  // Strict was just switched on mid-week: one sample, now. An even 5-hour share of a $3,000 week is $89.29.
  assert.equal(wait(STRICT, snap(84, 20, [], metered(30))), 0, '$75 in the last 5 hours: runs');
  assert.equal(wait(STRICT, snap(84, 20, [], metered(40))), NOW + 2 * H + 60, '$100: held until the oldest spend leaves the 5 hours');
  assert.equal(wait({ ...STRICT, weekDollars: 6000 }, snap(84, 20, [], metered(40))), 0, 'pace.weekDollars sets the size of a week');
  assert.ok(wait({ ...STRICT, sevenDay: 50 }, snap(84, 10, [], metered(30))) > NOW, 'and the line follows pace.sevenDay: $44.64 at 50');
  assert.equal(wait(NORMAL, snap(84, 20, [], metered(104))), 0, 'normal has no such line');
  assert.equal(wait(STRICT, snap(84, 20, [[6, 19.5]], metered(104))), 0, 'with 5 hours of samples the week figure decides, not the meter');
  // What the samples do show still counts before they reach back 5 hours.
  assert.equal(wait(STRICT, snap(84, 20, [[2, 15]])), NOW + 5 * H + 60);
});

test('each save notes the week figure, keeping 5 hours of samples and the one before', () => {
  const resets_at = NOW + 80 * H;
  let s = null;
  for (let m = 0; m <= 8 * 60; m += 2) s = limits.remember({ seven_day: { used_percentage: m / 10, resets_at }, saved_at: NOW + m * 60 }, s);
  const xs = s.week_history.samples, end = NOW + 8 * 3600;
  assert.ok(xs.every((x, i) => !i || x[0] - xs[i - 1][0] >= 300), 'no more than one every 5 minutes');
  assert.ok(xs[0][0] <= end - 5 * H && xs[1][0] > end - 5 * H, 'exactly one sample from before the 5 hours');
  assert.ok(xs.length <= 62);
  // 30 points in the last 5 hours of this run.
  const u = limits.weekUseLastFiveHours(s, end);
  assert.ok(u.covered && Math.abs(u.used - 30) < 1, `used ${u.used}`);
  // A new week starts a new list, and a snapshot with no week figure keeps what there is.
  const next = limits.remember({ seven_day: { used_percentage: 1, resets_at: resets_at + WEEK }, saved_at: end + 81 * H }, s);
  assert.deepEqual(next.week_history.samples, [[end + 81 * H, 1]]);
  assert.deepEqual(limits.remember({ saved_at: end + 60 }, s).week_history, s.week_history);
});

test('saving a snapshot keeps the history in limits.json', () => {
  const now = Math.floor(Date.now() / 1000);
  writeJson(paths.limits, limits.remember({ seven_day: { used_percentage: 10, resets_at: now + 80 * H }, saved_at: now - 6 * H }, null));
  limits.saveFromStatusline({ rate_limits: { seven_day: { used_percentage: 14, resets_at: now + 80 * H } } });
  limits.saveFromStream({ unifiedWindows: { seven_day: { utilization: 0.15, resetsAt: now + 80 * H } } });
  const s = readJson(paths.limits, null);
  assert.deepEqual(s.week_history.samples.map(x => x[1]), [10, 14]);
  assert.equal(s.seven_day.used_percentage, 15);
  assert.ok(Math.abs(limits.weekUseLastFiveHours(s, now).used - 5) < 1e-9);
  fs.rmSync(paths.limits);
});

test('strict and normal round-trip the config, and only the owner may switch', () => {
  writeJson(paths.config, { maxParallel: 10, perProject: 3, pace: { fiveHour: 0, sevenDay: 100, spread: true, fiveHourWindow: 250, enabled: true } });
  const before = readJson(paths.config, null);
  assert.throws(() => limits.setStrict(true), /owner/);
  assert.deepEqual(readJson(paths.config, null), before);

  owner.asOwner(() => limits.setStrict(true));
  let c = config();
  assert.deepEqual([c.maxParallel, c.perProject, c.pace.strict, c.pace.slack], [1, 1, true, 1]);
  assert.deepEqual([c.pace.sevenDay, c.pace.fiveHour, c.pace.fiveHourWindow], [100, 0, 250], 'the other lines are untouched');
  assert.match(limits.describe() + JSON.stringify(readJson(paths.config, null)), /strict/);
  const file = readJson(paths.config, null);
  assert.deepEqual([file.maxParallel, file.perProject], [10, 3], 'the owner\'s own numbers stay in the file');

  owner.asOwner(() => limits.setStrict(false));
  c = config();
  assert.deepEqual([c.maxParallel, c.perProject, c.pace.strict, c.pace.slack], [10, 3, false, 8]);
  assert.deepEqual(readJson(paths.config, null), { ...before, pace: { ...before.pace, strict: false, slack: 8, weekDollars: 3000 } });
  // A week's dollars the owner set is kept.
  writeJson(paths.config, { pace: { weekDollars: 4000 } });
  owner.asOwner(() => limits.setStrict(true));
  assert.equal(config().pace.weekDollars, 4000);

  // Strict never raises a cap the owner set lower.
  writeJson(paths.config, { maxParallel: 2, perProject: 1, pace: { strict: true } });
  assert.deepEqual([config().maxParallel, config().perProject], [1, 1]);
  // What strict allows is itself a setting (pace.maxParallel, pace.perProject), still never above the owner's own.
  writeJson(paths.config, { maxParallel: 10, perProject: 3, pace: { strict: true, maxParallel: 4, perProject: 2 } });
  assert.deepEqual([config().maxParallel, config().perProject], [4, 2]);
  writeJson(paths.config, { maxParallel: 2, perProject: 1, pace: { strict: true, maxParallel: 4, perProject: 2 } });
  assert.deepEqual([config().maxParallel, config().perProject], [2, 1]);
  fs.rmSync(paths.config);
});

test('a running task waits between iterations while held, and carries on by itself', async () => {
  const now = Math.floor(Date.now() / 1000);
  writeJson(paths.config, { pace: { ...STRICT } });
  // 5% of the week in its first 1.4 hours: held under strict.
  writeJson(paths.limits, { seven_day: { used_percentage: 5, resets_at: now - 1.4 * H + WEEK }, saved_at: now });
  let started = 0;
  runner.launchForTests(async () => { started++; return { code: 0, stderr: '', result: { result: 'ATELIER_STATUS: CONTINUE' } }; });
  const lines = [];
  const call = runner.callClaude('strict-demo', l => lines.push(l), 'prompt', { args: ['--model', 'sonnet'], paceEveryMs: 50 });
  await new Promise(r => setTimeout(r, 400));
  assert.equal(started, 0, 'no new iteration starts while the pace holds');
  assert.match(lines.join('\n'), /pacing: .*waiting until/);
  // `atelier limits normal`: 5% is inside the normal 8 points of slack.
  owner.asOwner(() => limits.setStrict(false));
  const res = await Promise.race([call, new Promise(r => setTimeout(() => r('timeout'), 10_000))]);
  assert.equal(started, 1);
  assert.match(res.text, /CONTINUE/);
  assert.match(lines.join('\n'), /pacing: over/);
});
