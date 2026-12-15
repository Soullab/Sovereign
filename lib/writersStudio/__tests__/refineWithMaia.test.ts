import fs from 'fs';
import path from 'path';
import { asksForNext, parseRefineList, stopChanged, stopQuestion, stripRefineMarkers, verifyStops, REFINE_INSTRUCTION } from '../refineWithMaia';
import { parseStudioActions } from '../studioActions';

const body = 'Mastery is the old story; participation is the new one. Fire is the spark of becoming.';

describe('Refine with MAIA (founder 2026-12-15)', () => {
  const reply = [
    'I looked for places where creative agency reads as control. I found two; I did not examine the epigraphs.',
    '[[studio:walk:sec-1|Mastery is the old story]]',
    '[[studio:walk:sec-1|“Fire is the spark of becoming.”]]',
    '[[studio:walk-focus:agency as participation]]',
  ].join('\n');

  it('reads her list in order with its focus, and the writer never sees the markers', () => {
    const list = parseRefineList(reply);
    expect(list.focus).toBe('agency as participation');
    expect(list.stops.map((s) => s.words)).toEqual(['Mastery is the old story', 'Fire is the spark of becoming.']);
    expect(stripRefineMarkers(reply)).not.toMatch(/\[\[/);
    expect(parseStudioActions(reply, 'work-conversation').text).not.toMatch(/\[\[|walk/);
  });

  it('keeps only passages whose exact words are on the page now', () => {
    const list = parseRefineList(reply + '\n[[studio:walk:sec-1|words that are nowhere in this chapter]]');
    const { kept, unfound } = verifyStops(list.stops, (id) => (id === 'sec-1' ? body : undefined));
    expect(kept).toHaveLength(2);
    expect(unfound).toBe(1);
    expect(stopChanged(kept[0], () => body.replace('Mastery', 'Command'))).toBe(true);
    expect(stopChanged(kept[1], () => body)).toBe(false);
  });

  it('carries the focus and place into each question, so the writer never repeats them', () => {
    const q = stopQuestion({ focus: 'agency as participation', stops: [{ sectionId: 'sec-1', words: 'Mastery is the old story' }], at: 0, unfound: 0 });
    expect(q).toContain('agency as participation');
    expect(q).toContain('passage 1 of 1');
    expect(q).toContain('If it is already right, say so');
  });

  it('moves on only on the writer’s own words for going on', () => {
    for (const yes of ['Next', 'next.', "Let's move on", 'Let’s move on.', 'OK, next one', 'move on']) expect(asksForNext(yes)).toBe(true);
    for (const no of ['What comes next in the chapter?', 'Let’s move on to the ending of this paragraph and rework it', 'next to the fire']) expect(asksForNext(no)).toBe(false);
  });

  it('she is told to list only words she can see, to say what she did not examine, and that the writer decides', () => {
    expect(REFINE_INSTRUCTION).toMatch(/Only list passages whose words you can see/);
    expect(REFINE_INSTRUCTION).toMatch(/what you did not examine/);
    expect(REFINE_INSTRUCTION).toMatch(/say plainly when it is already right/);
    expect(REFINE_INSTRUCTION).toMatch(/The writer decides/);
  });

  it('only the room that walks says so, and nothing reaches the page by itself', () => {
    const conv = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/canvas/WorkConversation.tsx'), 'utf8');
    const view = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');
    const reader = fs.readFileSync(path.join(process.cwd(), 'lib/manuscript/ask/askReader.ts'), 'utf8');
    expect(conv).toMatch(/onRefineList \? \{ refine: true \}/);
    expect(reader).toMatch(/ctx\.refine !== true \? \[\] : \[REFINE_INSTRUCTION, ''\]/);
    expect(view).toMatch(/onRefineList=\{startRefine\}/);
    const walk = view.slice(view.indexOf('const holdStop'), view.indexOf('const previousStop'));
    expect(walk).not.toMatch(/applyRevision|acceptVersion|saveSection|onKeepWords/);
  });
});
