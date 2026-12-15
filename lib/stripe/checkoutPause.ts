/**
 * Checkout pause — founder ruling 2026-12-15.
 *
 * New checkout sessions, subscriptions and payment intents are closed unless
 * CHECKOUT_ENABLED is exactly "1". Closed is the default, so an unset or
 * mistyped value keeps payments paused. Webhooks, cancellations and existing
 * records are not affected: only the creation of a new payment is refused.
 *
 * Read at call time so a container restart with a changed env is enough.
 */

export const CHECKOUT_PAUSED_MESSAGE = 'Payments are paused';

export function isCheckoutPaused(): boolean {
  return process.env.CHECKOUT_ENABLED !== '1';
}

export class CheckoutPausedError extends Error {
  constructor() {
    super(CHECKOUT_PAUSED_MESSAGE);
    this.name = 'CheckoutPausedError';
  }
}

/** For library code: throws before any Stripe call when payments are paused. */
export function assertCheckoutOpen(): void {
  if (isCheckoutPaused()) throw new CheckoutPausedError();
}
