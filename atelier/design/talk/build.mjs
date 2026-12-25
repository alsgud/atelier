// Folds the sample into one page that works from the Inbox with no other files: node atelier/design/talk/build.mjs <out.html>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), read = f => fs.readFileSync(path.join(here, f), 'utf8');
const out = process.argv[2];
if (!out) { console.error('Say where to put the page: node build.mjs <out.html>'); process.exit(1); }
const html = read('index.html')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, f) => `<style>${read(f)}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => `<script>${read(f)}</script>`);
fs.writeFileSync(out, html);
console.log(`${out}: ${Math.round(html.length / 1024)} KB`);
