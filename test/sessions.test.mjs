// How long a sign-in lasts (C-41): one not used again after its first day drops off within a few days, one used again
// keeps the 30 days, whatever the hourly write of its last use says. Calls lib/dashboard.mjs's sessions with made-up
// times in a throwaway ATELIER_HOME; no server.
//   node --test test/sessions.test.mjs
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-sessions-'));
process.env.ATELIER_HOME = path.join(root, 'home');
process.env.ATELIER_NO_TICK = '1';
const { readJson } = await import('../lib/home.mjs');
const { sessions } = await import('../lib/dashboard.mjs');

const FILE = path.join(process.env.ATELIER_HOME, 'sessions.json');
const MIN = 60_000, H = 3600_000, DAY = 24 * H, T = Date.UTC(2026, 11, 1);
const stored = () => Object.keys(readJson(FILE, {}));
const listed = now => sessions.list('', now).map(d => d.id);
const signIn = at => sessions.create({ userAgent: 'x' }, at);

fs.mkdirSync(process.env.ATELIER_HOME, { recursive: true });
beforeEach(() => fs.rmSync(FILE, { force: true }));
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a sign-in used only in its first day drops off within a few days', () => {
  const never = signIn(T), firstHour = signIn(T), firstDay = signIn(T);
  assert.ok(sessions.check(firstHour.cookie, T + 30 * MIN));
  assert.ok(sessions.check(firstDay.cookie, T + 23 * H));
  assert.equal(listed(T + 2 * DAY).length, 3, 'still there while it may yet come back');
  assert.deepEqual(listed(T + 4 * DAY), [], 'all gone within a few days, with nothing done by the owner');
  const owner = signIn(T + 4 * DAY);
  assert.deepEqual(stored(), [owner.id], 'and removed from the file');
  for (const s of [never, firstHour, firstDay]) assert.equal(sessions.check(s.cookie, T + 4 * DAY), null);
});

test('one used again after its first day keeps the 30 days', () => {
  const phone = signIn(T);
  assert.ok(sessions.check(phone.cookie, T + 2 * DAY));
  assert.deepEqual(listed(T + 31 * DAY), [phone.id]);
  assert.equal(sessions.list('', T + 31 * DAY)[0].expires, new Date(T + 32 * DAY).toISOString());
  assert.deepEqual(listed(T + 33 * DAY), []);
});

const HEADLESS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36';

test('a headless browser’s sign-in goes after two quiet hours, even for itself', () => {
  const owner = signIn(T), run = sessions.create({ userAgent: HEADLESS }, T);
  assert.ok(sessions.check(run.cookie, T + 90 * MIN), 'a run at work stays signed in');
  assert.deepEqual(listed(T + 3 * H).sort(), [owner.id, run.id].sort());
  assert.deepEqual(listed(T + 4 * H), [owner.id]);
  assert.equal(sessions.check(run.cookie, T + 4 * H), null);
});

test('a headless browser used on a later day never earns the 30 days', () => {
  const run = sessions.create({ userAgent: HEADLESS }, T);
  for (let at = T; at <= T + 2 * DAY; at += 90 * MIN) assert.ok(sessions.check(run.cookie, at));
  assert.deepEqual(listed(T + 3 * DAY), []);
});

test('a first use after day one counts even within the hour of the last written use', () => {
  const phone = signIn(T);
  assert.ok(sessions.check(phone.cookie, T + DAY - 10 * MIN)); // written
  assert.ok(sessions.check(phone.cookie, T + DAY + 10 * MIN)); // 20 minutes later: only the day boundary is new
  assert.deepEqual(listed(T + 20 * DAY), [phone.id]);
});
