/* Does anything the owner is looking at jump when detail comes and goes? Measured on the screen: where each name is really
   written and each thing really drawn, not the things' fixed places, which can't change and so prove nothing.
     node still.mjs <page.html> [folder that has playwright-core]
   With the camera held still: pointing at everything, picking every subject and leaving it, walking its story step by
   step, searching. What shows before and after must not have moved more than 2 px. The one thing pointed at may grow a
   little, and is let off up to 12 px. Then with the camera free: after leaving, everything is back to the pixel.
   Also counts what is drawn when the project is seen whole. Headless, under a minute. */
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'; import { join, resolve } from 'node:path';
const [page, tools = process.cwd()] = process.argv.slice(2), { chromium } = createRequire(join(resolve(tools), 'x.js'))('playwright-core');
const url = pathToFileURL(resolve(page)).href, b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); let bad = 0;
const measure = async () => {
  /* Read from the pen itself, while Montage draws. */
  let at = new Map(), who = null; const pen = g.translate, { thing, name, draw } = Montage, write = g.fillText;
  Montage.draw = function (...z) { at = new Map(); return draw.apply(this, z); };
  Montage.thing = function (G, v, o) { who = o; const r = thing.call(this, G, v, o); who = null; return r; }; Montage.name = function (G, v, s) { who = s; const r = name.call(this, G, v, s); who = null; return r; };
  g.translate = function (x, y) { const r = pen.call(g, x, y); if (who && !who.main && !at.has(who.id) && who.a * who.v > 0.04) { const m = g.getTransform(); at.set(who.id, [m.e / V.dpr, m.f / V.dpr]); } return r; };
  g.fillText = function (t, x, y, ...z) { if (who?.main && !at.has(who.id)) at.set(who.id, [x, y]); return write.call(g, t, x, y, ...z); };
  const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), see = async () => { for (let i = 0; i < 2; i++) { need_(); await next(); } return new Map(at); };
  const whole = { ...V.cam }, hold = fly; let free = false; fly = (to, ms) => (free ? hold(to, ms) : 0); // a moving camera would hide a jump
  const out = { seen: 0, moved: [], picks: 0, steps: 0, pointed: 0, back: [] };
  const compare = (was, now, when, but, list = out.moved) => { for (const [id, p] of now) { const q = was.get(id); if (!q) continue; out.seen++; const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > 2 && !(but === id && d < 12)) list.push(`${when}: ${P.by[id].key} ${d.toFixed(0)} px`); } };
  const first = await see(); out.count = [Montage.count.things, Montage.count.lines]; let was = first;
  for (const o of P.all.filter((o) => o.want || o.main)) { point(o, 1); const now = await see(); compare(was, now, `pointing at ${o.key}`, o.id); was = now; out.pointed++; } point(null, 1); compare(first, await see(), 'after pointing');
  for (const s of P.subs) {
    const a = await see(); pick(s); let last = await see(); compare(a, last, `picking ${s.key}`); out.picks++;
    const l = Story.now.steps.filter((x, i, l) => i % Math.ceil(l.length / 9) === 0); for (const x of l) { Story.point(x.o); const now = await see(); compare(last, now, `step ${x.o.key}`, x.o.id); last = now; out.steps++; } Story.point(null); leave(); compare(a, await see(), `leaving ${s.key}`);
  }
  const words = [...new Set(P.all.flatMap((o) => o.key.toLowerCase().split(/[^a-z']+/)).filter((w) => w.length > 4))].filter((w, i, l) => i % Math.ceil(l.length / 8) === 0); out.searched = words.length;
  for (const w of words) { const a = await see(); search(w); compare(a, await see(), `searching ${w}`); clear(); compare(a, await see(), `clearing ${w}`); }
  free = true; for (const s of P.subs) { pick(s); await see(); leave(); const now = await see(); compare(first, now, `after ${s.key}`, '', out.back); if (now.size !== first.size) out.back.push(`after ${s.key}: ${now.size} drawn, was ${first.size}`); }
  if (V.cam.x !== whole.x || V.cam.y !== whole.y || V.cam.k !== whole.k) out.back.push('the view is not the one before'); return out;
};
try {
  const jobs = [[1440, 900], [1000, 648], [390, 844]].flatMap(([w, h]) => [0, 1].map((i) => ({ w, h, i }))), lines = [];
  const one = async ({ w, h, i }) => {
    const m = w < 768, c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: m, isMobile: m, reducedMotion: 'reduce' }), p = await c.newPage(); // without fades every step is settled at once
    await p.goto(`${url}?project=${i}`); await p.waitForFunction(() => window.settled); await p.waitForTimeout(400); const r = await p.evaluate(measure), wrong = [...r.moved, ...r.back], no = wrong.length || !r.steps || !r.seen; await c.close(); if (no) bad++;
    lines.push(`${no ? 'FAIL' : 'ok  '} ${w}x${h}, project ${i + 1}: seen whole, ${r.count[0]} things and ${r.count[1]} lines are drawn. Pointed at ${r.pointed}, picked and left ${r.picks}, walked ${r.steps} steps, searched ${r.searched} words: ${r.seen} positions compared, ${r.moved.length} jumped, ${r.back.length} not back after leaving${wrong.length ? '\n       ' + wrong.slice(0, 8).join('\n       ') : ''}`);
  };
  await Promise.all(Array.from({ length: 3 }, async () => { while (jobs.length) await one(jobs.shift()); })); console.log(lines.sort((x, y) => (x.slice(5) < y.slice(5) ? -1 : 1)).join('\n'));
} finally { await b.close(); }
console.log(bad ? `${bad} FAILED` : 'nothing jumped'); process.exitCode = bad ? 1 : 0;
