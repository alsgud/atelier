// The Inbox screen for an agent's change to how tasks run (C-39b): one plain sentence, old and new shown, Accept and
// Decline with an optional note, Face ID for Accept only; a dropped checklist line has its word and isn't counted;
// and the two sentences about how long a sign-in lasts. Run from dashboard/app.js as the page runs it.
//   node --test test/ui-run-changes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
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
// The round card's wording changes with atelier/5dte (roundLines exists only there); the old side can go once 5dte is on main.
const ROUND_NEW = SRC.includes('const roundLines = ');

const ctx = { esc, cap1: s => s.charAt(0).toUpperCase() + s.slice(1), longAgo: () => '5 min ago', I: () => '' };
const { view } = run(`function view(q) { const a = q.project, A = esc(a), base = { title: q.title };
  switch (q.kind) {
${piece("      case 'run-change': {", '\n      }\n')}
  } }`, ctx, 'view');
const item = extra => ({ kind: 'run-change', pending: true, project: 'shop', id: 'c1', title: 'The lead asks to change the full test suite; nothing changes until you accept it', what: 'suite', from: 'node --test', to: 'node --test  "a b" <x>', byLabel: 'the lead', ...extra });

test('a waiting change says what would change and for whom, shows old and new in full, and offers Accept and Decline', () => {
  const v = view(item());
  const html = v.body();
  assert.match(text(html), /If you accept, the tests that decide when work is done change for shop\./);
  assert.match(text(html), /Now node --test If you accept node --test &quot;a b&quot; &lt;x&gt;/);
  assert.ok(html.includes('<code>node --test  &quot;a b&quot; &lt;x&gt;</code>'), 'spaces kept, text escaped');
  assert.equal(v.dock.primary, 'Accept');
  assert.equal(v.dock.secondary, 'Decline');
  assert.match(v.dock.note, /optional/);
  assert.ok(!v.dock.required && !v.dock.rejectNeedsNote, 'no note is needed');
  assert.deepEqual({ ...v.dock.send('primary', '') }, { action: 'run-change-decide', project: 'shop', id: 'c1', verdict: 'accept', note: '' });
  assert.deepEqual({ ...v.dock.send('secondary', 'not yet') }, { action: 'run-change-decide', project: 'shop', id: 'c1', verdict: 'decline', note: 'not yet' });
});

test('a role change says what happens to the role, and an empty side reads "nothing"', () => {
  const add = view(item({ what: 'role', role: 'designer', from: '', to: 'design/**' })).body();
  assert.match(text(add), /If you accept, the designer joins shop’s team\./);
  assert.match(text(add), /Now nothing If you accept design\/\*\*/);
  assert.match(text(view(item({ what: 'role', role: 'designer', from: 'design/**', to: '' })).body()), /the designer leaves shop’s team/);
  assert.match(text(view(item({ what: 'role', role: 'designer', from: 'a/**', to: 'b/**' })).body()), /the designer’s files or model change in shop/);
});

test('an older change already made still says only "Got it"', () => {
  const v = view(item({ pending: false }));
  assert.equal(v.dock.primary, 'Got it');
  assert.equal(v.dock.send().action, 'run-change-seen');
});

test('a waiting change is a decision; an old one is news', () => {
  const { typeOf } = run(piece('const typeOf = q => {', '\n};\n'), {}, 'typeOf');
  assert.equal(typeOf({ kind: 'run-change', pending: true }), 'decide');
  assert.equal(typeOf({ kind: 'run-change', pending: false }), 'fyi');
});

test('only Accept needs Face ID, and a failed one says nothing was approved', () => {
  const { faceRisky, faceWord } = run(`${piece('function faceRisky(', '\n}\n')}\n${piece('const faceWord = ', ';\n')}`, {}, 'faceRisky, faceWord');
  assert.equal(faceRisky({ action: 'run-change-decide', verdict: 'accept' }), true);
  assert.equal(faceRisky({ action: 'run-change-decide', verdict: 'decline' }), false);
  assert.equal(faceWord({ action: 'run-change-decide', verdict: 'accept' }), 'approved');
  assert.equal(faceWord({ action: 'run-change-decide', verdict: 'decline' }), 'sent');
});

// The six-tab project page (atelier/cgwz) draws the round's lines with Rows, where today's page has LINE_WORD.
// The old side can go once cgwz is on main.
const TABS = !SRC.includes('const LINE_WORD = ');

test('a dropped checklist line has its word and is not counted', () => {
  const lines = TABS
    ? `${piece('const taskStatus = ', ';\n')}\n${piece('const Rows = (() => {', '\n})();\n')}`
    : piece('const LINE_WORD = ', ';\n');
  // What Rows reads from the rest of the page.
  const rows = TABS ? { I: () => '', when: () => '', longAgo: () => '', titleWords: String, cap1: String, reasonWords: () => '', askOf: () => ({}), screenAsk: () => false, NOT_DONE: /cancelled/i, state: { queue: [] }, Inbox: { isHidden: () => false } } : {};
  const code = ROUND_NEW
    ? `${piece('const money = ', '; };\n')}\n${piece('const roundLines = ', ';\n')}\n${piece('const tokenWords = ', ';\n')}\n${piece('function roundFacts(r) {', '\n}\n')}\n${lines}\n${piece('function roundCard(p) {', '\n}\n')}`
    : `${lines}\n${piece('function roundCard(p) {', '\n}\n')}`;
  const { roundCard } = run(code, ROUND_NEW ? { esc, ...rows } : { esc, roundFacts: () => '', ...rows }, 'roundCard');
  const html = roundCard({ checklist: { n: 2, status: 'active', goal: 'g', items: [
    { id: 'C-1', status: 'accepted', text: 'one' }, { id: 'C-2', status: 'open', text: 'two' }, { id: 'C-3', status: 'dropped', text: 'three' }] } });
  assert.match(text(html), ROUND_NEW ? /1 of 2 built · 1 accepted/ : /1 of 2 accepted/);
  assert.match(text(html), TABS ? /three Dropped/ : /Dropped three/);
});

test('a checklist line’s review says which line of the kept ones it is, and how many are accepted', () => {
  const { item: review } = run(`${ROUND_NEW ? `${piece('const roundLines = ', ';\n')}\n` : ''}function item(q) { const a = q.project, base = { title: q.title };
    switch (q.kind) {
${piece("      case 'checklist-item': {", '\n      }\n')}
    } }`, { esc, md: esc, longAgo: () => '', askMedia: () => '' }, 'item');
  const lines = [{ id: 'C-1', status: 'dropped' }, { id: 'C-2', status: 'ready' }, { id: 'C-3', status: 'open' }];
  const html = review({ kind: 'checklist-item', project: 'shop', title: 't', round: { n: 2, goal: 'Sell things', items: lines }, item: lines[1] }).body();
  assert.equal(text(html), 'Line 1 of 2 · 0 accepted so far · Sell things');
});

test('the sign-in card and Settings say how long a sign-in lasts', () => {
  assert.ok(SRC.includes('It stays signed in until 30 days after you last use it, or 3 days if you only use it on the first day.'));
  assert.ok(SRC.includes('until 30 days after it was last used (3 days if it is only used on its first day).'));
});
