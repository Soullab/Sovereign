/**
 * ADULTS-ONLY-01: the single adult check before MAIA cognition.
 *
 * Founder rulings (in session, 2026-11-29):
 *   - "yes, with younger being admitted in on a case by case": Soullab is for adults (18+).
 *   - "Yes, closed for now": the case-by-case path for minors stays CLOSED until the
 *     Connecticut Public Act 26-15 § 6 safeguards and § 6(b) parental tools exist.
 *     The age floor when it opens is 13. Reopening needs a new founder ruling.
 *   - "Yes, single check": ONE check before MAIA responds, not an edit to each of the
 *     eleven account-creation paths. Every sign-up route therefore meets the same gate.
 *
 * ⭐ NO NEW STORE. A member's self-attested age band already has one owner:
 * `member_age_attestations` (founder ruling 2026-11-16, #1900), read through
 * lib/studios/ageAttestationRead.ts and written through lib/studios/ageAttestation.ts.
 * This module only reads it, plus members.birth_date.
 *
 * Legal driver: CT PA 26-15 § 6(a)(2). An operator that had reason to believe the user
 * was 18 or older is protected. A recorded adult attestation is that reason; a
 * recorded birth date showing under 18 defeats it.
 *
 * Standing:
 *   - 'adult'      latest attestation is adult, and no birth date showing under 18  -> MAIA may respond
 *   - 'unattested' no attestation yet                                                -> ask once
 *   - 'minor'      birth date under 18, or latest attestation is a (supervised) minor -> closed
 *                  (Writer's Studio programs admit supervised minors under #1900; the
 *                   MAIA companion does not while the case-by-case path is closed)
 *   - 'unknown'    could not be read                                                 -> FAIL CLOSED
 *
 * Age is computed from birth_date at check time, never from members.developmental_tier,
 * which the DB trigger only recomputes when birth_date changes and so goes stale as
 * people age.
 */
import { query } from '@/lib/db/postgres';
import { latestAgeAttestation, type AgeAttestation } from '@/lib/studios/ageAttestationRead';

export type AdultStanding = 'adult' | 'unattested' | 'minor' | 'unknown';

export const ADULT_AGE = 18;

/** Whole years between birth and `now`, or null for a missing or unparseable date. */
export function ageInYears(birthDate: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!birthDate) return null;
  const b = birthDate instanceof Date ? birthDate : new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(b.getTime())) return null;
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < b.getUTCMonth() ||
    (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Pure: standing from a member's birth date and their latest attestation. */
export function computeAdultStanding(
  birthDate: string | Date | null | undefined,
  attestation: AgeAttestation | null | 'unknown',
  now: Date = new Date(),
): AdultStanding {
  const age = ageInYears(birthDate ?? null, now);
  if (age !== null && age < ADULT_AGE) return 'minor';
  if (attestation === 'unknown') return 'unknown';
  if (!attestation) return 'unattested';
  return attestation.band === 'adult' ? 'adult' : 'minor';
}

/** The member's recorded birth date, or 'unknown' if it could not be read. */
export async function readBirthDate(memberId: string): Promise<string | null | 'unknown'> {
  try {
    const r = await query<{ birth_date: string | null }>('SELECT birth_date FROM members WHERE id = $1', [memberId]);
    if (r.rows.length === 0) return 'unknown';
    return r.rows[0].birth_date ?? null;
  } catch {
    return 'unknown';
  }
}

/** Reads a verified member's standing. Any read failure returns 'unknown' (fail closed). */
export async function getAdultStanding(memberId: string): Promise<AdultStanding> {
  const [birth, attestation] = await Promise.all([readBirthDate(memberId), latestAgeAttestation(memberId)]);
  if (birth === 'unknown') return 'unknown';
  return computeAdultStanding(birth, attestation);
}

/**
 * Guests have no member row. A guest may proceed only when the request carries the
 * confirmation that the same one-time screen records on the device. That is the
 * guest's own statement, which is the "reason to believe" the statute asks for.
 */
export function guestStanding(clientAttested: unknown): AdultStanding {
  return clientAttested === true ? 'adult' : 'unattested';
}

/** Cookie (web, same-origin) and header (native, added by apiFetch) carrying a guest's confirmation. */
export const ADULT_ATTESTED_COOKIE = 'maia_adult_attested';
export const ADULT_ATTESTED_HEADER = 'x-maia-adult-attested';
/** localStorage key the confirmation screen writes; apiFetch mirrors it into the header. */
export const ADULT_ATTESTED_STORAGE_KEY = 'maia_adult_attested';

/** A guest's confirmation from body flag, header or cookie. */
export function guestAttestedFromRequest(
  req: { headers: { get(name: string): string | null } },
  body: unknown,
): boolean {
  if ((body as Record<string, unknown> | null | undefined)?.adultAttested === true) return true;
  if (req.headers.get(ADULT_ATTESTED_HEADER) === '1') return true;
  const cookie = req.headers.get('cookie') ?? '';
  return cookie.split(/;\s*/).some((c) => c === `${ADULT_ATTESTED_COOKIE}=1`);
}

export const ADULT_GATE_CODE = 'ADULT_ATTESTATION_REQUIRED' as const;
export const ADULT_CLOSED_CODE = 'ADULTS_ONLY' as const;

/**
 * Body for a refused turn. The client shows the one-time confirmation screen for
 * ADULT_ATTESTATION_REQUIRED, and the closed notice for ADULTS_ONLY.
 */
export function adultGateBody(standing: Exclude<AdultStanding, 'adult'>) {
  if (standing === 'minor') {
    return {
      error: 'Soullab is currently for adults 18 and over.',
      code: ADULT_CLOSED_CODE,
      standing,
    };
  }
  return {
    error: 'Please confirm you are 18 or older to talk with MAIA.',
    code: ADULT_GATE_CODE,
    standing,
  };
}
