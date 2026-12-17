/**
 * Where Stripe sends a member back after checkout.
 *
 * The address comes from configuration only: the server's APP_URL, or the
 * fixed public origin when APP_URL is unset or unusable. It never comes from
 * the request (Origin or Host headers), so a checkout page always returns to
 * Soullab (#1819).
 */

export const DEFAULT_RETURN_ORIGIN = 'https://soullab.life';

export function checkoutReturnOrigin(env: Record<string, string | undefined> = process.env): string {
  const configured = env.APP_URL?.trim();
  if (!configured) return DEFAULT_RETURN_ORIGIN;
  try {
    const url = new URL(configured);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
  } catch {
    // fall through
  }
  console.warn('[checkout] APP_URL is not a usable http(s) URL; using the default return origin');
  return DEFAULT_RETURN_ORIGIN;
}
