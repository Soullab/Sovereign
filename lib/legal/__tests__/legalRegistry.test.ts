import { computeLegalAlerts } from '@/lib/legal/legalAlerts';
import { GAPS, HUMAN_ACTIONS, OBLIGATIONS } from '@/lib/legal/obligationsRegistry';

const reg = { obligations: OBLIGATIONS, gaps: GAPS, humanActions: HUMAN_ACTIONS };

describe('legal registry', () => {
  it('has unique ids and known references', () => {
    const ob = new Set(OBLIGATIONS.map((o) => o.id));
    expect(ob.size).toBe(OBLIGATIONS.length);
    expect(new Set(GAPS.map((g) => g.id)).size).toBe(GAPS.length);
    for (const g of GAPS) for (const id of g.obligationIds) expect(ob.has(id)).toBe(true);
    const gaps = new Set(GAPS.map((g) => g.id));
    for (const h of HUMAN_ACTIONS) for (const id of h.unblocks) expect(gaps.has(id)).toBe(true);
  });

  it('stays public-safe: no member identifiers, emails or route-level exploit detail', () => {
    const text = JSON.stringify(reg);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    expect(text).not.toMatch(/\/api\//);
  });

  it('alerts on the PA 26-15 effective date, due items and overdue human actions', () => {
    const alerts = computeLegalAlerts(reg, new Date('2026-12-20T12:00:00Z'));
    expect(alerts.some((a) => a.itemId === 'CT-PA26-15' && a.level === 'critical')).toBe(true);
    expect(alerts.some((a) => a.itemId === 'H-1' && a.level === 'critical')).toBe(true);
    expect(alerts.some((a) => a.itemId === 'G-3' && /overdue/.test(a.message))).toBe(true);
    expect(alerts[0].level).toBe('critical');
  });

  it('flags stale entries for re-verification', () => {
    const alerts = computeLegalAlerts(reg, new Date('2026-12-20T12:00:00Z'));
    expect(alerts.some((a) => a.level === 'info' && /last verified/.test(a.message))).toBe(true);
  });

  it('raises nothing for a closed item', () => {
    const closed = { obligations: [], humanActions: [], gaps: [{ ...GAPS[0], state: 'DONE' as const, due: '2026-01-01' }] };
    expect(computeLegalAlerts(closed, new Date('2026-12-20T12:00:00Z'))).toEqual([]);
  });
});
