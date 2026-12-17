/**
 * Real walk 2026-12-17: after "I like that, but could it be a touch quieter?" MAIA revised the original rather than the
 * writer's offered wording, and her reply described a comma while the card removed "slowly".
 */
import { conversationTurnInstruction } from '@/lib/writersStudio/conversationTurn';

describe('MAIA works on the draft the writer means, and says what her wording changes', () => {
  const text = conversationTurnInstruction();
  it('asks which wording when "that" could be more than one version', () => {
    expect(text).toContain('ask me which one in one short question before you offer anything');
    expect(text).toContain('the passage as written, my own wording, or one you offered');
  });
  it('describes exactly the change her offered wording makes, and nothing else', () => {
    expect(text).toContain('describe exactly the change your offered wording makes, in the words I will see changed, and nothing else');
  });
  it('⛔ keeps the writer\'s own words exact when they ask to use them', () => {
    expect(text).toContain('offer my words exactly as I wrote them');
  });
  it('⛔ asks only when it is unclear, so a plain request still gets wording', () => {
    expect(text).toContain('and it is not plain which one I mean');
    expect(text).toContain('Do not make them answer a question first');
  });
});
