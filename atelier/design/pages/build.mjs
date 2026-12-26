/* Packs the sample into one page that needs no network and no other files.
     node build.mjs <output.html> [folder with today's pictures: overview-1440.jpg, overview-390.jpg, …]
   It uses the dashboard's own style sheets, so pages.css is exactly what would be added. All data is made up. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..', '..'), [out, pics] = process.argv.slice(2);
if (!out) { console.error('Say where to write: node build.mjs <output.html> [pictures folder]'); process.exit(1); }
const read = (...f) => readFileSync(join(...f), 'utf8'), design = (...f) => read(here, '..', ...f), dash = f => read(root, 'dashboard', f);
const json = x => JSON.stringify(x).replace(/</g, '\\u003c');
// The dashboard's icons, taken from app.js so none is drawn twice.
const icons = dash('app.js').match(/^const ICON = \{[\s\S]*?^\};/m)[0];
const before = {};
if (pics) for (const t of ['overview', 'messages', 'tasks', 'outcomes', 'audits', 'docs', 'activity', 'settings']) for (const w of [1440, 390]) { const f = join(pics, `${t}-${w}.jpg`); if (existsSync(f)) before[`${t}-${w}`] = `data:image/jpeg;base64,${readFileSync(f).toString('base64')}`; }
/* The map as it is, in a frame, with four changes: the page's head already names the project, light and dark follow the
   page, Talk is the page's own, and a part can be opened from outside. */
const map = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Map</title>
<style>${design('tokens.css')}\n${design('board', 'board.css')}\n${design('map', 'map.css')}
.day, .crumb i, body:not(:has(.view.in)) .who h1 { display: none !important; }</style></head><body>
<script>const MAPS=/*MAPS*/;</script><script>${design('map', 'map.js')}
talk = (p, words = '') => parent.postMessage({ talk: p ? P[p].name : '', words }, '*');
addEventListener('message', e => { if (e.data?.theme) document.documentElement.dataset.theme = e.data.theme; if (e.data?.enter && P[e.data.enter]) enter(e.data.enter); });
parent.postMessage({ map: 1 }, '*');</script></body></html>`;
const sheets = ['tokens', 'components', 'feel', 'shell', 'project', 'forms', 'settings', 'activity', 'mic', 'talk', 'phone'].map(f => dash(`${f}.css`)).join('\n');
const html = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover"><title>Tidier project pages</title>
<style>${sheets}\n${read(here, 'pages.css')}</style></head><body>
<script>${icons}\n${design('map', 'sample.js')}\n${read(here, 'sample.js')}\nconst BEFORE=${json(before)}, MAPDOC=${json(map)};\n${read(here, 'pages.js').replace(/<\/script/g, '<\\/script')}</script></body></html>`;
writeFileSync(out, html);
console.log(out, `${Math.round(html.length / 1024)} KB, ${Object.keys(before).length} pictures of today`);
