// Round 6 (R6-B) dashboard words and counts, run from dashboard/app.js as the page runs them: the plan figure says
// what its second number is (F-38), the project page's two headings each count exactly the rows under them (F-32),
// the sidebar's number beside a project is what waits on the owner there (F-35), and the Outcomes tab lists a draft
// waiting for approval, with a way to its Inbox item, instead of "No outcomes yet" (F-36).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const APP = process.env.APP_JS || new URL('../dashboard/app.js', import.meta.url);
const SRC = fs.readFileSync(APP, 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
// The source from `head` to the first `close` after it, inclusive: one declaration as written in app.js.
const piece = (head, close) => {
  const start = SRC.indexOf(head);
  assert.ok(start >= 0, `${head.trim()} is in app.js`);
  const end = SRC.indexOf(close, start);
  assert.ok(end > start, `${head.trim()} ends with ${JSON.stringify(close)}`);
  return SRC.slice(start, end + close.length);
};
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (code, ctx, out) => { vm.createContext(ctx); vm.runInContext(`${code}\nthis.out = { ${out} };`, ctx); return ctx.out; };
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('the plan figure says its second number is the usage expected by now, never a bare "pace"', () => {
  const { planWords } = run(`${piece('const planWords = ', '\n};\n')}\n${piece('function weekPace(', '\n}\n')}`,
    { resetAt: () => 'Tue 3 Nov, 02:00', Date }, 'planWords');
  // Four days of the week gone (resets in three): an even pace is at 57% by now.
  const plan = { sevenDay: { used: 62, resetsAt: Math.round(Date.now() / 1000 + 3 * 86400) } };
  const w = planWords(plan, { sevenDay: 90 });
  assert.equal(w.short.join(' | '), 'week 62% · 57% expected', 'the phone top bar: one short line');
  assert.match(w.week.brief, /^Week 62% · 57% expected by now · resets Tue 3 Nov, 02:00$/, 'the sidebar line');
  for (const s of [...w.short, w.week.brief]) assert.doesNotMatch(s, /\bpace\b/i, `"${s}" has no bare pace`);
  assert.match(w.week.line, /At an even pace you'd be at 57% by now/, 'the long sentence on hover and in Settings still explains it');
  // No reset time known: no second number at all.
  assert.equal(planWords({ sevenDay: { used: 40 } }, {}).short.join(' | '), 'week 40%');
});

test('the project page groups its Inbox items under the Inbox’s two headings, each counting only its own rows', () => {
  const ctx = { esc, longAgo: () => '5 min ago', dot: (k, w) => `<span class="dot ${k}" aria-label="${w}"></span>`,
    Inbox: { describe: q => ({ title: q.title, kind: q.kind }) } };
  const { needs } = run(`${piece('  const needRow = ', '; };\n')}\n${piece('  const needs = (S, own) => {', '\n  };\n')}`, ctx, 'needs');
  const own = [{ key: 'a:1', title: 'Approve the design', kind: 'Design gate', needs: true },
    { key: 'a:2', title: 'Looser gating', kind: 'Earned trust', needs: false },
    { key: 'a:3', title: 'A finding', kind: 'From the auditor', needs: false }];
  const html = needs({ needsNow: 1, waiting: 3 }, own);
  const [nowPart, laterPart] = html.split('id="later-h"');
  assert.match(nowPart, /Needs you now <span class="n is-needs"[^>]*>1<\/span>/, 'the needs-now heading counts needsNow');
  assert.match(laterPart, /When you have a minute <span class="n"[^>]*>2<\/span>/, 'the second heading counts the rest of waiting');
  assert.equal((nowPart.match(/class="p-row"/g) || []).length, 1, 'only the needs-now item is under Needs you now');
  assert.equal((laterPart.match(/class="p-row"/g) || []).length, 2);
  assert.doesNotMatch(text(laterPart), /Approve the design/);
  // Nothing needs you now: one heading, the quiet one, with the waiting count.
  const quiet = needs({ needsNow: 0, waiting: 2 }, own.slice(1));
  assert.doesNotMatch(quiet, /Needs you now </);
  assert.match(quiet, /When you have a minute <span class="n"[^>]*>2<\/span>/);
  assert.match(quiet, /aria-labelledby="later-h"/, 'the section is labelled by the heading it has');
  assert.match(needs({ needsNow: 0, waiting: 0 }, []), /hidden/, 'nothing waiting: no section');
});

test('the sidebar’s number beside each project is what waits on you there, red when one needs you now', () => {
  const chrome = piece('function renderChrome() {', '\n}\n');
  const row = chrome.split('\n').find(l => l.includes('P.map(p => `<a class="nav-item" href="#/p/'));
  assert.ok(row, 'the sidebar project row');
  assert.match(row, /<span class="count\$\{pn\(p\.alias\) \? ' is-needs' : ''\}" data-count="waiting">\$\{n\(pw\(p\.alias\)\)\}<\/span>/, 'the count is the waiting figure');
  assert.doesNotMatch(row, /class="count[^"]*">\$\{n\(pk\(/, 'not the working figure, unlabelled');
  assert.match(chrome, /const pw = a => C\?\.projects\[a\]\?\.waiting \|\| 0, pn = a => C\?\.projects\[a\]\?\.needsNow \|\| 0;/);
});

test('the Outcomes tab lists a draft waiting for approval, linked to its Inbox item, instead of "No outcomes yet"', () => {
  const queue = [{ key: 'criterion:shop:AC-1', kind: 'criterion', project: 'shop', id: 'AC-1' }];
  const ctx = { esc, I: () => '<svg></svg>', when: () => 'today', titleWords: s => s, state: { queue },
    Inbox: { isHidden: () => false }, empty: (tab, t) => `<div class="empty">${t}</div>` };
  const { outcomesTab } = run(piece('  function outcomesTab(p, S) {', '\n  }\n'), ctx, 'outcomesTab');
  const S = { outcomes: { met: 0, of: 0 }, checks: { passing: 0, of: 0 } };
  const draft = { id: 'AC-1', statement: 'A shopper can buy a mug from their phone in under a minute', status: 'draft', level: 'owner' };
  const html = outcomesTab({ alias: 'shop', criteria: [draft], tasks: [] }, S);
  assert.doesNotMatch(html, /No outcomes yet/);
  assert.match(text(html), /Waiting for your approval 1/);
  assert.match(text(html), /A shopper can buy a mug from their phone in under a minute/);
  assert.match(html, /href="#\/inbox\/criterion%3Ashop%3AAC-1"/, 'a way to the Inbox item');
  // A draft in a batch opens the batch.
  ctx.state.queue = [{ key: 'criteria:shop', kind: 'criteria', project: 'shop', id: 'AC-1,AC-2' }];
  assert.match(outcomesTab({ alias: 'shop', criteria: [draft, { ...draft, id: 'AC-2' }], tasks: [] }, S), /href="#\/inbox\/criteria%3Ashop"/);
  // Approved outcomes beside a draft get their own heading; with no drafts and nothing else, the empty state stays.
  ctx.state.queue = queue;
  assert.match(text(outcomesTab({ alias: 'shop', criteria: [draft, { id: 'AC-3', statement: 'Prices include VAT', status: 'pending', level: 'owner' }], tasks: [] }, S)), /Your outcomes 1/);
  ctx.state.queue = [];
  assert.match(outcomesTab({ alias: 'shop', criteria: [], tasks: [] }, S), /No outcomes yet/);
});
