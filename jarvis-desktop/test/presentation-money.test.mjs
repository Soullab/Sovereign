// While presenting, amounts of money stay off screen. A real cost once showed
// on the cockpit because the rules knew money words but not amounts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { isPrivate } = createRequire(import.meta.url)('../src/cockpit-model.js');

test('amounts of money are private while presenting', () => {
  for (const s of ['journeys with real MAIA: $6.28 total', 'cap $5', 'about US$ 40', '£12 a month', '€ 9', 'spent 28 dollars', '50 cents', 'USD 100', 'under $.50']) {
    assert.equal(isPrivate(s), true, s);
  }
});

test('ordinary numbers are still shown', () => {
  for (const s of ['All eight writer journeys', 'two-writer beta', 'Nov 10 Advance Review copy', 'version 1.15.0', 'your five behaviours', 'run $HOME script']) {
    assert.equal(isPrivate(s), false, s);
  }
});
