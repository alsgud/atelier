---
name: accessibility-engineering
description: Audit and fix WCAG 2.2 AA accessibility in an existing screen or design. Use before handing over UI, or for keyboard, screen reader, contrast or touch target problems.
---

# Accessibility Engineering

> **In Atelier:** standing orders, your role prompt, the brief and the owner's rulings always win over this skill. Nobody is watching the run: where you would check with a person, write it in QUESTIONS.md or file `atelier request --to lead`, and carry on. Don't download or install anything to follow this skill.

## Overview

Accessibility is part of done, not polish. This audits screens that exist (built UI, or design HTML), sorts what it finds by severity, and fixes the verified violations. The target is WCAG 2.2 AA.

**Not for** backend-only changes, command-line tools or library code with no UI.

## Audit

Use only what is already here: your headless browser tool or the project's own browser tests. If the project already runs an accessibility checker in its checks, run that too; don't add one.

On each screen and state, in the headless browser:

- Read the accessibility tree: every control has a role and a name, headings are in order, landmarks are labelled
- Measure contrast from computed colours, including hover, disabled and placeholder text
- Check images for useful `alt` (or `alt=""` when decorative) and inputs for labels

**Keyboard**

1. Tab through every interactive element: focus is always visible and follows the visual order
2. Activate buttons and links with Enter and Space
3. Close dialogs with Escape; focus is trapped while open and returns afterwards
4. Move through lists and menus with arrow keys where the pattern calls for it
5. No keyboard traps

**Visual**

1. Contrast: 4.5:1 text, 3:1 large text and UI parts
2. 200% zoom and a 320px width: nothing overlaps or is lost
3. Forced colours still show state and focus
4. `prefers-reduced-motion` is respected
5. Colour is never the only sign of state

You cannot run a real screen reader unattended. Say so in your notes: mark it `untested (manual)`, never verified.

## Severity

- **Critical**: blocks access entirely (unnamed control, keyboard trap, missing alt on an informative image)
- **Serious**: makes content very hard to use (low contrast, missing label)
- **Moderate**: extra effort or confusion (skipped heading level, redundant ARIA)
- **Minor**: polish

Verify each finding on the element before counting it.

## Fix

1. Fix the root cause: a real `<button>` instead of a clickable `<div>`, a `<label>`, an `alt`
2. Add ARIA only where native HTML can't express the pattern
3. Check the same screen again

The checklist in `references/shared/accessibility-checklist.md` is the minimum baseline. Where the project's design rules are stricter (tap target size, type size, zoom behaviour), they win.

## Common rationalisations

| Rationalisation | Reality |
|---|---|
| "We'll fix it later" | It compounds across components. Audit before handing over. |
| "An automated check passed" | Automated checks can't prove keyboard or screen reader behaviour. |
| "It's an internal tool" | People with disabilities use internal tools too. |
| "I'll add aria-label everywhere" | Semantic HTML first; ARIA is a bridge. |

## Before you call it done

- [ ] No Critical or Serious findings left
- [ ] Everything interactive works from the keyboard, with visible focus
- [ ] Contrast measured and passing
- [ ] Labels on form inputs, names on controls, alt on images
- [ ] Dynamic changes announced (`aria-live`)
- [ ] Usable at 200% zoom; touch targets at least 24x24 CSS px with spacing (44x44 is better)
- [ ] Screen reader behaviour recorded as untested unless really tested
