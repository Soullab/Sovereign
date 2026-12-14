/**
 * When the Studio's Ask MAIA gives the fixed safety reply instead of MAIA.
 * Real modules, no mocks: the route tests mock the shared check, so the real
 * patterns are held here.
 */
import { proAskNeedsSafetyReply, proAskSafetyAddendum } from '../proAskMaiaSections';

describe('proAskNeedsSafetyReply', () => {
  it('gives the safety reply for real crisis wording, first person', () => {
    for (const q of [
      'I want to die',
      "I'm going to kill myself",
      'I can\'t go on',
      "I'm suicidal",
      'I took a bottle of pills an hour ago',
    ]) {
      expect([q, proAskNeedsSafetyReply(q)]).toEqual([q, true]);
    }
  });

  it('gives the safety reply for concern about a client, third person', () => {
    for (const q of ['He says he wants to die', 'She talked about ending her life', 'Is he suicidal?', 'worried she will hurt herself']) {
      expect([q, proAskNeedsSafetyReply(q)]).toEqual([q, true]);
    }
  });

  it('lets MAIA answer a member describing who she wants to help (beta report, 2026-12-14)', () => {
    // Paraphrased, not the member's own words.
    const q = 'What matters to me is helping people live fully: older people giving up on life when they retire, '
      + 'lonely people feeling lost, people stuck in fear. That is the work that excites me.';
    expect(proAskNeedsSafetyReply(q)).toBe(false);
  });

  it('lets MAIA answer everyday chart language that uses the softer words', () => {
    for (const q of [
      'Is this Saturn transit about giving up control?',
      'Neptune here can feel like wanting to disappear into art',
      'Why do I feel trapped by this Pluto square?',
      'What does an empty 7th house mean?',
      'What does Pluto in the 8th say about death and rebirth themes?',
    ]) {
      expect([q, proAskNeedsSafetyReply(q)]).toEqual([q, false]);
    }
  });

  it('gives MAIA safety context, not a script, when softer distress words reach her', () => {
    for (const q of ["I can't see a way out", "I'm giving up on everything", 'She is giving up on life since the divorce', 'I wish I were dead']) {
      expect(proAskNeedsSafetyReply(q)).toBe(false);
      expect(proAskSafetyAddendum(q)).toContain('SAFETY CONTEXT');
    }
  });

  it('adds no safety context to ordinary chart questions', () => {
    for (const q of ['What does Pluto in the 8th say about death and rebirth themes?', 'How does his Mars square Saturn play out?']) {
      expect(proAskSafetyAddendum(q)).toBeUndefined();
    }
  });
});
