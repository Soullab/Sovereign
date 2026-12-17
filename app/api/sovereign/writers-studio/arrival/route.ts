// Production web requires force-dynamic for runtime database access (the pilot check).
// Capacitor builds: API routes are moved aside by scripts/build-capacitor.sh
export const dynamic = 'force-dynamic';

/**
 * Writer's Studio — the Spark door's reflection (JARVIS-WRITERS-STUDIO-INSPIRATION-OPENING-01 · S1).
 *
 * POST { answer, history?, sanctuary? } → { reply }
 *
 * ⭐ This route answers in the moment and writes nothing of the conversation: no thread, no turn, no log of the writer's words.
 * (In shadow metering, an Ordinary turn adds one content-free usage row: member, act, token counts, model.) Falsifier F7 pins
 * the imports, so a store cannot be added quietly. The first-visit door keeps only a spark the writer chooses to hold (Q1,
 * 2026-11-11), through the member-act PATCH on their Work. New Work (founder 2026-12-14) keeps its Ordinary conversation with the
 * Work, through manuscripts/[id]/opening-conversation; here an Ordinary exchange is only given the receipt that save requires.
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
import { MAX_OPENING_RECEIPT_CHARS, OPENING_UUID, issueOpeningReceipt, type OpeningPlace } from '@/lib/writersStudio/openingReceipt';
import { resolveStudioPosture } from '@/lib/sanctuary/studioPosture';
import { ageAttestationAdmits, latestAgeAttestation } from '@/lib/studios/ageAttestationRead';
import { ageGateForWork, ageGateRefusal } from '@/lib/studios/workAgeGate';
import { meteredRoute, bindMaiaMeter } from '@/lib/writersStudio/maiaMeter';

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

function openingPlaceFrom(value: unknown): OpeningPlace | null {
  const { id, seq, previous } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (typeof id !== 'string' || !OPENING_UUID.test(id) || !Number.isSafeInteger(seq) || (seq as number) < 0) return null;
  if (previous !== null && (typeof previous !== 'string' || previous.length > MAX_OPENING_RECEIPT_CHARS)) return null;
  if (((seq as number) === 0) !== (previous === null)) return null;
  return { openingId: id, seq: seq as number, previous: previous as string | null };
}

async function postHandler(req: NextRequest) {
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
  const allowed = new Set(['answer', 'history', 'sanctuary', 'moment', 'path', 'work', 'opening']);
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
  // Founder ruling 2026-11-16 (#1900): at a program students may use, MAIA does not speak until the member has said they are
  // 18+, or 13–17 with adult supervision (under-13 is turned away at the door and nothing is kept). Read-only check; fails closed.
  if (studioPath?.requiresAgeAttestation && !ageAttestationAdmits(await latestAgeAttestation(memberId))) {
    return NextResponse.json({ refusal: 'age_attestation_required' }, { status: 403, headers: privateHeaders });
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

  // New Work (founder 2026-12-14): where this exchange stands in a conversation that may later be kept with its Work.
  const opening = 'opening' in body ? openingPlaceFrom(body.opening) : null;
  if ('opening' in body && (!opening || body.moment !== undefined || studioPath)) {
    return NextResponse.json({ refusal: 'malformed', detail: 'opening' }, { status: 400, headers: privateHeaders });
  }

  // The shadow meter counts this reading (member, act, token counts, model; never the words) only for a turn declared
  // Ordinary. An undeclared or Sanctuary turn binds as Sanctuary and records nothing. With the meter off, nothing at all.
  const posture = await resolveStudioPosture(memberId, body);
  bindMaiaMeter(memberId, { sanctuary: !(posture.declared && posture.sanctuary === false) });

  const outcome = await askMaia(
    firstPage
      ? { kind: 'arrival', sanctuary: body.sanctuary === true, moment: 'first_page' }
      : studioPath
        ? { kind: 'arrival', sanctuary: body.sanctuary === true, moment: 'path', pathId: studioPath.id }
        : { kind: 'arrival', sanctuary: body.sanctuary === true },
    history,
    body.answer,
    /* Founder ruling 2026-12-15 ("Yes, skip caching"): cached only on a declared ordinary posture. */
    { providerCache: posture.declared && posture.sanctuary === false },
  );
  if (!outcome.ok) {
    return NextResponse.json({ refusal: outcome.refusal }, { status: 502, headers: privateHeaders });
  }
  // B's promise is one exact line of the writer's own page. A misquote is never shown as hers (F13).
  if (firstPage && !quotesVerified(outcome.answer, body.answer)) {
    return NextResponse.json({ refusal: 'quote_unverified' }, { status: 502, headers: privateHeaders });
  }
  // Still stores nothing. An exchange DECLARED Ordinary gets a receipt, without which it can never be kept; Sanctuary gets none.
  const receipt = opening && posture.keep
    ? issueOpeningReceipt({ ...opening, memberId, history, words: body.answer, reply: outcome.answer, provenance: outcome.provenance })
    : null;
  return NextResponse.json({ reply: outcome.answer, ...(receipt ? { receipt } : {}) }, { status: 200, headers: privateHeaders });
}

export const POST = meteredRoute('arrival', postHandler);
