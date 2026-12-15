/**
 * D7 — message counts within a conversation do not set processing depth.
 * Founder ruling 2026-12-14: replace the counts with what each message needs.
 */
jest.mock('../cognitiveProfileService', () => ({ getCognitiveProfile: jest.fn(async () => null) }));

import { maiaConversationRouter } from '../processingProfiles';

const route = async (message: string, turnCount: number) =>
  (await maiaConversationRouter.chooseProcessingProfile({ message, turnCount })).profile;

const TURNS = [1, 2, 3, 4, 5, 50];
const filler = 'I have been sitting with this for a long while and it will not settle. '.repeat(12);
const WOUND = `${filler}It is the pattern that keeps repeating.`;

describe('D7 · the same message gets the same depth at any point in a conversation', () => {
  it.each([
    ['a greeting', 'hello', 'FAST'],
    ['a short unpunctuated note', 'ok thanks', 'FAST'],
    ['an ordinary question', 'Can you tell me what you noticed there?', 'CORE'],
    ['a real-life topic', 'my family has been on my mind.', 'CORE'],
    ['a long core-wound disclosure', WOUND, 'CORE'],
    ['an explicit deep invitation', 'Will you take me deeper?', 'DEEP'],
  ])('%s: same depth at every turn', async (_label, message, expected) => {
    expect(WOUND.length).toBeGreaterThan(700);
    for (const turn of TURNS) expect(await route(message as string, turn)).toBe(expected);
  });

  it('a first turn is not held back to FAST for ordinary content', async () => {
    expect(await route('Something happened today that I want to think through.', 1)).toBe('CORE');
  });

  it('DEEP is not reached by a long disclosure alone, however long the conversation', async () => {
    expect(await route(WOUND, 500)).toBe('CORE');
  });
});
