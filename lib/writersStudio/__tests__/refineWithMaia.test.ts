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

  it('reads her move, and the writer never sees the marker', () => {
    expect(parseWalkAt(reply)).toEqual({ sectionId: 'sec-1', at: 1, of: 3, words: 'Mastery is the old story' });
    expect(parseStudioActions(reply, 'work-conversation').text).not.toMatch(/\[\[|walk-at/);
    expect(parseWalkAt('[[studio:walk-at:sec-1|2/?|Fire is the spark of becoming.]]')?.of).toBeNull();
    expect(parseWalkAt('She mentions Mastery is the old story without moving.')).toBeNull();
    expect(parseWalkAt('[[studio:walk-at:sec-1|4/3|Mastery is the old story]]')).toBeNull();
  });

  it('the page follows only to words that stand on the page now', () => {
    const move = parseWalkAt(reply)!;
    expect(moveFound(move, (id) => (id === 'sec-1' ? body : undefined))).toBe(true);
    expect(moveFound(move, () => body.replace('Mastery', 'Command'))).toBe(false);
    expect(moveFound(move, () => undefined)).toBe(false);
  });

  it('MAIA leads, is pliant, holds the place, and moves the page only on a deliberate turn', () => {
    expect(REFINE_INSTRUCTION).toMatch(/one passage at a time, most important first/);
    expect(REFINE_INSTRUCTION).toMatch(/Be pliant/);
    expect(REFINE_INSTRUCTION).toMatch(/every instance/);
    expect(REFINE_INSTRUCTION).toMatch(/the most important few/);
    expect(REFINE_INSTRUCTION).toMatch(/open discovery/);
    expect(REFINE_INSTRUCTION).toMatch(/Hold their place in any unfinished focus/);
    expect(REFINE_INSTRUCTION).toMatch(/Never write the marker for a passage you only mention/);
    expect(REFINE_INSTRUCTION).toMatch(/ask before suggesting another pass; sometimes the chapter is complete/);
    expect(REFINE_START_INSTRUCTION).toMatch(/take the first one now/);
    expect(REFINE_ELSEWHERE_INSTRUCTION).toMatch(/Do not write walk markers/);
  });

  it('the turn that asks for a walk ends with the demand to start it', () => {
    expect(asksForWalk('Find passages where agency reads as control, and take me through them one at a time.')).toBe(true);
    expect(asksForWalk('Walk me through the weak quotes')).toBe(true);
    expect(asksForWalk('What do you think of this paragraph?')).toBe(false);
    expect(read('lib/manuscript/ask/askReader.ts')).toMatch(/ctx\.refine === true && ctx\.sanctuary !== true && isChapterOne\(ctx\.facts\.locus\?\.label\) && asksForWalk\(question\)/);
  });

  it('Chapter 1 only (founder ruling "Yes, lock it"): the page moves only to passages there', () => {
    expect(isChapterOne('Chapter 1: The Journey Begins')).toBe(true);
    expect(isChapterOne('Chapter One')).toBe(true);
    expect(isChapterOne('Chapter 12')).toBe(false);
    expect(isChapterOne('Section 1')).toBe(false);
    const view = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    const follow = view.slice(view.indexOf('const followWalk'), view.indexOf('const lastPassageWords'));
    expect(follow).toMatch(/if \(!isChapterOne\(/);
    expect(follow).toMatch(/if \(!moveFound\(/);
    expect(follow).toMatch(/PASSAGE_HANDOFF_EVENT/);
    /* No bar, no Begin, no question sent by the Studio: MAIA has already spoken. */
    expect(view).not.toMatch(/data-refine-begin|data-refine-next|setRefineOffer/);
    expect(follow).not.toMatch(/setTalkAsked/);
  });

  it('a move is taken only from a reply that arrives while the conversation is open', () => {
    const conv = read('app/writers-studio/canvas/WorkConversation.tsx');
    expect(conv).toMatch(/const move = parseWalkAt\(t\.body\);\n\s*if \(move\) onWalkAt\(move\);/);
    expect(conv).toMatch(/onWalkAt \? \{ refine: true \}/);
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

  it('the page follows her first quotation when she leaves out her marker; requests are never offered for the page', () => {
    const { quotedSpans, isRequestToMaia } = require('../refineWithMaia');
    expect(quotedSpans('The first is the epigraph: "The Soul should always stand ajar, ready to welcome." Then more.')).toEqual(['The Soul should always stand ajar, ready to welcome.']);
    expect(isRequestToMaia('Take me through every quotation in this chapter that has an issue, one at a time.')).toBe(true);
    expect(isRequestToMaia('Use that. Next quotation.')).toBe(true);
    expect(isRequestToMaia('If it needs correction and edit can you do it for me after offering a example?')).toBe(true);
    expect(isRequestToMaia('The fire leapt higher as the night closed in around us.')).toBe(false);
    expect(read('app/writers-studio/canvas/WorkConversation.tsx')).toMatch(/!isCarriedNote\(t\.body\) && !isRequestToMaia\(t\.body\)/);
  });

  it('Write has Larger / Smaller for MAIA (founder walk 2026-12-15)', () => {
    expect(read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx')).toMatch(/data-maia-expand-toggle="true"/);
  });

  it('the page finds the passage MAIA works on in her own words, whatever her quoting (founder walk 2026-12-15)', () => {
    const { findPassageInReply } = require('../refineWithMaia');
    const chapter = 'In this place, built of love and creative life force, may we come to experience what is here now.\nThe Soul should always stand ajar, ready to welcome the ecstatic experience. — Emily Dickinson\nThe night air was crisp with the scent of pine and the fire was low.';
    // No marker, no quotation marks, a different capital, a passing echo of another line first.
    const reply = 'Your invocation speaks of love and creative life force. The epigraph is the one to settle: the soul should always stand ajar, ready to welcome the ecstatic experience — the second half is not in the poem.';
    expect(findPassageInReply(reply, chapter)).toBe('The Soul should always stand ajar, ready to welcome the ecstatic experience. — Emily Dickinson');
    expect(findPassageInReply('Nothing from the chapter is quoted here at all.', chapter)).toBeNull();
    const view = read('app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx');
    expect(view).toMatch(/findPassageInReply\(move\.reply, body\)/);
    expect(read('app/writers-studio/canvas/WorkConversation.tsx')).toMatch(/else if \(sectionId\) onWalkAt\(\{ sectionId, at: 0, of: null, words: '', reply: t\.body \}\);/);
  });

  it('MAIA brings the passage; the writer never fetches it (founder walk 2026-12-15)', () => {
    const ask = read('lib/manuscript/ask/askReader.ts');
    expect(ask).toMatch(/you bring the passage; the writer never fetches it/);
    expect(ask).toMatch(/Never ask the writer to select words, press "Ask MAIA"/);
  });
});
