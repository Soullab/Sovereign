import { ListeningHold } from '../listeningHold';

/**
 * Fix 6 — across the planned ~8 s recognizer recycle the label stays "Listening":
 * the parent is not told "stopped" for the ~0.3 s between onend and the next onstart.
 * Fix 5 — a slow automatic restart ends in listening or a visible message.
 */
describe('ListeningHold', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const make = () => {
    const stopped = jest.fn();
    const unconfirmed = jest.fn();
    const hold = new ListeningHold(stopped, unconfirmed);
    return { hold, stopped, unconfirmed };
  };

  it('planned recycle: onend -> 300 ms -> onstart never reports stopped (no flicker)', () => {
    const { hold, stopped, unconfirmed } = make();
    hold.begin(300 + 3000);       // onend scheduled a restart
    expect(hold.held).toBe(true);
    jest.advanceTimersByTime(300); // restart fires
    hold.confirm();                // onstart
    jest.advanceTimersByTime(60_000);
    expect(stopped).not.toHaveBeenCalled();
    expect(unconfirmed).not.toHaveBeenCalled();
    expect(hold.held).toBe(false);
  });

  it('a restart that never confirms ends in a visible message, not silent idle', () => {
    const { hold, stopped, unconfirmed } = make();
    hold.begin(3300);
    jest.advanceTimersByTime(3299);
    expect(stopped).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(stopped).toHaveBeenCalledTimes(1);      // listening is no longer claimed...
    expect(unconfirmed).toHaveBeenCalledTimes(1);  // ...and the member is told
    jest.advanceTimersByTime(60_000);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
  });

  it('stopNow() reports stopped immediately and cancels the hold (not a recycle after all)', () => {
    const { hold, stopped, unconfirmed } = make();
    hold.begin(3300);
    hold.stopNow();
    expect(stopped).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(10_000);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(unconfirmed).not.toHaveBeenCalled();
  });

  it('cancel() drops the hold without reporting or messaging (the owner already reported the stop)', () => {
    const { hold, stopped, unconfirmed } = make();
    hold.begin(3300);
    hold.cancel();
    jest.advanceTimersByTime(10_000);
    expect(stopped).not.toHaveBeenCalled();
    expect(unconfirmed).not.toHaveBeenCalled();
    expect(hold.held).toBe(false);
  });

  it('D: stopIfStillHeld reports stopped only while held and not live', () => {
    const { hold, stopped } = make();
    expect(hold.stopIfStillHeld(false)).toBe(false);   // never held
    hold.begin(3300);
    expect(hold.stopIfStillHeld(true)).toBe(false);    // recording is live: leave it
    expect(stopped).not.toHaveBeenCalled();
    expect(hold.stopIfStillHeld(false)).toBe(true);    // held and not live: report
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(hold.stopIfStillHeld(false)).toBe(false);   // already reported: no duplicate
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('D: after the hold expired (stopped already reported) a late "conditions changed" adds nothing', () => {
    const { hold, stopped } = make();
    hold.begin(100);
    jest.advanceTimersByTime(100);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(hold.stopIfStillHeld(false)).toBe(false);
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('stopNow() with no hold still reports stopped (ordinary end)', () => {
    const { hold, stopped } = make();
    hold.stopNow();
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('begin() twice does not stack timers', () => {
    const { hold, stopped, unconfirmed } = make();
    hold.begin(1000);
    hold.begin(1000);
    jest.advanceTimersByTime(1000);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(unconfirmed).toHaveBeenCalledTimes(1);
  });

  it('confirm() without a hold is a no-op', () => {
    const { hold, stopped } = make();
    hold.confirm();
    expect(stopped).not.toHaveBeenCalled();
  });
});
