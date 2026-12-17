export const dynamic = 'force-dynamic';
/**
 * COMMUNITY USER STATS — the signed-in member's own counts.
 *
 * IDENTITY (security): the member is derived from a VERIFIED session credential
 * (maia_session cookie or x-session-token header) via getMemberIdFromRequest.
 * A `?userId=` query parameter is ignored. Before this, the route read
 * `?userId=` and returned that member's breakthrough, conversation and memory
 * counts to any caller, signed in or not.
 */
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  // Static export: return stub response during pre-rendering
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ success: true, stats: { posts: 0, comments: 0, hearts: 0, breakthroughs: 0, memories: 0 } });
  }

  const userId = await getMemberIdFromRequest(request);
  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'Authentication required' },
      { status: 401, headers: NO_STORE }
    );
  }

  try {
    const [
      breakthroughsResult,
      conversationsResult,
      memoriesResult
    ] = await Promise.all([
      query('SELECT COUNT(*) as count FROM breakthrough_moments WHERE user_id = $1', [userId]),
      query('SELECT COUNT(*) as count FROM conversation_turns WHERE user_id = $1', [userId]),
      query('SELECT COUNT(*) as count FROM developmental_memories WHERE user_id = $1', [userId])
    ]);

    const breakthroughs = parseInt(breakthroughsResult.rows[0]?.count || '0');
    const conversations = parseInt(conversationsResult.rows[0]?.count || '0');
    const memories = parseInt(memoriesResult.rows[0]?.count || '0');

    return NextResponse.json({
      success: true,
      stats: {
        posts: 0, // No community posts count yet
        comments: conversations, // Conversation turns with MAIA
        hearts: 0, // No reactions table yet
        breakthroughs,
        memories
      },
      timestamp: new Date().toISOString()
    }, { headers: NO_STORE });

  } catch (error) {
    console.error('❌ [User Stats API] Error:', error);
    return NextResponse.json({
      success: false,
      error: 'Failed to fetch user stats'
    }, { status: 500, headers: NO_STORE });
  }
}
