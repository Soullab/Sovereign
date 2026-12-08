/**
 * Jeeves duplicate and version suggestions (pilot, MKA-10; founder ruling D2). GET, founder only.
 *
 * Read-only proposals. Nothing is merged, moved, overwritten or deleted here: the founder
 * applies a suggestion, if they agree, with the existing withdraw or supersede acts.
 */
import { NextRequest, NextResponse } from 'next/server';

import { json, teamLibraryAccess } from '@/lib/teamLibrary/routeAuth';
import { listSuggestions } from '@/lib/teamLibrary/suggestions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const who = await teamLibraryAccess(req, 'founder');
  if (who instanceof NextResponse) return who;
  try {
    return json({ suggestions: await listSuggestions() });
  } catch (error) {
    console.error('[team-library] suggestions failed', error instanceof Error ? error.message : error);
    return json({ error: 'Could not prepare suggestions' }, 500);
  }
}
