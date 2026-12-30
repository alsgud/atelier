// What the owner approves is always what was on screen when they pressed (task d35v; the charter: "what I approve is
// exactly what I saw"). Task 5dte found that the background refresh gave an open Inbox item its new version but redrew
// only the list beside it: the old words stayed, and Approve sent the new version, which the server accepted.
// Here the whole of dashboard/app.js runs on a small stand-in page and clock. For every kind of item, in the Inbox and
// on the project and task pages: a press before the page has heard of a change names the old version (the server refuses
// it), a change redraws the item and says so, a press in the moment after that does nothing, and a later one names the
// version on screen. Also Face ID, the open Face ID window, Try again, notes, picked answers and "Run it?". The last
// test is 5dte's own case against a real dashboard on a made-up project in a throwaway ATELIER_HOME.
//   node --test test/ui-drawn-version.test.mjs        (APP_JS=<file> runs it on another app.js)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const SRC = fs.readFileSync(process.env.APP_JS || new URL('../dashboard/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SHELL = /<body[^>]*>([\s\S]*?)<script/.exec(fs.readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8'))[1];
const APP = new vm.Script(SRC, { filename: 'app.js' });

// ---------- a stand-in page: just enough of a browser for app.js ----------
const VOID = new Set(['img', 'input', 'br', 'hr', 'use', 'path', 'link', 'meta']);
const decode = s => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[k]);
const encode = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const camel = s => s.replace(/-(\w)/g, (_, c) => c.toUpperCase()), kebab = s => s.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);

function makeDom() {
  const doc = { hidden: false, activeElement: null, listeners: [] };
  class Text { constructor(t) { this.data = t; this.parentNode = null; } get textContent() { return this.data; } get outer() { return encode(this.data); } }
  class El {
    constructor(tag) { this.tag = tag; this.attrs = {}; this.childNodes = []; this.parentNode = null; this.listeners = []; this.style = new Proxy({ setProperty() {}, removeProperty() {}, getPropertyValue: () => '' }, { set: () => true }); if (tag === 'template') this.content = new El('#fragment'); }
    get tagName() { return this.tag.toUpperCase(); }
    get children() { return this.childNodes.filter(n => n instanceof El); }
    get parentElement() { return this.parentNode; }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get childElementCount() { return this.children.length; }
    get nextElementSibling() { const s = this.parentNode?.children || []; return s[s.indexOf(this) + 1] || null; }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === doc.documentElement; }
    get dataset() { return new Proxy(this, { get: (e, k) => e.attrs[`data-${kebab(String(k))}`], set: (e, k, v) => { e.attrs[`data-${kebab(k)}`] = String(v); return true; }, deleteProperty: (e, k) => { delete e.attrs[`data-${kebab(k)}`]; return true; } }); }
    get classList() { const e = this, get = () => (e.attrs.class || '').split(/\s+/).filter(Boolean), put = l => { e.attrs.class = [...new Set(l)].join(' '); }; return { add: (...c) => put([...get(), ...c]), remove: (...c) => put(get().filter(x => !c.includes(x))), contains: c => get().includes(c), toggle: (c, on = !get().includes(c)) => put(on ? [...get(), c] : get().filter(x => x !== c)) }; }
    get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
    set textContent(t) { this.childNodes = []; if (t !== '') this.put([new Text(String(t))]); }
    get innerText() { return this.textContent; }
    get innerHTML() { return this.childNodes.map(n => n.outer).join(''); }
    set innerHTML(h) { const to = this.content || this; to.childNodes.forEach(n => { n.parentNode = null; }); to.childNodes = []; to.put(parse(String(h))); if (doc.activeElement && !doc.activeElement.isConnected) doc.activeElement = doc.body; }
    get outer() { return `<${this.tag}${Object.entries(this.attrs).map(([k, v]) => ` ${k}="${encode(v)}"`).join('')}>${VOID.has(this.tag) ? '' : `${this.innerHTML}</${this.tag}>`}`; }
    get outerHTML() { return this.outer; }
    // form fields: what the page drew (default) and what the owner has made of it
    get defaultValue() { return this.tag === 'textarea' ? this.textContent : this.attrs.value ?? ''; }
    set defaultValue(v) { if (this.tag === 'textarea') this.textContent = v; else this.attrs.value = v; }
    get value() { return this.typed ?? this.defaultValue; }
    set value(v) { this.typed = String(v); }
    get checked() { return this.on ?? 'checked' in this.attrs; }
    set checked(v) { this.on = !!v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) { delete this.attrs[k]; }
    put(nodes, at = this.childNodes.length) { for (const n of nodes) { n.remove ? n.remove() : 0; n.parentNode = this; } this.childNodes.splice(at, 0, ...nodes); }
    append(...n) { this.put(n.map(x => (typeof x === 'string' ? new Text(x) : x))); }
    prepend(...n) { this.put(n, 0); }
    before(...n) { this.parentNode.put(n, this.parentNode.childNodes.indexOf(this)); }
    after(...n) { this.parentNode.put(n, this.parentNode.childNodes.indexOf(this) + 1); }
    remove() { const p = this.parentNode; if (!p) return; const held = this.contains(doc.activeElement); p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; if (held) doc.activeElement = doc.body; }
    replaceWith(...n) { this.before(...n); this.remove(); }
    insertAdjacentHTML(where, h) { const n = parse(h); if (where === 'afterbegin') this.put(n, 0); else if (where === 'beforeend') this.put(n); else if (where === 'beforebegin') this.before(...n); else this.after(...n); }
    cloneNode() { return parse(this.outer)[0]; }
    contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
    matches(sel) { return match(this, sel, this); }
    closest(sel) { for (let e = this; e instanceof El; e = e.parentNode) if (match(e, sel, this)) return e; return null; }
    querySelectorAll(sel) { const out = []; const walk = e => e.children.forEach(c => { if (match(c, sel, this)) out.push(c); walk(c); }); walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0 }; }
    focus() { if (this.isConnected) doc.activeElement = this; }
    blur() { doc.activeElement = doc.body; }
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
    addEventListener(type, f) { this.listeners.push([type, f]); }
    removeEventListener() {}
    scrollIntoView() {}
    animate() { return { finished: Promise.resolve() }; }
    fire(type, extra = {}) {
      const e = { type, target: this, preventDefault() {}, stopPropagation() { this.stopped = true; }, ...extra };
      for (let n = this; n && !e.stopped; n = n.parentNode) n.listeners.filter(([t]) => t === type).forEach(([, f]) => f(e));
      if (!e.stopped) doc.listeners.filter(([t]) => t === type).forEach(([, f]) => f(e));
    }
    // A press as a browser does it: nothing on a disabled button, focus, then click, then the form's submit.
    click() { if (this.disabled) return; this.focus(); this.fire('click'); if (this.isConnected && this.attrs.type === 'submit') this.closest('form')?.fire('submit'); }
  }
  for (const k of ['id', 'title', 'placeholder', 'href', 'name', 'type', 'src', 'role']) Object.defineProperty(El.prototype, k, { get() { return this.attrs[k] ?? ''; }, set(v) { this.attrs[k] = String(v); } });
  Object.defineProperty(El.prototype, 'className', { get() { return this.attrs.class ?? ''; }, set(v) { this.attrs.class = v; } });
  for (const k of ['hidden', 'disabled', 'open']) Object.defineProperty(El.prototype, k, { get() { return k in this.attrs; }, set(v) { if (v) this.attrs[k] = ''; else delete this.attrs[k]; } });

  function parse(html) {
    const root = new El('#fragment'); let at = root;
    for (const m of html.matchAll(/<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+|<)/g)) {
      const [, close, tag, attrs, self, text] = m;
      if (text) { const t = new Text(decode(text)); t.parentNode = at; at.childNodes.push(t); }
      else if (close) { let e = at; while (e !== root && e.tag !== close.toLowerCase()) e = e.parentNode; if (e !== root) at = e.parentNode; }
      else if (tag) {
        const e = new El(tag.toLowerCase());
        for (const [, k, a, b, c] of attrs.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) e.attrs[k.toLowerCase()] = decode(a ?? b ?? c ?? '');
        e.parentNode = at; at.childNodes.push(e);
        if (!self && !VOID.has(e.tag)) at = e;
      }
    }
    root.childNodes.forEach(n => { n.parentNode = null; });
    return root.childNodes;
  }
  // Splits at a character outside brackets.
  const split = (s, re) => { const out = ['']; let d = 0; for (const c of s) { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; if (!d && re.test(c)) out.push(''); else out[out.length - 1] += c; } return out; };
  function one(e, sel, scope) {
    for (const [, tag, id, cls, attr, op, , val, fn, , arg] of sel.matchAll(/([\w*-]+)|#((?:\\.|[\w-])+)|\.([\w-]+)|\[([\w-]+)(?:([\^$*]?=)("?)([^\]"]*)"?)?\]|:([\w-]+)(\(((?:[^()]|\([^()]*\))*)\))?/g)) {
      if (tag && tag !== '*' && e.tag !== tag.toLowerCase()) return false;
      if (id && e.attrs.id !== id.replace(/\\/g, '')) return false;
      if (cls && !e.classList.contains(cls)) return false;
      if (attr) { const v = e.attrs[attr], want = (val || '').replace(/\\(.)/g, '$1'); if (v === undefined || (op === '=' && v !== want) || (op === '^=' && !v.startsWith(want))) return false; }
      if (fn === 'not' && match(e, arg, scope)) return false;
      if (fn === 'is' && !match(e, arg, scope)) return false;
      if (fn === 'scope' && e !== scope) return false;
      if (fn === 'checked' && !e.checked) return false;
      if (['hover', 'focus-visible', 'focus', 'has'].includes(fn)) return false;
    }
    return true;
  }
  function match(e, sel, scope) {
    return split(sel, /,/).some(s => {
      const parts = split(s.trim().replace(/\s*>\s*/g, ' > '), /\s/).filter(Boolean);
      const go = (n, i) => {
        if (i < 0) return true;
        if (parts[i] === '>') return n.parentNode instanceof El && one(n.parentNode, parts[i - 1], scope) && go(n.parentNode, i - 2);
        for (let p = n.parentNode; p instanceof El; p = p.parentNode) if (one(p, parts[i], scope) && go(p, i - 1)) return true;
        return false;
      };
      return one(e, parts.at(-1), scope) && go(e, parts.length - 2);
    });
  }
  const html = doc.documentElement = new El('html');
  doc.body = new El('body'); html.append(doc.body);
  doc.body.innerHTML = SHELL;
  doc.activeElement = doc.body;
  Object.assign(doc, {
    getElementById: id => html.querySelector(`#${id}`), createElement: t => new El(t), createElementNS: (_, t) => new El(t),
    querySelector: s => html.querySelector(s), querySelectorAll: s => html.querySelectorAll(s),
    addEventListener: (t, f) => doc.listeners.push([t, f]), removeEventListener() {},
    createTreeWalker: () => ({ nextNode: () => null }), createRange: () => ({}), // nothing has a size here, so no words to keep clear of
  });
  return doc;
}

// ---------- the page, over a server that holds one version of each item ----------
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
function open(hash, server) {
  const doc = makeDom(), timers = [], sent = [];
  let clock = Date.parse('2026-12-28T10:00:00Z'), n = 0;
  class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(clock); } static now() { return clock; } }
  const answer = (status, body) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) });
  const page = {
    document: doc, location: { hash, search: '', protocol: 'https:', hostname: 'atelier.test', port: '', reload: () => { page.reloads++; } }, reloads: 0,
    history: { replaceState: (a, b, h) => { page.location.hash = h; } }, navigator: { credentials: { get: async () => { page.faces++; await (page.face = page.duringFace?.()); return { id: 'k', response: { clientDataJSON: [], authenticatorData: [], signature: [] } }; } } },
    faces: 0, isSecureContext: true, PublicKeyCredential: class {}, innerHeight: 800, innerWidth: 1440, scrollY: 0, scrollTo() {},
    matchMedia: q => ({ matches: /reduced-motion/.test(q), addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '', position: 'static' }),
    localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {}, URLSearchParams, URL, Intl, atob, btoa, console,
    CSS: { escape: s => String(s).replace(/[^\w-]/g, c => `\\${c}`) }, Date: Clock, performance, queueMicrotask,
    NodeFilter: { SHOW_TEXT: 4 }, MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    requestAnimationFrame: f => page.setTimeout(f, 16), cancelAnimationFrame: id => page.clearTimeout(id),
    setTimeout: (f, ms = 0) => { timers.push({ id: ++n, at: clock + ms, f }); return n; },
    clearTimeout: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setInterval: (f, ms) => { const again = () => { timers.push({ id: ++n, at: clock + ms, f: () => { again(); f(); } }); }; again(); return n; }, clearInterval() {},
    fetch: async (url, opts = {}) => {
      const body = opts.body && JSON.parse(opts.body);
      if (url === '/api/action') { if (page.offline) throw new TypeError('Failed to fetch'); sent.push(body); }
      return answer(...await server(url, body));
    },
  };
  page.window = page.self = page;
  vm.createContext(page);
  APP.runInContext(page);
  return Object.assign(page, {
    sent, doc, $: s => doc.querySelector(s), text: s => doc.querySelectorAll(s).map(e => e.textContent).join(' '),
    // Let time go by, running what comes due in order.
    pass: async ms => {
      const end = clock + ms;
      await settle();
      for (;;) {
        const next = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        clock = Math.max(clock, next.at); next.f(); await settle();
      }
      clock = Math.max(clock, end); // time also goes by while Face ID is up (page.duringFace)
    },
    press: async s => { const b = doc.querySelector(s); assert.ok(b, `${s} is on screen`); b.click(); await settle(); },
    type: (s, words) => { const b = doc.querySelector(s); assert.ok(b, `${s} is on screen`); b.focus(); b.value = words; b.selectionStart = b.selectionEnd = words.length; b.fire('input'); return b; },
  });
}

const SUMMARY = { waiting: 1, needsNow: 0, working: 0, decidedToday: 0, spentToday: 0, plan: {}, atLimit: [], projects: { shop: { waiting: 1, needsNow: 0, working: 0, spentToday: 0, dayLimit: 10, spentTotal: 0, tasks: {}, outcomes: { met: 0, of: 0 }, checks: { passing: 0, of: 0 } } } };
const PROJECT = { alias: 'shop', lead: { running: true }, tasks: [], events: [], criteria: [], findings: [], messages: [], asks: [], reviews: {}, gates: {}, docs: { charter: '' }, versions: {}, team: { agents: [] }, budget: { day: 10, task: 5 }, rulings: [] };
// The server: `now` is what waits there; an action naming any other version is refused, as lib/dashboard.mjs does.
function world({ queue = [], project = {}, task = null, passkeys = [] } = {}) {
  const w = {
    queue, project: { ...PROJECT, ...project }, task, passkeys, version: () => w.queue[0]?.version, done: [], face: false, grace: null, adopt: undefined,
    serve: async (url, body) => {
      if (url.startsWith('/api/overview')) return [200, { summary: SUMMARY, projects: [w.project], queue: w.queue, decidedToday: [], passkeys: w.passkeys, version: 'x', graceUntil: w.grace }];
      if (url.startsWith('/api/project/')) return [200, w.project];
      if (url.startsWith('/api/task/')) return [200, w.task];
      if (url === '/api/passkey/options') { w.signs = body; return [200, { challenge: 'AA', rpId: 'atelier.test', credentialIds: ['AA'] }]; }
      if (url !== '/api/action') return [404, {}];
      const now = w.version(body);
      if (body.version !== undefined && body.version !== now) return [409, { error: 'This changed since you opened it.', code: 'changed' }];
      if (w.face && !body.faceId && !(body.useGrace && body.version)) return [403, { error: 'Face ID needed', code: 'needs-face-id', signWith: { action: body.action, alias: 'shop', key: 'k', version: now }, graceUntil: w.grace }];
      w.done.push(body);
      return [200, { ok: true, result: 'ok', version: 'after' }];
    },
  };
  return w;
}

// ---------- every kind of Inbox item ----------
const AT = '2026-12-28T09:00:00Z';
const base = (kind, more) => ({ kind, project: 'shop', key: `${kind}:shop:1`, id: '1', title: `A ${kind}`, detail: '', at: AT, needs: false, ...more });
const ask = (kind, more) => W => base('ask', { ask: { id: 'A-1', kind, title: 'An ask', body: `${W} body`, thread: [], status: 'open', ...more } });
const round = W => ({ n: 2, goal: 'Order bread', status: 'proposed', why: `${W} reason`, items: [{ id: 'C-1', text: 'A line', status: 'ready' }], cost: 4, spent: 0, noResearch: 'small' });
// Each: the queue entry with its words, and what to do before pressing Approve.
const KINDS = {
  'a phase to approve (gate)': { q: W => base('gate', { phase: 'spec', detail: `${W} summary`, review: { doc: `${W} document`, files: 1 } }), note: 'yes' },
  'a phase to reopen': { q: W => base('gate-reopen', { phase: 'spec', why: `${W} reason`, by: 'the lead' }), note: 'yes' },
  'a used-up budget': { q: W => base('budget', { to: W === 'OLD' ? '15' : '30', limit: 10, spent: 11, split: {} }), words: W => (W === 'OLD' ? '$15' : '$30') },
  'an agent’s question': { q: W => base('question', { role: 'builder', context: `${W} context`, options: ['Red', 'Blue'], taskTitle: 'A task' }), note: 'Green' },
  'an outcome to judge': { q: W => base('owner-criterion', { title: `${W} outcome`, proof: null }) },
  'an auditor’s finding': { q: W => base('finding', { impact: `${W} impact`, severity: 'medium' }) },
  'a changed charter': { q: W => base('charter-tampered', { changes: [{ section: 'Making', removed: ['x'], added: [`${W} wording`] }], sectionsChanged: 1 }), note: 'yes' },
  'a charter to approve': { q: W => base('charter', { text: `# Charter\n\n${W} charter` }), note: 'yes' },
  'the lead’s charter draft': { q: W => base('charter', { text: `# Charter\n\n${W} charter`, draft: `# Charter\n\n${W} charter` }), note: 'yes', adopts: true },
  'an idle team': { q: W => base('team-idle', { why: [{ text: `${W} left` }], nudged: AT }) },
  'hidden tests': { q: W => base('holdout', { files: [`${W}.test.mjs`], command: 'node --test' }) },
  'a change to how tasks run': { q: W => base('run-change', { pending: true, what: 'suite', from: 'a', to: `${W} command` }) },
  'news of a change made': { q: W => base('run-change', { what: 'suite', from: 'a', to: `${W} command` }) },
  'news of a window closed': { q: W => base('screen-notice', { role: 'builder', app: `${W} app`, closed: true }) },
  'a window to allow': { q: W => base('screen', { role: 'builder', why: `${W} reason`, minutes: 5, taskTitle: 'A task' }) },
  'an outcome to approve': { q: W => base('criterion', { statement: `${W} outcome` }) },
  'several outcomes to approve': { q: W => base('criteria', { id: 'AC-1,AC-2', statements: [`${W} outcome`, 'Another'], versions: [`${W}1`, 'b'] }) },
  'a task plan': { q: W => base('plan', { role: 'builder', brief: `${W} brief`, iterations: 4, criteria: '' }) },
  'a dial to loosen': { q: W => base('dial', { dial: 'trust', current: 'strict', to: 'standard', why: `${W} reason` }) },
  'a lead’s approval': { q: ask('approval') },
  'a lead’s approval that runs a command': { q: W => ask('approval', { run: { command: `${W} --go`, shell: 'powershell', state: 'waiting' } })(W) },
  'a lead’s approval that starts plans': { q: W => ask('approval', { plans: [{ id: 'p1', title: `${W} plan`, status: 'planned' }] })(W) },
  'a lead’s question': { q: ask('question', { options: ['Red', 'Blue'] }), note: 'Green' },
  'feedback a lead wants': { q: ask('feedback'), note: 'Nice' },
  'a lead’s update': { q: ask('update') },
  'a lead’s reply': { q: W => ask('question', { reply: true, thread: [{ from: 'owner', text: 'Hm?' }, { from: 'lead', text: `${W} reply` }] })(W) },
  'something ready to try': { q: ask('approval', { reply: true, run: { state: 'done', command: 'x', shell: 's' } }) },
  'the next checklist': { q: W => base('checklist', { round: round(W) }) },
  'a picture note the lead changed': { q: W => base('picture-note', { id: 'N-1', text: `${W} wish`, thread: [{ from: 'lead', at: AT, text: 'Done' }], spot: { x: 0, y: 0, w: 1, h: 1 }, before: null, after: null }) },
  'a checklist line to review': { q: W => base('checklist-item', { item: { id: 'C-1', text: 'A line', how: `${W} way to try it` }, round: round('A') }) },
};
const at = (kind, W) => ({ ...KINDS[kind].q(W), version: `v-${W}` });
const words = (kind, W) => KINDS[kind].words?.(W) || W;
const SAID = /This changed since you opened it/;

test('every kind of item the Inbox draws is tried here', () => {
  const cases = [...SRC.slice(SRC.indexOf('  function item(q) {'), SRC.indexOf('  // Working now: the same busy agents')).matchAll(/^ {6}case '([\w-]+)':/gm)].map(m => m[1]);
  const tried = new Set(Object.keys(KINDS).map(k => KINDS[k].q('X').kind));
  // Nothing is sent from these three: they only tell.
  const tells = ['github', 'agent-signin', 'claude-app'];
  assert.deepEqual(cases.filter(k => !tried.has(k) && !tells.includes(k)), []);
});

for (const [kind, k] of Object.entries(KINDS)) {
  test(`Inbox, ${kind}: a press sends the version on screen, and a change is drawn and said first`, async () => {
    const w = world({ queue: [at(kind, 'OLD')] }), p = open('#/inbox', w.serve);
    await p.pass(100);
    const seen = () => p.text('.focus');
    assert.match(seen(), new RegExp(words(kind, 'OLD').replace('$', '\\$')));
    if (k.note) p.type('#note', k.note);

    // It changes, and the page hears of it: new words at once, said, with the note kept. A press now does nothing.
    w.queue = [at(kind, 'NEW')];
    await p.pass(15_000);
    assert.ok(seen().includes(words(kind, 'NEW')), 'the new words are drawn');
    assert.ok(!seen().includes(words(kind, 'OLD')), 'the old ones are gone');
    assert.match(p.text('.dock'), SAID);
    if (k.note) assert.equal(p.$('#note').value, k.note);
    await p.press('.dock [data-act="primary"]');
    await p.pass(20);
    assert.ok(p.$('.dock [data-act="primary"]'), 'still there to decide');

    // It changes again, but this time the owner presses before the page has heard: the version they saw goes.
    await p.pass(1200);
    w.queue = [{ ...at(kind, 'OLD'), version: 'v-LATER' }];
    if (k.adopts) w.version = b => b.version; // the draft's own text goes along and becomes the charter, so this one is never too old
    await p.press('.dock [data-act="primary"]');
    await p.pass(9000);
    assert.ok(p.sent.length && p.sent.every(b => b.version === 'v-NEW'), JSON.stringify(p.sent));
    if (k.adopts) {
      assert.deepEqual(w.done.map(b => b.action), ['charter-save', 'charter-approve']);
      assert.match(w.done[0].text, /NEW charter/, 'saved and approved: the draft on screen, not the later one');
      return;
    }
    assert.deepEqual(w.done, [], 'the server refused it');
    assert.ok(seen().includes(words(kind, 'OLD')), 'and the item is back as it is now');
    assert.match(p.text('.dock'), SAID);
    if (k.note) assert.equal(p.$('#note').value, k.note);

    // Read, and pressed: what is on screen is what goes.
    await p.pass(1200);
    p.sent.length = 0;
    await p.press('.dock [data-act="primary"]');
    await p.pass(8000);
    assert.deepEqual(p.sent.map(b => b.version), ['v-LATER']);
  });
}

test('outcomes decided one at a time each go at their own version', async () => {
  const kind = 'several outcomes to approve', w = world({ queue: [at(kind, 'OLD')] }), p = open('#/inbox', w.serve);
  await p.pass(100);
  await p.press('.dock [data-act="each"]');
  await p.pass(100);
  assert.match(p.text('.focus'), /OLD outcome/);
  w.queue = [at(kind, 'NEW')];
  await p.pass(15_000);
  assert.match(p.text('.focus'), /NEW outcome/);
  assert.match(p.text('.dock'), SAID);
  await p.pass(1200);
  await p.press('.dock [data-act="primary"]');
  await p.pass(8000);
  assert.deepEqual([p.sent[0].action, p.sent[0].id, p.sent[0].version], ['criterion', 'AC-1', 'NEW1']);
});

// ---------- what the owner is in the middle of ----------
const LEAD = 'a lead’s approval', RUN = 'a lead’s approval that runs a command';
const inbox = async (kind, more = {}) => { const w = world({ queue: [at(kind, 'OLD')], ...more }), p = open('#/inbox', w.serve); await p.pass(100); return { w, p }; };

test('a note being written stays in the very same box, caret and all, and open folds stay open', async () => {
  const { w, p } = await inbox('hidden tests');
  p.$('.focus-body details').open = true;
  w.queue = [at('hidden tests', 'NEW')];
  await p.pass(15_000);
  assert.ok(p.$('.focus-body details').open);

  const note = await inbox(LEAD);
  const box = note.p.type('#note', 'Fine, but');
  note.w.queue = [at(LEAD, 'NEW')];
  await note.p.pass(15_000);
  assert.match(note.p.text('.focus-body'), /NEW body/);
  assert.equal(note.p.$('#note'), box, 'the same box');
  assert.equal(note.p.doc.activeElement, box);
  assert.equal(box.value, 'Fine, but');
});

test('a refresh that changes nothing the owner reads says nothing and leaves the item alone', async () => {
  const { w, p } = await inbox(LEAD);
  const body = p.$('.focus-body');
  w.queue = [{ ...at(LEAD, 'OLD'), at: '2026-12-28T08:00:00Z' }, { ...at('a task plan', 'OLD') }];
  await p.pass(1);
  p.type('#note', 'x');
  await p.pass(30_000);
  assert.equal(p.$('.focus-body'), body);
  assert.doesNotMatch(p.text('.dock'), SAID);
});

test('a picked answer stays picked only while it still reads the same', async () => {
  const q = opts => ({ ...ask('question', { options: opts })('OLD'), version: `v-${opts.join()}` });
  const w = world({ queue: [q(['Red', 'Blue'])] }), p = open('#/inbox', w.serve);
  await p.pass(100);
  const pick = i => { const r = p.$(`input[name="ans"][value="${i}"]`); r.checked = true; r.fire('change'); };
  pick(1);
  w.queue = [q(['Blue', 'Green'])];
  await p.pass(15_000);
  assert.equal(p.$('input[name="ans"]:checked').value, '0', 'Blue, in its new place');
  w.queue = [q(['Green', 'Grey'])];
  await p.pass(15_000);
  assert.equal(p.$('input[name="ans"]:checked'), null, 'Blue is no longer an answer');
  await p.pass(1200);
  await p.press('.dock [data-act="primary"]');
  await p.pass(8000);
  assert.equal(p.sent.length, 0, 'and nothing is sent for it');
});

test('proof that changes under an outcome counts as a change, though its version stays the same', async () => {
  const q = notes => base('owner-criterion', { version: 'same', proof: { task: 't1', notes, files: [] } });
  const w = world({ queue: [q('It showed the first page.')] }), p = open('#/inbox', w.serve);
  await p.pass(100);
  w.queue = [q('It showed another page.')];
  await p.pass(15_000);
  assert.match(p.text('.focus'), /another page/);
  assert.match(p.text('.dock'), SAID);
});

test('an item decided elsewhere says so at once, even with a note half written', async () => {
  const { w, p } = await inbox(LEAD);
  p.type('#note', 'Fine, but');
  w.queue = [];
  await p.pass(15_000);
  assert.match(p.text('.dock'), /You decided this on another device/);
  assert.match(p.text('.dock'), /Fine, but/, 'the words are still there to copy');
  assert.equal(p.$('.dock [data-act="primary"]'), null);
});

test('“Run it?” is about the command it showed: a new one closes the question, and nothing runs', async () => {
  const { w, p } = await inbox(RUN);
  p.type('#note', 'no, wait');
  await p.press('.dock [data-act="primary"]');
  assert.match(p.text('.dock'), /Run the command anyway/);
  w.queue = [at(RUN, 'NEW')];
  await p.pass(15_000);
  assert.doesNotMatch(p.text('.dock'), /Run the command anyway/);
  assert.match(p.text('.focus'), /NEW --go/);
  assert.match(p.text('.dock'), SAID);
  assert.equal(p.$('#note').value, 'no, wait');
  // Asked again, about the new command, it still works.
  await p.pass(1200);
  await p.press('.dock [data-act="primary"]');
  await p.pass(1000);
  await p.press('.dock [data-act="primary"]');
  await p.pass(8000);
  assert.deepEqual([p.sent[0].version, p.sent[0].confirmed, p.sent[0].text], ['v-NEW', true, 'no, wait']);
});

test('a decision that comes back while a note is being written on the next item leaves that item alone', async () => {
  const second = { ...at('a task plan', 'OLD'), key: 'ask:shop:2', ...ask('approval')('SECOND'), version: 'v2' };
  second.key = 'ask:shop:2'; second.ask = { ...second.ask, id: 'A-2' };
  const w = world({ queue: [at(LEAD, 'OLD'), second] }), p = open('#/inbox', w.serve);
  await p.pass(100);
  p.type('#note', 'my first note');
  w.queue = [at(LEAD, 'NEW'), second];
  await p.press('.dock [data-act="primary"]');
  await p.pass(800);
  assert.match(p.text('.focus-body'), /SECOND body/);
  p.type('#note', 'my second note');
  await p.pass(7000);
  assert.equal(p.sent[0].version, 'v-OLD');
  assert.match(p.text('.focus-body'), /SECOND body/);
  assert.equal(p.$('#note').value, 'my second note');
  assert.match(p.text('#toasts'), /back in your Inbox/);
  p.$('.qitem[data-id="ask:shop:1"]').click();
  await p.pass(100);
  assert.match(p.text('.focus-body'), /NEW body/);
  assert.equal(p.$('#note').value, 'my first note');
});

test('Try again after a lost connection sends what is on screen, with the note', async () => {
  const { w, p } = await inbox(LEAD);
  p.type('#note', 'go on');
  p.offline = true;
  await p.press('.dock [data-act="primary"]');
  await p.pass(7000);
  p.offline = false;
  await p.press('[data-act="toast-retry"]');
  assert.equal(p.$('#note').value, 'go on');
  w.queue = [at(LEAD, 'NEW')]; // and it changes before they press
  await p.press('.dock [data-act="primary"]');
  await p.pass(7000);
  assert.deepEqual(p.sent.map(b => [b.version, b.text]), [['v-OLD', 'go on']]);
  assert.deepEqual(w.done, []);
});

test('the page doesn’t reload itself for a new dashboard version while a note is being written', async () => {
  const { w, p } = await inbox(LEAD);
  p.type('#note', 'half a');
  const serve = w.serve;
  let v = 'y';
  p.fetch = async url => { const [status, body] = await serve(url); return { ok: true, status, json: async () => ({ ...body, version: v }) }; };
  await p.pass(15_000);
  assert.equal(p.reloads, 0);
  p.$('#note').blur();
  await p.pass(15_000);
  assert.equal(p.reloads, 1);
});

// ---------- Face ID ----------
const PASSKEY = { passkeys: [{ id: 'k' }] };

test('Face ID signs the version on screen, and one that changes behind it is refused', async () => {
  const { w, p } = await inbox(RUN, PASSKEY);
  w.face = true;
  // It changes while Face ID is up, and the page hears of it: the item stays as it was pressed until Face ID is done.
  p.duringFace = async () => { w.queue = [at(RUN, 'NEW')]; await p.pass(16_000); assert.match(p.text('.focus-body'), /OLD body/); };
  await p.press('.dock [data-act="primary"]');
  await p.face;
  await p.pass(9000);
  assert.equal(p.faces, 1);
  assert.equal(w.signs.version, 'v-OLD');
  assert.ok(p.sent.every(b => b.version === 'v-OLD'));
  assert.deepEqual(w.done, []);
  assert.match(p.text('.focus-body'), /NEW body/);
  assert.match(p.text('.dock'), SAID);
});

test('a change before the tap is refused before Face ID is asked for', async () => {
  const { w, p } = await inbox(RUN, PASSKEY);
  w.face = true;
  w.queue = [at(RUN, 'NEW')];
  await p.press('.dock [data-act="primary"]');
  await p.pass(500);
  assert.equal(p.faces, 0);
  assert.match(p.text('.focus-body'), /NEW body/);
  assert.match(p.text('.dock'), /changed since you opened it/);
});

test('under the open Face ID window the version on screen goes too, at the tap and in the retry', async () => {
  const { w, p } = await inbox(RUN, { ...PASSKEY });
  w.face = true; w.grace = '2026-12-28T12:00:00Z';
  await p.pass(15_000);
  await p.press('.dock [data-act="primary"]');
  w.queue = [at(RUN, 'NEW')];
  await p.pass(9000);
  assert.equal(p.faces, 0);
  assert.ok(p.sent.length >= 2 && p.sent.every(b => b.version === 'v-OLD'), JSON.stringify(p.sent));
  assert.deepEqual(w.done, []);
});

test('post() and faceFirst() never take the version the server names for one the page did not draw', async () => {
  for (const grace of [null, '2026-12-28T12:00:00Z']) {
    const { p } = await inbox(LEAD, PASSKEY);
    const bodies = [];
    p.fetch = async (url, o) => { const b = JSON.parse(o.body); if (url === '/api/action') bodies.push(b); return { ok: false, status: 403, json: async () => ({ error: 'x', code: 'needs-face-id', graceUntil: grace, signWith: { action: b.action, alias: 'shop', key: 'k', version: 'newest' } }) }; };
    for (const version of [undefined, 'drawn']) for (const how of ['post', 'faceFirst']) {
      p.body = { action: 'plan-approve', id: '1', ...(version && { version }) };
      await assert.rejects(vm.runInContext(`${how}(body)`, p), e => e.status === 409 && e.code === (version ? 'changed' : 'no-version'));
    }
    assert.equal(p.faces, 0);
    assert.ok(bodies.every(b => b.version !== 'newest' && !b.useGrace && !b.faceId), JSON.stringify(bodies));
  }
});

// ---------- the project page ----------
const finding = (id, W) => ({ id, status: 'open', severity: 'medium', headline: `${W} headline ${id}`, impact: `${W} impact`, version: `${id}-${W}` });
const PNOTE = '.project [data-item] > [data-said]';
// The six-tab project page (atelier/cgwz) draws every finding that is the owner's call already open; today's page only the one opened.
const TABS = !SRC.includes('const LINE_WORD = ');

test('project page, a finding: the version on screen goes; a change is said with the note kept', async () => {
  const w = world({ project: { findings: [finding('F-1', 'OLD'), finding('F-2', 'OLD')] } }), p = open('#/p/shop/audits', w.serve);
  w.version = b => w.project.findings.find(f => f.id === b.id).version;
  await p.pass(100);
  p.$('details[data-key="f-F-1"]').open = true;
  const go = '[data-pa="finding"][data-id="F-1"][data-verdict="dismiss"]';
  p.type('#fn-F-1', 'fine on my phone');
  const before = p.$('#fn-F-1');
  await p.pass(30_000);
  assert.equal(p.$('#fn-F-1'), before, 'nothing changed, so nothing is redrawn under the note');

  w.project = { ...w.project, findings: [finding('F-1', 'NEW'), finding('F-2', 'NEW')] };
  await p.pass(15_000);
  assert.match(p.text('details[data-key="f-F-1"]'), /NEW headline/);
  assert.equal(p.doc.querySelectorAll(PNOTE).length, TABS ? 2 : 1, TABS ? 'said on both, for both are open' : 'said on the open one only');
  assert.match(p.text(PNOTE), SAID);
  assert.equal(p.$('#fn-F-1').value, 'fine on my phone');
  assert.equal(p.doc.activeElement, p.$('#fn-F-1'), 'still writing there');
  await p.press(go);
  assert.equal(p.sent.length, 0, 'an old press does nothing');

  await p.pass(1200);
  w.project = { ...w.project, findings: [finding('F-1', 'LATER'), finding('F-2', 'NEW')] };
  await p.press(go);
  await p.pass(100);
  assert.equal(p.sent[0].version, 'F-1-NEW');
  assert.deepEqual(w.done, []);
  assert.match(p.text('details[data-key="f-F-1"]'), /LATER headline/);
  assert.equal(p.$('#fn-F-1').value, 'fine on my phone');
  await p.pass(1200);
  await p.press(go);
  assert.deepEqual([w.done[0].version, w.done[0].note], ['F-1-LATER', 'fine on my phone']);
});

const charter = W => ({ docs: { charter: `${W} charter` }, versions: { charter: `c-${W}` } });
const APPROVE = '[data-pa-form="charter-approve"] [type="submit"]';

test('project page, the charter: approved at the version on screen; a change is said by the button', async () => {
  const w = world({ project: charter('OLD') }), p = open('#/p/shop/docs/charter', w.serve);
  w.version = b => (b.action === 'charter-approve' ? w.project.versions.charter : undefined);
  await p.pass(100);
  p.type('#ch-q', 'yes, this');
  w.project = { ...w.project, ...charter('NEW') };
  await p.pass(15_000);
  assert.equal(p.$('#ch-text').value, 'NEW charter');
  assert.equal(p.$('#ch-q').value, 'yes, this');
  assert.equal(p.doc.querySelectorAll(PNOTE).length, 1);
  assert.match(p.text(PNOTE), SAID);
  await p.press(APPROVE);
  assert.equal(p.sent.length, 0);
  await p.pass(1200);
  w.project = { ...w.project, ...charter('LATER') };
  await p.press(APPROVE);
  await p.pass(100);
  assert.equal(p.sent[0].version, 'c-NEW');
  assert.deepEqual(w.done, []);
  assert.equal(p.$('#ch-text').value, 'LATER charter');
  assert.equal(p.$('#ch-q').value, 'yes, this');
});

test('project page, the charter with the owner’s own words in it: they stay, and it says so', async () => {
  const w = world({ project: charter('OLD') }), p = open('#/p/shop/docs/charter', w.serve);
  await p.pass(100);
  p.type('#ch-text', 'My own words');
  w.project = { ...w.project, ...charter('NEW') };
  await p.pass(15_000);
  assert.equal(p.$('#ch-text').value, 'My own words');
  assert.equal(p.$('[data-pa-form="charter-save"]').dataset.v, 'c-OLD', 'a save now is refused, not written over the new text');
  assert.match(p.text(PNOTE), /changed while you were writing. Your words are still here/);
  const said = p.$(PNOTE).dataset.said;
  await p.pass(30_000);
  assert.equal(p.doc.querySelectorAll(PNOTE).length, 1);
  assert.equal(p.$(PNOTE).dataset.said, said, 'said once');
  // Their own save is no change to tell them about.
  const q = open('#/p/shop/docs/charter', w.serve);
  await q.pass(100);
  q.type('#ch-text', 'MINE charter');
  q.$('#ch-text').blur();
  w.project = { ...w.project, ...charter('MINE') };
  await q.pass(15_000);
  assert.equal(q.$(PNOTE), null);
});

// ---------- the task page ----------
const taskOf = (status, more) => ({ meta: { id: 't1', title: 'A task', project: 'shop', role: 'builder', status, iterations: '4', updated: AT }, body: 'x', progress: '', decisions: '', timeline: [], criteria: [], ...more });
const GO = '.task [data-dock] [data-go]';

test('task page, a plan: approved at the version on screen, also when it changes under Face ID', async () => {
  const plan = W => taskOf('planned', { body: `${W} brief`, planVersion: `p-${W}` });
  const w = world({ task: plan('OLD') }), p = open('#/t/t1', w.serve);
  w.version = () => w.task.planVersion;
  await p.pass(100);
  w.task = plan('NEW');
  await p.pass(15_000);
  assert.match(p.text('.task [data-dock]'), SAID);
  await p.press(GO);
  await p.pass(7000);
  assert.equal(p.sent.length, 0, 'an old press does nothing');
  w.task = plan('LATER');
  await p.press(GO);
  await p.pass(7000);
  assert.equal(p.sent[0].version, 'p-NEW');
  assert.deepEqual(w.done, []);
  assert.match(p.text('.task [data-dock]'), /changed since you opened it/);

  const f = world({ task: plan('OLD'), ...PASSKEY }), q = open('#/t/t1', f.serve);
  f.version = () => f.task.planVersion; f.face = true;
  await q.pass(100);
  q.duringFace = async () => { f.task = plan('NEW'); await q.pass(16_000); };
  await q.press(GO);
  await q.face;
  await q.pass(9000);
  assert.equal(f.signs.version, 'p-OLD');
  assert.ok(q.sent.every(b => b.version === 'p-OLD'));
  assert.deepEqual(f.done, []);
});

test('task page, a question: a change is drawn and said with the answer kept, and the answer goes as it reads', async () => {
  const asks = (W, options) => taskOf('needs-you', { ask: { title: `${W} question?`, context: '', options, version: `q-${W}` } });
  const w = world({ task: asks('OLD', ['Red', 'Blue']) }), p = open('#/t/t1', w.serve);
  w.version = () => w.task.ask.version;
  await p.pass(100);
  p.type('#t-own', 'Green');
  w.task = asks('NEW', ['Blue', 'Grey']);
  await p.pass(15_000);
  assert.match(p.text('.t-ask'), /NEW question/);
  assert.match(p.text('.task [data-dock]'), SAID);
  assert.equal(p.$('#t-own').value, 'Green');
  assert.equal(p.doc.activeElement, p.$('#t-own'));
  await p.press(GO);
  await p.pass(7000);
  assert.equal(p.sent.length, 0, 'an old press does nothing');
  await p.press(GO);
  await p.pass(7000);
  assert.deepEqual([w.done[0].version, w.done[0].text], ['q-NEW', 'Green']);

  // A picked answer goes as it was drawn, never as whatever holds that place in a newer list.
  const f = world({ task: asks('OLD', ['Red', 'Blue']) }), q = open('#/t/t1', f.serve);
  f.version = () => f.task.ask.version;
  await q.pass(100);
  q.$('input[name="t-ans"][value="1"]').checked = true;
  f.task = asks('NEW', ['Red', 'Grey']);
  await q.press(GO);
  await q.pass(7000);
  assert.deepEqual([q.sent[0].version, q.sent[0].text], ['q-OLD', 'Blue']);
  assert.deepEqual(f.done, []);
});

// ---------- 5dte's own case, on a real dashboard ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-drawn-'));
let server;
after(async () => {
  server?.closeAllConnections?.();
  await new Promise(r => (server ? server.close(r) : r()));
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  catch (e) { if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; }
});

test('on a real dashboard: an approval whose words change under the owner is not approved until they have seen them', async () => {
  Object.assign(process.env, { ATELIER_HOME: path.join(root, 'home'), ATELIER_NO_TICK: '1', GIT_AUTHOR_NAME: 'x', GIT_COMMITTER_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.invalid', GIT_COMMITTER_EMAIL: 'x@example.invalid' });
  const { paths, writeJson, HOME } = await import('../lib/home.mjs');
  assert.ok(HOME.startsWith(root), 'the throwaway home');
  const project = await import('../lib/project.mjs'), asks = await import('../lib/asks.mjs'), gitx = await import('../lib/git.mjs');
  const dashboard = await import('../lib/dashboard.mjs'), { freePair, started } = await import('./free-pair.mjs');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  gitx.must(repo, 'init', '-q', '-b', 'main'); gitx.must(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  fs.mkdirSync(paths.board, { recursive: true });
  writeJson(paths.repos, { bakery: repo });
  project.init('bakery');
  fs.writeFileSync(paths.tickLock, String(process.pid)); // holds the scheduler: nothing starts
  asks.ask('bakery', { kind: 'approval', title: 'Pick the blue', body: 'OLD WORDS. The shop page needs one colour before the builder can go on, and this is the one we suggest.', todo: 'Approve it' });
  const port = await freePair(), url = `http://127.0.0.1:${port}`, log = console.log;
  console.log = () => {};
  server = dashboard.serve({ port, tailscale: false });
  await started(server);
  console.log = log;
  const r = await fetch(`${url}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(dashboard.token())}`, redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const send = async (u, body) => { const x = await fetch(url + u, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json', 'x-atelier': '1' }, body: body && JSON.stringify(body) }); return [x.status, await x.json()]; };
  let busy = 0;
  const p = open('#/inbox', async (u, body) => { busy++; try { return await send(u.replace('/api/overview', '/api/overview?wait').replace('?wait?wait', '?wait'), body); } finally { busy--; } });
  // The stand-in clock outruns a real server: give each step the time its replies take.
  const idle = async () => { do { await new Promise(res => setTimeout(res, 40)); await settle(); } while (busy); };
  const change = async (from, to) => { const list = asks.all('bakery'); list[0].body = list[0].body.replace(from, to); writeJson(path.join(project.PROJECTS, 'bakery', 'asks.json'), list); await send('/api/action', { action: 'run-change-seen', project: 'bakery', id: 'nothing', version: 'x' }); };
  const status = () => asks.all('bakery')[0].status;
  await idle(); await p.pass(100); await idle();
  assert.match(p.text('.focus-body'), /OLD WORDS/);

  await change('OLD WORDS', 'NEW WORDS');
  await p.pass(15_000); await idle(); await p.pass(1); // the background refresh of 5dte's case
  assert.match(p.text('.focus-body'), /NEW WORDS/);
  await p.press('.dock [data-act="primary"]');
  await p.pass(900); await idle();
  assert.equal(status(), 'open', 'the old press did nothing');

  await p.pass(200);
  await change('NEW WORDS', 'NEWER WORDS');
  await p.press('.dock [data-act="primary"]');
  await p.pass(600); await idle(); await p.pass(6100); await idle(); await p.pass(1); await idle();
  assert.equal(status(), 'open', 'pressed on NEW WORDS while NEWER WORDS waits: refused');
  assert.match(p.text('.focus-body'), /NEWER WORDS/);
  await p.pass(1200);
  await p.press('.dock [data-act="primary"]');
  await p.pass(600); await idle(); await p.pass(6100); await idle();
  assert.equal(status(), 'answered', 'approved once it is what they see');
});
