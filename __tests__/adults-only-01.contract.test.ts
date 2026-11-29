/**
 * ADULTS-ONLY-01 contract: the single adult check sits before MAIA cognition on
 * every companion chat route, and before the invite is spent at registration.
 * Founder rulings (in session, 2026-11-29): adults only; case-by-case path for
 * minors CLOSED for now; "Yes, single check".
 *
 * Source-read, following the house pattern in __tests__/voice-crisis-speech-act-01.test.ts.
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

const W = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const ROUTES: Array<{ file: string; cognition: string }> = [
  { file: 'app/api/between/chat/route.ts', cognition: 'generateMaiaTurn({' },
  { file: 'app/api/sovereign/app/maia/route.ts', cognition: 'getMaiaResponse({' },
  { file: 'app/api/sovereign/app/maia/list/route.ts', cognition: 'getMaiaResponse({' },
];

describe('ADULTS-ONLY-01 · the check precedes cognition on every companion route', () => {
  for (const { file, cognition } of ROUTES) {
    it(file, () => {
      const src = W(file);
      const gate = src.indexOf('await getAdultStanding(');
      const guest = src.indexOf('guestStanding(guestAttestedFromRequest(req, body))');
      const refuse = src.indexOf("if (standing !== 'adult')");
      const firstCognition = src.indexOf(cognition);
      expect(gate).toBeGreaterThan(-1);
      expect(guest).toBeGreaterThan(-1);
      expect(refuse).toBeGreaterThan(gate);
      expect(firstCognition).toBeGreaterThan(refuse);
    });
  }
});

describe('ADULTS-ONLY-01 · registration refuses under-18 before spending the invite', () => {
  it('app/api/members/register/route.ts', () => {
    const src = W('app/api/members/register/route.ts');
    const refusal = src.indexOf('age < ADULT_AGE');
    const admission = src.indexOf('await resolveAdmission(');
    expect(refusal).toBeGreaterThan(-1);
    expect(admission).toBeGreaterThan(refusal);
  });
});

describe('ADULTS-ONLY-01 · one owner, access matrix, mount', () => {
  it('⭐ no second store: standing reads the canonical #1900 owner, and the route writes through it', () => {
    expect(W('lib/auth/adultStanding.ts')).toContain("from '@/lib/studios/ageAttestationRead'");
    const route = W('app/api/members/attest-age/route.ts');
    expect(route).toContain("from '@/lib/studios/ageAttestation'");
    expect(route).not.toMatch(/INSERT INTO|UPDATE members/);
  });
  it('the attest route is registered for verified members only', () => {
    expect(W('config/accessMatrix.ts')).toMatch(/exact: '\/api\/members\/attest-age', minTier: 'free'/);
  });
  it('the confirmation screen is mounted in the canonical conversation', () => {
    expect(W('components/OracleConversation.tsx')).toContain('<AdultConfirmationGate />');
  });
});
