/* Take 1, the vault. Grown from Obsidian's graph, with two things it doesn't have: a thing's SHAPE says what it is, and
   names come to you. Seen whole you read the subjects; move, and the names near your pointer (on a phone: near the
   middle of the screen) light up as you pass, so wandering itself is reading. Nothing ever drifts. */
const Vault = {
  at: (o) => [o.vx, o.vy], reach: (o) => o.r,
  setup(P) { // one soft light per subject, so the groups are felt before a line is read
    const base = [new Path2D(), new Path2D()];
    for (const l of P.links) base[l.a.sub === l.b.sub ? 0 : 1].addPath(this.line(l));
    P.vault = { base, order: [...P.all].sort((a, b) => b.w - a.w) };
  },
  line(l) { if (l.p) return l.p; const { a, b } = l, p = new Path2D(), dx = b.vx - a.vx, dy = b.vy - a.vy, d = Math.hypot(dx, dy) || 1, bend = ((hash(a.id + b.id) % 200) / 100 - 1) * 0.12; l.c = [(a.vx + b.vx) / 2 - dy * bend, (a.vy + b.vy) / 2 + dx * bend]; p.moveTo(a.vx, a.vy); p.quadraticCurveTo(l.c[0], l.c[1], b.vx, b.vy); return (l.p = p); },
  shape(g, o, r) {
    const { vx: x, vy: y } = o; g.beginPath();
    switch (o.kind) {
      case 'idea': g.moveTo(x - r * 0.82, y + r); g.lineTo(x - r * 0.82, y - r * 0.18); g.arc(x, y - r * 0.18, r * 0.82, Math.PI, 0); g.lineTo(x + r * 0.82, y + r); g.closePath(); break;
      case 'rule': g.moveTo(x, y - r * 1.12); g.lineTo(x + r * 1.12, y); g.lineTo(x, y + r * 1.12); g.lineTo(x - r * 1.12, y); g.closePath(); break;
      case 'said': g.ellipse(x, y - r * 0.12, r * 1.15, r * 0.85, 0, Math.PI * 0.72, Math.PI * 2.55); g.lineTo(x - r * 0.75, y + r * 1.15); g.closePath(); break;
      case 'doc': g.rect(x - r * 0.75, y - r, r * 1.5, r * 2); break;
      case 'pic': g.roundRect(x - r * 1.25, y - r * 0.9, r * 2.5, r * 1.8, r * 0.28); break;
      default: g.arc(x, y, r, 0, 6.2832);
    }
  },
  draw(g, V, P) {
    const { k } = V.cam, C = V.col, v = P.vault, dim = V.dim;
    for (const s of P.subs) { const [x, y] = [s.vx, s.vy], R = 150 + s.deg * 2.2, gr = g.createRadialGradient(x, y, 0, x, y, R), a = 0.13 * (0.35 + 0.65 * s.a); gr.addColorStop(0, `rgba(${C.glow},${a})`); gr.addColorStop(1, `rgba(${C.glow},0)`); g.fillStyle = gr; g.fillRect(x - R, y - R, R * 2, R * 2); }
    g.strokeStyle = C.pencil; g.lineWidth = 0.9 / Math.max(0.55, Math.min(1.6, k)); if (!V.time) { g.globalAlpha = 0.34 * (1 - dim * 0.82); g.stroke(v.base[0]); g.globalAlpha = 0.12 * (1 - dim * 0.85); g.stroke(v.base[1]); }
    else for (const l of P.links) { const q = Math.min(l.a.g, l.b.g); if (q > 0.02) { g.globalAlpha = (l.a.sub === l.b.sub ? 0.34 : 0.12) * q * (1 - dim * 0.82); g.stroke(this.line(l)); } }
    if (V.lines.length) { g.strokeStyle = C.chalk; for (const l of V.lines) { g.globalAlpha = Math.min(l.a.g, l.b.g) * V.lineIn * (V.lines.length > 40 ? 0.4 : 0.72); g.lineWidth = (V.lines.length > 40 ? 1 : 1.5) / k; if (l.unsure) g.setLineDash([5 / k, 5 / k]); g.stroke(this.line(l)); if (l.unsure) g.setLineDash([]); } }
    for (let i = v.order.length - 1; i >= 0; i--) {
      const o = v.order[i]; if (o.g < 0.02 || !V.sees(o.vx, o.vy, 60)) continue;
      const near = o.l, r = Math.max(o.r, (o.kind === 'piece' ? 1.4 : 2.6) / k) * (0.4 + 0.6 * o.g) * (1 + near * 0.35); g.globalAlpha = o.a * o.g; this.shape(g, o, r);
      const s = o.state && V.stateOf(o), hot = s === 'working' || s === 'review' ? C.active : s === 'stuck' ? C.needs : V.fresh(o) ? C.done : null;
      if (o.kind === 'part') { g.fillStyle = C.chalk; g.fill(); g.lineWidth = 1.2 / k; g.strokeStyle = C.pencil; g.beginPath(); g.arc(o.vx, o.vy, r + 6 / k, 0, 6.2832); g.stroke(); }
      else if (o.kind === 'doc' || (o.kind === 'idea' && o.n.open)) { g.fillStyle = o.kind === 'idea' ? C.chalk : C.board; g.fill(); g.lineWidth = Math.max(1 / k, r * 0.17); g.strokeStyle = o.kind === 'idea' ? C.chalk : C.mid; g.stroke(); }
      else { g.fillStyle = hot || (o.kind === 'pic' ? C.chalk2 : near > 0.4 ? C.chalk : o.kind === 'piece' ? C.pencil : C.mid); g.fill(); const im = o.kind === 'pic' && r * k > 22 && V.picture(o, r * 2.5 * k); if (im) { // near enough to be worth seeing: the sign turns into the picture itself
        g.save(); this.shape(g, o, r); g.clip(); const w = r * 2.5, h = r * 1.8, q = Math.max(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * q, ih = im.naturalHeight * q; g.drawImage(im, o.vx - iw / 2, o.vy - h / 2 - (ih - h) * 0.22, iw, ih); g.restore(); } else if (o.kind === 'pic') { g.fillStyle = C.board; g.beginPath(); g.moveTo(o.vx - r * 0.95, o.vy + r * 0.62); g.lineTo(o.vx - r * 0.25, o.vy - r * 0.3); g.lineTo(o.vx + r * 0.2, o.vy + r * 0.2); g.lineTo(o.vx + r * 0.5, o.vy - r * 0.1); g.lineTo(o.vx + r * 0.98, o.vy + r * 0.62); g.fill(); } }
      if (o === V.sel) { g.globalAlpha = 1; g.lineWidth = 2 / k; g.strokeStyle = C.ring; g.beginPath(); g.arc(o.vx, o.vy, r * 1.3 + 5 / k, 0, 6.2832); g.stroke(); }
    }
    g.globalAlpha = 1;
  },
  names(g, V, P) { // screen space. Fixed order, so while you drag, a name never gives way to another and back
    const { k } = V.cam, C = V.col, put = P.all.filter((o) => o.kind === 'pic' || o.n.main || o.n.open).map((o) => { const [x, y] = V.toScreen(o.vx, o.vy), r = o.r * k * (o.kind === 'pic' ? 1.1 : 0.8); return [x - r, y - r * 0.8, x + r, y + r * 0.8, o]; }).concat(V.cards), lens = V.lens(), R = V.touch ? 150 : 170; let moving = false; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineJoin = 'round';
    const list = V.focus ? [...P.vault.order].sort((a, b) => b.lit - a.lit || b.w - a.w) : P.vault.order; let many = 0; const t0 = performance.now();
    for (const o of list) {
      const [x, y] = V.toScreen(o.vx, o.vy); let want = 0;
      if (o.g > 0.5 && x > -80 && x < V.w + 80 && y > -30 && y < V.h + 30) {
        const d = lens ? Math.hypot(x - lens[0], y - lens[1]) : 1e9, main = o.kind === 'part';
        if (V.focus) want = o.lit === 2 ? 1 : o.lit === 1 && many < 34 ? 0.9 : main ? 0.3 : 0;
        else want = main ? 1 : Math.max(k * o.w > (o.kind === 'piece' ? 13 : 24) ? 0.86 : 0, d < R ? Math.min(1, (1 - d / R) * 2.1) : 0);
        if (want > 0.05) {
          const px = main ? Math.max(15, Math.min(34, (9 + k * 11) * (0.86 + Math.min(0.5, o.deg / 110)))) : 12.5; g.font = `${main ? 500 : o.n.open || o.lit === 2 ? 600 : 400} ${px}px ${main ? C.serif : C.sans}`; const key = Math.round(px * 4) + '|' + g.font.slice(0, 3); if (o.nk !== key && !main && performance.now() - t0 > 14) { moving = true; continue; } if (o.nk !== key) { o.nk = key; o.nw = g.measureText(o.tag).width; }
          const R1 = Math.max(o.r * (1 + o.l * 0.35), 2.6 / k) * k, frame = (cx, t) => [cx - o.nw / 2 - 3, t - 2, cx + o.nw / 2 + 3, t + px + 4]; let cx = V.focus && x > 0 && x < V.w ? clamp(x, Math.min(V.w / 2, o.nw / 2 + 8), Math.max(V.w / 2, V.w - o.nw / 2 - 8)) : x, top = y + R1 + (main ? 9 : 4), box = frame(cx, top);
          if (main) { // a subject is always named: under it, over it, or beside it, wherever it covers least
            let least = 1e9; for (const [a, t] of [[x, top], [x, y - R1 - px - 12], [x + R1 + 12 + o.nw / 2, y - px * 0.6], [x - R1 - 12 - o.nw / 2, y - px * 0.6]]) { const f = frame(a, t); let c = 0; for (const b of [...put, ...V.tags]) if (b[4] !== o) c += Math.max(0, Math.min(b[2], f[2]) - Math.max(b[0], f[0])) * Math.max(0, Math.min(b[3], f[3]) - Math.max(b[1], f[1])) * (b[4] ? 1 : 6); if (c < least - 60) { least = c; cx = a; top = t; box = f; } }
          }
          o.box = [cx, top, px];
          if (!main && [...put, ...V.tags].some((b) => b[4] !== o && b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) want = 0; else { put.push(box); if (o.lit === 1) many++; }
        }
      }
      if (Math.abs(o.la - want) > 0.01) { o.la += (want - o.la) * V.step(65); moving = true; } else o.la = want;
      if (o.la > 0.03 && o.box) { const [bx, by, px] = o.box, main = o.kind === 'part'; g.font = `${main ? 500 : o.n.open || o.lit === 2 ? 600 : 400} ${px}px ${main ? C.serif : C.sans}`; g.globalAlpha = Math.min(1, o.la) * o.g; g.strokeStyle = C.board; g.lineWidth = 4; g.strokeText(o.tag, bx, by); g.fillStyle = main || o.lit === 2 || o.n.open || o.la > 0.93 ? C.chalk : C.chalk2; g.fillText(o.tag, bx, by); }
    }
    g.globalAlpha = 1; return moving;
  },
};
