// Talking with a project's lead (dashboard/talk.js, C-49), as the page runs it: an answer that arrives while the owner
// is typing never moves the box, its caret, the draft or (scrolled up) the thread; a message that didn't get through is
// sent again under the same clientId, so it is never there twice; nothing the lead writes becomes markup; and a draft
// belongs to its project and survives a reload. Pictures and videos open over the window, zoom, and are left alone by
// news (C-54). And the marks for an unread message, and the light of a mark that waits for you (R-32, R-33). The page here is a small stand-in for a browser (no dependencies in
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
    this.map = new Map(); this.on = {}; const css = new Map(); this.style = { setProperty: (k, v) => css.set(k, v), getPropertyValue: k => css.get(k) || '' }; this.offsetHeight = 0; this.tagName = this.nodeName;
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
async function page(s, kept = new Map(), { phone = false } = {}) {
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

  const win = {}; // the window's own listeners, for Back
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
    matchMedia: q => ({ matches: phone && q.includes('max-width'), addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener: (t, f, o) => (win[t] ||= []).push({ f, once: !!o?.once }), requestAnimationFrame() {}, cancelAnimationFrame() {},
    MutationObserver: class { observe() {} }, crypto, URL, Promise, console, scrollY: 0, innerWidth: 1440, innerHeight: 900,
    setTimeout: (f, ms = 0) => { timers.set(++seq, { at: now + ms, f }); return seq; }, clearTimeout: id => timers.delete(id),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${esc}\n${cap}\n${TALK}\nthis.Talk = Talk;`, ctx);
  ctx.Talk.start(); ctx.Talk.resume();
  await settle();
  const fire = (n, type, more = {}) => { const e = { type, target: n, preventDefault() { e.stopped = true; }, stopPropagation() {}, ...more }; for (let p = n; p?.on; p = p.parentNode) (p.on[type] || []).forEach(f => f(e)); (doc.on[type] || []).forEach(f => f(e)); return e; };
  // Back as a browser does it: it only asks; the step, and the popstate that tells of it, come later.
  const past = () => {
    const stack = [null]; let asked = 0;
    ctx.history = { get state() { return stack.at(-1); }, pushState(x) { stack.push(x); }, replaceState(x) { stack[stack.length - 1] = x; }, back() { asked++; } };
    return async () => {
      for (; asked; asked--) {
        stack.pop();
        for (const l of [...(win.popstate || [])]) { if (l.once) win.popstate.splice(win.popstate.indexOf(l), 1); l.f({ state: stack.at(-1) }); }
      }
      await settle();
    };
  };
  return {
    past, doc, $, ctx, toasts, box, fire, say: $('tkSay'), settle,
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

// ── Pictures and videos over the window (Zoom). The window here is 1440 by 900 ──
const SHOTS = [['before-0a1b2c3d.png', 2560, 1440], ['after-0a1b2c3e.png', 2560, 1440], ['tall-0a1b2c3f.png', 1200, 2400], ['clip-0a1b2c40.mp4', 1280, 720]];
async function gallery(captions = {}) {
  Element_.prototype.play ||= () => Promise.resolve(); Element_.prototype.pause ||= () => {};
  const s = server();
  s.say('app', { text: 'The shelf', files: SHOTS.map(([name]) => ({ name, url: `/view/ok/${name}`, caption: captions[name] || '' })) });
  const p = await opened(s), over = p.$('tkOver'), steps = [];
  p.doc.documentElement.dataset.motion = 'reduce'; // no travel between places: each is there at once
  p.ctx.history = { state: null, pushState(x) { steps.push(x); }, back() {} };
  const it = () => over.querySelectorAll('.zm-it').at(-1);
  // The browser has read the file: its real size is known.
  const arrive = () => { const n = it(), [, w, h] = SHOTS.find(([name]) => n.src.endsWith(name)); if (n.tagName === 'VIDEO') { Object.assign(n, { videoWidth: w, videoHeight: h, duration: 40, currentTime: n.currentTime || 0 }); p.fire(n, 'loadedmetadata'); } else { Object.assign(n, { naturalWidth: w, naturalHeight: h }); p.fire(n, 'load'); } };
  const place = () => { const n = it(), [x, y, k] = n.style.transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number); return { x, y, w: parseFloat(n.style.width) * k, h: parseFloat(n.style.height) * k }; };
  const touch = (type, id, x, y) => p.fire(over, type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y });
  const thumb = i => p.$('tkThread').querySelectorAll('.tk-pic')[i];
  return { s, p, over, it, arrive, place, touch, thumb, steps, key: (key, more) => p.fire(over, 'keydown', { key, ...more }), async show(i) { await p.click(thumb(i)); arrive(); } };
}
const close = (a, b, why, d = 0.01) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= d, `${why}: ${a} is not ${b}`));

test('a picture in the conversation opens over the window from its original file, never in a tab, and Escape returns to it', async () => {
  const g = await gallery();
  g.p.type('Half a thought');
  Object.assign(g.p.ctx, { scrollY: 120, scrollTo: ({ top }) => { g.p.ctx.scrollY = top; } });
  await g.show(0);
  g.p.ctx.scrollY = 0; // the page drew itself anew under the picture and lost its place
  assert.equal(g.over.hidden, false);
  assert.equal(g.it().src, 'http://pc:4999/view/ok/before-0a1b2c3d.png', 'the file itself, on its own origin');
  close(Object.values(g.place()), [0, 45, 1440, 810], 'fitted in the middle');
  assert.equal(g.p.ctx.location.hash, '#/p/app/overview', 'the page behind is the same one');
  assert.equal(g.steps.length, 1, 'Back has something to close');
  assert.equal(g.p.$('tk').inert, true);
  assert.equal(g.over.querySelectorAll('a').length, 0, 'nothing here leads to another tab');
  g.key('Escape');
  assert.equal(g.over.hidden, true);
  assert.equal(g.over.children.length, 0);
  assert.equal(g.p.doc.activeElement, g.thumb(0), 'the focus is where it was');
  assert.equal(g.p.say.value, 'Half a thought');
  assert.equal(g.p.ctx.scrollY, 120, 'the page is where it was');
});

test('the wheel zooms around the pointer, up to four times real size, and the page never gets it', async () => {
  const g = await gallery();
  await g.show(0);
  const at = [1040, 370], under = () => { const l = g.place(); return [(at[0] - l.x) / l.w, (at[1] - l.y) / l.h]; }, was = under();
  for (let i = 0; i < 5; i++) assert.ok(g.p.fire(g.over, 'wheel', { deltaY: -100, deltaMode: 0, clientX: at[0], clientY: at[1] }).stopped, 'kept from the page');
  assert.ok(g.place().w > 3000);
  close(under(), was, 'the same detail is under the pointer', 1e-6);
  assert.ok(g.p.fire(g.over, 'wheel', { deltaY: -5, deltaMode: 0, ctrlKey: true, clientX: at[0], clientY: at[1] }).stopped, 'a trackpad’s pinch too');
  for (let i = 0; i < 20; i++) g.key('+');
  close([g.place().w], [2560 * 4], 'four times');
  // pulled as far as it goes, it still covers the place it had when it fitted
  g.p.fire(g.over, 'pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
  g.p.fire(g.over, 'pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 90000, clientY: 90000 });
  g.p.fire(g.over, 'pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 90000, clientY: 90000 });
  close([g.place().x, g.place().y], [0, 45], 'it can’t be lost');
  g.key('0');
  close(Object.values(g.place()), [0, 45, 1440, 810], '0 fits it again');
});

test('two fingers zoom around what is between them; fitted, one finger down closes it and a small pull does not', async () => {
  const g = await gallery();
  await g.show(0);
  const was = (l => [(700 - l.x) / l.w, (400 - l.y) / l.h])(g.place());
  g.touch('pointerdown', 1, 650, 400); g.touch('pointerdown', 2, 750, 400);
  g.touch('pointermove', 1, 500, 420); g.touch('pointermove', 2, 800, 420);
  close([g.place().w], [1440 * 3], 'three times as far apart, three times as big', 0.5);
  close((l => [(650 - l.x) / l.w, (420 - l.y) / l.h])(g.place()), was, 'the detail stays between the fingers', 1e-6);
  g.touch('pointerup', 1, 500, 420); g.touch('pointerup', 2, 800, 420);
  g.touch('pointerdown', 1, 600, 200); g.touch('pointermove', 1, 600, 500); g.touch('pointerup', 1, 600, 500);
  assert.equal(g.over.hidden, false, 'zoomed in, a finger down moves it');
  g.key('0');
  g.touch('pointerdown', 1, 600, 200); g.touch('pointermove', 1, 600, 250); g.touch('pointerup', 1, 600, 250);
  assert.equal(g.over.hidden, false);
  g.touch('pointerdown', 1, 600, 200); g.touch('pointermove', 1, 600, 400); g.touch('pointerup', 1, 600, 400);
  assert.equal(g.over.hidden, true);
});

test('next keeps the detail when the shape is the same, and starts fitted when it isn’t', async () => {
  const g = await gallery();
  await g.show(0);
  g.p.fire(g.over, 'wheel', { deltaY: -300, deltaMode: 0, clientX: 1000, clientY: 300 });
  const was = g.place();
  g.key('ArrowRight');
  assert.ok(g.over.querySelectorAll('.zm-it').length === 2, 'the one before stays until the next can be drawn');
  g.arrive();
  assert.match(g.it().src, /after/); assert.equal(g.over.querySelectorAll('.zm-it').length, 1);
  close(Object.values(g.place()), Object.values(was), 'the same detail in the same place');
  g.key('ArrowRight'); g.arrive();
  close(Object.values(g.place()), [495, 0, 450, 900], 'a tall one fits');
});

test('a message or a refresh while it is open changes nothing: the same picture, zoom, video and place in the thread', async () => {
  const g = await gallery();
  const calls = [];
  Element_.prototype.play = function () { calls.push('play'); this.paused = false; return Promise.resolve(); };
  Element_.prototype.pause = function () { calls.push('pause'); this.paused = true; };
  try {
    await g.show(3);
    const v = g.it();
    assert.equal(v.tagName, 'VIDEO'); assert.equal(v.hasAttribute('controls'), false, 'our own controls, not the browser’s');
    v.currentTime = 12;
    g.p.fire(g.over, 'wheel', { deltaY: -200, deltaMode: 0, clientX: 900, clientY: 300 });
    const how = v.style.transform, y = g.p.box.scrollTop, src = v.src;
    for (let i = 0; i < 6; i++) g.s.say('app', { text: `News ${i}` });
    await g.p.pass(4000);
    assert.match(g.p.words(), /News 5/, 'the thread has it');
    assert.equal(g.it(), v); assert.equal(v.isConnected, true);
    assert.deepEqual([v.style.transform, v.src, v.currentTime], [how, src, 12]);
    assert.deepEqual(calls, ['play'], 'played once, never stopped or started again');
    assert.equal(g.p.box.scrollTop, y, 'the conversation behind did not follow the news');
    assert.equal(g.p.ctx.Talk.holds(null), true, 'and the page won’t reload itself for a new version');
    g.key(' ');
    assert.equal(calls.at(-1), 'pause');
    g.key(' '); g.key('Escape');
    assert.equal(calls.at(-1), 'pause', 'closed, it is no longer heard');
    assert.equal(g.p.$('tkJump').textContent, '6 new', 'what came meanwhile is one press away');
  } finally { delete Element_.prototype.play; delete Element_.prototype.pause; }
});

test('a picture or video that can’t be loaded says so, and goes on saying so until you close it or step on', async () => {
  const g = await gallery(), note = () => { const n = g.over.querySelector('.zm-note'); return n.hidden ? '' : n.textContent; };
  for (const i of [0, 3]) {
    await g.p.click(g.thumb(i));
    g.p.fire(g.it(), 'error');
    await g.p.settle();
    assert.match(note(), /can’t be shown right now/);
    await g.p.pass(5000);
    assert.match(note(), /can’t be shown right now/, 'nothing writes over it');
    if (i) { g.key('ArrowLeft'); g.arrive(); assert.equal(note(), '', 'the one beside it is fine'); }
    g.key('Escape');
  }
});

test('after a day the links have run out: what is in the conversation opens from the newest one, without a reload', async () => {
  // As lib/dashboard.mjs writes them: when it runs out, in base 36, then the signature.
  const g = await gallery(), links = day => g.s.said.app[0].files.forEach(f => { f.url = `/chat/${day}.sig/app/${f.name}`; }), at = (day, i) => `http://pc:4999/chat/${day}.sig/app/${SHOTS[i][0]}`;
  const reopen = async () => { await g.p.ctx.Talk.open('site'); await g.p.settle(); await g.p.ctx.Talk.open('app'); await g.p.settle(); };
  links('mabc'); await reopen();
  await g.show(0);
  assert.equal(g.it().src, at('mabc', 0));
  g.key('Escape');
  links('mabd'); await reopen(); // the conversation was opened again and has new ones
  for (const i of [0, 1, 3]) { await g.show(i); assert.equal(g.it().src, at('mabd', i), 'one opened before, and the ones beside it'); g.key('Escape'); }

  links('mabe'); await g.p.pass(4000); // it stayed open: news brings no new link for what came before
  await g.show(1); g.key('Escape');
  const n = g.p.bubbles().length;
  await g.p.click(g.thumb(3));
  assert.equal(g.it().src, at('mabd', 3));
  g.p.fire(g.it(), 'error');
  await g.p.settle();
  assert.equal(g.it().src, at('mabe', 3), 'it asks for a new link by itself');
  g.arrive();
  assert.equal(g.over.querySelector('.zm-note').hidden, true);
  g.key('ArrowLeft'); g.p.fire(g.it(), 'error'); await g.p.settle(); g.arrive();
  assert.equal(g.it().src, at('mabe', 2), 'the one beside it too');
  assert.equal(g.p.bubbles().length, n, 'the thread has what it had');
});

test('a picture’s name never becomes markup when it is open', async () => {
  const bad = '"><img src="x" onerror="alert(1)">', g = await gallery({ 'before-0a1b2c3d.png': bad });
  await g.show(0);
  assert.equal(g.over.querySelectorAll('img').length, 1);
  assert.equal(g.it().getAttribute('alt'), bad);
  assert.equal(g.over.getAttribute('aria-label'), bad);
});

test('an Inbox item’s pictures open the same way, a gate’s too, and its pages keep their tab', async () => {
  const s = server(), p = await opened(s);
  const link = (path, cap) => `<a href="http://pc:4999${path}" target="_blank" class="frame"><span class="frame-cap"><b>${cap}</b></span></a>`;
  p.$('view').innerHTML = `<div class="frames">${link('/ask/sig/app/A-1/one.png', 'One')}${link('/view/sig/app/design/screens/two.png', 'Two')}${link('/view/sig/app/design/index.html', 'All')}</div>`;
  const [one, two, all] = p.$('view').querySelectorAll('a'), over = p.$('tkOver'), press = n => p.fire(n, 'click', { button: 0 });
  assert.ok(press(one).stopped, 'no tab');
  assert.equal(over.hidden, false);
  assert.equal(over.querySelector('[data-zm="talk"]').hidden, false);
  p.fire(over, 'keydown', { key: 'ArrowRight' });
  assert.equal(over.querySelectorAll('.zm-it').at(-1).src, two.getAttribute('href'), 'the two of them, a step apart');
  p.fire(over, 'keydown', { key: 'Escape' });
  assert.ok(press(two).stopped);
  assert.equal(over.querySelector('[data-zm="talk"]').hidden, true, 'the lead can’t be pointed at a gate’s file by name');
  p.fire(over, 'keydown', { key: 'Escape' });
  assert.ok(!press(all).stopped, 'a page is not a picture');
});

// ── Pictures on the project map (Talk.look): the map opens them as the conversation does ──
async function map(opts) {
  const s = server(), p = await page(s, new Map(), opts), back = p.past(), said = [];
  p.doc.documentElement.dataset.motion = 'reduce';
  p.$('view').innerHTML = '<div class="pm-canvas" tabindex="0"></div>';
  const canvas = p.$('view').querySelector('.pm-canvas'), over = p.$('tkOver');
  const item = (name, say) => ({ a: 'app', id: `A-1/${name}`, src: `http://pc:4999/view/ok/${name}`, title: name, on: 'map', ...(say && { say: () => say(name) }) });
  const it = () => over.querySelectorAll('.zm-it').at(-1);
  return { s, p, back, said, canvas, over, item, it, key: key => p.fire(over, 'keydown', { key }), talk: () => p.click(over.querySelector('[data-zm="talk"]')) };
}

test('the map opens its own list of pictures over the window, and closing returns the keyboard to the map', async () => {
  const g = await map();
  g.p.ctx.Talk.look([g.item('one.png'), g.item('two.png')], 0, { left: 10, top: 10, width: 100, height: 80 });
  assert.equal(g.over.hidden, false);
  assert.match(g.it().src, /one\.png$/);
  g.key('ArrowRight');
  assert.match(g.it().src, /two\.png$/);
  g.key('Escape'); await g.back();
  assert.equal(g.over.hidden, true);
  assert.equal(g.p.doc.activeElement, g.canvas);
});

test('Talk about this on a picture with its own say: the picture closes first, then say runs, and its message box stays', async () => {
  for (const phone of [false, true]) {
    const g = await map({ phone });
    const say = name => { g.said.push({ name, shut: g.over.hidden }); g.p.ctx.Talk.open('app'); if (phone) g.p.say.focus(); };
    g.p.ctx.Talk.look([g.item('one.png', say), g.item('two.png', say)], 0, g.canvas);
    g.key('ArrowRight');
    await g.talk(); await g.talk(); // a second press before the picture has gone
    assert.deepEqual(g.said, [], 'not while the picture is still there');
    await g.back();
    assert.deepEqual(g.said, [{ name: 'two.png', shut: true }], 'once, for the one on screen');
    assert.equal(g.p.$('tk').hidden, false, `the talk stays open${phone ? ' on a phone' : ''}`);
    assert.equal(g.p.doc.activeElement, g.p.say, 'the message box keeps the keyboard');
    assert.equal(g.p.$('tkWith').textContent, '', 'say does the talking: nothing was added for it');
    g.p.ctx.Talk.look([g.item('one.png', say)], 0, g.canvas);
    g.key('Escape'); await g.back();
    assert.equal(g.said.length, 1, 'closing it any other way says nothing');
  }
});

test('a picture without a say of its own is still put into the message', async () => {
  const g = await map();
  g.p.ctx.Talk.look([g.item('one.png')], 0, g.canvas);
  await g.talk(); await g.back();
  assert.equal(g.over.hidden, true);
  assert.match(g.p.$('tkWith').textContent, /one\.png/);
});

test('the page loads the talk before app.js, and writing in it does not stop the page’s own news', () => {
  assert.ok(INDEX.indexOf('src="talk.js"') > 0 && INDEX.indexOf('src="talk.js"') < INDEX.indexOf('src="app.js"'));
  assert.ok(INDEX.includes('href="talk.css"') && INDEX.indexOf('href="talk.css"') < INDEX.indexOf('href="phone.css"'), 'phone.css still has the last word');
  const start = APP.indexOf('function busy() {'), busy = APP.slice(start, APP.indexOf('\n}\n', start) + 2);
  const ask = inTalk => { const ctx = { document: { activeElement: { tagName: 'TEXTAREA', closest: x => (x === '#tk' && inTalk ? {} : null) }, querySelector: () => null } }; vm.createContext(ctx); return vm.runInContext(`${busy}; busy()`, ctx); };
  assert.equal(ask(true), false);
  assert.equal(ask(false), true, 'any other box still holds the redraw');
});

// ── The marks for an unread message, and the light of a mark that waits (R-32, R-33) ──
// The bars as app.js's renderChrome draws them, as far as the marks look: it draws them again on every screen.
function bars(p, { needs = 0, quiet = 0 } = {}) {
  const n = needs || quiet;
  p.$('rail').classList.add('hf-rail'); p.$('tabs').classList.add('tabbar'); // as in index.html
  p.ctx.getComputedStyle = () => ({ getPropertyValue: k => (k === '--dur-pulse' ? '2400ms' : '') });
  p.$('side').innerHTML = `<a class="brand" href="#/inbox">Atelier</a><a class="nav-item" href="#/inbox" aria-label="Inbox">Inbox<span class="count${needs ? ' is-needs' : ''}">${n || ''}</span></a><a class="nav-item" href="#/p/app/overview" aria-label="app, lead on">app<span class="count"></span></a><a class="nav-item" href="#/p/site/overview" aria-label="site, lead on">site<span class="count"></span></a>`;
  p.$('rail').innerHTML = `<a class="brand" href="#/inbox">A</a><a href="#/inbox" aria-label="Inbox">${n ? `<span class="rc${needs ? ' is-needs' : ''}">${n}</span>` : ''}</a><a href="#/p/app/overview" aria-label="app, lead on"></a><a href="#/p/site/overview" aria-label="site, lead on"></a>`;
  p.$('tabs').innerHTML = `<a href="#/inbox" aria-label="Inbox">Inbox${n ? `<span class="badge-n${needs ? '' : ' is-quiet'}">${n}</span>` : ''}</a><a href="#/office">Office</a><a href="#/projects">Projects</a>`;
  p.ctx.document.title = `${n ? `(${n}) ` : ''}Inbox · Atelier`;
  p.ctx.Talk.marks();
}
const news = (p, unread, newest, queue = []) => Object.assign(p.ctx.state, { chatUnread: unread, chatNewest: newest, queue });
const marksIn = p => ['side', 'rail', 'tabs'].flatMap(bar => p.$(bar).querySelectorAll('.tk-bub, .count.is-needs, .rc.is-needs, .badge-n'));
const breath = n => n.style.getPropertyValue('--glow-at');
const bubbleIn = (p, bar, href) => p.$(bar).querySelector(`a[href="${href}"]`)?.querySelector('.tk-bub')?.textContent;
const APP_ROW = '#/p/app/overview', SITE_ROW = '#/p/site/overview';
// The light reads the clock, which pass() doesn't move.
const at = (p, ms) => { p.ctx.Date = class extends Date { static now() { return ms; } }; };

test('a lead’s message raises a numbered mark on the sidebar, rail, Talk tab, page and tab title, and seeing it clears them', async () => {
  const s = server(), p = await page(s);
  s.say('site', { text: 'One' }); s.say('site', { text: 'Two' });
  p.$('view').innerHTML = `<button type="button" class="tk-open" data-talk="site">Talk</button><a class="pj" href="${SITE_ROW}" data-id="site" aria-label="site"><span class="pj-name"><b>site</b></span></a>`;
  news(p, { site: 2 }, { site: 't2' });
  bars(p);
  assert.deepEqual([bubbleIn(p, 'side', SITE_ROW), bubbleIn(p, 'rail', SITE_ROW), bubbleIn(p, 'side', APP_ROW)], ['2', '2', undefined]);
  assert.equal(p.$('tabs').querySelector('.tk-tab').querySelector('.tk-bub').textContent, '2');
  assert.equal(p.$('tabs').querySelector('.tk-tab').getAttribute('aria-label'), 'Talk, 2 unread messages from your leads');
  assert.equal(p.$('side').querySelector(`a[href="${SITE_ROW}"]`).getAttribute('aria-label'), 'site, lead on, 2 unread messages from the lead');
  assert.equal(p.$('view').querySelector('.tk-open').querySelector('.tk-bub').textContent, '2');
  assert.equal(p.$('view').querySelector('.pj-name').querySelector('.tk-bub').textContent, '2');
  assert.equal(p.ctx.document.title, '💬2 Inbox · Atelier');
  assert.equal(p.$('msgLive').textContent, '2 unread messages from your leads');
  p.ctx.Talk.marks();
  assert.equal(p.$('side').querySelectorAll('.tk-bub').length, 1, 'drawn once');
  assert.equal(p.ctx.document.title, '💬2 Inbox · Atelier', 'and named once');

  await p.ctx.Talk.open('site');
  await p.settle();
  assert.equal(s.said.site[1].seenAt, 'now', 'seen in the conversation, on the server, for every device');
  for (const bar of ['side', 'rail', 'tabs']) assert.equal(p.$(bar).querySelectorAll('.tk-bub').length, 0, bar);
  assert.equal(p.$('view').querySelectorAll('.tk-bub').length, 0);
  assert.equal(p.ctx.document.title, 'Inbox · Atelier');
  assert.equal(p.$('msgLive').textContent, '');
  assert.equal(p.$('side').querySelector(`a[href="${SITE_ROW}"]`).getAttribute('aria-label'), 'site, lead on');
});

test('a waiting mark’s light never starts over: every mark, screen and reload is at the same point of the breath', async () => {
  const s = server(), kept = new Map(), p = await page(s, kept);
  const red = [{ key: 'gate:app:1', needs: true }], start = 2400 * 700000000;
  at(p, start + 500);
  news(p, { site: 1 }, { site: 't1' }, red);
  bars(p, { needs: 1 });
  assert.equal(marksIn(p).length, 6, 'a message and a red count in each bar');
  assert.deepEqual([...new Set(marksIn(p).map(breath))], ['-500ms'], 'all together');
  const kept1 = marksIn(p)[0];
  at(p, start + 900);
  p.ctx.Talk.marks();
  assert.equal(breath(kept1), '-500ms', 'a mark that stays is left alone, or it would jump');
  await p.pass(60000);
  bars(p, { needs: 1 }); // another screen, a minute on: drawn again
  assert.equal(marksIn(p).length, 6, 'still there, however long it waits');
  assert.deepEqual([...new Set(marksIn(p).map(breath))], ['-900ms'], 'and carries on');

  const again = await page(s, kept); // a reload
  at(again, start + 2400 * 5 + 1200);
  news(again, { site: 1 }, { site: 't1' }, red);
  bars(again, { needs: 1 });
  assert.deepEqual([...new Set(marksIn(again).map(breath))], ['-1200ms']);

  news(again, {}, {}, []); // read, and decided
  bars(again, { quiet: 4 });
  assert.deepEqual(marksIn(again).map(n => n.className || n.getAttribute('class')), ['badge-n is-quiet'], 'only the grey count is left');
});

test('the mark in the head of a conversation keeps its light when the head is written again', async () => {
  const s = server(), p = await page(s), start = 2400 * 700000000;
  at(p, start + 300);
  news(p, { site: 1 }, { site: 't1' });
  bars(p);
  await p.ctx.Talk.open('app');
  await p.settle();
  const mark = p.$('tkWho').querySelector('.tk-bub');
  assert.equal(breath(mark), '-300ms');
  at(p, start + 1000);
  p.$('tkHead')._h = ''; // as when the lead's state changes
  p.ctx.Talk.marks();
  assert.equal(p.$('tkWho').querySelector('.tk-bub'), mark, 'the same element');
  assert.equal(breath(mark), '-300ms');
  assert.equal(mark.dataset.len, '1');
});

test('a project’s name in the side bar keeps its one line beside a mark, and a grey count is a whole number of pixels wide too', async () => {
  const s = server(), p = await page(s);
  news(p, { site: 14 }, { site: 't1' });
  bars(p, { quiet: 12 });
  const row = p.$('side').querySelector(`a[href="${SITE_ROW}"]`), name = row.querySelector('.tk-name');
  assert.equal(name.textContent, 'site');
  assert.deepEqual(row.children.map(n => n.getAttribute('class')), ['tk-name', 'tk-bub msg', 'count'], 'the name, the message, the count');
  p.ctx.Talk.marks();
  assert.equal(row.querySelectorAll('.tk-name').length, 1, 'boxed once');
  assert.ok(p.$('side').querySelector(`a[href="${APP_ROW}"]`).querySelector('.tk-name'), 'also with no message, so nothing shifts when one comes');
  const grey = p.$('side').querySelector('a[href="#/inbox"] .count');
  assert.equal(grey.dataset.len, '2');
  assert.equal(breath(grey), '', 'and it has no light');
  const css = read('dashboard/talk.css');
  assert.match(css, /\.nav-item \.tk-name \{[^}]*min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
  for (const len of [1, 2, 3]) assert.match(css, new RegExp(`^\\.nav-item \\.count\\[data-len="${len}"\\] \\{ width: \\d+px;`, 'm'));
});

test('a new message is said once: not again on another screen or a reload, also with storage blocked', async () => {
  for (const kept of [new Map(), { get: () => undefined, set() {}, delete() {} }]) {
    const s = server(), p = await page(s, kept);
    p.doc.hidden = true;
    news(p, { app: 1 }, { app: 't1' });
    bars(p);
    assert.equal(p.$('msgLive').textContent, '', 'nothing while the tab is hidden');
    assert.equal(p.ctx.document.title, '💬1 Inbox · Atelier', 'the tab title says so meanwhile');
    p.doc.hidden = false;
    bars(p);
    assert.equal(p.$('msgLive').textContent, '1 unread message from your leads');
    p.$('msgLive').textContent = 'said';
    bars(p);
    assert.equal(p.$('msgLive').textContent, 'said');
    if (!(kept instanceof Map)) continue;
    const again = await page(s, kept);
    news(again, { app: 1 }, { app: 't1' });
    bars(again);
    assert.equal(again.$('msgLive').textContent, '');
  }
});

test('a red number’s light is drawn from its own digits, and follows them when the number changes', async () => {
  const s = server(), p = await page(s);
  news(p, { site: 1 }, { site: 't1' });
  bars(p, { needs: 14 });
  assert.deepEqual([['side', '.count'], ['rail', '.rc'], ['tabs', '.badge-n']].map(([bar, m]) => p.$(bar).querySelector(m).dataset.n), ['14', '14', '14']);
  assert.equal(p.$('side').querySelector('.tk-bub').dataset.n, undefined, 'a message’s light is its bubble’s');
  const kept = p.$('side').querySelector('.count');
  kept.textContent = '128'; // the same element, written again by a refresh
  p.ctx.Talk.marks();
  assert.equal(kept.dataset.n, '128');
});

// Every line of talk.css that draws a red number or its light (the message beside one has a line of its own).
const redRules = css => css.split('\n').filter(l => /\.count\.is-needs|\.rc\.is-needs|\.badge-n:not\(\.is-quiet\)/.test(l) && !/^\.nav-item \.msg:has/.test(l));

test('a red number has nothing round it: only digits, lit by copies of themselves (R-33)', () => {
  const rules = redRules(read('dashboard/talk.css')), all = rules.join('\n');
  for (const place of ['.nav-item .count.is-needs', '.hf-rail .rc.is-needs', '.tabbar .badge-n:not(.is-quiet)']) assert.ok(rules.some(l => l.includes(place) && /::before/.test(l)), place);
  assert.doesNotMatch(all, /box-shadow|border(?!-box)|outline|filter|gradient/, 'no ring, edge or blurred shape');
  const grounds = [...all.matchAll(/background(?:-color)?: ([^;]+);/g)].map(m => m[1]);
  assert.deepEqual([...new Set(grounds)], ['none'], 'the disc of the rail and the phone tabs is taken away');
  assert.match(all, /content: attr\(data-n\)/);
  assert.match(all, /text-shadow: /);
});

test('the light: for ever, moving only by transform and opacity, steady with reduced motion, red only for what needs you', () => {
  const css = read('dashboard/talk.css'), red = redRules(css);
  for (const name of ['tk-glow', 'tk-lit', 'tk-swell']) {
    assert.ok(css.includes(`animation: ${name} var(--dur-pulse) ease-in-out var(--glow-at, 0ms) infinite;`), `${name}: one shared breath`);
    const frames = css.match(new RegExp(`@keyframes ${name} \\{(.*)\\}`))[1];
    for (const [, prop] of frames.matchAll(/([a-z-]+):/g)) assert.ok(['opacity', 'transform'].includes(prop), `${name}: ${prop}`);
  }
  for (const mark of ['.tk-bub', '.count.is-needs']) {
    const steady = css.split('\n').filter(l => /reduce/.test(l) && l.includes(`${mark}`) && /::before/.test(l));
    assert.equal(steady.length, 2, `${mark}: the device’s setting, and the dashboard’s own`);
    steady.forEach(l => assert.match(l, /animation: none; opacity: \.[3-9]/));
  }
  assert.match(css, /^\.tk-bub \{ --glow: var\(--ink\)/m);
  assert.ok(red.some(l => /color: var\(--needs\)/.test(l)));
  red.forEach(l => assert.doesNotMatch(l, /tk-bub/, 'a message is never red'));
  assert.doesNotMatch(css, /is-ringing|tk-ring/);
});

test('the message bubble’s light stays as the owner accepted it (R-33)', () => {
  const css = read('dashboard/talk.css').replace(/\r/g, '');
  assert.match(css, /^\.tk-bub::before \{ content: ""; position: absolute; z-index: -1; inset: 2px; border-radius: inherit; background: var\(--glow\); box-shadow: 0 0 8px 4px var\(--glow\);/m);
  assert.ok(css.includes('@keyframes tk-glow { 0%, 100% { opacity: .2; transform: scale(.95); } 50% { opacity: .7; transform: scale(1.25); } }'));
  assert.ok(css.includes('\n.nav-item .msg:has(+ .count.is-needs)::before { box-shadow: 0 0 6px 2px var(--glow); }'));
});

test('the message mark is ink with a tail, not red, lilac or green; app.js marks after it has named the tab', () => {
  const css = read('dashboard/talk.css'), mine = css.split('\n').filter(l => /^\.tk-bub/.test(l)).join('\n');
  assert.match(mine, /\.tk-bub \{[^}]*background: var\(--ink\)/);
  assert.match(mine, /\.tk-bub::after \{[^}]*clip-path/);
  assert.doesNotMatch(mine, /--needs|--active|--done/);
  assert.ok(APP.indexOf('document.title = `${k && now.waiting') < APP.indexOf('Talk.marks(); // new messages'));
});
