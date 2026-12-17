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
    expect(hold).toContain('left: Math.round(spot.textLeft - 36)');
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

describe('Stepping back shows the passage in its place (founder walk 2026-12-15)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { passageInPlace } = require('../../dev/writers-studio-pc3-live/DevelopStage');
  test('finds the sentence before and after the held passage', () => {
    const at = passageInPlace('Title page. Dedication here. I aspire to offer guidance. Take what resonates. The end.', 'I aspire to offer guidance.');
    expect(at).toEqual({ before: 'Dedication here.', after: 'Take what resonates.' });
  });
  test('a passage that is not in the section is not placed', () => {
    expect(passageInPlace('Something else entirely.', 'I aspire to offer guidance.')).toBeNull();
  });
});

describe('The whole book by default once allowed (founder "Build it", 2026-12-15, superseding per-question choice)', () => {
  const conv = read('app/writers-studio/canvas/WorkConversation.tsx');
  test('with the saved work allowed, the scope stays the whole book; without it, a whole-book question returns to here', () => {
    expect(conv).toContain("if (carryScope === 'whole_book' && !bookAllowed) setCarryScope('here');");
    expect(conv).toContain("setCarryScope(allowed ? 'whole_book' : 'here');");
  });
});

describe('Develop stays a conversation (founder 2026-12-15, "restore the quiet conversation")', () => {
  const conv = read('app/writers-studio/canvas/WorkConversation.tsx');
  const dev = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  test('the stage companion is quiet: secondary controls wait behind •••, which never turns into a ✕', () => {
    expect(dev).toMatch(/companion\n\s+quiet\n\s+more=\{maiaMoreOpen\}/);
    expect(dev).not.toContain("{maiaMoreOpen ? '✕' : '•••'}");
  });
  test('a question across the book is met with one plain offer that the writer’s press grants', () => {
    expect(conv).toContain('Let MAIA read {wholeScope}');
    expect(conv).toContain("setReadScope(manuscriptId, { action: 'grant', level: 'work' })");
    expect(conv).toContain('draft.toLowerCase().includes(`across ${acrossTitle.toLowerCase()}`)');
  });
});

describe('Room to read, and no silent narrowing (founder walk 2026-12-15)', () => {
  const conv = read('app/writers-studio/canvas/WorkConversation.tsx');
  const dev = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  test('a whole-book question sent with the offer unpressed asks once, instead of quietly reading only the passage', () => {
    expect(conv).toContain('if (companion && !pressed && offerWholeBook && hereChosenFor !== question) { setScopeAsk(true); return; }');
    expect(conv).toContain('How much should MAIA read for this question?'); expect(conv).toContain('Only where I am');
  });
  test('while talking, her chapter reading waits behind •••', () => {
    expect(dev).toContain("reading={stageReading.status === 'ready' && stageTalking && !maiaMoreOpen ? null");
  });
});

describe('MAIA’s conversation can be made larger and smaller (founder walk 2026-12-15)', () => {
  const dev = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  test('one button toggles it over most of the window; Escape returns it', () => {
    expect(dev).toContain('data-maia-expand-toggle="true"');
    expect(dev).toContain("onClick={() => setMaiaExpanded((v) => !v)}");
    expect(dev).toContain("if (e.key === 'Escape' && maiaExpanded)");
    expect(dev).toContain("position: 'fixed', inset: '4vh 5vw'");
  });
});

describe('Conversation never crosses into the manuscript unasked (founder walk 2026-12-15)', () => {
  const conv = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');
  it('names the placing act plainly and never offers it for a carried note', () => {
    expect(conv).toContain('Add to manuscript');
    expect(conv).not.toContain('<StudioText role="metadata" as="span">Keep my words</StudioText>');
    expect(conv).toContain("!isCarriedNote(t.body)");
    expect(conv).toMatch(/Coming back from the whole Work, with this:/);
  });
});

describe('The held passage stays the centre of attention (founder walk 2026-12-15)', () => {
  const hold = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/ParagraphHold.tsx'), 'utf8');
  const ctl = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/full-redesign/notebook.css'), 'utf8');
  it('reveals the passage above the panel after a hold, a triple-click, and Take me there', () => {
    expect(hold).toMatch(/Math\.min\(frame\.bottom, panelTop, barTop\)/);
    expect(hold).toMatch(/event\.detail < 3/);
    expect(ctl).toMatch(/revealPassageText\(d\.text\)/);
  });
  it('the margin bar is visible amber, and the Write panel reserves no empty foot', () => {
    expect(css).toMatch(/\.nb-hold::before[^}]*#d9a441/);
    expect(css).toMatch(/data-mode="write"\] aside\.fr-maia \.nb-companion-body \{ padding-bottom: 20px; \}/);
  });
});
