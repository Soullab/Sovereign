import {
  lookForPhase,
  parsePreference,
  phaseForHour,
  resolveLight,
  sameLight,
} from '../workspaceLight';

const at = (hour: number) => new Date(2026, 11, 8, hour, 30);

describe('workspace light', () => {
  it('maps every hour of the day to a phase', () => {
    expect([0, 4].map(phaseForHour)).toEqual(['night', 'night']);
    expect([5, 6].map(phaseForHour)).toEqual(['dawn', 'dawn']);
    expect([7, 12, 17].map(phaseForHour)).toEqual(['day', 'day', 'day']);
    expect([18, 20].map(phaseForHour)).toEqual(['dusk', 'dusk']);
    expect([21, 23].map(phaseForHour)).toEqual(['night', 'night']);
  });

  it('shows Atelier by day and Instrument at dusk and night', () => {
    expect(lookForPhase('dawn')).toBe('atelier');
    expect(lookForPhase('day')).toBe('atelier');
    expect(lookForPhase('dusk')).toBe('instrument');
    expect(lookForPhase('night')).toBe('instrument');
  });

  it('follows the clock when nothing is pinned', () => {
    expect(resolveLight('auto', at(10))).toEqual({ look: 'atelier', phase: 'day' });
    expect(resolveLight('auto', at(19))).toEqual({ look: 'instrument', phase: 'dusk' });
    expect(resolveLight('auto', at(23))).toEqual({ look: 'instrument', phase: 'night' });
  });

  it('keeps a pinned look at every hour', () => {
    for (let h = 0; h < 24; h += 1) {
      expect(resolveLight('atelier', at(h)).look).toBe('atelier');
      expect(resolveLight('instrument', at(h)).look).toBe('instrument');
    }
  });

  it('gives a pinned look its own phase when the clock belongs to the other look', () => {
    expect(resolveLight('atelier', at(23))).toEqual({ look: 'atelier', phase: 'day' });
    expect(resolveLight('instrument', at(10))).toEqual({ look: 'instrument', phase: 'night' });
    expect(resolveLight('instrument', at(19))).toEqual({ look: 'instrument', phase: 'dusk' });
    expect(resolveLight('atelier', at(6))).toEqual({ look: 'atelier', phase: 'dawn' });
  });

  it('reads only the three known preferences', () => {
    expect(parsePreference('atelier')).toBe('atelier');
    expect(parsePreference('instrument')).toBe('instrument');
    expect(parsePreference('auto')).toBe('auto');
    expect(parsePreference(null)).toBe('auto');
    expect(parsePreference('<script>')).toBe('auto');
  });

  it('compares lights by look and phase', () => {
    expect(sameLight({ look: 'atelier', phase: 'day' }, { look: 'atelier', phase: 'day' })).toBe(true);
    expect(sameLight({ look: 'atelier', phase: 'day' }, { look: 'atelier', phase: 'dawn' })).toBe(false);
  });
});
