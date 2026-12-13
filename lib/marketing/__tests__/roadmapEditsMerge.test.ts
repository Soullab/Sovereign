import { describe, it, expect } from '@jest/globals';
import { applyPlanEdits, validateEdit, orderBetween, type EditMap } from '../roadmapEditsMerge';
import type { PlanMonth } from '../strategicRoadmap2027';

const plan: PlanMonth[] = [
  { id: 'dec', label: 'December', title: 'D', draft: false, weeks: [
    { title: 'Week one · Dec 1–7', tasks: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] },
    { title: 'Week two', tasks: [{ id: 'c', text: 'C' }] },
  ] },
  { id: 'jan', label: 'January', title: 'J', draft: true, weeks: [{ title: 'Jan one', tasks: [] }] },
  { id: 'feb', label: 'February', title: 'F', draft: true, weeks: [{ title: 'Feb one', tasks: [] }] },
];
const e = (value: unknown): EditMap[string] => ({ version: 'v', changedAt: 't', changedByRole: 'operations', value: value as never });

describe('applyPlanEdits', () => {
  it('with no corrections, is the written plan', () => {
    const out = applyPlanEdits(plan, {});
    expect(out[0].weeks[0].tasks.map((t) => [t.id, t.text, t.edited])).toEqual([['a', 'A', false], ['b', 'B', false]]);
    expect(out[0].weeks[0].title).toBe('Week one · Dec 1–7');
  });

  it('rewords, moves, reorders, retires and adds', () => {
    const out = applyPlanEdits(plan, {
      'task:a': e({ text: 'A, revised' }),
      'task:b': e({ month: 'jan', week: 0 }),
      'task:c': e({ retired: true }),
      'task:added-abc123': e({ added: true, text: 'New', month: 'dec', week: 0, order: -1 }),
      'week:dec-1': e({ title: 'Week two · Dec 8–14' }),
    });
    expect(out[0].weeks[0].tasks.map((t) => t.text)).toEqual(['New', 'A, revised']);
    expect(out[0].weeks[0].tasks[1]).toMatchObject({ edited: true, originalText: 'A' });
    expect(out[1].weeks[0].tasks.map((t) => t.id)).toEqual(['b']);
    expect(out[0].weeks[1].tasks).toEqual([]);
    expect(out[0].weeks[1].retired.map((t) => t.id)).toEqual(['c']);
    expect(out[0].weeks[1]).toMatchObject({ title: 'Week two · Dec 8–14', originalTitle: 'Week two', titleEdited: true });
  });

  it('a restored correction (null) is the original again', () => {
    const out = applyPlanEdits(plan, { 'task:a': e(null), 'week:dec-0': e(null) });
    expect(out[0].weeks[0].tasks[0]).toMatchObject({ text: 'A', edited: false });
    expect(out[0].weeks[0].titleEdited).toBe(false);
  });
});

describe('validateEdit', () => {
  it('accepts a rewording and trims it', () => {
    expect(validateEdit(plan, 'task:a', { text: '  A   new ' })).toMatchObject({ ok: true, value: { text: 'A new' } });
  });
  it('refuses unknown items, empty text and weeks outside the plan', () => {
    expect(validateEdit(plan, 'task:zzz', { text: 'x' }).ok).toBe(false);
    expect(validateEdit(plan, 'task:a', { text: '   ' }).ok).toBe(false);
    expect(validateEdit(plan, 'task:a', { month: 'jan', week: 3 }).ok).toBe(false);
    expect(validateEdit(plan, 'week:dec-9', { title: 'x' }).ok).toBe(false);
  });
  it('a new task needs wording and a place, and is never "restored" away', () => {
    expect(validateEdit(plan, 'task:added-abc123', { text: 'x' }).ok).toBe(false);
    expect(validateEdit(plan, 'task:added-abc123', { text: 'x', month: 'dec', week: 1 })).toMatchObject({ ok: true, value: { added: true } });
    expect(validateEdit(plan, 'task:added-abc123', null).ok).toBe(false);
  });
  it('restore original is valid for written items', () => {
    expect(validateEdit(plan, 'task:a', null)).toMatchObject({ ok: true, value: null });
    expect(validateEdit(plan, 'week:dec-0', null)).toMatchObject({ ok: true, value: null });
  });
});

describe('orderBetween', () => {
  it('places between, before and after', () => {
    expect(orderBetween(0, 1)).toBe(0.5);
    expect(orderBetween(undefined, 0)).toBe(-1);
    expect(orderBetween(3, undefined)).toBe(4);
  });
});
