// Production web requires force-dynamic for runtime database access (the pilot check).
// Capacitor builds: API routes are moved aside by scripts/build-capacitor.sh
export const dynamic = 'force-dynamic';

/**
 * Writer's Studio — the Spark door's reflection (JARVIS-WRITERS-STUDIO-INSPIRATION-OPENING-01 · S1).
 *
 * POST { answer, history?, sanctuary? } → { reply }
 *
 * ⭐ Founder ruling Q1 (2026-11-11): the opening conversation is NEVER kept, in Ordinary or Sanctuary. This route
 * answers in the moment and writes nothing: no thread, no turn, no log of the writer's words. The only thing from the
 * opening that can ever be kept is a spark the writer chooses to hold, and that goes through the existing member-act
 * PATCH on their Work, never through here. Falsifier F7 pins the imports, so a store cannot be added quietly.
 *
 * ⭐ One mind: the reply comes from askMaia with the opt-in `arrival` context, the same path and provider seam as the
 * Work conversation (F8). Pilot-gated like the rest of the Studio's server surface (F10).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { admittedToStudio, writersStudioStanding } from '@/lib/writersStudio/betaAccessServer';
import { askMaia } from '@/lib/manuscript/ask/askReader';
import { MAX_FIRST_PAGE_CHARS, quotesVerified } from '@/lib/writersStudio/inspirationOpening';
import { pathFromParam } from '@/lib/writersStudio/studioPaths';
import { ageAttestationAdmits, isRecordedMinor, latestAgeAttestation } from '@/lib/studios/ageAttestationRead';
import { ageGateForWork, ageGateRefusal } from '@/lib/studios/workAgeGate';

const MAX_ANSWER_CHARS = 2000;
const MAX_HISTORY_TURNS = 20;
const MAX_HISTORY_CHARS = 4000;
const privateHeaders = { 'Cache-Control': 'private, no-store' };

type Turn = { speaker: 'author' | 'maia'; body: string };

function historyFrom(value: unknown): Turn[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_HISTORY_TURNS) return null;
  const turns: Turn[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const { speaker, body } = item as Record<string, unknown>;
    if ((speaker !== 'author' && speaker !== 'maia') || typeof body !== 'string' || !body.trim() || body.length > MAX_HISTORY_CHARS) {
      return null;
    }
    turns.push({ speaker, body });
  }
  return turns;
}

export async function POST(req: NextRequest) {
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ error: 'Not available in static build' }, { status: 501 });
  }
  const memberId = await getMemberIdFromRequest(req);
  if (!memberId) return NextResponse.json({ error: 'unauthenticated' }, { status: 401, headers: privateHeaders });
  const access = await writersStudioStanding(memberId);
  if (!admittedToStudio(access)) return NextResponse.json({ refusal: 'not_in_beta_pilot' }, { status: 403, headers: privateHeaders });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ refusal: 'malformed' }, { status: 400, headers: privateHeaders });
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return NextResponse.json({ refusal: 'malformed' }, { status: 400, headers: privateHeaders });
  }
  const body = raw as Record<string, unknown>;
  const allowed = new Set(['answer', 'history', 'sanctuary', 'moment', 'path', 'work']);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    return NextResponse.json({ refusal: 'malformed', detail: 'unknown field' }, { status: 400, headers: privateHeaders });
  }
  if (body.moment !== undefined && body.moment !== 'spark' && body.moment !== 'first_page') {
    return NextResponse.json({ refusal: 'malformed', detail: 'moment' }, { status: 400, headers: privateHeaders });
  }
  // Studio paths (F17/F20): the member's own path, by exact id. Its frame is looked up server-side from the registry;
  // the request supplies only the id. An unknown path is refused, never quietly treated as the generic door.
  const studioPath = 'path' in body ? pathFromParam(typeof body.path === 'string' ? body.path : null) : null;
  if ('path' in body && (!studioPath || body.moment !== undefined)) {
    return NextResponse.json({ refusal: 'malformed', detail: 'path' }, { status: 400, headers: privateHeaders });
  }
  // At a program students may use, MAIA speaks only to a member who has said they are 18+ (founder rulings 2026-11-30, G-6b;
  // the 2026-11-16 #1900 supervised 13–17 MAIA allowance is superseded: 13–17 write with MAIA off). Read-only; fails closed.
  if (studioPath?.requiresAgeAttestation) {
    const a = await latestAgeAttestation(memberId);
    if (!ageAttestationAdmits(a)) {
      const refusal = isRecordedMinor(a) ? 'maia_adults_only' : 'age_attestation_required';
      return NextResponse.json({ refusal }, { status: 403, headers: privateHeaders });
    }
  }
  // B (S3): the writer's first page, shown by their own act. One page, no conversation history.
  const firstPage = body.moment === 'first_page';
  // A first page belongs to a Work, and that Work's recorded program decides the age gate (production walk 2026-11-16:
  // MAIA read a College Essay page with no attestation, because this request never named its program). `work` is required
  // for a first page and allowed nowhere else; the program is read from the database, never taken from the request.
  if (firstPage !== ('work' in body) || ('work' in body && typeof body.work !== 'string')) {
    return NextResponse.json({ refusal: 'malformed', detail: 'work' }, { status: 400, headers: privateHeaders });
  }
  if (firstPage) {
    const age = await ageGateForWork(memberId, body.work as string);
    if (!age.ok) { const r = ageGateRefusal(age); return NextResponse.json(r.body, { status: r.status, headers: privateHeaders }); }
  }
  if (typeof body.answer !== 'string' || !body.answer.trim()) {
    return NextResponse.json({ refusal: 'malformed', detail: 'answer' }, { status: 400, headers: privateHeaders });
  }
  if (body.answer.length > (firstPage ? MAX_FIRST_PAGE_CHARS : MAX_ANSWER_CHARS)) {
    return NextResponse.json({ refusal: 'answer_too_long' }, { status: 413, headers: privateHeaders });
  }
  if (body.sanctuary !== undefined && typeof body.sanctuary !== 'boolean') {
    return NextResponse.json({ refusal: 'malformed', detail: 'sanctuary' }, { status: 400, headers: privateHeaders });
  }
  const history = historyFrom(body.history);
  if (!history || (firstPage && history.length > 0)) {
    return NextResponse.json({ refusal: 'malformed', detail: 'history' }, { status: 400, headers: privateHeaders });
  }

  const outcome = await askMaia(
    firstPage
      ? { kind: 'arrival', sanctuary: body.sanctuary === true, moment: 'first_page' }
      : studioPath
        ? { kind: 'arrival', sanctuary: body.sanctuary === true, moment: 'path', pathId: studioPath.id }
        : { kind: 'arrival', sanctuary: body.sanctuary === true },
    history,
    body.answer,
  );
  if (!outcome.ok) {
    return NextResponse.json({ refusal: outcome.refusal }, { status: 502, headers: privateHeaders });
  }
  // B's promise is one exact line of the writer's own page. A misquote is never shown as hers (F13).
  if (firstPage && !quotesVerified(outcome.answer, body.answer)) {
    return NextResponse.json({ refusal: 'quote_unverified' }, { status: 502, headers: privateHeaders });
  }
  return NextResponse.json({ reply: outcome.answer }, { status: 200, headers: privateHeaders });
}
