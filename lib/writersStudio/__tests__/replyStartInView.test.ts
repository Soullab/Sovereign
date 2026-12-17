/**
 * Real walk 2026-12-17: a long reply with its card was scrolled to the end, so MAIA's opening sat above the panel's top.
 * The stage still follows the conversation to its end, and when the newest turn is MAIA's, her reply starts in view.
 */
import fs from 'fs';
import path from 'path';

const src = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx'), 'utf8');
const effect = src.slice(src.indexOf("if (!props.stage) return;\n    const end = stageEndRef.current;"), src.indexOf('const [postureNudge, setPostureNudge]'));

describe('the newest reply starts in view', () => {
  it('follows the conversation to its end first', () => {
    expect(effect).toContain("end?.scrollIntoView?.({ block: 'end' });");
  });
  it('then brings the start of MAIA\'s newest reply into view when it sits above the top', () => {
    expect(effect).toContain(`li[data-turn-speaker="maia"]:not([data-stage-gate]):not([data-stage-opening])`);
    expect(effect).toContain('if (above > 0) scroller.scrollTop -= above + 8;');
  });
  it('⛔ leaves the view at the end while MAIA is working, while the writer\'s words are pending, or after the writer\'s own turn', () => {
    expect(effect).toContain("if (!end || props.busy || props.pendingQuestion || latest?.speaker !== 'maia') return;");
  });
  it('⛔ moves only the conversation\'s own scrolling box, never the page', () => {
    expect(effect).toContain('/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)');
    expect(effect).not.toContain('window.scroll');
  });
});
