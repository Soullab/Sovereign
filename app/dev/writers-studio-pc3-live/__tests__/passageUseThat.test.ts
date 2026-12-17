/**
 * Founder 2026-12-15: "'Use that' applies the latest agreed version, including the writer's own edits. 'Go back' reverses
 * it. 'I like that' expresses appreciation, not permission. If there is ambiguity about which version the writer means,
 * MAIA asks. Keep the buttons as alternatives. Same safeguards."
 */
import fs from 'node:fs';
import path from 'node:path';
import { asksToUseExample } from '@/lib/writersStudio/exampleOrigin';

const panel = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx'), 'utf8');
const controller = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx'), 'utf8');

test('"That\'s it. Use that." counts; appreciation and longer messages never do', () => {
  expect(asksToUseExample("That's it. Use that.")).toBe(true);
  expect(asksToUseExample('use that')).toBe(true);
  for (const no of ['I like that', 'I love that', 'nice', "don't use that", 'use that?', 'keep that image, but soften the ending']) {
    expect(asksToUseExample(no)).toBe(false);
  }
});

test('the typed words take the same act as the button, on the latest suggestion, with the writer\'s own edits', () => {
  const h = panel.slice(panel.indexOf('useByWordsRef.current = (typed: string)'), panel.indexOf('const talkAbout'));
  expect(h).toMatch(/if \(!asksToUseExample\(typed\)\) return false;/);
  expect(h).toMatch(/postureBlocksEditorial \|\| placeUnconfirmedNow \|\| props\.reopenedEarlier === true\) return false;/);
  expect(h).toMatch(/\[\.\.\.turns\]\.reverse\(\)\.find/);
  expect(h).toMatch(/void useVersion\(latest, own\);/);
});

test('when it is unclear which version is meant, the Studio asks and changes nothing', () => {
  const h = panel.slice(panel.indexOf('useByWordsRef.current = (typed: string)'), panel.indexOf('const talkAbout'));
  const ask = h.slice(h.indexOf('if (stageEdit && stageEdit.id !== latest.id'));
  expect(ask.slice(0, ask.indexOf('return true;'))).toMatch(/Which one do you mean/);
  expect(ask.slice(0, ask.indexOf('return true;'))).not.toMatch(/useVersion/);
});

test('only the writer\'s own typed message reaches it, before anything is sent to MAIA', () => {
  expect(controller).toMatch(/if \(!requestOptions && useByWordsRef\.current\?\.\(typed\)\) \{/);
  expect(panel).toMatch(/useByWordsRef\.current = null;\n  if \(props\.stage\) \{/);
});
