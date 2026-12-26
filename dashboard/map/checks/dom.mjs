// A made-up page, just enough of one to open the map in node: elements, a canvas pen that keeps its matrix, timers.
// Why: the suite has no browser and no dependencies, but the map's promises (nothing jumps, text is never HTML, leaving
// cleans up) must be tested on every run. It lays nothing out: sizes of elements are fixed, so what needs real boxes is
// checked by checks/run.mjs and checks/use.mjs in a real browser.
class Style { constructor() { this.p = {}; } setProperty(k, v) { this.p[k] = String(v); } getPropertyValue(k) { return this.p[k] || ''; } }
const simple = (s) => { // tag, .class, [attr], [attr=value], :not(...), :last-child
  const parts = []; let rest = s.trim(), m;
  while (rest) {
    if ((m = /^:not\(([^)]*)\)/.exec(rest))) { const f = simple(m[1]); parts.push((e) => !f(e)); }
    else if ((m = /^\.([\w-]+)/.exec(rest))) { const c = m[1]; parts.push((e) => e.classList.contains(c)); }
    else if ((m = /^\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]/.exec(rest))) { const [, k, v] = m; parts.push((e) => (v === undefined ? e.hasAttribute(k) : e.getAttribute(k) === v)); }
    else if ((m = /^:last-child/.exec(rest))) parts.push((e) => e.parentNode?.children.at(-1) === e); else if ((m = /^:focus-visible/.exec(rest))) parts.push(() => false);
    else if ((m = /^[a-z][\w]*/.exec(rest))) { const t = m[0]; parts.push((e) => e.tag === t); } else throw new Error(`dom.mjs doesn't know the selector ${s}`);
    rest = rest.slice(m[0].length);
  }
  return (e) => parts.every((f) => f(e));
};
const fits = (e, sel) => sel.split(/,(?![^(]*\))/).some((one) => { const l = one.trim().split(/\s+(?![^[(]*[\])])/).map(simple); if (!l.at(-1)(e)) return false; let i = l.length - 2; for (let p = e.parentNode; p && i >= 0; p = p.parentNode) if (p.tag && l[i](p)) i--; return i < 0; });

export function page({ w = 1440, h = 900, touch = false, reduce = true } = {}) {
  const was = {}, html = [], live = new Set(), size = { w, h };
  class Target { constructor() { this.on = new Map(); }
    addEventListener(t, f, o = {}) { if (o.signal?.aborted) return; const l = this.on.get(t) || this.on.set(t, new Set()).get(t); l.add(f); live.add(f); o.signal?.addEventListener('abort', () => { l.delete(f); live.delete(f); }); }
    dispatch(t, e = {}) { const ev = { type: t, target: this, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, timeStamp: performance.now(), ...e }; for (let n = this; n; n = n.parentNode) { for (const f of n.on?.get(t) || []) f(ev); n['on' + t]?.(ev); if (ev.stopped) break; } return ev; } }
  class El extends Target {
    constructor(tag) { super(); this.tag = tag; this.childNodes = []; this.parentNode = null; this.style = new Style(); this.attr = {}; this.hidden = false; this.scrollTop = 0; this.value = ''; const self = this;
      this.dataset = new Proxy({}, { get: (_, k) => self.attr['data-' + k] ?? undefined, set: (_, k, v) => { self.attr['data-' + k] = String(v); return true; } });
      this.classList = { contains: (c) => self.names.includes(c), add: (...c) => { self.names = [...new Set([...self.names, ...c])]; }, remove: (...c) => { self.names = self.names.filter((x) => !c.includes(x)); }, toggle: (c, on = !self.names.includes(c)) => { self.classList[on ? 'add' : 'remove'](c); return on; } }; this.names = []; }
    get className() { return this.names.join(' '); } set className(v) { this.names = v.split(' ').filter(Boolean); }
    get children() { return this.childNodes.filter((c) => c instanceof El); } get firstChild() { return this.childNodes[0] || null; }
    get textContent() { return this.childNodes.map((c) => (c instanceof El ? c.textContent : c)).join(''); } set textContent(v) { for (const c of this.children) c.parentNode = null; this.childNodes = v === '' ? [] : [String(v)]; }
    set innerHTML(v) { html.push(v); const e = new El('svg'); e.markup = v; this.content = { firstChild: e }; }
    append(...l) { for (const c of l) { if (c instanceof El) { c.remove(); c.parentNode = this; this.childNodes.push(c); } else this.childNodes.push(String(c)); } } replaceChildren(...l) { this.textContent = ''; this.append(...l); }
    remove() { const p = this.parentNode; if (p) p.childNodes = p.childNodes.filter((c) => c !== this); this.parentNode = null; } replaceWith(...l) { const p = this.parentNode, i = p.childNodes.indexOf(this); for (const c of l) c.parentNode = p; p.childNodes.splice(i, 1, ...l); this.parentNode = null; }
    setAttribute(k, v) { this.attr[k] = String(v); } getAttribute(k) { return this.attr[k] ?? (this[k] !== undefined && typeof this[k] !== 'object' ? String(this[k]) : null); } hasAttribute(k) { return k in this.attr; }
    contains(e) { for (; e; e = e.parentNode) if (e === this) return true; return false; } matches(s) { return fits(this, s); } closest(s) { for (let e = this; e?.tag; e = e.parentNode) if (fits(e, s)) return e; return null; }
    querySelectorAll(s) { const out = [], go = (e) => { for (const c of e.children) { if (fits(c, s)) out.push(c); go(c); } }; go(this); return out; } querySelector(s) { return this.querySelectorAll(s)[0] || null; }
    focus() { document.activeElement = this; } blur() { document.activeElement = document.body; } select() {} click() { this.dispatch('click'); } animate() {} setPointerCapture() {} scrollTo({ top }) { this.scrollTop = top; } scrollIntoView() {}
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; } getContext() { return (this.pen ||= new Pen()); }
    get clientWidth() { return size.w; } get clientHeight() { return size.h; } get offsetWidth() { return 220; } get offsetHeight() { return 120; } get offsetTop() { return 0; } get offsetLeft() { return 0; } get offsetParent() { return this.parentNode; } get scrollHeight() { return 0; }
  }
  class Pen { constructor() { this.m = [1, 0, 0, 1, 0, 0]; this.stack = []; this.font = '10px x'; this.globalAlpha = 1; this.textAlign = 'left'; }
    save() { this.stack.push([this.m, this.font, this.globalAlpha, this.textAlign]); } restore() { [this.m, this.font, this.globalAlpha, this.textAlign] = this.stack.pop(); }
    setTransform(...m) { this.m = m; } getTransform() { const [a, b, c, d, e, f] = this.m; return { a, b, c, d, e, f }; }
    mul(a2, b2, c2, d2, e2, f2) { const [a, b, c, d, e, f] = this.m; this.m = [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f]; }
    translate(x, y) { this.mul(1, 0, 0, 1, x, y); } scale(x, y) { this.mul(x, 0, 0, y, 0, 0); } rotate(t) { this.mul(Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0); }
    measureText(t) { return { width: t.length * 0.47 * parseFloat(/([\d.]+)px/.exec(this.font)[1]) }; } }
  for (const k of ['fillRect', 'strokeRect', 'fill', 'stroke', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'roundRect', 'clip', 'setLineDash', 'fillText', 'strokeText', 'drawImage']) Pen.prototype[k] = () => {};
  class Path2D {} for (const k of ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'closePath', 'arc', 'ellipse', 'roundRect']) Path2D.prototype[k] = () => {};
  const asked = []; class Image extends El { constructor() { super('img'); this.naturalWidth = 400; this.naturalHeight = 300; } get src() { return this.url || ''; } set src(v) { this.url = v; if (v) { asked.push(v); setImmediate(() => this.onload?.()); } } }
  class Watch { observe() { live.add(this); } disconnect() { live.delete(this); } }
  const document = new Target(); Object.assign(document, { createElement: (t) => new El(t), documentElement: new El('html'), body: new El('body') }); document.activeElement = document.body; document.documentElement.append(document.body); document.body.parentNode = null;
  const window = new Target(), store = new Map(), put = (k, v) => { was[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); };
  for (const [k, v] of Object.entries({ window, document, Path2D, Image, ResizeObserver: Watch, MutationObserver: Watch, devicePixelRatio: 1, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, matchMedia: (q) => ({ matches: /reduced-motion/.test(q) ? reduce : /coarse|hover: none/.test(q) ? touch : false }), getComputedStyle: (e) => ({ getPropertyValue: (k) => e.style.getPropertyValue(k) || (/font|hand/.test(k) ? k.slice(2) : '#888') }), requestAnimationFrame: (f) => setImmediate(() => f(performance.now())), cancelAnimationFrame: (i) => clearImmediate(i) })) put(k, v);
  const box = new El('div'); document.body.append(box);
  return { box, html, asked, store, live, size, document, window, end() { for (const [k, d] of Object.entries(was)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } };
}
