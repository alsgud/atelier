/* Take 2, the montage. Grown from an Excalidraw board: things laid on a table, not entries in a chart.
   Your side is handwritten (ideas on paper, decisions straight on the board, your own words in quotes), the team's side
   is printed (tags for work, sheets for papers, a sketched shape for each subject). Bright paper is an idea still open. */
const Montage = {
  at: (o) => [o.mx, o.my], reach: (o) => Math.max(o.mw, o.mh) / 2,
  inside(o, x, y, pad) { const a = (-o.tilt * Math.PI) / 180, dx = x - o.mx, dy = y - o.my, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) < o.mw / 2 + pad && Math.abs(v) < o.mh / 2 + pad; },
  /* A line as a hand draws it: never quite straight, gone over twice. */
  stroke(p, x1, y1, x2, y2, r, w = 1.6) { const d = Math.hypot(x2 - x1, y2 - y1), j = () => (r() - 0.5) * w * Math.min(3, 1 + d / 90); for (let i = 0; i < 2; i++) { p.moveTo(x1 + j(), y1 + j()); p.bezierCurveTo(x1 + (x2 - x1) * 0.35 + j() * 1.6, y1 + (y2 - y1) * 0.35 + j() * 1.6, x1 + (x2 - x1) * 0.7 + j() * 1.6, y1 + (y2 - y1) * 0.7 + j() * 1.6, x2 + j(), y2 + j()); } },
  round(p, w, h, r, square = 2) { for (let k = 0; k < 2; k++) { const n = 14, s = r() * 6.28, pt = Array.from({ length: n }, (_, i) => { const a = s + (i / n) * 6.283, c = Math.cos(a), q = Math.sin(a), e = 2 / square, m = 1 + (r() - 0.5) * 0.055; return [Math.sign(c) * Math.abs(c) ** e * (w / 2) * m, Math.sign(q) * Math.abs(q) ** e * (h / 2) * m]; }), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; p.moveTo(...mid(pt[n - 1], pt[0])); pt.forEach((a, i) => p.quadraticCurveTo(...a, ...mid(a, pt[(i + 1) % n]))); p.closePath(); } },
  setup(P) {
    for (const o of P.all) {
      const r = rnd(o.id + '.ink'), p = new Path2D(), { mw: w, mh: h } = o;
      if (o.kind === 'part') { this.round(p, w, h, r, 2 + r() * 1.3); const f = (o.fill = new Path2D()); for (let x = -w * 0.72; x < w * 0.72; x += h / 15) this.stroke(f, x - h * 0.24, h * 0.5, x + h * 0.24, -h * 0.5, r, 2); o.clip = new Path2D(); o.clip.ellipse(0, 0, w / 2 - 5, h / 2 - 5, 0, 0, 6.2832); }
      else if (o.kind === 'rule') this.stroke(p, -w / 2 + 4, h / 2 - 1, -w / 2 + w * (0.45 + r() * 0.4), h / 2 - 2 - r() * 3, r, 2.2);
      else if (o.kind === 'task') { p.roundRect(-w / 2, -h / 2, w, h, [16, 5, 5, 16]); }
      else if (o.kind === 'doc') { p.moveTo(-w / 2, -h / 2); p.lineTo(w / 2 - 17, -h / 2); p.lineTo(w / 2, -h / 2 + 17); p.lineTo(w / 2, h / 2); p.lineTo(-w / 2, h / 2); p.closePath(); }
      else if (o.kind === 'idea') { const c = (o.n.open ? 5 : 3); p.moveTo(-w / 2, -h / 2 + r() * c); p.lineTo(w / 2 - r() * c, -h / 2); p.lineTo(w / 2, h / 2 - r() * c); p.quadraticCurveTo(0, h / 2 + 2 - r() * 4, -w / 2 + r() * c, h / 2); p.closePath(); }
      o.ink = p;
    }
    const z = { pic: 0, doc: 2, task: 3, idea: 4, rule: 5, said: 6, piece: 7, part: 8 };
    P.montage = { order: [...P.all].sort((a, b) => z[a.kind] - z[b.kind] || (a.n.big || 0) - (b.n.big || 0) || a.w - b.w), rest: P.links.filter((l) => l.a.sub === l.b.sub && ['pic', 'said'].includes(l.a.kind) && ['pic', 'said'].includes(l.b.kind)) };
    const across = new Set(); /* What ties the board together: the strongest link each subject has to another one */
    for (const s of P.subs) { const l = P.links.filter((l) => !l.unsure && l.a.sub !== l.b.sub && (l.a.sub === s.id || l.b.sub === s.id)).sort((x, y) => (y.a.n.main && y.b.n.main) - (x.a.n.main && x.b.n.main) || y.n - x.n || Math.hypot(x.a.mx - x.b.mx, x.a.my - x.b.my) - Math.hypot(y.a.mx - y.b.mx, y.a.my - y.b.my))[0]; if (l) across.add(l); }
    P.montage.across = [...across];
    for (const l of [...P.montage.rest, ...across]) this.arrow(l);
  },
  /* From the edge of one thing to the edge of the other, with a bow in it and a head. */
  arrow(l) {
    if (l.m) return l.m; const { a, b } = l, r = rnd(a.id + b.id + '.arrow'), edge = (o, tx, ty) => { const dx = tx - o.mx, dy = ty - o.my, s = Math.min((o.mw / 2 + 7) / (Math.abs(dx) || 1e-6), (o.mh / 2 + 7) / (Math.abs(dy) || 1e-6), 1); return [o.mx + dx * s, o.my + dy * s]; };
    const bow = (r() - 0.5) * 0.5, mx = (a.mx + b.mx) / 2 - (b.my - a.my) * bow, my = (a.my + b.my) / 2 + (b.mx - a.mx) * bow, s = edge(a, mx, my), e = edge(b, mx, my), len = Math.hypot(e[0] - s[0], e[1] - s[1]), p = new Path2D(), head = new Path2D();
    for (let i = 0; i < 2; i++) { const j = () => (r() - 0.5) * 3; p.moveTo(s[0] + j(), s[1] + j()); p.quadraticCurveTo(mx + j() * 2, my + j() * 2, e[0], e[1]); }
    const an = Math.atan2(e[1] - my, e[0] - mx), q = a.kind === 'part' && b.kind === 'part' ? 30 : 13; for (const t of [2.62, -2.55]) { head.moveTo(e[0], e[1]); head.lineTo(e[0] + Math.cos(an + t) * q, e[1] + Math.sin(an + t) * q); }
    const hid = Math.abs(a.mx - b.mx) < (a.mw + b.mw) / 2 && Math.abs(a.my - b.my) < (a.mh + b.mh) / 2;
    return (l.m = { p, head, len: len * 1.25 + 20, s, e, hid });
  },
  lines(g, o, text, font, size, w, h, lead) { // wrapped once, made smaller until it fits its paper
    if (o.wrap?.key === font) return o.wrap; let px = size, rows;
    for (; px > 7; px -= 0.75) { g.font = `${px}px ${font}`; rows = ['']; for (const word of text.split(' ')) { const next = rows.at(-1) ? rows.at(-1) + ' ' + word : word; if (g.measureText(next).width > w && rows.at(-1)) rows.push(word); else rows[rows.length - 1] = next; } if (rows.length * px * lead <= h + 1 && rows.every((x) => g.measureText(x).width <= w + 1)) break; }
    return (o.wrap = { key: font, px, rows, lead: px * lead });
  },
  text(g, V, k, o, text, font, size, w, h, color, x = 0, y = 0, lead = 1.32, align = 'left') {
    const t = this.lines(g, o, text, font, size, w, h, lead), seen = t.px * k; g.fillStyle = color;
    const x0 = align === 'center' ? x : x - w / 2, y0 = y - ((t.rows.length - 1) * t.lead) / 2; g.textAlign = align; g.textBaseline = 'middle';
    if (seen < 4.2 && font === V.col.hand) { // too far away to read: a scribble, as handwriting looks from across a room
      g.globalAlpha *= 0.62; g.strokeStyle = color; g.lineWidth = t.px * 0.13; g.beginPath(); t.rows.forEach((r, i) => { const len = Math.min(w, r.length * t.px * 0.52), n = Math.max(3, Math.round(len / (t.px * 0.62))), y1 = y0 + i * t.lead; g.moveTo(x0, y1); for (let j = 1; j <= n; j++) g.lineTo(x0 + (len * j) / n, y1 + (j % 2 ? -1 : 1) * t.px * (0.14 + ((r.charCodeAt(j) || 7) % 5) * 0.05)); }); g.stroke(); return;
    }
    if (seen < 4.2) { g.globalAlpha *= 0.28; for (let i = 0; i < t.rows.length; i++) g.fillRect(align === 'center' ? x - w * 0.36 : x0, y0 + i * t.lead - t.px * 0.16, Math.min(w, t.rows[i].length * t.px * 0.5), t.px * 0.32); return; }
    g.font = `${t.px}px ${font}`; t.rows.forEach((r, i) => g.fillText(r, x0, y0 + i * t.lead));
  },
  draw(g, V, P) {
    const C = V.col, { k } = V.cam;
    g.lineCap = 'round'; g.strokeStyle = C.pencil; g.lineWidth = Math.max(1.8, 0.8 / k);
    for (const l of P.montage.rest) { const m = this.arrow(l), q = Math.min(l.a.a, l.b.a, l.a.g, l.b.g); if (m.hid || q < 0.05) continue; g.globalAlpha = 0.75 * q; g.stroke(m.p); g.stroke(m.head); }
    g.lineWidth = Math.max(3.4, 1.3 / k); for (const l of P.montage.across) { const m = this.arrow(l), q = Math.min(l.a.a, l.b.a, l.a.g, l.b.g); g.globalAlpha = 0.6 * q; g.stroke(m.p); g.stroke(m.head); }
    const t0 = performance.now(); // measuring words is slow the first time: what doesn't fit in this frame comes in the next ones
    for (const o of P.montage.order) if (o.l < 0.02 && o !== V.sel) { if (!o.wrap && o.kind !== 'pic' && o.kind !== 'part' && performance.now() - t0 > 20) { V.more = true; continue; } this.thing(g, V, o); }
    if (V.lines.length) { g.strokeStyle = C.chalk; g.lineWidth = Math.max(2.4, 1.5 / k) * (V.focus?.length > 1 ? 0.7 : 1); const q = V.lineIn, few = V.lines.length < 45, soft = !V.sel && V.focus?.length > 1; for (const l of V.lines) { const m = this.arrow(l); if (m.hid && l.a.kind !== 'part' && l.b.kind !== 'part') continue; g.globalAlpha = (soft ? 0.38 : few ? 0.85 : 0.35) * Math.min(1, q * 2) * Math.min(l.a.g, l.b.g); if (l.unsure) g.setLineDash([9, 9]); else if (q < 1) g.setLineDash([m.len * q, m.len * 2]); g.stroke(m.p); g.setLineDash([]); if (q > 0.85 && few) g.stroke(m.head); } }
    for (const o of P.montage.order) if (o.l >= 0.02 || o === V.sel) this.thing(g, V, o);
    g.globalAlpha = 1;
  },
  thing(g, V, o) {
    if (o.g < 0.02 || o.a < 0.02 || !V.sees(o.mx, o.my, Math.max(o.mw, o.mh) * 0.75)) return;
    const C = V.col, { k } = V.cam, { mw: w, mh: h } = o, quiet = ['doc', 'task', 'piece'].includes(o.kind) && !o.lit && !(o.state && V.stateOf(o) !== 'done') ? clamp(0.5 + (k - 0.17) * 2.6, 0.5, 1) : 1, al = o.a * o.g * quiet, grow = (0.7 + 0.3 * o.g) * (1 + o.l * Math.min(0.16, 0.05 + 6 / (Math.max(w, h) * k))); g.save(); g.translate(o.mx, o.my); g.rotate((o.tilt * (1 - o.l) * Math.PI) / 180); g.scale(grow, grow); g.globalAlpha = al;
    const still = V.zooming && o !== V.sel && o.l < 0.02 && this.ready(V, o, k); if (still) { g.drawImage(still, -w / 2 - 24, -h / 2 - 24, w + 48, h + 48); g.restore(); return; }
    this.face(g, V, o, k, al, grow);
    if (o === V.sel) { g.globalAlpha = 1; g.strokeStyle = C.ring; g.lineWidth = 2.5 / k / grow; g.strokeRect(-w / 2 - 9, -h / 2 - 9, w + 18, h + 18); }
    g.restore();
  },
  /* While you zoom, words are shown from pictures of themselves: setting hundreds of words afresh at every new size
     takes a tenth of a second a frame. They are made in spare moments, at two sizes. Standing still, words are words. */
  look(V, o) { return `${V.stateOf(o)}${V.fresh(o)}`; },
  ready(V, o, k) { if (o.kind === 'pic' || o.kind === 'part' || k > (V.touch ? 1.3 : 0.8)) return null; const c = o.still?.[k < 0.27 ? 0 : 1]; return c && o.still.look === this.look(V, o) ? c : null; },
  make(V, o) {
    o.still = [0.3, 0.7].map((q, i) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.ceil((o.mw + 48) * q); c.height = Math.ceil((o.mh + 48) * q); g.scale(q, q); g.translate(o.mw / 2 + 24, o.mh / 2 + 24); g.lineCap = 'round'; this.face(g, V, o, i ? 0.5 : 0.2, 1, 1); return c; }); o.still.look = this.look(V, o);
  },
  face(g, V, o, k, al, grow) {
    const C = V.col, { mw: w, mh: h } = o;
    const shade = (s) => { if (k > 0.13) g.drawImage(V.shade, -w / 2 - 16 * s, -h / 2 - 9 * s, w + 32 * s, h + 38 * s); };
    const s = o.state && V.stateOf(o), hot = s === 'working' || s === 'review' ? C.active : s === 'stuck' ? C.needs : null;
    if (o.kind === 'pic') {
      const im = V.picture(o, w * k * grow); shade(1 + o.l); g.fillStyle = C.photo; g.fillRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10); if (im) g.drawImage(im, -w / 2, -h / 2, w, h); else { g.fillStyle = C.sheet; g.fillRect(-w / 2, -h / 2, w, h); }
      if (o.n.big > 0) { g.fillStyle = C.tape; g.save(); g.translate((hash(o.id) % 60) - 30, -h / 2 - 3); g.rotate(((hash(o.id) % 9) - 4) / 50); g.fillRect(-32, -10, 64, 20); g.restore(); }
    } else if (o.kind === 'part') {
      const wide = Math.max(1, (V.w < 768 ? 14 : 17) / (o.s * k)); g.scale(wide, wide); g.fillStyle = C.board; g.globalAlpha = al * 0.88; g.fill(o.ink); g.globalAlpha = al * 0.4; g.save(); g.clip(o.clip); g.strokeStyle = C.line; g.lineWidth = 1.6; if (k > 0.16) g.stroke(o.fill); g.restore(); g.globalAlpha = al; g.strokeStyle = C.chalk2; g.lineWidth = Math.max(2.4, 1.2 / k / wide); g.stroke(o.ink);
    } else if (o.kind === 'idea') {
      const open = o.n.open; shade(open ? 1 : 0.6); g.fillStyle = open ? C.paper : C.old; g.fill(o.ink); g.strokeStyle = C.edge; g.lineWidth = 1.5; g.stroke(o.ink); this.text(g, V, k, o, o.short, C.hand, (open ? 21 : 15) * o.s, w - 26 * o.s, h - 18, open ? C.paperInk : C.oldInk, 0, 0, 1.36);
      if (V.fresh(o)) this.tick(g, C, w / 2 - 8, -h / 2 + 4);
    } else if (o.kind === 'rule') { this.text(g, V, k, o, o.short, C.hand, (o.n.said ? 21 : 17) * o.s, w - 8, h - 8, o.n.said ? C.chalk : C.chalk2, 0, -3, 1.36); g.strokeStyle = C.pencil; g.lineWidth = 2; g.stroke(o.ink); }
    else if (o.kind === 'said') this.text(g, V, k, o, `“${o.short}”`, C.hand, 19 * o.s, w - 8, h - 6, C.chalk, 0, 0, 1.4);
    else if (o.kind === 'doc') { shade(0.8); g.fillStyle = C.sheet; g.fill(o.ink); g.strokeStyle = C.line; g.lineWidth = 1.4; g.stroke(o.ink); if (k > 0.2) { g.beginPath(); g.moveTo(w / 2 - 17, -h / 2); g.lineTo(w / 2 - 17, -h / 2 + 17); g.lineTo(w / 2, -h / 2 + 17); for (let i = 0; i < 3; i++) { g.moveTo(-w / 2 + 11, h / 2 - 12 - i * 9); g.lineTo(w / 2 - 14 - ((hash(o.id) >> i) % 24), h / 2 - 12 - i * 9); } g.stroke(); } this.text(g, V, k, o, o.short, C.sans, 13, w - 20, h - 58, C.sheetInk, 0, -14, 1.26); }
    else if (o.kind === 'task') { shade(0.6); g.fillStyle = C.tag; g.fill(o.ink); g.strokeStyle = hot || C.line; g.lineWidth = hot ? 3 : 1.5; g.stroke(o.ink); g.fillStyle = C.board; g.beginPath(); g.arc(-w / 2 + 13, 0, 4, 0, 6.2832); g.fill(); g.stroke(); this.text(g, V, k, o, o.short, C.sans, 13.5 * o.s, w - 30 - 8 * o.s, h - 12, hot ? C.chalk : C.chalk2, 9, 0, 1.28); if (V.fresh(o)) this.tick(g, C, w / 2 - 6, -h / 2 + 2); }
    else this.text(g, V, k, o, o.short, C.sans, 13.5, w, h, C.chalk2, 0, 0, 1.2, 'center');
  },
  tick(g, C, x, y) { g.save(); g.translate(x, y); g.strokeStyle = C.done; g.lineWidth = 4.5; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(-11, 1); g.quadraticCurveTo(-6, 5, -3, 10); g.quadraticCurveTo(3, -5, 14, -11); g.stroke(); g.restore(); },
  names(g, V, P) { // the subjects' names are always big enough to read, however far away you are
    const C = V.col, { k } = V.cam; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const put = [];
    for (const o of P.subs) { const px = Math.max(V.w < 768 ? 14 : 17, o.s * k * (1 + o.l * 0.05)), [x, y] = V.toScreen(o.mx, o.my), rows = o.n.rows, h = rows.length * px * 1.12; if (x < -300 || x > V.w + 300 || y < -200 || y > V.h + 200 || o.g < 0.1) continue; g.font = `500 ${px}px ${C.serif}`; const w = Math.max(...rows.map((r) => g.measureText(r).width)); let yy = y; if (px > o.s * k + 0.5) { for (const b of put) if (Math.abs(b[0] - x) < (b[2] + w) / 2 + 6 && Math.abs(b[1] - yy) < (b[3] + h) / 2 + 2) yy = b[1] + (yy < b[1] ? -1 : 1) * ((b[3] + h) / 2 + 2); } put.push([x, yy, w, h]); g.globalAlpha = 0.25 + 0.75 * o.a; g.strokeStyle = C.board; g.lineWidth = Math.max(4, px * 0.16); g.fillStyle = C.chalk; rows.forEach((r, i) => { const q = yy + (i - (rows.length - 1) / 2) * px * 1.12; g.strokeText(r, x, q); g.fillText(r, x, q); }); }
    g.globalAlpha = 1; return false;
  },
};
