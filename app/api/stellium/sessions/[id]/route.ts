/**
 * STELLIUM SESSION API - Single Session
 *
 * Operations on a single session including MAIA integration
 */

export const dynamic = 'force-dynamic';
export async function generateStaticParams() { return []; }

import { NextRequest, NextResponse } from 'next/server';
import {
  getSession,
  updateSession,
  cancelSession,
  storeMaiaPrep,
  getSessionContext,
  markFollowUpSent,
  getClientJourney,
} from '@/lib/stellium/sessions';
import { sessionMember } from '@/lib/stellium/sessionPractice';

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/stellium/sessions/[id]
 * Get a single session with optional context
 *
 * The owner is the verified session's member (practitioner_sessions.practitioner_id = members.id).
 * Query params:
 * - context: if 'true', include MAIA context (client history, themes)
 * - journey: if 'true', include full client journey
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  // Static export: return stub response during pre-rendering
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ stub: true });
  }
  try {
    const { id: sessionId } = await params;
    const searchParams = request.nextUrl.searchParams;
    const member = await sessionMember(request);
    if ('response' in member) return member.response;
    const practitionerId = member.memberId;

    // Get base session first (someone else's session is answered as not found)
    const session = await getSession(practitionerId, sessionId);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    // Return full MAIA context if requested
    if (searchParams.get('context') === 'true') {
      const context = await getSessionContext(practitionerId, sessionId);
      return NextResponse.json(context);
    }

    // Return full client journey if requested
    if (searchParams.get('journey') === 'true' && session.client_id) {
      const journey = await getClientJourney(practitionerId, session.client_id);
      return NextResponse.json({
        session,
        journey,
      });
    }

    return NextResponse.json({ session });
  } catch (error) {
    console.error('[Stellium Session API] Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch session' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/stellium/sessions/[id]
 * Update a session
 *
 * Body can include:
 * - maiaPrep: store MAIA's session preparation
 * - markFollowUpSent: mark follow-up as sent
 * - ...other session fields
 */
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: sessionId } = await params;
    const body = await request.json();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { practitionerId: _ignored, maiaPrep, markFollowUpSent: sendFollowUp, ...updateData } = body;

    const member = await sessionMember(request);
    if ('response' in member) return member.response;
    const practitionerId = member.memberId;

    // Every branch below acts on a session only when it is this member's own.
    if (!(await getSession(practitionerId, sessionId))) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    // Store MAIA's session prep
    if (maiaPrep) {
      await storeMaiaPrep(practitionerId, sessionId, maiaPrep);
      const session = await getSession(practitionerId, sessionId);
      return NextResponse.json({ success: true, session });
    }

    // Mark follow-up as sent
    if (sendFollowUp) {
      await markFollowUpSent(practitionerId, sessionId);
      const session = await getSession(practitionerId, sessionId);
      return NextResponse.json({ success: true, session });
    }

    // Regular update
    const session = await updateSession(practitionerId, sessionId, updateData);

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, session });
  } catch (error) {
    console.error('[Stellium Session API] Update error:', error);
    return NextResponse.json(
      { error: 'Failed to update session' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/stellium/sessions/[id]
 * Cancel a session
 *
 * Query params:
 * - reason: optional cancellation reason
 */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: sessionId } = await params;
    const searchParams = request.nextUrl.searchParams;
    const reason = searchParams.get('reason') || undefined;

    const member = await sessionMember(request);
    if ('response' in member) return member.response;
    const practitionerId = member.memberId;

    const success = await cancelSession(practitionerId, sessionId, reason);

    if (!success) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      action: 'cancelled',
    });
  } catch (error) {
    console.error('[Stellium Session API] Cancel error:', error);
    return NextResponse.json(
      { error: 'Failed to cancel session' },
      { status: 500 }
    );
  }
}
