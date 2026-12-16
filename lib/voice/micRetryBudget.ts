/**
 * Bounded automatic retry for recoverable microphone losses.
 *
 * WHY THIS EXISTS (2026-12-14)
 * ----------------------------
 * A start timeout (MIC_ARMING_TIMEOUT) or a lost track (MIC_TRACK_ENDED) used to be
 * reported as a generic warning, and the parent turned hands-free OFF for any
 * non-info status. After MAIA's next reply, restart was then refused as
 * 'push_to_talk_awaits_tap': one slow grant ended the conversation.
 *
 * These two causes are usually transient, so they are retried automatically — but
 * only a small, time-windowed number of times, so a genuinely dead microphone cannot
 * loop. Past the bound, hands-free goes off and the member is told.
 *
 * Fatal recognition refusals (not-allowed, service-not-allowed) are NOT recoverable
 * here and never auto-retry: retrying a refusal cannot change the answer.
 *
 * Pure: time is passed in.
 */

/** Automatic retries allowed within one window. */
export const MIC_RETRY_MAX = 2;
/**
 * Automatic retries allowed per listening session (until the member taps again), whatever
 * the window or any result in between. A flapping mic cannot retry forever.
 */
export const MIC_RETRY_LIFETIME_MAX = 4;
/** Retries older than this no longer count against the budget. */
export const MIC_RETRY_WINDOW_MS = 20_000;
/** Pause before each retry, scaled by the attempt number. */
export const MIC_RETRY_BASE_DELAY_MS = 500;

export type RecoverableMicCause = 'MIC_ARMING_TIMEOUT' | 'MIC_TRACK_ENDED' | 'MIC_RESTART_UNCONFIRMED';

export function isRecoverableMicCause(cause: string): cause is RecoverableMicCause {
  return cause === 'MIC_ARMING_TIMEOUT' || cause === 'MIC_TRACK_ENDED' || cause === 'MIC_RESTART_UNCONFIRMED';
}

export class MicRetryBudget {
  private stamps: number[] = [];
  private lifetime = 0;

  constructor(
    private readonly max: number = MIC_RETRY_MAX,
    private readonly windowMs: number = MIC_RETRY_WINDOW_MS,
    private readonly lifetimeMax: number = MIC_RETRY_LIFETIME_MAX,
  ) {}

  private prune(now: number): void {
    this.stamps = this.stamps.filter((t) => now - t < this.windowMs);
  }

  /** Retries spent inside the current window. */
  used(now: number): number {
    this.prune(now);
    return this.stamps.length;
  }

  /** Spend one retry if any remain. */
  consume(now: number): { allowed: boolean; attempt: number } {
    this.prune(now);
    if (this.lifetime >= this.lifetimeMax) return { allowed: false, attempt: this.stamps.length };
    if (this.stamps.length >= this.max) return { allowed: false, attempt: this.stamps.length };
    this.stamps.push(now);
    this.lifetime += 1;
    return { allowed: true, attempt: this.stamps.length };
  }

  /** A real recognition result proves the mic works; the WINDOW counts afresh (not the lifetime cap). */
  reset(): void {
    this.stamps = [];
  }

  /** The member tapped to speak again: a new listening session, a new lifetime budget. */
  resetSession(): void {
    this.stamps = [];
    this.lifetime = 0;
  }
}

export type MicLossResponse =
  | { action: 'retry'; attempt: number; delayMs: number; turnHandsFreeOff: false; surface: false }
  | { action: 'give_up'; turnHandsFreeOff: true; surface: true };

/**
 * What to do about a microphone loss. Returns null for any cause that is not a
 * recoverable one: the caller keeps its existing handling.
 */
export function decideMicLossResponse(
  cause: string,
  budget: MicRetryBudget,
  now: number,
  opts: { handsFree: boolean } = { handsFree: true },
): MicLossResponse | null {
  if (!isRecoverableMicCause(cause)) return null;
  // Push-to-talk: the member has not consented to MAIA re-opening the mic on its own. A visible
  // message and a wait for the next tap; no retry, and the budget is untouched.
  if (!opts.handsFree) return { action: 'give_up', turnHandsFreeOff: true, surface: true };
  const spent = budget.consume(now);
  if (spent.allowed) {
    return {
      action: 'retry',
      attempt: spent.attempt,
      delayMs: MIC_RETRY_BASE_DELAY_MS * spent.attempt,
      turnHandsFreeOff: false,
      surface: false,
    };
  }
  return { action: 'give_up', turnHandsFreeOff: true, surface: true };
}
