/* Works out everything the montage map can show about one project, from what is really there: the checklist (the
   owner's ideas), the rulings (their decisions), the code on the team's branch, papers, task cards, the event log and
   chosen pictures. It only reads.
     node collect.mjs <names.json> <out.json> [atelier home]
   Grown from ../map/collect.mjs (parts, import links, the story of a task). Ideas, decisions, papers and
   pictures are things of their own, and EVERY LINK CARRIES ITS REASON IN WORDS, because the page shows that reason.
   The story needs real times, so: a wish has the day it was asked and the day it was settled, also when it was carried
   to a later round; a decision has the moment it was written down, not just its date; a paper the day it was first
   written, not last touched. What has no time says so (dayOnly) instead of getting one.
   names.json holds what files can't say: plain names, keywords, and which subject something is about. The lead owns it.
   The result holds the owner's real project, so this refuses to write inside a git checkout. */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, parse, resolve } from 'node:path';
import { homedir } from 'node:os';

const [namesFile, outFile] = process.argv.slice(2).map((p) => resolve(p)), home = process.argv[4] || join(homedir(), '.atelier');
for (let d = dirname(outFile); d !== parse(d).root; d = dirname(d)) if (existsSync(join(d, '.git'))) { console.error('That folder is inside a git checkout. Real project data must stay outside one.'); process.exit(1); }
const N = JSON.parse(readFileSync(namesFile, 'utf8')), DAY = 864e5, now = Date.now();
const git = (args, input) => { try { return execFileSync('git', ['--no-optional-locks', '-C', N.repo, ...args], { input, maxBuffer: 1 << 29, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return Buffer.from(''); } };
const text = (...a) => git(a).toString(), ms = (t) => Date.parse(t) || 0;
const glob = (p, g) => (g.includes('*') ? new RegExp('^' + g.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')).test(p) : p.startsWith(g));
const best = (p, list) => list.map(([id, g]) => [id, Math.max(0, ...g.filter((x) => glob(p, x)).map((x) => x.length))]).filter((x) => x[1]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const subjectOf = (p) => ((N.shared || []).includes(p) ? null : best(p, N.subjects.map((s) => [s.id, s.paths || []])));

const nodes = new Map(), links = new Map();
const add = (n) => (nodes.set(n.id, { ...nodes.get(n.id), ...n }), n.id);
/* One line between two things, and the reasons it is there, strongest first. */
const link = (a, b, why, n = 1, more = {}) => { if (a === b || !nodes.has(a) || !nodes.has(b)) return; const k = a < b ? `${a}|${b}` : `${b}|${a}`, l = links.get(k); if (!l) links.set(k, { a, b, why, n, ...more }); else if (n > l.n) Object.assign(l, { a, b, why, n }); };

/* ── Subjects: what things gather round. In a code project they are its parts. ── */
for (const s of N.subjects) {
  add({ id: s.id, kind: 'part', name: s.name, line: s.is, sub: s.id, main: 1, pieces: (s.pieces || []).map(([name]) => name) });
}

/* ── Subjects that use each other, read from import lines (see project-map-data.md) ── */
const all = text('ls-tree', '-r', '--name-only', N.ref).split('\n').filter(Boolean), known = new Set(all);
if (N.links) for (const l of JSON.parse(readFileSync(resolve(dirname(namesFile), N.links), 'utf8')).links) {
  if ((N.behind || []).includes(l.a) || (N.behind || []).includes(l.b)) continue;
  if (l.say || l.n >= 4) link(l.a, l.b, l.say || `uses it in the code, in ${l.n} places`, l.unsure ? 1 : 2 + l.n / 10, l.unsure ? { unsure: 1 } : {});
}

/* ── Task cards and their real story ── */
const board = join(home, 'board'), cards = [];
for (const f of readdirSync(board).filter((x) => /^\w{4}\.md$/.test(x))) {
  const body = readFileSync(join(board, f), 'utf8').replace(/\r/g, ''); if (!body.includes(`\nproject: ${N.alias}\n`)) continue;
  const c = {}; for (const m of body.split('\n---')[0].matchAll(/^(\w+): *(.*)$/gm)) c[m[1]] = m[2];
  if (c.project === N.alias && c.role !== 'lead') { c.cites = new Set(body.match(/\bR-\d+\b/g) || []); c.wants = (c.for || '').match(/C-\d+/g) || []; cards.push(c); }
}
const byId = new Map(cards.map((c) => [c.id, c])), story = new Map();
for (const f of ['events-0.jsonl', 'events.jsonl']) if (existsSync(join(home, f))) for (const l of readFileSync(join(home, f), 'utf8').split('\n')) { let e; try { e = JSON.parse(l); } catch { continue; } if (byId.has(e.id)) (story.get(e.id) || story.set(e.id, []).get(e.id)).push(e); }
const life = (c) => { // [when, state]: next, working, review, paused, stuck, done, dropped
  const s = [], put = (t, k) => { if (s.at(-1)?.[1] !== k) s.push([t, k]); };
  for (const e of story.get(c.id) || []) {
    const t = ms(e.ts), m = e.msg || '', last = s.at(-1)?.[1];
    if (e.type === 'added' || e.type === 'queued') { if (last !== 'working' && last !== 'review') put(t, 'next'); }
    else if (e.type === 'started') put(t, 'working'); else if (e.type === 'review-started') put(t, 'review');
    else if (e.type === 'reviewed') { if (!/approve/.test(m)) put(t, 'working'); }
    else if (e.type === 'land-failed' || e.type === 'stalled' || (e.type === 'needs-you' && /fail/.test(m))) put(t, 'stuck');
    else if (e.type === 'paused') { if (last !== 'stuck') put(t, 'paused'); } else if (e.type === 'done') put(t, 'done'); else if (e.type === 'failed') put(t, 'dropped');
  }
  const end = { done: 'done', failed: 'dropped', running: /review/.test(c.reason || '') ? 'review' : 'working', queued: 'next', paused: /fail/.test(c.reason || '') ? 'stuck' : 'paused' }[c.status];
  if (end && s.at(-1)?.[1] !== end) put(Math.min(ms(c.updated), now), end);
  return s;
};
const files = (c) => (c.files || '').split(',').map((x) => x.trim().replace(/\*+$/, '')).filter(Boolean);
const count = (list) => { const n = {}; for (const x of list) if (x) n[x] = (n[x] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1]); };
const front = (list) => { const p = list.filter(([s]) => !(N.behind || []).includes(s)); return p.length ? p : list; };
for (const c of cards) c.subs = front(count(files(c).map(subjectOf))).map(([s]) => s);

/* ── The owner's ideas: every checklist line once. The same words asked again in a later round are one idea. ── */
const same = new Map(), asWords = new Map(), ideas = [];
const rounds = JSON.parse(readFileSync(join(home, 'projects', N.alias, 'checklist.json'), 'utf8')), wish = new Map(rounds.flatMap((r) => r.items.map((i) => [i.id, i])));
const final = (i) => { for (let n = 0; i.carriedTo && wish.has(i.carriedTo) && n < 20; n++) i = wish.get(i.carriedTo); return i; }; // moved to a later round: what became of it there
for (const r of rounds) for (const first of r.items) {
  const i = { ...final(first), id: first.id, text: first.text };
  const key = i.text.toLowerCase().replace(/\W+/g, ' ').trim(), old = asWords.get(key), t = ms(i.judgedAt || i.droppedAt || i.movedAt || i.readyAt || r.at);
  if (old) { Object.assign(old, { status: i.status, t, again: (old.again || 0) + 1 }); same.set(i.id, old.id); } else { const o = { id: i.id, text: i.text, status: i.status, t, asked: ms(r.at) }; asWords.set(key, o); same.set(i.id, i.id); ideas.push(o); }
}
const suggest = {};
for (const i of ideas) {
  const mine = cards.filter((c) => c.status !== 'failed' && c.wants.some((w) => same.get(w) === i.id)), votes = front(count(mine.flatMap((c) => c.subs.slice(0, 2))));
  const [name, where] = N.ideas?.[i.id] || []; suggest[i.id] = `${i.text} => ${votes.slice(0, 3).map((v) => v.join(' ')).join(', ')}`;
  if (name === null) continue; // the lead left it off
  const sub = where || votes[0]?.[0]; if (!sub) continue;
  const open = i.status === 'open' || i.status === 'sent-back' || i.status === 'ready';
  add({ id: i.id, kind: 'idea', name: name || i.text, words: i.text, sub, t: i.t, asked: i.asked, status: i.status, open: open ? 1 : 0, tasks: mine.filter((c) => c.status === 'done').length, again: i.again });
  link(i.id, sub, where ? 'this idea is about it' : `${votes[0][1] === 1 ? 'a task' : `${votes[0][1]} tasks`} for this idea worked here`, 3);
  for (const [s, n] of votes.slice(0, 3)) if (s !== sub && n > 1) link(i.id, s, `${n} tasks for this idea worked here`, 1.5);
}

/* ── The owner's decisions ── */
const written = {}; { let t = 0; for (const l of text('log', '--reverse', '-p', '-U0', '--format=@@@%cI', N.ref, '--', 'atelier/RULINGS.md').split('\n')) { if (l.startsWith('@@@')) t = ms(l.slice(3)); const q = /^\+## (R-\d+):/.exec(l); if (q) written[q[1]] ??= t; } }
const rules = {};
for (const b of text('show', `${N.ref}:atelier/RULINGS.md`).split(/^## /m).slice(1)) {
  const [h, ...r] = b.split('\n'), i = h.indexOf(':'), id = h.slice(0, i), foot = /_(\d{4}-\d\d-\d\d) · ([\s\S]*?)_\s*$/.exec(r.join('\n').trim());
  // Only a quote that is really set off as one: it opens after a space or bracket, and closes before a space or stop.
  // Only a quote that is really set off as one, and in the text only one that is said to be the owner's.
  const words = h.slice(i + 1).trim().replace(/ ?\((?:[A-Z]:|~)[\\/][^)]*\)/g, '').replace(/(?:\b[A-Z]:|~)[\\/][^\s,;)]+/g, 'a folder on your PC'), cut = (x, lead) => [...(x || '').matchAll(/(^|[\s(])'((?:[^']|'(?=\w))+)'(?=[\s).,;:]|$)/g)].filter((m) => !lead || /(owner\S*|words|added|sees?|were|was|is) ?(\w+ ){0,4}[^\w']{0,3}$/i.test(x.slice(Math.max(0, m.index - 44), m.index + m[1].length))).map((m) => m[2].trim()).filter((q) => /^\w/.test(q) && q.split(/\s+/).length > 3)[0];
  const quote = cut(foot?.[2]) || (N.quotesInText ? cut(words, 1) : undefined);
  rules[id] = { words, quote, t: ms(foot?.[1]) };
}
/* The day under a decision and the moment it was saved have to agree; if they don't, only the day is used. */
const near = (saved, date) => saved && saved - date > -14 * 36e5 && saved - date < 40 * 36e5;
for (const [id, [name, sub]] of Object.entries(N.rules || {})) { const r = rules[id]; if (!r) { console.log('No such decision:', id); continue; } add({ id, kind: 'rule', name, words: r.quote || r.words, said: r.quote ? 1 : 0, line: r.words, sub, ...(near(written[id], r.t) ? { t: written[id] } : { t: r.t, dayOnly: 1 }) }); link(id, sub, 'this decision is about it', 3); }
for (const id in N.rules || {}) for (const m of (rules[id]?.words || '').matchAll(/\b(replaces|updates|narrows|widens|refined|refines|lifted|corrects?|[Cc]orrection to|strengthens) (?:\w+ )?(R-\d+)/g)) link(id, m[2], `${/corr/i.test(m[1]) ? 'corrects' : /repl/.test(m[1]) ? 'replaces' : 'changes'} this earlier decision`, 2.5);

/* ── Papers. The one line that pops up is the lead's, from the names file. Without one, the paper's first sentence that
   reads as plain English; without that, nothing, and the page says "A paper about ...". Reports open with their task,
   date and file names, so the first sentence as it stands is usually about the report and not about the subject. ── */
const JARGON = /\b[A-Z]{1,2}-\d+|`|[\w-]+\.(?:md|mjs|js|py|ps1|json|png|toml)\b|\w\/\w|\w_\w|https?:|\[|^(?:status|task|research(?:ed|er)?|owner|labels?|goal|updates|consolidated)\b|\b(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{4}\b/i;
const plain = (src) => src.replace(/\r/g, '').replace(/```[\s\S]*?```/g, '').split(/\n\s*\n|\n(?=[#|>*-])/).filter((p) => /^[A-Z*]/.test(p)).flatMap((p) => p.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) (?=[A-Z])/)).find((s) => s.length > 40 && s.length < 170 && /[.!?]$/.test(s) && !JARGON.test(s)) || '';
for (const [path, name, sub, line] of N.docs || []) {
  if (!known.has(path)) { console.log('No such paper:', path); continue; }
  const src = text('show', `${N.ref}:${path}`); if (line && JARGON.test(line)) console.log('This line is not plain:', name, '=>', line);
  add({ id: `d:${path}`, kind: 'doc', name, line: line || plain(src), sub, path, t: ms(text('log', '--follow', '--diff-filter=A', '--format=%cI', N.ref, '--', path).trim().split('\n').at(-1)) || ms(text('log', '-1', '--format=%cI', N.ref, '--', path).trim()) }); link(`d:${path}`, sub, 'this paper is about it', 3);
  for (const id of new Set(src.match(/\b[RC]-\d+\b/g) || [])) { const to = id[0] === 'C' ? same.get(id) : id; if (to && nodes.get(to)?.sub === sub) link(`d:${path}`, to, `this paper names this ${id[0] === 'C' ? 'idea' : 'decision'}`, 1.2); }
}

/* ── Work on the map: everything unfinished, and what finished in the last days ── */
for (const c of cards) {
  if (/^Request:/.test(c.title) && c.status !== 'running') continue;
  const s = life(c), end = s.at(-1); if (!end || end[1] === 'dropped' || (end[1] === 'done' && end[0] < now - (N.days || 5) * DAY)) continue;
  const sub = N.work?.[c.id]?.[1] || c.subs[0] || (c.role === 'researcher' ? N.papers : null); if (!sub || N.work?.[c.id]?.[0] === null) continue;
  add({ id: c.id, kind: 'task', name: N.work?.[c.id]?.[0] || N.short?.[c.id] || c.title, words: c.title, role: c.role, sub, t: end[0], state: end[1], life: s });
  link(c.id, sub, end[1] === 'done' ? 'this work was done here' : 'this work is here', 3);
  for (const o of c.subs.slice(1, 3)) if (o !== sub) link(c.id, o, end[1] === 'done' ? 'this work also touched it' : 'this work may touch it too', 1);
  for (const w of c.wants) link(c.id, same.get(w), 'this work is for this idea', 2.8);
  for (const r of c.cites) if (nodes.has(r)) link(c.id, r, 'this work mentions this decision', c.cites.size > 6 ? 0.8 : 1.4);
}

/* ── Pictures, chosen by hand. A picture made by a task belongs to that task's idea. ── */
const words = (o) => { for (const [id, x] of Object.entries(o || {})) { add({ id, kind: 'said', name: x.words, words: x.words, said: 1, sub: x.sub, t: x.t }); link(id, x.sub, 'you said this about it', 2); } };
const story2 = N.story ? await import('file:///' + resolve(dirname(namesFile), N.story).replace(/\\/g, '/')).then((m) => m.default) : null;
if (story2) words(story2.said);
for (const p of N.pics || []) {
  const { id, src, name, sub, t, task = /runs\/(\w{4})\//.exec(src)?.[1], big } = p, c = byId.get(task);
  add({ id, kind: 'pic', name, src, sub, t: t || ms(c?.updated), big, pic: 1 }); link(id, sub, 'a picture of it', 2);
  if (nodes.has(task)) link(id, task, 'this work made it', 3);
  for (const w of p.for || c?.wants || []) { const to = same.get(w); if (to) link(id, to, 'made for this idea', 2.6); }
  for (const r of p.rules || []) link(id, r, 'this decision is about it', 2.4);
}
for (const [a, b, why] of [...(story2?.links || []), ...(N.also || [])]) link(a, b, why, 2.9);

/* ── Keywords and plain sentences: "keys": { id: [keyword, plain sentence] }, "top": the ones that stand first ("q:R-12" for the words quoted in R-12), "heard": { decision: a keyword cut from its quote }. ── */
const bare = []; for (const n of nodes.values()) if (!n.main) {
  const [key, say] = N.keys?.[n.id] || []; if (say) { n.plain = say; if (JARGON.test(say)) console.log('This sentence is not plain:', n.name, '=>', say); } if (n.kind === 'pic' && !key) n.key = n.name;
  if (key && n.kind === 'said' && !n.words.toLowerCase().includes(key.toLowerCase())) console.log('Not the owner\'s own words, left out:', key); else if (key) n.key = key; else if (n.kind !== 'pic') bare.push(n.id);
}
if (bare.length) console.log(`${bare.length} things have no keyword yet:`, bare.slice(0, 12).join(', '));

const out = { name: N.name, now, sha: text('rev-parse', '--short', N.ref).trim(), left: N.left || '', top: N.top || [], heard: N.heard || {}, nodes: [...nodes.values()], links: [...links.values()] };
writeFileSync(outFile, JSON.stringify(out));
if (process.env.SUGGEST) writeFileSync(outFile + '.suggest.txt', Object.entries(suggest).map((x) => x.join(' ')).join('\n'));
const k = count(out.nodes.map((n) => n.kind)).map((x) => x.reverse().join(' ')); console.log(`${out.name}: ${k.join(', ')}; ${out.links.length} links. Things without a link: ${out.nodes.filter((n) => !out.links.some((l) => l.a === n.id || l.b === n.id)).length}`);
