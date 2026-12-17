/**
 * One server-side Writer admission decision.
 *
 * The decision reuses the existing private beta roster and founder witness
 * authority, plus the Free standing a writer keeps when their dated beta grant
 * ends (design #2263). It reads `admitted`, never Pro: Free is inside.
 * It does not inspect a query flag, browser state, general member tier, or
 * payment claim.
 *
 * Free admission (step B, founder ruling 2026-11-02 "ADMIT FREE NOW"; ./freeAdmission.ts): when the door is open AND
 * the Free/Pro boundaries are on, a signed-in member who is not in the pilot is admitted on the Free plan. With it
 * closed (the default), this decision is exactly as before.
 */
import { query } from '@/lib/db/postgres';
import { writerStudioPlanForMember } from './planAccessServer';
import { freeAdmissionOpen } from './freeAdmission';

export async function writerStudioAdmissionForMember(memberId: string) {
  const plan = await writerStudioPlanForMember(memberId);
  if (plan.admitted) return { allowed: true, plan } as const; // beta Pro, or Free after a dated grant ended
  if (freeAdmissionOpen()) return { allowed: true, plan } as const; // plan.plan === 'free'
  return { allowed: false, code: 'WRITER_STUDIO_INVITATION_REQUIRED', plan } as const;
}

/** True when the member already owns at least one Work or manuscript. */
export async function memberHasExistingWork(memberId: string): Promise<boolean> {
  const r = await query<{ has_work: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM living_works WHERE member_id = $1)
         OR EXISTS (SELECT 1 FROM member_manuscripts WHERE member_id = $1) AS has_work`,
    [memberId],
  );
  return r.rows[0]?.has_work === true;
}

/**
 * Admission for starting a new Work through the shared Press paths
 * (founder ruling 2026-12-06, #1800 W1).
 *
 * Admitted to Writer's Studio → allowed. Otherwise a member who already has a
 * Work keeps the ability to start another (existing writers are not cut off).
 * This grandfathering applies to Press creation ONLY: it does not open the
 * Studio corridor, so the restricted beta is not widened.
 */
export async function pressCreationAdmissionForMember(memberId: string) {
  const studio = await writerStudioAdmissionForMember(memberId);
  if (studio.allowed) return studio;
  if (await memberHasExistingWork(memberId)) {
    return { allowed: true, plan: studio.plan, basis: 'existing_work' } as const;
  }
  return studio;
}

/** Re-exported for callers that already import admission from here. */
export { admittedToStudio } from './betaAccessServer';
