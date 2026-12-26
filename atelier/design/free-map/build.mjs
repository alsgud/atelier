/* Packs the map into one self-contained page: no network, no libraries.
     node build.mjs <output.html> [map.json ...]
   Without a map it uses sample.js, which is made up. With real maps (from collect.mjs) it refuses to write inside a git
   checkout, because branches go to GitHub. Places are worked out once and kept beside each map (<map>.places.json);
   building again reads them back, so nothing already on the map moves. Delete that file only to start over. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { place, weight, radius, two } from './place.mjs';

const here = dirname(fileURLToPath(import.meta.url)), [out, ...files] = process.argv.slice(2).map((p) => resolve(p));
if (!out) { console.error('Say where to write: node build.mjs <output.html> [map.json ...]'); process.exit(1); }
if (files.length) for (let d = dirname(out); d !== parse(d).root; d = dirname(d)) if (existsSync(join(d, '.git'))) { console.error(`${out} is inside a git checkout. A page with a real project must stay outside one.`); process.exit(1); }
const read = (...f) => readFileSync(join(here, ...f), 'utf8'), small = [], large = [];
const maps = files.length ? files.map((f) => JSON.parse(readFileSync(f, 'utf8'))) : (await import('./sample.js')).default;
maps.forEach((m, i) => {
  // pictures: <map>.pics/<id>.s.webp and .l.webp, with sizes.json beside them (see README, Pictures)
  const dir = files[i]?.replace(/\.json$/, '.pics'), sizes = dir ? JSON.parse(readFileSync(join(dir, 'sizes.json'), 'utf8')) : m.sizes, url = (id, s) => `data:image/webp;base64,${readFileSync(join(dir, `${id}.${s}.webp`)).toString('base64')}`, pics = m.nodes.filter((n) => n.kind === 'pic');
  small.push(Object.fromEntries(pics.map((n) => [n.id, dir ? url(n.id, 's') : m.art[n.id]]))); large.push(dir ? Object.fromEntries(pics.map((n) => [n.id, url(n.id, 'l')])) : {});
  const kept = files[i] && files[i].replace(/\.json$/, '.places.json'), before = kept && existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : {};
  m.places = place(m, before, sizes); if (kept) writeFileSync(kept, JSON.stringify(m.places));
  const deg = {}; for (const l of m.links) for (const x of [l.a, l.b]) deg[x] = (deg[x] || 0) + 1;
  for (const n of m.nodes) if (n.main) n.rows = two(n.name); m.weight = Object.fromEntries(m.nodes.map((n) => [n.id, weight(n, deg[n.id] || 0)])); m.radius = Object.fromEntries(m.nodes.map((n) => [n.id, radius(n, deg[n.id] || 0)])); delete m.art; delete m.sizes; for (const n of m.nodes) { delete n.src; delete n.path; }
});
const safe = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Project map</title>
<style>${read('..', 'tokens.css')}\n${read('map.css')}</style></head>
${read('page.html')}
<script>const MAPS=${safe(maps)}</script>
<script>${read('vault.js')}\n${read('montage.js')}\n${read('map.js')}\nrequestAnimationFrame(()=>performance.mark('ready'))</script>
<script>window.PICS=${safe(small)};picturesReady()</script>
<script>window.LARGE=${safe(large)}</script>
</body></html>`;
writeFileSync(out, html); console.log(out, `${(html.length / 1e6).toFixed(1)} MB`, maps.map((m) => `${m.name}: ${m.nodes.length} things, ${m.links.length} links`).join('; '));
