// Runs checks/measure.mjs in a real browser, headless: at 1440 x 900, 1000 x 648 and 390 x 844, both views, every project.
//   node dashboard/map/checks/run.mjs <folder that has playwright-core> [still|read ...] [only=<part of a label>]
//   REAL=<folder (Simple)>,<folder (Full)>  the two real projects as well (see serve.mjs)
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve } from './serve.mjs';

const [tools, ...ask] = process.argv.slice(2), only = ask.find((x) => x.startsWith('only='))?.slice(5) || '', which = ask.filter((x) => !x.startsWith('only=')), { chromium } = createRequire(join(resolve(tools || '.'), 'x.js'))('playwright-core');
const s = await serve(), b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), lines = []; let bad = 0;
const jobs = (which.length ? which : ['still', 'read']).flatMap((check) => [[1440, 900], [1000, 648], [390, 844]].flatMap(([w, h]) => s.maps.flatMap((_, i) => ['full', 'simple'].map((view) => ({ check, w, h, i, view, label: `${check} ${w}x${h} ${view} project ${i + 1}` }))))).filter((j) => j.label.includes(only));
const one = async ({ check, w, h, i, view, label }) => {
  const m = w < 768, c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: m, isMobile: m, reducedMotion: 'reduce' }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  try {
    await p.goto(`${s.base}/?project=${i}&view=${view}`); await p.waitForFunction(() => window.took); await p.waitForTimeout(300);
    const r = await p.evaluate(async ([check, most]) => { const k = await import('/map/checks/measure.mjs'); return k[check](window.M, { most, later: k.laterAnswers(window.answer) }); }, [check, view === 'full' && i > 1 ? 60 : 1e9]);
    const wrong = [...(r.moved || []), ...(r.back || []), ...(r.wrong || []), ...errs], no = wrong.length || !r.picks; if (no) bad++;
    lines.push(`${no ? 'FAIL' : 'ok  '} ${label}: ${check === 'still' ? `pointed at ${r.pointed}, picked and left ${r.picks}, walked ${r.steps} steps, searched ${r.searched} words, ${r.updates} later answers: ${r.seen} positions compared, ${r.moved.length} jumped, ${r.back.length} not back after leaving` : `${r.picks} picked, ${view === 'full' ? '' : `${r.came} things came out, ${r.held} held back; ${r.stories} stories, ${r.steps} steps, ${r.lines} lines (${r.through} over the name), `}smallest letters ${r.least.toFixed(1)} px, ${r.wrong.length} faults`}${wrong.length ? '\n       ' + wrong.slice(0, 8).join('\n       ') : ''}`);
  } catch (e) { bad++; lines.push(`FAIL ${label}: stopped: ${e.message.slice(0, 400)}`); } finally { await c.close(); }
};
try { await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await one(jobs.shift()); })); console.log(lines.sort((x, y) => (x.slice(5) < y.slice(5) ? -1 : 1)).join('\n')); } finally { await b.close(); s.server.close(); }
console.log(bad ? `${bad} FAILED` : 'nothing jumped, and everything lit can be read'); process.exitCode = bad ? 1 : 0;
