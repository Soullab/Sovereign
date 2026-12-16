/**
 * Holding "Listening" across a planned recognizer recycle.
 *
 * The web recognizer ends on its own about every 8 s of quiet and is rebuilt ~0.3 s
 * later. onend used to tell the parent "stopped" immediately, so the button flickered
 * to "Tap to Speak" and back. When onend has scheduled that restart, the hold keeps
 * the parent's state as it was and waits for onstart to confirm.
 *
 * The hold is bounded. If the restart is not confirmed in time it stops claiming to
 * listen AND says so (onUnconfirmed), so a slow restart can never end in a silent idle.
 *
 * Pure: timers are injectable.
 */
export interface HoldTimers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const defaultTimers: HoldTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** How long after the restart delay the recognizer may take to confirm onstart. */
export const RESTART_CONFIRM_GRACE_MS = 3000;

export class ListeningHold {
  private handle: unknown = null;
  private isHeld = false;

  constructor(
    /** Tell the parent listening has stopped. */
    private readonly emitStopped: () => void,
    /** The restart never confirmed: tell the member. Called after emitStopped. */
    private readonly onUnconfirmed: () => void,
    private readonly timers: HoldTimers = defaultTimers,
  ) {}

  get held(): boolean {
    return this.isHeld;
  }

  /** A restart is scheduled; keep the label as-is for up to holdMs. */
  begin(holdMs: number): void {
    this.cancelTimer();
    this.isHeld = true;
    this.handle = this.timers.set(() => {
      this.handle = null;
      if (!this.isHeld) return;
      this.isHeld = false;
      this.emitStopped();
      this.onUnconfirmed();
    }, holdMs);
  }

  /** onstart arrived: the recycle completed, nothing to report. */
  confirm(): void {
    this.cancelTimer();
    this.isHeld = false;
  }

  /** The owner reports the stop itself (explicit stop, capture loss): just drop the hold. */
  cancel(): void {
    this.cancelTimer();
    this.isHeld = false;
  }

  /**
   * Report stopped only if the hold is still pending and recording is not live. A late
   * "conditions changed" must not repeat a stop the hold already reported, nor contradict a
   * recognizer that has since started. Returns whether it reported.
   */
  stopIfStillHeld(recordingLive: boolean): boolean {
    if (!this.isHeld || recordingLive) return false;
    this.stopNow();
    return true;
  }

  /** Not a recycle (or it was abandoned): report stopped now. */
  stopNow(): void {
    this.cancelTimer();
    this.isHeld = false;
    this.emitStopped();
  }

  private cancelTimer(): void {
    if (this.handle != null) {
      this.timers.clear(this.handle);
      this.handle = null;
    }
  }
}
