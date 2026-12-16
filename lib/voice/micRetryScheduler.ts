/**
 * Fires the one bounded automatic retry of a recoverable mic loss — and only if nothing has
 * changed since it was scheduled.
 *
 * Security review 2026-12-14: a retry timer (or a late arming timeout that scheduled one) used
 * to outlive a member's stop or an unmount, and restarted the mic through a forceOverride that
 * bypasses the push-to-talk / hands-free gates. At fire time the retry now requires: the
 * component still mounted, the start epoch unchanged (no stop since scheduling), and the
 * caller's own "still wanted and idle" check.
 */
export interface MicRetryDeps {
  /** Advances on every stop / unmount. */
  epoch: () => number;
  isMounted: () => boolean;
  /**
   * Why the retry must not run now, or null to go ahead:
   *  - not_wanted: the member no longer wants the mic;
   *  - maia_busy: MAIA is speaking/thinking (hands-free resumes after her turn);
   *  - start_in_progress: another start is running or the mic is already live (it answers for itself);
   *  - hidden: the page is in the background (a retry there would open the mic unseen).
   */
  declineReason: () => MicRetryDeclineReason | null;
  restart: () => void;
  /** Called with the reason when a retry declines, so nothing is dropped without a trace. */
  onDeclined?: (reason: MicRetryDeclineReason) => void;
}

export type MicRetryDeclineReason = 'not_wanted' | 'maia_busy' | 'start_in_progress' | 'hidden';

export class MicRetryScheduler {
  private handle: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: MicRetryDeps) {}

  schedule(delayMs: number): void {
    this.cancel();
    const scheduledEpoch = this.deps.epoch();
    this.handle = setTimeout(() => {
      this.handle = null;
      if (!this.deps.isMounted()) return;
      if (this.deps.epoch() !== scheduledEpoch) return;
      const reason = this.deps.declineReason();
      if (reason) {
        this.deps.onDeclined?.(reason);
        return;
      }
      this.deps.restart();
    }, delayMs);
  }

  cancel(): void {
    if (this.handle != null) {
      clearTimeout(this.handle);
      this.handle = null;
    }
  }
}
