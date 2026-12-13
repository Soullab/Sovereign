/**
 * MAIA turn allowance — per-member usage limits for the MAIA conversation
 * route (/api/sovereign/app/maia/list) and the MAIA voice route
 * (/api/sovereign/app/maia/voice).
 *
 * Generous access within sustainable boundaries. Three bounds, all per member,
 * all decided from counts, never from what a member says:
 *
 *   1. Daily allowance — the existing dignity pause (DAILY_TURN_PAUSE). Text and
 *      voice share it: every saved member turn is counted once, whichever
 *      surface saved it, and the voice route reads the same count.
 *   2. Short-burst limit — the existing durable rate limiter, keyed by member
 *      id. It sits far above any human conversational pace; it exists so one
 *      account cannot drive the model continuously.
 *   3. Length — conversational messages keep the canonical composer limit
 *      (lib/maia/textInputLimits). Transcript modes, which the composer leaves
 *      open, get a ceiling sized to a long recorded session.
 *
 * Privacy: nothing here reads, stores or logs message content. The daily count
 * is the existing `usage_daily.text_turns` integer; the burst limiter keeps a
 * member id, a counter and timestamps in `auth_rate_limits`.
 *
 * Adjusting: change DEFAULT_MAIA_TURN_ALLOWANCE (one place, reviewed). The
 * daily pause can also be suspended with the existing admin switch
 * `system_settings.limits_disabled`. The burst and length bounds stay on.
 *
 * Tier seam: resolveMaiaTurnAllowance() returns one allowance for every member.
 * Whether allowances should ever differ by membership is an open founder
 * question (MAIA's relational quality is never a premium feature; FD-1 and
 * MKT-D5). Do not branch on tier here without that ruling.
 */

import { checkRateLimit } from '@/lib/auth/rateLimiter';
import { maiaTextInputLimitForMode } from '@/lib/maia/textInputLimits';
import { DAILY_TURN_PAUSE, DAILY_TURN_PAUSE_MESSAGE, LimitsEnforcer } from './LimitsEnforcer';

export interface MaiaTurnAllowance {
  /** Member turns per UTC day, shared by text and voice. */
  readonly dailyTurns: number;
  /** Turns per member inside the rate limiter's window (15 minutes). */
  readonly burstTurns: number;
  /** Voice syntheses per member inside the same window. */
  readonly burstVoice: number;
  /** Ceiling for transcript modes the composer leaves open (scribe, session). */
  readonly transcriptMaxChars: number;
  /** Longest reply text the voice route will synthesize in one request. */
  readonly voiceTextMaxChars: number;
}

export const DEFAULT_MAIA_TURN_ALLOWANCE: MaiaTurnAllowance = Object.freeze({
  // Founder-ruled dignity pause (MKT-D5, 2026-11-30) — already in force on /between.
  dailyTurns: DAILY_TURN_PAUSE,
  // One turn every 7.5 seconds, sustained for 15 minutes. A spoken exchange,
  // MAIA's reply included, takes several times longer than that.
  burstTurns: 120,
  burstVoice: 120,
  // Roughly a two-to-three-hour recorded session, and inside the model's context.
  transcriptMaxChars: 500_000,
  // Well above MAIA's longest replies.
  voiceTextMaxChars: 20_000,
});

/**
 * The allowance for a member. One allowance for everyone today — see the tier
 * seam note above. The parameter is the seam; it is deliberately unused.
 */
export function resolveMaiaTurnAllowance(_memberId: string): MaiaTurnAllowance {
  return DEFAULT_MAIA_TURN_ALLOWANCE;
}

export const MAIA_LIMIT_MESSAGES = Object.freeze({
  daily: DAILY_TURN_PAUSE_MESSAGE,
  burst: 'Taking a short pause to stay grounded. You can continue in a few minutes.',
  length: 'This message is longer than MAIA can read in one turn. Please share it in smaller parts.',
  voiceLength: 'This reply is longer than MAIA can voice in one go. The full text is here to read.',
});

export type MaiaLimitKind = 'daily' | 'burst';

export type MaiaAllowanceDecision =
  | { allowed: true }
  | { allowed: false; kind: MaiaLimitKind; message: string; retryAfterSeconds: number | null };

/** Length bound for a member message on the conversation route. */
export function maiaMessageWithinLimit(
  message: string,
  mode: string | undefined,
  allowance: MaiaTurnAllowance = DEFAULT_MAIA_TURN_ALLOWANCE,
): boolean {
  const limit = maiaTextInputLimitForMode(mode) ?? allowance.transcriptMaxChars;
  return message.length <= limit;
}

/** Length bound for reply text on the voice route. */
export function maiaVoiceTextWithinLimit(
  text: string,
  allowance: MaiaTurnAllowance = DEFAULT_MAIA_TURN_ALLOWANCE,
): boolean {
  return text.length <= allowance.voiceTextMaxChars;
}

/**
 * Decide whether a member may take one more MAIA turn (surface 'text') or one
 * more voice synthesis (surface 'voice'). Call it BEFORE any model or voice
 * provider call.
 *
 * `currentTurnCounted`: the conversation route saves the member's words before
 * this check (F1 durability), and that save is what counts the turn. Pass true
 * then, so the turn being decided is not counted against itself.
 *
 * Daily is read first and spends nothing. The burst limiter is consulted only
 * when the daily allowance still has room, so a paused member does not also
 * accrue burst attempts.
 */
export async function checkMaiaTurnAllowance(params: {
  memberId: string;
  surface: 'text' | 'voice';
  currentTurnCounted?: boolean;
}): Promise<MaiaAllowanceDecision> {
  const { memberId, surface, currentTurnCounted = false } = params;
  const allowance = resolveMaiaTurnAllowance(memberId);

  try {
    if (!(await LimitsEnforcer.limitsSuspended())) {
      const used = await LimitsEnforcer.dailyTurnsUsed(memberId);
      // Text: the turn being decided must fit. Voice: it voices a reply to a turn
      // that already fit, so it pauses only once the member is past the allowance.
      const paused = surface === 'text'
        ? Math.max(0, used - (currentTurnCounted ? 1 : 0)) >= allowance.dailyTurns
        : used > allowance.dailyTurns;
      if (paused) {
        return { allowed: false, kind: 'daily', message: MAIA_LIMIT_MESSAGES.daily, retryAfterSeconds: null };
      }
    }

    const burst = await checkRateLimit(
      memberId,
      'member_id',
      surface === 'text' ? 'maia/turn' : 'maia/voice',
      { maxAttempts: surface === 'text' ? allowance.burstTurns : allowance.burstVoice },
    );
    if (!burst.allowed) {
      return {
        allowed: false,
        kind: 'burst',
        message: MAIA_LIMIT_MESSAGES.burst,
        retryAfterSeconds: burst.retryAfterSeconds ?? null,
      };
    }
    return { allowed: true };
  } catch (error) {
    // Both stores already degrade on their own (the daily count reads 0; the
    // rate limiter applies its bounded in-process ceiling). Anything else is
    // unexpected: keep the member's conversation going and say so in the log.
    console.warn('[MaiaTurnAllowance] allowance check failed; allowing this turn:', (error as Error)?.message);
    return { allowed: true };
  }
}
