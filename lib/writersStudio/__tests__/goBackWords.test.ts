/**
 * Founder 2026-12-15: "Actually, go back." The writer's own words run the same Undo as the button, only for the change made
 * in this conversation. With nothing to undo, the words go to MAIA as an ordinary message.
 */
import fs from 'node:fs';
import path from 'node:path';
import { asksToGoBack, GO_BACK_ELSEWHERE, NOTHING_TO_GO_BACK_ON } from '../editStrength';

describe('asksToGoBack', () => {
  it.each(['go back', 'Actually, go back.', 'undo that', 'Hmm, take it back', 'I prefer mine', 'put it back', 'Wait — revert'])(
    'recognises %p', (m) => expect(asksToGoBack(m)).toBe(true));
  it.each([
    "don't go back", 'go back?', 'should we go back', 'go back to chapter three and look at the harbour', 'back', '',
    'let us go back to the beginning of the story and start over', 'no', 'yes',
  ])('leaves %p to MAIA', (m) => expect(asksToGoBack(m)).toBe(false));
});

describe('what MAIA says', () => {
  it('says plainly when there is nothing here, or the change belongs to an earlier conversation', () => {
    expect(GO_BACK_ELSEWHERE).toMatch(/earlier conversation/);
    expect(GO_BACK_ELSEWHERE).toMatch(/Undo on the page/);
    expect(NOTHING_TO_GO_BACK_ON).toMatch(/Your words are as you left them/);
  });
});

describe('the wiring', () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
  const controller = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  const at = controller.indexOf('goBackByWordsRef.current = (typed: string): boolean => {');
  const body = controller.slice(at, at + 700);

  it('runs the very same Undo as the button, only for this conversation\'s own change, and nothing else that changes the page', () => {
    expect(at).toBeGreaterThan(controller.indexOf('const undoSuggested = useCallback'));
    expect(body.match(/void undoSuggested\(\)/g)?.length).toBe(1);
    expect(body).toMatch(/const own = scopedEditorialThread\?\.application;\n\s*if \(own && !own\.undone && own\.canUndo\) \{ void undoSuggested\(\); return true; \}/);
    expect(body).toMatch(/setEditorialFailure\(GO_BACK_ELSEWHERE\); return true; \}\n[\s\S]*?return false;/);
    expect(body).not.toMatch(/apiFetch|saveSection|applyVersion/);
  });

  it('reaches the page from the editorial box and from MAIA\'s conversation, never in Sanctuary there', () => {
    expect(controller).toMatch(/if \(!requestOptions && goBackByWordsRef\.current\?\.\(typed\)\)/);
    expect(controller).toMatch(/onGoBackWords=\{\(typed\) => goBackByWordsRef\.current\?\.\(typed\) \?\? false\}/);
    expect(read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx')).toMatch(/onGoBackWords=\{props\.onGoBackWords\}/);
    expect(read('app/writers-studio/canvas/WorkConversation.tsx'))
      .toMatch(/!pressed && onGoBackWords && !\(useThatPosture\.resolved && useThatPosture\.sanctuary\) && onGoBackWords\(question\)/);
  });
});
