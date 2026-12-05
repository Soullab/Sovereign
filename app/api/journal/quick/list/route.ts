// Production web requires force-dynamic for runtime database access
// Capacitor builds: API routes are moved aside by scripts/build-capacitor.sh
export const dynamic = 'force-dynamic';

/**
 * Quick Journal API - Fast capture for dreams and day reflections
 * POST /api/journal/quick
 *
 * Designed for rapid capture at 2am dreams or midday reflections
 * Minimal friction, maximum presence
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, transaction } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import {
  recordFacetCrossing,
  validateFacetCrossingSource,
  type FacetCrossingRef,
} from '@/lib/house/facetCrossing.server';
// Journal entries remain Journal unless the member explicitly carries them
// across a governed facet boundary. Historical code wrote every sufficiently
// long entry into episodic_memories and invented title/significance/intensity
// metadata. That automatic crossing violated member authorship and the later
// episodic-mark provenance contract, so Journal no longer writes memory here.

// Skip during static export (Capacitor builds)

interface QuickJournalEntry {
  id: string;
  user_id: string;
  entry_type: 'dream' | 'day' | 'handwriting';
  content: string;
  tags: string[];
  source: string;
  created_at: string;
  // Audio fields (optional - present when voice recorded)
  audio_path?: string;
  audio_mime?: string;
  audio_duration_ms?: number;
  transcript_source?: string;
  transcript_confidence?: number;
  // Entry provenance/context. Handwriting OCR and Journal-room context share
  // one existing JSONB envelope; every field is optional and member-visible
  // context must remain member-authored (place is never inferred from GPS).
  meta?: {
    ocrProvider?: string;
    ocrConfidence?: number;
    hasImage?: boolean;
    imageSize?: number;
    place?: string;
    fromQuestion?: string;
  };
}

export async function POST(request: NextRequest) {
  try {
    // The owner of the entry is the member resolved from the verified session.
    //
    // BEFORE (2026-07-28): `userId` was taken from the request body and used
    // directly as the row owner, with no session resolution. Any caller could
    // write an entry into any member's journal by naming their id.
    //
    // AFTER: the body's `userId` is ignored entirely. It is still accepted in
    // the payload so older deployed clients do not break, but it selects
    // nothing. getMemberIdFromRequest resolves an auth_sessions-backed
    // credential and rejects a mismatched `x-member-id` claim.
    const userId = await getMemberIdFromRequest(request);
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      entryType,
      content,
      tags = [],
      source = 'quick_sheet',
      meta = null,
      sourceRef,
    } = body as {
      entryType?: string;
      content?: string;
      tags?: string[];
      source?: string;
      meta?: QuickJournalEntry['meta'] | null;
      sourceRef?: FacetCrossingRef;
    };

    if (!entryType || !['dream', 'day', 'handwriting'].includes(entryType)) {
      return NextResponse.json(
        { success: false, error: 'entryType must be "dream", "day", or "handwriting"' },
        { status: 400 }
      );
    }

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: 'content is required' },
        { status: 400 }
      );
    }

    if (sourceRef) {
      const carried = await validateFacetCrossingSource({
        memberId: userId,
        targetFacet: 'journal',
        sourceRef,
      });
      if (!carried) {
        return NextResponse.json(
          { success: false, error: 'Source not available for this crossing' },
          { status: 400 },
        );
      }
    }

    // Keeping the Journal entry is the authorship act. If the member arrived
    // through a governed facet crossing, the entry and the relational fact are
    // committed together. No copied relationship prose is stored here.
    const entry = await transaction(async (client) => {
      const result = await client.query<QuickJournalEntry>(`
        INSERT INTO quick_journal_entries (user_id, entry_type, content, tags, source, meta)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `, [userId, entryType, content.trim(), tags, source, meta ? JSON.stringify(meta) : null]);

      const kept = result.rows[0];

      if (sourceRef) {
        await recordFacetCrossing(client, {
          memberId: userId,
          crossingId: sourceRef.crossingId,
          sourceFacet: sourceRef.sourceFacet,
          sourceRefId: sourceRef.sourceRefId,
          targetFacet: 'journal',
          targetRefId: kept.id,
        });
      }

      return kept;
    });

    console.log(`✅ [QuickJournal] ${entryType} entry saved for user ${userId.substring(0, 8)}...`);

    // Reflection is a separate facet. A Journal entry crosses there only
    // through the member-facing "Keep as a reflection" gesture on the kept
    // entry, handled by /api/journal/quick/[id]/reflection.
    return NextResponse.json({
      success: true,
      entryId: entry.id,
      entryType: entry.entry_type,
      createdAt: entry.created_at,
      meta: entry.meta ?? null
    });

  } catch (error) {
    console.error('❌ [QuickJournal] Error saving entry:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to save journal entry' },
      { status: 500 }
    );
  }
}

// GET - Retrieve entries for a user
export async function GET(request: NextRequest) {
  // Static export: return stub response during pre-rendering
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ stub: true });
  }
  try {
    const { searchParams } = new URL(request.url);

    // Whose entries are returned is decided by the verified session, never by
    // the caller.
    //
    // BEFORE (2026-07-28): `searchParams.get('userId') || x-member-id header`.
    // Both are caller-supplied claims, so anyone could read any member's
    // journal by passing their id.
    //
    // AFTER: a `userId` query param is ignored. getMemberIdFromRequest resolves
    // the session and rejects a mismatched `x-member-id` claim outright.
    const userId = await getMemberIdFromRequest(request);
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const entryType = searchParams.get('type'); // optional filter
    const limit = parseInt(searchParams.get('limit') || '20', 10);

    // Build list of all possible user IDs to check (handles legacy ID migrations)
    // This includes: current UUID, username, and legacy 'username-nezat' format
    const userIds: string[] = [userId];

    // If userId is a UUID, look up the member's username for legacy entries
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidPattern.test(userId)) {
      try {
        const memberResult = await query<{ username: string }>(
          'SELECT username FROM members WHERE id::text = $1',
          [userId]
        );
        if (memberResult.rows.length > 0) {
          const username = memberResult.rows[0].username;
          userIds.push(username);
          userIds.push(`${username}-nezat`); // Legacy format
          console.log(`📚 [QuickJournal] Checking entries for IDs: ${userIds.join(', ')}`);
        }
      } catch (e) {
        // Members table might not exist, continue with just userId
      }
    }

    // Build query with all possible user IDs
    const placeholders = userIds.map((_, i) => `$${i + 1}`).join(', ');
    let queryStr = `
      SELECT * FROM quick_journal_entries
      WHERE user_id IN (${placeholders})
    `;
    const params: (string | number)[] = [...userIds];

    if (entryType && ['dream', 'day', 'handwriting'].includes(entryType)) {
      queryStr += ` AND entry_type = $${params.length + 1}`;
      params.push(entryType);
    }

    queryStr += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await query<QuickJournalEntry>(queryStr, params);

    return NextResponse.json({
      success: true,
      entries: result.rows,
      count: result.rows.length
    });

  } catch (error) {
    console.error('❌ [QuickJournal] Error fetching entries:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch journal entries' },
      { status: 500 }
    );
  }
}
