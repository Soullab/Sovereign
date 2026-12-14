// Production web requires force-dynamic for runtime database access.
export const dynamic = 'force-dynamic';

/**
 * New Work's opening conversation, kept with its Work (founder ruling 2026-12-14).
 * POST keeps it once the writing exists. Sanctuary, or a setting that cannot be read AT THE SAVE, keeps nothing.
 * DELETE removes it, by the writer's own act.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { admittedToStudio, writersStudioStanding } from '@/lib/writersStudio/betaAccessServer';
import { resolveStudioPosture } from '@/lib/sanctuary/studioPosture';
import { MAX_OPENING_RECEIPT_CHARS, OPENING_UUID } from '@/lib/writersStudio/openingReceipt';
import { deleteOpeningConversation, saveOpeningConversation, type OpeningExchange } from '@/lib/writersStudio/openingConversationStore';

const PRIVATE = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const;
const MAX_EXCHANGES = 500;
const MAX_TEXT = 20_000;
const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: PRIVATE });

function exchangesFrom(value: unknown): OpeningExchange[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_EXCHANGES) return null;
  const out: OpeningExchange[] = [];
  for (const item of value) {
    const { words, reply, receipt } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (typeof words !== 'string' || !words.trim() || words.length > MAX_TEXT) return null;
    if (typeof reply !== 'string' || !reply.trim() || reply.length > MAX_TEXT) return null;
    if (typeof receipt !== 'string' || !receipt || receipt.length > MAX_OPENING_RECEIPT_CHARS) return null;
    out.push({ words, reply, receipt });
  }
  return out;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.CAPACITOR_BUILD) return NextResponse.json({ error: 'Not available in static build' }, { status: 501 });
  const memberId = await getMemberIdFromRequest(req);
  if (!memberId) return answer(401, { error: 'unauthenticated' });
  if (!admittedToStudio(await writersStudioStanding(memberId))) return answer(403, { refusal: 'not_in_beta_pilot' });
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return answer(400, { refusal: 'malformed' });
  const body = raw as Record<string, unknown>;

  // Asked again here, at the save: receipts earned in Ordinary keep nothing once the writer has turned Sanctuary on.
  const posture = await resolveStudioPosture(memberId, body);
  if (!posture.keep || !posture.witness) {
    return answer(409, { refusal: posture.sanctuary ? 'sanctuary_not_kept' : 'posture_undeclared' });
  }
  const exchanges = exchangesFrom(body.exchanges);
  if (!OPENING_UUID.test(id) || typeof body.openingId !== 'string' || !OPENING_UUID.test(body.openingId) || !exchanges) {
    return answer(400, { refusal: 'malformed' });
  }
  try {
    const saved = await saveOpeningConversation({ memberId, manuscriptId: id, openingId: body.openingId, exchanges, keep: posture.witness });
    if (saved.ok) return answer(200, { threadId: saved.threadId });
    return answer({ not_found: 404, not_genuine: 422, deleted: 410, conflict: 409 }[saved.refusal], { refusal: saved.refusal });
  } catch {
    // Never the error itself: a database message can quote the row it refused.
    console.error('[opening-conversation] could not be kept');
    return answer(500, { refusal: 'not_kept' });
  }
}

/* No Studio-access check: a writer can always delete what they said, whatever their standing in the beta. */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.CAPACITOR_BUILD) return NextResponse.json({ error: 'Not available in static build' }, { status: 501 });
  const memberId = await getMemberIdFromRequest(req);
  if (!memberId) return answer(401, { error: 'unauthenticated' });
  const { id } = await ctx.params;
  const thread = req.nextUrl.searchParams.get('thread') ?? '';
  if (!OPENING_UUID.test(id) || !OPENING_UUID.test(thread)) return answer(404, { refusal: 'not_found' });
  try {
    return (await deleteOpeningConversation(memberId, id, thread)) ? answer(200, { deleted: true }) : answer(404, { refusal: 'not_found' });
  } catch {
    console.error('[opening-conversation] could not be deleted');
    return answer(500, { refusal: 'not_deleted' });
  }
}
