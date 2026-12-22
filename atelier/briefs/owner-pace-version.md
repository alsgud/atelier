# The owner's version of the strict pace (for task fkns)

Copied by the lead on 23 Dec from the owner's uncommitted work. Only the new pieces. Main's own changes since then
win everywhere else: main pins Opus as the default (claudeDefault, defaultArgs), so keep main's; the stand-in is
claude-opus-5-6, not 5-5.

## lib/limits.mjs, in waitUntil (replaces the fixed SLACK = 8; the rest of the function is as on main)

```js
    // pace.slack: how many points of the week Atelier may run ahead of the even line (owner, 22 Dec: 1, so it pauses
    // almost as soon as it gets ahead). 8 when unset, as before.
    const WEEK = 7 * 24 * 3600, SLACK = Number.isFinite(Number(pace.slack)) ? Math.max(0, Number(pace.slack)) : 8;
```

## lib/limits.mjs, new, after waitUntil

```js
// What a lead's watch prints now, while Atelier may be holding for the plan. The owner, 22 Dec: when Atelier is ahead
// of its even share of the week, work pauses completely, leads included. Team news (a task done, failed, paced) would
// wake a lead to plan more work that can't start, so while held it waits, kept, and is printed once the hold lifts.
// The owner's own decisions always wake the lead at once, with whatever team news waited alongside.
//   owner, team: this round's lines; waiting: team lines held from earlier rounds; held: waitUntil() is non-zero.
// Returns { print, waiting }: the lines to print now (none means keep waiting) and the team lines still held.
export function watchGate({ owner = [], team = [], waiting = [], held = false }) {
  if (held && !owner.length) return { print: [], waiting: [...waiting, ...team] };
  const late = waiting.length && !held ? ['PLAN PACE · Atelier was holding work to stay on an even share of the week; it has caught up, so this news waited until now.'] : [];
  return { print: [...owner, ...late, ...waiting, ...team], waiting: [] };
}
```

## lib/models.mjs, new, before effective; and effective itself

```js
// Families no agent may run at all (config.blockedModels, e.g. ['fable']): anything asking for one runs its stand-in,
// as if its allowance were used up for good. The owner, 22 Dec: no Fable for agents, so the Fable week is left for
// the owner's own use. Unlike outUntil, nothing is written to model-limits.json, so removing the setting undoes it.
export function blocked(model) {
  const fam = familyOf(model), list = config().blockedModels;
  return !!fam && Array.isArray(list) && list.map(familyOf).includes(fam) && !!fallbackFor(fam);
}

export function effective(model, now = Date.now()) {
  if (model && blocked(model)) return fallbackFor(familyOf(model));
  if (!model || !outUntil(model, now)) return model;
  return fallbackFor(familyOf(model)) || model;
}
```

## bin/atelier.mjs, the lead's advisor

```js
return a && !models.outUntil(a) && !models.blocked(a) ? a : '';
```

## bin/atelier.mjs, watchCmd (main's watch has moved on, e.g. batching of team news: merge the idea, don't paste)

Before the loop:

```js
  // While Atelier holds for the plan pace, team news waits (limits.watchGate) and the kept place stays before it, so a
  // watch started later still gets it. The pace is read once a minute: with no 5-hour figure it scans transcripts.
  let waiting = [], heldMark = null, heldAt = 0, held = false;
  const isHeld = () => {
    if (Date.now() - heldAt > 60_000) { heldAt = Date.now(); try { held = !!limits.waitUntil(); } catch { held = false; } }
    return held;
  };
```

In the loop, from the read of new events:

```js
    const got = events.read({ afterOffset: offset });
    const before = offset;
    // Nothing new: carry on waiting, unless held news can go out because the hold has lifted.
    if (got.next <= offset && !(waiting.length && !isHeld())) continue;
    const ownerLines = [], teamLines = [];
    if (got.next > offset) {
      offset = got.next;
      for (const e of got.events) {
        if (!mine(e.id)) continue;
        if (e.type === 'approved' && !/by owner/.test(e.msg)) continue;
        if (OWNER.has(e.type)) ownerLines.push(`OWNER DECIDED · ${e.type} · ${e.id} · ${e.msg}`);
        else if (TEAM.has(e.type)) teamLines.push(`TEAM · ${e.type} · ${e.id} · ${e.msg}`);
      }
    }
    const gate = limits.watchGate({ owner: ownerLines, team: teamLines, waiting, held: isHeld() });
    if (gate.waiting.length && !waiting.length) heldMark = before;
    waiting = gate.waiting;
    if (!waiting.length) heldMark = null;
    const out = gate.print;
    if (out.length) console.log(out.join('\n'));
    fs.writeFileSync(mark, String(heldMark ?? offset));
```

## lib/view.mjs

CONFIG_KEYS gains 'blockedModels' (leave out 'defaultModel').

## test/plan-pause.test.mjs: what it checks

Throwaway ATELIER_HOME, ATELIER_NO_TICK=1, and ATELIER_CLAUDE_PROJECTS pointed at an empty folder so the owner's real
usage is never read. A helper writes limits.json for a week that started N days ago with X percent used.

- Day 1 of 7, 100% line, 18% used: slack unset runs; slack 1 holds until (18 - 1)% of the week from its start plus
  60 s; at 14% used nothing is held.
- watchGate: held team news isn't printed and adds up; an owner line prints at once, followed by what waited.
- When the hold lifts: a line starting PLAN PACE, then the news. Not held: team news prints as before.
- blockedModels ['fable']: blocked() is true, effective() and swapArgs() give claude-opus-5-6, Opus is untouched, a run
  naming no model gets Opus, no model-limits.json is written; with the setting gone Fable runs as asked.
