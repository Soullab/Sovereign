import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('Writer Studio relational Develop guidance', () => {
  const develop = read('app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx');
  const css = read('app/dev/writers-studio-p4r1/p4r1-live.css');
  const ask = read('lib/manuscript/ask/developmentalAskReader.ts');
  const reader = read('lib/manuscript/developmentalReader/render.ts');
  const dance = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
  const controller = read('app/dev/writers-studio-pc3-live/P4R1DevelopController.tsx');

  it('puts a humane chapter read before advanced Develop machinery', () => {
    const arrival = develop.indexOf('p4r1-intent-arrival');
    const chapterReview = develop.indexOf('<ChapterReviewPanel', arrival);
    const more = develop.indexOf('More ways to explore', arrival);
    const attention = develop.indexOf('<AttentionMapPanel', arrival);
    expect(chapterReview).toBeGreaterThan(arrival);
    expect(more).toBeGreaterThan(chapterReview);
    expect(attention).toBeGreaterThan(more);
    expect(develop).toContain('Let MAIA read this chapter.');
    expect(develop).toContain('Read this chapter');
    expect(controller).toContain('begin-here: What is working — begin positively and specifically.');
    expect(develop).toContain('What may need attention');
    expect(develop).toContain('Where I’d start');
    expect(develop).toContain('Show me an edited version');
    expect(develop).toContain('Chapter scorecard');
    expect(controller).toContain('Respond directly to the writer as a perceptive, encouraging editor');
    expect(controller).toContain('The first thing the writer sees must build trust by naming one earned strength');
  });

  it('keeps saved chapter analysis available beyond the immediate tab', () => {
    expect(controller).toContain('window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key)');
    expect(controller).toContain('window.localStorage.setItem(key, raw)');
    expect(controller).toContain('window.localStorage.setItem(');
    expect(controller).toContain('writers-studio:chapter-review:v1');
  });

  it('treats each selected chapter as a distinct developmental subject', () => {
    expect(controller).toContain('const previousChapterRootRef = useRef<string | null>(null)');
    expect(controller).toContain('previousChapterRootRef.current = currentChapterRootId');
    expect(controller).toContain('setChapterReview(null)');
    expect(controller).toContain('setChapterBookFit(null)');
    expect(controller).toContain('setChapterMovement(null)');
  });

  it('lets chapter-root rail selections reveal the chapter review rather than cover it', () => {
    // The import gained `isConfirmedChapterRoot` on 2026-11-11 (03399abe2). What matters is that chapterSpanFor comes from the rebuild model.
    expect(develop).toMatch(/import \{[^}]*\bchapterSpanFor\b[^}]*\} from '@\/lib\/writersStudio\/rebuild\/model'/);
    expect(develop).toContain('const selectsChapterRoot = chapter?.root.draftSectionId === sectionId');
    expect(develop).toContain('setRailSelectionId(selectsChapterRoot ? null : sectionId)');
    expect(develop).toContain('ChapterReviewPanel own it');
  });

  it('turns the optional scorecard into a minimal high-leverage revision path', () => {
    expect(develop).toContain('Minimal path to 5/5');
    expect(develop).toContain('Start with the few changes that do the most work.');
    expect(develop).toContain('Light and moderate edits first. Major rewriting only if a smaller move cannot solve the problem.');
    expect(develop).toContain('Work on this');
    expect(controller).toContain('Create a writer-facing Minimal path to 5/5');
    expect(controller).toContain('A major rewrite is exceptional');
    expect(controller).toContain('Begin each notice with [Light], [Moderate], or [Heavy].');
    expect(develop).toContain('fixed to this chapter revision');
    expect(develop).not.toContain('Refresh chapter scorecard');
    expect(controller).toContain('writers-studio:chapter-scorecard:v1');
    expect(controller).toContain('cached.draftRevision === context.draftRevision');
    expect(controller).toContain('chapter-scorecard-previous:v1');
    expect(develop).toContain('Since the previous saved chapter revision');
    expect(develop).toContain('This is a craft comparison, not a grade');
    expect(develop).toContain('Moved upward on this rubric.');
    expect(develop).toContain('Held steady.');
    expect(develop).toContain('the revision may have traded something here');
  });

  it('continues from the first read into book-fit and chapter-movement questions', () => {
    expect(develop).toContain('How does this chapter fit the book?');
    expect(develop).toContain('Show me the chapter’s movement');
    expect(develop).toContain('data-chapter-book-fit');
    expect(develop).toContain('data-chapter-movement');
    expect(controller).toContain('The writer has asked how the currently reviewed chapter fits into the whole book.');
    expect(controller).toContain('Stay inside this chapter and describe its movement as an editor');
    expect(controller).toContain('What this chapter contributes to the whole book');
    expect(controller).toContain('strongest movement');
  });

  it('commissions the whole-manuscript synthesis as an editorial pass, not an abstract dashboard', () => {
    expect(controller).toContain('writers-studio:editorial-pass:v1');
    expect(controller).toContain('MAIA is reading through the manuscript for edit opportunities');
    /* The commission text moved, unchanged, into the one runner every room uses (2026-11-11); the law it guards is the same. */
    const runner = require('node:fs').readFileSync(require('node:path').join(process.cwd(), 'lib/writersStudio/studio/editorialPassRequest.ts'), 'utf8');
    expect(controller).toContain('runEditorialPass(');
    expect(runner).toContain('Make an editorial pass through this whole manuscript from macro to micro.');
    expect(runner).toContain('clarification, compression, expansion, transition, reordering, repetition, voice, pacing');
    expect(runner).toContain('Do not rewrite the prose yet.');
  });

  it('makes edit options explicit once the writer reaches a passage', () => {
    expect(dance).toContain('<b>Show edit options</b>');
    expect(dance).toContain('Nothing changes until you apply one.');
    expect(dance).toContain('Show revision options');
  });

  it('gives a selected chapter plain, relational choices and an explicit chapter read', () => {
    expect(develop).toContain('Talk with MAIA first');
    expect(develop).toContain('Read this ${props.scope.kind === \'chapter\' ? \'chapter\' : \'section\'} for ${LABEL[activeField]}');
    expect(develop).toContain('How is this shaped?');
    expect(develop).toContain('What keeps returning?');
    expect(develop).toContain('How might a reader meet this?');
  });

  // Design pass (founder go-ahead 2026-11-05): MAIA's own observation now comes FIRST, in her
  // voice; the template lead and "See the saved reading in full" fold are superseded.
  it('foregrounds MAIA’s own observation, with a plain label and one next step', () => {
    expect(develop).toContain('Something is returning here');
    expect(develop).toContain('<p>{observation.observation}</p>');
    expect(develop).not.toContain('See the saved reading in full');
    expect(develop).toContain('Talk about this passage');
    expect(develop).toContain('Explain it plainly');
    expect(develop).toContain('Talk with me about it');
  });

  it('keeps MAIA visibly related to the selected observation before a model call', () => {
    expect(develop).toContain('{selectedObservation ? <span>With this observation</span> : null}');
    expect(develop).toContain('p4r1-observation-maia-ready');
  });
  it('routes observation dialogue through the guided MAIA translation law', () => {
    expect(ask).toContain("editorialDirective('guided')");
    expect(ask).toContain('Talk with the writer, not at them.');
    expect(ask).toContain("DEVELOPMENTAL_ASKER_VERSION = 'ws2-07e-02'");
  });

  it('makes future saved readings writer-facing instead of taxonomy-facing', () => {
    expect(reader).toContain('Write as MAIA noticing something WITH a writer');
    expect(reader).toContain('The taxonomy belongs in metadata');
    expect(reader).toContain("READER_VERSION = 'DEVELOPMENTAL-READER-09'");
  });

  it('pins colors to Studio variables so night mode cannot fall back to native black', () => {
    expect(css).toContain('Theme-safe text: no native/button black may leak into the night surfaces.');
    expect(css).toContain('.p4r1-root .p4r1-developmental-options button,');
    expect(css).toContain('color:var(--fr-ink)');
  });

  it('shows a facts-only chapter shape before asking MAIA to read Structure', () => {
    expect(develop).toContain("activeField === 'structure' && props.scope.kind === 'chapter'");
    expect(develop).toContain('<ChapterShape manuscriptId={props.manuscriptId} sections={props.sections} scope={props.scope} />');
    expect(develop).toContain('ingestion cut is never');
    expect(develop).toContain('Explicit structure preserved by the manuscript');
    expect(develop).toContain('Import details');
    expect(develop).toContain('level unconfirmed');
    expect(develop).toContain('Restore chapter structure');
    expect(develop).toContain('some of their levels were lost in import');
    expect(reader).toContain('SECTION IDS AND POSITIONS ARE TECHNICAL EVIDENCE COORDINATES, NOT AUTHORSHIP');
    expect(develop).toContain('Opening epigraph');
    expect(develop).toContain('words in this chapter span');
    expect(css).toContain('.p4r1-root .p4r1-chapter-outline');
  });
});
