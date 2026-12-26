/* Does anything the owner is looking at jump? Measured on the screen, not in the data: where each name is really
   written, and where each agent's mark really is, with the camera still, through a whole replay and while pointing.
   It exists because an earlier check compared the things' fixed places, which cannot change, and so proved nothing.
     node still.mjs <page.html> [folder that has playwright-core]
   A name or mark that shows before and after a step must not have moved more than 2 px. One exception, counted apart:
   the thing you point at may grow a little (8 px, or 6% of its size), and shrink again when you leave it. Headless, under a minute. */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

const [page, tools = process.cwd()] = process.argv.slice(2), { chromium } = createRequire(join(resolve(tools), 'x.js'))('playwright-core');
const url = pathToFileURL(resolve(page)).href, b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); let bad = 0;
const measure = async () => {
  const subjects = new Set(P.subs.flatMap((s) => [s.n.name, ...(s.n.rows || [])])), write = g.fillText; let said = new Map();
  g.fillText = function (t, x, y, ...z) { if (g.globalAlpha > 0.05) { const p = g.getTransform().transformPoint({ x, y }); (said.get(t) || said.set(t, []).get(t)).push([p.x / V.dpr, p.y / V.dpr]); } return write.call(g, t, x, y, ...z); };
  const paint = T(), draw = paint.draw; paint.draw = function (...z) { said = new Map(); return draw.apply(this, z); }; // only the last frame counts, however many were drawn
  const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), seen = async () => { need_(); await next(); return { said: new Map(said), marks: new Map([...marks].map(([o, m]) => { const r = m.getBoundingClientRect(); return [o.n.name, [r.left, r.top]]; })) }; };
  const out = { subject: [], name: [], mark: [], steps: 0, pointed: 0, names: 0, moved: 0, grew: 0 }, far = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  const bare = (s) => (s || '').replace(/[“”…]/g, '').trim(), own = (t, d, on) => on.some((o) => d <= Math.max(8, Math.hypot(o.mw, o.mh) * V.cam.k * 0.06) && [o.n.name, o.n.words, o.short].some((s) => bare(s).includes(bare(t)))); // what you point at grows a little, and shrinks when you leave it
  const against = (was, now, at, on = []) => {
    for (const [t, l] of now.said) { const old = was.said.get(t); if (!old || old.length !== 1 || l.length !== 1) continue; out.names++; const d = far(l[0], old[0]); if (d > 2 && own(t, d, on)) out.grew++; else if (d > 2) out[subjects.has(t) ? 'subject' : 'name'].push(`${at}: "${t}" ${d.toFixed(0)} px`); }
    for (const [t, p] of now.marks) { const old = was.marks.get(t); if (old && far(p, old) > 2) out.mark.push(`${at}: ${t} ${far(p, old).toFixed(0)} px`); }
  };
  const cam = JSON.stringify(V.cam), first = await seen(), things = P.all.filter((o) => V.sees(...at(o), 0)).filter((_, i, l) => i % Math.ceil(l.length / 60) === 0);
  let was = first, left = null; for (const o of things) { point(o, 1); const now = await seen(); against(was, now, `pointing at ${o.n.name}`, [o, left].filter(Boolean)); was = now; left = o; } out.pointed = things.length; point(null, 1); against(first, await seen(), 'after pointing');
  $('#play').click(); run(false); was = await seen(); for (let i = 1; i <= steps.length; i++) { moment(i); const now = await seen(); against(was, now, `replay step ${i}`); was = now; } out.steps = steps.length; $('#stop').click(); against(first, await seen(), 'after the replay');
  if (JSON.stringify(V.cam) !== cam) out.moved = 1; g.fillText = write; paint.draw = draw; return out;
};
try {
  const jobs = []; for (const [w, h] of [[1440, 900], [1000, 648], [390, 844]]) for (const project of [0, 1]) for (const take of ['vault', 'montage']) for (const closer of [1, 2.2]) jobs.push({ w, h, project, take, closer });
  const lines = [], one = async ({ w, h, project, take, closer }) => {
    const touch = w < 768, c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' }), p = await c.newPage(); // without fades every step is settled at once
    await p.goto(`${url}?project=${project}&take=${take}`); await p.waitForFunction(() => window.settled); if (closer > 1) await p.evaluate((f) => zoom(f), closer); await p.waitForTimeout(700); const r = await p.evaluate(measure), all = [...r.subject, ...r.mark, ...r.name]; await c.close();
    if (all.length || r.moved || !r.steps || !r.names) bad++; lines.push(`${all.length || r.moved || !r.steps || !r.names ? 'FAIL' : 'ok  '} ${w}x${h}, project ${project + 1}, ${take}${closer > 1 ? ', closer' : ''}: pointed at ${r.pointed}, replayed ${r.steps} steps, ${r.names} names compared: ${r.subject.length} subjects' names, ${r.mark.length} agents' marks, ${r.name.length} other names jumped (${r.grew} grew under the pointer)${all.length ? '\n       ' + all.slice(0, 6).join('\n       ') : ''}`);
  };
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await one(jobs.shift()); })); console.log(lines.sort((x, y) => (x.slice(5) < y.slice(5) ? -1 : 1)).join('\n'));
} finally { await b.close(); }
console.log(bad ? `${bad} FAILED` : 'nothing jumped'); process.exitCode = bad ? 1 : 0;
