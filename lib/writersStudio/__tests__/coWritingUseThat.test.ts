/**
 * Co-writing (founder ruling 2026-12-14): the writer's own "use that" takes MAIA's example to the page, where they still
 * accept it. Anything that is not plainly that phrase goes to MAIA as an ordinary message.
 */
import fs from 'node:fs';
import path from 'node:path';
import { asksToUseExample } from '../exampleOrigin';

describe('asksToUseExample', () => {
  it.each(['use that', 'Use that.', 'OK, use that please', 'Put it in!', 'go with that one', "I'll take it", 'Yes — try it on my page'])(
    'recognises %p', (m) => expect(asksToUseExample(m)).toBe(true));

  it.each([
    "don't use that", 'do not use that', 'use that?', 'should I use that', 'use that but make it darker',
    'I would never use that word', 'put it in the drawer and forget it', '', 'use', 'that',
    `use that ${'x'.repeat(100)}`,
  ])('leaves %p to MAIA', (m) => expect(asksToUseExample(m)).toBe(false));
});

describe('the conversation wiring', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');
  const at = src.indexOf('!pressed && asksToUseExample(question)');
  const block = src.slice(at, at + 700);

  it('acts only on a typed message, after an example that is still standing, through the existing page path', () => {
    expect(at).toBeGreaterThan(0);
    expect(block).toMatch(/!pressed && asksToUseExample\(question\)/);
    expect(block).toMatch(/containsExample\(lastMaia\.body\)/);
    expect(block).toMatch(/!setAsideExamples\.has\(lastMaia\.index\)/);
    expect(block).toMatch(/onTryExampleOnPage\(\{ askThreadId: thread\.id, turnIndex: lastMaia\.index \}\)/);
  });

  it('is not taken in Sanctuary, and only when the example is the latest turn (security review 2026-12-15)', () => {
    const guard = src.slice(src.indexOf('const useThatPosture'), at + 400);
    expect(guard).toMatch(/!\(useThatPosture\.resolved && useThatPosture\.sanctuary\) && sanctuaryTurns\.length === 0/);
    expect(guard).toMatch(/thread\.turns\[thread\.turns\.length - 1\]\?\.speaker === 'maia'/);
  });

  it('never applies anything itself: no save, apply or editorial send in the branch', () => {
    expect(block).not.toMatch(/apply|saveSection|onSendEditorial|fetch\(/i);
  });
});
