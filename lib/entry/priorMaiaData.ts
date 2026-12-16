/**
 * Does this device hold evidence that someone has used MAIA here before?
 *
 * `/enter` uses the answer to choose between "Welcome back" and the new-user
 * door. The rule it inherited was "any localStorage key containing `maia`,
 * `explorer` or `beta`".
 *
 * THE DEFECT THIS ENCODES. `SubscriptionProvider` wraps the whole app and, on
 * first mount, writes a default guest record under `maia_user_subscription`
 * for every visitor (hooks/useSubscription.tsx). That key matches the rule, so
 * a fresh install was greeted with "Welcome back to Soullab", and "Start fresh"
 * could not stick: it cleared storage and the provider re-seeded the record at
 * once. Witnessed in the iOS Simulator on 2026-12-04.
 *
 * A record the app writes for everyone is not evidence about anyone, so the
 * guest record is not counted. A subscription record carrying any other id is
 * still counted, as is a record that cannot be read: when in doubt this stays
 * on the returning-user side, which is the behaviour it replaces.
 */

const PRIOR_DATA_MARKERS = ['maia', 'explorer', 'beta'] as const;

const SUBSCRIPTION_KEY = 'maia_user_subscription';
const GUEST_ID = 'guest';

function isGuestSubscriptionSeed(key: string, value: string | null | undefined): boolean {
  if (key !== SUBSCRIPTION_KEY || !value) return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { id?: unknown }).id === GUEST_ID
    );
  } catch {
    return false;
  }
}

export function hasPriorMaiaData(entries: Record<string, string | null | undefined>): boolean {
  return Object.keys(entries).some(
    key =>
      PRIOR_DATA_MARKERS.some(marker => key.includes(marker)) &&
      !isGuestSubscriptionSeed(key, entries[key]),
  );
}

/** Snapshot a Storage into the plain record `hasPriorMaiaData` reads. */
export function snapshotStorage(storage: Storage): Record<string, string | null> {
  const entries: Record<string, string | null> = {};
  for (const key of Object.keys(storage)) entries[key] = storage.getItem(key);
  return entries;
}
