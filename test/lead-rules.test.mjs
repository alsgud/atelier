// Covers the lead's instructions (roles/lead.md): the R-24 rules against cancelling started work and
// extending loops that aren't converging. Pins them so a later edit doesn't quietly drop them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lead = readFileSync(new URL('../roles/lead.md', import.meta.url), 'utf8');

test('lead.md forbids cancelling started work and asks if a loop is converging', () => {
  assert.match(lead, /Never cancel build work that has started/);
  assert.match(lead, /is it converging\?/);
  assert.match(lead, /cheapest model/);
});
