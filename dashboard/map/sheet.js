// Everything about one thing, opened large over the map, and the plain list that reaches all of them in words.
// A picture is opened by the dashboard's own full-screen viewer (onOpen), never by a second one here.
import { V, $, $$, el, svg, ICON, KIND, calm, clip, photo } from './base.js';
import { look, about, reason, replaced } from './things.js';
import { Story } from './story.js';
import { Area } from './area.js';
import { gather, leave, light, settle, unpeek, show, pressed } from './map.js';

const button = (cls, f, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; b.onclick = f; return b; };
function row(o, why) {
  const s = el('span', '', o.kind === 'said' ? `“${clip(o.n.words, 104)}”` : o.n.name); if (why) s.append(el('small', '', why));
  const b = el('button', 'to', o.kind === 'pic' ? photo(o) : el('i', '', svg(ICON[o.kind])), s); b.type = 'button'; b.dataset.id = o.id; return b;
}

/* A picture, full screen, with the others beside it. from: where it is on the page now, so it can grow from there. */
export function enlarge(o, from, list = look(o)) {
  unpeek(); const l = list.filter((p) => p.kind === 'pic');
  V.opts.onOpen?.({ list: l.map((p) => ({ id: p.id, title: p.n.name, src: p.n.large || p.n.small })), index: Math.max(0, l.indexOf(o)), from: from || null });
}

export function open(o, back) {
  if (!o) return; if (V.opened && !back) V.path.push(V.opened); if (!V.opened) V.path = []; V.opened = o; V.hover = null; unpeek();
  const { sheet } = V.ui, inner = $('.pm-sheet', sheet), n = o.n, pics = look(o), stage = el('div', 'stage'), side = el('div', 'side'), own = o.kind === 'said' || o.kind === 'idea' || n.said, lead = n.said || o.kind === 'said' ? `“${n.words}”` : o.kind === 'idea' ? n.words : n.plain || n.line || n.words || n.name;
  inner.textContent = ''; inner.scrollTop = 0; inner.setAttribute('aria-label', n.name);
  if (pics.length) {
    const few = pics.slice(0, 6), fig = el('figure'), cap = el('figcaption'), strip = el('div', 'more'); let shown = few[0];
    const put = (p) => { shown = p; const b = button('large', () => enlarge(p, b, few), photo(p, 1, p.n.name)); b.setAttribute('aria-label', `See ${p.n.name} full screen`); cap.textContent = p === o ? '' : p.n.name; const held = fig.contains(document.activeElement); fig.replaceChildren(b, cap); if (held) b.focus(); for (const x of $$('button', strip)) x.setAttribute('aria-current', x.dataset.id === p.id); };
    if (few.length > 1) for (const p of few) { const b = button('', () => put(p), photo(p, 0, p.n.name)); b.dataset.id = p.id; strip.append(b); }
    stage.append(fig); if (few.length > 1) stage.append(strip); put(few[0]); V.walkPics = (d) => put(few[(few.indexOf(shown) + d + few.length) % few.length]);
  } else { stage.append(el('blockquote', `${own ? '' : 'print'}${lead.length > 190 ? ' long' : ''}`, lead)); V.walkPics = null; }

  const h = el('h2', '', o.kind === 'said' ? 'Your words' : n.name), sub = V.P.by[o.sub]; h.tabIndex = -1;
  side.append(el('div', 'acts', V.path.length ? button('btn', () => open(V.path.pop(), 1), svg(ICON.back), 'Back') : button('btn', () => { close(); show(o); }, svg(ICON.whole), 'Show on the map'), button('btn', close, svg(ICON.x), 'Close')));
  side.append(el('p', 'kind', o.main ? 'Subject' : `${o.kind === 'said' ? 'About' : `${KIND[o.kind][0]} in`} ${sub.n.name}`), h); if (o.kind === 'said' && pics.length) side.append(el('p', 'hand quote', `“${n.words}”`)); // without a picture they fill the stage
  if (!o.main && o.kind !== 'piece') side.append(el('p', 'txt about', `${about(o)}.`));
  const inside = o.near.filter(([b]) => b.kind === 'piece' && b.sub === o.id).map(([b]) => b.n.name), texts = o.main ? [n.line, n.pieces?.length || inside.length ? `Inside: ${(n.pieces?.length ? n.pieces : inside).join(', ')}` : ''] : o.kind === 'rule' ? [n.plain || '', pics.length && n.said ? `“${n.words}”` : ''] : [o.kind !== 'said' && n.words && n.words !== n.name ? n.words : n.line || ''];
  for (const t of texts) if (t && !(t === lead && !pics.length)) side.append(el('p', 'txt', t));
  const r = replaced(o); if (r) side.append(el('p', 'txt', `Later ${r[1]} by: ${r[0].n.name}`));
  if (o.kind === 'rule' && n.line && n.line !== lead) { if (n.plain && n.line !== n.plain) side.append(el('details', '', el('summary', '', 'As it was written down'), el('p', 'txt', n.line))); else if (!n.plain) side.append(el('p', 'txt', n.line)); }
  if (V.opts.onTalk) side.append(button('main', () => V.opts.onTalk({ id: o.id, kind: o.kind, name: o.kind === 'said' ? clip(n.words, 90) : n.name, picture: pics[0] ? { id: pics[0].id, title: pics[0].n.name, src: pics[0].n.large || pics[0].n.small } : null }), 'Talk about this'));
  if (!o.main && o.kind !== 'piece') side.append(button('btn wide', () => { close(); show(o, 1); }, 'See how it came about'));
  const seen = {}; for (const [b, l] of o.near) if (b.id !== o.sub) (seen[b.kind] ??= []).push([b, l]);
  for (const k of ['said', 'idea', 'rule', 'task', 'pic', 'part', 'piece', 'doc']) if (seen[k]) {
    const l = seen[k], add = (x) => x.map(([b, y]) => row(b, reason(o, b, y))); side.append(el('h3', '', KIND[k][l.length > 1 ? 1 : 0]), ...add(l.slice(0, 5)));
    if (l.length > 5) { const m = button('btn', () => { const rest = add(l.slice(5)); m.replaceWith(...rest); rest[0].focus({ preventScroll: true }); }, `Show ${l.length - 5} more`); side.append(m); }
  }
  side.onclick = (e) => { const b = e.target.closest('.pm-to'); if (b) open(V.P.by[b.dataset.id]); };
  inner.append(stage, side); sheet.hidden = false; sheet.getBoundingClientRect(); sheet.classList.add('pm-in'); V.root.classList.add('pm-deep'); h.focus({ preventScroll: true });
}
export function close() {
  if (!V.opened) return; const o = V.opened, { sheet, box } = V.ui; V.opened = null; V.path = []; V.root.classList.remove('pm-deep'); sheet.classList.remove('pm-in'); setTimeout(() => { if (!V.opened) sheet.hidden = true; }, calm() ? 0 : 200);
  light(); settle(); if (!Area.refocus()) ($$('.pm-step', V.ui.story).find((b) => Story.now && b.dataset.id === o.id) || box).focus({ preventScroll: true });
}

/* ── The plain list: everything, in words ── */
export function lists(kind = V.listed) {
  const ks = $('.pm-kinds', V.ui.list), b = $('.pm-listed', V.ui.list), P = V.P; V.listed = kind; ks.textContent = ''; b.textContent = '';
  for (const k of ['idea', 'rule', 'said', 'pic', 'task', 'doc']) { const all = P.all.filter((o) => o.kind === k); if (!all.length) continue; const x = button('btn', () => { gather(KIND[k][1], all, 'k:' + k); lists(V.group ? k : null); $(`[data-key="k:${k}"]`, ks)?.focus({ preventScroll: true }); }, svg(ICON[k]), KIND[k][1]); x.dataset.key = 'k:' + k; ks.append(x); } pressed();
  const from = V.query ? V.hits : P.all; for (const s of P.subs) { const l = from.filter((o) => o.sub === s.id && o !== s && (!kind || o.kind === kind)).sort((a, c) => c.w8 - a.w8); if (!l.length && !(V.query ? V.hits.includes(s) : !kind)) continue; b.append(el('h3', '', s.n.name), ...(kind ? [] : [row(s)]), ...l.map((o) => row(o))); }
  if (!b.children.length) b.append(el('p', 'foot', 'Nothing here says that.'));
  const c = P.m.counts || {}, left = P.m.left || (c.unplaced ? `${c.unplaced} more ${c.unplaced > 1 ? 'things aren’t' : 'thing isn’t'} on this map, because nothing says which subject ${c.unplaced > 1 ? 'they belong' : 'it belongs'} to` : ''); if (left) b.append(el('p', 'foot', left.replace(/\.?$/, '.')));
}
export function openList() { if (Story.now) leave(); V.root.classList.add('pm-listing'); lists(null); V.ui.list.hidden = false; V.ui.list.scrollTop = 0; $('.pm-listx', V.ui.list).focus({ preventScroll: true }); }
export function shutList() { V.ui.list.hidden = true; V.root.classList.remove('pm-listing'); $('.pm-lst').focus({ preventScroll: true }); }
