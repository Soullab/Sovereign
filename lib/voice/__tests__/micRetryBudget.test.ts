import {
  MIC_RETRY_LIFETIME_MAX,
  MIC_RETRY_MAX,
  MIC_RETRY_WINDOW_MS,
  MicRetryBudget,
  decideMicLossResponse,
  isRecoverableMicCause,
} from '../micRetryBudget';

/**
 * Fix 2 — a recoverable start timeout or track loss retries a bounded number of
 * times and does not turn hands-free off by itself. Past the bound, and only
 * then, hands-free goes off and the member is told.
 */
describe('micRetryBudget', () => {
  it('only the three recoverable causes are retryable', () => {
    expect(isRecoverableMicCause('MIC_ARMING_TIMEOUT')).toBe(true);
    expect(isRecoverableMicCause('MIC_TRACK_ENDED')).toBe(true);
    expect(isRecoverableMicCause('MIC_RESTART_UNCONFIRMED')).toBe(true);
    expect(isRecoverableMicCause('MIC_TRACK_MUTED')).toBe(false);
    expect(isRecoverableMicCause('RECOGNITION_NOT_ALLOWED')).toBe(false);
    expect(isRecoverableMicCause('NO_AUDIO_FRAMES')).toBe(false);
  });

  it('a retry does NOT turn hands-free off and says nothing to the parent', () => {
    const budget = new MicRetryBudget();
    const r = decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 1000);
    expect(r).toMatchObject({ action: 'retry', attempt: 1, turnHandsFreeOff: false, surface: false });
    expect(r && r.action === 'retry' && r.delayMs).toBeGreaterThan(0);
  });

  it('a track loss retries the same way', () => {
    const r = decideMicLossResponse('MIC_TRACK_ENDED', new MicRetryBudget(), 0);
    expect(r).toMatchObject({ action: 'retry', turnHandsFreeOff: false, surface: false });
  });

  it('after the bound: hands-free off AND a visible message', () => {
    const budget = new MicRetryBudget();
    for (let i = 0; i < MIC_RETRY_MAX; i++) {
      expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 1000 + i)?.action).toBe('retry');
    }
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 1100)).toEqual({
      action: 'give_up', turnHandsFreeOff: true, surface: true,
    });
  });

  it('a DEAD mic cannot loop: retries stop at the bound however long it keeps failing', () => {
    const budget = new MicRetryBudget();
    let now = 0;
    let retries = 0;
    // Every attempt fails (arming timeout then track loss, alternating), 2.5 s apart,
    // and the "loop" is only allowed to continue while the decision says retry.
    for (let i = 0; i < 50; i++) {
      now += 2500;
      const cause = i % 2 === 0 ? 'MIC_ARMING_TIMEOUT' : 'MIC_TRACK_ENDED';
      const r = decideMicLossResponse(cause, budget, now);
      if (r?.action !== 'retry') break;
      retries++;
    }
    expect(retries).toBe(MIC_RETRY_MAX);
    expect(retries).toBeLessThanOrEqual(2);
  });

  it('the budget is shared across both causes (not 2 + 2)', () => {
    const budget = new MicRetryBudget();
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 0)?.action).toBe('retry');
    expect(decideMicLossResponse('MIC_TRACK_ENDED', budget, 10)?.action).toBe('retry');
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 20)?.action).toBe('give_up');
  });

  it('old retries age out of the window, so a later unrelated hiccup gets a fresh budget', () => {
    const budget = new MicRetryBudget();
    decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 0);
    decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 10);
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 20)?.action).toBe('give_up');
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, MIC_RETRY_WINDOW_MS + 100)?.action).toBe('retry');
  });

  it('reset() restores the budget (a real recognition result proves the mic works)', () => {
    const budget = new MicRetryBudget();
    decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 0);
    decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 1);
    budget.reset();
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 2)?.action).toBe('retry');
  });

  it('non-recoverable causes are not decided here (null): fatal refusals never auto-retry', () => {
    const budget = new MicRetryBudget();
    expect(decideMicLossResponse('RECOGNITION_NOT_ALLOWED', budget, 0)).toBeNull();
    expect(decideMicLossResponse('RECOGNITION_SERVICE_NOT_ALLOWED', budget, 0)).toBeNull();
    expect(budget.used(0)).toBe(0);
  });

  it('6: a lifetime cap holds across window expiry and result resets, until the member taps again', () => {
    const budget = new MicRetryBudget();
    expect(MIC_RETRY_LIFETIME_MAX).toBe(4);
    let now = 0;
    let retries = 0;
    for (let i = 0; i < 40; i++) {
      now += MIC_RETRY_WINDOW_MS + 1;      // every retry has aged out of the window
      if (i % 2 === 0) budget.reset();      // and a "result" keeps resetting the window
      const r = decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, now);
      if (r?.action !== 'retry') break;
      retries++;
    }
    expect(retries).toBe(MIC_RETRY_LIFETIME_MAX);
    expect(decideMicLossResponse('MIC_TRACK_ENDED', budget, now + 1)?.action).toBe('give_up');
  });

  it('6: a member tap (resetSession) starts a new session budget', () => {
    const budget = new MicRetryBudget();
    for (let i = 0; i < MIC_RETRY_LIFETIME_MAX; i++) {
      budget.reset();
      decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, i * (MIC_RETRY_WINDOW_MS + 1));
    }
    budget.reset();
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 10 * MIC_RETRY_WINDOW_MS)?.action).toBe('give_up');
    budget.resetSession();
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 10 * MIC_RETRY_WINDOW_MS)?.action).toBe('retry');
  });

  it('E: an unconfirmed automatic restart spends the same budget, keeps hands-free, and only the give-up turns it off', () => {
    const budget = new MicRetryBudget();
    expect(decideMicLossResponse('MIC_RESTART_UNCONFIRMED', budget, 0)).toMatchObject({ action: 'retry', turnHandsFreeOff: false, surface: false });
    expect(decideMicLossResponse('MIC_RESTART_UNCONFIRMED', budget, 1)).toMatchObject({ action: 'retry' });
    expect(decideMicLossResponse('MIC_RESTART_UNCONFIRMED', budget, 2)).toEqual({ action: 'give_up', turnHandsFreeOff: true, surface: true });
  });

  it('B: push-to-talk never retries automatically: visible message, wait for a tap, budget untouched', () => {
    const budget = new MicRetryBudget();
    for (const cause of ['MIC_ARMING_TIMEOUT', 'MIC_TRACK_ENDED', 'MIC_RESTART_UNCONFIRMED']) {
      expect(decideMicLossResponse(cause, budget, 0, { handsFree: false })).toEqual({
        action: 'give_up', turnHandsFreeOff: true, surface: true,
      });
    }
    expect(budget.used(0)).toBe(0);
    // and hands-free (the default) still retries
    expect(decideMicLossResponse('MIC_ARMING_TIMEOUT', budget, 0, { handsFree: true })?.action).toBe('retry');
  });
});
