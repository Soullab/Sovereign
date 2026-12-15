import { parseStudioActions, studioActionsInstruction } from '../studioActions';
import { asksToStepBack, MOVE_ON_QUESTION, splitUseThenMoveOn } from '../stepBack';

describe('MAIA takes the writer to a passage she found (founder walk 2026-12-15)', () => {
  test('a go-passage marker carries the chapter id and the exact words, and is removed from the reply', () => {
    const p = parseStudioActions('Let us start with the opening.\n[[studio:go-passage:abc_123|An invitation to reclaim your birthright.]]', 'work-conversation');
    expect(p.action?.id).toBe('go-passage');
    expect(p.target).toBe('abc_123');
    expect(p.words).toBe('An invitation to reclaim your birthright.');
    expect(p.text).toBe('Let us start with the opening.');
  });
  test('words may contain colons; quotation marks around them are dropped', () => {
    const p = parseStudioActions('[[studio:go-passage:s1|“Fire says: not yet, and waits.”]]', 'work-conversation');
    expect(p.words).toBe('Fire says: not yet, and waits.');
  });
  test('no id, no bar, or too few words is no button', () => {
    for (const m of ['[[studio:go-passage:|Some long enough words]]', '[[studio:go-passage:s1]]', '[[studio:go-passage:s1|short]]']) {
      expect(parseStudioActions(m, 'work-conversation').action).toBeNull();
    }
  });
  test('MAIA is told to quote exactly or ask, and to offer the next passage one at a time', () => {
    const say = studioActionsInstruction('work-conversation', { roomActs: true });
    expect(say).toContain('[[studio:go-passage:ID|exact sentence]]');
    expect(say).toContain('words you already quoted from the text earlier in this conversation'); expect(say).toContain('If you have neither, say which passage you mean and ask');
    expect(say).toContain('offer the next passage on your list the same way, one at a time');
  });
  test('"Let\'s move on" steps back with the move-on question', () => {
    expect(asksToStepBack('Let’s move on.')).toEqual({ question: MOVE_ON_QUESTION });
    expect(asksToStepBack('ok, move on')).toEqual({ question: MOVE_ON_QUESTION });
    expect(asksToStepBack('I don’t want to move on yet')).toBeNull();
  });
  test('"Use that. Let\'s move on." splits into the use phrase', () => {
    expect(splitUseThenMoveOn('Use that. Let’s move on.')).toEqual({ use: 'Use that' });
    expect(splitUseThenMoveOn("use that, let's move on")).toEqual({ use: 'use that' });
    expect(splitUseThenMoveOn('Let’s move on')).toBeNull();
  });
});
