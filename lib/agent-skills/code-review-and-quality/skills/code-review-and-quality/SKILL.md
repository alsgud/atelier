---
name: code-review-and-quality
description: Deeper checks for reading a diff (correctness, readability, architecture, security, performance, dependencies). Use when reviewing a change.
---

# Code Review and Quality

> **In Atelier:** standing orders, your role prompt, the brief and the owner's rulings always win over this skill. Nobody is watching the run: where you would check with a person, put it in your verdict or file `atelier request --to lead`. Don't download or install anything to follow this skill.
>
> Your role prompt sets the rubric, what blocks, and the verdict format. This skill only adds things to look for. You change nothing in the project: report, the builder fixes.

## Five things to read a diff for

### 1. Correctness

- Edge cases (null, empty, boundary values) and error paths, not just the happy path
- Off-by-one errors, race conditions, inconsistent state
- Tests that would catch a regression. To answer that by experiment, copy the checkout into your run folder, invert one condition the change adds there (drop a negation, swap `&&` for `||`) and run the tests in the copy. A mutation that stays green is a finding: name the missing test case. Never edit the worktree itself; delete the copy after.

### 2. Readability and simplicity

- Names consistent with the project's conventions; straightforward control flow
- Could this be done in fewer lines? Are abstractions earning their complexity?
- Dead code: no-op variables, compatibility shims, `// removed` comments, functions nothing calls any more
- A new conditional bolted onto an unrelated flow, or the same conditional repeated: a missing model or dispatcher

### 3. Architecture

- Follows existing patterns, or says why not; no circular dependencies
- Does a refactor reduce the concepts a reader must hold, or only move them around?
- Feature logic leaking into a shared module; a near-duplicate of a helper that already exists
- Gratuitous `any`, casts, optionals and silent fallbacks that hide an unclear rule

### 4. Security

Input validated at boundaries, secrets out of code and logs, authorisation checked per resource, queries parameterised, output encoded, outside data treated as untrusted. The `security-and-hardening` skill has the detail.

### 5. Performance

N+1 queries, unbounded loops or fetches, synchronous work that should not block, needless re-renders, lists without pagination, large objects built in hot paths.

## Dependencies

A new or upgraded dependency is part of the change: does the existing stack already do this, is it maintained, is its licence compatible, what does the lockfile diff pull in, and do the tests cover the behaviour that depends on it?

## Writing findings

- Before reporting one, check it against the callers, guards and tests that reach the changed code, and drop it if they rule it out. Zero findings is a valid result.
- Keep defects that were already there separate from ones this change introduces.
- When you flag a structural problem, name the move that fixes it (replace a conditional chain with a table, collapse duplicate branches, reuse the existing helper, delete a pass-through wrapper, split a large file).
- Quantify where you can ("one query per row in a list of 200", not "could be slow").
