import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import {
  CREATIVE_FIELD_ROLES,
  CREATIVE_FIELD_STANDING,
  CREATIVE_TOOLS,
  OBLIGATION_TEXT,
  type CreativeFieldPayload,
} from '@/lib/creative/toolRegistry';
import { STORY_PREVIEW_IDS, type StoryPreviewId } from '@/lib/marketing/unfoldingStory/types';
import { unfoldingStoryPreview } from '@/lib/marketing/unfoldingStory/writersStudio';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const PREVIEW_HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } as const;

const PREVIEWS: Record<StoryPreviewId, typeof unfoldingStoryPreview> = {
  'unfolding-story': unfoldingStoryPreview,
};

/**
 * Creative Field, stage 1 (Soullab/Sovereign#2417). Internal team only.
 * Read-only: no write path, no generation, no member data.
 *
 * Reachable from the public internet (Caddy exempts it from the LAN/Tailscale-only
 * admin rule, founder ruling 2026-12-05, #2422). So, like the other marketing
 * routes, it accepts personal member sessions only: the shared admin password
 * identifies no one and must not be guessable from outside.
 *
 * Private previews (founder ruling D1, #2422, 2026-12-06): `?preview=unfolding-story`
 * returns a draft marketing composition to the same audience, after the same checks.
 * The draft's words live only in a server-only module and leave the server only here,
 * uncached and marked noindex. Without the parameter the response is unchanged.
 */
export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, CREATIVE_FIELD_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return NextResponse.json(
      { error: 'Sign in with your own account. The shared admin password is not accepted here.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const preview = req.nextUrl.searchParams.get('preview');
  if (preview !== null) {
    if (!(STORY_PREVIEW_IDS as readonly string[]).includes(preview)) {
      return NextResponse.json({ error: 'Unknown preview.' }, { status: 404, headers: PREVIEW_HEADERS });
    }
    return NextResponse.json({ preview: PREVIEWS[preview as StoryPreviewId]() }, { headers: PREVIEW_HEADERS });
  }

  const body: CreativeFieldPayload = {
    standing: CREATIVE_FIELD_STANDING,
    tools: CREATIVE_TOOLS,
    obligationText: OBLIGATION_TEXT,
  };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
