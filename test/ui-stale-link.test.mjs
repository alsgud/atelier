// An old Inbox link stays on its "Already decided" notice through the dashboard's own refreshes, until its item is
// listed after all (C-79; the browser's side of that is test/ui-early-link.test.mjs), and adding or
// removing a passkey asks for Face ID when the server says to. The fault: the refresh every 15 s forgot the unknown
// key and opened the first waiting item, live buttons and all, where the owner was still reading the notice. Runs the
// Inbox and pkSigned() from dashboard/app.js with a stand-in page; the real browser run is in the task's evidence.
//   node --test test/ui-stale-link.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(process.env.APP_JS || new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // app.js is CRLF
const piece = (head, close) => {
  const start = SRC.indexOf(head);
  assert.ok(start >= 0, `${head.trim()} is in app.js`);
  const end = SRC.indexOf(close, start);
  assert.ok(end > start, `${head.trim()} ends with ${JSON.stringify(close)}`);
  return SRC.slice(start, end + close.length);
};

// The Inbox as the page runs it. #view holds the last markup written to it; nothing else on the page exists.
function inbox(...ids) {
  const reads = []; // one for each time the page asks the server afresh; call it to answer
  const view = { innerHTML: '', writes: 0, style: { removeProperty() {} }, querySelector: s => s === '.page-head' && view.innerHTML.includes('page-head') ? {} : null };
  const node = new Proxy(view, { set: (o, k, v) => { if (k === 'innerHTML') o.writes++; o[k] = v; return true; } });
  const ctx = {
    RM: true, ROOT: { dataset: {} }, state: { queue: [], projects: [{}] }, failedAt: 0, location: { hash: '' },
    ITEM_TYPE: { decide: { icon: '', word: 'Decide', todo: 'Decide' } }, typeOf: () => 'decide',
    I: () => '', esc: s => String(s ?? ''), ago: () => '', hueOf: () => 0, pchip: () => '', titleWords: s => s,
    counts: () => ({ waiting: ctx.state.queue.length, needsNow: 0, decidedToday: 0, working: 0 }), working: () => [],
    liveLine: () => '', talkBtn: () => '', talkAbout: () => '', loadError: () => '', faceRisky: () => false, faceOn: () => false,
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
    keepPlace: draw => draw(), renderChrome: () => {}, scrollTo: () => {}, history: { replaceState: (a, b, h) => { ctx.location.hash = h; } },
    addEventListener: () => {}, setTimeout: (f, ms) => setTimeout(f, ms > 1000 ? 5 : ms), clearTimeout, // the wait before looking again
    refresh: () => new Promise(r => reads.push(r)), ownHash: false, CSS: { escape: s => s }, vtSeq: 0,
    document: { hidden: false, activeElement: null, addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] },
    $: id => id === 'view' ? node : { firstChild: null, focus() {} },
    // item(q) builds the words for each kind of decision; only the parts the screen needs are stood in here.
    item: q => ({ id: q.key, q, project: q.project, title: q.title, short: '', age: '', ageLong: '', kind: 'Plan', needs: false, body: () => '<p>body</p>', dock: { primary: 'Approve', send: () => ({}) } }),
  };
  vm.createContext(ctx);
  const whole = piece('const Inbox = (() => {', '\n})();\n').replace(/\n  function item\(q\) \{[\s\S]*?\n  \}\n(?=\n|  \/\/)/, '\n');
  vm.runInContext(`${piece('function inboxPick(', '\n}\n')}${piece('function staleNotice(', '\n}\n')}${piece('function lookingNotice(', '\n}\n')}${whole}this.Inbox = Inbox;`, ctx);
  const q = id => ({ key: id, kind: 'plan', id, project: 'shop', title: `Title of ${id}` });
  ctx.state.queue = ids.map(q);
  const settle = () => new Promise(r => setImmediate(r));
  return {
    html: () => view.innerHTML, writes: () => view.writes,
    queue: (...now) => { ctx.state.queue = now.map(q); },
    // What route() does: a tap or first load, then the 15 s timer and coming back to the tab.
    open: key => ctx.Inbox.show(key, { refreshing: false }),
    refresh: key => ctx.Inbox.show(key, { refreshing: true }),
    follow: async hash => { ctx.location.hash = hash; ctx.Inbox.ownsHash(); await settle(); },
    leave: () => ctx.Inbox.leave(),
    // The server answers the page's own two looks for the item (`with`: what it then lists).
    looked: async (key, stale) => { for (let i = 0; i < 2 && LOOKING.test(view.innerHTML); i++) { while (!reads.length) await new Promise(r => setTimeout(r, 2)); ctx.state = { ...ctx.state, stale }; ctx.Inbox.show(key, { refreshing: true }); reads.shift()(); await settle(); } },
    asked: () => reads.length,
  };
}
const NOTICE = /Already decided, or changed since this link was sent/;
const LOOKING = /Looking for this item/;
const looking = p => { assert.match(p.html(), LOOKING); assert.doesNotMatch(p.html(), NOTICE); assert.doesNotMatch(p.html(), /data-act=/, 'no decision buttons'); };
const noticed = p => { assert.match(p.html(), NOTICE); assert.doesNotMatch(p.html(), /data-act=/, 'no decision buttons'); };
const showing = (p, id) => { assert.doesNotMatch(p.html(), NOTICE); assert.match(p.html(), new RegExp(`id="ttl"[^>]*>Title of ${id}<`)); assert.match(p.html(), /data-act="primary"/); };

test('an old link keeps its notice through three refreshes, when the tap or the first load draws it', async () => {
  for (const first of ['open', 'refresh']) {
    const p = inbox('a', 'b');
    p[first]('gone');
    looking(p);
    await p.looked('gone');
    noticed(p);
    const writes = p.writes();
    for (let i = 0; i < 3; i++) { p.refresh('gone'); noticed(p); }
    assert.equal(p.writes(), writes, 'the notice is not drawn again');
  }
});

test('it stays when the queue changes or empties, and opens the item once that is listed', async () => {
  const p = inbox('a');
  p.open('gone');
  await p.looked('gone');
  for (const now of [['a', 'b'], []]) { p.queue(...now); p.refresh('gone'); noticed(p); }
  p.queue('a', 'gone');
  p.refresh('gone');
  showing(p, 'gone');
});

test('it looks before it says so: an item the page had not heard of opens as soon as it is listed', () => {
  const p = inbox('a');
  p.open('early');
  looking(p);
  p.refresh('early');
  looking(p); // the page's own refresh is no proof: the server may have answered from before the link was opened
  p.queue('a', 'early');
  p.refresh('early');
  showing(p, 'early');
});

test('answers from an old build don’t count as having looked', async () => {
  const p = inbox('a');
  p.open('early');
  await p.looked('early', true);
  looking(p);
  await p.looked('early', false);
  noticed(p);
});

test('one this page has had and that has left is gone at once', async () => {
  const p = inbox('a', 'b');
  p.open('a');
  p.queue('b');
  p.refresh('a');
  await p.follow('#/inbox/b');
  showing(p, 'b');
  await p.follow('#/inbox/a');
  noticed(p);
});

test('the notice gives way to what the owner picks, and to a fresh visit', async () => {
  const p = inbox('a', 'b');
  p.open('gone');
  await p.follow('#/inbox/b');
  showing(p, 'b');
  p.refresh('b');
  showing(p, 'b');

  const q = inbox('a', 'b');
  q.open('gone');
  await q.follow('#/inbox');
  showing(q, 'a');

  // What the owner opened since stays, when the first link's item comes.
  const listed = inbox('a', 'b');
  listed.open('early');
  await listed.follow('#/inbox/b');
  listed.queue('a', 'b', 'early');
  listed.refresh('b');
  showing(listed, 'b');

  const back = inbox('a', 'b');
  back.open('gone');
  back.leave();
  back.open(null);
  showing(back, 'a');
});

test('an item decided elsewhere while open still stays put, and plain #/inbox opens the first', () => {
  const p = inbox('a', 'b');
  p.open(null);
  showing(p, 'a');
  p.queue('b');
  p.refresh(null);
  assert.match(p.html(), /You decided this on another device/);
});

// ── passkeys ──
function passkey({ replies, grace = false }) {
  const sent = [], signed = [];
  const ctx = {
    pkPost: async (step, body) => { sent.push([step, body]); const r = replies.shift(); if (r) throw r; return { ok: true }; },
    faceAssert: async (item, body) => { signed.push([item, body.action]); return { sig: 1 }; },
    graceOpen: () => grace, pkCould: () => true,
    FACE_AGAIN: new Set(['needs-face-id', 'face-id-stale', 'face-id-other']),
  };
  vm.createContext(ctx);
  vm.runInContext(`${piece('async function pkSigned(', '\n}\n')}this.pkSigned = pkSigned;`, ctx);
  return { run: (...a) => ctx.pkSigned(...a), sent, signed };
}
const refusal = (action, key) => Object.assign(new Error('Face ID needed'), { status: 403, code: 'needs-face-id', signWith: { action, alias: '', key, version: null } });
const plain = v => JSON.parse(JSON.stringify(v));

test('removing a passkey asks for Face ID and sends the same request with it, even inside the grace window', async () => {
  const p = passkey({ replies: [refusal('passkey-remove', 'passkey:k1')], grace: true });
  await p.run('remove', { id: 'k1' });
  assert.deepEqual(plain(p.sent), [['remove', { id: 'k1' }], ['remove', { id: 'k1', faceId: { sig: 1 } }]]);
  assert.deepEqual(plain(p.signed), [[{ action: 'passkey-remove', alias: '', key: 'passkey:k1', version: null }, 'passkey-remove']]);
});

test('adding one uses the open window first, and Face ID if the server still asks', async () => {
  const open = passkey({ replies: [refusal('passkey-add', 'passkey:add')], grace: true });
  await open.run('register', { label: 'x' });
  assert.deepEqual(plain(open.sent), [['register', { label: 'x' }], ['register', { label: 'x', useGrace: true }]]);
  assert.equal(open.signed.length, 0);

  const shut = passkey({ replies: [refusal('passkey-add', 'passkey:add'), refusal('passkey-add', 'passkey:add')], grace: true });
  await shut.run('register', { label: 'x' });
  assert.deepEqual(plain(shut.sent.at(-1)), ['register', { label: 'x', faceId: { sig: 1 } }]);
});

test('any other refusal is passed on, and nothing is signed', async () => {
  const p = passkey({ replies: [Object.assign(new Error('Sign in again'), { status: 401 })] });
  await assert.rejects(p.run('remove', { id: 'k1' }), /Sign in again/);
  assert.equal(p.signed.length, 0);
});

test('Settings adds and removes through that flow, and each cancel says what did not happen', () => {
  assert.match(SRC, /return pkSigned\('register', \{/);
  assert.match(SRC, /await pkSigned\('remove', \{ id: b\.dataset\.pkRemove \}\)/);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`${piece('const faceWord = ', ';\n')}${piece('function pkPhoneError(', '\n}\n')}this.say = a => pkPhoneError({ name: 'NotAllowedError' }, faceWord({ action: a }));`, ctx);
  assert.equal(ctx.say('passkey-remove'), 'Face ID was cancelled, so nothing was removed.');
  assert.equal(ctx.say('passkey-add'), 'Face ID was cancelled, so nothing was added.');
});
