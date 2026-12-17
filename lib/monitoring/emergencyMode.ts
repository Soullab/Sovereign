/**
 * When should the member-facing "Emergency Mode" notice appear?
 *
 * Only when this browser cannot reach the server at all. Browser-local
 * conditions (no service worker registered, an empty offline cache, one slow
 * response) are not server failures and must not show members an emergency.
 */
import type { SystemHealth } from './system-health-monitor';

export function shouldEnterEmergency(health: SystemHealth, threshold: number): boolean {
  const total = health.endpoints.length;
  if (total === 0) return false; // no check has run yet: nothing to report
  const reachable = health.endpoints.filter((e) => e.status === 'online' || e.status === 'slow').length;
  return reachable / total < threshold;
}
