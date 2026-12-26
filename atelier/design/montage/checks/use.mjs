/* Does it work in the owner's hands? Inside a sandboxed frame (scripts only), as the Inbox shows it, with real fingers,
   mouse and keys: every project in the page, at 390 x 844 and 1000 x 648. A project with nothing stuck is fine too.
   Headless, about half a minute.
     node use.mjs <page.html> [folder that has playwright-core] [a word the first project has, one the second has] */
import { createRequire } from 'node:module'; import { createServer } from 'node:http'; import { readFileSync } from 'node:fs'; import { join, resolve } from 'node:path';
const [, , page, tools = process.cwd(), ...find] = process.argv, WORDS = find.length > 1 ? find : ['box', 'bird'], { chromium } = createRequire(join(resolve(tools), 'x.js'))('playwright-core');
const html = readFileSync(page), srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url.startsWith('/m') ? html : `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><iframe sandbox="allow-scripts" src="/m${q.url.slice(1)}" style="border:0;width:100vw;height:100vh;display:block"></iframe>`); }).listen(0);
const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); let bad = 0; const lines = [];
const places = () => JSON.stringify(P.all.map((o) => [o.id, o.x, o.y, o.w, o.h, o.tilt, o.mat && [o.mat.x, o.mat.y, o.mat.w, o.mat.h]]));

const suite = async (label, w, h, i) => {
  const touch = w < 768, c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }), p = await c.newPage(), errs = []; p.setDefaultTimeout(6000); p.on('pageerror', (e) => errs.push(e.message));
  let f; const ok = (name, v, x = '') => { if (!v) bad++; lines.push(`${v ? 'ok  ' : 'FAIL'} ${label}: ${name} ${x}`.trimEnd()); }, W = async (ms) => { await p.waitForTimeout(ms); if (ms >= 500) await f.waitForFunction(() => !need && !tween && !glide); }; // long waits end when the map is at rest
  await p.goto(`${base}?project=${i}`); f = p.frames()[1]; await f.waitForFunction(() => window.settled); await W(400);
  const ev = (fn, a) => f.evaluate(fn, a), cam = () => ev(() => [V.cam.x, V.cam.y, V.cam.k]), same = (a, z) => a.every((v, j) => Math.abs(v - z[j]) < 1e-6), key = async (k, ms = 150) => { await p.keyboard.press(k); await W(ms); };
  const press = async (at) => (touch ? p.touchscreen.tap(...at) : p.mouse.click(...at)), tapOn = async (sel) => { const r = await f.locator(sel).first().boundingBox(); await press([r.x + r.width / 2, r.y + r.height / 2]); };
  ok('sandboxed, no origin of its own', await ev(() => self.origin === 'null'));
  { const s = await ev(() => [innerWidth, innerHeight, V.w, V.h]); ok('the frame has the size it says, and the map knows', s[0] === w && s[1] === h && s[2] === w && s[3] === h, s.join(' ')); }
  const before = await ev(places), start = await cam();
  ok('every subject is on the screen when it opens', await ev(() => P.subs.every((s) => s.hit && s.hit[0] >= 0 && s.hit[2] <= innerWidth && s.hit[1] > 50 && s.hit[3] < innerHeight - 50)));
  ok('every subject shows a picture or a keyword', await ev(() => P.subs.every((s) => !s.mine.length || s.mine.some((o) => o.want))));

  /* Pick a subject by its name, read its story, point back, leave. */
  const s = await ev(() => { const s = [...P.subs].sort((a, b) => b.mine.length - a.mine.length)[0], [x0, y0, x1, y1] = s.hit; return { id: s.id, at: [(x0 + x1) / 2, (y0 + y1) / 2] }; });
  await press(s.at); await W(900); ok('one press on a subject picks it and its story opens', await ev((id) => V.pick?.id === id && Story.now?.of?.id === id && !$('#story').hidden, s.id));
  ok('its things come out', await ev(() => V.pick.mine.filter((o) => o.want && o.t === 1).length > 0 || V.pick.mine.every((o) => o.want)), `${await ev(() => V.pick.mine.filter((o) => o.want).length)} of them`);
  ok('the story is in the order it happened', await ev(() => { const l = Story.now.steps; return l.length > 0 && l.every((x, j) => !j || (x.live && !l[j - 1].live) || (!!x.live === !!l[j - 1].live && x.t >= l[j - 1].t)); }), `${await ev(() => Story.now.steps.length)} steps`);
  ok('nothing on the map is written smaller than 10 px', await ev(() => { let least = 99; const w = g.fillText; g.fillText = function (...z) { const m = g.getTransform(); if (g.globalAlpha > 0.1) least = Math.min(least, (parseFloat(/([\d.]+)px/.exec(g.font)[1]) * Math.hypot(m.a, m.b)) / V.dpr); return w.apply(this, z); }; Montage.draw(g, V, P); g.fillText = w; window.least = least; return least >= 10; }), `least ${await ev(() => window.least.toFixed(1))} px`);
  if (touch) {
    const lit = await ev(async () => { const ol = $('#story ol'), seen = new Set(); if (ol.scrollHeight <= ol.clientHeight + 40) return -1; for (let y = 40; y < Math.min(900, ol.scrollHeight - ol.clientHeight); y += 60) { ol.scrollTop = y; await new Promise((r) => setTimeout(r, 40)); if (hover) seen.add(hover.id); } ol.scrollTop = 0; await new Promise((r) => setTimeout(r, 60)); hover = null; Story.at = null; light(); return seen.size; });
    ok('scrolling the story lights each step’s thing on the map', lit !== 0, lit < 0 ? 'too short to scroll' : `${lit} lit`); await W(500);
  } else {
    const r = await f.locator('#story .step').nth(1).boundingBox(); await p.mouse.move(r.x + 60, r.y + 12, { steps: 3 }); await W(350); ok('pointing at a step lights its thing on the map', await ev(() => { const o = P.by[$$('#story .step')[1].dataset.id]; return hover === o && o.want && o.lit === 2; }));
    await p.mouse.move(20, h / 2); await W(400);
    const t = await ev(() => { const o = V.pick.mine.find((o) => { if (!o.want) return; const [x, y] = V.spot(o); return under(x, y) === o && document.elementFromPoint(x, y).id === 'map'; }); return { id: o.id, at: V.spot(o) }; });
    await p.mouse.move(...t.at, { steps: 3 }); await W(350); ok('pointing at a thing lights its step in the story', await ev((id) => hover?.id === id && !!($(`#story .lit [data-id="${id}"]`) || !$(`#story [data-id="${id}"]`)), t.id)); ok('and shows its full words beside it', await ev((id) => peek?.o.id === id, t.id));
  }
  const t = await ev(() => { const o = V.pick.mine.find((o) => { if (!o.want || !Story.now.steps.some((x) => x.o === o)) return; const [x, y] = V.spot(o); return under(x, y) === o && document.elementFromPoint(x, y).id === 'map'; }); return { id: o.id, at: V.spot(o) }; });
  await press(t.at); await W(900); ok('pressing a thing goes to its step', await ev((id) => V.sel?.id === id && $('#story li.sel .step')?.dataset.id === id, t.id));
  ok('and that step can be seen', await ev(() => { const a = $('#story li.sel').getBoundingClientRect(), z = $('#story ol').getBoundingClientRect(); return a.top >= z.top - 4 && a.top < z.bottom - 40; }));
  await press(await ev((id) => V.spot(P.by[id]), t.id)); await W(500); ok('pressing it once more opens it large', await ev((id) => opened?.id === id, t.id));
  await tapOn('#open .acts .btn:last-child'); await W(400); ok('and Close closes it', await ev(() => !opened));
  await f.locator('#story li.sel .more-in .acts .btn').first().scrollIntoViewIfNeeded(); await W(150); await tapOn('#story li.sel .more-in .acts .btn'); await W(500); ok('its own story opens, with a way back', await ev((id) => Story.now.of.id === id && !!Story.now.back, t.id));
  ok('its steps are lit on the map, joined in time order', await ev(() => { const l = [...new Set(Story.now.steps.filter((x) => x.main).map((x) => x.o))].filter((o) => o.sub === V.pick.id); return l.length < 2 || l.length > (V.phone ? 6 : 9) || (l.every((o) => o.want && o.lit === 2) && V.lines.length === l.length - 1 && V.lines.every((x, j) => x.a === l[j] && x.b === l[j + 1])); }), `${await ev(() => (V.trail ? V.lines.length + 1 : 0))} on the trail`);
  await tapOn('#story header .acts .btn'); await W(400); ok('back to the subject’s story', await ev((id) => Story.now?.of?.id === id, s.id));
  await tapOn('#story header .acts .btn'); await W(900); ok('Whole map brings back exactly the view you had', same(start, await cam()) && await ev(() => !V.pick && !Story.now && $('#story').hidden));

  /* Every quote, opened: the owner's own words are there in full, to be seen, picture or not. */
  const said = await ev(() => { const l = P.all.filter((o) => o.kind === 'said'), miss = []; for (const o of l) { open(o); const e = $$('#open .quote, #open blockquote').find((x) => x.textContent === `“${o.n.words}”`), r = e?.getBoundingClientRect(); if (!r || r.height < 20 || r.width < 100) miss.push(o.key); close(); } return { n: l.length, pics: l.filter((o) => look(o).length).length, miss }; }); await W(500);
  ok('every quote opens with its full words', !said.miss.length, `${said.n} quotes, ${said.pics} with a picture${said.miss.length ? `; missing: ${said.miss.join(', ')}` : ''}`);

  /* Move. */
  const free = await ev(() => { for (let y = 160; y < innerHeight - 120; y += 9) for (let x = 40; x < innerWidth - 130; x += 9) if (document.elementFromPoint(x, y).id === 'map' && !P.all.some((o) => o.want && Math.abs(V.spot(o)[0] - x) < 30 && Math.abs(V.spot(o)[1] - y) < 20)) return [x, y]; });
  if (touch) {
    const cdp = await c.newCDPSession(p), ft = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await ft('touchStart', [free]); for (let j = 1; j <= 8; j++) { await ft('touchMove', [[free[0] + j * 9, free[1] + j * 7]]); await W(16); } await W(120); await ft('touchEnd', []); await W(200); const n = await cam(); ok('a finger drags the map', Math.abs((start[0] - n[0]) * start[2] - 72) < 12, `72 px finger, ${((start[0] - n[0]) * start[2]).toFixed(0)} px map`);
    await ft('touchStart', [[150, 400], [240, 400]]); for (let j = 1; j <= 8; j++) { await ft('touchMove', [[150 - j * 7, 400], [240 + j * 7, 400]]); await W(16); } await ft('touchEnd', []); await W(200); const z = await cam(); ok('pinching zooms', z[2] / n[2] > 1.8, `×${(z[2] / n[2]).toFixed(2)}`); ok('the page itself did not zoom or scroll', await ev(() => visualViewport.scale === 1 && scrollY === 0));
  } else {
    await p.mouse.move(...free); await p.mouse.down(); await p.mouse.move(free[0] + 80, free[1] + 30, { steps: 6 }); await W(120); await p.mouse.up(); const n = await cam(); ok('dragging moves the map', Math.abs((start[0] - n[0]) * start[2] - 80) < 8); await p.mouse.wheel(0, -240); await W(500); ok('the wheel zooms', (await cam())[2] > n[2] * 1.3);
    await f.click('#in'); await W(400); const k = (await cam())[2]; await f.click('#out'); await W(400); ok('closer and further buttons', (await cam())[2] < k * 0.8);
  }
  await f.click('#all'); await W(800); ok('the whole-map button brings the whole back', same(start, await cam()));
  if (touch) { const l = await ev(() => $$('button,input').filter((e) => e.offsetParent).map((e) => [e.id || e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width < 43.5 || r.height < 41.5).map(([n, r]) => `${n} ${r.width | 0}x${r.height | 0}`)); ok('every control is finger-sized', !l.length, l.join(', ')); }
  ok('nothing sticks out sideways', await ev(() => $$('.bar > *').filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().right <= innerWidth - 5)));

  /* The marks at the bottom: only what there is, and each one lights its things. */
  const marks = await ev(() => $$('.status button').map((x) => [x.dataset.key, +x.textContent.match(/\d+/)?.[0]]));
  for (const [k, n] of marks) { await tapOn(`.status [data-key="${k}"]`); await W(700); ok(`"${{ 's:s': 'stuck', 's:w': 'working', 's:d': 'finished' }[k]}" lights its things`, await ev((n) => hits.length === n && hits.every((o) => o.lit === 2), n), `${n}`); await tapOn(`.status [data-key="${k}"]`); await W(700); }
  if (!marks.some(([k]) => k === 's:s')) ok('nothing is stuck here, so nothing says so', await ev(() => !P.all.some((o) => o.state === 'stuck')));
  ok('pressing a mark again brings the view back', same(start, await cam()));

  /* What happened in the whole project. */
  await tapOn('#told'); await W(800); ok('What happened tells the whole project', await ev(() => Story.now.steps.length > 5 && !V.pick), `${await ev(() => Story.now.steps.length)} steps`); await key('Escape', 900); ok('Escape leaves it', same(start, await cam()) && await ev(() => !Story.now));

  /* Keys. */
  await ev(() => box.focus()); await key('ArrowRight'); await key('ArrowDown'); const one = await ev(() => V.sel?.id); for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) { await key(k); if (one !== await ev(() => V.sel?.id)) break; }
  ok('arrow keys walk from subject to subject', one && one !== await ev(() => V.sel?.id)); ok('each stop is said aloud', await ev(() => $('#say').textContent.includes(V.sel.n.name)));
  await key('Enter', 900); ok('Enter picks it, and the story has the focus', await ev(() => !!V.pick && $('#story').contains(document.activeElement)));
  for (let j = 0; j < 9 && !(await ev(() => document.activeElement.classList.contains('step'))); j++) await key('Tab', 40); await f.waitForFunction(() => hover && hover.id === document.activeElement.dataset.id, null, { timeout: 2000 }).catch(() => {}); ok('Tab reaches the first step, and its thing lights up', await ev(() => document.activeElement.classList.contains('step') && hover?.id === document.activeElement.dataset.id), await ev(() => `focus ${document.activeElement.dataset.id || document.activeElement.id}, lit ${hover?.id}, list at ${$('#story ol').scrollTop | 0}`));
  await key('Enter', 400); ok('Enter unfolds the step', await ev(() => !!$('#story li.sel .more-in'))); ok('and the focus stays on it', await ev(() => !!document.activeElement.closest('#story li.sel')));
  await ev(() => $('#story li.sel .more-in .acts .btn:last-child').focus()); await key('Enter', 400); ok('and opens it large', await ev(() => !!opened)); for (let j = 0; j < 30; j++) await p.keyboard.press('Tab'); ok('Tab stays inside the opened thing', await ev(() => sheet.contains(document.activeElement)));
  await key('Escape', 400); ok('Escape closes it, focus is back in the story', await ev(() => !opened && $('#story').contains(document.activeElement))); await key('Escape', 900); ok('Escape again leaves the subject', same(start, await cam()) && await ev(() => !V.pick));

  /* Search. */
  await key('Escape', 300); await key('/'); await p.keyboard.type(WORDS[i] || WORDS[0]); await W(1500); const n = await ev(() => hits.length);
  ok('search lights what matches, the rest steps back', n > 1 && await ev(() => hits.filter((o) => o.want || o.main).every((o) => o.a > 0.99) && P.subs.some((o) => hits.includes(o) || o.a < 0.7)), `${n} things, ${await ev(() => hits.filter((o) => o.found).length)} on the map`);
  ok('found things don’t cover each other', await ev(() => { const l = hits.filter((o) => o.found && !o.main && o.v > 0.5).map((o) => { const [x, y] = V.spot(o), [a, c] = Montage.half(V, o); return [x, y, a, c, o.t]; }); return l.every((q, a) => l.every((r, c) => a >= c || (!q[4] && !r[4]) || Math.abs(q[0] - r[0]) > q[2] + r[2] - 6 || Math.abs(q[1] - r[1]) > q[3] + r[3] - 6)); }));
  await tapOn('#order'); await W(600); ok('In order tells them as a story', await ev(() => Story.now?.steps.length > 0 && Story.now.steps.every((x) => hits.includes(x.o)))); await key('Escape', 900); ok('leaving it brings back the exact view', same(start, await cam()) && await ev(() => !query && !hits.length)); ok('and everything is bright again', await ev(() => P.all.every((o) => o.a > 0.99)));

  /* Everything in words, the menu, and opening again. */
  await f.click('.lst'); await W(200); ok('the plain list reaches everything', await ev(() => new Set($$('#listed .to').map((x) => x.dataset.id)).size === P.all.length), `${await ev(() => P.all.length)} things`); await key('Escape'); await f.click('#proj'); ok('the project menu opens', await ev(() => !$('#menu').hidden)); await key('Escape');
  await p.reload(); f = p.frames()[1]; await f.waitForFunction(() => window.settled); ok('second opening: every place identical', before === await f.evaluate(places)); ok('no script errors', !errs.length, errs.join('; ')); await c.close();
};
try { await Promise.all([[390, 844], [1000, 648]].flatMap(([w, h]) => [0, 1].map((i) => suite(`${w}x${h} project ${i + 1}`, w, h, i).catch((e) => { bad++; lines.push(`FAIL ${w}x${h} project ${i + 1}: stopped: ${e.message.slice(0, 300)}`); })))); } finally { await b.close(); srv.close(); }
const at = (x) => x.slice(5, x.indexOf(':')); console.log(lines.sort((x, y) => (at(x) < at(y) ? -1 : at(x) > at(y) ? 1 : 0)).join('\n')); console.log(bad ? `${bad} FAILED` : `all ${lines.length} checks passed`); process.exitCode = bad ? 1 : 0;
