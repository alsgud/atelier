// Which tests failed, read from what a check printed. Why: a held-up task said only "the check fails", and the last
// lines of `node --test` output are often a to-do test that didn't fail at all, so whoever picked it up had to run
// the whole suite again to learn what broke (31 Dec, xxau).
// Reads `node --test` output in both its forms: the ✖ one (spec) and the `not ok` one (TAP). To-do and skipped tests
// are left out, and so is a parent that failed only because a test inside it did. Any other command's output names
// nothing, and failedOr falls back to its last lines.

const base = f => String(f || '').split(/[\\/]/).pop();
const lines = output => String(output || '').replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/);

// [{ file, name }], in the order they were printed. file is '' where the output doesn't say.
export function failedTests(output) {
  const all = lines(output);
  // One form or the other: a failed test's own message can hold lines that look like the other one.
  const found = all.some(l => /^(TAP version \d+|# duration_ms [\d.]+)$/.test(l)) ? fromTap(all) : fromSpec(all);
  const seen = new Set();
  return found.filter(t => { const k = `${t.file}\n${t.name}`; return !seen.has(k) && seen.add(k); });
}

const SPEC = /^(\s*)✖ (.*?)(?: \([\d.]+ms\)( #.*)?)?$/;
function fromSpec(all) {
  // The list at the end has each failed test under its file, without the parents. With several runs in one output,
  // the last one is the one that stopped the check.
  const at = all.findLastIndex(l => /^✖ failing tests:$/.test(l));
  if (at >= 0) {
    return all.slice(at + 1).flatMap((l, i, rest) => {
      const file = rest[i - 1]?.match(/^test at (.+):\d+:\d+$/)?.[1], m = l.match(SPEC);
      return file && m && !m[3] && !/ # (TODO|SKIP)\b/i.test(m[2]) ? [{ file: base(file), name: m[2] }] : [];
    });
  }
  // Cut off before that list (a check that ran out of time): the ✖ lines themselves, which don't name their file.
  const out = [], opened = new Map(); // a parent's "▶ name" → how many had failed when it began
  for (const l of all) {
    const open = l.match(/^(\s*)▶ (.*)$/);
    if (open) { opened.set(open[1] + open[2], out.length); continue; }
    const m = l.match(/^(\s*)✖ (.*) \([\d.]+ms\)( #.*)?$/);
    if (!m || m[3]) continue;
    const before = opened.get(m[1] + m[2]);
    if (before === undefined || out.length === before) out.push({ file: '', name: m[2] });
  }
  return out;
}

function fromTap(all) {
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const m = all[i].match(/^(\s*)(not ok|ok) \d+(?: - (.*))?$/);
    if (!m) continue;
    // The details under a result can hold anything a test printed, so they are read as details, never as results.
    let file = '', parent = false;
    if (all[i + 1] === `${m[1]}  ---`) {
      for (i += 2; i < all.length && all[i] !== `${m[1]}  ...`; i++) {
        const d = all[i].slice(m[1].length);
        file ||= d.match(/^  location: '(.+):\d+:\d+'$/)?.[1] || '';
        parent ||= d === "  failureType: 'subtestsFailed'";
      }
    }
    if (m[2] === 'ok' || parent || /(^|[^\\])# (TODO|SKIP)\b/i.test(m[3] || '')) continue;
    out.push({ file: base(file), name: (m[3] || 'a test with no name').replace(/\\([#\\])/g, '$1') });
  }
  return out;
}

// "a.test.mjs: breaks", or just the file when the whole file failed to load.
const say = t => {
  const name = t.name.length > 90 ? `${t.name.slice(0, 89)}…` : t.name;
  return !t.file || base(t.name) === t.file ? base(name) : `${t.file}: ${name}`;
};

// One line naming the failed tests, or '' when the output names none. Several commands' outputs go in as a list, never
// joined: only the last closing list in one output is read, so joined, all but the last command would go unnamed.
export function failedLine(output, max = 3) {
  const key = t => `${t.file}\n${t.name}`;
  const all = [...new Map([output].flat().flatMap(failedTests).map(t => [key(t), t])).values()];
  return all.slice(0, max).map(say).join('; ') + (all.length > max ? `; and ${all.length - max} more` : '');
}

// The same, else the output's last `n` lines that say something.
export const failedOr = (output, n = 12) => failedLine(output, 20) || lines(output).filter(l => l.trim()).slice(-n).join('\n');
