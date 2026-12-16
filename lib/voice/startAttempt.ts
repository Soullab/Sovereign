/**
 * Web voice start attempts.
 *
 * WHY THIS EXISTS (2026-12-14, Mac Safari)
 * ----------------------------------------
 * The 2 s "ARMING" timer used to be armed at the top of startListening, BEFORE
 * getUserMedia. A member who took a few seconds to answer the microphone prompt
 * (or whose browser was slow to grant) tripped MIC_ARMING_TIMEOUT while the grant
 * was still pending; the attempt then carried on and called recognition.start()
 * anyway, so the start and the timeout reported opposite things.
 *
 * Two rules, made testable here:
 *  1. The timer measures the recognizer starting. It is armed only after the mic
 *     grant has resolved.
 *  2. An attempt that has been invalidated (timed out, or superseded by a newer
 *     attempt) never goes on to call recognition.start().
 *
 * Pure and framework-agnostic: no React, no DOM.
 */

/** How long a started recognizer may take to confirm (onstart) before the attempt is treated as failed. */
export const START_CONFIRM_TIMEOUT_MS = 2000;

/** Monotonic attempt tokens. Only the newest, not-yet-invalidated attempt is current. */
export class StartAttemptTracker {
  private latest = 0;
  private invalidatedUpTo = 0;
  private epochCount = 0;

  /**
   * Advances on every stop / unmount (cancelAll). Anything scheduled earlier (a retry timer)
   * compares epochs at fire time, so a timer that outlives a stop is a no-op.
   */
  get epoch(): number {
    return this.epochCount;
  }

  /** Begin a new attempt; every older attempt becomes stale. */
  begin(): number {
    this.latest += 1;
    return this.latest;
  }

  /** The newest token, or 0 before the first attempt. */
  get current(): number {
    return this.latest;
  }

  isCurrent(token: number): boolean {
    return token === this.latest && token > this.invalidatedUpTo;
  }

  /** Member stop or unmount: invalidate the live attempt AND everything scheduled before now. */
  cancelAll(): void {
    this.invalidate();
    this.epochCount += 1;
  }

  /** Timed out or abandoned: the newest attempt (and all older ones) may no longer proceed. */
  invalidate(): void {
    this.invalidatedUpTo = this.latest;
  }
}

export type WebStartOutcome = 'started' | 'mic_unavailable' | 'stale' | 'start_failed';

export interface WebStartDeps {
  /** Is this attempt still the live one? */
  isCurrent: () => boolean;
  /**
   * Resolve true once the microphone grant (and audio pipeline) is ready, false if refused,
   * or 'stale' if the attempt was stopped / superseded while the grant was pending (the
   * granted stream has then already been released).
   */
  grantMic: () => Promise<boolean | 'stale'>;
  /** Arm the start-confirmation timer. Called only after the grant, before start. */
  armTimeout: () => void;
  /** Call recognition.start() through the lifecycle gate. Returns whether it started. */
  startRecognition: () => boolean;
}

/**
 * Run one web start: grant first, then arm the timer, then start — and never
 * start an attempt that went stale while the grant was pending.
 */
export async function runWebStartAttempt(deps: WebStartDeps): Promise<WebStartOutcome> {
  const granted = await deps.grantMic();
  if (granted === 'stale') return 'stale';
  if (!granted) return 'mic_unavailable';
  if (!deps.isCurrent()) return 'stale';
  deps.armTimeout();
  return deps.startRecognition() ? 'started' : 'start_failed';
}

/**
 * A grant that resolves after the attempt was stopped or superseded must not leave the
 * microphone open (the browser's mic indicator stays on). Stops the stream's tracks at once.
 * Returns true if it released the stream.
 */
export function releaseStreamIfStale(stream: MediaStream, isWanted: () => boolean): boolean {
  if (isWanted()) return false;
  try { stream.getTracks().forEach((t) => t.stop()); } catch { /* already ended */ }
  return true;
}

/**
 * A member tap while a start is in flight and still waiting on the microphone grant must
 * not be swallowed ("request in flight"): that is how a hung prompt makes the button dead.
 * It supersedes the hung attempt and starts fresh. No timer is added on the prompt itself
 * (the member may be reading it); only the tap ends the wait.
 */
export function shouldSupersedePendingAttempt(input: {
  source: string;
  inFlight: boolean;
  grantPending: boolean;
}): boolean {
  return input.source === 'user_tap' && input.inFlight && input.grantPending;
}
