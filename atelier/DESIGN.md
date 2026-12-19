# Design: Atelier dashboard

Direction B, "one at a time" (ruling R-1). This document covers the production-grade foundation (the
visual system and components) and the **Inbox**. The other screens come in the next task.

Open `atelier/design/index.html` first. Source of truth is HTML:

| File | What it is |
|---|---|
| `design/tokens.css` | Every raw value: colour roles (light, dark), type, spacing, sizes, radii, elevation, motion, reduced motion |
| `design/components.css` | Every component class, built only from tokens. Frontend lifts these as they are |
| `design/icons.js` | The icon set (24 px grid, 1.6 px stroke), injected as an inline sprite |
| `design/components.html` | The component sheet: every component in every state, light and dark (`?theme=dark`) |
| `design/screens/inbox.html` | The Inbox, desktop, tablet and phone, every state (switcher in the corner; query below) |
| `design/screens/img/` | Real images: renders of replay's and dodge's own design screens, used as the work shown in items |
| `design/references/` | The references board's screenshots |
| `design/review/` | Critique rounds (before/after) and the final render matrix |
| `design/direction-a/`, `direction-b/`, `shots/`, `directions.md`, `inventory.md` | D1, kept for the record. `inventory.md` is still the R1 checklist |

Inbox query parameters (mockup only): `theme=light|dark`, `open=finding|budget|design|question|proof|outcome|plan`,
`state=zero|loading|error`, `dock=sending|failed|sent|invalid`, `toast=1`, `fail=1` (the next send fails), `shot` (hides the switcher).

## Framing

- **Who**: one owner, technical, running several agent teams. Uses it on a desktop monitor while working, and on the phone away from it.
- **The moment that matters**: a minute between other things. In one glance: does anything need me? If yes, see the thing itself and decide in one or two taps. If no, a calm line, and leave.
- **The second moment**: a short session clearing the queue, one decision after another, keyboard on desktop, thumb on phone.
- **What success feels like**: like closing Linear's inbox at zero. Nothing shouts unless it needs you; every number agrees; you never open a file to know what you're deciding.
- **What D1-B got wrong, and what fixes it here**: grey skeleton previews → real screenshots in a hero frame; one big heading and nothing else → a type scale with a display serif for the one title that matters; no identity → warm neutrals, the studio-grid mark, ink actions, lilac only for work; a flat text queue → grouped queue items with kind glyphs, red dot, age and a neutral selected state; cut-off spend → spend and plan in the sidebar foot, where they always fit; pill tabs → a sidebar, underline tabs on tablet, a conventional tab bar on phone; an orphaned "Later" → removed (the pager and J/K move on); a card floating on grey → the item sits on the app panel, and the dock is the only lifted surface; no states → every state below.

## References

Mobbin needs a paid plan, which would spend money (see Open questions), so references come from each product's own public pages and docs, captured headless into `design/references/`.

| Product | Screens | Take | Avoid |
|---|---|---|---|
| **Linear** inbox and triage (`linear-inbox.png`, `linear-inbox-2.png`, `linear-triage.png`) | Inbox list, priority split, triage queue | Two-line rows: a bold title, a quiet meta line, age right-aligned in a fixed column. A priority split ("Priority 4 / Other 12") → our **Needs you now / When you have a minute** groups. Inset app panel on a darker canvas. Keyboard-first: J/K | Avatars on every row (we have one user; kind glyphs instead). Pill-shaped filter tabs, which the owner dislikes. IDs up front ("DRV-9967"): R3 hides them behind Details |
| **Vercel Geist** (`vercel-geist-colors.png`, `vercel-geist-status.png`, `vercel-geist-type.png`) | Colour scales, status dot, type scale | Status as a small dot plus a plain word (Queued / Building / Error / Ready): our dot system. Neutral-first palette where colour is reserved for state. A named type scale engineers can use as classes. Ink-black primary buttons | Geist's blue as the accent (ours is lilac, and only for "working"). Ten colour scales: we need roles, not ramps |
| **GitHub** pull request (`github-pr.png`) | PR header and side panel | A state word beside the title, author and age in one meta line. The quiet side column of facts beside the main content: our queue column | The density of labels, chips and counts in the sidebar; code blocks up front |
| **Cursor** agent window (`cursor-agent-review.png`) | Agent session with summary, recording, diff | Proof shown as the thing itself: a recording thumbnail with a play affordance, then a plain summary. Review and Commit actions pinned at the bottom of the agent's pane: our sticky dock | The three-pane density and the diff as the default view; the owner reads outcomes, not diffs |
| **Devin** (`devin-session.png`, `devin-home.png`) | Session list, ask, session view | A left list of recent sessions with a title and a relative time, nothing else. A calm, centred empty prompt: the tone of our inbox zero | "Thinking process (21 tools used)" style logs as primary content |
| **Superhuman** (`superhuman.png`) | Split inbox | Text tabs with counts, no pills ("Important 12 · Calendar 13"), and the promise of zero as the goal | The marketing gradient and glass; any decoration behind content |

### D3 references: the other screens

Studied before any D3 wireframe (ruling R-2: no paid Mobbin). Captured headless with `runs/w9ew/tools/refs.mjs` from public pages, then the product screenshots those pages embed fetched whole (`runs/w9ew/tools/fetch.mjs`). **Mobbin's free sweep**: the public explore pages load (`mobbin-free-explore.png`), and category pages ("settings", "activity feed", "dashboard") show one free screen each; those were off-category (a Waze dialog, a Figma library toggle list) and only the toggle-list's row anatomy (`mobbin-free-toggle-list.webp`) was worth keeping. Everything else below comes from the products' own pages.

| Product | Screen | Take | Avoid | Used on |
|---|---|---|---|---|
| **Linear** project page (`linear-project-page.png`) | Project header, properties, resources, latest update | A short header block: name, one line, then a single "Properties" line (state, lead, dates) before any content. The **Latest update** card with a state word ("On track") and age: our **Now** panel | Rows of coloured label chips and avatars ("Labels", "Resources" as chips); too many pills for R4 | Project page |
| **Linear** project update (`linear-project-update.png`) | Initiative overview with "Latest update" | Large title, quiet meta, one block that tells you how it's going in sentences. Tabs as plain text at the top (Overview · Projects) | Avatar + username on every line | Project page, Office floors |
| **Linear** preferences (`linear-settings.png`) | Settings | **Setting row**: label 14/500 + one plain help line on the left, a plain dropdown right-aligned; rows grouped under a section heading in one bordered group. Exactly R22's "plain labels and plain dropdowns" | Toggle switches in accent colour (ours are checkboxes: lilac means working); the gradient frame | Settings, New project |
| **Devin** session progress (`devin-progress-steps.png`, plus `devin-session.png` from D2) | Agent's plan with step counter | **Named plan steps with a counter**: "3 / 7 Add React Router…", done steps ticked, the current one marked. That is "progress that means something" (R17), replacing "iteration 0 of 6". "Devin is awaiting instructions" as a plain state line | The raw shell and command history as primary content: in our Details only | Task page, Office desks |
| **Cursor** agents (`cursor-agents-list.png`, plus `cursor-agent-review.png` from D2) | Agent list + one agent's summary with recording | Left list of agents grouped by project, each one line with a small state mark; in the agent pane: the request, the latest steps as quiet lines, the **processed screen recording** with a play button, then a plain **Summary**. Proof first, diff second | The diff as the default view; three panes at once | Task page (shown working), Office |
| **Vercel** deployments (`vercel-deploy-status.png`, plus `vercel-geist-status.png` from D2) | Deployment list and status filter | **Status as dot + word** (Ready / Error / Building / Queued / Canceled), and a status filter as a plain dropdown with a check per option. List rows: one line, age right-aligned | Vercel's five status colours: ours are three (lilac, red, green) and neutral | Projects list, Activity, task rows |

**What D3 takes overall**: header → one "how it's going" block → tabs, as Linear does; named steps, as Devin does; proof as pictures before text, as Cursor does; dot + word status, as Vercel does; setting rows, as Linear's preferences. All on D2's tokens.

## Flows

1. **Glance (desktop)**: open → sidebar shows Inbox `7` in red (some need you now) → page head says "7 waiting · 2 need you now" → the top item is already open. If the count is grey, nothing is urgent; if it is absent, inbox zero.
2. **Decide one item**: read the eyebrow (kind · project · age), the title, one sentence, see the work (pictures, question, finding) → act in the dock (primary, secondary, optional note) → the dock shows **Sending…** → **sent** (green wash, what happens next; no Undo here, see the toast) → the queue row turns green, collapses out → the next item opens, focus moves to its title, a toast says "Done. Next: …" with Undo (6 s). The toast is the one place for Undo: the sent dock is only on screen for about a second, too short to be a usable target. A secondary action (Reject, Skip, No, Retire) gets its own sent line, toast and ledger line; the busy label sits on the button you pressed.
3. **Clear a session**: J/K or the pager move through items without deciding (this replaces "Later"; nothing is sent). Clicking any queue row opens it. Ctrl+Enter sends from the note field.
4. **Decide on the phone**: Inbox tab (red badge with the count) → the top item fills the screen, dock under the thumb, sticky `--size-tabbar` + safe area + `--space-2` above the bottom of the viewport, so it is always above the tab bar and on top (hit-tested), 44 px buttons → after a decision the next item opens at the top of the page → "Also waiting" is the queue below the item.
5. **First run / zero**: "All caught up · Nothing needs you." with who is working and what you decided today. Nothing red anywhere (R8). Reached by deciding, every number agrees: project counts come from the items still waiting (so they disappear), the ledger lists what you just decided on top of earlier decisions, and the spend line only mentions a limit while a budget item is still waiting. One spend figure per screen (sidebar on desktop, top bar below 1280).
6. **Errors and recovery**:
   - Validation: approving a design or rejecting proof with an empty note → the field turns red with one plain line ("Say what's wrong so the team can fix it."), focus goes to the field. Nothing is sent.
   - Send fails → dock shows "Couldn't reach Atelier. Nothing was sent." in red; the primary becomes **Try again**; your words stay in the field.
   - Undo (toast, 6 s) → the item comes back where it was, open and undecided; its ledger line is removed.
   - The Inbox itself fails to load → banner "The Inbox didn't load. Trying again in 15 s." with **Try now**, and a calm line that agents keep working. Counts in the chrome are hidden until data arrives (never show stale numbers as fact).
   - Live refresh (R7) never replaces the open item, the note being typed or the scroll position; new items join the queue quietly.

## Directions

D1 rendered two directions (`design/directions.md`); the owner chose **B** at the design gate (ruling R-1). D2 does not reopen that choice: it is B built properly, with D1's recommendation from A kept where it helps (the work shown large, the dock pinned on the phone).

## Visual system

All values live in `design/tokens.css`; never write a raw colour or size in a screen.

**Identity.** Warm neutrals (paper, not blue-grey), ink-black actions, one display serif for the single title that matters, and the mark: a 2×2 studio grid with one lilac cell, "the team at work". Colour is never decoration. *Why the serif*: it gives Atelier a voice without spending colour, and it marks the one thing to read first. *Reversible*: change `--font-display` to `--font-sans`.

**Colour roles** (light / dark):

| Role | Token | Light | Dark | Use |
|---|---|---|---|---|
| Canvas | `--bg` | `#f5f4f1` | `#0f0f0e` | Behind the app panel; sidebar |
| Surface | `--surface` | `#ffffff` | `#181816` | App panel, dock, frames |
| Sunken | `--surface-sunken` | `#f0eee9` | `#141412` | Quotes, image wells, code |
| Hover / selected | `--surface-hover` / `--surface-selected` | `#ebe9e4` / `#e5e2dc` | `#22211f` / `#2a2927` | Row hover; the open queue item and current nav (neutral on purpose: lilac means working) |
| Hairline / field | `--border` / `--border-field` | `#e3e0da` / `#8a857c` | `#2a2927` / `#6f6a63` | Dividers / text-field and radio borders (3:1) |
| Text 1/2/3 | `--text`, `--text-2`, `--text-3` | `#1c1b19`, `#5d5953`, `#67625a` | `#edebe7`, `#aaa59d`, `#9a958c` | Content / secondary / meta and placeholders |
| Ink | `--ink` | `#1c1b19` | `#edebe7` | Primary button (with `--text-on-ink`) |
| Active (lilac) | `--active` | `#6447cc` | `#b19cff` | Working, live, focus ring. Washes: `--active-soft`, `--active-track` |
| Needs (red) | `--needs` | `#b0291a` | `#ff8170` | Needs you now, wrong, error. Wash: `--needs-soft` |
| Done (green) | `--done` | `#176a40` | `#5ccf91` | Done, decided, sent. Wash: `--done-soft` |
| Inverse | `--surface-inverse` | `#1c1b19` | `#f1efeb` | Toasts (with `--toast-done`, `--toast-needs`) |

**Type** (system fonts only: Segoe UI Variable / SF Pro; display serif Sitka / New York / Georgia; nothing loads from the internet):

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `--text-2xl` | 40 / 46 serif | 400 | Inbox zero line (phone: `--text-xl`) |
| `--text-xl` | 30 / 36 serif | 400 | Title of the item in focus (phone: `--text-xl-phone` 24 / 30), max 24ch, balanced |
| `--text-lg` | 20 / 28 | 600 | Section headings on wide pages (next screens) |
| `--text-md` | 16 / 24 | 400 | Reading text in the item (`.lede`, quotes), max `--measure` 62ch |
| `--text-base` | 14 / 20 | 400–500 | UI default: queue titles (500), buttons (500), fields |
| `--text-sm` | 13 / 18 | 400–500 | Meta lines, nav labels, captions under frames |
| `--text-xs` | 12 / 16 | 500 | Group headings, ages, keyboard hints |

Numbers use tabular figures (`.num`, `font-variant-numeric`). Display tracking `--tracking-display` −0.015em.

**Spacing**: 4 px base, `--space-0-5` 2 · `-1` 4 · `-1-5` 6 · `-2` 8 · `-2-5` 10 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-8` 32 · `-10` 40 · `-12` 48 · `-16` 64.

**Grid and sizes**: sidebar `--size-sidebar` 240; queue column `--size-queue` 344 (300 on tablet); focus content max `--size-focus-max` 760 with `--space-12` side padding; top bar and page head `--size-topbar` 52; phone tab bar `--size-tabbar` 56; controls `--size-control` 36 (desktop), `--size-control-lg` 44 (phone, every tap target), `--size-control-sm` 28 (desktop pager only); glyph tile `--size-glyph-box` 28; dot `--size-dot` 8; icons 16 / 20.

**Radii**: `--radius-xs` 4 (kbd) · `-sm` 6 (buttons, fields, rows) · `-md` 10 (frames, quotes, toasts) · `-lg` 14 (app panel, dock) · `-full` (dots, tracks).

**Elevation**: flat with hairlines everywhere, except `--shadow-1` (app panel, frames, secondary buttons), `--shadow-2` (the dock, frame hover), `--shadow-3` (toasts). *Why*: only the thing you act on lifts.

## Components

Every component is on `design/components.html` in every state, light and dark. Class names are in `components.css`.

| Component | Classes | Spec |
|---|---|---|
| Brand | `.brand`, `.mark` | Mark 18×18, 2×2 cells with 2 px gap, cell 2 = `--active`; wordmark 14/600 |
| Status dot | `.dot`, `.dot-needs`, `.dot-done`, `.dot-active.is-live` | 8 px; live dot pulses a ring every `--dur-pulse` (off with reduced motion); always paired with words or an `aria-label` |
| Buttons | `.btn` + `.btn-primary` / `.btn-secondary` / `.btn-ghost` / `.btn-danger`, `.btn-lg`, `.btn-icon`, `.btn-sm` | Height 36 (44 `lg`), padding 0 16 (`--space-4`), radius 6, 14/500. One primary per dock. Danger only behind a confirm (stop the lead) |
| Text field | `.field`, `.field-label`, `.input`, `.field-help`, `.field-error` | Border `--border-field`, radius 6, padding 8 12; textarea grows with content (`field-sizing: content`), in the dock min 36 (44 phone), max 160 |
| Choices | `.choices`, `.choice` | Radio rows, 44 tall, for an agent's suggested answers. Not pills |
| Sidebar nav | `.sidebar`, `.nav`, `.nav-item`, `.count`, `.nav-label`, `.sidebar-foot` | Items 32 tall, radius 6, icon 16 + label 14/500; current = `--surface-selected`; Inbox count red (`.is-needs`) only when something needs you now |
| Meter | `.meter`, `.meter-track`, `.is-full` | 4 px track; neutral fill, red only when the limit is reached |
| Top bar + tabs | `.topbar`, `.tabs`, `.tab` | Tablet: 52 tall, underline tabs (2 px `--text` bar), plan and spend at the right |
| Phone tab bar | `.tabbar`, `.badge-n` | 4 tabs, 56 tall + safe area, icon 22 + label 11/500; Inbox badge red when something needs you now, grey otherwise |
| Queue item | `.qitem`, `.qitem-glyph`, `.qitem-title`, `.qitem-meta`, `.qitem-side`, `.qitem-age`, `.is-done`, `.is-leaving`, `.is-skeleton` | Grid 28 / 1fr / auto, gap 12, padding 10 12, radius 6. Title 14/500 two lines max; meta 13 `--text-2` "project · kind"; age 12 `--text-3` right; red dot before the age only for needs-you-now |
| Queue group | `.queue-group`, `.queue-head` | 12/500 heading with count; "Needs you now" count in red |
| Working now | `.agent`, `.agent-progress`, `.track` | Live lilac dot, plain phrase, meta, a full-width 3 px lilac track (every bar ends on one edge) with the real figure under it ("1,240 of 1,800 clips") |
| Item parts | `.pager`, `.eyebrow`, `.title-display`, `.lede`, `.details`, `.quote`, `.facts`, `.section-label`, `.kbd` | See Screens |
| Preview frame | `.frames`, `.frames.is-hero`, `.frame`, `.frame-img`, `.frame-cap`, `.is-phone`, `.frame-more`, `.is-loading`, `.is-broken`, `.play` | Real screenshots from the view port, 16:10, radius 10, hairline + `--shadow-1`. Hero layout: first picture full width, the rest in a 3-up strip; phone shots sit whole (`contain`) in the strip. Caption 13: name left, "Open ↗" right. Recording pill bottom-left |
| Decision dock | `.dock`, `.dock-row`, `.dock-msg`, `.dock-hint`, `.is-sent` | Padding 12, radius 14, `--shadow-2`; sticky 20 px above the viewport bottom (8 on phone); note field on top, then primary, secondary, ghost, and a hint or message at the right |
| Toast | `.toasts`, `.toast`, `.toast-success`, `.toast-error`, `.toast-action` | Inverse surface, min 44 tall, radius 10, max 440 wide; 6 s, with Undo or Retry. Never covers a dock button or a tab: with a dock on screen it is centred on the dock, as wide as it (max 440), `--space-2` above its top edge (below it if there's no room above, under the top bar). No dock: `--space-6` from the bottom, on the phone `--size-tabbar` + safe area + `--space-2`. Closes on Escape and when you act on the next item. Phone: Undo is 44 tall (`--size-control-lg`) |
| Banner | `.banner` | Red wash, icon, one sentence, one action |
| Empty | `.empty`, `.empty-title`, `.empty-mark`, `.ledger`, `.ledger-row` | Serif line + one sentence; ledger of today's decisions with green ticks |
| Shell | `.shell`, `.shell-side`, `.shell-top`, `.shell-main`, `.shell-tabs`, `.page-head`, `.inbox`, `.focus`, `.queue`, `.skip` | See Responsive |

### D3 additions

Added to `components.css` (section "D3 components") and shown in every state on `components.html#d3`, light and dark, before any D3 hi-fi screen. Each exists because a D3 screen needed something the Inbox didn't; none changes a D2 component, so the Inbox is untouched.

| Component | Classes | Spec | Why it was added |
|---|---|---|---|
| State word | `.state` + `.is-active` / `.is-needs` / `.is-done` / `.is-off`, `.ago` | 8 px dot + 13/500 word, gap 6; optional "· 1 min ago" in `--text-3` | Every desk, task and project needs a status; writing it one way everywhere (Vercel's dot + word) keeps colour a signal and never colour alone (AC-13) |
| Desk + scene | `.desk`, `.desk-scene`, `.desk-who`, `.desk-what`, `.desk-meta`, `.desk.is-needs` / `.is-off` / `.is-row` / `.is-skeleton`, `.scene` (drawn by `design/scenes.js`) | Card radius 10, hairline, padding 8 8 12; scene 160:76 on `--surface-sunken`, radius 6; grid min 208 per desk. Phone `.is-row`: 72 px scene left. States: working, reviewing, auditing, needs, stuck, duty, idle, off; hover `--shadow-2` | R12 asks to keep the Office playful. The scene is the old Office's drawing redrawn on tokens: a neutral figure, lilac shirt and screen only when working, a red sign only when it needs you or looks stuck. Typing and the bubble's float stop under reduced motion |
| Floor | `.floor`, `.floor-head`, `.figs`, `.desks`, `.desks.is-quiet`, `.quiet-floor` | Head 20/600 project name + 13 figures (P2 lilac, P1 red only when the project holds a need-you-now item, P3 red only at its limit); quiet floor one 44 px row. `.desks.is-quiet`: grid min 280, `.desk.is-row` on `--surface-sunken` with no border, hover border `--border-strong` on `--surface` | One floor per project, busiest first; quiet projects fold to one line (inventory: Office). `.is-quiet` added in the Office's critique r1: agents on duty, idle or waiting are rows under the busy desks, so working, stuck and needs-you desks carry the weight |
| Plan steps | `.steps`, `.steps-head`, `.steps-track` (+ `.is-stuck`, `.is-complete`), `.steplist`, `.step.is-done` / `.is-now` / `.is-stuck`, `.when`, `.sub` | Segmented 4 px track, 3 px gaps, one segment per step, current segment filled to `--value`; list rows 20 px marker + 14/20 text + 12 time | R17: progress that means something. The agent's own named steps (Devin) replace "iteration 0 of 6"; rounds move to the facts as a budget |
| Callout | `.callout` (+ `.is-needs`, `.is-done`), `.callout-title`, `.callout-body`, `.callout-actions` | Radius 10, padding 16, icon 20 at left; red wash only when it needs you | The stuck signal (R17) needs its reason and the two ways out in one place; also "lead is off" (sunken) and "finished" (green) |
| List row | `.rows`, `.lrow`, `.lrow-title`, `.lrow-side`, `.lrow-meta`, `.lrow-bar`, `.lrow-actions`, `.lrow.is-quiet` / `.is-event` / `.is-skeleton`, `.ev`, `.day-head` | Padding 12, hairline between rows, hover `--surface-hover`; title 14/500, side 13 tabular, meta 13 `--text-2`; 3 px lilac bar max 320; activity rows 52 px time column | Tasks, projects, outcomes and activity are lists, not card grids (AC-7 calm). Activity colours the event word, not the row |
| Section + properties | `.sec`, `.sec-head`, `.aside`, `.sec.is-ruled`, `.props`, `.props .note`, `.props dd.is-needs` | Head 14/600; props label `--text-2` left, value right tabular, row gap 10; note 12 `--text-3` | Linear's project sidebar: money and plan as label · value so they read like the sidebar foot (AC-4) |
| Phases | `.phases li.is-done` / `.is-now` | 5 equal 4 px bars, label 12 under each; current lilac | Inventory: project phase steps (brief → build) |
| Page tabs | `.ptabs` (+ D2 `.tab`, `.count`) | Underline tabs, gap 20, 36 tall (44 phone), scroll sideways inside the strip on the phone, never the page | Project sections (R15); reuses D2's tab so the underline is the same |
| Breadcrumb / back | `.crumbs`, `.sep`, `[aria-current]` | 13, links `--text-2`, current `--text` 500; 44 tall on the phone | Task → project → Projects; phone shows only "‹ replay" |
| Setting row | `.settings`, `.setting`, `.setting-label`, `.setting-help`, `.setting-control`, `.setting-msg.is-saving` / `.is-error` | Label 14/500 + help 13 `--text-2` left, control right; 16 px padding, hairline between; phone stacks, control full width | R22, Linear preferences. Each row saves on its own (no Save button); failure says what it still is |
| Dropdown | `.select` | Native select, 36 tall (44 phone), min 160, border `--border-field`, chevron 16 | R22 "plain dropdowns"; native keeps the phone's own picker. Chevron is an inline SVG at `#807a71`, a mid grey readable on both themes (the only colour outside tokens.css; data URLs can't read a variable) |
| Money field | `.money` | "$" inside at 12 px, number right-aligned tabular, 120 wide | Budgets are typed, and "$" in the box stops "40" reading as a count |
| Checkbox | `.check`, `.checks` | 18 px square, ink when on (not lilac), 1.5 px `--border-field` | Settings use checkboxes, not switches: a lilac switch would read as working (DECISIONS) |
| Menu | `.menu`, `.menu-item` (+ `.is-danger`, `:disabled`), `.menu-sep` | Min 220, padding 4, radius 10, `--shadow-3`; items 32 (44 phone) | The ⋯ menu on a project or task holds rare actions (restart, GitHub, run audit, stop) |
| Confirm dialog | `.scrim`, `.dialog`, `.dialog-actions` | Max 440, padding 24 (20 phone), radius 14, `--shadow-3`; title 20/600, one sentence on what happens; safe button left, danger right; phone buttons 44 and full width | Anything hard to undo (stop the lead, cancel a task) asks once. States: open, working ("Stopping…"), failed ("Couldn't reach Atelier. The lead is still on.") |
| Small empty | `.empty-sm` | 14/600 line + one sentence + one button | Empty sections inside a page ("No tasks yet"), quieter than inbox zero |
| Project row (group B) | `.lrow.is-project`, `.lrow-say`, `.lrow-meta .is-needs` | `.lrow` with 16 px block padding, row gap 4; `.lrow-say` 14/20 `--text` up to `--measure`, between the name and the grey facts line | Projects list: the one plain sentence is the row's point (R3), so it reads in body text, not grey |
| Page-head control (group B) | `.page-head-end` (`.btn` or `.select`) | Right end of the 52 px page head; select 28 tall 13 px on desktop, 44 / 14 px on the phone | Projects' "New project" and Activity's project filter: one control, where Linear puts it |
| Form column (group B) | `.form`, `.form-actions`, `.check-text` (+ `small`) | One column max 560, gap 24 between `.field`s; inputs and selects full width (44 phone); checkbox with a 13 px second line; actions gap 8, full width on the phone | New project and Sign in. D2 had `.field` but no form layout |
| Plan meters, sign-in page (group B) | `.meters`, `.signin` | Two D2 `.meter`s side by side, gap 24 (stacked < 768). `.signin`: no chrome, form max 400 at 12vh from the top | Settings › Your Claude plan; the sign-in page, which had no design |

New icons in `icons.js`: `more`, `stop`, `clock`, `branch`, `folder`, `doc` (same 24 grid, 1.6 stroke).

Layout modifiers added with the project page (no new visual parts, only placement; all in `components.css` › Page layouts):
- `.detail.is-overview`: the overview has no actions row, so its properties column (Milestone, Money, Your Claude plan) starts at the top at ≥ 1024 and falls under Now below 1024. *Why*: on the phone "what needs me" comes before figures.
- `.d-actions.is-compact`: the project header's lead button sits right, at its own width (secondary), and moves into the ⋯ menu on the phone. *Why*: Restart lead is rare and slightly risky; a 300 px button made it look like the page's main job. A primary "Start the lead" (lead off) still shows on the phone.
- `.page-col`: a project tab's single column is exactly as wide as the overview's main column, so the text doesn't jump when you switch tabs.
- Phone hit areas for small text links (`.sec-head .aside a`, `.eyebrow a`, `.details-body > a.link`): 14 px padding with a matching negative margin, so they're 44+ px tall without moving the line.

## Screens

- **Inbox**: `design/screens/inbox.html`. Specified here and below.
  - Page head (52): "Inbox" 14/600 · summary 13 "7 waiting · **2 need you now**" (red part only when > 0) · pager at the right "3 of 7 ‹ ›  J K to move".
  - Focus column, top to bottom with `--space-6` between blocks: eyebrow 13 ("● Needs you now" in red when so · glyph + kind 500 · project · age); title in display serif; one `.lede` sentence; the thing itself (hero frames, quote, facts, choices, meter); Details (closed) for anything technical; links (Open all screens, Read the design notes, Run log); the dock.
  - Queue column: Needs you now, When you have a minute, Working now. On inbox zero: You decided today (spend stays in the sidebar or top bar, never twice).
  - Item kinds and their docks (all from `inventory.md`): finding (Yes, fix it / No, it's fine + optional note); budget (Raise today to $60 / Budget settings; "Or do nothing: work resumes at midnight"); design gate (your words required / Approve design / Skip this phase); question (suggested answers + own answer / Send answer / Open the task); owner judgement with proof (Accept / Reject, note required to reject); outcome (Approve / Retire it); task plan (Approve plan / Read the brief). Charter, screen-use, push-failure and earned-trust items use the same parts: eyebrow, title, one sentence, the thing, the dock.
- **Task page** (D3): `design/screens/task.html`, states `?state=working|stuck|needs|plan|queued|paused|failed|done|loading|error`, `?dialog=stop`, `?history=open`. Mockup chrome and the one figure set live in `screens/shell.js`.
  - Page head (52): breadcrumb "Projects / replay / Building the trim editor" (phone: "‹ replay"), ⋯ menu at the right.
  - `.detail` grid: main column (fluid) | properties column `--size-aside` 300, gap `--space-12`. DOM order is the phone's reading order: head → Progress → Shown working → actions → Spend + About → History + Technical details (both closed). From 1024 up, actions sit at the top of the right column and the properties under them.
  - Head: eyebrow = state word with time since the last step ("● Working · last step 1 min ago") · role · project; task title in the display serif (the one thing that matters on this screen); one `.lede` "Now: …" sentence in plain words. Stuck adds a red callout with the reason; needs-you puts the question, suggested answers and an answer dock right here; paused and failed add a callout saying why.
  - Progress: `.steps` with the agent's named steps, "Step 4 of 6 · Snap cuts to frames · about 25 min left". Rounds are a budget in About ("3 of up to 6"), never progress.
  - Shown working: real pictures from the view port in the D2 hero frame layout, recording pill, run log link with its result. Empty: "Nothing yet. It shows its work when its check passes."
  - Actions by state (R20): working Give it more rounds · Stop…; stuck Restart this round · Stop…; needs Send answer (+ Stop…); plan Approve plan · Read the brief · Cancel the task…; queued Cancel the task…; paused Resume · Cancel…; failed Retry · Cancel…; done Open the pull request · See it in the Inbox. Stop and Cancel confirm in a dialog.
- **Office** (D3): `design/screens/office.html`, states `?state=calm|empty|loading|error`.
  - Page head (52): "Office" + summary "3 working · **2 need you now** · Spent today $52.60" (F3, F2 red, F4). Under it one `.lede` sentence naming what needs an eye: the stuck agent first, then a project at its budget. Calm: "Nobody needs you. **3 working**, …".
  - One `.floor` per project, ordered by P2 (busiest first). Floor head: project name (link to the project page) + "2 working" (P2, lilac) · "4 waiting on you" (P1, red when > 0) · "Today $40.00 of $40" (P3, red only at its limit).
  - Desks in a floor: needs you and looks stuck first, then working, as full `.desk` cards (scene, role + state word, plain phrase, time since the last step, progress that means something). On duty, idle and waiting agents follow as `.desks.is-quiet` rows. A project with nobody working and no desks to show is one `.quiet-floor` line (dodge: "lead off · nobody working · 2 waiting on you · $2.80 of $20 ›").
  - Desk targets: needs you → the Inbox item; working / stuck → the task page; auditor → project Audits; waiting reviewer → project Tasks; an idle desk with nothing to open is a `div`, not a link.
  - Phone (< 768): full desks become `.is-row` (72 px scene); the quiet desks fold into one closed `.details` "Reviewer, Auditor, Product designer · not working". Tablet: 3 desks across, quiet rows 2 across. Desktop: up to 5 desks across.
  - Empty: `.empty` "The Office is empty." + one sentence + New project, and one dashed empty desk (240 px) as the picture. Loading: skeleton floors and desks, chrome counts hidden. Error: the Inbox's banner + "The team keeps working while the page is away".
  - Red rule (changed in group B round 1): a floor's "N waiting on you" is red only when that project holds one of F2's "need you now" items (the server's urgency flag, as on the Inbox); otherwise `--text-2`. With red on every floor it stopped meaning anything.
- Wireframes for every D3 screen are in `design/wireframes/` (structure only, rendered in `review/d3-wireframes/`); the hi-fi screens below follow them.
- **Projects list** (D3): `design/screens/projects.html`, states `?state=calm|empty|loading|error`.
  - Page head: "Projects" + "3 working · **7 waiting on you** · Spent today $52.60" (F3, F1 red when F2 > 0, F4; the spend part hides < 768, it's in the top bar) + "New project" secondary at the right end (`.page-head-end`; "New" on the phone, named "New project").
  - One `.lrow.is-project` per project in `.page-col`: name (14/500) · "4 waiting on you" at the right (P1, red only with a need-you-now item) · one plain sentence on what's happening (`.lrow-say`) · facts: Lead on/off state word · phase · task summary from P6 ("1 needs you, 2 working, 1 in review, 1 queued, 9 done"; only "looks stuck" is red) · "Outcomes 11 of 20" (P5) · "Today $40.00 of $40" (P3, red only at its limit). The whole row opens the project.
  - Order: the project holding a need-you-now item, then by P2 (working), then the rest. Foot: "Spend is API-equivalent, not a bill."
  - Empty: `.empty` "No projects yet." + one sentence + New project (the head's button hides, so there's one). Loading: 3 skeleton rows, chrome counts hidden. Error: the shared banner.
- **Activity** (D3): `design/screens/activity.html`, `?p=<project>` filter, states `?state=empty|loading|error`.
  - Page head: "Activity" + a native select "All projects / replay / atelier-ui / dodge" at the right end. Choosing one reloads with `?p=`.
  - Day heads (Today, Yesterday, "Thursday 23 October") then `.lrow.is-event` rows, newest first: time (12, `--text-3`) · event word (14/500; red only when it needs you or went wrong: finding, check failed, budget used, task failed; green when it passed: check passed, review passed, merged, outcome met; everything else `--text`) · "project · what it was about". The whole row opens its task, project or Inbox item. Same row as the project page's Activity tab.
  - Foot: "The last 3 days across all projects, up to 120 events." Filtered: the project name leaves each row, and the foot links to that project's full Activity tab.
  - No counts or money on this page, so none can disagree with the summary (AC-11). Empty: "Nothing happened in the last 3 days." + Go to the Office.
- **New project** (D3, R21): `design/screens/new-project.html`, states `?state=filled|noname|taken|creating|failed`.
  - Page head: breadcrumb "Projects / New project". `.page.is-narrow`, one `.form` column (560): title in the display serif + one `.lede` sentence; Name (help "Lowercase and dashes…"); In one line (optional, 2-row textarea); Team select (Pair / Full team / Game team) with a help line that describes the picked team; Shipping select (Draft pull requests / Straight to main) + help; two checkboxes with a second line (Private GitHub repo, Start the lead now; both on); Create project (primary, large) · Cancel.
  - Errors under their field with the alert icon, `aria-invalid` + `aria-describedby`, first bad field takes focus: "Give it a name." / "There's already a project called replay. Pick another name." Creating: fields disabled, button "Creating…" with `aria-busy`. Failed: banner above the fields "Couldn't create clip-share: Atelier didn't answer in time. Nothing was made, and your answers are kept." + "Try again". Success: the new project's page with the toast "Project created. The lead is opening a chat in the Claude app."
- **Settings** (D3, R22): `design/screens/settings.html`, states `?state=holding|saving|savefail|loading|error`, `?toast=1`. Atelier-wide only; each project's dials live in its Settings tab (`project.html?tab=settings`, specified with the project page) so no dial exists in two places.
  - Your Claude plan: two `.meters` (5-hour window F5 "41% used · Resets in 2 h 10 min", This week F6 "23% used · Resets Thu 9:00"), "Updated 2 min ago" at the right; one line "Not holding: the team can use your plan now." or, when holding, a `.callout` "Atelier is paused until 14:10" + why + "Let it carry on now"; setting rows Pause Atelier at (5-hour, select 60–90% / Never), And at (week), Spread evenly over the week (checkbox).
  - Spent today: `.props` All projects F4, Tokens F7, and "API-equivalent, not a bill".
  - Projects: one `.lrow` per project to its Settings tab: "$40 a day ›" at the right, "Today $40.00 of $40 · Standard gating · Draft pull requests" under it.
  - This device: Signed in (token from `atelier open`), On your phone (home-screen install), Light and dark (follows the system), Updates (reloads itself on a new version): plain rows, nothing to press.
  - Each change saves on its own: "Saving…" under the row, then a toast "Pause Atelier at 80% of the 5-hour window."; failure: "Couldn't save. It's still 80%." in red under the row and the select goes back.
- **Sign in**: `design/screens/signin.html`, states `?state=failed|busy`. No chrome. Brand, "Sign in" in the display serif, "Paste the access token from `atelier open`. You do this once per device.", password field "Access token", Sign in (primary, large, full width). Wrong token: field red + "That token didn't match. Copy all of it again from `atelier open`." Busy: "Signing in…".

### Summary figures (AC-11)

Every count and money figure on every screen is one of these, taken as is from the R2 server summary; no screen adds anything up. The mockups use one consistent data set (the Inbox's), so the same figure reads identically everywhere. Codes match the superscripts in the wireframes.

| Code | Figure | Mockup value | Reads as | Where it appears |
|---|---|---|---|---|
| F1 | Items waiting on you | 7 | "7 waiting" | Inbox head, sidebar Inbox count, tab bar badge, browser title, Projects list head ("7 waiting on you") |
| F2 | Of those, need you now | 2 | "2 need you now" | Inbox head, Inbox link label, Office totals |
| F3 | Agents working now | 3 | "3 working" | Sidebar Office count, Office totals, Inbox "Working now", Projects list head |
| F4 | Atelier's spend today, all projects | $52.60 | "Spent today $52.60" | Sidebar foot, top bar "Today", Office totals, Projects list head (≥ 768), Settings › Spent today "All projects $52.60" |
| F5 | Claude plan, 5-hour window used + reset | 41%, 2 h 10 min | "41% used · resets in 2 h 10 min" | Sidebar foot, top bar "Plan", project Money panel, Settings › Your Claude plan. The Settings "holding" frame is a later moment: 82%, resets in 35 min, on every surface of that frame |
| F6 | Claude plan, this week used | 23% | "23% used" | Project Money panel, Settings › Your Claude plan |
| F7 | Atelier's tokens today (finished + still running) | 18.4 M, 0.6 M | "18.4 M tokens · 0.6 M still running" | Settings › Spent today (inventory: tokens used, work still in progress) |
| P1 | Waiting on you, per project | replay 4, dodge 2, atelier-ui 1 (sum = F1) | "4" · "4 waiting on you" | Sidebar project rows, Office floor heads and quiet floors, Projects list, project page Now |
| P2 | Working, per project | replay 2, atelier-ui 1, dodge 0 (sum = F3) | "2 working" | Office floor heads, project page Now, Projects list |
| P3 | Spent today of the daily budget, per project | replay $40.00 of $40, atelier-ui $9.80 of $40, dodge $2.80 of $20 (sum = F4) | "$40.00 of $40" | Inbox budget item, Office floor heads, Projects list, project Money panel, project Settings › Budgets, Settings › Projects rows; its limit alone ("$40 a day", "Today's $40 is spent") on Settings › Projects and the Activity budget event |
| P4 | Project total, all days (lead and audits included) | replay $212.40, atelier-ui $86.15, dodge $64.90 | "$212.40" | Project Money panel |
| P5 | Outcomes met of total, per project | replay 11 of 20, dodge 7 of 9, atelier-ui 6 of 14 | "11 of 20" | Project Outcomes tab label, Milestone meter, Outcomes intro, Projects list |
| P6 | Tasks by status, per project (open = not done/cancelled) | replay: 1 needs you, 2 working (= P2), 1 in review, 1 queued, 9 done → 5 open; dodge 1 open, 6 done; atelier-ui 2 open (1 working, 1 looks stuck), 4 done | "Tasks 5", "Done · 9" | Project Tasks tab label and group heads, Overview "See all 5 tasks", Projects list |
| P7 | Open audit findings that are your call, per project | replay 1, others 0 | "Audits 1" | Project Audits tab label and "Your call" head; the same finding is one of replay's P1 items in the Inbox |
| T1 | Task spend of its budget | Trim editor $18.40 of $25 · Thumbnails $7.90 of $25 · Clip feed $14.60 of $25 · Share a clip $0.00 of $25 · Summary endpoint $6.10 of $25 · Throwbacks row $3.20 of $25 · Inbox direction B $9.80 of $25 · Dodge bullet patterns $11.70 of $15 · Dodge play-through $0.00 of $15 | "$18.40 of $25" | Task page, Inbox budget breakdown ($18.40), project Tasks and Overview rows |

Rules: money always `$0.00` with two decimals for spend and whole dollars for limits ("$40.00 of $40"); plan always "N% used" (never "left", so it can't read as a different number); counts always digits.

## States

Shown on `components.html` (component states) and `screens/inbox.html` (screen states). Hover/focus/active on the sheet use `.is-hover`/`.is-focus`/`.is-active`, which exist only for the sheet.

| Element | Hover | Focus | Active | Disabled | Loading | Empty | Error |
|---|---|---|---|---|---|---|---|
| Primary button | `--ink-hover` | 2 px `--focus-ring`, 2 px offset | `--ink-active`, 1 px down | `--surface-selected` bg, `--text-3` | spinner + verb ("Approving…"), `aria-busy` | — | label becomes "Try again" |
| Secondary / ghost | `--surface-hover` | ring | `--surface-selected` | `--text-3`, no shadow | spinner + verb | — | — |
| Text field | border `--text-3` | border + 2 px ring `--focus-ring` 35% | — | `--surface-sunken`, `--text-3` | disabled while sending | placeholder `--text-3` | border `--needs`, `.field-error` line, focus moved here |
| Choice | `--surface-hover` | ring on the row | dot fills | — | — | — | — |
| Nav item / tab | `--surface-hover`, text 1 | ring | — | — | counts hidden | count absent | counts hidden |
| Queue item | `--surface-hover` | ring | opens it | — | skeleton rows | group hidden | — |
| Queue item, decided | — | — | — | — | — | — | `.is-done` green wash, then `.is-leaving` collapses out (`--dur-slow`) |
| Preview frame | border `--border-strong`, `--shadow-2`, caption text 2 | ring on the image | opens view port in a new tab | — | shimmer (`.is-loading`) | — | dashed well "Couldn't load this picture. Open it instead" |
| Details | text 1 | ring | chevron rotates | — | — | — | — |
| Dock | — | — | — | buttons disabled while sending | "Sending…" | — (no dock on zero) | "Couldn't reach Atelier. Nothing was sent." + Try again |
| Dock, sent | — | — | — | — | — | — | green wash, what happens next (Undo lives in the toast) |
| Toast | action underline bg 10% | ring in inverse text colour | — | — | — | — | error variant with Retry |
| Inbox screen | — | skip link "Skip to the decision" | — | — | `?state=loading`: skeleton head, frames, 5 queue rows; chrome counts hidden | `?state=zero` | `?state=error`: banner + Try now |

## Responsive

Breakpoints: **phone < 768**, **tablet 768–1279**, **desktop ≥ 1280**. Checked at 390, 768 and 1440 in light and dark; no sideways scrolling at 390 (measured).

- **≥ 1280**: sidebar 240 | app panel (8 px inset, radius 14, hairline, `--shadow-1`) containing focus (fluid, content ≤ 760) | queue 344. Page head sticks to the top; the queue scrolls on its own; the dock sticks to the bottom of the focus column.
- **1024–1279**: sidebar becomes the top bar (52, underline tabs, plan and spend at right); panel full bleed; queue 300 beside the focus.
- **768–1023**: one column; the queue follows the item.
- **< 768**: top bar keeps brand, plan and spend; tabs move to the bottom tab bar; focus padding 24 16; title 24/30; frames 2-up with the hero full width and "+N more" hidden; dock 8 px above the tab bar with 44 px full-width buttons; pager arrows 44; facts stack; every row ≥ 44 tall.

## Accessibility

Measured, not guessed (`runs/68h6/tools/contrast.mjs` reads `tokens.css`; `a11y.mjs` drives the page headless).

- **Contrast (WCAG 1.4.3)**: every text role on every surface it can sit on passes 4.5:1 in both themes. Lowest pairs: light `--text-3` on `--surface-selected` 4.68, `--active` on selected 4.90; dark `--text-3` on selected 4.88. Text 1 is 17.2 (light) / 14.9 (dark). Washes: needs on needs-soft 5.76 / 6.30, done on done-soft 5.79 / 7.86, active on active-soft 5.38 / 6.92. Primary button text 17.2 / 15.5. Toast text 15.7 / 15.0.
- **Non-text (1.4.11)**: field borders 3.67 / 3.32 on surface; focus ring 6.33 / 7.68; progress fill against its track 4.44 / 5.47.
- **Not colour alone (1.4.1)**: "needs you now" is a group heading and a word in the eyebrow, not only a red dot; dots carry `aria-label`s.
- **Focus (2.4.7)**: every focusable element shows a 2 px `--focus-ring` ring with 2 px offset (checked for the first 30 Tab stops at 390 and 1440: all show a ring). After a decision or J/K, focus moves to the new item's title (`tabindex="-1"`).
- **Keyboard (2.1.1, 2.4.3)**: Tab order desktop: skip link → sidebar → pager → the item's links and frames → note → primary → secondary → queue → working now. J / K next, previous (not while typing); Ctrl+Enter sends from the note; Enter on any queue row opens it; Enter/Space toggles Details. Phone: skip link → pager → item → dock → queue → tab bar.
- **Tap targets (2.5.5)**: every control ≥ 44×44 at 390 (measured, zero failures after round 2).
- **Names (4.1.2)**: icon-only buttons have labels ("Previous item", "Next item"); the Inbox link reads "Inbox, 7 waiting, 2 need you now"; queue rows read "title. project, kind, age. Needs you now"; frames read "Home, opens full size in a new tab"; images inside labelled links are `alt=""`.
- **Live regions**: toasts in `aria-live="polite"`; send errors and the load banner are `role="alert"`; the sent dock is `role="status"`.
- **Reduced motion**: `prefers-reduced-motion` sets every duration to 0–1 ms and `--shift` to 0: no slides, no pulse, no shimmer, spinner becomes a static ring.
- **Zoom**: at 200 % a 1440 window is 720 CSS px wide, so the phone layout applies (the breakpoints are in CSS px); not yet checked by render.

## Motion

| What | Duration | Easing | Reduced |
|---|---|---|---|
| Hover, colour | `--dur-fast` 120 ms | linear | instant |
| Press | `--dur-instant` 80 ms, 1 px down | — | none |
| Toast in, Details chevron, next item | `--dur-base` 200 ms, rise `--shift` 8 px | `--ease-out` | fade only (1 ms) |
| Decided row: green wash 700 ms, then collapse out | `--dur-slow` 320 ms, slide `--shift` | `--ease-in-out` | instant |
| Live dot ring | `--dur-pulse` 2.4 s loop | `--ease-out` | off |
| Skeleton shimmer, spinner | 1.4 s / 0.7 s loop | linear | static |

*Why*: motion only confirms what you just did (sent, gone, next) or shows life (working). Nothing moves on its own otherwise.

## Copy

Voice: plain, short, second person, calm. One sentence per item (R3). Technical words only inside Details.

- **Titles say what's at stake**, not what the system did: "Some of your clips may need a paid Windows add-on to play", not "Audit finding F-21 (high)".
- **Buttons are verbs that say the outcome**: "Yes, fix it", "No, it's fine", "Approve design", "Raise today to $60", "Send answer". Never "OK" or "Submit".
- **While working**: the verb in progress, "Approving…", "Sending…".
- **After**: what happens next, "Approved. The designer starts on the rest." Toast: "Approved the look of Replay. Next: …" + Undo.
- **Errors say what happened and that nothing is lost**: "Couldn't reach Atelier. Nothing was sent." / "Your answer is kept." / "The Inbox didn't load. Trying again in 15 s."
- **Validation says what to do**: "Say what's wrong so the team can fix it." / "Say what you approve in a few words. It goes to the designer."
- **Zero**: "All caught up. Nothing needs you. Three agents are working on their own. Anything that needs you will show up here."
- **Numbers**: "$40.00 of $40", "1,240 of 1,800 clips", "step 4 of 6", "resets in 2 h 10 min". Ages short in lists (25m, 2h, 1d), long in the eyebrow (25 min ago).

## Critique log

Each round: rendered headless with playwright (installed Edge) at 390, 768 and 1440, light and dark, then the **design-critique** and **accessibility-review** skills, fixes, and a re-render. Screenshots in `design/review/` (also in the run folder's `evidence/`).

### Round 1

Before: `review/round-1/before/` (first render). After: `review/round-1/after/`.

- **Found (design-critique)**: the dock floated at the very bottom of the page, far from the content (D1's "card on grey" problem again); the design and proof previews were a row of three small frames, the phone frame taller than the others so captions misaligned, and the work didn't read large, which is the whole point of B; the queue's age and red dot sank to the bottom of one-line rows; the sidebar foot (plan and spend) fell below the fold in tall pages.
- **Found (accessibility-review)**: sideways scrolling at 390 px (page 413 px wide, from the frame row).
- **Changed**: hero frame layout (`.frames.is-hero`: first picture full width, the rest in a strip, phone shots contained); the dock sits directly under the content and sticks to the viewport bottom; page head sticks; the queue scrolls on its own; queue age and dot align to the title line; the "Later" button stays removed in favour of the pager.
- **Result**: the Replay home screen and the Dodge round now fill the column; no sideways scroll at 390.

### Round 2

Before: `review/round-2/before/`. After: `review/round-2/after/`. Full final matrix (50 shots): `review/final/`.

- **Found (design-critique)**:
  1. Loading state showed the red "7" and project counts before any data had arrived: stale numbers shown as fact.
  2. Inbox zero: the Working now progress tracks ran 750 px wide and read as dividers.
  3. Budget item: amounts were left-aligned in a loose list, not lined up under "$40.00 of $40".
  4. The eyebrow's underlined project link was the only underline on the page and pulled the eye.
  5. The pager's J/K hint had no words.
  6. Content could peek out beneath the sticky dock.
  7. Copy slip: the failed-send sample text on the question item was the finding's text.
- **Found (accessibility-review, measured)**:
  1. Pager arrows were 28×28 on the phone (under 44).
  2. The eyebrow project link was a 35×18 tap target.
  3. No skip link: 8 sidebar stops before the decision.
  4. Accessible names ran together ("Inbox7", "Building the trim editorreplay").
- **Changed**: counts are hidden while loading or after a failed load; the zero Working now group is capped at 560; the money list (`.facts.is-money`) is right-aligned with tabular figures in the meter's width; the project in the eyebrow is plain text; "J K to move"; a surface fill under the sticky dock; pager arrows 44 on the phone; a "Skip to the decision" link (44 on phone); `aria-label`s on the Inbox links, queue rows and agent rows; per-item sample text.
- **Result**: zero tap-target failures at 390; all Tab stops show a ring; 0 text pairs under 4.5:1 in either theme.

### Round 3

Before: `review/round-3/before/`. After: `review/round-3/after/`. Final matrix re-rendered into `review/final/`.

- **Found (design-critique)**: in Working now, each track ended where its label began, so the three bars had three different right edges ("step 4 of 6" vs "1,240 of 1,800 clips"). The ragged edge read as noise next to the aligned queue.
- **Found (accessibility-review, measured at 390 in every open state)**: "Open all 13 screens" and "Read the design notes" were 28 px tall tap targets. Round 2's check had only measured the default view.
- **Changed**: `.agent-progress` is now a column with the track full width and the figure under it; on the phone, `.links a` is `--size-control-lg` (44 px) tall with no row gap, so the list doesn't grow taller than it needs to.
- **Result**: 0 unnamed controls, 0 targets under 44 px, 0 Tab stops without a ring across design, proof, question, budget and zero at 390, light and dark; 0 text pairs under 4.5:1.

### Round 4 (reviewer's findings)

Before: the reviewer's shots `runs/68h6/review-evidence/p1-390-dark-design-viewport.png`, `u1-after-dock-undo.png`, `z1-cleared-to-zero.png`. After: `review/round-4/`.

- **Found (review, real phone viewport)**: at 390×844 the sticky dock sat at `--space-2` from the bottom, under the sticky tab bar, so Accept/Reject and Approve were covered. Our own matrix missed it because `?full` un-sticks every bar, and a11y.mjs measured size, not occlusion.
- **Found (review, journey)**: the sent dock's Undo didn't cancel the pending removal, and was on screen for about a second. Rejecting proof toasted "Accepted". Inbox zero reached by deciding kept stale project counts, "replay is at its $40 limit" after the limit was raised, a second spend figure ($31.80 vs $52.60) and a ledger that didn't include what you'd just decided.
- **Changed**: phone dock `bottom: calc(var(--size-tabbar) + env(safe-area-inset-bottom) + var(--space-2))`. The sent dock has no Undo; the toast's Undo (6 s) is the only one and also removes the ledger line. Secondary actions have their own sent line, toast and ledger line. Project counts come from the waiting items; the spend line is one figure and mentions a limit only while a budget item waits; the zero column lists what you decided, newest first. J/K work with Caps Lock. Component sheet: the design gate's Approve stays enabled and validates on click (as the screen does), and the neutral toast no longer refers to the removed "Later".
- **Result** (`runs/68h6/tools/iter4.mjs`, real viewport, no `?full`): design, proof and question at 390 in light and dark, at the top and at the end of the item: 0 dock controls covered, every dock control is the top element at its centre. Decide-all journey: sidebar counts `[]`, one spend figure, "Every project within its budget", ledger 8 (7 just decided + 1 earlier). Toast Undo restores the item and its count, and it stays restored. 0 page errors.

### Round 5 (re-measure after round 4)

Before: `review/round-5/before-inbox-390-light.png`. After: `review/round-5/after-inbox-390-light.png`.

- **Found (accessibility-review, measured with a11y.mjs at 390 in the default view)**: the "Technical details" disclosure in the auditor's finding was 358×36, under the 44 px tap target. Earlier rounds measured each `open=` state but read the default view's log only for unnamed controls.
- **Changed**: on the phone, `.details summary` gets `min-height: var(--size-control-lg)` (44 px), like `.links a`. Desktop keeps `--size-control` (36 px), which is a pointer target.
- **Result**: a11y.mjs at 390, default view and design, proof, question, budget and zero, light and dark: 0 targets under 44 px, 0 unnamed controls. The final matrix in `review/final/` is re-rendered from this HTML (66 Inbox + 4 component shots, no sideways scroll, no console errors).

### Round 6 (reviewer's toast finding)

Before: `review/round-6/before-390-light-toast-over-next.png`, `before-1280-toast-over-next.png`. After: `review/round-6/after-390-light-toast-over-next.png`, `after-1280-toast-over-next.png`.

- **Found (review, hit test with the toast up)**: the toast sat 24 px from the bottom of the viewport, centred on the window. After each decision it covered the next item's dock buttons for 6 s: Accept and Reject plus the whole tab bar at 390 and 360, and Reject at 768 and 1280. The toast's Undo also sat on top of the next item's Reject, so a thumb aimed at Reject could undo the decision you had just made. Earlier rounds only tested the dock with no toast showing.
- **Changed**: the toast anchors to the dock. It is centred on the dock and as wide as it (max 440), `--space-2` above the dock's top edge, and it follows the dock while you scroll or type. If there's no room above, it goes below the dock instead, and never under the top bar or tab bar. With no dock (inbox zero), it sits above the tab bar on the phone. It closes on Escape and when you act on the next item. On the phone its Undo is 44 px tall. *Why above the dock*: the confirmation shows up where your eye and thumb already are, and it never takes the place of the next thing you'll press.
- **Result** (`runs/68h6/tools/toast-hit.mjs`, real viewport, headless): 390×844, 360×640, 768×1024, 1280×720 and 1440×900 in light and dark, toast up over a long next item (question → proof, budget → design), checked at the top, the middle and the end of the item: every dock button and every tab is the top element at its centre, and the toast overlaps neither the dock nor the tab bar. Escape and acting on the next item both close it. Tapping Accept's centre with the toast up decides that item. 101/101 checks pass, 0 page errors. The reviewer's r3b/r3c re-run: every dock button reads `dock`, every tab `TABBAR`. At 390, Undo is at 594–638 and Reject at 727–771, so they no longer overlap.
### D3: shared changes that touch the Inbox

- **Settings had no way in below 1280 px.** The sidebar holds the only Settings link, and the tablet and phone top bars had none, so Settings (R22) was unreachable on the phone. Fix: a labelled icon button ("Settings", `.shell-settings`, 36 px, 44 on the phone) at the right end of the top bar on every screen, the Inbox included (`screens/inbox.html`, one line). Nothing else on the Inbox changed. The toast-up hit test is re-run on the Inbox with the final evidence.
- **The Projects list had no desktop link.** The sidebar's "Projects" label is now a link to the list (`a.nav-label`); it looks the same at rest.

### D3 task page, round 1 (design-critique + accessibility-review)

Rendered 390/768/1440, light and dark, 9 states (`runs/w9ew/evidence/d3-task-r1`, 48 shots, no console errors, no sideways scroll), measured with `tools/a11y.mjs` at 390 in working, stuck, needs and done with history open.
- **Found (a11y, measured)**: the page-head "More task actions" button was 36×36 on the phone; About › Project was a 38×19 inline link; the four Technical-details links were 17 px tall inline text. **Changed**: `.page-head > .btn-icon` is 44 px below 768 (shared rule, every page head); the Project row is plain text, because the breadcrumb already links to the project (one way back, not two); the details links use the `.links` component (icon + label, 44 px on the phone). **Result**: 0 targets under 44 px in all four states.
- **Found (a11y, Tab order)**: actions sit top right at 1440, but came after the proof in the DOM, so Tab went title → images → actions. **Changed**: DOM order is head → actions → progress → proof → properties → history. On the phone the main action ("Restart this round" under the stuck box) is now on the first screen, without scrolling. **Result**: Tab order matches reading order at every width.
- **Found (critique)**: History and Technical details showed the trim editor's events in every state, so the stuck task's history said "Check passed" and "Review: changes asked", which contradicted its own stuck box. **Changed**: each task has its own history and summary line: stuck shows three identical failed checks (the evidence behind "looks stuck"), needs shows "Asked you", failed ends in "Stopped · three failed checks in a row", paused starts with "Paused · replay reached today's $40 limit", done ends in "Review passed". **Why**: the history is the proof behind the state word; it has to agree with it.
- **Kept**: the stuck box stays in `--needs` and above Progress (it answers "why is this red?" before the steps do); the display serif title; one spend figure (T1) with its note.

Before: `review/d3-task-r0/`. After: `review/d3-task-r1/`.

### D3 project page, round 1 (design-critique + accessibility-review)

`screens/project.html`: Overview, Tasks, Outcomes, Audits, Documents, Activity, Settings tabs; replay (lead on, budget used), dodge (lead off), atelier-ui (a stuck task); calm, new with no tasks, not on GitHub, loading, didn't load, ⋯ menu, stop-lead dialog, toast. 96 shots at 390/768/1440 light and dark (`runs/w9ew/evidence/d3-project-r1`), no console errors, no sideways scroll; `tools/a11y.mjs` at 390 on every tab.
- **Found (critique, phone order)**: at 390 the Milestone/Money/Plan column rendered *above* Now, because the overview's "start at the top" row rule wasn't reset under 1024. The phone opened on figures instead of "two things need you here". **Changed**: `.detail.is-overview > .d-props { grid-row: auto }` below 1024. **Result**: Now → Milestone → Money → plan → Working → Tasks → Recent, as the wireframe.
- **Found (critique, hierarchy)**: "Restart lead" was a full-width 300 px button at desktop and a full-width button on the phone, the heaviest thing on the page for a rare action. **Changed**: `.d-actions.is-compact` (right-aligned, own width; in ⋯ on the phone). The branch icon in "On GitHub" sat above the baseline and was underlined with the text; dropped, the link is plain.
- **Found (critique, meaning)**: the lead-off callout used the `stop` icon, an outlined square that read as an unticked checkbox. **Changed**: `office` icon (the lead's desk is empty).
- **Found (layout bug)**: in Settings › Lead and Audits › Your call, buttons used `.callout-actions` outside a callout; its `grid-column: 2` pushed the text into a second column. **Changed**: `.lrow-actions` (full width).
- **Found (a11y, measured)**: 7 text links 17 px tall ("4 in the Inbox", "Budgets", "All projects", "On GitHub", "All activity", "Office", "All 5"); Outcomes/Audits buttons and the money fields 36–38 px; the bare "Audits" tab 41 px wide. **Changed**: hit-area padding for small links (above); `.lrow-actions .btn` and `.money .input` 44 px on the phone; `.ptabs .tab` min-width 44 with `flex: none` (the first try let tabs shrink and overlap; caught in the re-render, fixed); "All 5" → "See all 5 tasks", "2 · Office" → "2 working · Open the Office" (wider targets, clearer words). **Result**: 0 targets under 44 px on every tab at 390, except the four 18 px checkboxes in Settings › You approve, whose whole label (`.check`, 44 px tall on the phone) is the target.
- **Kept**: the Inbox's own queue rows and "Working now" rows for Now (same titles, ages and glyphs as the Inbox, so the project page is a filtered Inbox, not a second design); one red figure only (replay's "$40.00 of $40", at its limit); "Being fixed" in lilac because an agent is working on it.
- Toast: with no dock on this page it sits above the tab bar (`project-real-390-light-toast-1.png`); the full toast-up hit test runs with the final evidence.

Before: `review/d3-project-r0/`. After: `review/d3-project-r1/`.

### D3 Office, round 1 (design-critique + accessibility-review)

`screens/office.html`: default, calm, no projects, loading, didn't load; 30 shots at 390/768/1440 light and dark (`runs/w9ew/evidence/d3-office`), no console errors, no sideways scroll; `tools/a11y.mjs` at 390 in every state; `tools/contrast.mjs` 0 text pairs under 4.5:1 (the quiet rows' `--text-2` on `--surface-sunken`: 7.5 dark, passes light).
- **Found (critique, hierarchy)**: the first render drew all six replay agents as full desks, five across at 1440, leaving the Product designer alone on a second row; idle agents weighed as much as working ones and the eye had to hunt for the two red desks. **Changed**: desks that are working, stuck or need you stay full and come first; the rest are `.desks.is-quiet` rows under them (new modifier, logged in Components). **Result**: replay reads as one row of three busy desks + one row of three quiet ones; the red desks lead each floor. The first-render frame was overwritten before it was copied, so there is no r0 image for this one; the description above is the before.
- **Found (a11y, measured)**: floor-name links 55×27 and 79×27 on the phone; the empty state's "New project" and the error banner's "Try now" 36 px. **Changed**: `.floor-head h2 a` gets an 8 px hit-area pad (44 tall); `.empty .btn` and `.banner .btn` 44 px below 768. `.banner .btn` is shared with the Inbox's error state (same fix it needed). **Result**: 0 targets under 44 at 390 in every state.
- **Tried and dropped**: making "Backend on atelier-ui looks stuck" in the lede a link. It measured 21 px tall inline, and the stuck desk right below is already the 44 px target; one way in, not two.
- **Found (critique, empty)**: two full-width empty desks under the empty message filled the phone's whole first screen. **Changed**: one desk, 240 px max.
- **Found (consistency)**: the Clip feed task said "reviewer reading it · 10 min" on the project page, but replay is at its budget and its reviewer can't start. **Changed** in `project.html`: "review waits for today's budget"; the Office's reviewer desk says the same. The sidebar's "replay is at its $40 limit" line now shows only when that is true (`shell.js`).
- **Kept**: the scenes at full size on busy desks (R12 playful); "critique round 2 of 2" as the designer's progress, as on the Inbox and project page (for a designer a critique round is a named plan step, not a retry); no total of agents on duty (not an R2 figure, AC-11).

After: `review/d3-office-r1/`.

### D3 group B (Projects, Activity, New project, Settings, Sign in), round 1 (design-critique + accessibility-review)

Hi-fi from the wireframes, on D2 tokens and components plus the four group B parts logged in Components. Rendered 390/768/1440 light and dark in every state (150 shots, `runs/w9ew/evidence/d3-groupb`), no console errors, no sideways scroll. `tools/a11y.mjs` at 390 light and dark in the default and error states of each screen.
- **Found (critique, colour)**: on the Projects list every row's "N waiting on you" was red, plus "1 needs you" and the limit, so red stopped meaning "act now" (AC-7). **Changed**: P1 is red only on the project holding a need-you-now item (F2); in the task summary only "looks stuck" is red. Same rule applied to the Office floor heads, which had the same problem. **Result**: one red count on the page, on replay.
- **Found (critique, rhythm)**: the task summary's parts were flex items, so commas got a gap before them ("2 working , 1 queued"). **Changed**: one text run joined with ", ".
- **Found (critique, colour)**: four of Activity's first five rows were red; "Review: changes asked" is ordinary work, not a problem. **Changed**: it reads in `--text` here and on the project page's Activity tab. On the phone "· replay" wrapped onto its own line; the project now leads the meta line ("replay · Some clips may…").
- **Found (consistency, AC-11)**: Settings' "holding" frame said the window was past 80% while the meter, sidebar and top bar read 41%. **Changed**: that frame is a later moment with its own figures (82%, resets in 35 min) everywhere on it; logged in Summary figures F5.
- **Found (critique, copy)**: "In one line" was cut off in a one-line input on the phone (real length: "Share a Medal clip with friends as a link that plays on any phone"). **Changed**: a 2-row textarea. "Team / Team" read twice; the options are now Pair, Full team, Game team. The failure said GitHub had refused the name, but then offered "Try again" with the same name; it's now a retryable failure ("Atelier didn't answer in time… your answers are kept").
- **Found (critique)**: the Projects empty state had two "New project" buttons (head and body). **Changed**: the head's hides when empty.
- **Found (a11y, layout)**: `.field-error` is a flex row, so inline `code` in the sign-in error split into columns. **Changed**: the message is one span after the icon (both forms). Same fix for a `code` in Settings' device rows.
- **Found (a11y, measured)**: "All of replay's activity" 39 px tall; the Settings checkbox label 18 px wide. **Changed**: `.muted a.link` gets a 12 px hit pad on the phone; `.check` min-width 44 on the phone. **Result**: 0 targets under 44 at 390. The tool itself was fixed to name fields by their `<label for>` and to measure a checkbox by its label (it had flagged labelled fields as unnamed).
- **Kept**: Settings lists the projects and links to each one's Settings tab instead of repeating its budgets here (one place per dial); no project count in the Projects head (not an R2 figure).

Before: `review/d3-groupb-r0/`. After: `review/d3-groupb-r1/`.

## Open questions

These are for the lead. They touch what the server sends, or they add scope.

- **Mobbin** needs a paid plan, so the connector returned nothing. I used the products' public pages instead. The question is in QUESTIONS.md, with the free option as the default.
- **Pictures inside a design gate.** The hero and strip need the gate item to list a few screenshot files from the design branch (with captions), plus a count for "+10 more". Today the item only carries the link to the clickable screens. Same as D1's open question.
- **Proof inside an owner judgement.** The item needs the evidence (screenshots, recording length, run log) of the task that delivered that outcome. Today only `/api/task/<id>` has it.
- **Suggested answers to a question.** These need the agent to offer them in QUESTIONS.md. Without them, the item shows only "Write your own answer".
- **Budget breakdown.** The per-task split of today's spend ("Trim editor $18.40 …") must come from the R2 summary, not be added up on the client.
- **Undo** needs a short grace period on the server, or a reverse action for each decision. If neither is possible, the toast shows no Undo (the dock's sent state already has none). That is a behaviour change, so it is the lead's call.
- **Per-project urgency.** The Projects list and Office floor heads colour a project's waiting count red only when it holds a need-you-now item; the summary needs that flag (or a per-project count of F2) per project.
- **Two groups** ("Needs you now" / "When you have a minute") assume the server marks urgency (`priority ≤ 1` or a high-severity finding, as today's red rule does). That is the same rule; it is now shown as a group.
