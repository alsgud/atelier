// Atelier's own 5-hour meter, for plans where Claude reports only the week.
//   node --test test/meter.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-meter-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_CLAUDE_PROJECTS = path.join(root, 'projects');
process.env.ATELIER_NO_TICK = '1';
fs.mkdirSync(path.join(process.env.ATELIER_HOME, 'board'), { recursive: true });
fs.mkdirSync(path.join(root, 'projects', 'p'), { recursive: true });
const cfg = pace => fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'config.json'), JSON.stringify({ pace }));
const meter = await import('../lib/meter.mjs');
const limits = await import('../lib/limits.mjs');
after(() => fs.rmSync(root, { recursive: true, force: true }));

const T = path.join(root, 'projects', 'p', 's.jsonl');
const msg = (id, minsAgo, tokens) => JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() - minsAgo * 60e3).toISOString(), message: { id, model: 'm', usage: { input_tokens: tokens } } }) + '\n';
const RATE = 4.3e-7; // no runs in this home: the fallback rate

test('counts the last 5 hours once per message, and reads only what was added', () => {
  cfg({ fiveHour: 95, sevenDay: 100, fiveHourWindow: 250 });
  fs.writeFileSync(T, msg('old', 400, 1e9) + msg('a', 200, 1e8) + msg('a', 200, 1e8) + msg('b', 60, 1e8));
  assert.equal(meter.recent().length, 2, 'the 400-minute-old one is outside; the repeated id counts once');
  fs.appendFileSync(T, msg('c', 1, 1e8) + '{"type":"assistant","timestamp":"partial');
  const m = meter.recent();
  assert.equal(m.length, 3, 'the half-written last line waits for its newline');
  assert.ok(Math.abs(m.reduce((a, x) => a + x[1], 0) - 3e8 * RATE) < 1e-6);
});

test('fills in the 5-hour window, and holds work past the line until enough leaves it', () => {
  // $43 per message; the window is $100, so the line at 95% is $95.
  cfg({ fiveHour: 95, sevenDay: 100, fiveHourWindow: 100 });
  fs.writeFileSync(T, msg('x', 240, 1e8) + msg('y', 120, 1e8) + msg('z', 5, 1e8));
  const s = limits.snapshot();
  assert.ok(s.five_hour.measured);
  assert.equal(Math.round(s.five_hour.used_percentage), 129);
  const until = limits.waitUntil(), back = Date.now() / 1000 + 60 * 60 + 60; // x leaves in 60 min: $86, under the line
  assert.ok(Math.abs(until - back) < 90, `holds until x leaves the window (${until - back})`);
});

test('off without a window size, and Claude’s own 5-hour figure wins when it has one', () => {
  cfg({ fiveHour: 95, sevenDay: 100 });
  assert.equal(meter.fiveHour(), null);
  cfg({ fiveHour: 95, sevenDay: 100, fiveHourWindow: 100 });
  fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'limits.json'), JSON.stringify({ five_hour: { used_percentage: 12, resets_at: Date.now() / 1000 + 3600 }, saved_at: Date.now() / 1000 }));
  assert.equal(limits.snapshot().five_hour.used_percentage, 12);
});

test('with plan limits off nothing is held, and turning them back on holds again', () => {
  const now = Date.now() / 1000;
  fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'limits.json'), JSON.stringify({ five_hour: { used_percentage: 99, resets_at: now + 3600 }, seven_day: { used_percentage: 99, resets_at: now + 86400 }, saved_at: now }));
  cfg({ fiveHour: 50, sevenDay: 50, spread: true, enabled: false });
  assert.equal(limits.waitUntil(), 0);
  assert.match(limits.describe(), /plan limits off/);
  cfg({ fiveHour: 50, sevenDay: 50, spread: true, enabled: true });
  assert.ok(limits.waitUntil() > now);
});

test('weekly pacing alone: a full 5-hour window holds nothing, a week ahead of pace holds', () => {
  const now = Date.now() / 1000, day = 86400;
  const lim = used => fs.writeFileSync(path.join(process.env.ATELIER_HOME, 'limits.json'), JSON.stringify({ five_hour: { used_percentage: 130, resets_at: now + 3600 }, seven_day: { used_percentage: used, resets_at: now + 4 * day }, saved_at: now }));
  cfg({ fiveHour: 0, sevenDay: 100, spread: true, enabled: true });
  lim(30); // 3 of 7 days gone: an even pace is ~43%
  assert.equal(limits.waitUntil(), 0);
  lim(70);
  const until = limits.waitUntil();
  assert.ok(until > now && until < now + 4 * day + 120, 'holds until the even line catches up');
});
