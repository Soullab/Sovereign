import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { roadmapTaskIds } from '@/lib/marketing/strategicRoadmap2027';
import { DRAFT_LIMITS, DRAFTS_STANDING, BRAND_VOICE_NOTES, isDraftKind, isDraftStatus, isText } from '@/lib/marketing/drafts';
import {
  authorizePublication,
  commentOnDraft,
  createDraft,
  getDraft,
  listDrafts,
  reviseDraft,
  setDraftStatus,
  updateDraftDetails,
  withdrawPublication,
  type DraftActor,
  type WriteResult,
} from '@/lib/marketing/draftsState';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * MKT-CC-04 · creative drafts in the marketing workspace (#2422).
 *
 * One exact path (Caddy exempts it from the LAN/Tailscale-only admin rule), so personal member
 * sessions only: the shared admin password identifies no one, and every draft, revision,
 * comment and standing change belongs to a named person.
 *
 *   GET                 → list of drafts
 *   GET ?id=<uuid>      → one draft with its versions, comments and events
 *   POST { action, … }  → create · revise · details · comment · status · authorize · withdraw
 *
 * Nothing here sends or posts anything. "authorize" and "withdraw" are founder-only.
 */
const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

async function personal(req: NextRequest): Promise<DraftActor | NextResponse> {
  const auth = await checkAdminAuth(req, MARKETING_WORKSPACE_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return bad('Sign in with your own account. The shared admin password is not accepted here.', 403);
  }
  return { memberId: auth.memberId, role: auth.role };
}

const REFUSAL: Record<Exclude<WriteResult, { ok: true }>['reason'], [number, string]> = {
  not_found: [404, 'That draft does not exist.'],
  conflict: [409, 'Someone changed this draft since you loaded it. Refresh to see the latest version.'],
  self_approval: [403, 'Someone other than the author of the current version approves it.'],
  not_approved: [409, 'Only work approved as drafted can be authorized for publication.'],
  founder_only: [403, 'Only the founder authorizes publication.'],
  not_authorized: [409, 'This draft is not authorized for publication.'],
};

function roadmapTask(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > DRAFT_LIMITS.roadmapTaskId) return undefined;
  return roadmapTaskIds().includes(v) ? v : undefined;
}

function version(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;
}

export async function GET(req: NextRequest) {
  const actor = await personal(req);
  if (actor instanceof NextResponse) return actor;

  const id = req.nextUrl.searchParams.get('id');
  try {
    if (id !== null) {
      if (!UUID.test(id)) return bad('id must be a draft id.');
      const draft = await getDraft(id, actor);
      if (!draft) return bad('That draft does not exist.', 404);
      return NextResponse.json({ draft, isFounder: actor.role === 'founder' }, { headers: NO_STORE });
    }
    const drafts = await listDrafts();
    return NextResponse.json(
      {
        standing: DRAFTS_STANDING,
        brandVoice: BRAND_VOICE_NOTES,
        limits: DRAFT_LIMITS,
        roadmapTaskIds: roadmapTaskIds(),
        drafts,
        isFounder: actor.role === 'founder',
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error('[admin/marketing-roadmap/drafts] read failed:', err);
    return bad('Drafts could not be loaded.', 500);
  }
}

export async function POST(req: NextRequest) {
  const actor = await personal(req);
  if (actor instanceof NextResponse) return actor;

  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return bad('Body must be a JSON object.');

  const id = b.id;
  if (b.action !== 'create' && (typeof id !== 'string' || !UUID.test(id))) return bad('id must be a draft id.');
  const draftId = id as string;

  let result: WriteResult;
  try {
    switch (b.action) {
      case 'create': {
        const task = roadmapTask(b.roadmapTaskId);
        if (!isText(b.title, DRAFT_LIMITS.title, 1) || !b.title.trim()) return bad(`title is required, at most ${DRAFT_LIMITS.title} characters.`);
        if (!isDraftKind(b.kind)) return bad('kind is not one of the draft kinds.');
        if (task === undefined) return bad('roadmapTaskId must be a task on the roadmap, or empty.');
        if (!isText(b.sources ?? '', DRAFT_LIMITS.sources)) return bad(`sources must be text, at most ${DRAFT_LIMITS.sources} characters.`);
        if (!isText(b.body ?? '', DRAFT_LIMITS.body)) return bad(`body must be text, at most ${DRAFT_LIMITS.body} characters.`);
        result = await createDraft(actor, {
          title: b.title.trim(),
          kind: b.kind,
          roadmapTaskId: task,
          sources: (b.sources as string | undefined) ?? '',
          body: (b.body as string | undefined) ?? '',
        });
        break;
      }
      case 'revise': {
        const v = version(b.expectedVersion);
        if (v === undefined) return bad('expectedVersion must be the version you last saw.');
        if (!isText(b.body, DRAFT_LIMITS.body)) return bad(`body must be text, at most ${DRAFT_LIMITS.body} characters.`);
        if (!isText(b.note ?? '', DRAFT_LIMITS.note)) return bad(`note must be text, at most ${DRAFT_LIMITS.note} characters.`);
        result = await reviseDraft(actor, { id: draftId, body: b.body, note: (b.note as string | undefined) ?? '', expectedVersion: v });
        break;
      }
      case 'details': {
        const v = version(b.expectedVersion);
        const task = roadmapTask(b.roadmapTaskId);
        if (v === undefined) return bad('expectedVersion must be the version you last saw.');
        if (!isText(b.title, DRAFT_LIMITS.title, 1) || !b.title.trim()) return bad(`title is required, at most ${DRAFT_LIMITS.title} characters.`);
        if (!isDraftKind(b.kind)) return bad('kind is not one of the draft kinds.');
        if (task === undefined) return bad('roadmapTaskId must be a task on the roadmap, or empty.');
        if (!isText(b.sources, DRAFT_LIMITS.sources)) return bad(`sources must be text, at most ${DRAFT_LIMITS.sources} characters.`);
        result = await updateDraftDetails(actor, {
          id: draftId, title: b.title.trim(), kind: b.kind, roadmapTaskId: task, sources: b.sources, expectedVersion: v,
        });
        break;
      }
      case 'comment': {
        if (!isText(b.body, DRAFT_LIMITS.comment, 1) || !b.body.trim()) return bad(`A comment needs text, at most ${DRAFT_LIMITS.comment} characters.`);
        result = await commentOnDraft(actor, { id: draftId, body: b.body });
        break;
      }
      case 'status': {
        const v = version(b.expectedVersion);
        if (v === undefined) return bad('expectedVersion must be the version you last saw.');
        if (!isDraftStatus(b.status)) return bad('status is not one of the draft statuses.');
        result = await setDraftStatus(actor, { id: draftId, status: b.status, expectedVersion: v });
        break;
      }
      case 'authorize': {
        if (actor.role !== 'founder') return bad(REFUSAL.founder_only[1], 403);
        const v = version(b.expectedVersion);
        if (v === undefined) return bad('expectedVersion must be the version you last saw.');
        if (!isText(b.channel, DRAFT_LIMITS.channel, 1) || !b.channel.trim()) return bad(`channel is required, at most ${DRAFT_LIMITS.channel} characters.`);
        result = await authorizePublication(actor, { id: draftId, channel: b.channel.trim(), expectedVersion: v });
        break;
      }
      case 'withdraw': {
        if (actor.role !== 'founder') return bad(REFUSAL.founder_only[1], 403);
        result = await withdrawPublication(actor, { id: draftId });
        break;
      }
      default:
        return bad('Unknown action.');
    }
  } catch (err) {
    console.error('[admin/marketing-roadmap/drafts] write failed:', err);
    return bad('The change could not be saved.', 500);
  }

  if (!result.ok) {
    const [status, message] = REFUSAL[result.reason];
    return bad(message, status);
  }
  return NextResponse.json({ id: result.id }, { headers: NO_STORE });
}
