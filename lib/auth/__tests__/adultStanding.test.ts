/**
 * ADULTS-ONLY-01: the single adult check (founder rulings 2026-11-29).
 * Pure logic: age arithmetic, standing, guest confirmation channels.
 */
import { describe, expect, it } from '@jest/globals';
import {
  ageInYears,
  computeAdultStanding,
  guestAttestedFromRequest,
  guestStanding,
  adultGateBody,
} from '../adultStanding';

const NOW = new Date('2026-11-29T12:00:00Z');
const hdrs = (h: Record<string, string>) => ({ headers: { get: (n: string) => h[n.toLowerCase()] ?? null } });

describe('ageInYears', () => {
  it('turns 18 on the birthday, not the day before', () => {
    expect(ageInYears('2008-11-29', NOW)).toBe(18);
    expect(ageInYears('2008-11-30', NOW)).toBe(17);
    expect(ageInYears('2008-12-01', NOW)).toBe(17);
  });
  it('returns null for missing or unparseable dates', () => {
    expect(ageInYears(null, NOW)).toBeNull();
    expect(ageInYears('', NOW)).toBeNull();
    expect(ageInYears('not-a-date', NOW)).toBeNull();
  });
  it('accepts Date objects and full timestamps', () => {
    expect(ageInYears(new Date('1990-01-01T00:00:00Z'), NOW)).toBe(36);
    expect(ageInYears('1990-01-01T15:00:00.000Z', NOW)).toBe(36);
  });
});

describe('computeAdultStanding (reads the canonical member_age_attestations owner, #1900)', () => {
  const ADULT = { band: 'adult' as const, supervised: false };
  const SUPERVISED_MINOR = { band: 'minor' as const, supervised: true };
  it('adult attestation with no birth date is adult', () => {
    expect(computeAdultStanding(null, ADULT, NOW)).toBe('adult');
  });
  it('no attestation is asked once', () => {
    expect(computeAdultStanding('1990-01-01', null, NOW)).toBe('unattested');
  });
  it('⛔ an adult attestation can never override a recorded birth date under 18', () => {
    expect(computeAdultStanding('2010-05-05', ADULT, NOW)).toBe('minor');
  });
  it('⛔ a supervised-minor Studio attestation does not admit the companion while the path is closed', () => {
    expect(computeAdultStanding(null, SUPERVISED_MINOR, NOW)).toBe('minor');
  });
  it('an unreadable attestation fails closed', () => {
    expect(computeAdultStanding(null, 'unknown', NOW)).toBe('unknown');
  });
});

describe('guest confirmation', () => {
  it('only an explicit true counts', () => {
    expect(guestStanding(true)).toBe('adult');
    for (const v of [undefined, null, 'true', 1, false]) expect(guestStanding(v)).toBe('unattested');
  });
  it('reads body flag, header or cookie', () => {
    expect(guestAttestedFromRequest(hdrs({}), { adultAttested: true })).toBe(true);
    expect(guestAttestedFromRequest(hdrs({ 'x-maia-adult-attested': '1' }), {})).toBe(true);
    expect(guestAttestedFromRequest(hdrs({ cookie: 'a=b; maia_adult_attested=1' }), {})).toBe(true);
    expect(guestAttestedFromRequest(hdrs({ cookie: 'maia_adult_attested=0' }), {})).toBe(false);
    expect(guestAttestedFromRequest(hdrs({}), null)).toBe(false);
  });
});

describe('refusal bodies', () => {
  it('minor gets the closed notice, others the confirmation request', () => {
    expect(adultGateBody('minor').code).toBe('ADULTS_ONLY');
    expect(adultGateBody('unattested').code).toBe('ADULT_ATTESTATION_REQUIRED');
    expect(adultGateBody('unknown').code).toBe('ADULT_ATTESTATION_REQUIRED');
  });
});
