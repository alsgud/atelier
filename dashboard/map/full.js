// Full: the fuller montage, everything on the table at once (R-30). A port of atelier/design/free-map/montage.js, with
// the agents' marks and the pictures a search brings along from its map.js.
// The owner's side is handwritten (ideas on paper, decisions straight on the board, their words in quotes), the team's
// side is printed (tags for work, sheets for papers, a sketched shape for each subject). Bright paper: still open.
import { V, $, el, hash, rnd, clamp, toScreen, sees, picture, photo, calm, need, step, target, windowMark, role } from './base.js';
import { stateOf, isFresh, isLive, look, about, what } from './things.js';
import { open } from './sheet.js';
import { point, tapped, light, pad, whole } from './map.js';

const SOFT = ['doc', 'task', 'piece'], WIDTH = () => (V.phone ? 14 : 17);
export const Full = {
  inside(o, x, y, room) { const a = (-o.tilt * Math.PI) / 180, dx = x - o.x, dy = y - o.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) < o.w / 2 + room && Math.abs(v) < o.h / 2 + room; },
  under(x, y, slack) { // the thing at this spot of the map: what lies on top first, then the nearest within reach
    const l = V.P.order; let best = null, d0 = 1e9;
    for (let i = l.length - 1; i >= 0; i--) if (l[i].g > 0.5 && this.inside(l[i], x, y, 0)) return l[i];
    for (const o of l) { const d = Math.hypot(o.x - x, o.y - y); if (o.g > 0.5 && d < d0 && this.inside(o, x, y, slack)) { d0 = d; best = o; } }
    return best;
  },

  /* A line as a hand draws it: never quite straight, gone over twice. */
  stroke(p, x1, y1, x2, y2, r, w = 1.6) { const d = Math.hypot(x2 - x1, y2 - y1), j = () => (r() - 0.5) * w * Math.min(3, 1 + d / 90); for (let i = 0; i < 2; i++) { p.moveTo(x1 + j(), y1 + j()); p.bezierCurveTo(x1 + (x2 - x1) * 0.35 + j() * 1.6, y1 + (y2 - y1) * 0.35 + j() * 1.6, x1 + (x2 - x1) * 0.7 + j() * 1.6, y1 + (y2 - y1) * 0.7 + j() * 1.6, x2 + j(), y2 + j()); } },
  round(p, w, h, r, square = 2) { for (let k = 0; k < 2; k++) { const n = 14, s = r() * 6.28, pt = Array.from({ length: n }, (_, i) => { const a = s + (i / n) * 6.283, c = Math.cos(a), q = Math.sin(a), e = 2 / square, m = 1 + (r() - 0.5) * 0.055; return [Math.sign(c) * Math.abs(c) ** e * (w / 2) * m, Math.sign(q) * Math.abs(q) ** e * (h / 2) * m]; }), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; p.moveTo(...mid(pt[n - 1], pt[0])); pt.forEach((a, i) => p.quadraticCurveTo(...a, ...mid(a, pt[(i + 1) % n]))); p.closePath(); } },
  shape(o) {
    const r = rnd(o.id + '.ink'), p = new Path2D(), { w, h } = o;
    if (o.kind === 'part') { this.round(p, w, h, r, 2 + r() * 1.3); const f = (o.fill = new Path2D()); for (let x = -w * 0.72; x < w * 0.72; x += h / 15) this.stroke(f, x - h * 0.24, h * 0.5, x + h * 0.24, -h * 0.5, r, 2); o.clip = new Path2D(); o.clip.ellipse(0, 0, w / 2 - 5, h / 2 - 5, 0, 0, 6.2832); }
    else if (o.kind === 'rule') this.stroke(p, -w / 2 + 4, h / 2 - 1, -w / 2 + w * (0.45 + r() * 0.4), h / 2 - 2 - r() * 3, r, 2.2);
    else if (o.kind === 'task') p.roundRect(-w / 2, -h / 2, w, h, [16, 5, 5, 16]);
    else if (o.kind === 'doc') { p.moveTo(-w / 2, -h / 2); p.lineTo(w / 2 - 17, -h / 2); p.lineTo(w / 2, -h / 2 + 17); p.lineTo(w / 2, h / 2); p.lineTo(-w / 2, h / 2); p.closePath(); }
    else if (o.kind === 'idea') { const c = o.n.open ? 5 : 3; p.moveTo(-w / 2, -h / 2 + r() * c); p.lineTo(w / 2 - r() * c, -h / 2); p.lineTo(w / 2, h / 2 - r() * c); p.quadraticCurveTo(0, h / 2 + 2 - r() * 4, -w / 2 + r() * c, h / 2); p.closePath(); }
    return (o.ink = p);
  },

  /* Which arrows always stand: between pictures and words of one subject, and what ties the board together, the
     strongest link each subject has to another one. Those already drawn stay when a later answer brings more. */
  setup(P) {
    const id = (l) => l.a.id + '>' + l.b.id, main = (l) => l.a.main && l.b.main, had = new Map((P.across || []).map((l) => [id(l), l])), tied = new Set();
    P.arrows ??= new Map(); P.rest = P.links.filter((l) => l.a.sub === l.b.sub && ['pic', 'said'].includes(l.a.kind) && ['pic', 'said'].includes(l.b.kind));
    const across = P.links.filter((l) => had.has(id(l))); for (const l of across) { tied.add(l.a.sub); tied.add(l.b.sub); }
    for (const s of P.subs) {
      if (had.size && tied.has(s.id)) continue;
      const l = P.links.filter((l) => !l.unsure && l.a.sub !== l.b.sub && (l.a.sub === s.id || l.b.sub === s.id)).sort((x, y) => main(y) - main(x) || y.n - x.n || Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) - Math.hypot(y.a.x - y.b.x, y.a.y - y.b.y))[0];
      if (l && !across.includes(l)) across.push(l);
    }
    P.across = across;
  },
  /* From the edge of one thing to the edge of the other, with a bow in it and a head. */
  arrow({ a, b }) {
    const key = a.id + '>' + b.id, had = V.P.arrows.get(key); if (had) return had;
    const r = rnd(a.id + b.id + '.arrow'), edge = (o, tx, ty) => { const dx = tx - o.x, dy = ty - o.y, s = Math.min((o.w / 2 + 7) / (Math.abs(dx) || 1e-6), (o.h / 2 + 7) / (Math.abs(dy) || 1e-6), 1); return [o.x + dx * s, o.y + dy * s]; };
    const bow = (r() - 0.5) * 0.5, mx = (a.x + b.x) / 2 - (b.y - a.y) * bow, my = (a.y + b.y) / 2 + (b.x - a.x) * bow, s = edge(a, mx, my), e = edge(b, mx, my), len = Math.hypot(e[0] - s[0], e[1] - s[1]), p = new Path2D(), head = new Path2D();
    for (let i = 0; i < 2; i++) { const j = () => (r() - 0.5) * 3; p.moveTo(s[0] + j(), s[1] + j()); p.quadraticCurveTo(mx + j() * 2, my + j() * 2, e[0], e[1]); }
    const an = Math.atan2(e[1] - my, e[0] - mx), q = a.main && b.main ? 30 : 13; for (const t of [2.62, -2.55]) { head.moveTo(e[0], e[1]); head.lineTo(e[0] + Math.cos(an + t) * q, e[1] + Math.sin(an + t) * q); }
    const m = { p, head, len: len * 1.25 + 20, hid: Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 }; V.P.arrows.set(key, m); return m;
  },

  lines(g, o, text, font, size, w, h, lead) { // wrapped once, made smaller until it fits its paper
    if (o.wrap?.key === font) return o.wrap; let px = size, rows;
    for (; px > 7; px -= 0.75) { g.font = `${px}px ${font}`; rows = ['']; for (const word of text.split(' ')) { const next = rows.at(-1) ? rows.at(-1) + ' ' + word : word; if (g.measureText(next).width > w && rows.at(-1)) rows.push(word); else rows[rows.length - 1] = next; } if (rows.length * px * lead <= h + 1 && rows.every((x) => g.measureText(x).width <= w + 1)) break; }
    return (o.wrap = { key: font, px, rows, lead: px * lead });
  },
  text(g, k, o, text, font, size, w, h, color, x = 0, y = 0, lead = 1.32, align = 'left') {
    const t = this.lines(g, o, text, font, size, w, h, lead), seen = t.px * k, x0 = align === 'center' ? x : x - w / 2, y0 = y - ((t.rows.length - 1) * t.lead) / 2; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
    if (seen < 4.2 && font === V.col.hand) { // too far away to read: a scribble, as handwriting looks from across a room
      g.globalAlpha *= 0.62; g.strokeStyle = color; g.lineWidth = t.px * 0.13; g.beginPath(); t.rows.forEach((r, i) => { const len = Math.min(w, r.length * t.px * 0.52), n = Math.max(3, Math.round(len / (t.px * 0.62))), y1 = y0 + i * t.lead; g.moveTo(x0, y1); for (let j = 1; j <= n; j++) g.lineTo(x0 + (len * j) / n, y1 + (j % 2 ? -1 : 1) * t.px * (0.14 + ((r.charCodeAt(j) || 7) % 5) * 0.05)); }); g.stroke(); return;
    }
    if (seen < 4.2) { g.globalAlpha *= 0.28; for (let i = 0; i < t.rows.length; i++) g.fillRect(align === 'center' ? x - w * 0.36 : x0, y0 + i * t.lead - t.px * 0.16, Math.min(w, t.rows[i].length * t.px * 0.5), t.px * 0.32); return; }
    g.font = `${t.px}px ${font}`; t.rows.forEach((r, i) => g.fillText(r, x0, y0 + i * t.lead));
  },

  draw(g, P) {
    const C = V.col, { x, y, k } = V.cam, d = V.dpr, faint = (l) => Math.min(l.a.a, l.b.a, l.a.g, l.b.g);
    g.setTransform(d, 0, 0, d, 0, 0); g.globalAlpha = 1; g.fillStyle = C.board; g.fillRect(0, 0, V.w, V.h); g.setTransform(k * d, 0, 0, k * d, (V.w / 2 - x * k) * d, (V.h / 2 - y * k) * d);
    g.lineCap = 'round'; g.lineJoin = 'miter'; g.strokeStyle = C.pencil; g.lineWidth = Math.max(1.8, 0.8 / k);
    for (const l of P.rest) { const m = this.arrow(l), q = faint(l); if (m.hid || q < 0.05) continue; g.globalAlpha = 0.75 * q; g.stroke(m.p); g.stroke(m.head); }
    g.lineWidth = Math.max(3.4, 1.3 / k); for (const l of P.across) { const m = this.arrow(l); g.globalAlpha = 0.6 * faint(l); g.stroke(m.p); g.stroke(m.head); }
    const t0 = performance.now(), front = (o) => o.l >= 0.02 || o === V.sel; let more = false; // measuring words is slow the first time: what doesn't fit in this frame comes in the next ones
    for (const o of P.order) if (!front(o)) { if (!o.wrap && o.kind !== 'pic' && !o.main && performance.now() - t0 > 20) { more = true; continue; } this.thing(g, o); }
    if (V.lines.length) {
      g.strokeStyle = C.chalk; g.lineWidth = Math.max(2.4, 1.5 / k) * (V.focus?.length > 1 && !V.trail ? 0.7 : 1); const q = V.lineIn, few = V.lines.length < 45, soft = !V.sel && V.focus?.length > 1;
      for (const l of V.lines) { const m = this.arrow(l); if (m.hid && !l.a.main && !l.b.main) continue; g.globalAlpha = (soft ? 0.38 : few ? 0.85 : 0.35) * Math.min(1, q * 2) * Math.min(l.a.g, l.b.g); if (l.unsure) g.setLineDash([9, 9]); else if (q < 1) g.setLineDash([m.len * q, m.len * 2]); g.stroke(m.p); g.setLineDash([]); if (q > 0.85 && few) g.stroke(m.head); }
    }
    for (const o of P.order) if (front(o)) this.thing(g, o);
    g.setTransform(d, 0, 0, d, 0, 0); strings(g); this.names(g, P); g.globalAlpha = 1; return more;
  },
  thing(g, o) {
    if (o.g < 0.02 || o.a < 0.02 || !sees(o.x, o.y, Math.max(o.w, o.h) * 0.75)) return;
    const { k } = V.cam, { w, h } = o, quiet = SOFT.includes(o.kind) && !o.lit && !(o.state && stateOf(o) !== 'done') ? clamp(0.5 + (k - 0.17) * 2.6, 0.5, 1) : 1, al = o.a * o.g * quiet, grow = (0.7 + 0.3 * o.g) * (1 + o.l * Math.min(0.16, 0.05 + 6 / (Math.max(w, h) * k)));
    g.save(); g.translate(o.x, o.y); g.rotate((o.tilt * (1 - o.l) * Math.PI) / 180); g.scale(grow, grow); g.globalAlpha = al;
    const still = V.zooming && o !== V.sel && o.l < 0.02 && this.ready(o, k); if (still) { g.drawImage(still, -w / 2 - 24, -h / 2 - 24, w + 48, h + 48); g.restore(); return; }
    this.face(g, o, k, al, grow);
    if (o === V.sel) { g.globalAlpha = 1; g.strokeStyle = V.col.ring; g.lineWidth = 2.5 / k / grow; g.strokeRect(-w / 2 - 9, -h / 2 - 9, w + 18, h + 18); }
    g.restore();
  },
  /* While you zoom, words are shown from pictures of themselves: setting hundreds of words afresh at every new size
     takes a tenth of a second a frame. They are made in spare moments, at two sizes. Standing still, words are words. */
  dress: (o) => `${stateOf(o)}${isFresh(o)}`,
  ready(o, k) { if (o.kind === 'pic' || o.main || k > (V.touch ? 1.3 : 0.8)) return null; const c = o.still?.[k < 0.27 ? 0 : 1]; return c && o.still.look === this.dress(o) ? c : null; },
  make(o) {
    o.still = [0.3, 0.7].map((q, i) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.ceil((o.w + 48) * q); c.height = Math.ceil((o.h + 48) * q); g.scale(q, q); g.translate(o.w / 2 + 24, o.h / 2 + 24); g.lineCap = 'round'; this.face(g, o, i ? 0.5 : 0.2, 1, 1); return c; }); o.still.look = this.dress(o);
  },
  spare() {
    clearTimeout(V.spare); if (V.view !== 'full') return;
    const left = V.P.all.filter((o) => !o.still && o.kind !== 'pic' && !o.main).sort((a, b) => Math.hypot(a.x - V.cam.x, a.y - V.cam.y) - Math.hypot(b.x - V.cam.x, b.y - V.cam.y)); let i = 0;
    const some = () => { if (V.view !== 'full' || !V.root) return; if (V.tween || V.glide || V.moving) { V.spare = setTimeout(some, 200); return; } const t = performance.now(); while (i < left.length && performance.now() - t < 5) this.make(left[i++]); if (i < left.length) V.spare = setTimeout(some, 24); }; V.spare = setTimeout(some, 350);
  },
  face(g, o, k, al, grow) {
    const C = V.col, { w, h } = o, ink = o.kind === 'pic' || o.kind === 'said' || o.kind === 'piece' ? null : o.ink || this.shape(o);
    const shade = (s) => { if (k > 0.13) g.drawImage(V.shade, -w / 2 - 16 * s, -h / 2 - 9 * s, w + 32 * s, h + 38 * s); };
    const s = o.state && stateOf(o), hot = s === 'working' || s === 'review' ? C.active : s === 'stuck' ? C.needs : null;
    if (o.kind === 'pic') {
      const im = picture(o, w * k * grow); shade(1 + o.l); g.fillStyle = C.photo; g.fillRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10); if (im) g.drawImage(im, -w / 2, -h / 2, w, h); else { g.fillStyle = C.sheet; g.fillRect(-w / 2, -h / 2, w, h); }
      if (o.big > 0) { g.fillStyle = C.tape; g.save(); g.translate((hash(o.id) % 60) - 30, -h / 2 - 3); g.rotate(((hash(o.id) % 9) - 4) / 50); g.fillRect(-32, -10, 64, 20); g.restore(); }
    } else if (o.kind === 'part') {
      const wide = Math.max(1, WIDTH() / (o.s * k)); g.scale(wide, wide); g.fillStyle = C.board; g.globalAlpha = al * 0.88; g.fill(ink); g.globalAlpha = al * 0.4; g.save(); g.clip(o.clip); g.strokeStyle = C.line; g.lineWidth = 1.6; if (k > 0.16) g.stroke(o.fill); g.restore(); g.globalAlpha = al; g.strokeStyle = C.chalk2; g.lineWidth = Math.max(2.4, 1.2 / k / wide); g.stroke(ink);
    } else if (o.kind === 'idea') {
      const open = o.n.open; shade(open ? 1 : 0.6); g.fillStyle = open ? C.paper : C.old; g.fill(ink); g.strokeStyle = C.edge; g.lineWidth = 1.5; g.stroke(ink); this.text(g, k, o, o.short, C.hand, (open ? 21 : 15) * o.s, w - 26 * o.s, h - 18, open ? C.paperInk : C.oldInk, 0, 0, 1.36);
      if (isFresh(o)) this.tick(g, C, w / 2 - 8, -h / 2 + 4);
    } else if (o.kind === 'rule') { this.text(g, k, o, o.short, C.hand, (o.n.said ? 21 : 17) * o.s, w - 8, h - 8, o.n.said ? C.chalk : C.chalk2, 0, -3, 1.36); g.strokeStyle = C.pencil; g.lineWidth = 2; g.stroke(ink); }
    else if (o.kind === 'said') this.text(g, k, o, `“${o.short}”`, C.hand, 19 * o.s, w - 8, h - 6, C.chalk, 0, 0, 1.4);
    else if (o.kind === 'doc') { shade(0.8); g.fillStyle = C.sheet; g.fill(ink); g.strokeStyle = C.line; g.lineWidth = 1.4; g.stroke(ink); if (k > 0.2) { g.beginPath(); g.moveTo(w / 2 - 17, -h / 2); g.lineTo(w / 2 - 17, -h / 2 + 17); g.lineTo(w / 2, -h / 2 + 17); for (let i = 0; i < 3; i++) { g.moveTo(-w / 2 + 11, h / 2 - 12 - i * 9); g.lineTo(w / 2 - 14 - ((hash(o.id) >> i) % 24), h / 2 - 12 - i * 9); } g.stroke(); } this.text(g, k, o, o.short, C.sans, 13, w - 20, h - 58, C.sheetInk, 0, -14, 1.26); }
    else if (o.kind === 'task') { shade(0.6); g.fillStyle = C.tag; g.fill(ink); g.strokeStyle = hot || C.line; g.lineWidth = hot ? 3 : 1.5; g.stroke(ink); g.fillStyle = C.board; g.beginPath(); g.arc(-w / 2 + 13, 0, 4, 0, 6.2832); g.fill(); g.stroke(); this.text(g, k, o, o.short, C.sans, 13.5 * o.s, w - 30 - 8 * o.s, h - 12, hot ? C.chalk : C.chalk2, 9, 0, 1.28); if (isFresh(o)) this.tick(g, C, w / 2 - 6, -h / 2 + 2); }
    else this.text(g, k, o, o.short, C.sans, 13.5, w, h, C.chalk2, 0, 0, 1.2, 'center');
  },
  tick(g, C, x, y) { g.save(); g.translate(x, y); g.strokeStyle = C.done; g.lineWidth = 4.5; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(-11, 1); g.quadraticCurveTo(-6, 5, -3, 10); g.quadraticCurveTo(3, -5, 14, -11); g.stroke(); g.restore(); },
  names(g, P) { // the subjects' names are always big enough to read, however far away you are
    const C = V.col, { k } = V.cam, put = []; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const o of P.subs) {
      const px = Math.max(WIDTH(), o.s * k * (1 + o.l * 0.05)), [x, y] = toScreen(o.x, o.y), rows = o.n.rows, h = rows.length * px * 1.12; if (x < -300 || x > V.w + 300 || y < -200 || y > V.h + 200 || o.g < 0.1) continue;
      g.font = `500 ${px}px ${C.serif}`; const w = Math.max(...rows.map((r) => g.measureText(r).width)); let yy = y;
      if (px > o.s * k + 0.5) for (const b of put) if (Math.abs(b[0] - x) < (b[2] + w) / 2 + 6 && Math.abs(b[1] - yy) < (b[3] + h) / 2 + 2) yy = b[1] + (yy < b[1] ? -1 : 1) * ((b[3] + h) / 2 + 2);
      put.push([x, yy, w, h]); g.globalAlpha = (0.25 + 0.75 * o.a) * o.g; g.strokeStyle = C.board; g.lineWidth = Math.max(4, px * 0.16); g.fillStyle = C.chalk; rows.forEach((r, i) => { const q = yy + (i - (rows.length - 1) / 2) * px * 1.12; g.strokeText(r, x, q); g.fillText(r, x, q); });
    }
  },
};

// ── Agents at work: small lit windows that stay readable at any distance ──
/* Where a mark stands: on or beside its own thing, wherever it hides least; never on another mark, and a subject's name
   or the owner's words count most. Settled once per step of zoom and kept for as long as the mark shows, so it holds
   still while you drag or point, and when others come and go. */
const COVERS = { part: 6, said: 3, rule: 3, idea: 3, pic: 1.5, task: 0.4, doc: 0.4, piece: 1 };
function stand(o, wide) {
  const n = Math.round(Math.log2(V.cam.k) * 3), at = [wide, n].join(), K = 2 ** (n / 3); if (V.stands.at !== at) V.stands = { at, of: new Map() };
  const had = V.stands.of;
  if (!had.has(o)) {
    const w = o.w * K, h = o.h * K, near = V.P.all.filter((b) => b !== o).map((b) => { const x = (b.x - o.x) * K, y = (b.y - o.y) * K, p = (b.w * K) / 2, q = (b.h * K) / 2; return [COVERS[b.kind] || 1, x - p, y - q, x + p, y + q]; });
    for (const [b, [x, y, W]] of had) { const p = (b.x - o.x) * K + x, q = (b.y - o.y) * K + y; near.push([40, p, q, p + W, q + 32]); }
    if (h > 26) near.push([4, -w / 2, -h / 2, w / 2, h / 2]); // large enough to read: its own words stay free too
    let best = null; const close = K > whole().k * 1.8;
    for (const y of [-h / 2 - 34, -16, h / 2 + 2]) for (const x of [-w / 2 - wide - 4, -w / 2, -wide / 2, w / 2 - wide, w / 2 + 4]) {
      let cost = Math.hypot(x + wide / 2, y + 16) * 3 + (close && y === -16 && Math.abs(x + wide / 2) < (w + wide) / 2 - 2 ? 3000 : 0);
      for (const [c, a, b, d, e] of near) cost += c * Math.max(0, Math.min(x + wide, d) - Math.max(x, a)) * Math.max(0, Math.min(y + 32, e) - Math.max(y, b));
      if (!best || cost < best[0]) best = [cost, x, y];
    }
    had.set(o, [best[1], best[2], wide]);
  }
  const [x, y] = had.get(o); return [x + 16, y + 16];
}
export function team() {
  const now = V.view === 'full' ? V.P.all.filter(isLive).sort((a, b) => (stateOf(b) === 'stuck') - (stateOf(a) === 'stuck')) : [];
  for (const [o, m] of V.marks) if (!now.includes(o)) { m.remove(); V.marks.delete(o); V.stands.of?.delete(o); }
  for (const o of now) {
    const s = stateOf(o), stuck = s === 'stuck', who = stuck ? 'Stuck' : s === 'quiet' ? 'Gone quiet' : role(o); let m = V.marks.get(o);
    if (!m) {
      m = el('button', 'live', windowMark(), el('b')); m.type = 'button'; V.ui.crew.append(m); V.marks.set(o, m);
      m.onclick = (e) => { e.stopPropagation(); tapped(o); }; m.onpointerenter = (e) => e.pointerType === 'mouse' && point(o); m.onpointerleave = (e) => e.pointerType === 'mouse' && point(null);
    }
    m.classList.toggle('pm-stuck', stuck); m.classList.toggle('pm-hush', s === 'quiet'); $('b', m).textContent = who; m.setAttribute('aria-label', `${who}: ${o.n.name}`);
  }
  moved();
}
export function moved() { // the camera went somewhere: what lies over the map as page elements comes along
  if (V.view === 'full') {
    const small = V.phone && V.cam.k < whole().k * 3.4, wide = small ? 32 : 104;
    for (const [o, m] of V.marks) { const [x0, y0] = toScreen(o.x, o.y), [a, c] = stand(o, wide); m.classList.toggle('pm-small', small); m.classList.toggle('pm-dim', !!V.focus && !o.lit); m.style.transform = `translate(${x0 + a}px,${y0 + c}px)`; }
    if (V.pops.length) V.pops.forEach(popAt);
  }
}

// ── A search brings pictures along ──
/* A thin line from each picture that popped up to the thing it belongs to. */
function strings(g) { if (!V.pops.length) return; g.strokeStyle = V.col.chalk2; g.lineWidth = 1.2; g.globalAlpha = 0.7; for (const p of V.pops) { const [x, y] = toScreen(p.o.x, p.o.y); g.beginPath(); g.moveTo(x, y); g.lineTo(clamp(x, p.x + 10, p.x + p.w - 10), clamp(y, p.y + 6, p.y + p.h - 6)); g.stroke(); } }
function popAt(p) { const [x, y] = toScreen(p.o.x, p.o.y); p.x = x + p.dx; p.y = y + p.dy; p.e.style.transition = 'none'; p.e.style.setProperty('--x', `${p.x}px`); p.e.style.setProperty('--y', `${p.y}px`); }
export function wipe() { for (const p of V.pops) p.e.remove(); V.pops = []; need(); }
/* The best answers bring their pictures with them, each beside its own thing and never over another. */
export function spread() {
  wipe(); if (V.view !== 'full' || !V.hits.length) return;
  const cam = target(), S = (o) => [(o.x - cam.x) * cam.k + V.w / 2, (o.y - cam.y) * cam.k + V.h / 2], phone = V.phone, most = phone ? 3 : V.w > 1200 ? 7 : 5, used = new Set(), put = [], [t, r, b, l] = pad(), lit = new Set(V.hits);
  const tall = V.P.all.filter((z) => z.main || lit.has(z)).map((z) => { const [zx, zy] = S(z), a = (z.w * cam.k) / 2, e = (z.h * cam.k) / 2; return [z.main ? 14 : z.kind === 'pic' ? 9 : 4, zx - a, zy - e, zx + a, zy + e]; }); // keep off subjects' names first, then the pictures and words that were found
  for (const o of V.hits) {
    if (V.pops.length >= most) break;
    const pics = look(o), pic = pics.find((p) => !used.has(p)), mine = o.kind === 'idea' ? o.n.words : o.n.said || o.kind === 'said' ? o.n.words : null, text = !pic && mine && !pics.length && o.h * cam.k <= 40 ? mine : null; if ((!pic && !text) || (o.main && V.hits.length > 3)) continue;
    const [x, y] = S(o); if (x < 0 || y < t || x > V.w || y > V.h - b) continue;
    if (o.kind === 'pic' && o.w * cam.k > 96) { used.add(pic); continue; } // already there, large enough to see
    const a = pic ? clamp(pic.w / pic.h, 0.7, 2.1) : 1, h = phone ? 92 : 124, w = text ? (phone ? 168 : 196) : Math.max(h * a, 104), short = text && (text.length > 72 ? text.slice(0, 70).replace(/[\s.,]+\S*$/, '') + '…' : text), H = text ? Math.ceil(short.length / (phone ? 14.5 : 18)) * 21 + 42 : h + (o.short.length * 6.2 > w - 16 ? 44 : 28); let best = null;
    for (let i = 0; i < 40; i++) {
      const an = i * 2.399 + 0.6, d = 52 + i * 5.5, px = x + Math.cos(an) * (d + w / 2) - w / 2, py = y + Math.sin(an) * (d + H / 2) - H / 2; if (px < l || py < t || px + w > V.w - r || py + H > V.h - b) continue;
      if (put.some((q) => px < q[0] + q[2] + 9 && px + w + 9 > q[0] && py < q[1] + q[3] + 9 && py + H + 9 > q[1])) continue;
      const cover = tall.reduce((n, [c, a, e, x2, y2]) => n + c * Math.max(0, Math.min(px + w, x2) - Math.max(px, a)) * Math.max(0, Math.min(py + H, y2) - Math.max(py, e)), 0) / (w * H), s = d + cover * 34; if (!best || s < best[2]) best = [px, py, s];
    }
    if (!best) continue; if (pic) used.add(pic); put.push([best[0], best[1], w, H]);
    const e = el('button', `pop mini${text ? ' note' : ''}`), p = { o, e, w, h: H, x: best[0], y: best[1], dx: best[0] - x, dy: best[1] - y }; e.type = 'button';
    if (text) { e.style.height = H + 'px'; e.append(el('span', '', o.kind === 'idea' ? short : `“${short}”`), el('small', '', about(o))); } else e.append(el('div', 'fan', photo(pic)), el('div', 'cap', o.short));
    for (const [n, v] of [['--w', w], ['--h', h], ['--x', p.x], ['--y', p.y], ['--ox', x - p.x], ['--oy', y - p.y]]) e.style.setProperty(n, v + 'px');
    e.onclick = () => (pic === o ? open(o) : tapped(o)); e.onpointerenter = (v) => { if (v.pointerType === 'mouse') { V.hover = o; light(); } }; e.onpointerleave = (v) => { if (v.pointerType === 'mouse') { V.hover = null; light(); } };
    V.ui.air.append(e); V.pops.push(p); e.getBoundingClientRect(); setTimeout(() => e.classList.add('pm-in'), calm() ? 0 : (V.pops.length - 1) * 45);
  }
  need();
}

// ── How bright each thing is in this frame ──
export function fade(aim) {
  const f = V.focus, rest = V.hover && !V.sel && !V.hits.length ? 0.42 : 0.24, slow = step(V.hover && !V.sel ? 130 : 75); // passing over things must not make the whole map flash
  aim(V, 'lineIn', V.lines.length ? 1 : 0, step(120));
  for (const o of V.P.all) {
    aim(o, 'a', !f || o.lit === 2 ? 1 : o.lit ? 0.96 : o.main ? Math.max(rest, 0.5) : rest, slow);
    aim(o, 'l', o === V.hover || o === V.sel ? 1 : V.hits.length && o.lit === 2 && !V.group && !V.trail ? 0.45 : 0, step(55));
    aim(o, 'g', V.time && born(o) > V.time ? 0 : 1, step(110));
  }
}

// ── Replay: the last day of real work, on the same map. The camera is the owner's the whole time. ──
export const born = (o) => (o.n.life?.length ? o.n.life[0][0] : ['pic', 'said', 'rule'].includes(o.kind) ? o.n.t || 0 : 0);
export function day26(P) { // [when, thing, what happened]
  const from = P.now - 26 * 36e5, s = [];
  for (const o of P.all) {
    if (o.n.life) { for (const [t, k] of o.n.life) if (t > from) s.push([t, o, { next: 'is next', working: 'started', review: 'is being checked', stuck: 'is stuck', done: 'finished' }[k]]); }
    else if (o.n.t > from) s.push([o.n.t, o, { pic: 'New picture', said: 'You said', rule: 'You decided', idea: o.n.open ? '' : what(o).what }[o.kind]]);
  }
  return s.filter((x) => x[2]).sort((a, b) => a[0] - b[0]);
}
