/* Packs the map into one self-contained page: no network, no libraries.
     node build.mjs <output.html> [map.json ...]
   Without a map.json it uses sample.js, which is made up. With real maps (from collect.mjs) it refuses to write inside
   a git checkout, because branches go to GitHub. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), [out, ...maps] = process.argv.slice(2).map((p) => resolve(p));
if (!out) { console.error('Say where to write: node build.mjs <output.html> [map.json ...]'); process.exit(1); }
if (maps.length) for (let d = dirname(out); d !== parse(d).root; d = dirname(d)) if (existsSync(join(d, '.git'))) { console.error(`${out} is inside a git checkout. A page with a real project must stay outside one.`); process.exit(1); }
const read = (...f) => readFileSync(join(here, ...f), 'utf8');
const real = maps.map((f) => { const m = JSON.parse(readFileSync(f, 'utf8')); for (const p in m.pictures) m.pictures[p] = m.pictures[p].map(([src, cap]) => [`data:image/${parse(src).ext.slice(1).replace('jpg', 'jpeg')};base64,${readFileSync(src).toString('base64')}`, cap]); return m; });
const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Project map</title>
<style>${read('..', 'tokens.css')}\n${read('..', 'board', 'board.css')}\n${read('map.css')}</style></head><body>
<script>${maps.length ? `const MAPS=${JSON.stringify(real).replace(/</g, '\\u003c')}` : read('sample.js')}</script>
<script>${read('map.js')}\nrequestAnimationFrame(()=>performance.mark('ready'))</script>
</body></html>`;
writeFileSync(out, html);
console.log(out, `${(html.length / 1e3).toFixed(0)} KB`);
