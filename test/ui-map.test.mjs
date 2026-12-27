// The project map (C-58; dashboard/map/): opened over a made-up page with the design's two made-up projects. Covers the
// promises to the owner: both views and the remembered switch, the story on picking, search and the exact view back, a later
// answer that moves nothing, nothing that jumps and nothing unreadable, plain words when there is no map, text that is never
// HTML, large pictures fetched only when shown large, and nothing left behind when the tab is left.
// What needs a real page (fingers, real boxes, real fonts) is checked by dashboard/map/checks/run.mjs and use.mjs.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { page } from '../dashboard/map/checks/dom.mjs';
import { madeUp } from '../dashboard/map/checks/maps.mjs';
import { still, read, laterAnswers } from '../dashboard/map/checks/measure.mjs';

const maps = await madeUp(), copy = (i = 0) => structuredClone(maps[i]), files = ['base', 'things', 'full', 'simple', 'story', 'sheet', 'map'];
const M = Object.assign({}, ...(await Promise.all(files.map((f) => import(`../dashboard/map/${f}.js`)))));
const { V, $, $$, Story } = M, frames = async (n = 3) => { for (let i = 0; i < n; i++) { M.need(); await new Promise((r) => setImmediate(() => setImmediate(r))); } }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let P, sent;
const open = async (m, { view, load, ...size } = {}) => { P?.end(); P = page(size); if (view) P.store.set('atelier.map.view', view); sent = { talk: [], open: [] }; M.mount(P.box, { load: load || (async () => m), onTalk: (x) => sent.talk.push(x), onOpen: (x) => sent.open.push(x) }); await frames(); };
const camera = () => [V.cam.x, V.cam.y, V.cam.k], places = () => new Map(V.P.all.map((o) => [o.id, JSON.stringify([o.x, o.y, o.w, o.h, o.tilt, o.mat && [o.mat.x, o.mat.y, o.mat.w, o.mat.h]])]));
beforeEach(() => { P = null; });
afterEach(() => { M.unmount(); P?.end(); });

test('Full is first, and the switch is remembered on the device', async () => {
  await open(copy()); assert.equal(V.view, 'full'); assert.equal(V.P.all.length, maps[0].nodes.length);
  $('[data-v="simple"]').click(); await frames(); assert.equal(V.view, 'simple'); assert.equal(P.store.get('atelier.map.view'), 'simple'); assert.equal($('[data-v="simple"]').getAttribute('aria-pressed'), 'true');
  const { store } = P; M.unmount(); M.mount(P.box, { load: async () => copy() }); await frames(); assert.equal(store.get('atelier.map.view'), 'simple'); assert.equal(V.view, 'simple');
});

test('picking tells what happened in order, in both views, and leaving brings back the exact view', async () => {
  for (const view of ['full', 'simple']) for (const w of [1440, 390]) {
    await open(copy(), { view, w, h: 844, touch: w < 768 }); const before = camera(), s = [...V.P.subs].sort((a, b) => b.mine.length - a.mine.length)[0];
    M.tapped(s); await frames(); assert.equal(Story.now.of, s); assert.equal(V.ui.story.hidden, false); assert.ok(Story.now.steps.length > 3);
    const t = Story.now.steps.filter((x) => !x.live).map((x) => x.t); assert.deepEqual(t, [...t].sort((a, b) => a - b), 'in the order it happened');
    M.leave(); await frames(); assert.equal(V.ui.story.hidden, true); assert.deepEqual(camera(), before, `${view} ${w}`); M.unmount();
  }
});

test('what has no known time is left out of the story and counted', async () => {
  const m = copy(), s = m.nodes.find((n) => n.main), o = m.nodes.find((n) => n.sub === s.id && n.kind === 'rule' && n.id !== s.id) || m.nodes.find((n) => n.kind === 'rule'); o.t = 0;
  await open(m); M.tapped(V.P.by[o.sub]); await frames(); assert.ok(!Story.now.steps.some((x) => x.o.id === o.id)); assert.equal(Story.now.untold, 1); assert.match(V.ui.story.textContent, /1 more without a known day/);
});

test('a guess says it is not confirmed', async () => {
  const m = copy(), l = m.links.find((x) => { const a = m.nodes.find((n) => n.id === x.a), b = m.nodes.find((n) => n.id === x.b); return !a.main && !b.main && a.kind !== 'piece' && b.kind !== 'piece' && a.sub === b.sub; }); l.unsure = true;
  await open(m); M.open(V.P.by[l.a]); assert.match(V.ui.sheet.textContent, /Not confirmed/);
});

test('search lights what matches, tells it in order, and clearing it brings back the exact view', async () => {
  for (const view of ['full', 'simple']) {
    await open(copy(), { view }); const before = camera(); V.ui.q.value = 'box'; V.ui.q.oninput(); await wait(130); await frames();
    assert.ok(V.hits.length > 1); assert.ok(V.hits.every((o) => o.lit === 2)); assert.ok(V.P.all.some((o) => !o.lit && o.a < 0.7), 'the rest steps back'); assert.match(V.ui.found.textContent, /things/);
    $('.pm-order').click(); await frames(); assert.ok(Story.now.steps.length); assert.ok(Story.now.steps.every((x) => V.hits.includes(x.o)));
    V.root.dispatch('keydown', { key: 'Escape', target: V.ui.box }); await frames(); if (V.query) { V.root.dispatch('keydown', { key: 'Escape', target: V.ui.box }); await frames(); }
    assert.equal(V.query, ''); assert.deepEqual(camera(), before, view); assert.ok(V.P.all.every((o) => o.a > 0.99)); M.unmount();
  }
});

test('a later answer comes in where it belongs: new things fade in, nothing else moves, what is open stays open', async () => {
  const [one, two] = laterAnswers(maps[0]), id = two.nodes.at(-1).id;
  for (const view of ['full', 'simple']) {
    await open(copy(), { view }); const before = places(), cam = camera(), s = V.P.by[two.nodes.at(-1).sub]; M.tapped(s); await frames(); const picked = camera(), story = Story.now;
    M.update(one); M.update(two); const fresh = V.P.by[id]; assert.ok(fresh, 'the new idea is there'); assert.equal(fresh.g, 0, 'and starts unseen'); await frames(); assert.equal(fresh.g, 1);
    for (const [k, v] of before) if (V.P.by[k] && !(V.P.by[k].main && view === 'simple')) assert.equal(places().get(k), v, `${view}: ${k} stays`);
    assert.equal(Story.now, story); assert.ok(Story.now.steps.some((x) => x.o === fresh)); assert.deepEqual(camera(), picked); M.leave(); await frames(); assert.deepEqual(camera(), cam); M.unmount();
  }
});

for (const [i, name] of ['a grocer', 'a small one with nothing stuck'].entries()) for (const [w, h] of [[1440, 900], [390, 844]]) for (const view of ['full', 'simple']) test(`nothing jumps and everything lit can be read: project ${i + 1} (${name}), ${view}, ${w} px`, async () => {
  const next = () => frames(1); await open(copy(i), { view, w, h, touch: w < 768 });
  const r = await still(M, { next, later: laterAnswers(maps[i]) }); assert.deepEqual([...r.moved, ...r.back], []); assert.ok(r.seen > 100 && r.picks && r.steps && r.searched && r.updates, 'it really looked');
  M.unmount(); await open(copy(i), { view, w, h, touch: w < 768 }); const q = await read(M, { next, page: false }); assert.deepEqual(q.wrong, []); assert.ok(q.picks); if (view === 'simple') assert.ok(q.stories && q.lines);
});

test('no map yet, nothing in it, a problem and no connection are each said in plain words', async () => {
  const none = { v: '1', nodes: [], links: [], name: 'x' }, says = () => V.ui.state.textContent;
  await open({ ...none, building: true }); assert.match(says(), /Making the first map/); M.update(copy()); await frames(); assert.equal(V.ui.state.hidden, true); assert.ok(V.P.all.length); M.unmount();
  await open(none); assert.match(says(), /Nothing to show yet/); M.unmount(); await open({ ...none, problem: 'The board can’t be read.' }); assert.match(says(), /The board can’t be read/); M.unmount();
  let up = false; await open(null, { load: async () => { if (!up) throw new Error('down'); return copy(); } }); assert.match(says(), /can’t be reached/); up = true; $('button', V.ui.state).click(); await frames(); assert.ok(V.P, 'Try again opens it');
});

test('offline over a map: it is said in the bar, the map stays, and coming back clears it', async () => {
  await open(copy(), { w: 390, h: 844, touch: true }); M.update({ offline: true }); assert.equal(V.ui.state.hidden, true); assert.match(V.ui.status.textContent, /Offline/); assert.equal(V.ui.why.hidden, true, 'the long words only when pressed'); $('button', V.ui.status).click(); assert.match(V.ui.why.textContent, /You are offline/);
  M.update({ offline: false }); assert.doesNotMatch(V.ui.status.textContent, /Offline/); assert.equal(V.ui.why.hidden, true);
});

/* The screen says "it opens by itself" and "it catches up by itself": nobody presses anything here. */
test('after a failed ask it keeps asking, calmly, and opens or catches up by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const pass = async (ms) => { t.mock.timers.tick(ms); await frames(); }, says = () => V.ui.state.textContent, bar = () => V.ui.status.textContent;
  let asked = 0, up = true; const none = { v: '0', building: true, nodes: [], links: [], name: 'x' }, load = async () => { asked++; if (!up) throw new Error('restarting'); return asked === 1 ? none : copy(); };
  // the first map is being made, and Atelier restarts
  await open(null, { load }); assert.match(says(), /Making the first map/); up = false; await pass(3000); assert.equal(asked, 2); assert.match(says(), /can’t be reached/);
  const button = $('button', V.ui.state); await pass(2900); assert.equal(asked, 2, 'not in a hurry'); await pass(100); assert.equal(asked, 3); await pass(6000); assert.equal(asked, 4); await pass(12000); assert.equal(asked, 5);
  for (let i = 6; i < 9; i++) { await pass(15000); assert.equal(asked, i, 'then every 15 s'); } assert.equal($('button', V.ui.state), button, 'the notice is not drawn again on every try');
  up = true; await pass(15000); assert.equal(asked, 9); assert.equal(V.ui.state.hidden, true); assert.ok(V.P, 'the map opened by itself'); await pass(60000); assert.equal(asked, 9, 'and it stops asking'); M.unmount();
  // over an open map: "online" comes just before Atelier can be reached
  asked = 1; await open(null, { load }); assert.equal(asked, 2); const before = camera(); up = false; window.dispatch('offline'); await frames(); assert.match(bar(), /Offline/); window.dispatch('online'); await frames(); assert.equal(asked, 4); assert.match(bar(), /Offline/); assert.equal(V.ui.state.hidden, true);
  await pass(3000); assert.equal(asked, 5); up = true; await pass(6000); assert.equal(asked, 6); assert.doesNotMatch(bar(), /Offline/); assert.deepEqual(camera(), before); await pass(60000); assert.equal(asked, 6);
  // the dashboard says so itself: the notice makes the same promise. An answer handed over from outside ends it too
  M.update({ offline: true }); await pass(3000); assert.equal(asked, 7); assert.doesNotMatch(bar(), /Offline/); up = false; M.update({ offline: true }); await pass(3000); assert.equal(asked, 8); M.update(copy()); assert.doesNotMatch(bar(), /Offline/); await pass(60000); assert.equal(asked, 8);
  // and leaving the tab ends it, also while an ask is under way
  M.update({ offline: true }); M.unmount(); await pass(60000); assert.equal(asked, 8); await open(null, { load }); assert.match(says(), /can’t be reached/); assert.equal(asked, 9); t.mock.timers.tick(3000); assert.equal(asked, 10); M.unmount(); await pass(60000); assert.equal(asked, 10);
});

test('an ask that fails late does not undo a newer answer', async () => {
  let fail; await open(null, { load: () => new Promise((_, no) => { fail = no; }) }); M.update(copy()); await frames(); assert.ok(V.P); fail(new Error('late')); await frames(); assert.doesNotMatch(V.ui.status.textContent, /Offline/);
});

test('a decision opens with its plain sentence, the text as written one press away; Talk gets the thing, nothing is sent', async () => {
  const m = copy(), o = m.nodes.find((n) => n.kind === 'rule'); o.plain = 'A short plain sentence.'; o.line = 'R-9 the long text as it was written down'; await open(m); M.open(V.P.by[o.id]);
  assert.match(V.ui.sheet.textContent, /A short plain sentence/); const d = $('details', V.ui.sheet); assert.ok(d.textContent.includes('R-9 the long text')); assert.ok(!d.attr.open); $('.pm-main', V.ui.sheet).click(); assert.equal(sent.talk[0].id, o.id); assert.ok('picture' in sent.talk[0]);
});

test('small pictures first, large ones only when shown large; a picture opens in the dashboard’s viewer', async () => {
  const m = copy(); for (const n of m.nodes) if (n.pic) { n.small = `/s/${n.id}`; n.large = `/l/${n.id}`; } await open(m, { view: 'simple' }); assert.ok(P.asked.some((u) => u.startsWith('/s/'))); assert.ok(!P.asked.some((u) => u.startsWith('/l/')), 'nothing large to begin with');
  const o = V.P.all.find((x) => x.kind === 'pic'); M.enlarge(o); assert.equal(sent.open[0].list[sent.open[0].index].id, o.id); assert.equal(sent.open[0].list[sent.open[0].index].src, `/l/${o.id}`);
});

test('project text is only ever text', async () => {
  const bad = '<img src=x onerror=alert(1)>', m = copy(); m.name = bad; for (const n of m.nodes) { n.name = bad + n.id; for (const k of ['words', 'line', 'plain', 'key']) if (n[k]) n[k] = bad; if (n.rows) n.rows = [bad]; } for (const l of m.links) l.why = bad;
  for (const view of ['full', 'simple']) { await open(structuredClone(m), { view }); for (const o of V.P.all) { M.point(o, 1); M.tapped(o.main ? o : V.P.by[o.sub]); M.leave(); M.open(o); M.close(); } M.openList(); await frames(); assert.ok(V.ui.list.textContent.includes(bad)); assert.ok(P.html.length); assert.ok(P.html.every((h) => h.startsWith('<svg ') && !h.includes('onerror'))); M.unmount(); }
});

test('a project with nothing stuck and nobody at work says so, and one without pictures or work opens', async () => {
  const m = copy(1); for (const n of m.nodes) if (n.state) n.state = 'done'; await open(m); assert.equal($('[data-key="s:s"]'), null); assert.ok(V.ui.status.textContent); M.unmount();
  const gone = new Set(m.nodes.filter((n) => n.kind === 'pic' || n.kind === 'task').map((n) => n.id)), bare = { ...m, nodes: m.nodes.filter((n) => !gone.has(n.id)), links: m.links.filter((l) => !gone.has(l.a) && !gone.has(l.b)) }; for (const view of ['full', 'simple']) { await open(structuredClone(bare), { view }); assert.ok(V.P.all.length); for (const o of V.P.all) M.open(o); M.unmount(); }
});

/* In the dashboard the page's head and the tab bar take their part, so a phone leaves the map far less than a whole screen. */
for (const i of maps.keys()) test(`on the short piece of a phone the dashboard leaves, every story still shows all its steps and lines (${i + 1})`, async () => {
  await open(copy(i), { view: 'simple', w: 390, h: 550, touch: true }); const r = await read(M, { next: () => new Promise((r) => setImmediate(() => setImmediate(r))), page: false }); assert.deepEqual(r.wrong, []); assert.ok(r.stories && r.lines);
});

test('what pops up in a short map gives up picture, not words: a smaller one first, then none', async () => {
  let words = 230; const m = copy(); await open(m, { view: 'full', w: 390, h: 557, touch: true }); const tall = (e) => (e.className.includes('pop') ? words + (e.querySelector('.pm-fan') ? parseFloat(e.style.getPropertyValue('--h')) : 0) : 120);
  Object.defineProperty(Object.getPrototypeOf(P.box), 'offsetHeight', { configurable: true, get() { return tall(this); } }); const free = 557 - 66 - 196, o = V.P.all.find((x) => { M.tapped(x); const y = !!V.peek?.e.querySelector('.pm-fan'); M.leave(); return y && x.kind !== 'pic'; });
  M.tapped(o); await frames(); assert.ok(V.peek.e.querySelector('.pm-fan'), 'a small picture still helps'); assert.ok(V.peek.h <= free, `${V.peek.h} in ${free}`); M.leave();
  words = 280; M.tapped(o); await frames(); assert.equal(V.peek.e.querySelector('.pm-fan'), null); assert.ok(V.peek.h <= free); assert.ok(V.peek.e.textContent.includes(o.kind === 'said' ? o.n.words.slice(0, 30) : o.n.name));
});

test('Try again keeps the keyboard on its button while Atelier still can’t be reached', async () => {
  await open(null, { load: async () => { throw new Error('down'); } }); const b = $('button', V.ui.state); b.focus(); b.click(); b.blur(); await frames(); // a browser takes the focus off a button that is gone
  assert.notEqual($('button', V.ui.state), b); assert.equal(document.activeElement, $('button', V.ui.state), 'the button that is on the page now');
});

test('leaving the tab leaves nothing behind', async () => {
  await open(copy()); M.tapped(V.P.subs[0]); await frames(); M.unmount(); assert.equal(P.box.childNodes.length, 0); assert.equal(P.live.size, 0, 'no listener or watcher'); assert.equal(Object.keys(V).length, 0); await wait(250); M.unmount();
});
