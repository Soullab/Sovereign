// Production requires force-dynamic for database access
export const dynamic = 'force-dynamic';

/**
 * Register new member
 * Called after passkey validation during onboarding
 *
 * ROBUST DESIGN:
 * - Works even if invites table doesn't exist
 * - SOULLAB-* passkeys always accepted (admin passkeys)
 * - Falls back gracefully on missing columns
 * - Detailed error logging for debugging
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, transaction } from '@/lib/db/postgres';
import { resolveAdmission, admissionRefusalMessage } from '@/lib/auth/passkeyAdmission';
import { ADULT_AGE, adultGateBody, ageInYears } from '@/lib/auth/adultStanding';
import { createSession, revokeSession, validateSession } from '@/lib/auth/serverSessions';
import { hashPassword } from '@/lib/auth/passwordUtils';
import { insertMemberWithProvenEmail, memberCreationRefusalResponse } from '@/lib/auth/memberCreation';
import { accountCreationIpRefusal } from '@/lib/auth/authRateLimits';
import {
  checkRateLimit,
  getClientIP,
  buildRateLimitHeaders
} from '@/lib/auth/rateLimiter';

const ENDPOINT = '/api/members/register';

// =============================================================================
// CORS HELPERS - Required for Capacitor/mobile app cross-origin requests
// =============================================================================

const ALLOWED_ORIGINS = new Set([
  'https://soullab.life',
  'http://localhost:5173',
  'http://localhost:3000',
  'capacitor://localhost',
  'ionic://localhost',
  'null', // WebKit sometimes reports this for file-like/Capacitor contexts
]);

function getCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get('origin');

  let allowedOrigin: string;
  if (origin === 'null') {
    allowedOrigin = 'null';
  } else if (origin && ALLOWED_ORIGINS.has(origin)) {
    allowedOrigin = origin;
  } else {
    allowedOrigin = 'https://soullab.life';
  }

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, X-Member-Id',
    'Access-Control-Allow-Credentials': 'true',
    'Cache-Control': 'private, no-store',
    'Vary': 'Origin',
  };
}

/**
 * CORS Preflight Handler
 */
export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(req),
  });
}

// Safe query that returns empty result on table/column errors
async function safeQuery(sql: string, params: unknown[] = []): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null; error?: string }> {
  try {
    const result = await query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    // Log but don't throw - return empty result
    if (message.includes('does not exist') || message.includes('column')) {
      console.warn(`[MEMBERS] Query skipped (missing table/column): ${message}`);
      return { rows: [], rowCount: 0, error: message };
    }
    throw error; // Re-throw unexpected errors
  }
}

export async function POST(request: NextRequest) {
  const corsHeaders = getCorsHeaders(request);
  const clientIP = getClientIP(request);

  try {
    // Rate limit: 3 registrations per 10 minutes per IP
    const rateLimitResult = await checkRateLimit(clientIP, 'ip', ENDPOINT);
    if (!rateLimitResult.allowed) {
      const headers = { ...corsHeaders, ...buildRateLimitHeaders(rateLimitResult) };
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers }
      );
    }

    const body = await request.json();
    const { passkey, username, password, name, email: rawEmail, preferredName, birthDate } = body;
    const email: string | null = typeof rawEmail === 'string' && rawEmail.trim() ? rawEmail.toLowerCase().trim() : null;

    console.log('[MEMBERS] Registration attempt');

    if (!passkey || !username || !password) {
      console.log('[MEMBERS] Missing required fields');
      return NextResponse.json(
        { error: 'Passkey, username, and password required' },
        { status: 400, headers: corsHeaders }
      );
    }

    // 🔞 ADULTS-ONLY-01 (founder rulings 2026-11-29): a birth date showing under 18
    // is refused before the invite is spent. The case-by-case path for minors is
    // CLOSED until the CT PA 26-15 § 6 safeguards and § 6(b) parental tools exist.
    {
      const age = ageInYears(typeof birthDate === 'string' ? birthDate : null);
      if (age !== null && age < ADULT_AGE) {
        console.log('[MEMBERS] Registration refused: under 18 (ADULTS-ONLY-01)');
        return NextResponse.json(adultGateBody('minor'), { status: 403, headers: corsHeaders });
      }
    }

    // An email is attached to an account only through the emailed-code flow
    // (sign in with the email code). This invitation path creates the account
    // with no email; a request that carries one is refused, not trimmed.
    if (email !== null) {
      return NextResponse.json(
        {
          success: false,
          error: 'To save an email, sign in with your email code instead. Your account can be created without one.',
          code: 'EMAIL_REQUIRES_SIGNIN',
          reason: 'EMAIL_REQUIRES_SIGNIN',
        },
        { status: 400, headers: corsHeaders }
      );
    }
    const creationLimit = await accountCreationIpRefusal(request, corsHeaders);
    if (creationLimit) return creationLimit;

    const normalizedPasskey = passkey.toUpperCase().trim();
    // Preserve user's chosen casing for display, trim whitespace only
    const cleanUsername = username.trim();

    /* ADMISSION. ONE predicate, shared with /api/members/check.

       Before this repair the gate here was `isAdminPasskey()` — a FORMAT check
       standing in for authorization — and the invite lookup that followed was
       advisory, with a comment saying an absent invite was "fine". Any string
       beginning SOULLAB-/MAIA-/PIONEER-/FOUNDING- therefore registered with no
       invitation at all. A real pending invite is now REQUIRED. */
    const admission = await resolveAdmission(normalizedPasskey);

    if (admission.kind === 'existing_member') {
      console.log('[MEMBERS] Registration refused: existing member');
      return NextResponse.json(
        { error: 'This passkey has already been used. If this is you, try signing in instead.' },
        { status: 409, headers: corsHeaders }
      );
    }

    if (admission.kind === 'refused') {
      console.log(`[MEMBERS] Registration refused (${admission.reason})`);
      /* An unreadable invite table is an outage on our side, not the caller's
         error — everything else is a bad or spent credential. */
      const status = admission.reason === 'invite_lookup_unavailable' ? 503 : 400;
      return NextResponse.json(
        { error: admissionRefusalMessage(admission.reason) },
        { status, headers: corsHeaders }
      );
    }

    /* The invite that admits this member; redeemed below, exactly once. */
    const inviteId: string = admission.inviteId;

    // Check if username already taken (case-insensitive)
    const existingUsername = await safeQuery(
      'SELECT id FROM members WHERE LOWER(username) = LOWER($1)',
      [cleanUsername]
    );

    if (existingUsername.rows.length > 0) {
      console.log(`[MEMBERS] Username already taken: ${cleanUsername}`);
      return NextResponse.json(
        { error: 'Username already taken. Please choose a different one.' },
        { status: 409, headers: corsHeaders }
      );
    }

    // Hash password with bcrypt
    const passwordHash = await hashPassword(password);
    const displayName = name || username;

    // The member row is written through the shared creation helper (no email).
    // birth_date triggers auto-computation of developmental_tier via DB trigger
    let result: { rows: Record<string, unknown>[] };
    try {
      const created = await transaction((client) =>
        insertMemberWithProvenEmail(client, {
          email: null,
          columns: {
            passkey: normalizedPasskey,
            username: cleanUsername,
            password_hash: passwordHash,
            name: displayName,
            onboarding_step: 'test-elemental',
            birth_date: birthDate || null,
          },
          returning: ['username', 'name', 'onboarded', 'onboarding_step', 'created_at', 'developmental_tier', 'guardian_required'],
        })
      );
      result = { rows: [created] };
    } catch (error) {
      const refusal = memberCreationRefusalResponse(error, corsHeaders);
      if (refusal) return refusal;
      console.error(`[MEMBERS] Insert failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return NextResponse.json(
        { error: 'Registration failed. Please try again or contact support.' },
        { status: 500, headers: corsHeaders }
      );
    }

    if (result.rows.length === 0) {
      console.error('[MEMBERS] Insert returned no rows');
      return NextResponse.json(
        { error: 'Registration failed. Please try again.' },
        { status: 500, headers: corsHeaders }
      );
    }

    const member = result.rows[0];
    console.log(`[MEMBERS] Successfully registered: ${cleanUsername} (${member.id})`);

    /* Redeem the invite that admitted this member. `inviteId` is no longer
       optional: registration cannot reach here without one. The conditional
       WHERE still prevents double redemption under a race. */
    {
      const updateResult = await safeQuery(
        `UPDATE invites
         SET status = 'redeemed', redeemed_by = $1, redeemed_at = NOW()
         WHERE id = $2 AND status = 'pending'`,
        [member.id, inviteId]
      );

      if (!updateResult.error && updateResult.rowCount === 1) {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[MEMBERS] Invite redeemed: ${inviteId}`);
        }
      } else if (!updateResult.error && updateResult.rowCount === 0) {
        // Race condition: invite was already redeemed between check and update
        // Member was still created, but invite might have been used by another request
        // Always warn (even in prod) - this is a "should rarely happen" sentinel
        console.warn(`[MEMBERS] Race sentinel [redeem]: invite=${inviteId.slice(0, 8)}... state changed before update`);
      }
    }

    // Mint a real server session immediately — the member is authenticated on
    // registration, never reliant on localStorage beta_user or a forgeable
    // x-member-id (closes the sessionless-onboarding generator). This legacy
    // path has already committed the member and invite. A later session failure
    // must say so and require sign-in, never report authenticated success.
    const memberPayload = {
      id: member.id,
      username: member.username,
      name: member.name,
      onboarded: member.onboarded,
      onboardingStep: member.onboarding_step,
      developmentalTier: member.developmental_tier || null,
      guardianRequired: member.guardian_required || false,
    };

    let issuedSession: Awaited<ReturnType<typeof createSession>> | undefined;
    try {
      const userAgent = request.headers.get('user-agent') || '';
      const session = await createSession({ memberId: String(member.id), ipAddress: clientIP, userAgent });
      issuedSession = session;
      const readback = await validateSession(session.sessionToken);
      const readbackExpiry = readback ? new Date(readback.expiresAt).getTime() : NaN;
      if (
        !readback
        || readback.id !== session.id
        || readback.memberId !== String(member.id)
        || readback.sessionToken !== session.sessionToken
        || readback.revoked
        || !Number.isFinite(readbackExpiry)
        || readbackExpiry <= Date.now()
      ) {
        throw new Error('registration session readback did not match issuance');
      }
      const response = NextResponse.json({
        success: true,
        authenticated: true,
        member: memberPayload,
        // Token in the body for the Capacitor/iOS x-session-token path: this route
        // is CORS-open to capacitor://localhost, and native clients can't read the
        // httpOnly maia_session cookie cross-origin.
        session: { token: session.sessionToken, expiresAt: session.expiresAt.toISOString() },
      }, { headers: corsHeaders });
      const cookieOpts = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax' as const,
        path: '/',
        expires: session.expiresAt,
      };
      response.cookies.set('maia_session', session.sessionToken, cookieOpts); // REAL token — never 'active'
      response.cookies.set('maia_member_id', String(member.id), cookieOpts);
      response.cookies.set('maia_tier', 'free', cookieOpts);
      response.cookies.set('maia_roles', JSON.stringify(['member']), cookieOpts);
      return response;
    } catch {
      if (issuedSession) {
        await revokeSession(issuedSession.id, 'registration_session_issuance_failed');
      }
      console.error('[MEMBERS] Account created; secure session could not be confirmed');
      return NextResponse.json({
        success: false,
        authenticated: false,
        registrationCreated: true,
        error: 'Your account was created, but we could not confirm a secure session. Please sign in to continue.',
        reason: 'session_issuance_failed',
        recovery: { action: 'signin', path: '/signin' },
      }, { status: 503, headers: corsHeaders });
    }

  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const stack = error instanceof Error ? error.stack : '';
    console.error(`[MEMBERS] Register error: ${message}`);
    console.error(`[MEMBERS] Stack: ${stack}`);

    return NextResponse.json(
      { error: 'Registration failed. Please try again or contact support.' },
      { status: 500, headers: getCorsHeaders(request) }
    );
  }
}
