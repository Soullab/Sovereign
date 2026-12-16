jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/auth/rateLimiter', () => ({ checkRateLimit: jest.fn() }));

import { checkRateLimit } from '@/lib/auth/rateLimiter';
import { DAILY_TURN_PAUSE, LimitsEnforcer } from '@/lib/limits/LimitsEnforcer';
import {
  DEFAULT_MAIA_TURN_ALLOWANCE,
  MAIA_LIMIT_MESSAGES,
  checkMaiaTurnAllowance,
  maiaMessageWithinLimit,
  maiaVoiceTextWithinLimit,
  resolveMaiaTurnAllowance,
} from '@/lib/limits/maiaTurnAllowance';
import { MAX_MAIA_TEXT_INPUT_CHARS } from '@/lib/maia/textInputLimits';

const rate = checkRateLimit as jest.MockedFunction<typeof checkRateLimit>;
const MEMBER = '00000000-0000-4000-8000-000000000001';

let used = 0;
let suspended = false;

beforeEach(() => {
  used = 0;
  suspended = false;
  rate.mockReset();
  rate.mockResolvedValue({ allowed: true, remainingAttempts: 10, blockedUntil: null, retryAfterSeconds: null });
  jest.spyOn(LimitsEnforcer, 'dailyTurnsUsed').mockImplementation(async () => used);
  jest.spyOn(LimitsEnforcer, 'limitsSuspended').mockImplementation(async () => suspended);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('allowance parameters', () => {
  it('uses the founder-ruled daily pause, shared with /between', () => {
    expect(DEFAULT_MAIA_TURN_ALLOWANCE.dailyTurns).toBe(DAILY_TURN_PAUSE);
  });

  it('gives every member the same allowance (tier is a seam only)', () => {
    expect(resolveMaiaTurnAllowance(MEMBER)).toBe(DEFAULT_MAIA_TURN_ALLOWANCE);
    expect(resolveMaiaTurnAllowance('00000000-0000-4000-8000-000000000002')).toBe(DEFAULT_MAIA_TURN_ALLOWANCE);
  });

  it('is frozen, so it changes only by an edit to the defaults', () => {
    expect(Object.isFrozen(DEFAULT_MAIA_TURN_ALLOWANCE)).toBe(true);
  });

  it('speaks calmly, with no upgrade or payment language', () => {
    for (const text of Object.values(MAIA_LIMIT_MESSAGES)) {
      expect(text).not.toMatch(/upgrade|plan|subscri|pay|premium|member\+|buy|limit reached|error|minute|hour/i);
    }
  });
});

describe('daily allowance (shared text + voice)', () => {
  it('allows the turn that reaches the allowance and pauses the next', async () => {
    used = DAILY_TURN_PAUSE; // the current turn was already counted at save
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', currentTurnCounted: true }))
      .toEqual({ allowed: true });
    used = DAILY_TURN_PAUSE + 1;
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', currentTurnCounted: true }))
      .toEqual({ allowed: false, kind: 'daily', message: MAIA_LIMIT_MESSAGES.daily, retryAfterSeconds: null });
  });

  it('counts the current turn when it was not saved first (e.g. Sanctuary)', async () => {
    used = DAILY_TURN_PAUSE;
    const d = await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', currentTurnCounted: false });
    expect(d).toMatchObject({ allowed: false, kind: 'daily' });
  });

  it('voices a reply to the last allowed turn, then pauses voice too', async () => {
    used = DAILY_TURN_PAUSE;
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'voice' })).toEqual({ allowed: true });
    used = DAILY_TURN_PAUSE + 1;
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'voice' })).toMatchObject({ allowed: false, kind: 'daily' });
  });

  it('does not spend burst attempts while paused', async () => {
    used = DAILY_TURN_PAUSE + 5;
    await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', currentTurnCounted: true });
    expect(rate).not.toHaveBeenCalled();
  });

  it('honours the existing admin suspension for the daily pause only', async () => {
    suspended = true;
    used = DAILY_TURN_PAUSE * 3;
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text' })).toEqual({ allowed: true });
    expect(rate).toHaveBeenCalledTimes(1);
  });
});

describe('crisis safety', () => {
  it('never holds a clear crisis turn at the daily pause', async () => {
    used = DAILY_TURN_PAUSE * 2;
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', clearCrisis: true })).toEqual({ allowed: true });
  });

  it('still applies the burst limit to a clear crisis turn', async () => {
    rate.mockResolvedValue({ allowed: false, remainingAttempts: 0, blockedUntil: new Date(), retryAfterSeconds: 900 });
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text', clearCrisis: true })).toMatchObject({ allowed: false, kind: 'burst' });
  });
});

describe('short-burst limit', () => {
  it('keys the limiter by member id, separately for text and voice', async () => {
    await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text' });
    await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'voice' });
    expect(rate).toHaveBeenNthCalledWith(1, MEMBER, 'member_id', 'maia/turn', { maxAttempts: DEFAULT_MAIA_TURN_ALLOWANCE.burstTurns });
    expect(rate).toHaveBeenNthCalledWith(2, MEMBER, 'member_id', 'maia/voice', { maxAttempts: DEFAULT_MAIA_TURN_ALLOWANCE.burstVoice });
  });

  it('pauses with a retry time when the limiter blocks', async () => {
    rate.mockResolvedValue({ allowed: false, remainingAttempts: 0, blockedUntil: new Date(), retryAfterSeconds: 900 });
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text' }))
      .toEqual({ allowed: false, kind: 'burst', message: MAIA_LIMIT_MESSAGES.burst, retryAfterSeconds: 900 });
  });

  it('never receives message content', async () => {
    await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text' });
    expect(JSON.stringify(rate.mock.calls)).not.toMatch(/message|content|text/);
  });

  it('keeps the conversation going if the check itself throws', async () => {
    rate.mockRejectedValue(new Error('boom'));
    expect(await checkMaiaTurnAllowance({ memberId: MEMBER, surface: 'text' })).toEqual({ allowed: true });
  });
});

describe('length bounds', () => {
  it('keeps the canonical composer limit for conversation', () => {
    expect(maiaMessageWithinLimit('x'.repeat(MAX_MAIA_TEXT_INPUT_CHARS), 'dialogue')).toBe(true);
    expect(maiaMessageWithinLimit('x'.repeat(MAX_MAIA_TEXT_INPUT_CHARS + 1), 'dialogue')).toBe(false);
    expect(maiaMessageWithinLimit('x'.repeat(MAX_MAIA_TEXT_INPUT_CHARS + 1), undefined)).toBe(false);
  });

  it('gives transcript modes a long ceiling instead of none', () => {
    const max = DEFAULT_MAIA_TURN_ALLOWANCE.transcriptMaxChars;
    expect(max).toBeGreaterThan(MAX_MAIA_TEXT_INPUT_CHARS);
    expect(maiaMessageWithinLimit('x'.repeat(max), 'scribe')).toBe(true);
    expect(maiaMessageWithinLimit('x'.repeat(max + 1), 'scribe')).toBe(false);
    expect(maiaMessageWithinLimit('x'.repeat(max + 1), 'session')).toBe(false);
  });

  it('bounds voice text', () => {
    const max = DEFAULT_MAIA_TURN_ALLOWANCE.voiceTextMaxChars;
    expect(maiaVoiceTextWithinLimit('x'.repeat(max))).toBe(true);
    expect(maiaVoiceTextWithinLimit('x'.repeat(max + 1))).toBe(false);
  });
});
