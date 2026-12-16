import {
  StartAttemptTracker,
  runWebStartAttempt,
  releaseStreamIfStale,
  shouldSupersedePendingAttempt,
} from '../startAttempt';
import { MicRetryScheduler } from '../micRetryScheduler';

/**
 * Fix 1 — the 2 s arming timer must measure the recognizer starting, not the
 * member's slow microphone grant. A timed-out attempt must never go on to call
 * recognition.start().
 */
describe('runWebStartAttempt — arming timer starts only after the mic grant', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('a slow grant (5 s) does not trip the 2 s timer and the start proceeds', async () => {
    const tracker = new StartAttemptTracker();
    const token = tracker.begin();
    const log: string[] = [];
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const run = runWebStartAttempt({
      isCurrent: () => tracker.isCurrent(token),
      grantMic: () => new Promise<boolean>((resolve) => setTimeout(() => { log.push('granted'); resolve(true); }, 5000)),
      armTimeout: () => {
        log.push('armed');
        timer = setTimeout(() => { timedOut = true; tracker.invalidate(); }, 2000);
      },
      startRecognition: () => { log.push('start'); return true; },
    });

    await jest.advanceTimersByTimeAsync(4999);
    expect(log).toEqual([]);          // nothing armed while the grant is pending
    expect(timedOut).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await expect(run).resolves.toBe('started');
    expect(log).toEqual(['granted', 'armed', 'start']); // armed AFTER grant, BEFORE start
    expect(timedOut).toBe(false);
    if (timer) clearTimeout(timer);
  });

  it('an attempt that timed out or was superseded during the grant never calls start()', async () => {
    const tracker = new StartAttemptTracker();
    const token = tracker.begin();
    const start = jest.fn(() => true);
    const arm = jest.fn();

    const run = runWebStartAttempt({
      isCurrent: () => tracker.isCurrent(token),
      grantMic: async () => { tracker.invalidate(); return true; }, // timed out / superseded while waiting
      armTimeout: arm,
      startRecognition: start,
    });

    await expect(run).resolves.toBe('stale');
    expect(start).not.toHaveBeenCalled();
    expect(arm).not.toHaveBeenCalled();
  });

  it('a newer attempt makes the older token stale', () => {
    const tracker = new StartAttemptTracker();
    const first = tracker.begin();
    const second = tracker.begin();
    expect(tracker.isCurrent(first)).toBe(false);
    expect(tracker.isCurrent(second)).toBe(true);
    tracker.invalidate();
    expect(tracker.isCurrent(second)).toBe(false);
  });

  it('a refused grant reports mic_unavailable and arms nothing', async () => {
    const tracker = new StartAttemptTracker();
    const token = tracker.begin();
    const arm = jest.fn();
    const start = jest.fn(() => true);
    const out = await runWebStartAttempt({
      isCurrent: () => tracker.isCurrent(token),
      grantMic: async () => false,
      armTimeout: arm,
      startRecognition: start,
    });
    expect(out).toBe('mic_unavailable');
    expect(arm).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('a failed start() is reported as start_failed', async () => {
    const tracker = new StartAttemptTracker();
    const token = tracker.begin();
    const out = await runWebStartAttempt({
      isCurrent: () => tracker.isCurrent(token),
      grantMic: async () => true,
      armTimeout: () => {},
      startRecognition: () => false,
    });
    expect(out).toBe('start_failed');
  });
});

describe('stop / unmount / tap during a start (security review 2026-12-14)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('cancelAll() (stop or unmount) invalidates the attempt and advances the epoch', () => {
    const t = new StartAttemptTracker();
    const token = t.begin();
    const before = t.epoch;
    t.cancelAll();
    expect(t.isCurrent(token)).toBe(false);
    expect(t.epoch).toBe(before + 1);
    const next = t.begin();            // a fresh tap after the stop works
    expect(t.isCurrent(next)).toBe(true);
    expect(t.epoch).toBe(before + 1);  // begin() does not move the epoch
  });

  it('a grant that resolves "stale" (stopped while pending) neither arms nor starts', async () => {
    const arm = jest.fn();
    const start = jest.fn(() => true);
    const out = await runWebStartAttempt({
      isCurrent: () => true,
      grantMic: async () => 'stale',
      armTimeout: arm,
      startRecognition: start,
    });
    expect(out).toBe('stale');
    expect(arm).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('1: stop during ARMING -> the late arming timeout schedules no retry and no getUserMedia', async () => {
    const t = new StartAttemptTracker();
    const getUserMedia = jest.fn(async () => true);
    const restart = jest.fn();
    const scheduler = new MicRetryScheduler({
      epoch: () => t.epoch, isMounted: () => true, declineReason: () => null, restart,
    });
    const token = t.begin();
    let armingTimer: ReturnType<typeof setTimeout> | null = null;

    await runWebStartAttempt({
      isCurrent: () => t.isCurrent(token),
      grantMic: getUserMedia,
      armTimeout: () => {
        armingTimer = setTimeout(() => {
          if (!t.isCurrent(token)) return;           // what the component's timer does
          t.invalidate();
          scheduler.schedule(500);
        }, 2000);
      },
      startRecognition: () => true,
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // member stops while ARMING: invalidate, clear the arming timer, cancel the scheduler
    t.cancelAll();
    if (armingTimer) clearTimeout(armingTimer);
    scheduler.cancel();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(restart).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);   // no second acquisition
  });

  it('1: even if the arming timer is NOT cleared, a timer that fires after stop is a no-op', async () => {
    const t = new StartAttemptTracker();
    const restart = jest.fn();
    const scheduler = new MicRetryScheduler({
      epoch: () => t.epoch, isMounted: () => true, declineReason: () => null, restart,
    });
    const token = t.begin();
    setTimeout(() => {
      if (!t.isCurrent(token)) return;
      t.invalidate();
      scheduler.schedule(500);
    }, 2000);
    t.cancelAll();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(restart).not.toHaveBeenCalled();
  });

  it('3: a grant that resolves after stop releases the stream at once', () => {
    const stop = jest.fn();
    const stream = { getTracks: () => [{ stop }, { stop }] } as unknown as MediaStream;
    expect(releaseStreamIfStale(stream, () => false)).toBe(true);
    expect(stop).toHaveBeenCalledTimes(2);

    const keep = jest.fn();
    const live = { getTracks: () => [{ stop: keep }] } as unknown as MediaStream;
    expect(releaseStreamIfStale(live, () => true)).toBe(false);
    expect(keep).not.toHaveBeenCalled();
  });

  it('3: stop while the grant is pending -> late grant never starts recognition', async () => {
    const t = new StartAttemptTracker();
    const token = t.begin();
    const start = jest.fn(() => true);
    let resolveGrant!: (v: boolean | 'stale') => void;
    const run = runWebStartAttempt({
      isCurrent: () => t.isCurrent(token),
      grantMic: () => new Promise((r) => { resolveGrant = r; }),
      armTimeout: () => {},
      startRecognition: start,
    });
    t.cancelAll();            // stop / unmount
    resolveGrant(true);       // grant arrives late
    await expect(run).resolves.toBe('stale');
    expect(start).not.toHaveBeenCalled();
  });

  it('4: a tap while ARMING with a hung grant supersedes it and starts fresh; the old one stays dead', async () => {
    expect(shouldSupersedePendingAttempt({ source: 'user_tap', inFlight: true, grantPending: true })).toBe(true);
    expect(shouldSupersedePendingAttempt({ source: 'user_tap', inFlight: true, grantPending: false })).toBe(false);
    expect(shouldSupersedePendingAttempt({ source: 'capture_recovery', inFlight: true, grantPending: true })).toBe(false);
    expect(shouldSupersedePendingAttempt({ source: 'user_tap', inFlight: false, grantPending: true })).toBe(false);

    const t = new StartAttemptTracker();
    const first = t.begin();
    const startFirst = jest.fn(() => true);
    let resolveFirst!: (v: boolean) => void;
    const runFirst = runWebStartAttempt({
      isCurrent: () => t.isCurrent(first),
      grantMic: () => new Promise<boolean>((r) => { resolveFirst = r; }),
      armTimeout: () => {},
      startRecognition: startFirst,
    });

    // tap: invalidate the hung attempt, begin a new one
    t.invalidate();
    const second = t.begin();
    const startSecond = jest.fn(() => true);
    const outSecond = await runWebStartAttempt({
      isCurrent: () => t.isCurrent(second),
      grantMic: async () => true,
      armTimeout: () => {},
      startRecognition: startSecond,
    });
    expect(outSecond).toBe('started');

    resolveFirst(true);       // the old prompt finally answers
    await expect(runFirst).resolves.toBe('stale');
    expect(startFirst).not.toHaveBeenCalled();
    expect(startSecond).toHaveBeenCalledTimes(1);
  });
});
