// Production requires force-dynamic for database access
export const dynamic = 'force-dynamic';

/**
 * ADULTS-ONLY-01: session-owned adult attestation for the MAIA companion.
 *
 * GET  -> { standing }                    the verified member's standing (lib/auth/adultStanding.ts)
 * POST { confirmed: true } -> { standing } records "I am 18 or older"
 *
 * ⭐ NO NEW STORE: writes through the canonical owner, lib/studios/ageAttestation.ts
 * (member_age_attestations, founder ruling 2026-11-16, #1900, append-only), with
 * studio_path NULL because this door is the companion, not a Studio program.
 *
 * The member is ALWAYS the one resolved from the verified session; a conflicting body
 * member claim is refused. A recorded birth date under 18 cannot be overridden, and
 * nothing is written for it (founder ruling "Yes, closed for now", 2026-11-29).
 */
import { NextRequest, NextResponse } from 'next/server';
import { deriveVerifiedAccess } from '@/lib/auth/verifiedAccess';
import { AuthOriginError, requireSameOriginAuthMutation } from '@/lib/auth/returnDestination';
import { recordAgeAttestation } from '@/lib/studios/ageAttestation';
import { ADULT_AGE, adultGateBody, ageInYears, getAdultStanding, readBirthDate } from '@/lib/auth/adultStanding';

function json(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Cache-Control', 'private, no-store');
  return NextResponse.json(body, { ...init, headers });
}

async function verifiedMemberId(request: NextRequest): Promise<{ memberId: string | null; response: NextResponse | null }> {
  const authority = await deriveVerifiedAccess(request);
  if (!authority.authenticated || !authority.memberId) {
    return {
      memberId: null,
      response: json(
        { error: 'Authentication required', reason: authority.reason ?? 'unauthenticated' },
        { status: authority.reason === 'authority_unavailable' ? 503 : 401 },
      ),
    };
  }
  return { memberId: authority.memberId, response: null };
}

export async function GET(request: NextRequest) {
  const auth = await verifiedMemberId(request);
  if (auth.response) return auth.response;
  return json({ standing: await getAdultStanding(auth.memberId!) });
}

export async function POST(request: NextRequest) {
  try {
    requireSameOriginAuthMutation(request);
  } catch (error) {
    if (error instanceof AuthOriginError) {
      return json({ error: 'Request origin refused', reason: error.code }, { status: 403 });
    }
    throw error;
  }

  const auth = await verifiedMemberId(request);
  if (auth.response) return auth.response;
  const memberId = auth.memberId!;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid');
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'Object body required', reason: 'invalid_body' }, { status: 400 });
  }
  if (body.memberId !== undefined && body.memberId !== memberId) {
    return json({ error: 'Member claim does not match authenticated session', reason: 'member_claim_mismatch' }, { status: 403 });
  }
  if (body.confirmed !== true) {
    return json({ error: 'Confirmation required', reason: 'not_confirmed' }, { status: 400 });
  }

  const before = await getAdultStanding(memberId);
  if (before === 'adult') return json({ standing: 'adult' });
  if (before === 'unknown') {
    return json({ error: 'Could not record confirmation', reason: 'unavailable' }, { status: 503 });
  }
  // A birth date under 18 cannot be attested past, and nothing is written for it.
  // (A latest *supervised-minor* Studio attestation is different: the member is now
  // stating they are an adult, so a new adult row is appended. The birth-date check
  // above still holds.)
  if (before === 'minor') {
    const birth = await readBirthDate(memberId);
    const age = birth === 'unknown' ? null : ageInYears(birth);
    if (birth === 'unknown' || (age !== null && age < ADULT_AGE)) {
      return json(adultGateBody('minor'), { status: 403 });
    }
  }

  try {
    await recordAgeAttestation(memberId, { band: 'adult' }, null);
  } catch {
    return json({ error: 'Could not record confirmation', reason: 'unavailable' }, { status: 503 });
  }
  const after = await getAdultStanding(memberId);
  if (after === 'minor') return json(adultGateBody('minor'), { status: 403 });
  return json({ standing: after });
}
