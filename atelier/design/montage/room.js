/* Who gets room beside a picked subject, on the screen as it is right now. Places are made for a large screen; letters stop
   shrinking before the map does, so in a small frame the kept room can be too little. Three jobs, all in screen sizes:
   - What comes out with a subject comes out only where it covers nobody. The rest is counted under the name instead.
   - A held-back thing that its story, or you, ask for gets free room of its own, near its place. What stands never moves for it.
   - A line between two things goes round what is lit and round the name, so every line can be followed.
   Worked out for where the camera is going, not where it is, so nothing changes its mind on the way. */
const Room = {
  key: '', box: new Map(), steps: [],
  /* How far a thing that came with its subject is brought up to be read. It doesn't grow further when pointed at: its room is taken. */
  rest: (o, k) => (o.t === 1 && o.f * k < READ ? (o.kind === 'pic' ? 0.55 : Math.max(V.phone ? 0.55 : 0.25, Room.least(o, k))) : 0),
  least: (o, k) => clamp((READ - o.f * k) / ((V.phone ? 12 : 13.5) - o.f * k), 0, 1), // no letters under READ, however little room there is
  clear() { if (!this.key) return; this.key = ''; this.box = new Map(); this.steps = []; for (const q of PROJECTS) for (const o of q.all) { o.ax = o.ay = 0; o.full = o.up = null; } },
  work() {
    const s = V.pick; if (!s) return this.clear(); const k = (tween ? tween.to : V.cam).k; if (fingers.size > 1 && this.key && Math.abs(Math.log(k / this.k)) < 0.06) return; // while two fingers pinch, now and then is enough
    const asked = V.trail || [V.sel, hover].filter((o, i, l) => o && !o.main && o.sub === s.id && l.indexOf(o) === i), key = [P.m.name, P.form, s.id, V.w, V.h, k.toFixed(4), !!V.trail, ...asked.map((o) => o.id)].join('|'); if (key === this.key) return; this.clear(); this.key = key; this.k = k;
    const n = Montage.nameHalf(g, V, s, k), at = (o, lift) => { const [hw, hh] = Montage.half(V, o, lift, k), [w0, h0] = Montage.half(V, o, 0, k); return [o.x * k, o.y * k + (o.t ? 0 : V.push(o, k, n, w0, h0)), hw, hh]; }, name = (this.name = [s.x * k, s.y * k, n[0], n[1]]), out = [];
    const meet = (a, b, m) => Math.abs(a[0] - b[0]) < a[2] + b[2] + m && Math.abs(a[1] - b[1]) < a[3] + b[3] + m;
    /* The part of the screen the subject was brought to, less the bars and the story. */
    const f = fit([s], 9), [t, r, e, l] = pad(), mx = (x) => ((x - V.w / 2) / f.k + f.x) * k, my = (y) => ((y - V.h / 2) / f.k + f.y) * k, area = (this.area = [mx(l + 6), my(t + 6), mx(V.w - r - 6), my(V.h - e - 6)]);
    for (const o of s.mine) if (!o.t &&Montage.shows(V, o, k)) { const b = at(o, 0); this.box.set(o, b); out.push(b); }
    const live = (o) => (['working', 'review', 'stuck'].includes(o.state) ? 1 : 0);
    for (const o of s.mine.filter((o) => o.t === 1 && Montage.shows(V, o, k)).sort((a, b) => live(b) - live(a) || b.w8 - a.w8 || (a.id < b.id ? -1 : 1))) { 
      const b = at(o, this.rest(o, k)), taken = (x, y) => { const q = [x, y, b[2], b[3]]; return x - b[2] < area[0] - 4 || x + b[2] > area[2] + 4 || y - b[3] < area[1] - 4 || y + b[3] > area[3] + 4 || meet(q, name, 1) || out.some((z) => meet(q, z, 1)); }; let spot = null; // its own place, or free room just beside it: it isn't on the map yet, so nothing is seen to move
      for (let i = 0; i < 70 && !spot; i++) { const d = i && 5 + i * 0.75, x = b[0] + Math.cos(i * 2.399) * d * 1.2, y = b[1] + Math.sin(i * 2.399) * d; if (!taken(x, y)) spot = [x, y, b[2], b[3]]; }
      if (!spot) o.full = 1; else { o.ax = spot[0] - b[0]; o.ay = spot[1] - b[1]; this.box.set(o, spot); out.push(spot); }
    }
    const dim = [...this.box].filter(([o]) => !asked.includes(o)).map(([, b]) => [...b, 1]), come = asked.filter((o) => !this.box.has(o)), had = new Map(this.box); for (const q of P.subs) if (q !== s) dim.push([q.x * k, q.y * k, ...Montage.nameHalf(g, V, q, k), 0.3]);
    /* Near their places and well apart. Where that leaves out a step or hides a line (a long story on a phone), again: smaller, closer, the largest first, and at last packed from a corner. The best of them counts. */
    const ways = V.trail ? [{ gaps: [28, 10], lifts: [1, 0.55], pull: 0.5 }, { gaps: [40, 20], lifts: [0.55], pull: 0.2 }, { gaps: [14, 6], lifts: [0.55, 0.2], pull: 0.3, big: 1 }, { gaps: [5], lifts: [0.55, 0.2], pull: 0, big: 1 }, { gaps: [5], lifts: [0.55, 0.2], pull: 0, big: 1, far: 1 }] : [{ gaps: [5], lifts: [1, 0.55], pull: 0.5 }]; let kept = null;
    if (come.length) for (const way of ways) { let lost = this.put(way, come, asked, had, dim, at, meet) * 10; if (V.trail) { const l = asked.map((o) => this.box.get(o)).filter(Boolean); for (let i = 1; i < l.length; i++) if (this.bow(l[i - 1], l[i], l, 1).hid > 4) lost++; } if (!kept || lost < kept.lost) kept = { lost, box: this.box, set: come.map((o) => [o, o.up, o.ax, o.ay]) }; if (!lost) break; }
    if (kept) { this.box = kept.box; for (const [o, up, ax, ay] of kept.set) Object.assign(o, { up, ax, ay }); }
    this.steps = V.trail ? asked.filter((o) => this.box.has(o)) : [];
  },
  /* One way of finding room for what was asked for. Says how many found none. */
  put({ gaps, lifts, pull, big, far },come, asked, had, dim, at, meet) {
    this.box = new Map(had); let lost = 0; const area = this.area, name = this.name, lit = asked.filter((o) => had.has(o)).map((o) => had.get(o)), size = (o) => { const b = at(o, 0.55); return b[2] * b[3]; };
    for (const o of big ? [...come].sort((a, b) => size(b) - size(a)) : come) {
      let best = null; const i = asked.indexOf(o), from = at(o, 1), near = V.trail ? [asked[i - 1], asked[i + 1]].map((x) => x && this.box.get(x)).filter(Boolean) : [], drawn = V.trail ? asked.slice(1).map((x, j) => [this.box.get(asked[j]), this.box.get(x)]).filter(([a, b]) => a && b) : [];
      for (const gap of gaps) { for (let lift of lifts) {
        if (o.kind !== 'pic') lift = Math.max(lift, this.least(o, this.k)); else if (lift < 0.5) continue; const [, , hw, hh] = at(o, lift), try_ = (x, y) => {
          let v = pull ? Math.hypot(x - from[0], y - from[1]) * pull : far ? area[2] - x + (area[3] - y) * 3 : x - area[0] + (y - area[1]) * 3; if (best && v >= best.v) return; const me = [x, y, hw, hh]; if (meet(me, name, 7) || lit.some((q) => meet(me, q, gap))) return;
          for (const q of dim) { const a = Math.min(hw * 2, hw + q[2] + 3 - Math.abs(x - q[0])), b = Math.min(hh * 2, hh + q[3] + 3 - Math.abs(y - q[1])); if (a > 0 && b > 0) v += 60 * q[4] + ((a * b) / (hw * hh * 4)) * 440 * q[4]; }
          for (const q of near) { v += Math.hypot(q[0] - x, q[1] - y) * 0.12; for (const z of [name, ...lit]) if (z !== q && this.cross(me, q, z)) v += 200; } for (const [a, b] of drawn) if (this.cross(a, b, me)) v += 260; if (!best || v < best.v) best = { v, b: me, lift };
        };
        try_(clamp(from[0], area[0] + hw, area[2] - hw), clamp(from[1], area[1] + hh, area[3] - hh)); for (let y = area[1] + hh; y <= area[3] - hh; y += pull ? 11 : 6) for (let x = area[0] + hw; x <= area[2] - hw; x += pull ? 11 : 6) try_(x, y); if (best) break;
      } if (best) break; }
      o.up = null; o.ax = o.ay = 0; if (!best) lost++; if (!best && V.trail) continue; const b = best ? best.b : from, was = at(o, 0); this.box.set(o, b); lit.push(b); o.up = best ? best.lift : 1; o.ax = b[0] - was[0]; o.ay = b[1] - was[1];
    }
    return lost;
  },
  /* Does the straight way from a to b lead over this box? */
  cross(a, b, q) { let lo = 0, hi = 1; for (const [p, d, c, h] of [[a[0], b[0] - a[0], q[0], q[2]], [a[1], b[1] - a[1], q[1], q[3]]]) { if (Math.abs(d) < 1e-6) { if (Math.abs(p - c) > h) return false; continue; } const u = (c - h - p) / d, w = (c + h - p) / d; lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w)); } return lo < hi; },
  /* How far a line has to bow, and to which side, to stay in sight. Two things side by side are joined by an arch over them. */
  route() {
    if (!V.pick) return; const lit = this.steps.map((o) => this.box.get(o)); for (const l of V.lines) { const a = this.box.get(l.a), b = this.box.get(l.b); if (a && b) l.h = this.bow(a, b, lit, hash(l.a.id + l.b.id) & 1 ? 1 : -1).h; }
  },
  bow(a, b, lit, first) {
    const inside = (x, y, q, m) => Math.abs(x - q[0]) < q[2] + m && Math.abs(y - q[1]) < q[3] + m, rest = [...this.box.values()], A = this.area, d = Math.hypot(b[0] - a[0], b[1] - a[1]); let best = null;
      for (const size of [0.13 * d, 0.24 * d, 0.4 * d, 0.6 * d, 0.85 * d, 1.2 * d, 45, 70, 100, 140, 190, 250, 320, 400]) for (const side of [first, -first]) {
        const h = size * side, c = Montage.bend(a, b, h); let v = size * 0.14 + (c.len < 20 ? 900 : 0), hid = c.len < 20 ? 25 : 0;
        for (let i = 0; i <= 24; i++) { const [x, y] = c.on(i / 24), off = x < A[0] || x > A[2] || y < A[1] || y > A[3]; if (inside(x, y, a, 1) || inside(x, y, b, 1) || lit.some((q) => q !== a && q !== b && inside(x, y, q, 3))) { v += 60; hid++; } if (inside(x, y, this.name, 3)) v += 16; if (off) v += 30; for (const q of rest) if (q !== a && q !== b && inside(x, y, q, 0)) v += 0.8; }
        if (!best || v < best.v) best = { h, v, hid };
      }
    return best;
  },
};
