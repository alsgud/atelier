/* Can everything that is lit be read, and every line be followed? Taken from the pen while the map is drawn: where each
   letter, each thing and each line really lands, and what is drawn over it afterwards. Stored places can't show this.
     node read.mjs <page.html> [folder that has playwright-core]
   At 1440 x 900, 1000 x 648 and 390 x 844, in every project:
   - the whole map, and every subject picked: no thing covers another's words, nothing covers a name;
   - every story of one thing that is drawn on the map: every step is on it and in sight, every line between two steps is
     there and in sight, and what stood on the map before has not moved. */
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { join, resolve } from 'node:path';
const [page, tools = process.cwd()] = process.argv.slice(2), { chromium } = createRequire(join(resolve(tools), 'x.js'))('playwright-core');
const url = pathToFileURL(resolve(page)).href, b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); let bad = 0;
const measure = async () => {
  const { thing, name, links, draw } = Montage, write = g.fillText, pen = g.translate, curve = g.quadraticCurveTo, start = g.moveTo; let who = null, tie = 0, log = [], at = null, on = 0;
  const px = (x, y) => { const p = new DOMPoint(x, y).matrixTransform(g.getTransform()); return [p.x / V.dpr, p.y / V.dpr]; };
  Montage.draw = function (...z) { log = []; on = 1; const r = draw.apply(this, z); on = 0; return r; };
  Montage.thing = function (G, v, o) { who = { o, words: [], n: log.length }; const r = thing.call(this, G, v, o); if (who.box) log.push(who); who = null; return r; };
  Montage.name = function (G, v, s) { who = { o: s, words: [], n: log.length, name: 1 }; const r = name.call(this, G, v, s); log.push(who); who = null; return r; };
  Montage.links = function (...z) { tie = 1; const r = links.apply(this, z); tie = 0; return r; };
  g.translate = function (x, y) { const r = pen.call(g, x, y); if (who && !who.name && !who.box) { const o = who.o, s = Montage.scale(V, o) * (1 + o.l * 0.06) * (0.86 + 0.14 * o.v), t = (o.tilt * (1 - o.l) * Math.PI) / 180; who.box = { x, y, w: (o.w * s) / 2, h: (o.h * s) / 2, c: Math.cos(t), s: Math.sin(t) }; } return r; };
  g.fillText = function (t, x, y, ...z) { if (who) { if (who.o.v > 0.9 || who.name) { const m = g.getTransform(); out.least = Math.min(out.least, (parseFloat(/([\d.]+)px/.exec(g.font)[1]) * Math.hypot(m.a, m.b)) / V.dpr); } const m = g.measureText(t), left = { left: 0, center: 0.5, right: 1 }[g.textAlign] ?? 0, f = parseFloat(/([\d.]+)px/.exec(g.font)[1]); for (let i = 0; i <= 12; i++) for (const d of [-0.25, 0, 0.25]) who.words.push(px(x - m.width * left + (m.width * i) / 12, y + d * f)); } return write.call(g, t, x, y, ...z); };
  g.moveTo = function (x, y) { if (tie) at = [x, y]; return start.call(g, x, y); };
  g.quadraticCurveTo = function (mx, my, x, y) { if (tie) { const q = Array.from({ length: 41 }, (_, i) => { const t = i / 40; return [(1 - t) ** 2 * at[0] + 2 * t * (1 - t) * mx + t * t * x, (1 - t) ** 2 * at[1] + 2 * t * (1 - t) * my + t * t * y]; }); log.push({ line: q, n: log.length }); } return curve.call(g, mx, my, x, y); };
  const inside = ([x, y], b, m = 0) => { const dx = x - b.x, dy = y - b.y; return Math.abs(dx * b.c + dy * b.s) < b.w - m && Math.abs(dy * b.c - dx * b.s) < b.h - m; }, later = (e) => log.filter((z) => z.box && z.n > e.n && z.o.v > 0.5);
  const spread = (b) => { const out = []; for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) { const u = (i / 4 - 1) * b.w * 0.97, v = (j / 3 - 1) * b.h * 0.97; out.push([b.x + u * b.c - v * b.s, b.y + u * b.s + v * b.c]); } return out; };
  const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), see = async () => { for (let i = 0; i < 2; i++) { need_(); await next(); } };
  const spots = () => new Map(log.filter((e) => e.box && e.o.v > 0.9).map((e) => [e.o.id, [e.box.x, e.box.y]]));
  const out = { wrong: [], least: 99, picks: 0,came: 0, held: 0, stories: 0, steps: 0, lines: 0, through: 0, short: 0 };
  const plain = (when) => { for (const e of log) { if ((!e.box && !e.name) || e.o.a < 0.5 || (e.box && e.o.v < 0.5)) continue; const pts = e.words; if (!pts.length) continue; for (const z of later(e)) if (z.o !== e.o && pts.some((p) => inside(p, z.box, 1))) out.wrong.push(`${when}: "${z.o.key}" covers words of "${e.o.key}"`); if (e.box) for (const s of log) if (s.name && s.o.a > 0.5 && s.words.some((p) => inside(p, e.box, 1)) && s.n > e.n) out.wrong.push(`${when}: "${e.o.key}" lies under the name "${s.o.key}"`); } };
  await see(); plain('whole');
  for (const s of P.subs) {
    pick(s); await see(); out.picks++; plain(s.key); const came = log.filter((e) => e.box && e.o.sub === s.id && e.o.v > 0.5 && e.o.t === 1).length; out.came += came; out.held += s.mine.filter((o) => o.t === 1).length - came;
    const stand = spots(), home = Story.now;
    for (const o of s.mine) {
      V.sel = o; Story.show(Story.thing(o), 1); V.sel = null; light(); await see(); if (!V.trail) { V.sel = null; Story.show(home); continue; }
      const st = [...new Set(Story.now.steps.filter((x) => x.main).map((x) => x.o))].filter((x) => x.sub === s.id), when = `${s.key}, story of "${o.key}"`; out.stories++; out.steps += st.length;
      for (const x of st) { const e = log.find((e) => e.box && e.o === x && x.v > 0.5); if (!e) { out.wrong.push(`${when}: "${x.key}" is not on the map`); continue; } const pts = x.kind === 'pic' ? spread(e.box) : e.words, hid = pts.filter((p) => p[0] < 0 || p[0] > V.w || p[1] < 0 || p[1] > V.h || later(e).some((z) => z.o !== x && inside(p, z.box, 1))).length / pts.length; if (hid > (x.kind === 'pic' ? 0.04 : 0)) out.wrong.push(`${when}: ${(hid * 100).toFixed(0)}% of "${x.key}" is hidden`); }
      const ls = log.filter((e) => e.line); out.lines += ls.length; if (ls.length !== st.length - 1) out.wrong.push(`${when}: ${ls.length} lines drawn for ${st.length} steps`);
      for (const [i, e] of ls.entries()) { const free = e.line.filter((p) => !later(e).some((z) => inside(p, z.box))), seen = free.length / e.line.length, long = e.line.slice(1).reduce((q, p, i) => q + Math.hypot(p[0] - e.line[i][0], p[1] - e.line[i][1]), 0); if (seen < 0.75 || long * seen < 14) out.wrong.push(`${when}: line ${i + 1} is ${(long * seen).toFixed(0)} px in sight of ${long.toFixed(0)}`); if (log.some((n) => n.name && n.o === s && e.line.some((p) => n.words.some((w) => Math.hypot(w[0] - p[0], w[1] - p[1]) < 5)))) out.through++; }
      for (const [id, q] of spots()) { const was = stand.get(id); if (was && Math.hypot(q[0] - was[0], q[1] - was[1]) > 1) out.wrong.push(`${when}: "${P.by[id].key}" moved`); }
      Story.show(home);
    }
    leave(); await see();
  }
  if (out.least < 10) out.wrong.push(`letters of ${out.least.toFixed(1)} px`); return out;
};
try {
  const jobs = [[1440, 900], [1000, 648], [390, 844]].flatMap(([w, h]) => [0, 1].map((i) => ({ w, h, i }))), lines = [];
  const one = async ({ w, h, i }) => {
    const m = w < 768, c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: m, isMobile: m, reducedMotion: 'reduce' }), p = await c.newPage();
    await p.goto(`${url}?project=${i}`); await p.waitForFunction(() => window.settled); await p.waitForTimeout(400); const r = await p.evaluate(measure), no = r.wrong.length || !r.picks || !r.stories; await c.close(); if (no) bad++;
    lines.push(`${no ? 'FAIL' : 'ok  '} ${w}x${h}, project ${i + 1}: ${r.picks} subjects picked, ${r.came} things came out, ${r.held} held back for lack of room; ${r.stories} stories drawn, ${r.steps} steps, ${r.lines} lines (${r.through} over the subject's name), smallest letters ${r.least.toFixed(1)} px. ${r.wrong.length} faults${r.wrong.length ? '\n       ' + r.wrong.slice(0, 14).join('\n       ') : ''}`);
  };
  await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await one(jobs.shift()); })); console.log(lines.sort((x, y) => (x.slice(5) < y.slice(5) ? -1 : 1)).join('\n'));
} finally { await b.close(); }
console.log(bad ? `${bad} FAILED` : 'everything can be read, every line can be followed'); process.exitCode = bad ? 1 : 0;
