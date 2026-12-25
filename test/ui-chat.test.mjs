// Talking with a project's lead (dashboard/talk.js, C-49), as the page runs it: an answer that arrives while the owner
// is typing never moves the box, its caret, the draft or (scrolled up) the thread; a message that didn't get through is
// sent again under the same clientId, so it is never there twice; nothing the lead writes becomes markup; and a draft
// belongs to its project and survives a reload. The page here is a small stand-in for a browser (no dependencies in
// this repo) holding the real markup from index.html; the run in a real browser is in task e862's evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(typeof f === 'string' && f.includes(':') ? f : new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TALK = read(process.env.TALK_JS || 'dashboard/talk.js'), APP = read('dashboard/app.js'), INDEX = read('dashboard/index.html');

// ── A page small enough to read: elements, attributes, a parser for the HTML the dashboard writes, simple selectors ──
const VOID = new Set(['img', 'input', 'br', 'hr', 'link', 'meta']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const plain = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENT[e]);
const camel = s => s.replace(/-(\w)/g, (_, c) => c.toUpperCase()), dash = s => s.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);

class Node_ {
  constructor(doc, type, name) { this.doc = doc; this.nodeType = type; this.nodeName = name; this.childNodes = []; this.parentNode = null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.doc.documentElement; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map(n => n.textContent).join(''); }
  set textContent(s) { this.replaceChildren(text(this.doc, s)); }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() { const all = this.parentNode?.children || []; return all[all.indexOf(this) + 1] || null; }
  remove() { const p = this.parentNode; if (!p) return; p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; if (this.doc.activeElement && !this.doc.activeElement.isConnected) this.doc.activeElement = this.doc.body; }
  insertBefore(n, ref) { n.remove(); this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, n); n.parentNode = this; return n; }
  append(...ns) { ns.forEach(n => this.insertBefore(n, null)); }
  replaceChildren(...ns) { [...this.childNodes].forEach(n => n.remove()); this.append(...ns); }
}
const text = (doc, s) => Object.assign(new Node_(doc, 3, '#text'), { nodeValue: String(s) });

class Element_ extends Node_ {
  constructor(doc, tag) {
    super(doc, 1, tag.toUpperCase());
    this.map = new Map(); this.on = {}; this.style = { setProperty() {} }; this.offsetHeight = 0; this.tagName = this.nodeName;
    if (tag === 'template') this.content = new Node_(doc, 11, '#document-fragment');
    if (tag === 'textarea') Object.assign(this, { text_: '', selectionStart: 0, selectionEnd: 0, writes: 0 });
    this.dataset = new Proxy({}, { get: (_, k) => this.map.get(`data-${dash(String(k))}`), set: (_, k, v) => (this.map.set(`data-${dash(k)}`, String(v)), true) });
    const cls = () => (this.map.get('class') || '').split(/\s+/).filter(Boolean), put = l => this.map.set('class', l.join(' '));
    this.classList = { contains: c => cls().includes(c), add: c => put([...new Set([...cls(), c])]), remove: c => put(cls().filter(x => x !== c)), toggle: (c, on = !cls().includes(c)) => (on ? this.classList.add(c) : this.classList.remove(c)) };
  }
  get attributes() { return [...this.map].map(([name, value]) => ({ name, value })); }
  getAttribute(n) { return this.map.get(n) ?? null; }
  setAttribute(n, v) { this.map.set(n, String(v)); }
  hasAttribute(n) { return this.map.has(n); }
  removeAttribute(n) { this.map.delete(n); }
  toggleAttribute(n, on) { if (on) this.map.set(n, ''); else this.map.delete(n); }
  get id() { return this.map.get('id') || ''; }
  get hidden() { return this.map.has('hidden'); }
  set hidden(v) { this.toggleAttribute('hidden', v); }
  // A browser moves the caret to the end when a page writes a box's value, even the same words: count every write.
  get value() { return this.text_; }
  set value(v) { this.text_ = String(v); this.writes++; this.selectionStart = this.selectionEnd = this.text_.length; }
  set innerHTML(html) { const to = this.content || this; to.replaceChildren(...parse(this.doc, html)); }
  insertAdjacentHTML(where, html) {
    const ns = parse(this.doc, html), p = this.parentNode;
    if (where === 'beforeend') this.append(...ns); else ns.forEach(n => p.insertBefore(n, where === 'beforebegin' ? this : this.nextElementSibling));
  }
  matches(sel) { return sel.split(',').some(s => hit(this, s.trim())); }
  closest(sel) { let n = this; while (n && n.nodeType === 1) { if (n.matches(sel)) return n; n = n.parentNode; } return null; }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  querySelectorAll(sel) { const s = sel.replace(':scope > ', ''), out = [], walk = n => n.children.forEach(c => { if (c.matches(s)) out.push(c); walk(c); }); walk(this); return sel === s ? out : out.filter(n => n.parentNode === this); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(t, f) { (this.on[t] ||= []).push(f); }
  focus() { this.doc.activeElement = this; }
  animate() { return { finished: Promise.resolve() }; }
  getBoundingClientRect() { return { width: 0, height: 0, left: 0, top: 0 }; }
}
// One selector: "a[href^='#/'] .b", matched from the right.
function hit(n, sel) {
  const steps = sel.split(/\s+/), last = steps.pop();
  const one = m => m.nodeType === 1 && [...last.matchAll(/^[a-z]+|[#.][\w-]+|\[[^\]]+\]/gi)].every(([p]) => {
    if (p[0] === '#') return m.id === p.slice(1);
    if (p[0] === '.') return m.classList.contains(p.slice(1));
    if (p[0] !== '[') return m.tagName === p.toUpperCase();
    const [, name, op, v] = p.match(/^\[([\w-]+)(?:(\^?=)"([^"]*)")?\]$/);
    return op ? op === '=' ? m.getAttribute(name) === v : (m.getAttribute(name) || '').startsWith(v) : m.hasAttribute(name);
  });
  if (!one(n)) return false;
  if (!steps.length) return true;
  for (let p = n.parentNode; p; p = p.parentNode) if (p.nodeType === 1 && hit(p, steps.join(' '))) return true;
  return false;
}
function parse(doc, html) {
  const top = new Node_(doc, 11, '#document-fragment'), open = [top];
  for (const [, , close, tag, attrs, self, words] of html.matchAll(/(<!--[\s\S]*?-->)|<(\/?)([a-z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi)) {
    if (words !== undefined) { open.at(-1).append(text(doc, plain(words))); continue; }
    if (!tag) continue;
    if (close) { open.pop(); continue; }
    const el = new Element_(doc, tag);
    for (const [, k, v = ''] of attrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) el.map.set(k, plain(v));
    open.at(-1).append(el);
    if (!self && !VOID.has(tag)) open.push(el);
  }
  const out = [...top.childNodes];
  out.forEach(n => n.remove());
  return out;
}

// ── The lead's side: what GET /api/chat and the 'chat' action do (lib/chat.mjs), and what can go wrong on the way ──
function server() {
  const s = { said: {}, lead: { state: 'idle', line: 'Here, waiting for you or the team', since: '' }, asks: {}, reads: [], posts: [], down: false, refuse: '', lose: false };
  const of = a => (s.said[a] ||= []);
  s.say = (a, x) => { const m = { id: `t${of(a).length + 1}`, at: '2026-12-26T10:00:00.000Z', from: 'lead', text: '', files: [], about: null, ...x }; of(a).push(m); return m; };
  s.get = async path => {
    s.reads.push(path);
    if (s.down) throw new TypeError('Failed to fetch');
    const q = new URL(path, 'http://x').searchParams, n = id => Number(id.slice(1)), all = of(q.get('project')), after = q.get('after'), before = q.get('before');
    const page = after ? all.filter(m => n(m.id) > n(after)) : (before ? all.filter(m => n(m.id) < n(before)) : all).slice(-50);
    const out = structuredClone({ messages: page, lead: s.lead, asks: s.asks, more: !after && page.length < (before ? all.filter(m => n(m.id) < n(before)) : all).length, viewPort: 4999 });
    if (!before) all.forEach(m => { if (m.from === 'lead') m.seenAt ||= 'now'; });
    return out;
  };
  s.post = async body => {
    s.posts.push(body);
    if (s.down) throw new TypeError('Failed to fetch');
    if (s.refuse) throw Object.assign(new Error(s.refuse), { status: 500 });
    const had = of(body.project).find(m => m.clientId === body.clientId);
    const m = had || s.say(body.project, { from: 'owner', text: body.text, clientId: body.clientId, about: body.about || null });
    if (s.lose) throw new TypeError('Failed to fetch'); // stored, but the answer never came back
    return m.id;
  };
  return s;
}

// ── One open tab. `kept` is this device's storage, so a second page over the same one is a reload ──
async function page(s, kept = new Map()) {
  const doc = { hidden: false, on: {} };
  Object.assign(doc, {
    documentElement: new Element_(doc, 'html'), createElement: t => new Element_(doc, t),
    addEventListener: (t, f) => (doc.on[t] ||= []).push(f),
    querySelector: x => doc.documentElement.querySelector(x), querySelectorAll: x => doc.documentElement.querySelectorAll(x), getElementById: id => doc.documentElement.querySelector(`#${id}`),
  });
  doc.body = new Element_(doc, 'body');
  doc.documentElement.append(doc.body);
  doc.body.innerHTML = INDEX.slice(INDEX.indexOf('<body>') + 6, INDEX.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '');
  doc.activeElement = doc.body;
  const $ = id => doc.getElementById(id);
  // The thread's size: 100 px a line, 400 px of it on screen.
  let y = 0;
  const box = $('tkScroll');
  Object.defineProperties(box, { clientHeight: { value: 400 }, scrollHeight: { get: () => Math.max(400, $('tkThread').children.length * 100) }, scrollTop: { get: () => y, set: v => { y = Math.max(0, Math.min(v, box.scrollHeight - 400)); } } });

  let now = 0, seq = 0; const timers = new Map(), toasts = [];
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
  const store = { get: k => kept.get(k) || '', set: (k, v) => { if (v) kept.set(k, v); else kept.delete(k); } };
  const esc = APP.match(/^const esc = .*$/m)[0], cap = APP.match(/^const cap1 = .*$/m)[0];
  const ctx = {
    document: doc, store, state: { projects: [{ alias: 'app', lead: { running: true }, tasks: [] }, { alias: 'site', lead: { running: true }, tasks: [] }], queue: [], chatUnread: {} },
    get: p => s.get(p), post: b => s.post(b), act: async () => {}, refresh: async () => { s.refreshed = (s.refreshed || 0) + 1; ctx.state.queue = s.queue?.() || []; }, toast: t => toasts.push(t), renderLogin() {},
    place: () => 'app', byRecent: l => [...l], titleWords: t => t, hhmm: () => '10:00', vport: p => p, I: n => `<svg class="icon" data-icon="${n}"></svg>`,
    location: { protocol: 'http:', hostname: 'pc', hash: '#/p/app/overview', href: 'http://pc/' }, history: { state: null, pushState() {}, back() {} },
    sessionStorage: { getItem: k => kept.get(`tab:${k}`) || null, setItem: (k, v) => kept.set(`tab:${k}`, v) },
    matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }), addEventListener() {}, requestAnimationFrame() {},
    MutationObserver: class { observe() {} }, crypto, URL, Promise, console, innerWidth: 1440, innerHeight: 900,
    setTimeout: (f, ms = 0) => { timers.set(++seq, { at: now + ms, f }); return seq; }, clearTimeout: id => timers.delete(id),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${esc}\n${cap}\n${TALK}\nthis.Talk = Talk;`, ctx);
  ctx.Talk.start(); ctx.Talk.resume();
  await settle();
  const fire = (n, type, more = {}) => { const e = { type, target: n, preventDefault() { e.stopped = true; }, ...more }; for (let p = n; p?.on; p = p.parentNode) (p.on[type] || []).forEach(f => f(e)); (doc.on[type] || []).forEach(f => f(e)); return e; };
  return {
    doc, $, ctx, toasts, box, say: $('tkSay'), settle,
    async pass(ms) { const end = now + ms; for (;;) { const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; now = next[1].at; timers.delete(next[0]); next[1].f(); await settle(); } now = end; },
    async click(n) { assert.ok(n, 'the button is there'); fire(n, 'click'); await settle(); },
    type(words, caret = words.length) { const t = $('tkSay'); t.focus(); t.value = words; t.selectionStart = t.selectionEnd = caret; fire(t, 'input'); },
    async enter() { fire($('tkSay'), 'keydown', { key: 'Enter' }); await settle(); },
    bubbles: () => $('tkThread').children.filter(n => n.classList.contains('tk-m')),
    words: () => $('tkThread').textContent,
  };
}
const opened = async (s, kept, a = 'app') => { const p = await page(s, kept); await p.ctx.Talk.open(a); await p.settle(); return p; };

test('an answer appears while the owner is typing, and the box, the caret and the draft are left alone', async () => {
  const s = server();
  s.say('app', { text: 'Morning.' });
  const p = await opened(s);
  p.type('Make the header smaller', 8);
  const box = p.say, writes = box.writes;
  s.say('app', { text: 'The export is done.' });
  await p.pass(2000);
  assert.match(p.words(), /The export is done\./, 'it is there within one ask, 2 s');
  assert.equal(p.$('tkSay'), box, 'the same box, not a new one');
  assert.equal(box.value, 'Make the header smaller');
  assert.deepEqual([box.selectionStart, box.selectionEnd], [8, 8], 'the caret is where it was');
  assert.equal(box.writes, writes, 'nothing wrote to the box');
  assert.equal(p.doc.activeElement, box, 'the focus stayed');
  assert.equal(p.box.scrollTop, p.box.scrollHeight - 400, 'at the foot, the thread follows');
  assert.match(p.$('tkLive').textContent, /app lead: The export is done\./, 'a screen reader hears it');
});

test('reading further up, an answer moves nothing: a button says how many came and takes you there', async () => {
  const s = server();
  for (let i = 1; i <= 20; i++) s.say('app', { text: `Line ${i}` });
  const p = await opened(s);
  p.box.scrollTop = 900;
  p.box.on.scroll.forEach(f => f());
  const first = p.bubbles()[0];
  s.say('app', { text: 'One more' }); s.say('app', { text: 'And another' });
  await p.pass(2000);
  assert.match(p.words(), /And another/);
  assert.equal(p.box.scrollTop, 900, 'the words being read stay where they are');
  assert.equal(p.bubbles()[0], first, 'what was drawn is not drawn again');
  assert.equal(p.$('tkJump').hidden, false);
  assert.equal(p.$('tkJump').textContent, '2 new');
});

test('it asks every 2 seconds for what is new only, and is quiet while the page is hidden or the talk is closed', async () => {
  const s = server();
  s.say('app', { text: 'Hello' });
  const p = await opened(s);
  s.reads.length = 0;
  await p.pass(6000);
  assert.deepEqual(s.reads, Array(3).fill('/api/chat?project=app&after=t1'));
  p.doc.hidden = true; p.doc.on.visibilitychange.forEach(f => f());
  await p.pass(60_000);
  assert.equal(s.reads.length, 3, 'nothing while hidden');
  p.doc.hidden = false; p.doc.on.visibilitychange.forEach(f => f());
  await p.settle();
  assert.equal(s.reads.length, 4, 'at once when you are back');
  await p.click(p.$('tk').querySelector('.tk-x'));
  await p.pass(60_000);
  assert.equal(s.reads.length, 4, 'nothing once closed');
  assert.equal(p.$('tk').hidden, true);
});

test('a message that got no answer is sent again under the same id, and is there once even if the first one arrived', async () => {
  const s = server(), p = await opened(s);
  s.lose = true; // it reaches the server; the answer is lost on the way back
  p.type('Ship it');
  await p.enter();
  assert.equal(p.say.value, '', 'the box is free for the next one');
  assert.equal(p.bubbles().length, 1);
  assert.match(p.$('tkNotes').textContent, /No connection\..*What you write is kept/);
  assert.match(p.words(), /Goes when you’re back online/);
  s.lose = false;
  await p.pass(4000);
  assert.ok(new Set(s.posts.map(b => b.clientId)).size === 1, 'one id, however often it went');
  assert.equal(s.said.app.length, 1, 'stored once');
  assert.equal(p.bubbles().length, 1, 'shown once');
  assert.doesNotMatch(p.words(), /Sending|Not sent/);
  assert.equal(p.$('tkNotes').textContent, '');
});

test('refused by the server: it says so with the reason, keeps the words, and Send again or Edit is one press', async () => {
  const s = server(), p = await opened(s);
  s.refuse = 'That file isn’t here any more.';
  p.type('Look at this');
  await p.enter();
  assert.match(p.words(), /Look at this.*Not sent\. That file isn’t here any more\./);
  await p.pass(10_000);
  assert.equal(s.posts.length, 1, 'a refusal is not tried again by itself');
  s.refuse = '';
  await p.click(p.$('tkThread').querySelector('[data-tk="again"]'));
  await p.pass(2000);
  assert.equal(s.posts.length, 2);
  assert.equal(s.posts[0].clientId, s.posts[1].clientId);
  assert.equal(p.bubbles().length, 1);
  assert.doesNotMatch(p.words(), /Not sent/);

  s.refuse = 'No.';
  p.type('Second');
  await p.enter();
  await p.click(p.$('tkThread').querySelector('[data-tk="edit"]'));
  assert.equal(p.say.value, 'Second', 'back in the box to change');
  assert.equal(p.bubbles().length, 1);
});

test('not getting through while everything else loads: after three goes it says Not sent', async () => {
  const s = server(), p = await opened(s);
  s.post = async b => { s.posts.push(b); throw new TypeError('Failed to fetch'); };
  p.type('Hello?');
  await p.enter();
  await p.pass(10_000);
  assert.match(p.words(), /Not sent/);
  assert.equal(s.posts.length, 3);
});

test('nothing the lead writes becomes markup: words, captions, names and the titles of what they are about', async () => {
  const s = server(), bad = '<img src="x" onerror="alert(1)"><script>alert(2)</script>', q = '" onmouseover="alert(3)';
  s.asks = { 'A-1': { title: bad, state: 'waiting' } };
  s.say('app', { text: bad });
  s.say('app', { text: 'See', files: [{ name: 'shot-0a1b2c3d.png', url: '/view/ok/shot.png', caption: q + bad }, { name: `${q}.pdf`, url: `/view/ok/${q}.pdf` }], about: { kind: 'ask', id: 'A-1' } });
  s.say('app', { text: 'Doc', about: { kind: 'doc', id: q + bad } });
  const p = await opened(s);
  const all = p.$('tk').querySelectorAll('[class]').concat(p.$('tkThread').querySelectorAll('img'));
  assert.equal(p.$('tk').querySelectorAll('script').length, 0);
  assert.ok(all.every(n => !n.attributes.some(a => a.name.startsWith('on'))), 'no handler got in');
  assert.deepEqual(p.$('tkThread').querySelectorAll('img').map(n => n.getAttribute('src')), ['http://pc:4999/view/ok/shot.png'], 'the one picture, from the view port, never the dashboard’s own address');
  assert.ok(p.words().includes(bad), 'the owner sees exactly what was written');
});

test('a draft belongs to its project, and is still there after a reload', async () => {
  const s = server(), kept = new Map(), p = await opened(s, kept);
  p.type('For the app');
  await p.ctx.Talk.open('site');
  await p.settle();
  assert.equal(p.say.value, '');
  assert.match(p.say.placeholder, /site lead/);
  p.type('For the site');
  await p.ctx.Talk.open('app');
  await p.settle();
  assert.equal(p.say.value, 'For the app');

  const again = await page(s, kept); // the page was reloaded with the talk open
  assert.equal(again.$('tk').hidden, false, 'it opens where it was');
  assert.equal(again.say.value, 'For the app');
  await again.ctx.Talk.open('site');
  assert.equal(again.say.value, 'For the site');
  assert.equal(s.posts.length, 0, 'a draft is never sent by itself');
});

test('a message still unsent when the page closed goes when it opens again, once', async () => {
  const s = server(), kept = new Map(), p = await opened(s, kept);
  s.down = true;
  p.type('Before the reload');
  await p.enter();
  s.down = false;
  const again = await page(s, kept);
  await again.pass(2000);
  assert.equal(s.said.app.length, 1);
  assert.equal(again.bubbles().length, 1);
  assert.equal(new Set(s.posts.map(b => b.clientId)).size, 1);
});

test('looking at the other leads’ last lines does not mark them read', async () => {
  const s = server();
  s.say('site', { text: 'For you, later' });
  const p = await opened(s);
  p.ctx.state.chatUnread = { site: 1 };
  p.ctx.Talk.marks();
  assert.match(p.$('tkWho').getAttribute('aria-label'), /one has a new message/);
  await p.click(p.$('tkWho'));
  await p.pass(10);
  assert.match(p.$('tkMenu').textContent, /For you, later/);
  assert.equal(s.said.site[0].seenAt, undefined);
  await p.click(p.$('tkMenu').querySelector('[data-id="site"]'));
  assert.equal(s.said.site[0].seenAt, 'now', 'opening it does');
});

test('the receipt says what the server knows, in the words lib/chat.mjs uses', async () => {
  const lib = read('lib/chat.mjs');
  for (const words of ['. It gets to your message when this is done.', 'Your message is on its way to the lead']) assert.ok(lib.includes(words), `lib/chat.mjs still says "${words}"; talk.js reads it`);
  const s = server(), p = await opened(s);
  s.lead = { state: 'working', line: 'Reading the plan. It gets to your message when this is done.', since: '' };
  p.type('Hi');
  await p.enter();
  await p.pass(2000);
  assert.match(p.words(), /Received\. The lead reads it after this step\./);
  assert.match(p.$('tkThread').querySelector('.tk-now').textContent, /^Reading the plan$/);
  s.lead = { state: 'reading', line: 'Reading your message', since: '' };
  await p.pass(2000);
  assert.match(p.$('tkThread').querySelector('.tk-rc').textContent, /^Read$/);
  s.lead = { state: 'off', line: '', since: '' };
  await p.pass(2000);
  assert.match(p.words(), /Waits here until the lead starts/);
  assert.match(p.$('tkNotes').textContent, /The lead is off\./);
});

test('a decision the lead has just asked for is in the Inbox by the time its card can be opened', async () => {
  const s = server(), p = await opened(s);
  s.asks = { 'A-1': { title: 'Which light?', state: 'waiting' } };
  s.say('app', { text: 'One thing', about: { kind: 'ask', id: 'A-1' } });
  await p.pass(2000);
  assert.match(p.$('tkThread').querySelector('.tk-ask').textContent, /Needs your decision.*Which light\?/);
  assert.equal(s.refreshed, 1, 'the page reads its Inbox now, not at its next 15 s');
  await p.pass(60_000);
  assert.equal(s.refreshed, 6, 'again while it isn’t there yet, but not for ever');
  s.asks['A-1'] = { title: 'Which light?', state: 'answered', answer: { text: 'Dusk' } };
  await p.pass(2000);
  assert.match(p.$('tkThread').querySelector('.tk-ask').textContent, /You answered: Dusk/, 'answered anywhere, the card settles');
});

test('a decision opened before the page has it in the Inbox is fetched first, never "Nothing needs you" or another item', async () => {
  const s = server(), p = await opened(s);
  s.asks = { 'A-2': { title: 'Which light?', state: 'waiting' } };
  s.say('app', { text: 'One thing', about: { kind: 'ask', id: 'A-2' } });
  await p.pass(2000);
  const other = { project: 'app', ask: { id: 'A-1' } }, from = s.refreshed;
  s.queue = () => (s.refreshed < from + 3 ? [other] : [other, { project: 'app', ask: { id: 'A-2' } }]);
  const card = () => p.$('tkThread').querySelector('.tk-ask').querySelector('.btn');
  await p.click(card());
  assert.equal(p.ctx.location.hash, '#/p/app/overview', 'not there yet: it stays');
  assert.equal(card().textContent, 'Opening…');
  await p.click(card());
  await p.pass(1500);
  assert.equal(p.ctx.location.hash, '#/inbox/ask%3Aapp%3AA-2', 'it opens as soon as the Inbox has it');
  assert.equal(card().textContent, 'Open in Inbox');
});

test('the page loads the talk before app.js, and writing in it does not stop the page’s own news', () => {
  assert.ok(INDEX.indexOf('src="talk.js"') > 0 && INDEX.indexOf('src="talk.js"') < INDEX.indexOf('src="app.js"'));
  assert.ok(INDEX.includes('href="talk.css"') && INDEX.indexOf('href="talk.css"') < INDEX.indexOf('href="phone.css"'), 'phone.css still has the last word');
  const start = APP.indexOf('function busy() {'), busy = APP.slice(start, APP.indexOf('\n}\n', start) + 2);
  const ask = inTalk => { const ctx = { document: { activeElement: { tagName: 'TEXTAREA', closest: x => (x === '#tk' && inTalk ? {} : null) }, querySelector: () => null } }; vm.createContext(ctx); return vm.runInContext(`${busy}; busy()`, ctx); };
  assert.equal(ask(true), false);
  assert.equal(ask(false), true, 'any other box still holds the redraw');
});
