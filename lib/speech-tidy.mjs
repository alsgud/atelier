// Tidy dictated text the way the speaker meant it: drop "um"s, stutters and repeats, and when they
// correct themselves ("at three, no wait, four") keep only the correction. Rules only, no model: it
// runs on every finished sentence, so it must be instant and free. Kept cautious: a phrase that is
// only sometimes a correction ("I mean", "actually") counts only next to "no" or "sorry".

const FILLERS = /,?(^|\s)(?:u+m+|u+h+m*|e+r+m+|e+r+|a+h+|h+m+|mm+)(?=$|[\s,.!?])[,]?/gi;

// A change of mind: what comes before the marker is replaced by what comes after.
const MARKERS = [
  'no wait', 'wait no', 'no no', 'no sorry', 'sorry no', 'sorry I mean', 'sorry I meant', 'no I mean', 'no I meant',
  'I mean no', 'actually no', 'no actually', 'or rather', 'scratch that', 'strike that', 'delete that', 'let me rephrase',
  'let me rephrase that', 'let me start again', 'let me start over', 'start again', 'correction',
].sort((a, b) => b.length - a.length);
const MARK = new RegExp(`[,.;!?]?\\s*\\b(${MARKERS.map(m => m.replace(/ /g, '[\\s,]+')).join('|')})\\b[,.;:!?]?\\s*`, 'i');
// These throw away the whole sentence before them rather than a few words.
const WHOLE = /^(scratch that|strike that|delete that|let me rephrase( that)?|let me start (again|over)|start again)$/i;

const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

function words(s) { return s.split(/\s+/).filter(Boolean); }

// "I I I think" → "I think"; "go to the go to the shop" → "go to the shop"; "th- the" → "the".
function dedupe(s) {
  let w = words(s);
  w = w.filter((x, i) => !(/^\p{L}{1,4}-$/u.test(x) && w[i + 1] && norm(w[i + 1]).startsWith(norm(x))));
  for (let n = 4; n >= 1; n--) {
    for (let i = 0; i + 2 * n <= w.length; i++) {
      const a = w.slice(i, i + n).map(norm).join(' '), b = w.slice(i + n, i + 2 * n).map(norm).join(' ');
      // A single short word said twice can be meant ("very very", "no no" is handled as a marker): only
      // repeats of a phrase, or of a word three times, or of "I"/"the"/"a"/"to"-style glue words.
      const glue = n === 1 && /^(i|the|a|an|to|and|of|in|it|is|we|we're|i'm|that|so|but|if|my|you|this)$/.test(a);
      const thrice = n === 1 && w[i + 2 * n] && norm(w[i + 2 * n]) === a;
      if (a && a === b && (n > 1 || glue || thrice)) {
        // keep the second copy (it carries the punctuation the speaker ended on)
        w.splice(i, n); i--;
      }
    }
  }
  return w.join(' ');
}

function correct(s) {
  for (let guard = 0; guard < 10; guard++) {
    const m = MARK.exec(s);
    if (!m) break;
    const before = s.slice(0, m.index).trimEnd(), after = s.slice(m.index + m[0].length).trimStart();
    const marker = m[1].replace(/[\s,]+/g, ' ');
    if (!before) { s = after; continue; }
    // Where the sentence being corrected starts.
    const cut = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '));
    const head = cut >= 0 ? before.slice(0, cut + 1) : '', clause = cut >= 0 ? before.slice(cut + 2) : before;
    if (WHOLE.test(marker) || !after) { s = [head, after].filter(Boolean).join(' '); continue; }
    // The correction replaces as many words as it has, up to the clause (or its last comma).
    const fix = words(after.split(/[.?!]/)[0]).length;
    const cw = words(clause);
    const comma = clause.lastIndexOf(', ');
    const keep = fix >= cw.length ? [] : cw.slice(0, cw.length - fix);
    let kept = keep.join(' ');
    if (comma >= 0 && words(clause.slice(comma + 2)).length <= fix) kept = clause.slice(0, comma);
    // When the correction repeats the start of the clause ("send it to John, sorry I mean send it to
    // Sarah"), the whole clause goes.
    const first = norm(words(after)[0] || '');
    if (first && cw.map(norm).indexOf(first) >= 0 && cw.map(norm).indexOf(first) < keep.length) kept = cw.slice(0, cw.map(norm).indexOf(first)).join(' ');
    s = [head, kept.replace(/[,;:]$/, ''), after].filter(Boolean).join(' ');
  }
  return s;
}

export function tidy(text) {
  let s = String(text || '').replace(FILLERS, '$1');
  s = s.replace(/\s+([,.!?])/g, '$1').replace(/([,.!?])\1+/g, '$1').replace(/^[\s,.]+/, '').replace(/\s{2,}/g, ' ').trim();
  s = correct(s);
  s = dedupe(s);
  s = s.replace(/\s+([,.!?])/g, '$1').replace(/,\s*,/g, ',').replace(/,([.!?])/g, '$1').replace(/^[,\s]+/, '').trim();
  if (s) s = s[0].toUpperCase() + s.slice(1);
  return s;
}
