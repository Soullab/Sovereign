import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import {
  ORIENTATION_LIMITS,
  ORIENTATION_STANDING,
  WELCOME,
  NOT_FOUND_UNSAVED_REPLY,
  PRIVATE_WRITE_REFUSAL,
  REFUSAL_REPLY,
  SHARED_ANSWER_RECORDS,
  isPrivateQuestion,
  answerFromRecords,
  isPersonResponse,
  parseAnswer,
  parseInvitation,
  parseNote,
  parseQuestion,
  parseWhereLines,
} from '@/lib/marketing/teamOrientation';
import {
  answerQuestion,
  collectWorkspaceRecords,
  createInvitation,
  createQuestion,
  readOrientation,
  readRoster,
  respondToInvitation,
  saveWhere,
  type OrientationActor,
  type OrientationState,
  type RosterEntry,
  type WriteResult,
} from '@/lib/marketing/teamOrientationState';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Team orientation on the marketing roadmap (#2422; founder ruling 2026-12-06, "Yes, workspace").
 * Same audience as the marketing workspace; personal member sessions only, because every note,
 * invitation and question belongs to a named person. The shared admin password is refused.
 *
 *   GET                         → welcome text, "Where we are", my invitations, my questions
 *                                 (the founder: every invitation, the whole queue, and the roster)
 *   POST { action: 'where' }    → O2, founder only
 *   POST { action: 'invite' }   → O3, founder only
 *   POST { action: 'respond' }  → O3, the person the invitation is addressed to
 *   POST { action: 'question' } → O5, anyone in the workspace (optionally from an invitation)
 *   POST { action: 'ask' }      → O4, answered only from workspace records, every claim cited;
 *                                 no matching record → "I don't have that" + an O5 question
 *   POST { action: 'answer' }   → O5, founder only; optionally saved as a record O4 can cite
 *
 * O4 calls no model. Nothing here sends, notifies, posts or publishes anything.
 */
const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

function ok(body: Record<string, unknown>) {
  return NextResponse.json(body, { headers: NO_STORE });
}

async function personal(req: NextRequest): Promise<OrientationActor | NextResponse> {
  const auth = await checkAdminAuth(req, MARKETING_WORKSPACE_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return bad('Sign in with your own account. The shared admin password is not accepted here.', 403);
  }
  return { memberId: auth.memberId, role: auth.role };
}

const FOUNDER_ONLY = 'Only the founder can do this.';

const REFUSAL: Record<Exclude<WriteResult<unknown>, { ok: true }>['reason'], [number, string]> = {
  conflict: [409, 'This was changed since you loaded it. Refresh to see the latest version.'],
  not_found: [404, 'That item does not exist.'],
  not_yours: [403, 'Only the person this invitation is offered to can answer it.'],
  not_addressee: [400, 'That person does not have a place in this workspace.'],
};

function written<T>(result: WriteResult<T>, key: string) {
  if (!result.ok) {
    const [status, message] = REFUSAL[result.reason];
    return bad(message, status);
  }
  return ok({ [key]: result.value });
}

export async function GET(req: NextRequest) {
  const actor = await personal(req);
  if (actor instanceof NextResponse) return actor;
  const isFounder = actor.role === 'founder';

  // Fail loudly: an unreadable store must not look like an empty one.
  let state: OrientationState | null = null;
  let roster: RosterEntry[] | null = null;
  let stateError: string | null = null;
  try {
    state = await readOrientation(actor);
    if (isFounder) roster = await readRoster();
  } catch (err) {
    console.error('[admin/marketing-roadmap/orientation] read failed:', err);
    stateError = 'Orientation could not be loaded.';
  }

  return ok({
    standing: ORIENTATION_STANDING,
    welcome: WELCOME,
    limits: ORIENTATION_LIMITS,
    isFounder,
    state,
    ...(isFounder ? { roster } : {}),
    stateError,
  });
}

export async function POST(req: NextRequest) {
  const actor = await personal(req);
  if (actor instanceof NextResponse) return actor;
  const isFounder = actor.role === 'founder';

  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return bad('Body must be a JSON object.');

  const id = typeof b.id === 'string' && UUID.test(b.id) ? b.id : null;
  const expectedVersion = typeof b.expectedVersion === 'string' ? b.expectedVersion : null;

  try {
    switch (b.action) {
      case 'where': {
        if (!isFounder) return bad(FOUNDER_ONLY, 403);
        const lines = parseWhereLines(b.lines);
        if (!lines) {
          return bad(`lines must be one to ${ORIENTATION_LIMITS.whereLines} lines, each at most ${ORIENTATION_LIMITS.whereLineChars} characters.`);
        }
        if (b.expectedVersion !== null && expectedVersion === null) return bad('expectedVersion must be the version you last saw, or null.');
        return written(await saveWhere(lines, expectedVersion, actor), 'where');
      }

      case 'invite': {
        if (!isFounder) return bad(FOUNDER_ONLY, 403);
        const input = parseInvitation(b);
        if (!input) return bad('An invitation needs a title, one to eight plain steps and a time estimate.');
        if (typeof b.addressedTo !== 'string' || !UUID.test(b.addressedTo)) return bad('addressedTo must be a person in this workspace.');
        return written(await createInvitation(input, b.addressedTo, actor), 'invitation');
      }

      case 'respond': {
        if (!id) return bad('id must be an invitation id.');
        if (!isPersonResponse(b.response)) return bad('response must be accepted, reshaped, declined or done.');
        const note = parseNote(b.note);
        if (note === null) return bad(`note must be text, at most ${ORIENTATION_LIMITS.responseNote} characters.`);
        if (b.response === 'reshaped' && !note) return bad('Say how you would reshape it.');
        // F6: one screen for everything written into the workspace. Nothing is stored on a refusal.
        if (note && isPrivateQuestion(note)) return bad(PRIVATE_WRITE_REFUSAL, 422);
        if (!expectedVersion) return bad('expectedVersion must be the version you last saw.');
        return written(await respondToInvitation(id, b.response, note, expectedVersion, actor), 'invitation');
      }

      case 'question': {
        const text = parseQuestion(b.text);
        if (!text) return bad(`A question needs text, at most ${ORIENTATION_LIMITS.question} characters.`);
        // F6: questions to the founder pass the same screen as O4, from every origin.
        if (isPrivateQuestion(text)) return bad(PRIVATE_WRITE_REFUSAL, 422);
        if (b.invitationId !== undefined && b.invitationId !== null) {
          if (typeof b.invitationId !== 'string' || !UUID.test(b.invitationId)) return bad('invitationId must be an invitation id.');
          return written(await createQuestion(text, 'invitation', actor, b.invitationId), 'question');
        }
        return written(await createQuestion(text, 'direct', actor), 'question');
      }

      case 'ask': {
        const question = parseQuestion(b.question);
        if (!question) return bad(`A question needs text, at most ${ORIENTATION_LIMITS.question} characters.`);
        // Refuse before reading anything: a question about member data, Sanctuary, Circles or
        // private material never reaches the records and never becomes a founder question.
        if (isPrivateQuestion(question)) return ok({ answer: { kind: 'refused', message: REFUSAL_REPLY } });
        const records = await collectWorkspaceRecords(actor);
        const result = answerFromRecords(question, records);
        if (result.kind !== 'not_found') return ok({ answer: result });
        // Nothing in the records answers it: hand it to the founder, never guess.
        const saved = await createQuestion(question, 'ask', actor);
        if (!saved.ok) return ok({ answer: { kind: 'not_found', message: NOT_FOUND_UNSAVED_REPLY } });
        return ok({ answer: result, question: saved.value });
      }

      case 'answer': {
        if (!isFounder) return bad(FOUNDER_ONLY, 403);
        if (!id) return bad('id must be a question id.');
        const answer = parseAnswer(b.answer);
        if (!answer) return bad(`An answer needs text, at most ${ORIENTATION_LIMITS.answer} characters.`);
        if (typeof b.saveAsRecord !== 'boolean') return bad('saveAsRecord must be true or false.');
        // F2: shared answer records are off for initial onboarding; every answer stays private.
        if (b.saveAsRecord && !SHARED_ANSWER_RECORDS) return bad('Answers stay private between you and the person who asked, for now.', 409);
        if (!expectedVersion) return bad('expectedVersion must be the version you last saw.');
        return written(await answerQuestion(id, answer, b.saveAsRecord, expectedVersion, actor), 'question');
      }

      default:
        return bad('Unknown action.');
    }
  } catch (err) {
    console.error('[admin/marketing-roadmap/orientation] write failed:', err);
    return bad('That could not be done just now.', 500);
  }
}
