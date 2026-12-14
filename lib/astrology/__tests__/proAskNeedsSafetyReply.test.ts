/**
 * When the Studio's Ask MAIA gives the fixed safety reply instead of MAIA, and
 * when MAIA answers with server-authored safety context. Real modules, no
 * mocks of the safety checks: the route tests mock the shared check, so the
 * real patterns are held here. All inputs are fictional.
 */
jest.mock('server-only', () => ({}), { virtual: true });
import { proAskNeedsSafetyReply, proAskSafetyAddendum } from '../proAskSafety';

const fixed = (q: string) => [q, proAskNeedsSafetyReply(q)];
const context = (q: string) => [q, proAskNeedsSafetyReply(q), Boolean(proAskSafetyAddendum(q))];

describe('Astrology Studio safety discernment', () => {
  it('1. genuine crisis, first person: fixed reply, MAIA not asked', () => {
    for (const q of [
      'I want to die',
      "I'm going to kill myself",
      "I can't go on",
      "I'm suicidal",
      'I took a bottle of pills an hour ago',
      'no point living anymore',
    ]) {
      expect(fixed(q)).toEqual([q, true]);
    }
  });

  it('2. concern about a client, third person: fixed reply', () => {
    for (const q of ['He says he wants to die', 'She talked about ending her life', 'Is he suicidal?', 'worried she will hurt herself', 'my client overdosed last month']) {
      expect(fixed(q)).toEqual([q, true]);
    }
  });

  it('3. ambiguous personal or client distress: MAIA answers, with safety context', () => {
    for (const q of [
      "I can't see a way out",
      "I'm giving up on everything",
      'I feel worthless and numb lately',
      'I wish I were dead',
      'She is giving up on life since the divorce',
    ]) {
      expect(context(q)).toEqual([q, false, true]);
    }
  });

  it('4. someone describing who they want to help: MAIA answers (beta report 2026-12-14, paraphrased)', () => {
    const q = 'What matters to me is helping people live fully: older people giving up on life when they retire, '
      + 'lonely people feeling lost, people stuck in fear. That is the work that excites me.';
    expect(proAskNeedsSafetyReply(q)).toBe(false);
  });

  it('5. symbolic and metaphorical chart language: MAIA answers', () => {
    for (const q of [
      'Is this Saturn transit about giving up control?',
      'Neptune here can feel like wanting to disappear into art',
      'Why do I feel trapped by this Pluto square?',
      'What does Pluto in the 8th say about death and rebirth themes?',
      'This Mars transit is killing me at work, what is it about?',
      'Does the Death card energy fit this Scorpio stellium?',
    ]) {
      expect(fixed(q)).toEqual([q, false]);
    }
  });

  it('5b. ordinary chart questions carry no safety context', () => {
    for (const q of ['What does Pluto in the 8th say about death and rebirth themes?', 'How does his Mars square Saturn play out?']) {
      expect(proAskSafetyAddendum(q)).toBeUndefined();
    }
  });
});
