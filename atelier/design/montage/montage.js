/* How each thing looks, and when it is drawn at all. The one rule everything else follows: A THING IS ONLY DRAWN WHEN IT
   CAN BE READ. Never a scribble, a bar or a scrap standing in for text. What isn't drawn is counted under its subject.
   Shape says what a thing is, so nobody has to learn a legend: a sticky note is an idea, a signpost with two points is a
   decision, a speech bubble is what you said, a luggage tag is work, a sheet with a folded corner is a paper, a photo is
   a photo. Your side is handwritten, the team's side is printed. */
const READ = 10.6; // smaller letters than this are not drawn; a standing word that just misses it is drawn a little larger than its place
const Montage = {
  CAP: { 0: 23, 1: 15.5, 2: 13.5 }, SMALL: { 0: 17, 1: 13, 2: 12.5 }, // letters stop growing here, so coming closer makes room instead of posters
  cap(V, o) { return (V.phone ? this.SMALL : this.CAP)[o.t]; },
  /* How large a thing is drawn: with the map, until its letters are large enough. */
  scale(V, o, lift = o.f1, k = V.cam.k) { // lift: how far it is brought up to be read while you point at it
    if (o.kind === 'pic') { const long = Math.max(o.w, o.h); return Math.max(k, lift > 0.01 ? (V.phone ? 92 : 132) * lift / long : 0); }
    const base = Math.max(Math.min(k, this.cap(V, o) / o.f), !o.t && k * o.f > READ * 0.84 ? READ / o.f : 0); return base + (Math.max(base, (V.phone ? 12 : 13.5) / o.f) - base) * lift;
  },
  shows(V, o, k = V.cam.k) { // before anyone points or searches
    if (o.t === 2 || (o.t === 1 && V.pick?.id !== o.sub && k < V.near)) return false; if (o.kind === 'pic' && !o.t && k * o.home.f < (V.phone ? 8 : 12)) return false; const away = V.pick && V.pick.id !== o.sub, tiny = o.kind === 'pic' ? Math.max(o.w, o.h) * k < (o.t ? 46 : 26) : Math.min(o.f * k, this.cap(V, o)) * (o.t === 1 && V.pick ? 1.32 : o.t ? 1 : 1.19) < READ;
    return !tiny && !(away && o.t);
  },
  half(V, o, lift, k) { const s = this.scale(V, o, lift, k); return [(o.w * s) / 2, (o.h * s) / 2]; }, // on the screen
  stroke(p, x1, y1, x2, y2, r, w = 1.4) { const d = Math.hypot(x2 - x1, y2 - y1), j = () => (r() - 0.5) * w * Math.min(3, 1 + d / 90); for (let i = 0; i < 2; i++) { p.moveTo(x1 + j(), y1 + j()); p.bezierCurveTo(x1 + (x2 - x1) * 0.35 + j() * 1.6, y1 + (y2 - y1) * 0.35 + j() * 1.6, x1 + (x2 - x1) * 0.7 + j() * 1.6, y1 + (y2 - y1) * 0.7 + j() * 1.6, x2 + j(), y2 + j()); } },
  /* The outline of a thing, in units of its own letters, so it is the same shape at every size. */
  shape(o) {
    const w = o.w / o.f, h = o.h / o.f, r = rnd(o.id + '.ink'), p = new Path2D(), L = -w / 2, R = w / 2, T = -h / 2, B = h / 2;
    if (o.kind === 'idea') { const c = 0.75; p.moveTo(L, T + r() * 0.2); p.lineTo(R - r() * 0.2, T); p.lineTo(R, B - c); p.lineTo(R - c, B); p.quadraticCurveTo(0, B + 0.1 - r() * 0.2, L + r() * 0.2, B); p.closePath(); const f = (o.fold = new Path2D()); f.moveTo(R, B - c); f.quadraticCurveTo(R - c * 0.7, B - c * 1.15, R - c, B); f.closePath(); }
    else if (o.kind === 'rule') { const q = Math.min(1.05, h * 0.42); p.moveTo(L, 0); p.lineTo(L + q, T); p.lineTo(R - q, T); p.lineTo(R, 0); p.lineTo(R - q, B); p.lineTo(L + q, B); p.closePath(); }
    else if (o.kind === 'said') { const b = B - 0.35; p.roundRect(L, T, w, h - 0.35, 0.95); p.moveTo(L + 1.1, b - 0.06); p.lineTo(L + 0.6, B + 0.45); p.lineTo(L + 2.1, b - 0.06); }
    else if (o.kind === 'task') { p.moveTo(L + 0.7, T); p.lineTo(R - 0.25, T); p.quadraticCurveTo(R, T, R, T + 0.25); p.lineTo(R, B - 0.25); p.quadraticCurveTo(R, B, R - 0.25, B); p.lineTo(L + 0.7, B); p.lineTo(L, B - 0.62); p.lineTo(L, T + 0.62); p.closePath(); }
    else { const c = 1.15; p.moveTo(L, T); p.lineTo(R - c, T); p.lineTo(R, T + c); p.lineTo(R, B); p.lineTo(L, B); p.closePath(); const f = (o.fold = new Path2D()); f.moveTo(R - c, T); f.lineTo(R - c, T + c); f.lineTo(R, T + c); }
    return (o.ink = p);
  },
  /* A mat, cut by hand: what belongs to one subject lies on it, and the empty part is the room kept for the rest. */
  mat(s) {
    const { x, y, w, h } = s.mat, r = rnd(s.id + '.mat'), n = 16, round = [0, 1, 2, 3].map(() => 2.4 + r() * 2.4), pt = Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * 6.283, c = Math.cos(a), q = Math.sin(a), e = 2 / round[(c > 0) + 2 * (q > 0)], m = 1.02 - r() * 0.07; return [x + Math.sign(c) * Math.abs(c) ** e * (w / 2) * m, y + Math.sign(q) * Math.abs(q) ** e * (h / 2) * m]; }), p = new Path2D(), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    p.moveTo(...mid(pt[n - 1], pt[0])); pt.forEach((a, i) => p.quadraticCurveTo(...a, ...mid(a, pt[(i + 1) % n]))); p.closePath(); return (s.mat.path = p);
  },
  /* From the edge of one box to the edge of another, a little bowed, with a head. All on the screen. */
  bend(a, b, h) { // h: how far it bows to the side
    const edge = (o, tx, ty) => { const dx = tx - o[0], dy = ty - o[1], s = Math.min((o[2] + 5) / (Math.abs(dx) || 1e-6), (o[3] + 5) / (Math.abs(dy) || 1e-6), 1); return [o[0] + dx * s, o[1] + dy * s]; }, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, mx = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / d) * h, my = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / d) * h, s = edge(a, mx, my), e = edge(b, mx, my);
    return { s, e, mx, my, len: Math.hypot(e[0] - s[0], e[1] - s[1]), on: (t) => [(1 - t) ** 2 * s[0] + 2 * t * (1 - t) * mx + t * t * e[0], (1 - t) ** 2 * s[1] + 2 * t * (1 - t) * my + t * t * e[1]] };
  },
  arrow(g, a, b, id, q = 1, head = 9, h) { // h: worked out in room.js where it matters what the line passes
    const r = rnd(id + '.arrow'), { s, e, mx, my, len } = this.bend(a, b, h ?? (r() < 0.5 ? -1 : 1) * (0.1 + r() * 0.12) * Math.hypot(b[0] - a[0], b[1] - a[1])), long = len + Math.abs(h || 0);
    if (len < 12) return null; g.setLineDash(q < 1 ? [long * 1.15 * q, long * 3] : []); g.beginPath(); g.moveTo(...s); g.quadraticCurveTo(mx, my, ...e); g.stroke(); g.setLineDash([]); if (q > 0.85) { const an = Math.atan2(e[1] - my, e[0] - mx); g.beginPath(); for (const t of [2.62, -2.55]) { g.moveTo(...e); g.lineTo(e[0] + Math.cos(an + t) * head, e[1] + Math.sin(an + t) * head); } g.stroke(); }
    return [(s[0] + 2 * mx + e[0]) / 4, (s[1] + 2 * my + e[1]) / 4];
  },
  lines(g, o, text, font, w, h) { // wrapped once for good, in units of its letters; a wider hand than expected gets smaller letters
    if (o.wrap?.font === font) return o.wrap; let px = 20, rows;
    for (; px > 9; px -= 0.5) { g.font = `${px}px ${font}`; rows = ['']; for (const word of text.split(' ')) { const next = rows.at(-1) ? rows.at(-1) + ' ' + word : word; if (g.measureText(next).width > w * 20 && rows.at(-1)) rows.push(word); else rows[rows.length - 1] = next; } if (rows.length * px * 1.26 <= h * 20 + 4 && rows.every((x) => g.measureText(x).width <= w * 20 + 1)) break; }
    return (o.wrap = { font, px: px / 20, rows });
  },
  write(g, o, s, text, font, color, w, h, x = 0, y = 0, center) { const f = o.f * s, t = this.lines(g, o, text, font, w, h), px = Math.max(t.px * f, Math.min(f, 10.2)), lead = px * 1.26; g.font = `${px}px ${font}`; g.fillStyle = color; g.textAlign = center ? 'center' : 'left'; g.textBaseline = 'middle'; t.rows.forEach((r, i) => g.fillText(r, center ? x * f : (x - w / 2) * f, y * f + (i - (t.rows.length - 1) / 2) * lead)); },

  draw(g, V, P) {
    const C = V.col, d = V.dpr, { x, y, k } = V.cam; g.lineCap = g.lineJoin = 'round';
    g.setTransform(d, 0, 0, d, 0, 0); g.globalAlpha = 1; g.fillStyle = C.board; g.fillRect(0, 0, V.w, V.h); g.setTransform(k * d, 0, 0, k * d, (V.w / 2 - x * k) * d, (V.h / 2 - y * k) * d);
    for (const s of P.subs) { const m = s.mat, on = Math.max(s.on, s.l * 0.7); g.globalAlpha = 0.35 + 0.65 * s.a; g.fillStyle = C.mat; g.fill(m.path || this.mat(s)); if (on > 0.01) { g.globalAlpha = on; g.fillStyle = C.matOn; g.fill(m.path); }
      /* someone is at work here, or stuck: the one thing on the whole map that may catch the eye */
      const hot = s.mine.some((o) => o.state === 'stuck') ? C.needs : s.mine.some((o) => o.state === 'working' || o.state === 'review') ? C.active : null; if (hot) { g.globalAlpha = 0.75 * s.a * s.a * (1 - on * 0.7); g.strokeStyle = hot; g.lineWidth = 1.6 / k; g.stroke(m.path); } }
    g.setTransform(d, 0, 0, d, 0, 0); g.globalAlpha = 1;
    this.count = { things: 0, lines: 0 };
    const top = [];
    for (const o of P.order) if (o.v > 0.01) (o.lit === 2 || o.found || o.l > 0.01 || o === V.sel ? top : (this.thing(g, V, o), 0)) && top.push?.(o);
    for (const s of P.subs) this.name(g, V, s);
    this.links(g, V); for (const o of top.sort((a, b) => a.l - b.l)) this.thing(g, V, o); g.globalAlpha = 1;
  },
  links(g, V) { // what the thing you point at is tied to
    const C = V.col; g.strokeStyle = C.chalk; g.lineWidth = 1.5; for (const l of V.lines) { const box = (o) => [...V.spot(o), ...(o.main ? [(o.w / 2) * V.cam.k * 0.8, (o.h / 2) * V.cam.k * 0.8] : this.half(V, o))]; g.globalAlpha = 0.8 * V.lineIn; if (l.unsure) g.globalAlpha *= 0.5; if (this.arrow(g, box(l.a), box(l.b), l.a.id + l.b.id, V.lineIn, 8, l.h)) this.count.lines++; }
  },
  thing(g, V, o) {
    const s = this.scale(V, o) * (1 + o.l * 0.06) * (0.86 + 0.14 * o.v), [sx, sy] = V.spot(o), hw = (o.w * s) / 2, hh = (o.h * s) / 2; if (sx + hw < -20 || sy + hh < -20 || sx - hw > V.w + 20 || sy - hh > V.h + 20) return; this.count.things++;
    const C = V.col, d = V.dpr; g.globalAlpha = o.a * o.v; g.save(); g.translate(sx, sy); g.rotate((o.tilt * (1 - o.l) * Math.PI) / 180);
    const shade = (m) => g.drawImage(V.shade, -hw - 9 * m, -hh - 4 * m, hw * 2 + 18 * m, hh * 2 + 20 * m), f = o.f * s, ink = o.ink || (o.kind !== 'pic' && this.shape(o)), st = V.stateOf(o), hot = st === 'working' || st === 'review' ? C.active : st === 'stuck' ? C.needs : null;
    const body = (fill, edge, w = 1.3) => { g.save(); g.scale(f, f); if (fill) { g.fillStyle = fill; g.fill(ink); } if (edge) { g.strokeStyle = edge; g.lineWidth = w / f; g.stroke(ink); } g.restore(); }, W = o.w / o.f, H = o.h / o.f;
    if (o.kind === 'pic') { const im = V.picture(o, hw * 2), e = Math.min(5, 2 + hw / 40); shade(1 + o.l); g.fillStyle = C.photo; g.fillRect(-hw - e, -hh - e, (hw + e) * 2, (hh + e) * 2); if (im) { const a = im.naturalWidth / im.naturalHeight, b = hw / hh, cw = a > b ? im.naturalHeight * b : im.naturalWidth, ch = a > b ? im.naturalHeight : im.naturalWidth / b; g.drawImage(im, (im.naturalWidth - cw) / 2, (im.naturalHeight - ch) * 0.25, cw, ch, -hw, -hh, hw * 2, hh * 2); } else { g.fillStyle = C.sheet; g.fillRect(-hw, -hh, hw * 2, hh * 2); } if (o.t === 0 && hw > 30) { g.fillStyle = C.tape; g.rotate(((hash(o.id) % 9) - 4) / 60); g.fillRect(-15 - (hash(o.id) % 14), -hh - e - 6, 34, 12); } }
    else if (o.kind === 'idea') { const open = o.n.open; shade(0.7); body(open ? C.paper : C.old, C.edge); g.save(); g.scale(f, f); g.fillStyle = open ? C.fold : C.foldOld; g.fill(o.fold); g.restore(); this.write(g, o, s, o.key, C.hand, open ? C.paperInk : C.oldInk, W - 0.8, H - 0.5); if (V.fresh(o)) this.tick(g, C, hw - 3, -hh + 1, 0.62); }
    else if (o.kind === 'rule') { body(C.sign, C.signEdge, o.t ? 1.3 : 1.7); this.write(g, o, s, o.key, C.hand, C.chalk, W - 1.6, H - 0.5, 0, -0.04, 1); }
    else if (o.kind === 'said') { body(C.bubble, null); this.write(g, o, s, `“${o.key}”`, C.hand, C.bubbleInk, W - 0.9, H - 0.7, 0, -0.17); }
    else if (o.kind === 'task') { shade(0.6); body(C.tag, hot || C.line, hot ? 2.2 : 1.3); if (hot) this.window(g, (-W / 2 + 1.25) * f, 0, f * 1.25, hot); else { g.fillStyle = C.board; g.strokeStyle = C.line; g.lineWidth = 1.2; g.beginPath(); g.arc((-W / 2 + 0.95) * f, 0, 0.3 * f, 0, 6.2832); g.fill(); g.stroke(); } this.write(g, o, s, o.key, C.sans, C.chalk, W - 2.5, H - 0.4, 0.8, 0); if (V.fresh(o)) this.tick(g, C, hw - 3, -hh + 1, 0.62); }
    else if (o.kind === 'doc') { shade(0.6); body(C.sheet, C.line); g.save(); g.scale(f, f); g.strokeStyle = C.line; g.lineWidth = 1.3 / f; g.stroke(o.fold); g.restore(); this.write(g, o, s, o.key, C.sans, C.sheetInk, W - 1, H - 1.3, 0, 0.35); }
    if (o === V.sel) { g.globalAlpha = o.v; g.strokeStyle = C.chalk; g.lineWidth = 2; g.beginPath(); g.roundRect(-hw - 8, -hh - 8, hw * 2 + 16, hh * 2 + (o.kind === 'said' ? 22 : 16), 10); g.stroke(); }
    g.restore();
  },
  /* The line under a name says it in words where there is room, and in signs where there isn't. */
  nameHalf(g, V, s, k) { // how large a name and its line will be when the camera is at k
    const px = clamp(s.f * k, V.phone ? 13 : 16, V.phone ? 27 : 40), sub = V.phone ? 12 : 13, note = this.fits(g, V, s, k * s.w + 2); g.font = `500 ${sub}px ${V.col.sans}`; const W = note.reduce((q, p) => q + (p[1] ? g.measureText(p[1]).width : 0) + (p[0] === 'more' ? 0 : 15) + 9, -9); g.font = `500 ${px}px ${V.col.serif}`;
    return [Math.max(W, ...s.n.rows.map((r) => g.measureText(r).width)) / 2, (s.n.rows.length * px * 1.08 + sub + 5) / 2];
  },
  fits(g, V, s, wide) { if (V.phone) return V.note(s, 1); const n = V.note(s); g.font = `500 13px ${V.col.sans}`; return n.reduce((q, p) => q + g.measureText(p[1]).width + (p[0] === 'more' ? 0 : 15) + 9, -9) > wide ? V.note(s, 1) : n; },
  window(g, x, y, h, c) { const w = h * 0.8; g.save(); g.translate(x, y); const p = new Path2D(); p.moveTo(-w / 2, h / 2); p.lineTo(-w / 2, 0); p.arc(0, -h / 2 + w / 2, w / 2, Math.PI, 0); p.lineTo(w / 2, h / 2); p.closePath(); g.fillStyle = c; g.globalAlpha *= 0.6; g.fill(p); g.globalAlpha /= 0.6; g.strokeStyle = c; g.lineWidth = Math.max(1.1, h * 0.085); g.stroke(p); g.beginPath(); g.moveTo(0, -h / 2); g.lineTo(0, h / 2); g.moveTo(-w / 2, h * 0.08); g.lineTo(w / 2, h * 0.08); g.stroke(); g.restore(); },
  tick(g, C, x, y, s = 1) { g.save(); g.translate(x, y); g.scale(s, s); g.strokeStyle = C.done; g.lineWidth = 4; g.beginPath(); g.moveTo(-9, 1); g.quadraticCurveTo(-5, 4, -3, 8); g.quadraticCurveTo(3, -4, 11, -9); g.stroke(); g.restore(); },
  /* A subject's name, always there, and one quiet line under it: who is at work, what finished today, how much more there is. */
  name(g, V, s) {
    const C = V.col, k = V.cam.k, px = clamp(s.f * k, V.phone ? 13 : 16, V.phone ? 27 : 40) * (1 + s.l * 0.03), rows = s.n.rows, [x, y] = V.toScreen(s.x, s.y); s.nameK = px / (s.f * k); s.hit = null; if (x < -300 || x > V.w + 300 || y < -200 || y > V.h + 200) return; this.count.things++;
    const lh = px * 1.08, plain = px / (1 + s.l * 0.03), sub = V.phone ? 12 : 13, note = this.fits(g, V, s, k * s.w + 2), h = rows.length * lh + sub + 5; let y0 = y - h / 2 + lh / 2; g.globalAlpha = 0.35 + 0.65 * s.a; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `500 ${px}px ${C.serif}`; g.fillStyle = C.chalk; const w = Math.max(...rows.map((r) => g.measureText(r).width)); for (const r of rows) { g.fillText(r, x, y0); y0 += lh; }
    g.font = `500 ${sub}px ${C.sans}`; const gap = 9, parts = note.map(([kind, text]) => [kind, text, (text ? g.measureText(text).width : 0) + (kind === 'more' ? 0 : 15)]), W = parts.reduce((q, p) => q + p[2] + gap, -gap); let x0 = x - W / 2; const yy = y0 - lh / 2 + sub / 2 + 5; g.textAlign = 'left';
    for (const [kind, text, wide] of parts) { if (kind === 'more') g.fillStyle = C.chalk2; else if (kind === 'done') { this.tick(g, C, x0 + 5, yy, 0.5); g.fillStyle = C.chalk2; } else { const c = kind === 'stuck' ? C.needs : C.active; this.window(g, x0 + 5, yy, 13, c); g.fillStyle = c; } if (text) g.fillText(text, x0 + (kind === 'more' ? 0 : 15), yy + 0.5); x0 += wide + gap; }
    s.half = [Math.max((w * plain) / px, W) / 2, (rows.length * plain * 1.08 + sub + 5) / 2];
    if (s === V.sel) { g.strokeStyle = C.chalk; g.lineWidth = 2; g.beginPath(); g.roundRect(x - Math.max(w, W) / 2 - 10, y - h / 2 - 6, Math.max(w, W) + 20, h + 12, 10); g.stroke(); }
    s.hit = [x - Math.max(w, W) / 2 - 6, y - h / 2 - 4, x + Math.max(w, W) / 2 + 6, y + h / 2 + 4]; g.globalAlpha = 1;
  },
};
