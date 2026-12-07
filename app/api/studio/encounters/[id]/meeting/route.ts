export const dynamic = 'force-dynamic';

/**
 * Meeting review, Stage 1b (#1895). Contract: docs/design/contracts/session-room-meeting.md.
 *
 * Access is participant membership of THIS meeting (or a review grant every participant
 * approved), never ownership of the Encounter: the practitioner who created the Encounter
 * reads nothing here unless they are a participant. A meeting the member may not open is
 * answered exactly like one that does not exist.
 *
 * No MAIA call exists on this route.
 */
import { NextRequest, NextResponse } from 'next/server';
import db from '@/lib/db/postgres';
import { requireSessionMember } from '@/lib/auth/requireSessionMember';
import * as store from '@/lib/meetingReview/store';

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

function reply(outcome: store.Outcome<unknown>) {
  if (outcome.ok) return null;
  const body = outcome.refusal === 'not_found' ? { error: 'Not found' } : { error: 'Refused', refusal: outcome.refusal };
  return NextResponse.json(body, { status: outcome.status, headers: NO_STORE });
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && UUID.test(x)) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function GET(request: NextRequest, { params }: Params) {
  const actor = await requireSessionMember(request);
  if ('error' in actor) return actor.error;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  try {
    const outcome = await store.readMeeting(db, id, actor.memberId);
    return reply(outcome) ?? NextResponse.json({ meeting: (outcome as { value: unknown }).value }, { headers: NO_STORE });
  } catch (error) {
    console.error('[MeetingReview] GET failed');
    return NextResponse.json({ error: 'Failed to load meeting' }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const actor = await requireSessionMember(request);
  if ('error' in actor) return actor.error;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: NO_STORE });
  }

  const action = str(body.action);
  try {
    const outcome = await store.changeMeeting<unknown>(id, actor.memberId, async (ctx): Promise<store.Outcome<unknown>> => {
      switch (action) {
        case 'import':
          return store.importRecord(ctx, str(body.text), body.source === 'upload' ? 'upload' : 'manual');
        case 'consent':
          return store.answerConsent(ctx, str(body.purpose), str(body.answer));
        case 'speaker':
          return store.setSpeaker(ctx, strings(body.turnIds), str(body.participantId));
        case 'confirm_speaker':
          return store.confirmSpeaker(ctx, str(body.turnId));
        case 'propose':
          return store.propose(ctx, str(body.kind) as never, {
            text: str(body.text), basis: str(body.basis) as never, dependsOn: strings(body.dependsOn), basisNote: str(body.basisNote),
          });
        case 'revise':
          return store.revise(ctx, str(body.contributionId), {
            text: str(body.text), basis: str(body.basis) as never, dependsOn: strings(body.dependsOn), basisNote: str(body.basisNote),
          });
        case 'accept':
          return store.accept(ctx, str(body.contributionId));
        case 'decline':
          return store.decline(ctx, str(body.contributionId));
        case 'note':
          return store.writeNote(ctx, str(body.body), body.visibility === 'shared' ? 'shared' : 'private');
        case 'share_note':
          return store.shareNote(ctx, str(body.noteId));
        case 'delete_note':
          return store.deleteNote(ctx, str(body.noteId));
        case 'intention':
          return store.setIntention(ctx, str(body.text));
        case 'grant':
          return store.proposeGrant(ctx, str(body.username));
        case 'grant_decision':
          return store.decideGrant(ctx, str(body.grantId), body.decision === 'approve' ? 'approve' : 'decline');
        default:
          return { ok: false, status: 400, refusal: 'invalid_purpose' };
      }
    });
    const refusal = reply(outcome);
    if (refusal) return refusal;
    const view = await store.readMeeting(db, id, actor.memberId);
    return NextResponse.json(
      { result: (outcome as { value: unknown }).value, meeting: view.ok ? view.value : null },
      { headers: NO_STORE },
    );
  } catch (error) {
    // A closed consent generation (EXP-21) is an expected refusal, not a failure.
    if (error instanceof Error && error.message.includes('encounter-consent-generation-')) {
      return NextResponse.json({ error: 'Refused', refusal: 'not_permitted' }, { status: 409, headers: NO_STORE });
    }
    console.error('[MeetingReview] POST failed', action);
    return NextResponse.json({ error: 'Failed to update meeting' }, { status: 500, headers: NO_STORE });
  }
}
