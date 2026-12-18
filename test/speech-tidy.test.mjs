// Dictation tidy-up: fillers, stutters, repeats and changes of mind.
//   node --test test/speech-tidy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidy } from '../lib/speech-tidy.mjs';

const cases = [
  ['Um, can you, uh, restart the lead?', 'Can you restart the lead?'],
  ['I I I think the dashboard is slow.', 'I think the dashboard is slow.'],
  ['Go to the go to the settings page.', 'Go to the settings page.'],
  ['Make the th- the button bigger.', 'Make the button bigger.'],
  ['Meet at three, no wait, four.', 'Meet at four.'],
  ['Send it to John, sorry I mean Sarah.', 'Send it to Sarah.'],
  ['Send it to John, sorry I mean send it to Sarah.', 'Send it to Sarah.'],
  ['Make it blue. Actually no, make it green.', 'Make it green.'],
  ['Ship the realmillion charter today. Scratch that. Ship it tomorrow.', 'Ship it tomorrow.'],
  ['The first part is done. Make the header red, no wait, orange.', 'The first part is done. Make the header orange.'],
];
for (const [said, want] of cases) test(said, () => assert.equal(tidy(said), want));

test('leaves ordinary speech alone', () => {
  for (const s of ['I mean it, this is very very good.', 'No, the lead should wait.', 'Actually, that works.', 'It had had enough.'])
    assert.equal(tidy(s), s);
});
