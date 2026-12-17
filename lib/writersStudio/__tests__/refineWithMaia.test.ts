import fs from 'fs';
import path from 'path';
import { asksForWalk, isChapterOne, moveFound, parseWalkAt, REFINE_ELSEWHERE_INSTRUCTION, REFINE_INSTRUCTION, REFINE_START_INSTRUCTION } from '../refineWithMaia';
import { parseStudioActions } from '../studioActions';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const body = 'Mastery is the old story; participation is the new one. Fire is the spark of becoming.';

/* Founder direction 2026-12-15 ("It doesn't focus me, guide me, direct me… one issue at a time until they are all cleared up"):
   the walk is a conversation MAIA leads; the page follows her deliberate move. */
describe('Refine with MAIA — a conversation the page follows', () => {
  const reply = [
    'I looked for places where creative agency reads as control and found three. The first is the opening promise.',
    'Mastery is the old story — it sets the reader above the world. Would participation serve you better here?',
    '[[studio:walk-at:sec-1|1/3|Mastery is the old story]]',
  ].join('\n');

  it('the turn that asks for a walk ends with the demand to start it', () => {
    expect(asksForWalk('Find passages where agency reads as control, and take me through them one at a time.')).toBe(true);
    expect(asksForWalk('Walk me through the weak quotes')).toBe(true);
    expect(asksForWalk('What do you think of this paragraph?')).toBe(false);
    expect(read('lib/manuscript/ask/askReader.ts')).toMatch(/ctx\.refine === true && ctx\.sanctuary !== true && ctx\.room !== 'develop' && ctx\.room !== 'review' && isChapterOne\(ctx\.facts\.locus\?\.label\) && asksForWalk\(question\)/);
  });

  it('Try this on my page goes only to words the writer holds (founder walk 2026-12-15)', () => {
    expect(read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx')).toMatch(/if \(!props\.held\) \{ setPassageNotice\(TRY_NEEDS_HOLD_NOTICE\); return; \}/);
  });

  it('the passage box keeps its size for a long passage (founder walk 2026-12-15)', () => {
    expect(read('app/writers-studio/full-redesign/notebook.css')).toMatch(/\.p4r1-editorial \.ws-stage-passage > p:not\(\.ws-stage-studio-note\) \{ max-height: 26vh; overflow-y: auto;/);
  });

  it('resolution before progression; MAIA offers the exact correction and the Use that path (founder walk 2026-12-15)', () => {
    expect(REFINE_INSTRUCTION).toMatch(/Resolution comes before progression/);
    expect(REFINE_INSTRUCTION).toMatch(/Never tell the writer to make the change themselves/);
    expect(REFINE_INSTRUCTION).toMatch(/needs no "adapted" label/);
    expect(read('lib/manuscript/ask/askReader.ts')).toMatch(/Never answer that you cannot put anything on their page/);
  });

  it('requests to MAIA are never offered for the page', () => {
    const { isRequestToMaia } = require('../refineWithMaia');
    expect(isRequestToMaia('Take me through every quotation in this chapter that has an issue, one at a time.')).toBe(true);
    expect(isRequestToMaia('Use that. Next quotation.')).toBe(true);
    expect(isRequestToMaia('If it needs correction and edit can you do it for me after offering a example?')).toBe(true);
    expect(isRequestToMaia('The fire leapt higher as the night closed in around us.')).toBe(false);
    expect(read('app/writers-studio/canvas/WorkConversation.tsx')).toMatch(/!isCarriedNote\(t\.body\) && !isRequestToMaia\(t\.body\)/);
  });

  it('Write has Larger / Smaller for MAIA (founder walk 2026-12-15)', () => {
    expect(read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx')).toMatch(/data-maia-expand-toggle="true"/);
  });

  it('MAIA brings the passage; the writer never fetches it (founder walk 2026-12-15)', () => {
    const ask = read('lib/manuscript/ask/askReader.ts');
    expect(ask).toMatch(/you bring the passage; the writer never fetches it/);
    expect(ask).toMatch(/Never ask the writer to select words, press "Ask MAIA"/);
  });
});
