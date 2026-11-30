/**
 * One rule for the uptime surfaces (/admin/monitoring, /admin/ops; /status is held pending its
 * design-canon contract):
 * a monitor may only say "operational" about what it has actually checked, recently.
 *
 * Observed 2026-11-30: all six services showed "100% uptime (24h)" and the banner said
 * "All Systems Operational" while every service's last check was "never". The 100% came from
 * a zero-check fallback in getServicesWithStatus; the banner only counted services that were
 * explicitly 'down', so unchecked services counted as up.
 *
 * Client-safe: no server imports.
 */

/** A check older than this no longer vouches for the present. */
export const STALE_CHECK_MS = 30 * 60 * 1000;

export interface VerdictService {
  current_status: 'up' | 'down' | 'degraded' | null;
  last_checked_at: string | null;
}

export type MonitorVerdict =
  | { kind: 'operational' }
  | { kind: 'problem'; down: number; degraded: number }
  | { kind: 'unverified'; unchecked: number; stale: number; total: number };

export function monitorVerdict(services: VerdictService[], now: number = Date.now()): MonitorVerdict {
  const down = services.filter((s) => s.current_status === 'down').length;
  const degraded = services.filter((s) => s.current_status === 'degraded').length;
  if (down > 0 || degraded > 0) return { kind: 'problem', down, degraded };

  const unchecked = services.filter((s) => !s.last_checked_at || !s.current_status).length;
  const stale = services.filter(
    (s) => s.last_checked_at && s.current_status && now - new Date(s.last_checked_at).getTime() > STALE_CHECK_MS,
  ).length;
  if (services.length === 0 || unchecked > 0 || stale > 0) {
    return { kind: 'unverified', unchecked, stale, total: services.length };
  }
  return { kind: 'operational' };
}

export function verdictLabel(v: MonitorVerdict): string {
  if (v.kind === 'operational') return 'All Systems Operational';
  if (v.kind === 'problem') {
    const parts: string[] = [];
    if (v.down > 0) parts.push(`${v.down} service${v.down !== 1 ? 's' : ''} down`);
    if (v.degraded > 0) parts.push(`${v.degraded} degraded`);
    return parts.join(', ');
  }
  if (v.total === 0) return 'Status unknown: no services registered';
  const parts: string[] = [];
  if (v.unchecked > 0) parts.push(`${v.unchecked} of ${v.total} never checked`);
  if (v.stale > 0) parts.push(`${v.stale} not checked in the last 30 min`);
  return `Status unverified: ${parts.join(', ')}`;
}

/**
 * Uptime percentage for display. With zero checks in the window the server still sends a
 * fallback pct (100), so `checks` decides: no checks renders as a dash, never 100%.
 */
export function formatUptime(pct: number | null | undefined, checks?: number): string {
  if (pct === null || pct === undefined || checks === 0) return '—';
  return `${pct}%`;
}
