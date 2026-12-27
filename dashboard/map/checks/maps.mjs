// Maps to try the project map on, in the shape the server answers (lib/project-map.mjs): the design's two made-up
// projects, or a real project's data as the design's collect.mjs wrote it. Real data is only read, and never written here.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { placeFull, placeSimple, two } from '../../../lib/project-map-place.mjs';

const design = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'atelier', 'design'), load = async (f) => (await import(pathToFileURL(join(design, f)))).default;

/* m: { name, now, nodes, links, top, heard?, left }, with every key. before: places to keep. picture(id, size) -> address. */
export function answer(m, { sizes = {}, before = {}, picture } = {}) {
  const nodes = m.nodes.map(({ src, path, ...n }) => ({ ...n, ...(n.main ? { rows: two(n.name) } : n.kind === 'piece' ? {} : { key: n.key || n.name.split(' ').slice(0, 4).join(' ') }), ...(n.kind === 'pic' ? { pic: 1, small: picture(n.id, 's'), large: picture(n.id, 'l') } : {}) }));
  const map = { ...m, nodes }, pieces = new Set(nodes.filter((n) => n.kind === 'piece').map((n) => n.id)), full = placeFull(map, before.full, sizes);
  const simple = placeSimple({ ...map, nodes: nodes.filter((n) => !pieces.has(n.id)), links: m.links.filter((l) => !pieces.has(l.a) && !pieces.has(l.b)) }, before.simple, sizes);
  for (const n of nodes) if (n.kind !== 'piece') n.weight = full.weight[n.id];
  return { v: 'a', at: new Date(m.now).toISOString(), now: m.now, building: false, name: m.name, left: m.left || '', looked: m.looked || m.now, nodes, links: m.links, places: { pc: full.places, phone: full.places }, simple: { places: { pc: simple.places.wide, phone: simple.places.tall }, top: m.top || [], heard: m.heard || {}, tier: simple.tier, weight: simple.weight }, counts: { unplaced: 0, undated: nodes.filter((n) => !n.main && n.kind !== 'piece' && !n.t).length } };
}

/* The two made-up projects. The Simple design's have the keywords and dates, the Full design's the pieces of a subject. */
export async function madeUp() {
  const [simple, full] = [await load('montage/sample.js'), await load('free-map/sample.js')];
  return simple.map((m, i) => {
    const pieces = full[i].nodes.filter((n) => n.kind === 'piece'), ids = new Set(pieces.map((n) => n.id)), heard = {};
    for (const n of m.nodes) if (n.kind === 'rule' && n.said) heard[n.id] = n.words.split(/\s+/).slice(0, 4).join(' ').replace(/[.,]$/, '');
    return answer({ ...m, heard, nodes: [...m.nodes, ...pieces], links: [...m.links, ...full[i].links.filter((l) => ids.has(l.a) || ids.has(l.b))] }, { sizes: m.sizes, picture: (id) => m.art[id] });
  });
}

/* A real one: the Simple design's data (keywords, plain sentences) with the places both designs were accepted with. */
export function real(name, { simple, full }, picture) {
  const read = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), m = read(join(simple, `${name}.map.json`)), old = read(join(full, `${name}.map.json`)), pieces = old.nodes.filter((n) => n.kind === 'piece'), ids = new Set(pieces.map((n) => n.id)), places = (f) => (existsSync(f) ? read(f) : {});
  const has = new Set([...m.nodes, ...pieces].map((n) => n.id)), links = [...m.links, ...old.links.filter((l) => (ids.has(l.a) || ids.has(l.b)) && has.has(l.a) && has.has(l.b))];
  return answer({ ...m, heard: m.heard || {}, nodes: [...m.nodes, ...pieces], links }, { sizes: read(join(simple, `${name}.map.pics`, 'sizes.json')), before: { full: places(join(full, `${name}.map.places.json`)).montage, simple: places(join(simple, `${name}.map.places.json`)) }, picture });
}
