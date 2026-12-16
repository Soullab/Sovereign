/**
 * Founder 2026-12-15: "make suggestion box editable … we work it out there and refine it and then have MAIA deliver it
 * to copy." The writer edits MAIA's suggestion in place, can ask her to refine it, and uses it through the SAME act as
 * "Use it" (saved as their own version, applied, with Undo).
 */
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx'), 'utf8');

test('the suggestion words open as an editable box, never once the suggestion is used', () => {
  expect(src).toMatch(/data-stage-option-edit/);
  expect(src).toMatch(/\{\.\.\.\(!applied \? \{[\s\S]*?onClick: \(\) => setStageEdit\(\{ id: version\.id, text: version\.wording \}\)/);
});

test('edited wording goes through the same Use act (saved as the writer\'s version, then applied), never empty', () => {
  const use = src.slice(src.indexOf('const useVersion = async'), src.indexOf('const askAboutOwn'));
  expect(use).toMatch(/const text = ownText !== undefined \? ownText\.trim\(\) : version\.wording;/);
  expect(use).toMatch(/if \(!text\) return;/);
  expect(use).toMatch(/props\.onUseVersion\(\{[\s\S]*?text,/);
  expect(src).toMatch(/edited \? 'Use my version' : 'Use it'/);
});

test('a used edited version shows as used, so its Undo stays with it', () => {
  expect(src).toMatch(/appliedWording === version\.wording \|\| appliedWording === usedOwn\[version\.id\]/);
});

test('asking MAIA about my version sends my wording and applies nothing', () => {
  const ask = src.slice(src.indexOf('const askAboutOwn'), src.indexOf('const talkAbout'));
  expect(ask).toMatch(/My version of your suggestion \(not applied\):/);
  expect(ask).toMatch(/Nothing is to be applied automatically/);
  expect(ask).not.toMatch(/onUseVersion|onApply/);
});
