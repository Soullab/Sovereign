/**
 * The Studio guide never quotes the example marker line.
 *
 * `WORK_EXAMPLE_LINE` ("An example, not your words:") is how MAIA marks an example and how code finds one
 * (exampleLevel.ts: containsExample, suppression where examples are not allowed). It belongs in her prompt ONLY as part of
 * the instruction that permits an example (askReader: "WHEN THEY ASK TO SEE A CHANGE"). The guide is in every prompt, so a
 * guide entry that quotes the marker puts it in front of her even where examples are not allowed.
 *
 * 2026-12-02: a guide entry for "Try this on my page" quoted it, and workConversationExampleWording.test.ts (which checks
 * that a Work without the example instruction has no marker in its prompt) went red on canonical. That test proves the
 * outcome; this one names the cause, so the next guide entry about examples cannot quietly repeat it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { WORK_EXAMPLE_LINE } from '../exampleLevel';

const guide = fs.readFileSync(path.join(process.cwd(), 'lib/writersStudio/studioGuide.ts'), 'utf8');

test('no guide entry quotes the example marker line', () => {
  expect(guide).not.toContain(WORK_EXAMPLE_LINE);
  /* Nor the phrase without its colon, which is how it would be quoted in running text. */
  expect(guide).not.toMatch(/An example, not your words/i);
});

test('the guide still tells MAIA where "Try this on my page" is and what the example box offers, as the Studio behaves', () => {
  const entry = guide.split('\n').find((line) => line.includes("label: 'Try this on my page'")) ?? '';
  expect(entry).toContain('in Write');
  expect(entry).toContain('it is not in Develop');
  /* Behaviour since #2523: Lighter and Deeper are under the latest example only; an older example keeps the other choices. */
  expect(entry).toContain('Under her latest example');
  expect(entry).toContain('Not this one');
  expect(entry).toContain('Bring it back');
  expect(entry).not.toContain('Under the same example, in Write or Develop, Lighter and Deeper');
});
