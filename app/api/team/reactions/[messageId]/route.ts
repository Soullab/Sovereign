import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { toggleReaction } from '@/lib/team/ChannelService';
import { requireChannelAccess } from '@/lib/team/permissions';
import { query } from '@/lib/db/postgres';

export const dynamic = 'force-dynamic';

const ALLOWED_EMOJI = new Set([
  '👍','👎','❤️','🔥','🎉','✅','❌','🤔','👀','🙌',
  '😂','😅','🚀','💡','⚡','🌊','🌿','✨','🙏','💪',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ messageId: string }> }
) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { messageId } = await params;
  if (!UUID_RE.test(messageId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const body = await request.json().catch(() => ({}));
  const emoji = body?.emoji;

  if (!emoji || !ALLOWED_EMOJI.has(emoji)) {
    return NextResponse.json({ error: 'Invalid emoji' }, { status: 400 });
  }

  // A reaction is a write into the message's channel, so it needs the same
  // access as posting there. Before 2026-12-05 this route checked sign-in only:
  // anyone holding a message id could react in any channel, private included
  // (fix unit F6). An unknown message and a message the caller may not reach
  // answer identically, so the route does not confirm that a message exists.
  const msg = await query<{ channel_id: string }>(
    `SELECT channel_id FROM team_messages WHERE id = $1 AND deleted_at IS NULL`,
    [messageId]
  );
  const channelId = msg.rows[0]?.channel_id;
  const access = channelId
    ? await requireChannelAccess(channelId, memberId, 'write')
    : { allowed: false };
  if (!access.allowed) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const action = await toggleReaction(messageId, memberId, emoji);
  return NextResponse.json({ action });
}
