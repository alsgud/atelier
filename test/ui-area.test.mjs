// An area of the project map (C-65; dashboard/map/area.js): one subject stood in, opened over a made-up page with a made-up
// project. Covers the promises to the owner: "Open" leads in and the same view comes back; twelve pictures arriving one by
// one each change one frame and no other; the frames are the same at the next visit; the address remembers the area, so
// Back and reload work; what waits is red and nothing else is; every empty state and no connection are said in plain
// words; pictures open in the dashboard's viewer, small copies first; text is never HTML; and nothing is left behind.
// Real boxes, fingers and first paint need a browser: runs/zdy4/tools/use.mjs and paint.mjs did that.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { page } from '../dashboard/map/checks/dom.mjs';
import { madeUp } from '../dashboard/map/checks/maps.mjs';
import { areasOf } from '../lib/project-areas.mjs';

const [shop] = await madeUp(), files = ['base', 'things', 'story', 'sheet', 'map', 'area'];
const M = Object.assign({}, ...(await Promise.all(files.map((f) => import(`../dashboard/map/${f}.js`))))), { V, $, $$, Area, Story } = M;
const frames = async (n = 3) => { for (let i = 0; i < n; i++) { if (V.root) M.need(); await new Promise((r) => setImmediate(() => setImmediate(r))); } };
const pic = (sub, i, t = Date.now() - i * 36e5) => ({ id: `p:zz${i}:s.png`, kind: 'pic', name: `Screen ${i}`, sub, t, pic: 1, small: `/s/${i}`, large: `/l/${i}` });
let version = 0;
const withAreas = (m, { set = {}, needs = [] } = {}) => ({ ...m, v: `v${++version}`, areas: areasOf({ nodes: m.nodes, more: m.areaPics, set, needs: new Set(needs) }).areas });
/* The first subject with n pictures of its own; older ones only its area shows. */
const project = (n = 0, more) => { const m = structuredClone(shop), sub = m.nodes.find((x) => x.main).id; m.nodes = m.nodes.filter((x) => x.kind !== 'pic'); m.areaPics = Array.from({ length: n }, (_, i) => pic(sub, i)); return withAreas(m, more); };
const SUB = shop.nodes.find((x) => x.main).id, NEXT = shop.nodes.filter((x) => x.main)[1].id;

/* The browser's address and history, just enough of them: a list of steps, and Back tells the page a moment later. */
function address(hash, state = null) {
  const steps = [{ hash, state }], put = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); let i = 0; const at = (u) => (u.includes('#') ? u.slice(u.indexOf('#')) : steps[i].hash);
  put('location', { get hash() { return steps[i].hash; }, get href() { return `http://x/${steps[i].hash}`; } });
  put('history', { get state() { return steps[i].state; }, pushState(s, _, u) { steps.splice(++i, 9, { hash: at(u), state: s }); }, replaceState(s, _, u) { steps[i] = { hash: at(u), state: s }; }, back() { this.go(-1); }, go(d) { setImmediate(() => { i = Math.max(0, i + d); window.dispatch('popstate'); window.dispatch('hashchange'); }); } });
  return { steps, get hash() { return steps[i].hash; }, get depth() { return i; }, visit(h) { steps.splice(++i, 9, { hash: h, state: null }); window.dispatch('popstate'); window.dispatch('hashchange'); } };
}
let P, opened;
const open = async (m, { hash, state, keep, load, ...size } = {}) => { const store = keep && P?.store; P?.end(); P = page({ w: 1440, h: 900, ...size }); if (store) for (const [k, v] of store) P.store.set(k, v); opened = []; const A = hash ? address(hash, state) : null; M.mount(P.box, { load: load || (async () => m), onOpen: (x) => opened.push(x) }); await frames(); return A; };
const enter = async (id = SUB) => { if (Story.now?.of?.id !== id) M.tapped(V.P.by[id]); await frames(); $('.pm-go').click(); await frames(); };
const camera = () => [V.cam.x, V.cam.y, V.cam.k], room = () => V.area.room, seat = () => [...room().seat], text = () => V.area.root.textContent, key = (k) => V.root.dispatch('keydown', { key: k, target: V.area.name });
beforeEach(() => { P = null; });
afterEach(() => { M.unmount(); P?.end(); delete globalThis.location; delete globalThis.history; });

test('Open leads from a picked subject into its area, and going back brings the same view with its story still open', async () => {
  for (const w of [1440, 390]) {
    await open(project(12), { w, touch: w < 768 }); M.tapped(V.P.by[SUB]); await frames(); const before = camera(), story = Story.now; $('.pm-go').click(); await frames();
    assert.equal(V.area.id, SUB); assert.equal(V.area.name.textContent, V.P.by[SUB].n.name); assert.ok(V.ui.box.inert, 'the map under it is out of reach'); assert.equal(document.activeElement, V.area.name);
    key('Escape'); await frames(); assert.equal(V.area, null); assert.deepEqual(camera(), before); assert.equal(Story.now, story); assert.ok(!V.ui.box.inert); assert.equal(document.activeElement, $('.pm-go')); M.unmount();
  }
});

test('only a subject has an area; its words and links stay one press away; without areas nothing is offered', async () => {
  await open(project(2)); M.tapped(V.P.by[SUB]); await frames(); assert.match($('header', V.ui.story).textContent, /DetailsOpen/); const o = V.P.all.find((x) => !x.main && x.kind !== 'piece'); M.tapped(o); await frames(); if (Story.now.one) assert.equal($('.pm-go'), null); M.unmount();
  const old = { ...project(2), areas: [] }; await open(old); M.tapped(V.P.by[SUB]); await frames(); assert.equal($('.pm-go'), null); M.update({ ...project(2) }); await frames(); assert.ok($('.pm-go'), 'offered as soon as the areas are there');
});

test('twelve pictures arriving one by one: each becomes the design now and changes one other frame, and no other', async () => {
  let m = project(20); await open(m); await enter(); assert.equal(room().now.pic, 'p:zz0:s.png'); assert.equal(seat().filter(Boolean).length, 8); const boxes = room().frames, title = $$('h3', V.area.root).map((h) => h.textContent);
  for (let i = 0; i < 12; i++) {
    const was = seat(), now = room().now.pic, fresh = pic(SUB, 100 + i, Date.now() + i); m = withAreas({ ...m, areaPics: [fresh, ...m.areaPics] }); M.update(m); await frames();
    assert.equal(room().now.pic, fresh.id); const changed = seat().filter((id, j) => id !== was[j]); assert.deepEqual(changed, [now], 'the design until now takes the frame of the one that left'); assert.equal(new Set(seat()).size, 8);
    assert.deepEqual(room().frames, boxes, 'the frames themselves stay'); for (const f of room().frames) { assert.equal($$('img', f.frame).length, 1); assert.equal($('img', f.frame).src, `/s/${f.pic.split(':')[1].slice(2)}`); }
  }
  assert.deepEqual($$('h3', V.area.root).map((h) => h.textContent), title); assert.match(room().fold.textContent, /23 older/);
});

test('the frames are the same at the next visit, and only what is new takes a free one', async () => {
  let m = project(20); await open(m); await enter(); M.update(m = withAreas({ ...m, areaPics: [pic(SUB, 50, Date.now()), ...m.areaPics] })); await frames(); const was = seat(); M.unmount();
  await open(m, { keep: 1 }); await enter(); assert.deepEqual(seat(), was);
  assert.deepEqual(M.seats(['a', 'b', 'c'], ['n', 'c', 'a'], 3), ['a', 'n', 'c']); assert.deepEqual(M.seats([], ['x', 'y'], 3), ['x', 'y', null]); assert.deepEqual(M.seats(['a', 'b', null], ['b'], 3), [null, 'b', null], 'a frame that lost its picture stays free; the others don’t close up');
});

test('the address remembers the area: Back, reload, a link and the arrow keys', async () => {
  const base = '#/p/greengate/map', A = await open(project(12), { hash: base }); await enter(); assert.equal(A.hash, `${base}/${SUB}`); key('ArrowRight'); await frames(); assert.equal(V.area.id, NEXT); assert.equal(A.hash, `${base}/${NEXT}`); assert.equal(A.depth, 1, 'walking on is not another step'); key('ArrowLeft'); key('ArrowLeft'); await frames(); assert.equal(V.area.id, SUB, 'the first one is the end');
  history.back(); await frames(); assert.equal(V.area, null); assert.equal(A.hash, base); await enter(); key('Escape'); $('.pm-go').click(); await frames(); assert.equal(V.area?.id, SUB, 'in again before the step back was done'); assert.equal(A.hash, `${base}/${SUB}`); assert.equal(A.depth, 1);
  A.visit(base); await frames(); assert.equal(V.area, null, 'pressing the Map tab shows the map'); M.unmount();
  const B = await open(project(12), { hash: `${base}/${NEXT}` }); assert.equal(V.area.id, NEXT, 'a reload or a link'); key('Escape'); await frames(); assert.equal(V.area, null); assert.equal(B.hash, base); B.visit(`${base}/nowhere`); await frames(); assert.equal(V.area, null); assert.equal(B.hash, base, 'an area that isn’t there'); B.visit('#/p/greengate/tasks'); await frames(); assert.equal(B.hash, '#/p/greengate/tasks', 'another tab’s address is left alone');
});

test('an area waits for a first map that is still being made', async () => {
  let m = { v: '0', building: true, nodes: [], links: [], name: 'x' }; await open(null, { hash: `#/p/greengate/map/${SUB}`, load: async () => m }); assert.equal(V.area, null); assert.match(V.ui.state.textContent, /Making the first map/); M.update(project(3)); await frames(); assert.equal(V.area.id, SUB);
});

test('older pictures open in the same place, hold still, and Back leads to the area', async () => {
  const m = project(150), A = await open(m, { hash: '#/p/greengate/map' }); await enter(); room().fold.click(); await frames(); assert.equal(V.area.name.textContent, 'Older pictures'); const old = $('.pm-ar-olds', V.area.root), ids = () => $$('.pm-ar-pic', old).map((b) => b.dataset.pic); assert.equal(ids().length, 141); const was = ids(); M.update(withAreas({ ...m, areaPics: [pic(SUB, 900, Date.now()), ...m.areaPics] })); await frames(); assert.deepEqual(ids(), was);
  $$('.pm-ar-pic', old)[2].click(); assert.equal(opened[0].index, 2); assert.equal(opened[0].list.length, 141); key('ArrowRight'); assert.equal(V.area.id, SUB, 'the arrows don’t walk off from here'); key('Escape'); await frames(); assert.equal(V.area.older, null); assert.equal(V.area.id, SUB); assert.equal(A.hash, `#/p/greengate/map/${SUB}`); key('Escape'); await frames(); assert.equal(V.area, null); assert.equal(A.hash, '#/p/greengate/map');
});

test('small copies first, one large picture, and every picture opens in the dashboard’s viewer', async () => {
  await open(project(12)); P.asked.length = 0; await enter(); const large = [...new Set(P.asked.filter((u) => u.startsWith('/l/')))]; assert.deepEqual(large, ['/l/0']); assert.ok(P.asked.indexOf('/s/0') < P.asked.indexOf('/l/0'));
  room().frames[2].click(); assert.equal(opened[0].list[opened[0].index].id, room().frames[2].pic); assert.equal(opened[0].list.length, 9, 'the design now and the eight beside it'); assert.equal(opened[0].list[0].src, '/l/0'); assert.equal(opened[0].from, room().frames[2]);
});

test('older pictures come from where the map’s own come from, whatever the dashboard did to the address', async () => {
  const m = project(3); m.nodes.push({ ...pic(SUB, 70), small: 'https://pc.example:444/map/k/s/70', large: 'https://pc.example:444/map/k/l/70' }); for (const f of [m.places.pc, m.places.phone, m.simple.places.pc.at, m.simple.places.phone.at]) f['p:zz70:s.png'] = Object.values(f)[0]; await open(withAreas(m)); await enter(); assert.ok(P.asked.includes('https://pc.example:444/s/1')); assert.ok(!P.asked.includes('/s/1'));
});

test('a picture that can’t be shown says so, and is asked for again when it has a new address', async () => {
  const m = project(3); await open(m); await enter(); const f = room().frames[0], img = $('img', f.frame); img.onerror(); assert.ok(f.frame.classList.contains('pm-ar-lost')); assert.equal($('img', f.frame), null);
  M.update(withAreas({ ...m, areaPics: m.areaPics.map((p) => ({ ...p, small: `${p.small}?new` })) })); await frames(); assert.ok(!f.frame.classList.contains('pm-ar-lost')); assert.match($('img', f.frame).src, /\?new$/); assert.doesNotMatch($('img', room().frames[1].frame).src, /new/, 'a picture that is there is not loaded again');
});

test('work is live: who is at it, what waits in red, and nobody there', async () => {
  const at = (state, t) => (m) => { for (const n of m.nodes) if (n.kind === 'task' && n.sub === SUB) { n.state = state; n.t = Date.now() - t * 6e4; n.life = [[n.t, state]]; } return m; };
  let m = withAreas(at('working', 5)(project(2))); await open(m); await enter(); const tile = room().work[0]; assert.ok(tile.classList.contains('pm-ar-lit')); assert.match(tile.textContent, /Started 5 min ago/); assert.equal(room().idle.hidden, true); assert.match(room().wait.textContent, /Nothing here waits for you/); assert.equal($('.pm-ar-red', V.area.root), null);
  const task = tile.task; M.update(withAreas(at('stuck', 5)(structuredClone(m)), { needs: [task] })); await frames(); assert.ok(!tile.classList.contains('pm-ar-lit'), 'lilac only where somebody works'); assert.match(tile.textContent, /Stuck/); assert.equal($$('.pm-ar-red', V.area.root).length, 1); assert.match(room().wait.textContent, /Waiting for you/); $('.pm-ar-ask', V.area.root).click(); assert.equal(V.opened.id, task); M.close(); assert.ok(V.area, 'closing it leads back here');
  M.update(withAreas(at('done', 180)(structuredClone(m)))); await frames(); assert.equal(room().idle.hidden, false); assert.equal(tile.hidden, true); assert.match(room().idle.textContent, /Nobody is here right now\.Last finished 3 h ago/);
});

test('two at work who both finish leave the message in the first place, and the height of two', async () => {
  const m = project(2), task = m.nodes.find((n) => n.kind === 'task' && n.sub === SUB); Object.assign(task, { state: 'working', t: Date.now() }); m.nodes.push({ ...task, id: 'wk77' }); for (const f of [m.places.pc, m.places.phone, m.simple.places.pc.at, m.simple.places.phone.at]) f.wk77 = [...f[task.id]]; m.simple.tier.wk77 = 2; m.simple.weight.wk77 = 5;
  await open(withAreas(m)); await enter(); const seen = () => room().idle.parentNode.children.filter((e) => !e.hidden), places = room().work.length; assert.equal(places, 2); assert.deepEqual(seen(), room().work);
  const done = structuredClone(m); for (const n of done.nodes) if (n.kind === 'task' && n.sub === SUB) n.state = 'done'; M.update(withAreas(done)); await frames(); assert.equal(seen().length, 2, 'as many places as before'); assert.equal(seen()[0], room().idle); assert.ok(seen()[1].classList.contains('pm-ar-free'));
  M.update(withAreas(structuredClone(m))); await frames(); assert.deepEqual(seen(), room().work);
});

test('a paused task is never called next: a queued one is named first, else it is said to be paused', async () => {
  const m = project(2), like = m.nodes.find((n) => n.kind === 'task' && n.sub === SUB); m.nodes = m.nodes.filter((n) => n.kind !== 'task' || n.sub !== SUB); m.links = m.links.filter((l) => m.nodes.some((n) => n.id === l.a) && m.nodes.some((n) => n.id === l.b));
  const task = (id, words, state, age) => ({ ...like, id, name: words, words, plain: undefined, state, t: Date.now() - age, life: [[Date.now() - age, state]] });
  const says = async (...tasks) => { const n = structuredClone(m); n.nodes.push(...tasks); for (const f of [n.places.pc, n.places.phone, n.simple.places.pc.at, n.simple.places.phone.at]) for (const t of tasks) f[t.id] = Object.values(f)[0]; M.update(withAreas(n)); await frames(); return $$('p', room().idle)[2].textContent; };
  await open(withAreas(m)); await enter();
  // The paused one is the newer, so it stands first among the open tasks.
  assert.equal(await says(task('pa1', 'A softer cardigan', 'paused', 1), task('qu1', 'A warmer lamp', 'next', 9e5)), 'Next: A warmer lamp');
  assert.equal(await says(task('pa1', 'A softer cardigan', 'paused', 1), task('qu1', 'A warmer lamp', 'next', 9e5), task('qu2', 'A wider window', 'next', 18e5)), 'Next: A warmer lamp, and 1 more');
  assert.equal(await says(task('pa1', 'A softer cardigan', 'paused', 1)), 'Paused: A softer cardigan');
  assert.equal(await says(task('pa1', 'A softer cardigan', 'paused', 1), task('pa2', 'A quieter door', 'paused', 9e5)), 'Paused: A softer cardigan, and 1 more');
});

test('a decision, the work and what waits are told in whole sentences, not by a name of four words', async () => {
  const four = (t) => t.split(' ').slice(0, 4).join(' '), rule = 'A red number that needs you has no circle around it: the digits themselves glow until you have dealt with it', long = `${rule}, and ${'so on and '.repeat(20)}on`, title = 'A calmer front page with one swap in the basket';
  const m = project(2), like = m.nodes.find((n) => n.kind === 'rule' && n.sub === SUB), work = m.nodes.find((n) => n.kind === 'task' && n.sub === SUB); m.nodes = m.nodes.filter((n) => n.main || n.sub !== SUB || n === work);
  const decided = (id, words, t, more) => ({ ...like, said: 0, plain: undefined, id, name: four(words), words, t: Date.now() - t, ...more }); m.nodes.push(decided('R-91', rule, 1), decided('R-92', long, 2), decided('R-93', rule, 3, { plain: 'Red numbers glow.' })); m.links = m.links.filter((l) => m.nodes.some((n) => n.id === l.a) && m.nodes.some((n) => n.id === l.b)); Object.assign(work, { name: four(title), words: title, state: 'working', t: Date.now(), life: [[Date.now(), 'working']] });
  for (const f of [m.places.pc, m.places.phone, m.simple.places.pc.at, m.simple.places.phone.at]) for (const id of ['R-91', 'R-92', 'R-93']) f[id] = Object.values(f)[0];
  await open(withAreas(m, { needs: ['R-91'] })); await enter(); const told = room().said.map((b) => $('span', b).textContent); assert.equal(told[0], rule); assert.match(told[1], /^A red number that needs you .*[^\s]…$/); assert.ok(told[1].length <= 220); assert.equal(told[2], 'Red numbers glow.', 'a plain sentence comes first');
  const tile = room().work[0]; assert.equal($('.pm-ar-cap', tile).children[1].textContent, title); assert.ok(tile.getAttribute('aria-label').startsWith(`${title}. `)); assert.match($('.pm-ar-what', V.area.root).textContent, /^A red number that needs you has/);
  for (const [state, says] of [['done', `Last finished just now: ${title}`], ['next', `Next: ${title}`]]) { const n = structuredClone(m); Object.assign(n.nodes.find((x) => x.id === work.id), { state, life: [[Date.now(), state]] }); M.update(withAreas(n)); await frames(); assert.ok(room().idle.textContent.includes(says), room().idle.textContent); }
});

test('several things that wait are counted, named on a press, and Escape closes that list before the area', async () => {
  const m = project(2), two = m.nodes.filter((n) => n.sub === SUB && !n.main && ['task', 'idea', 'rule'].includes(n.kind)).slice(0, 2).map((n) => n.id); await open(withAreas(m, { needs: two })); await enter(); const ask = $('.pm-ar-ask', V.area.root), list = $('.pm-ar-more', V.area.root); assert.match(ask.textContent, /Waiting for you2 things/); assert.equal(list.hidden, true); ask.click(); assert.equal(list.hidden, false); assert.equal(ask.getAttribute('aria-expanded'), 'true');
  key('Escape'); assert.equal(list.hidden, true); assert.ok(V.area); ask.click(); $$('button', list)[1].click(); assert.ok(two.includes(V.opened.id)); assert.equal(list.hidden, true);
});

test('how many places there are is settled as you come in: more work or decisions than fit don’t push anything', async () => {
  const m = project(2); await open(m); await enter(); const places = room().work.length, said = room().said.length, like = m.nodes.find((n) => n.kind === 'task' && n.state === 'working'), rule = m.nodes.find((n) => n.kind === 'rule' && n.sub === SUB); const more = structuredClone(m);
  for (let i = 0; i < 3; i++) { more.nodes.push({ ...like, id: `new${i}`, sub: SUB, t: Date.now() + i }, { ...rule, id: `R-9${i}`, t: Date.now() + i }); } M.update(withAreas(more)); await frames(); assert.equal(room().work.length, places); assert.equal(room().said.length, said); assert.match(room().working.head.textContent, /Being worked on: 4/); assert.equal(room().work[0].task, like.id, 'who stands there stays');
});

test('nothing yet, no picture, one picture, and no connection are each said in plain words', async () => {
  const bare = project(0); bare.nodes = bare.nodes.filter((n) => n.main || n.sub !== SUB); bare.links = bare.links.filter((l) => l.a !== SUB && l.b !== SUB); await open(withAreas(bare)); await enter(); assert.match(text(), /Nothing here yet/); assert.match(text(), /appear here by themselves/);
  M.update(withAreas({ ...bare, areaPics: [pic(SUB, 1)] })); await frames(); assert.doesNotMatch(text(), /Nothing here yet/); assert.equal(room().now.pic, 'p:zz1:s.png'); assert.equal(room().around.hidden, true, 'one picture: no row of others'); M.unmount();
  await open(project(0)); await enter(); assert.equal(room().empty.hidden, false); assert.match(room().empty.textContent, /No pictures here yet/); assert.ok(room().now.disabled);
  M.update({ offline: true }); assert.equal(V.area.note.hidden, false); assert.match(V.area.note.textContent, /^Offline\. This is how it was at \d\d:\d\d\. It catches up by itself\.$/); M.update({ offline: false }); assert.equal(V.area.note.hidden, true); await frames(); M.update({ ...project(0), problem: 'The board can’t be read.' }); assert.match(V.area.note.textContent, /The board can’t be read/);
});

test('a subject that leaves the map while you stand in it leads back to the map', async () => {
  const m = project(2), A = await open(m, { hash: '#/p/greengate/map' }); await enter(); const less = structuredClone(m); less.nodes = less.nodes.filter((n) => n.sub !== SUB && n.id !== SUB); less.links = less.links.filter((l) => less.nodes.some((n) => n.id === l.a) && less.nodes.some((n) => n.id === l.b)); less.areaPics = []; M.update(withAreas(less)); await frames(); assert.equal(V.area, null); assert.equal(A.hash, '#/p/greengate/map');
});

test('zooming in walks in only on the picked subject, and the view from before the zoom comes back', async () => {
  await open(project(4)); const turn = (n, dy = -100) => { const [x, y] = M.toScreen(V.P.by[SUB].x, V.P.by[SUB].y); for (let i = 0; i < n && !V.area; i++) V.ui.box.dispatch('wheel', { clientX: x, clientY: y, deltaX: 0, deltaY: dy }); };
  turn(8); await frames(); assert.equal(V.area, null, 'nothing is picked'); await new Promise((r) => setTimeout(r, 420)); M.tapped(V.P.by[SUB]); await frames(); const before = camera(); turn(2); assert.equal(V.area, null, 'a little closer is only closer'); await new Promise((r) => setTimeout(r, 420)); const then = camera(); assert.notDeepEqual(then, before); turn(8); await frames(); assert.equal(V.area?.id, SUB); key('Escape'); await frames(); assert.deepEqual(camera(), then);
});

test('project text is only ever text', async () => {
  const bad = '<img src=x onerror=alert(1)>', m = project(12); for (const n of [...m.nodes, ...m.areaPics]) { n.name = bad; for (const k of ['words', 'line', 'plain', 'key']) if (n[k]) n[k] = bad; if (n.rows) n.rows = [bad]; } const task = m.nodes.find((n) => n.kind === 'task' && n.sub === SUB).id; await open(withAreas(m, { set: { [SUB]: { line: bad } }, needs: [task] })); await enter(); room().fold.click(); await frames(); assert.ok(text().includes(bad)); assert.ok(P.html.every((h) => h.startsWith('<svg ') && !h.includes('onerror')));
});

test('leaving the tab from inside an area leaves nothing behind', async () => {
  await open(project(80), { hash: `#/p/greengate/map/${SUB}` }); room().fold.click(); await frames(); M.unmount(); assert.equal(P.box.childNodes.length, 0); assert.equal(P.live.size, 0, 'no listener or watcher'); assert.equal(Object.keys(V).length, 0);
});
