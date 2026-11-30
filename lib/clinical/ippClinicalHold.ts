/**
 * CLINICAL-IPP-HOLD (founder ruling 2026-11-29, W-2 / LA-01, option b).
 *
 * The four /api/clinical/ipp/* routes (analysis, assessment, scoring,
 * treatment-planning) generate clinical assessments and treatment plans. A
 * local runtime witness (PA26-15 WP-A, 2026-11-29) found they refused everyone
 * only BY ACCIDENT: their access check fetched a relative URL on the server,
 * which throws, so its catch denied. The same check also trusts a
 * client-supplied `userId`. Fixing the URL alone would have opened treatment-plan
 * generation to anyone who could name a practitioner's id.
 *
 * Also held (founder ruling 2026-11-30): POST /api/maia/ipp-conversation, an IPP
 * assessment conversation whose access check took a client-supplied `userId` and
 * allowed access when the check failed.
 *
 * This hold makes the refusal deliberate. It is unconditional: there is no flag,
 * env var or role that lifts it. Lifting it is a code change that needs counsel
 * review (AI-therapy statutes), the Pro Studio owner, server-derived identity
 * and independent Class A review, recorded under SOULLAB-TRUST-01 (#1985).
 */
import { NextResponse } from 'next/server';

export const CLINICAL_IPP_HOLD = true as const;

export function clinicalIppHoldResponse(): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: 'clinical_ipp_on_hold',
      message: 'Clinical assessment and treatment-planning tools are not available.',
    },
    { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
