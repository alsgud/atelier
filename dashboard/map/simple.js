// Simple: the calm montage beside Full (R-30). A port of atelier/design/montage/montage.js and room.js.
// The one rule everything else follows: A THING IS ONLY DRAWN WHEN IT CAN BE READ. Never a scribble or a scrap standing
// in for text. What isn't drawn is counted under its subject ("34 more").
// Shape says what a thing is, so nobody has to learn a legend: a sticky note is an idea, a sign with two points is a
// decision, a speech bubble is what the owner said, a luggage tag is work, a sheet with a folded corner is a paper.
import { V, LIVE, hash, rnd, clamp, toScreen, picture, step, target, role } from './base.js';
import { stateOf, isFresh } from './things.js';
import { Story } from './story.js';
import { fit, pad, light } from './map.js';

export const READ = 10.6; // smaller letters than this are not drawn; a standing word that just misses it is drawn a little larger than its place
export const Simple = {
  CAP: { 0: 23, 1: 15.5, 2: 13.5 }, SMALL: { 0: 17, 1: 13, 2: 12.5 }, // letters stop growing here, so coming closer makes room instead of posters
  cap(o) { return (V.phone ? this.SMALL : this.CAP)[o.t]; },
  up: () => (V.phone ? 12 : 13.5), // how large letters are while you point at a thing
  /* How large a thing is drawn: with the map, until its letters are large enough. lift: how far it is brought up to be read. */
  scale(o, lift = o.f1, k = V.cam.k) {
    if (o.kind === 'pic') return Math.max(k, lift > 0.01 ? ((V.phone ? 92 : 132) * lift) / Math.max(o.w, o.h) : 0);
    const base = Math.max(Math.min(k, this.cap(o) / o.f), !o.t && k * o.f > READ * 0.84 ? READ / o.f : 0); return base + (Math.max(base, this.up() / o.f) - base) * lift;
  },
  shows(o, k = V.cam.k) { // before anyone points or searches
    if (o.t === 2 || (o.t === 1 && V.pick?.id !== o.sub && k < V.near)) return false; if (o.kind === 'pic' && !o.t && k * o.home.f < (V.phone ? 8 : 12)) return false;
    const tiny = o.kind === 'pic' ? Math.max(o.w, o.h) * k < (o.t ? 46 : 26) : Math.min(o.f * k, this.cap(o)) * (o.t === 1 && V.pick ? 1.32 : o.t ? 1 : 1.19) < READ;
    return !tiny && !(V.pick && V.pick.id !== o.sub && o.t);
  },
  half(o, lift, k) { const s = this.scale(o, lift, k); return [(o.w * s) / 2, (o.h * s) / 2]; }, // on the screen

  /* Where a thing is drawn: its place, unless a search or a story had to put it beside a name. Names stop shrinking
     before their mat does, so on a small screen what stands beside one is pushed clear of it, by exactly as much as it
     would touch. */
  push(o, k, n, hw, hh) { const x = (o.x - o.home.x) * k, y = (o.y - o.home.y) * k; return Math.sign(y) * clamp(hh + n[1] + (o.kind === 'pic' && y < 0 ? 5 : 2) - Math.abs(y), 0, 16) * clamp((hw + n[0] - Math.abs(x)) / 12, 0, 1); },
  spot(o) {
    const [x, y] = toScreen(o.x, o.y), n = o.t === 0 && o.home?.half; let dy = o.dy || 0;
    if (n) dy += this.push(o, V.cam.k, n, ...this.half(o, 0));
    return [x + (o.dx || 0), y + dy];
  },
  under(x, y) { // on the screen
    const inside = (o, p) => { const [sx, sy] = this.spot(o), [hw, hh] = this.half(o); return Math.abs(x - sx) < hw + p && Math.abs(y - sy) < hh + p; }, seen = V.P.order.filter((o) => o.want && o.v > 0.4);
    for (const p of [0, V.touch ? 7 : 2]) for (let i = seen.length - 1; i >= 0; i--) if (inside(seen[i], p)) return seen[i];
    for (const s of V.P.subs) if (s.hit && x > s.hit[0] && x < s.hit[2] && y > s.hit[1] && y < s.hit[3]) return s;
    const { cam } = V, mx = (x - V.w / 2) / cam.k + cam.x, my = (y - V.h / 2) / cam.k + cam.y; return V.P.subs.find((s) => Math.abs(mx - s.mat.x) < s.mat.w / 2 && Math.abs(my - s.mat.y) < s.mat.h / 2 && s !== V.pick) || null;
  },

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
  /* From the edge of one box to the edge of another, a little bowed. All on the screen. h: how far it bows to the side. */
  bend(a, b, h) {
    const edge = (o, tx, ty) => { const dx = tx - o[0], dy = ty - o[1], s = Math.min((o[2] + 5) / (Math.abs(dx) || 1e-6), (o[3] + 5) / (Math.abs(dy) || 1e-6), 1); return [o[0] + dx * s, o[1] + dy * s]; }, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, mx = (a[0] + b[0]) / 2 - ((b[1] - a[1]) / d) * h, my = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / d) * h, s = edge(a, mx, my), e = edge(b, mx, my);
    return { s, e, mx, my, len: Math.hypot(e[0] - s[0], e[1] - s[1]), on: (t) => [(1 - t) ** 2 * s[0] + 2 * t * (1 - t) * mx + t * t * e[0], (1 - t) ** 2 * s[1] + 2 * t * (1 - t) * my + t * t * e[1]] };
  },
  arrow(g, a, b, id, q = 1, head = 9, h) { // h: worked out in Room where it matters what the line passes
    const r = rnd(id + '.arrow'), { s, e, mx, my, len } = this.bend(a, b, h ?? (r() < 0.5 ? -1 : 1) * (0.1 + r() * 0.12) * Math.hypot(b[0] - a[0], b[1] - a[1])), long = len + Math.abs(h || 0); if (len < 12) return false;
    g.setLineDash(q < 1 ? [long * 1.15 * q, long * 3] : []); g.beginPath(); g.moveTo(...s); g.quadraticCurveTo(mx, my, ...e); g.stroke(); g.setLineDash([]);
    if (q > 0.85) { const an = Math.atan2(e[1] - my, e[0] - mx); g.beginPath(); for (const t of [2.62, -2.55]) { g.moveTo(...e); g.lineTo(e[0] + Math.cos(an + t) * head, e[1] + Math.sin(an + t) * head); } g.stroke(); }
    return true;
  },
  lines(g, o, text, font, w, h) { // wrapped once for good, in units of its letters; a wider hand than expected gets smaller letters
    if (o.wrap?.font === font) return o.wrap; let px = 20, rows;
    for (; px > 9; px -= 0.5) { g.font = `${px}px ${font}`; rows = ['']; for (const word of text.split(' ')) { const next = rows.at(-1) ? rows.at(-1) + ' ' + word : word; if (g.measureText(next).width > w * 20 && rows.at(-1)) rows.push(word); else rows[rows.length - 1] = next; } if (rows.length * px * 1.26 <= h * 20 + 4 && rows.every((x) => g.measureText(x).width <= w * 20 + 1)) break; }
    return (o.wrap = { font, px: px / 20, rows });
  },
  write(g, o, s, text, font, color, w, h, x = 0, y = 0, center) { const f = o.f * s, t = this.lines(g, o, text, font, w, h), px = Math.max(t.px * f, Math.min(f, 10.2)), lead = px * 1.26; g.font = `${px}px ${font}`; g.fillStyle = color; g.textAlign = center ? 'center' : 'left'; g.textBaseline = 'middle'; t.rows.forEach((r, i) => g.fillText(r, center ? x * f : (x - w / 2) * f, y * f + (i - (t.rows.length - 1) / 2) * lead)); },

  draw(g, P) {
    const C = V.col, d = V.dpr, { x, y, k } = V.cam, plane = () => { g.setTransform(d, 0, 0, d, 0, 0); g.globalAlpha = 1; }; g.lineCap = g.lineJoin = 'round';
    plane(); g.fillStyle = C.board; g.fillRect(0, 0, V.w, V.h); g.setTransform(k * d, 0, 0, k * d, (V.w / 2 - x * k) * d, (V.h / 2 - y * k) * d);
    // Every mat before any thing: when a subject grows, its mat may come to lie partly over the next one's.
    for (const s of P.subs) {
      const m = s.mat, on = Math.max(s.on, s.l * 0.7), path = m.path || this.mat(s); g.globalAlpha = (0.35 + 0.65 * s.a) * s.g; g.fillStyle = C.mat; g.fill(path); if (on > 0.01) { g.globalAlpha = on; g.fillStyle = C.matOn; g.fill(path); }
      /* Someone is at work here, or stuck: the one thing on the whole map that may catch the eye. */
      const hot = s.mine.some((o) => o.state === 'stuck') ? C.needs : s.mine.some((o) => o.state === 'working' || o.state === 'review') ? C.active : null; if (hot) { g.globalAlpha = 0.75 * s.a * s.a * (1 - on * 0.7); g.strokeStyle = hot; g.lineWidth = 1.6 / k; g.stroke(path); }
    }
    plane(); const top = [];
    for (const o of P.order) if (o.v > 0.01) { if (o.lit === 2 || o.found || o.l > 0.01 || o === V.sel) top.push(o); else this.thing(g, o); }
    for (const s of P.subs) this.name(g, s);
    this.links(g); for (const o of top.sort((a, b) => a.l - b.l)) this.thing(g, o); g.globalAlpha = 1; return false;
  },
  links(g) { // what the thing you point at is tied to, or the story's way from step to step
    g.strokeStyle = V.col.chalk; g.lineWidth = 1.5; const box = (o) => [...this.spot(o), ...(o.main ? [(o.w / 2) * V.cam.k * 0.8, (o.h / 2) * V.cam.k * 0.8] : this.half(o))];
    for (const l of V.lines) { g.globalAlpha = 0.8 * V.lineIn * (l.unsure ? 0.5 : 1); this.arrow(g, box(l.a), box(l.b), l.a.id + l.b.id, V.lineIn, 8, l.h); }
  },
  thing(g, o) {
    const s = this.scale(o) * (1 + o.l * 0.06) * (0.86 + 0.14 * o.v), [sx, sy] = this.spot(o), hw = (o.w * s) / 2, hh = (o.h * s) / 2; if (sx + hw < -20 || sy + hh < -20 || sx - hw > V.w + 20 || sy - hh > V.h + 20) return;
    const C = V.col; g.globalAlpha = o.a * o.v; g.save(); g.translate(sx, sy); g.rotate((o.tilt * (1 - o.l) * Math.PI) / 180);
    const shade = (m) => g.drawImage(V.shade, -hw - 9 * m, -hh - 4 * m, hw * 2 + 18 * m, hh * 2 + 20 * m), f = o.f * s, ink = o.kind === 'pic' ? null : o.ink || this.shape(o), st = stateOf(o), hot = st === 'working' || st === 'review' ? C.active : st === 'stuck' ? C.needs : null;
    const body = (fill, edge, w = 1.3) => { g.save(); g.scale(f, f); if (fill) { g.fillStyle = fill; g.fill(ink); } if (edge) { g.strokeStyle = edge; g.lineWidth = w / f; g.stroke(ink); } g.restore(); }, W = o.w / o.f, H = o.h / o.f;
    if (o.kind === 'pic') {
      const im = picture(o, hw * 2), e = Math.min(5, 2 + hw / 40); shade(1 + o.l); g.fillStyle = C.photo; g.fillRect(-hw - e, -hh - e, (hw + e) * 2, (hh + e) * 2);
      if (im) { const nw = im.naturalWidth, nh = im.naturalHeight, b = hw / hh, cw = nw / nh > b ? nh * b : nw, ch = nw / nh > b ? nh : nw / b; g.drawImage(im, (nw - cw) / 2, (nh - ch) * 0.25, cw, ch, -hw, -hh, hw * 2, hh * 2); } else { g.fillStyle = C.sheet; g.fillRect(-hw, -hh, hw * 2, hh * 2); }
      if (o.t === 0 && hw > 30) { g.fillStyle = C.tape; g.rotate(((hash(o.id) % 9) - 4) / 60); g.fillRect(-15 - (hash(o.id) % 14), -hh - e - 6, 34, 12); }
    } else if (o.kind === 'idea') { const open = o.n.open; shade(0.7); body(open ? C.paper : C.old, C.edge); g.save(); g.scale(f, f); g.fillStyle = open ? C.fold : C.foldOld; g.fill(o.fold); g.restore(); this.write(g, o, s, o.key, C.hand, open ? C.paperInk : C.oldInk, W - 0.8, H - 0.5); if (isFresh(o)) this.tick(g, C, hw - 3, -hh + 1, 0.62); }
    else if (o.kind === 'rule') { body(C.sign, C.signEdge, o.t ? 1.3 : 1.7); this.write(g, o, s, o.key, C.hand, C.chalk, W - 1.6, H - 0.5, 0, -0.04, 1); }
    else if (o.kind === 'said') { body(C.bubble, null); this.write(g, o, s, `“${o.key}”`, C.hand, C.bubbleInk, W - 0.9, H - 0.7, 0, -0.17); }
    else if (o.kind === 'task') { shade(0.6); body(C.tag, hot || C.line, hot ? 2.2 : 1.3); if (hot) this.window(g, (-W / 2 + 1.25) * f, 0, f * 1.25, hot); else if (st === 'quiet') this.window(g, (-W / 2 + 1.25) * f, 0, f * 1.25, C.chalk2, true); else { g.fillStyle = C.board; g.strokeStyle = C.line; g.lineWidth = 1.2; g.beginPath(); g.arc((-W / 2 + 0.95) * f, 0, 0.3 * f, 0, 6.2832); g.fill(); g.stroke(); } this.write(g, o, s, o.key, C.sans, C.chalk, W - 2.5, H - 0.4, 0.8, 0); if (isFresh(o)) this.tick(g, C, hw - 3, -hh + 1, 0.62); }
    else if (o.kind === 'doc') { shade(0.6); body(C.sheet, C.line); g.save(); g.scale(f, f); g.strokeStyle = C.line; g.lineWidth = 1.3 / f; g.stroke(o.fold); g.restore(); this.write(g, o, s, o.key, C.sans, C.sheetInk, W - 1, H - 1.3, 0, 0.35); }
    if (o === V.sel) { g.globalAlpha = o.v; g.strokeStyle = C.chalk; g.lineWidth = 2; g.beginPath(); g.roundRect(-hw - 8, -hh - 8, hw * 2 + 16, hh * 2 + (o.kind === 'said' ? 22 : 16), 10); g.stroke(); }
    g.restore();
  },
  window(g, x, y, h, c, dark) { // dark: nobody is known to be behind it (gone quiet), so only its frame is drawn
    const w = h * 0.8; g.save(); g.translate(x, y); const p = new Path2D(); p.moveTo(-w / 2, h / 2); p.lineTo(-w / 2, 0); p.arc(0, -h / 2 + w / 2, w / 2, Math.PI, 0); p.lineTo(w / 2, h / 2); p.closePath(); g.fillStyle = c; if (!dark) { g.globalAlpha *= 0.6; g.fill(p); g.globalAlpha /= 0.6; } g.strokeStyle = c; g.lineWidth = Math.max(1.1, h * 0.085); g.stroke(p); g.beginPath(); g.moveTo(0, -h / 2); g.lineTo(0, h / 2); g.moveTo(-w / 2, h * 0.08); g.lineTo(w / 2, h * 0.08); g.stroke(); g.restore(); },
  tick(g, C, x, y, s = 1) { g.save(); g.translate(x, y); g.scale(s, s); g.strokeStyle = C.done; g.lineWidth = 4; g.beginPath(); g.moveTo(-9, 1); g.quadraticCurveTo(-5, 4, -3, 8); g.quadraticCurveTo(3, -4, 11, -9); g.stroke(); g.restore(); },

  /* The quiet line under a subject: who is at work, what finished in the last day, and how much is held back. In words
     where there is room, in signs where there isn't. */
  note(s, small) {
    const live = s.mine.filter((o) => ['working', 'review'].includes(o.state)), stuck = s.mine.filter((o) => o.state === 'stuck'), hush = s.mine.filter((o) => o.state === 'quiet').length, done = s.mine.filter((o) => o.state && isFresh(o)).length, more = s.mine.filter((o) => !o.out).length, out = [];
    if (stuck.length) out.push(['stuck', small ? '' : stuck.length > 1 ? `${stuck.length} stuck` : 'Stuck']); if (live.length) out.push(['work', small ? (live.length > 1 ? `${live.length}` : '') : live.length > 1 ? `${live.length} working` : role(live[0])]);
    if (hush) out.push(['hush', small ? (hush > 1 ? `${hush}` : '') : hush > 1 ? `${hush} gone quiet` : 'Gone quiet']);
    if (done) out.push(['done', `${done}${small ? '' : ' today'}`]); if (more) out.push(['more', `${more} more`]); return out;
  },
  wide(g, notes, sub) { g.font = `500 ${sub}px ${V.col.sans}`; return notes.reduce((q, [kind, text]) => q + (text ? g.measureText(text).width : 0) + (kind === 'more' ? 0 : 15) + 9, -9); },
  fits(g, s, room) { if (V.phone) return this.note(s, 1); const n = this.note(s); return this.wide(g, n, 13) > room ? this.note(s, 1) : n; },
  nameHalf(g, s, k) { // how large a name and its line will be when the camera is at k
    const px = clamp(s.f * k, V.phone ? 13 : 16, V.phone ? 27 : 40), sub = V.phone ? 12 : 13, W = this.wide(g, this.fits(g, s, k * s.w + 2), sub); g.font = `500 ${px}px ${V.col.serif}`;
    return [Math.max(W, ...s.n.rows.map((r) => g.measureText(r).width)) / 2, (s.n.rows.length * px * 1.08 + sub + 5) / 2];
  },
  name(g, s) {
    const C = V.col, k = V.cam.k, plain = clamp(s.f * k, V.phone ? 13 : 16, V.phone ? 27 : 40), px = plain * (1 + s.l * 0.03), rows = s.n.rows, [x, y] = toScreen(s.x, s.y); s.hit = null; if (x < -300 || x > V.w + 300 || y < -200 || y > V.h + 200) return;
    const lh = px * 1.08, sub = V.phone ? 12 : 13, note = this.fits(g, s, k * s.w + 2), h = rows.length * lh + sub + 5, W = this.wide(g, note, sub), fade = (0.35 + 0.65 * s.a) * s.g; let y0 = y - h / 2 + lh / 2;
    g.globalAlpha = fade; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `500 ${px}px ${C.serif}`; g.fillStyle = C.chalk; const w = Math.max(...rows.map((r) => g.measureText(r).width)); for (const r of rows) { g.fillText(r, x, y0); y0 += lh; }
    g.font = `500 ${sub}px ${C.sans}`; let x0 = x - W / 2; const yy = y0 - lh / 2 + sub / 2 + 5; g.textAlign = 'left';
    for (const [kind, text] of note) { if (kind === 'more') g.fillStyle = C.chalk2; else if (kind === 'done') { this.tick(g, C, x0 + 5, yy, 0.5); g.fillStyle = C.chalk2; } else { const c = kind === 'stuck' ? C.needs : kind === 'hush' ? C.chalk2 : C.active; this.window(g, x0 + 5, yy, 13, c, kind === 'hush'); g.fillStyle = c; } const lead = kind === 'more' ? 0 : 15; if (text) g.fillText(text, x0 + lead, yy + 0.5); x0 += (text ? g.measureText(text).width : 0) + lead + 9; }
    /* What stands beside a name keeps clear of it. Measured anew only when the size changes: a thing that finishes changes
       the line under the name, and that must not nudge what stands there. */
    if (s.halfK !== k || !s.half) { s.half = [Math.max((w * plain) / px, W) / 2, (rows.length * plain * 1.08 + sub + 5) / 2]; s.halfK = k; }
    const wide = Math.max(w, W) / 2; if (s === V.sel) { g.strokeStyle = C.chalk; g.lineWidth = 2; g.beginPath(); g.roundRect(x - wide - 10, y - h / 2 - 6, wide * 2 + 20, h + 12, 10); g.stroke(); }
    s.hit = [x - wide - 6, y - h / 2 - 4, x + wide + 6, y + h / 2 + 4]; g.globalAlpha = 1;
  },
};

/* ── Who gets room beside a picked subject ──
   Places are made for a large screen; letters stop shrinking before the map does, so in a small frame the kept room can
   be too little. Three jobs, all in screen sizes:
   - What comes out with a subject comes out only where it covers nobody. The rest is counted under the name instead.
   - A held-back thing that its story, or you, ask for gets free room of its own, near its place. What stands never moves for it.
   - A line between two things goes round what is lit and round the name, so every line can be followed.
   Worked out for where the camera is going, not where it is, so nothing changes its mind on the way. */
const meet = (a, b, m) => Math.abs(a[0] - b[0]) < a[2] + b[2] + m && Math.abs(a[1] - b[1]) < a[3] + b[3] + m;
/* Row by row or column by column, from each corner, with room for the lines first and then without. */
const PACKED = [[5], [18, 9, 5]].flatMap((gaps) => [1, 0].flatMap((big) => [3, 0, 1, 2].flatMap((corner) => [0, 1].map((tall) => ({ gaps, lifts: [0.55, 0.2], pull: 0, big, corner, tall })))));
export const Room = {
  key: '', base: '', box: new Map(), seats: new Map(), steps: [],
  reset() { this.key = this.base = ''; this.box = new Map(); this.seats = new Map(); this.steps = []; },
  /* How far a thing that came with its subject is brought up to be read. It doesn't grow further when pointed at: its room is taken. */
  rest: (o, k) => (o.t === 1 && o.f * k < READ ? (o.kind === 'pic' ? 0.55 : Math.max(V.phone ? 0.55 : 0.25, Room.least(o, k))) : 0),
  least: (o, k) => clamp((READ - o.f * k) / (Simple.up() - o.f * k), 0, 1), // no letters under READ, however little room there is
  clear() { if (!this.key) return; this.reset(); for (const o of V.P.all) { o.ax = o.ay = 0; o.full = o.up = null; } },
  at(o, lift) { const k = this.k, [hw, hh] = Simple.half(o, lift, k), [w0, h0] = Simple.half(o, 0, k); return [o.x * k, o.y * k + (o.t ? 0 : Simple.push(o, k, this.half, w0, h0)), hw, hh]; },
  /* Its own place, or free room just beside it: it isn't on the map yet, so nothing is seen to move. */
  seat(o, b, out) {
    const a = this.area, taken = (x, y) => { const q = [x, y, b[2], b[3]]; return x - b[2] < a[0] - 4 || x + b[2] > a[2] + 4 || y - b[3] < a[1] - 4 || y + b[3] > a[3] + 4 || meet(q, this.name, 1) || out.some((z) => meet(q, z, 1)); };
    for (let i = 0; i < 70; i++) { const d = i && 5 + i * 0.75, x = b[0] + Math.cos(i * 2.399) * d * 1.2, y = b[1] + Math.sin(i * 2.399) * d; if (!taken(x, y)) return [x, y, b[2], b[3]]; }
    return null;
  },
  sit(o, lift, out) { const b = this.at(o, lift), spot = this.seat(o, b, out); this.seats.set(o, spot && [spot, spot[0] - b[0], spot[1] - b[1]]); if (spot) out.push(spot); },
  /* Things that arrive while their subject is picked find room round what is out already. */
  arrive(list) {
    if (!this.key || !V.pick) return; const out = [...this.box.values()];
    for (const o of list) if (o.sub === V.pick.id && !o.main && o.t < 2 && Simple.shows(o, this.k)) { this.sit(o, o.t ? this.rest(o, this.k) : 0, out); this.take(o); }
  },
  take(o) { const s = this.seats.get(o); if (!s) { o.full = 1; return; } [, o.ax, o.ay] = s; o.full = null; this.box.set(o, s[0]); },
  work() {
    const s = V.pick; if (!s) return this.clear(); const k = target().k; if (V.fingers.size > 1 && this.key && Math.abs(Math.log(k / this.k)) < 0.06) return; // while two fingers pinch, now and then is enough
    const base = [V.P.form, s.id, V.w, V.h, k.toFixed(4)].join('|'), asked = V.trail || [V.sel, V.hover].filter((o, i, l) => o && !o.main && o.sub === s.id && l.indexOf(o) === i), key = [base, !!V.trail, ...asked.map((o) => o.id)].join('|'); if (key === this.key) return;
    const g = V.g, seats = base === this.base ? this.seats : null; this.key ||= 'x'; this.clear(); this.key = key; this.k = k;
    if (!seats) {
      this.half = Simple.nameHalf(g, s, k); this.name = [s.x * k, s.y * k, ...this.half];
      /* The part of the screen the subject was brought to, less the bars and the story. */
      const f = fit([s], 9), [t, r, e, l] = pad(), mx = (x) => ((x - V.w / 2) / f.k + f.x) * k, my = (y) => ((y - V.h / 2) / f.k + f.y) * k; this.area = [mx(l + 6), my(t + 6), mx(V.w - r - 6), my(V.h - e - 6)];
      const out = [], live = (o) => (LIVE.includes(o.state) ? 1 : 0); this.seats = new Map();
      for (const o of s.mine) if (!o.t && Simple.shows(o, k)) { const b = this.at(o, 0); this.seats.set(o, [b, 0, 0]); out.push(b); }
      for (const o of s.mine.filter((o) => o.t === 1 && Simple.shows(o, k)).sort((a, b) => live(b) - live(a) || b.w8 - a.w8 || (a.id < b.id ? -1 : 1))) this.sit(o, this.rest(o, k), out);
    } else this.seats = seats; // only what is asked for changed: what came out stays exactly where it is
    this.base = base; for (const o of this.seats.keys()) if (V.P.by[o.id] === o) this.take(o);
    const dim = [...this.box].filter(([o]) => !asked.includes(o)).map(([, b]) => [...b, 1]), come = asked.filter((o) => !this.box.has(o)), had = new Map(this.box); for (const q of V.P.subs) if (q !== s) dim.push([q.x * k, q.y * k, ...Simple.nameHalf(g, q, k), 0.3]);
    /* Near their places and well apart. Where that leaves out a step or hides a line (a long story on a phone), again: smaller, closer, the largest first, and at last packed from each corner in turn. The first that leaves nothing out counts, or else the best. */
    const ways = V.trail ? [{ gaps: [28, 10], lifts: [1, 0.55], pull: 0.5 }, { gaps: [40, 20], lifts: [0.55], pull: 0.2 }, { gaps: [14, 6], lifts: [0.55, 0.2], pull: 0.3, big: 1 }, { gaps: [5], lifts: [0.55, 0.2], pull: 0, big: 1 }, ...PACKED] : [{ gaps: [5], lifts: [1, 0.55], pull: 0.5 }]; let kept = null;
    if (come.length) for (const way of ways) {
      let lost = this.put(way, come, asked, had, dim) * 10;
      if (V.trail) { const l = asked.map((o) => this.box.get(o)).filter(Boolean); for (let i = 1; i < l.length; i++) { const b = this.bow(l[i - 1], l[i], l, 1); if (b.hid > 4) lost += 0.5 + b.hid / 25; if (b.over) lost += 0.5; } }
      if (!kept || lost < kept.lost) kept = { lost, box: this.box, set: come.map((o) => [o, o.up, o.ax, o.ay]) }; if (!lost) break;
    }
    if (kept) { this.box = kept.box; for (const [o, up, ax, ay] of kept.set) Object.assign(o, { up, ax, ay }); }
    this.steps = V.trail ? asked.filter((o) => this.box.has(o)) : [];
  },
  /* One way of finding room for what was asked for. Says how many found none. */
  put({ gaps, lifts, pull, big, corner = 0, tall }, come, asked, had, dim) {
    this.box = new Map(had); let lost = 0; const { area, name } = this, lit = asked.filter((o) => had.has(o)).map((o) => had.get(o)), size = (o) => { const b = this.at(o, 0.55); return b[2] * b[3]; };
    for (const o of big ? [...come].sort((a, b) => size(b) - size(a)) : come) {
      let best = null; const cx = corner & 1 ? area[2] : area[0], cy = corner & 2 ? area[3] : area[1], i = asked.indexOf(o), from = this.at(o, 1), near = V.trail ? [asked[i - 1], asked[i + 1]].map((x) => x && this.box.get(x)).filter(Boolean) : [], drawn = V.trail ? asked.slice(1).map((x, j) => [this.box.get(asked[j]), this.box.get(x)]).filter(([a, b]) => a && b) : [];
      for (const gap of gaps) { for (let lift of lifts) {
        if (o.kind !== 'pic') lift = Math.max(lift, this.least(o, this.k)); else if (lift < 0.5) continue; const [, , hw, hh] = this.at(o, lift), try_ = (x, y) => {
          let v = pull ? Math.hypot(x - from[0], y - from[1]) * pull : Math.abs(x - cx) * (tall ? 3 : 1) + Math.abs(y - cy) * (tall ? 1 : 3); if (best && v >= best.v) return; const me = [x, y, hw, hh]; if (meet(me, name, 7) || lit.some((q) => meet(me, q, gap))) return;
          for (const q of dim) { const a = Math.min(hw * 2, hw + q[2] + 3 - Math.abs(x - q[0])), b = Math.min(hh * 2, hh + q[3] + 3 - Math.abs(y - q[1])); if (a > 0 && b > 0) v += 60 * q[4] + ((a * b) / (hw * hh * 4)) * 440 * q[4]; }
          for (const q of near) { v += Math.hypot(q[0] - x, q[1] - y) * 0.12; for (const z of [name, ...lit]) if (z !== q && this.cross(me, q, z)) v += 200; } for (const [a, b] of drawn) if (this.cross(a, b, me)) v += 260; if (!best || v < best.v) best = { v, b: me, lift };
        };
        try_(clamp(from[0], area[0] + hw, area[2] - hw), clamp(from[1], area[1] + hh, area[3] - hh)); for (let y = area[1] + hh; y <= area[3] - hh; y += pull ? 11 : 6) for (let x = area[0] + hw; x <= area[2] - hw; x += pull ? 11 : 6) try_(x, y); if (best) break;
      } if (best) break; }
      o.up = null; o.ax = o.ay = 0; if (!best) lost++; if (!best && V.trail) continue; const b = best ? best.b : from, was = this.at(o, 0); this.box.set(o, b); lit.push(b); o.up = best ? best.lift : 1; o.ax = b[0] - was[0]; o.ay = b[1] - was[1];
    }
    return lost;
  },
  /* Does the straight way from a to b lead over this box? */
  cross(a, b, q) { let lo = 0, hi = 1; for (const [p, d, c, h] of [[a[0], b[0] - a[0], q[0], q[2]], [a[1], b[1] - a[1], q[1], q[3]]]) { if (Math.abs(d) < 1e-6) { if (Math.abs(p - c) > h) return false; continue; } const u = (c - h - p) / d, w = (c + h - p) / d; lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w)); } return lo < hi; },
  /* How far a line has to bow, and to which side, to stay in sight. Two things side by side are joined by an arch over them. */
  route() {
    if (!V.pick) return; const lit = this.steps.map((o) => this.box.get(o)); for (const l of V.lines) { const a = this.box.get(l.a), b = this.box.get(l.b); if (a && b) l.h = this.bow(a, b, lit, hash(l.a.id + l.b.id) & 1 ? 1 : -1).h; }
  },
  /* `over`: how much of the line lies on the subject's name. The design let that pass cheaply, and a few lines ran right
     through a name; now a line takes a wide bow, or leaves the free part of the screen a little, before it does that. */
  bow(a, b, lit, first) {
    const inside = (x, y, q, m) => Math.abs(x - q[0]) < q[2] + m && Math.abs(y - q[1]) < q[3] + m, rest = [...this.box.values()], A = this.area, d = Math.hypot(b[0] - a[0], b[1] - a[1]); let best = null;
    for (const size of [0.13 * d, 0.24 * d, 0.4 * d, 0.6 * d, 0.85 * d, 1.2 * d, 1.6 * d, 45, 70, 100, 140, 190, 250, 320, 400, 500, 620]) for (const side of [first, -first]) {
      const h = size * side, c = Simple.bend(a, b, h); let v = size * 0.14 + (c.len < 20 ? 900 : 0), hid = c.len < 20 ? 25 : 0, over = 0;
      for (let i = 0; i <= 40; i++) {
        const [x, y] = c.on(i / 40), off = x < A[0] || x > A[2] || y < A[1] || y > A[3], gone = Math.max(A[0] - 14 - x, x - A[2] - 14, A[1] - 14 - y, y - A[3] - 14) > 0;
        if (inside(x, y, a, 1) || inside(x, y, b, 1) || lit.some((q) => q !== a && q !== b && inside(x, y, q, 3))) { v += 36; hid += 0.6; } if (inside(x, y, this.name, 7)) { v += 160; over++; } if (gone) v += 40; else if (off) v += 14; for (const q of rest) if (q !== a && q !== b && inside(x, y, q, 0)) v += 0.5;
      }
      if (!best || v < best.v) best = { h, v, hid, over };
    }
    return best;
  },
};

/* Things found by a search are drawn large enough to read even from far away. One that stood there already stays put. The
   others come out at their place, or just beside it when a name or a better match is in the way; what still finds no
   room is only counted. Worked out once per step of zoom, so nothing flickers. */
export function found() {
  const P = V.P, { hits } = V;
  if (!hits.length) { if (V.spreadKey) { V.spreadKey = ''; for (const o of P.all) { o.found = 0; if (!V.pick) o.ax = o.ay = 0; } } return; }
  const n = Math.round(Math.log2(V.cam.k) * 4), key = [P.form, V.query, V.group?.key, n, V.w, hits.length].join('|'); if (key === V.spreadKey) return; V.spreadKey = key; for (const o of P.all) { o.found = 0; o.ax = o.ay = 0; }
  const K = 2 ** (n / 4), put = P.subs.map((s) => [s.x * K, s.y * K, Math.max(s.w * K, V.phone ? 88 : 104), Math.max(s.h * K, V.phone ? 48 : 58)]), free = (x, y, w, h, m = 4) => !put.some((q) => Math.abs(q[0] - x) < (q[2] + w) / 2 + m && Math.abs(q[1] - y) < (q[3] + h) / 2 + m), side = V.phone ? 84 : 124;
  const edge = (f) => P.subs.map(({ mat: m }) => f(m)), L = Math.min(...edge((m) => m.x - m.w / 2)) * K, T = Math.min(...edge((m) => m.y - m.h / 2)) * K, R = Math.max(...edge((m) => m.x + m.w / 2)) * K, B = Math.max(...edge((m) => m.y + m.h / 2)) * K; // never past the edge of the map, where the bars are
  for (const o of hits) if (o.main) o.found = 1;
  for (const o of hits.filter((o) => !o.main).sort((a, b) => (a.t === 0 ? 0 : 1) - (b.t === 0 ? 0 : 1))) {
    const s = o.kind === 'pic' ? Math.max(K, side / Math.max(o.w, o.h)) : Math.max(Math.min(K, Simple.cap(o) / o.f), Simple.up() / o.f), w = o.w * s, h = o.h * s, x = o.x * K, y = o.y * K; if (put.length > P.subs.length + (V.phone ? 14 : 30)) break;
    if (o.t === 0) { o.found = 1; put.push([x, y, w, h]); continue; }
    for (let i = 0; i < 90; i++) { const a = i * 2.399, d = i ? 6 + i * 1.5 : 0, dx = Math.cos(a) * d * 1.3, dy = Math.sin(a) * d; if (x + dx - w / 2 < L || x + dx + w / 2 > R || y + dy - h / 2 < T || y + dy + h / 2 > B) continue; if (free(x + dx, y + dy, w, h)) { o.found = 1; o.ax = dx; o.ay = dy; put.push([x + dx, y + dy, w, h]); break; } }
  }
}

/* ── What is out in this frame, and how bright ── */
export function fade(aim) {
  found(); { const was = Room.key; Room.work(); if (Room.key !== was) light(); }
  const f = V.focus, q = step(70), soft = step(V.hover && !V.sel ? 120 : 75), asked = !!(V.query || V.group), rest = V.trail ? 0.36 : Story.now && !asked ? 0.68 : V.hover && !V.hits.length ? 0.6 : 0.3; aim(V, 'lineIn', V.lines.length ? 1 : 0, step(110));
  for (const o of V.P.all) {
    const dim = f && !o.lit ? rest : 1, away = V.pick && (o.main ? o !== V.pick : V.pick.id !== o.sub); aim(o, 'g', 1, step(140)); aim(o, 'a', away ? Math.min(dim, o.lit ? 1 : 0.26) : o.main && f && !o.lit ? 0.6 : dim, soft); aim(o, 'l', o === V.hover || o === V.sel ? 1 : 0, step(55)); if (o.main) { aim(o, 'on', o === V.pick ? 1 : 0, q); continue; }
    /* Words too dim to read are not drawn either: while you search, or beside a subject you picked, only names and pictures stay. */
    const forced = o === V.hover || o === V.sel || (V.trail && Room.steps.includes(o)) || o.found; o.out = Simple.shows(o) && !(o.kind !== 'pic' && away) && !o.full; o.want = !!(forced || (o.out && !(o.kind !== 'pic' && asked && !o.lit)));
    if (o.v < 0.02) { o.dx = o.ax || 0; o.dy = o.ay || 0; } else if (o.want) { aim(o, 'dx', o.ax || 0, q); aim(o, 'dy', o.ay || 0, q); }
    aim(o, 'v', o.want ? 1 : 0, step(o.want ? 90 : 60)); aim(o, 'f1', V.pick?.id === o.sub ? (o.up ?? Room.rest(o, V.cam.k)) : forced ? 1 : 0, step(70));
  }
}
