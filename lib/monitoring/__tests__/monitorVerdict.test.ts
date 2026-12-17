/**
 * A monitor may only say "operational" about what it checked, recently.
 * Production finding (2026-11-30): "All Systems Operational" + "100% uptime" with every
 * service's last check "never".
 */
import { describe, it, expect } from '@jest/globals';
import { monitorVerdict, verdictLabel, formatUptime, STALE_CHECK_MS } from '../monitorVerdict';

const NOW = Date.parse('2026-11-30T19:00:00Z');
const recent = new Date(NOW - 60_000).toISOString();
const old = new Date(NOW - STALE_CHECK_MS - 60_000).toISOString();

describe('monitorVerdict', () => {
  it('never-checked services are unverified, not operational (the production symptom)', () => {
    const v = monitorVerdict(
      Array(6).fill({ current_status: null, last_checked_at: null }),
      NOW,
    );
    expect(v.kind).toBe('unverified');
    expect(verdictLabel(v)).toBe('Status unverified: 6 of 6 never checked');
  });
  it('all recently up → operational', () => {
    expect(monitorVerdict([{ current_status: 'up', last_checked_at: recent }], NOW).kind).toBe('operational');
  });
  it('stale checks → unverified', () => {
    const v = monitorVerdict([{ current_status: 'up', last_checked_at: old }], NOW);
    expect(v.kind).toBe('unverified');
    expect(verdictLabel(v)).toContain('not checked in the last 30 min');
  });
  it('down outranks unverified', () => {
    const v = monitorVerdict(
      [{ current_status: 'down', last_checked_at: recent }, { current_status: null, last_checked_at: null }],
      NOW,
    );
    expect(v).toEqual({ kind: 'problem', down: 1, degraded: 0 });
    expect(verdictLabel(v)).toBe('1 service down');
  });
  it('no services → unverified, never operational', () => {
    expect(monitorVerdict([], NOW).kind).toBe('unverified');
  });
});

describe('formatUptime', () => {
  it('zero checks in window renders as a dash even though the server sends 100', () => {
    expect(formatUptime(100, 0)).toBe('—');
    expect(formatUptime(null)).toBe('—');
    expect(formatUptime(97, 12)).toBe('97%');
  });
});
