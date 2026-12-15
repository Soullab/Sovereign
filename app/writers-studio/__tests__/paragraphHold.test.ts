import fs from 'fs';
import path from 'path';

const read = (name: string) => fs.readFileSync(path.join(process.cwd(), name), 'utf8');

describe('Paragraph hold (founder walk 2026-12-15)', () => {
  const hold = read('app/dev/writers-studio-pc3-live/ParagraphHold.tsx');
  const view = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');

  test('holding is only a page selection: it never sends anything to MAIA', () => {
    expect(hold).not.toMatch(/apiFetch|fetch\(|askClient|onSend/);
    expect(hold).toContain('selection.addRange(range)');
  });

  test('one click holds a paragraph; Shift-click extends within the same section', () => {
    expect(hold).toContain("prior.paragraph.closest('[data-write-editor]') === editor");
    expect(hold).toContain("event.shiftKey && prior?.kind === 'ta' && prior.area === spot.area");
  });

  test('the mark lives in the margin and leaves touch to the device', () => {
    expect(hold).toContain("if (event.pointerType === 'touch') return;");
    expect(hold).toContain('left: Math.round(spot.textLeft - 30)');
  });

  test('the gesture counts as the writer’s own, so Ask MAIA can appear', () => {
    expect(view).toContain('<ParagraphHold onGesture={() => { selectedByHand.current = true; }}');
  });

  test('the whole-chapter page (one textarea per section) is held and offered too', () => {
    expect(hold).toContain("'[data-whole-manuscript-section] textarea'");
    expect(hold).toContain('spot.area.setSelectionRange(start, end)');
    expect(view).toContain('askPlace(picked.rect, picked.range) : askBesideArea()');
  });

  test('Ask MAIA stands beside the visible part of a passage taller than the page', () => {
    expect(view).toContain('if (seenBottom - seenTop < 4) return null;');
    expect(view).not.toContain('if (rect.bottom < 40 || rect.top > window.innerHeight - 40) return null;');
  });
});
