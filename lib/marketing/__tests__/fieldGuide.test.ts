/**
 * MKT-CC-03 plain-language guide: derivation from the roadmap + shared MKT-CC-01 state.
 */
import { describe, it, expect } from '@jest/globals';
import { ROADMAP } from '@/lib/marketing/strategicRoadmap2027';
import { deriveGuide, scheduleTasks } from '@/lib/marketing/fieldGuide';

const ids = scheduleTasks(ROADMAP, {}).map((t) => t.id);

describe('scheduleTasks', () => {
  it('puts all 48 tasks on the calendar from 1 Dec 2026 to 1 Mar 2027', () => {
    const t = scheduleTasks(ROADMAP, {});
    expect(t).toHaveLength(48);
    expect(new Date(t[0].start).toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(new Date(t[47].end).toISOString().slice(0, 10)).toBe('2027-03-01');
  });
});

describe('deriveGuide', () => {
  it('before the start: counts down and does not project', () => {
    const g = deriveGuide(ROADMAP, {}, {}, Date.UTC(2026, 10, 29, 12));
    expect(g.position).toBe('before');
    expect(g.thisWeek).toHaveLength(4);
    expect(g.overdue).toHaveLength(0);
    expect(g.projection).toBeNull();
    expect(g.summary[0]).toMatch(/starts on 1 December, in 2 days/);
    expect(g.summary.join(' ')).toMatch(/9 have not been assessed/);
  });

  it('during the plan: current week, overdue, burn-up from changedAt, pace-only projection', () => {
    const tasks = {
      [ids[0]]: { done: true, changedAt: '2026-12-02T10:00:00Z' },
      [ids[1]]: { done: false, changedAt: '2026-12-04T10:00:00Z' },
    };
    const studios = { maia: { status: 'preparing' as const, changedAt: '2026-12-05T10:00:00Z' } };
    const g = deriveGuide(ROADMAP, tasks, studios, Date.UTC(2026, 11, 10, 12));
    expect(g.current).toMatchObject({ month: 'December', week: 2 });
    expect(g.progress.done).toBe(1);
    expect(g.overdue.map((t) => t.id)).toEqual(ids.slice(1, 4));
    expect(g.burnup.find((p) => p.date === '2026-12-01')?.actual).toBe(0);
    expect(g.burnup.find((p) => p.date === '2026-12-08')?.actual).toBe(1);
    expect(g.burnup[g.burnup.length - 1]).toMatchObject({ date: '2027-03-01', planned: 48, actual: null });
    expect(g.projection?.onTrack).toBe(false);
    const maia = g.studios.find((s) => s.id === 'maia');
    expect(maia).toMatchObject({ status: 'preparing', wave: { n: 1 } });
    expect(maia?.next).toBe(ROADMAP.guide.studioNext.preparing);
  });

  it('every Studio has a wave and every status has a next step', () => {
    const g = deriveGuide(ROADMAP, {}, {}, Date.UTC(2026, 11, 1));
    expect(g.studios.every((s) => s.wave)).toBe(true);
    expect(Object.keys(ROADMAP.guide.studioNext).sort()).toEqual(['active', 'held', 'preparing', 'ready', 'unassessed']);
  });
});

describe('guide content standing', () => {
  it('open questions point to an owner issue and are dated', () => {
    expect(ROADMAP.guide.openQuestions.length).toBeGreaterThan(0);
    expect(ROADMAP.guide.openQuestions.every((q) => q.issue > 0 && q.where.length > 0)).toBe(true);
    expect(ROADMAP.guide.openQuestionsAsOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('the guide module stays client-safe (type-only roadmap import, no DB)', async () => {
    const fs = await import('fs');
    const src = fs.readFileSync(require.resolve('@/lib/marketing/fieldGuide'), 'utf8');
    expect(src).toMatch(/import type \{[^}]*\} from '\.\/strategicRoadmap2027'/);
    expect(src).not.toMatch(/from '@\/lib\/db/);
    const comp = fs.readFileSync(require.resolve('@/components/admin/marketing/MarketingFieldGuide'), 'utf8');
    expect(comp).not.toMatch(/import \{[^}]*ROADMAP[^}]*\} from/);
  });
});
