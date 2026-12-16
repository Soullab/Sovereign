import { describe, it, expect } from '@jest/globals';
import { ROADMAP } from '../strategicRoadmap2027';
import { STRATEGY_SECTIONS, applyStrategyEdits, baseRows, validateStrategyEdit, strategyKey } from '../strategyEditsMerge';
import type { EditMap } from '../roadmapEditsMerge';

const e = (value: unknown): EditMap[string] => ({ version: 'v', changedAt: 't', changedByRole: 'operations', value: value as never });

describe('baseRows', () => {
  it('gives every written row a unique id within its section', () => {
    const b = baseRows(ROADMAP);
    for (const s of STRATEGY_SECTIONS) {
      const ids = b[s].map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((id) => id.length > 0)).toBe(true);
    }
  });
});

describe('applyStrategyEdits', () => {
  it('with no corrections, is the strategy as written', () => {
    const out = applyStrategyEdits(ROADMAP, {});
    expect(out.evaluation.rows.map((r) => r.fields.dimension)).toEqual(ROADMAP.evaluation.map((r) => r[0]));
    expect(out.evaluation.rows.every((r) => !r.edited)).toBe(true);
  });

  it('corrects, retires, adds and puts back', () => {
    const first = baseRows(ROADMAP).deliverables[0];
    const second = baseRows(ROADMAP).deliverables[1];
    const out = applyStrategyEdits(ROADMAP, {
      [strategyKey('deliverables', first.id)]: e({ fields: { owner: 'Heather + Debra' } }),
      [strategyKey('deliverables', second.id)]: e({ retired: true }),
      [strategyKey('deliverables', 'added-abc123')]: e({ added: true, fields: { name: 'New', purpose: 'P', owner: 'O' }, order: -1 }),
    });
    expect(out.deliverables.rows[0].fields.name).toBe('New');
    expect(out.deliverables.rows[1]).toMatchObject({ edited: true, fields: { name: first.fields.name, owner: 'Heather + Debra' } });
    expect(out.deliverables.retired.map((r) => r.id)).toEqual([second.id]);
    const back = applyStrategyEdits(ROADMAP, { [strategyKey('deliverables', first.id)]: e(null) });
    expect(back.deliverables.rows[0]).toMatchObject({ edited: false, fields: first.fields });
  });

  it('keeps a story’s claim layer and gate as written, and makes an added story Vision', () => {
    const story = baseRows(ROADMAP).stories[0];
    const out = applyStrategyEdits(ROADMAP, {
      [strategyKey('stories', story.id)]: e({ fields: { standing: 'Merged and deployed' } }),
      [strategyKey('stories', 'added-xyz789')]: e({ added: true, fields: { name: 'N', wave: '2', studio: 'S', story: 's', centerOfGravity: 'c', standing: 'st', source: 'src' } }),
    });
    expect(out.stories.rows[0].fixed).toEqual(story.fixed);
    expect(out.stories.rows.find((r) => r.added)?.fixed?.layer).toBe('Vision');
  });
});

describe('validateStrategyEdit', () => {
  const dep = baseRows(ROADMAP).dependencies[0];
  const story = baseRows(ROADMAP).stories[0];
  it('accepts a wording correction', () => {
    expect(validateStrategyEdit(ROADMAP, strategyKey('dependencies', dep.id), { fields: { benefit: '  Clearer  ' } })).toMatchObject({ ok: true, value: { fields: { benefit: 'Clearer' } } });
  });
  it('refuses a claim layer, gate or witness change on a story', () => {
    for (const f of ['layer', 'gate', 'witness']) {
      expect(validateStrategyEdit(ROADMAP, strategyKey('stories', story.id), { fields: { [f]: 'Live' } }).ok).toBe(false);
    }
  });
  it('refuses unknown sections, rows, priorities and empty text', () => {
    expect(validateStrategyEdit(ROADMAP, 'strategy:bundles:x', { fields: {} }).ok).toBe(false);
    expect(validateStrategyEdit(ROADMAP, strategyKey('dependencies', 'nope'), { fields: {} }).ok).toBe(false);
    expect(validateStrategyEdit(ROADMAP, strategyKey('dependencies', dep.id), { fields: { priority: 'P9' } }).ok).toBe(false);
    expect(validateStrategyEdit(ROADMAP, strategyKey('dependencies', dep.id), { fields: { benefit: ' ' } }).ok).toBe(false);
  });
  it('a new row needs every field and is never "put back" away', () => {
    expect(validateStrategyEdit(ROADMAP, strategyKey('evaluation', 'added-abc123'), { fields: { dimension: 'X' } }).ok).toBe(false);
    expect(validateStrategyEdit(ROADMAP, strategyKey('evaluation', 'added-abc123'), { fields: { dimension: 'X', indicator: 'Y' } })).toMatchObject({ ok: true, value: { added: true } });
    expect(validateStrategyEdit(ROADMAP, strategyKey('evaluation', 'added-abc123'), null).ok).toBe(false);
  });
});

describe('wave numbers', () => {
  it('stay with their wave when another is retired, and added waves take the next number', () => {
    const out = applyStrategyEdits(ROADMAP, {
      [strategyKey('waves', 'wave-1')]: e({ retired: true }),
      [strategyKey('waves', 'added-abc123')]: e({ added: true, fields: { when: 'Sep', studios: 'X', aim: 'Y' } }),
    });
    expect(out.waves.rows[0].fixed?.n).toBe(2);
    expect(out.waves.rows[out.waves.rows.length - 1].fixed?.n).toBe(ROADMAP.waves.length + 1);
  });
});
