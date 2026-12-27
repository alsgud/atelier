// The map on its own, without a dashboard: for looking at it, and for the checks in this folder.
//   node dashboard/map/checks/serve.mjs [port]                       the two made-up projects
//   REAL=<folder with *.map.json (Simple)>,<folder (Full)> node ...  two real projects as well; read only, nothing is written
// Then open /?project=0&view=full&theme=dark. Parts of the map are on window.M, for the checks.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { madeUp, real } from './maps.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), TYPE = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' };
const PAGE = `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no"><title>Project map</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/components.css"><link rel="stylesheet" href="/shell.css"><link rel="stylesheet" href="/map/map.css">
<style>html,body{height:100%;margin:0;overflow:hidden;background:var(--bg)}#tab{position:absolute;inset:0}</style><div id="tab"></div>
<script type="module">
const ask = new URLSearchParams(location.search); document.documentElement.dataset.theme = ask.get('theme') || 'dark'; if (ask.get('view')) localStorage.setItem('atelier.map.view', ask.get('view'));
const [map, base, things, full, simple, story, sheet] = await Promise.all(['map', 'base', 'things', 'full', 'simple', 'story', 'sheet'].map((f) => import('/map/' + f + '.js'))); window.M = { ...base, ...things, ...full, ...simple, ...story, ...sheet, ...map, map }; window.opened = []; window.talked = [];
window.answer = await (await fetch('/data/' + (ask.get('project') || 0))).json(); const t0 = performance.now();
map.mount(document.getElementById('tab'), { load: async () => window.answer, onOpen: (x) => window.opened.push(x), onTalk: (x) => window.talked.push(x) });
const wait = () => (base.V.settled ? (window.took = performance.now() - t0) : requestAnimationFrame(wait)); wait();
</script></html>`;

export async function serve(port = 0, folders = process.env.REAL?.split(',')) {
  const maps = await madeUp(); if (folders) for (const name of ['voice', 'visual']) maps.push(real(name, { simple: folders[0], full: folders[1] }, (id, s) => `/pics/${name}/${id}.${s}.webp`));
  const data = maps.map((m) => JSON.stringify(m)), server = createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), send = (type, body) => { r.setHeader('content-type', type); r.setHeader('cache-control', 'no-store'); r.end(body); };
    try {
      if (p === '/') return send('text/html; charset=utf-8', PAGE); if (p.startsWith('/data/')) return send('application/json', data[+p.slice(6)]);
      const pic = /^\/pics\/(\w+)\/([\w.-]+\.webp)$/.exec(p); if (pic && folders) return send('image/webp', readFileSync(join(folders[0], `${pic[1]}.map.pics`, pic[2])));
      send((TYPE[extname(p)] || 'application/octet-stream') + '; charset=utf-8', readFileSync(join(root, normalize(p).replace(/^([/\\]|\.\.)+/, ''))));
    } catch { r.statusCode = 404; r.end('not found'); }
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok)); return { server, base: `http://127.0.0.1:${server.address().port}`, maps };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log((await serve(+process.argv[2] || 0)).base);
