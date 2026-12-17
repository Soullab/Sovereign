/**
 * D7 — message counts and past-turn scores do not set processing depth.
 * Founder rulings 2026-12-14/15: each message gets the depth it needs; DEEP follows an
 * explicit invitation in the message itself.
 */
const mockProfile = jest.fn();
jest.mock('../cognitiveProfileService', () => ({ getCognitiveProfile: (...a: unknown[]) => mockProfile(...a) }));

import { maiaConversationRouter } from '../processingProfiles';

const route = async (message: string, turnCount: number, userId?: string) =>
  (await maiaConversationRouter.chooseProcessingProfile({ message, turnCount, userId })).profile;

const TURNS = [1, 2, 3, 4, 5, 50];
const filler = 'I have been sitting with this for a long while and it will not settle. '.repeat(12);
const WOUND = `${filler}It is the pattern that keeps repeating.`;
const LONG_ORDINARY = `${'Something happened at work and I keep turning it over in my mind. '.repeat(8)}Can you help me think it through?`;

const FIELD_SAFE = { rollingAverage: 4.4, stability: 'ascending', bypassingFrequency: { spiritual: 0.1, intellectual: 0.1 }, communityCommonsEligible: true, deepWorkRecommended: true, fieldWorkSafe: true, window: 20, totalTurns: 40, turnsWithCognitiveTracking: 40 };

beforeEach(() => {
  mockProfile.mockReset();
  mockProfile.mockResolvedValue(null);
});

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

describe('D7 · a score built from past turns does not raise a message to DEEP', () => {
  it('the mocked field-safe profile is actually read for a member id (so the test is not vacuous)', async () => {
    mockProfile.mockResolvedValue(FIELD_SAFE);
    await route(LONG_ORDINARY, 3, 'member-1');
    expect(mockProfile).toHaveBeenCalledWith('member-1');
  });

  it('a field-safe member sending a long ordinary message stays on CORE', async () => {
    expect(LONG_ORDINARY.length).toBeGreaterThan(400);
    mockProfile.mockResolvedValue(FIELD_SAFE);
    for (const turn of TURNS) expect(await route(LONG_ORDINARY, turn, 'member-1')).toBe('CORE');
  });

  it('a field-safe member and a member with no profile get the same depth', async () => {
    mockProfile.mockResolvedValue(FIELD_SAFE);
    const withScore = await route(LONG_ORDINARY, 10, 'member-1');
    mockProfile.mockResolvedValue(null);
    expect(await route(LONG_ORDINARY, 10, 'member-2')).toBe(withScore);
  });

  it('an explicit invitation still reaches DEEP for a field-safe member', async () => {
    mockProfile.mockResolvedValue(FIELD_SAFE);
    expect(await route('Will you take me deeper?', 2, 'member-1')).toBe('DEEP');
  });
});

describe('D7 · a refusal is not an invitation', () => {
  it.each([
    "I don't want to do shadow work",
    'I do not want to do shadow work right now',
    "I'm not ready for shadow work",
    "I won't go deep with you today",
    "please don't take me deeper",
    "I'd rather not go deep with me today",
    "I don\u2019t want to do shadow work",
    "I can't do shadow work right now",
    "I'm not going to do shadow work today",
    "let's skip the shadow work",
    "I'm not up for shadow work",
    "I'm not interested in shadow work",
    'I want to avoid shadow work',
    "let's not do shadow work",
    'shadow work is not for me',
    'Shadow work? No thanks.',
    "I don't think that right now, with everything going on at home, I can manage shadow work",
    'what is shadow work?',
    'can you explain shadow work',
    'what does it mean to go deeper?',
  ])('%s does not reach DEEP', async (message) => {
    expect(await route(message, 5)).not.toBe('DEEP');
  });

  it.each([
    'I want to do shadow work',
    "I'm ready for shadow work",
    "I don't know where to start. Take me deeper.",
    "I don't have much time but go deep with me",
    "I'm done avoiding shadow work",
    'What is shadow work? Never mind, take me deeper.',
    "I'm not sure. Take me deeper.",
  ])('%s still invites DEEP', async (message) => {
    expect(await route(message, 5)).toBe('DEEP');
  });
});

describe('D7 · clauses and declines', () => {
  it.each([
    "why don't you take me deeper?",
    'no more small talk, take me deeper',
    "I've never felt so ready, take me deeper",
    "I can't stop thinking about my father, help me with my trauma",
    'can you help me with shadow work?',
  ])('%s invites DEEP', async (message) => {
    expect(await route(message, 5)).toBe('DEEP');
  });

  it.each([
    "I'm not doing shadow work today",
    "I'm not comfortable with shadow work",
    'what do you mean by shadow work?',
    'is shadow work safe?',
    'skip the shadow work',
    'no, not the shadow work, something else',
  ])('%s stays on CORE', async (message) => {
    expect(await route(message, 5)).toBe('CORE');
  });
});
