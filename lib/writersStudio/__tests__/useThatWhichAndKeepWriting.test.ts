/**
 * Real-MAIA walk 2026-12-16, two stuck points not covered by the live Talk-line routes (5a4bdd5ea):
 *  - "Quieter, please" was answered without a new offer, and "use that" then placed the older one.
 *    "use that" never places wording the writer did not just see: once the conversation has moved on, it asks which.
 *  - Only × led back to writing on the passage path. "Just keep writing" is named there, and the caret goes back to the
 *    manuscript just after the passage (Kelly 2026-12-17).
 */
import fs from 'fs';
import path from 'path';
import { asksToUseExample, WHICH_WORDING_NOTICE } from '@/lib/writersStudio/exampleOrigin';

const live = path.join(process.cwd(), 'app/dev/writers-studio-pc3-live');
const view = fs.readFileSync(path.join(live, 'P4R1Pc3WriteEditView.tsx'), 'utf8');
const controller = fs.readFileSync(path.join(live, 'P4R1WriteEditController.tsx'), 'utf8');
const panel = fs.readFileSync(path.join(live, 'EditorialDancePanel.tsx'), 'utf8');
const conversation = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');

describe('"use that" never places wording the writer did not just see', () => {
  it('the room asks which once the conversation has moved on since its latest offer, before anything is placed', () => {
    const handler = panel.slice(panel.indexOf('useByWordsRef.current = (typed: string): boolean => {'));
    expect(handler).toContain('if (turns.indexOf(latestVersionTurn!) < turns.length - 1) { setLocalMessage(WHICH_WORDING_NOTICE); return true; }');
    expect(handler.indexOf('WHICH_WORDING_NOTICE')).toBeLessThan(handler.indexOf('void useVersion(latest, own);'));
  });

  it('a MAIA reply without an offer makes the page-light offer stale, and words never use a stale offer', () => {
    expect(conversation).toContain('else onReplyWithoutOffer?.();');
    expect(controller).toMatch(/onMaiaReplyWithoutOffer=\{\(\) => setMaiaAct\(\(was\) => was && was\.act\.kind === 'offer' && was\.phase === 'offered' && !was\.stale/);
    expect(view).toContain('maiaActNow.current?.stale !== true && useAgreed()');
  });

  it('⛔ "don\'t use that" and questions never count as "use that"', () => {
    for (const said of ["don't use that", 'do not use that', 'use that?', 'I like that']) expect(asksToUseExample(said)).toBe(false);
    expect(asksToUseExample('use that')).toBe(true);
    expect(WHICH_WORDING_NOTICE).toMatch(/^Which wording do you mean\?/);
  });
});

describe('"Just keep writing" on the passage path', () => {
  it('sits with the passage, closes the conversation and returns the caret to the manuscript after the passage', () => {
    expect(view).toMatch(/data-keep-writing onClick=\{keepWriting\}[\s\S]{0,400}Just keep writing/);
    expect(view.indexOf('data-keep-writing')).toBeGreaterThan(view.indexOf('{passagePanel}'));
    const keep = view.slice(view.indexOf('const keepWriting = () => {'), view.indexOf('const setPassageAside = () => {'));
    expect(keep).toContain('closeCompanion();');
    expect(keep).toContain('editor.focus({ preventScroll: true });');
    expect(keep).toContain('caret.setStart(node, at + passage.length);');
    // ⛔ It never writes to the page.
    expect(keep).not.toMatch(/textContent\s*=|insertText|execCommand|innerHTML/);
  });
});
