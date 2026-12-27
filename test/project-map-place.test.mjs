// Where things sit on the project map (lib/project-map-place.mjs): the same map every time, kept places never move
// (12 added, 1 removed), a new subject leaves the others where they are, words aren't covered, and Simple's split of a
// quoted decision. Made-up things only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeFull, placeSimple, splitHeard } from '../lib/project-map-place.mjs';

const NOW = Date.parse('2026-05-01T00:00:00Z'), H = 36e5;
function made(subjects = 4, each = 14) {
  const nodes = [], links = [];
  const thing = (s, i, sub) => {
    const kind = ['idea', 'rule', 'said', 'doc', 'task', 'pic'][i % 6], id = `${kind}-${s}-${i}`;
    const name = `${['Green', 'Quiet', 'Early', 'Plain'][i % 4]} box number ${s} ${i}`;
    nodes.push({ id, kind, name, key: name, words: name, sub, t: NOW - (s * 40 + i) * H, ...(kind === 'idea' ? { open: i % 2 } : {}), ...(kind === 'task' ? { state: i % 3 ? 'done' : 'working' } : {}) });
    links.push({ a: id, b: sub, why: 'it is about it', n: 3 });
  };
  for (let s = 0; s < subjects; s++) {
    nodes.push({ id: `s${s}`, kind: 'part', name: `The subject ${s}`, sub: `s${s}`, main: 1 });
    for (let i = 0; i < each; i++) thing(s, i, `s${s}`);
  }
  return { name: 'Made up', now: NOW, top: [], heard: {}, nodes, links };
}
// The same map with 12 things added and 1 gone.
function changed(m) {
  const gone = 'idea-1-6';
  const more = Array.from({ length: 12 }, (_, i) => ({ id: `new-${i}`, kind: ['idea', 'task', 'doc'][i % 3], name: `New thing ${i}`, key: `New thing ${i}`, words: `New thing ${i}`, sub: `s${i % 4}`, t: NOW, state: 'working', open: 1 }));
  return {
    ...m, nodes: [...m.nodes.filter((n) => n.id !== gone), ...more],
    links: [...m.links.filter((l) => l.a !== gone && l.b !== gone), ...more.map((n) => ({ a: n.id, b: n.sub, why: 'it is about it', n: 3 }))],
  };
}
const moved = (before, after) => Object.keys(before).filter((id) => after[id] && (after[id][0] !== before[id][0] || after[id][1] !== before[id][1]));

test('Full: the same project gives the same map, and every thing has a place', () => {
  const m = made(), a = placeFull(m), b = placeFull(made());
  assert.deepEqual(a, b);
  for (const n of m.nodes) assert.equal(a.places[n.id].length, 6, n.id);
  assert.ok(Object.values(a.places).flat().every(Number.isFinite));
});

test('Full: subject names and words are never covered', () => {
  const m = made(), { places } = placeFull(m), words = m.nodes.filter((n) => n.kind !== 'pic');
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const [ax, ay, aw, ah] = places[words[i].id], [bx, by, bw, bh] = places[words[j].id];
    assert.ok(Math.abs(ax - bx) >= (aw + bw) / 2 - 0.5 || Math.abs(ay - by) >= (ah + bh) / 2 - 0.5, `${words[i].id} covers ${words[j].id}`);
  }
});

test('12 added and 1 removed: nothing already placed moves, in Full or Simple', () => {
  const m = made(), full = placeFull(m).places, simple = placeSimple(m).places;
  const next = changed(m), full2 = placeFull(next, full).places, simple2 = placeSimple(next, simple).places;
  assert.deepEqual(moved(full, full2), []);
  assert.deepEqual(moved(simple.wide.at, simple2.wide.at), []);
  assert.deepEqual(moved(simple.tall.at, simple2.tall.at), []);
  for (let i = 0; i < 12; i++) for (const p of [full2, simple2.wide.at, simple2.tall.at]) assert.ok(p[`new-${i}`], `new-${i} has a place`);
  assert.equal(full2['idea-1-6'], undefined);
});

// What always shows, or comes with a picked subject (levels 0 and 1), and lies on another such thing.
const covered = (at) => {
  const e = Object.entries(at).filter(([, b]) => b[6] < 2), out = [];
  for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) {
    const [a, [ax, ay, aw, ah]] = e[i], [b, [bx, by, bw, bh]] = e[j];
    if (Math.abs(ax - bx) < (aw + bw) / 2 - 0.5 && Math.abs(ay - by) < (ah + bh) / 2 - 0.5) out.push(`${a} + ${b}`);
  }
  return out;
};

// One at a time onto a tightly packed map, as a project really grows: the first layout leaves the mats touching.
test('Simple grown one thing at a time: nothing shown covers anything, in any subject, and nothing moves', () => {
  let m = made(6, 7), places = placeSimple(m).places;
  assert.deepEqual([covered(places.wide.at), covered(places.tall.at)], [[], []]);
  let shown = 0;
  for (let i = 0; i < 40; i++) {
    const kind = ['idea', 'task', 'idea', 'rule', 'pic'][i % 5], id = `later-${i}`, sub = `s${(i * 5) % 6}`, name = `A wish that came later ${i}`;
    m = { ...m, nodes: [...m.nodes, { id, kind, name, key: name, words: name, sub, t: NOW + i * H, open: 1, state: 'working' }], links: [...m.links, { a: id, b: sub, why: 'it is about it', n: 3 }] };
    const next = placeSimple(m, places).places;
    for (const form of ['wide', 'tall']) {
      const where = `${form}, after ${i + 1}`, items = Object.fromEntries(Object.entries(places[form].at).filter(([k]) => !/^s\d$/.test(k)));
      assert.deepEqual(covered(next[form].at), [], where);
      assert.deepEqual(moved(items, next[form].at), [], where);
      assert.deepEqual(moved(places[form].at, next[form].at), [], where);
      // Everything stays on its own subject's mat.
      for (const n of m.nodes) {
        const [x, y, w, h] = next[form].at[n.id], [mx, my, mw, mh] = next[form].mats[n.sub];
        if (!n.main) assert.ok(Math.abs(x - mx) <= (mw - w) / 2 + 1 && Math.abs(y - my) <= (mh - h) / 2 + 1, `${where}: ${n.id} is off its mat`);
      }
    }
    if (next.wide.at[id][6] < 2) shown++;
    places = next;
  }
  assert.ok(shown > 10, `the test adds things that show (${shown})`);
});

// A subject's name box widens with its first live task, to make room for the "working" mark beside it.
test('Simple: a subject’s first live task, and what comes with it, keep clear of the wider name', () => {
  for (const [subjects, each] of [[1, 0], [2, 2], [3, 2], [3, 3], [4, 2], [4, 3]]) {
    const m = made(subjects, each);
    for (const n of m.nodes) if (n.kind === 'task') n.state = 'done'; // no live work yet
    const before = placeSimple(m).places;
    const more = Array.from({ length: 12 }, (_, i) => ({ id: `live-${i}`, kind: i % 3 ? 'idea' : 'task', name: `Go ${i}`, key: `Go ${i}`, words: `Go ${i}`, sub: `s${i % subjects}`, t: NOW + i * H, open: 1, state: 'working' }));
    const after = placeSimple({ ...m, nodes: [...m.nodes, ...more], links: [...m.links, ...more.map((n) => ({ a: n.id, b: n.sub, why: 'it is about it', n: 3 }))] }, before).places;
    for (const form of ['wide', 'tall']) {
      const where = `${form}, ${subjects} subjects of ${each}`;
      assert.ok(Object.keys(after[form].mats).some((s) => after[form].at[s][2] > before[form].at[s][2]), `${where}: a name widened`);
      assert.deepEqual(covered(after[form].at), [], where);
      assert.deepEqual(moved(before[form].at, after[form].at), [], where);
    }
  }
});

test('a new subject finds free room and the others stay where they are', () => {
  const m = made(3), simple = placeSimple(m).places, full = placeFull(m).places;
  const more = made(4), simple2 = placeSimple(more, simple).places, full2 = placeFull(more, full).places;
  assert.deepEqual(moved(full, full2), []);
  for (const form of ['wide', 'tall']) {
    assert.deepEqual(moved(simple[form].at, simple2[form].at), []);
    const [x, y, w, h] = simple2[form].mats.s3;
    for (const s of ['s0', 's1', 's2']) {
      const [ox, oy, ow, oh] = simple2[form].mats[s];
      assert.ok(Math.abs(x - ox) >= (w + ow) / 2 - 0.5 || Math.abs(y - oy) >= (h + oh) / 2 - 0.5, `${form}: the new mat lies on ${s}`);
    }
  }
});

test('Simple splits a quoted decision into the words and the decision, without changing Full’s', () => {
  const m = made(2, 6), rule = m.nodes.find((n) => n.kind === 'rule');
  Object.assign(rule, { said: 1, words: 'keep the box small please', line: 'Boxes stay small.' });
  m.heard = { [rule.id]: 'box small' };
  const s = splitHeard(m), words = s.nodes.find((n) => n.id === 'q:' + rule.id);
  assert.equal(words.words, 'keep the box small please');
  assert.equal(words.t, rule.t - 1);
  assert.equal(s.nodes.find((n) => n.id === rule.id).words, 'Boxes stay small.');
  assert.equal(rule.words, 'keep the box small please');
  const { places, tier, weight } = placeSimple(m);
  assert.ok(places.wide.at['q:' + rule.id] && places.tall.at['q:' + rule.id]);
  assert.ok('q:' + rule.id in tier && 'q:' + rule.id in weight);
});

test('an empty map places nothing and does not fail', () => {
  const empty = { name: 'x', now: NOW, nodes: [], links: [], heard: {} };
  assert.deepEqual(placeFull(empty).places, {});
  assert.deepEqual(placeSimple(empty).places.wide, { at: {}, mats: {} });
});
