/* Works out one project's map from what is really there: the code on its team's branch, Atelier's task cards and
   event log. It only reads, and it opens source code only to look at import lines.
     node collect.mjs <names.json> <out.json> [atelier home]
   names.json holds what code can't say: plain names, which folders belong to which part, one short line per task.
   In the product an AI drafts it once and the lead or owner corrects it. The result holds the owner's real project,
   so this refuses to write inside a git checkout. */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join, parse, resolve } from 'node:path';
import { homedir } from 'node:os';

const [namesFile, outFile] = process.argv.slice(2).map((p) => resolve(p)), home = process.argv[4] || join(homedir(), '.atelier');
for (let d = dirname(outFile); d !== parse(d).root; d = dirname(d)) if (existsSync(join(d, '.git'))) { console.error('That folder is inside a git checkout. Real project data must stay outside one.'); process.exit(1); }
const N = JSON.parse(readFileSync(namesFile, 'utf8'));
const git = (args, input) => { try { return execFileSync('git', ['--no-optional-locks', '-C', N.repo, ...args], { input, maxBuffer: 1 << 29, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return Buffer.from(''); } };
const text = (...a) => git(a).toString();
const ms = (t) => Date.parse(t);

/* ── Parts: the longest matching folder or file wins ── */
const glob = (p, g) => (g.includes('*') ? new RegExp('^' + g.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')).test(p) : p.startsWith(g));
const best = (p, list) => list.map(([id, g]) => [id, Math.max(0, ...g.filter((x) => glob(p, x)).map((x) => x.length))]).filter((x) => x[1]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const partOf = (p) => (N.shared.includes(p) ? null : best(p, N.parts.map((x) => [x.id, x.paths])));
const pieceOf = (part, p) => best(p, N.parts.find((x) => x.id === part).pieces);
const all = text('ls-tree', '-r', N.ref).split('\n').filter(Boolean).map((l) => { const [m, path] = l.split('\t'); return { sha: m.split(' ')[2], path }; });
const isCode = (p) => (N.js ? /^(lib|bin|dashboard)\/.*\.m?js$/ : /^(src|deploy|scripts)\/.*\.py$/).test(p);
const files = {}, unplaced = {};
for (const f of all) { const p = partOf(f.path); if (p) files[p] = (files[p] || 0) + 1; else if (isCode(f.path) && !N.shared.includes(f.path)) { const k = f.path.split('/').slice(0, 3).join('/'); unplaced[k] = (unplaced[k] || 0) + 1; } }

/* ── Links: who uses whom, from import lines only ── */
const code = all.filter((f) => isCode(f.path)), known = new Set(all.map((f) => f.path));
const buf = git(['cat-file', '--batch'], code.map((f) => f.sha).join('\n') + '\n');
for (let i = 0, at = 0; i < code.length; i++) { const nl = buf.indexOf(10, at), n = +buf.subarray(at, nl).toString().split(' ')[2]; code[i].text = buf.subarray(nl + 1, nl + 1 + n).toString(); at = nl + 2 + n; }
const python = (from, src) => {
  const clean = src.replace(/#[^\n]*|[rRbBuUfF]{0,2}("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g, (m, s) => (s ? '""' : '')).replace(/\\\r?\n/g, ' ').replace(/\(([\w.\s,]+)\)/g, (m, a) => `(${a.replace(/\s+/g, ' ')})`);
  const out = [], names = (s) => s.replace(/[()\r]/g, '').split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
  for (const m of clean.matchAll(/(?:^|[;:])[ \t]*(?:from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n;]+)|import[ \t]+([^\n;]+))/gm)) for (const n of names(m[3] || m[2])) {
    const spec = m[3] ? n : m[1] + (m[1].endsWith('.') ? '' : '.') + n, dots = /^\.*/.exec(spec)[0].length, bits = spec.slice(dots).split('.').filter((x) => x && x !== '*'), dir = from.split('/').slice(0, -1);
    const bases = dots ? [dir.slice(0, dir.length - dots + 1)] : [['src'], [], dir];
    look: for (let k = bits.length; k > 0; k--) for (const b of bases) for (const end of ['.py', '/__init__.py']) { const p = [...b, ...bits.slice(0, k)].join('/') + end; if (known.has(p)) { out.push(p); break look; } }
  }
  return out;
};
const script = (from, src) => [...src.matchAll(/(?:from\s+|import\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)].map((m) => new URL(m[1], 'file:///' + from).pathname.slice(1)).filter((p) => known.has(p));
const links = {};
for (const f of code) { const a = partOf(f.path); if (!a) continue; for (const t of new Set((N.js ? script : python)(f.path, f.text))) { const b = partOf(t); if (b && b !== a) links[`${a}>${b}`] = (links[`${a}>${b}`] || 0) + 1; } }
const seen = {}; for (const f of all) { const p = partOf(f.path); if (p && /\.(py|[cm]?js|ts|ps1|sh)$/.test(f.path)) (seen[p] ??= [0, 0])[isCode(f.path) ? 0 : 1]++; } // read for links, and not read: the page may only say "no links" about what was read
const linkList = Object.entries(links).map(([k, n]) => ({ a: k.split('>')[0], b: k.split('>')[1], n, say: N.says[k] || '' })).sort((x, y) => y.n - x.n);
for (const [a, b, say] of N.declared || []) linkList.push({ a, b, n: 0, say, unsure: true });

/* ── Work: each card's life from the event log, and the files it really changed ── */
const board = join(home, 'board'), names = readdirSync(board).filter((f) => /^\w{4}\.md$/.test(f)), cards = [];
let at = 0;
await Promise.all(Array.from({ length: 24 }, async () => { while (at < names.length) { const t = (await readFile(join(board, names[at++]), 'utf8')).replace(/\r/g, '').split('\n---')[0], c = {}; for (const m of t.matchAll(/^(\w+): *(.*)$/gm)) c[m[1]] = m[2]; if (c.project === N.alias && c.role !== 'lead') cards.push(c); } }));
const now = Date.now();
const events = ['events-0.jsonl', 'events.jsonl'].flatMap((f) => (existsSync(join(home, f)) ? readFileSync(join(home, f), 'utf8').split('\n') : [])).filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const byId = Map.groupBy(events, (e) => e.id);
const story = (c) => { // [when, state, why]: working, review, waiting, stuck, done, dropped
  const s = [], add = (t, k, why = '') => { if (s.at(-1)?.[1] !== k || s.at(-1)[2] !== why) s.push([t, k, why]); };
  for (const e of byId.get(c.id) || []) {
    const t = ms(e.ts), m = e.msg || '';
    if (e.type === 'added' || e.type === 'queued') { if (!['working', 'review'].includes(s.at(-1)?.[1])) add(t, 'waiting', 'queued'); }
    else if (e.type === 'started') add(t, 'working'); else if (e.type === 'review-started') add(t, 'review');
    else if (e.type === 'reviewed') { if (!/approve/.test(m)) add(t, 'working'); }
    else if (e.type === 'land-failed' || e.type === 'stalled' || (e.type === 'needs-you' && /fail/.test(m))) add(t, 'stuck', 'check');
    else if (e.type === 'paused') { if (s.at(-1)?.[1] !== 'stuck') add(t, 'waiting', /^waiting (on|for)/.test(m) ? 'another' : /budget|iterations/.test(m) ? 'limit' : 'lead'); }
    else if (e.type === 'done') add(t, 'done'); else if (e.type === 'failed') add(t, 'dropped');
  }
  const end = { done: 'done', failed: 'dropped', running: /review/.test(c.reason || '') ? 'review' : 'working', queued: 'waiting', paused: /fail/.test(c.reason || '') ? 'stuck' : 'waiting' }[c.status];
  if (end && s.at(-1)?.[1] !== end) add(Math.min(ms(c.updated), now), end, end === 'stuck' ? 'check' : c.status === 'queued' ? 'queued' : c.status === 'paused' ? 'lead' : '');
  return s;
};
const placeFiles = (list) => { // where a list of files sits: product parts first; tests and papers only when there is nothing else
  const count = (l) => { const n = {}; for (const f of l) { const p = partOf(f); if (p) { (n[p] ??= { n: 0, pieces: new Set() }).n++; const q = pieceOf(p, f); if (q) n[p].pieces.add(q); } } return Object.entries(n).sort((a, b) => b[1].n - a[1].n).map(([p, v]) => [p, [...v.pieces]]); };
  const product = list.filter((f) => !N.ignore.some((g) => glob(f, g))); const r = count(product.length ? product : list.filter((f) => /tests?\//.test(f)).length ? list.filter((f) => /tests?\//.test(f)) : list);
  return r.length ? r : list.length ? [[list.some((f) => /tests?\//.test(f)) ? N.tests : N.papers, []]] : [];
};
const branches = text('for-each-ref', '--format=%(refname:short)', 'refs/heads/atelier').split('\n').filter((b) => cards.some((c) => b === `atelier/${c.id}`));
const commits = text('log', N.ref, ...branches, '--since=9 days ago', '--no-merges', '--format=@%h|%aI|%s', '--name-only').split('\n@').filter((x) => x.trim()).map((b) => { const [h, ...f] = b.replace(/^@/, '').split('\n'), [sha, t, ...s] = h.split('|'); return { sha, t: ms(t), s: s.join('|'), files: f.filter(Boolean) }; }).filter((c) => !/revert edits outside|bring in/i.test(c.s));
const list = (c) => (c.files || '').split(',').map((x) => x.trim().replace(/\*+$/, '')).filter(Boolean);
const wasOn = (s, t) => { const i = s.findLastIndex(([x]) => x <= t + 6e5); return i >= 0 && ['working', 'review'].includes(s[i][1]); };
const works = [];
for (const c of cards) {
  const s = story(c); if (!s.length || s.at(-1)[0] < now - 21 * 864e5) continue;
  const may = placeFiles(list(c)); if (!may.length && c.role !== 'researcher') continue;
  works.push({ c, w: { id: c.id, role: c.role, title: c.title, short: N.short[c.id] || '', why: c.for || '', states: s, may: may.length ? may : [[N.papers, []]], at: [], last: '' } });
}
for (const k of commits) { // a commit belongs to the task that was running then and whose list covers most of it
  const fit = works.filter((x) => wasOn(x.w.states, k.t)).map((x) => [x, k.files.filter((f) => list(x.c).some((g) => glob(f, g))).length / k.files.length]).filter((x) => x[1] >= 0.5).sort((a, b) => b[1] - a[1])[0];
  if (!fit) continue; fit[0].w.last = k.s;
  const here = placeFiles(k.files.filter((f) => list(fit[0].c).some((g) => glob(f, g)))).filter(([p]) => fit[0].w.may.some(([m]) => m === p)); // saving only its tests or notes doesn't move it
  if (here.length) fit[0].w.at.push([k.t, here]);
}
for (const { c, w } of works) {
  if (c.status === 'running' && branches.includes(`atelier/${c.id}`)) { const d = text('diff', '--name-only', `${N.ref}...atelier/${c.id}`).split('\n').filter((f) => f && list(c).some((g) => glob(f, g))); if (d.length) w.at.push([w.states.findLast((x) => x[1] === 'working')?.[0] ?? now, placeFiles(d)]); }
  w.at.sort((a, b) => a[0] - b[0]);
}
const wants = {}; for (const m of (existsSync(join(home, 'projects', N.alias, 'checklist.json')) ? readFileSync(join(home, 'projects', N.alias, 'checklist.json'), 'utf8') : '').matchAll(/"id":\s*"(C-\d+)",\s*"text":\s*("(?:[^"\\]|\\.)*")/g)) wants[m[1]] = JSON.parse(m[2]);
const rulings = Object.fromEntries(text('show', `${N.ref}:atelier/RULINGS.md`).split(/^## /m).slice(1).map((b) => { const [h, ...r] = b.split('\n'), i = h.indexOf(':'); return [h.slice(0, i), { words: h.slice(i + 1).trim(), t: ms(/_(\d{4}-\d\d-\d\d)/.exec(r.join(' '))?.[1]) || 0 }]; }));
const asksFile = join(home, 'projects', N.alias, 'asks.json');
const looked = Math.max(0, ...(existsSync(asksFile) ? JSON.parse(readFileSync(asksFile, 'utf8')).map((a) => ms(a.answer?.at) || 0) : []));

const out = {
  name: N.name, now, looked, ref: N.ref, sha: text('rev-parse', '--short', N.ref).trim(), areas: N.areas,
  parts: N.parts.map((p) => ({ id: p.id, name: p.name, area: p.area, at: p.at, is: p.is, stack: p.stack, folders: p.paths, files: files[p.id] || 0, read: seen[p.id]?.[0] || 0, unread: seen[p.id]?.[1] || 0, changed: ms(text('log', '-1', '--no-merges', '--format=%cI', N.ref, '--', ...p.paths.map((g) => `:(glob)${g.endsWith('/') ? g + '**' : /\.\w+$/.test(g) ? g : g + '*'}`)).trim()) || 0,
    pieces: p.pieces.map(([name]) => name), docs: p.docs.filter(([, f]) => known.has(f)), decided: p.rulings.filter((r) => rulings[r]).map((r) => ({ id: r, ...rulings[r] })) })),
  tooling: N.tooling, links: linkList, unplaced: Object.entries(unplaced), wants: Object.fromEntries(Object.entries(wants).filter(([k]) => works.some((x) => x.w.why.includes(k)))), works: works.map((x) => x.w), pictures: N.pictures || {},
};
writeFileSync(outFile, JSON.stringify(out));
console.log(`${out.name}: ${out.parts.length} parts, ${out.links.length} links, ${works.length} tasks, ${works.filter((x) => x.w.at.length).length} with their own changes, not placed: ${out.unplaced.length}`);
