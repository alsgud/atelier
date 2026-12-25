/* Packs one self-contained page per version: no network, no libraries.
   The owner's pictures are added only here, from a folder outside the repository, and the page is written outside it too:
   branches are pushed to GitHub, so this refuses to write a page with pictures inside any git checkout.
     node build.mjs <pictures folder> <output folder>
   First the frames and words, then the small pictures, then the large ones: the page paints before a single picture is read. */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [pics, out] = process.argv.slice(2).map((p) => resolve(p));
if (!pics || !out) { console.error('Say where the pictures are and where to write: node build.mjs <pictures> <output>'); process.exit(1); }
for (let d = out; d !== parse(d).root; d = dirname(d)) if (existsSync(join(d, '.git'))) { console.error(`${out} is inside a git checkout. Pages with the owner's pictures must stay outside one.`); process.exit(1); }
mkdirSync(out, { recursive: true });

const read = (f) => readFileSync(join(here, f), 'utf8');
const tokens = [join(here, '..', 'tokens.css'), process.env.TOKENS].find((f) => f && existsSync(f));
const sizes = readFileSync(join(pics, 'sizes.json'), 'utf8');
const pack = (s) => JSON.stringify(Object.fromEntries(readdirSync(pics).filter((f) => f.endsWith(`.${s}.webp`)).map((f) => [f.split('.')[0], `data:image/webp;base64,${readFileSync(join(pics, f)).toString('base64')}`])));
const small = pack('s'), large = pack('l');
const versions = { a: 'Rooms', b: 'One surface', c: 'Constellation' };
for (const [v, name] of Object.entries(versions)) {
  if (!existsSync(join(here, `${v}.js`))) continue;
  const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Tuesday visual board: ${name}</title>
<style>${readFileSync(tokens, 'utf8')}\n${read('board.css')}\n${read(`${v}.css`)}</style></head><body data-version="${v}">
<script>window.SIZES=${sizes}</script>
<script>${read('data.js')}</script>
<script>${read('core.js')}\n${read(`${v}.js`)}\nrequestAnimationFrame(()=>performance.mark('ready'))</script>
<script>window.PICS=${small};picturesReady()</script>
<script>window.LARGE=${large}</script>
</body></html>`;
  writeFileSync(join(out, `board-${v}.html`), html);
  console.log(`board-${v}.html`, (html.length / 1e6).toFixed(1), 'MB');
}
