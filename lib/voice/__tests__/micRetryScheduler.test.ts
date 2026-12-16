import { MicRetryScheduler } from '../micRetryScheduler';

describe('MicRetryScheduler — a retry never outlives a stop or an unmount', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  type Reason = 'not_wanted' | 'maia_busy' | 'start_in_progress' | 'hidden';
  const make = (over: Partial<{ epoch: number; mounted: boolean; reason: Reason | null }> = {}) => {
    const state = { epoch: 0, mounted: true, reason: null as Reason | null, ...over };
    const restart = jest.fn();
    const onDeclined = jest.fn();
    const s = new MicRetryScheduler({
      epoch: () => state.epoch, isMounted: () => state.mounted,
      declineReason: () => state.reason, restart, onDeclined,
    });
    return { s, state, restart, onDeclined };
  };

  it('fires once when nothing changed', () => {
    const { s, restart } = make();
    s.schedule(500);
    jest.advanceTimersByTime(500);
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('2: unmounted at fire time -> no retry', () => {
    const { s, state, restart } = make();
    s.schedule(500);
    state.mounted = false;
    jest.advanceTimersByTime(5000);
    expect(restart).not.toHaveBeenCalled();
  });

  it('1: stop (epoch advanced) after scheduling -> no retry, even if cancel() were missed', () => {
    const { s, state, restart } = make();
    s.schedule(500);
    state.epoch += 1;
    jest.advanceTimersByTime(5000);
    expect(restart).not.toHaveBeenCalled();
  });

  it('cancel() drops a pending retry', () => {
    const { s, restart } = make();
    s.schedule(500);
    s.cancel();
    jest.advanceTimersByTime(5000);
    expect(restart).not.toHaveBeenCalled();
  });

  it('C: a retry that declines SAYS why (nothing is dropped silently)', () => {
    for (const reason of ['not_wanted', 'maia_busy', 'start_in_progress', 'hidden'] as const) {
      const { s, state, restart, onDeclined } = make();
      s.schedule(500);
      state.reason = reason;
      jest.advanceTimersByTime(5000);
      expect(restart).not.toHaveBeenCalled();
      expect(onDeclined).toHaveBeenCalledWith(reason);
    }
  });

  it('a stop or unmount is NOT reported as a decline (the member chose it)', () => {
    const { s, state, onDeclined } = make();
    s.schedule(500);
    state.epoch += 1;
    jest.advanceTimersByTime(5000);
    expect(onDeclined).not.toHaveBeenCalled();
  });

  it('scheduling twice keeps one timer', () => {
    const { s, restart } = make();
    s.schedule(500);
    s.schedule(500);
    jest.advanceTimersByTime(500);
    expect(restart).toHaveBeenCalledTimes(1);
  });
});
