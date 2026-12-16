/**
 * WS-DEVELOP-STUDIO · M4 — the writer asks MAIA for a development plan; GET returns the latest plan with stale flags.
 *
 * Reading follows the same law as the Work conversation: the writer's standing, revocable permission ("my saved work"), one receipt per chapter minted BEFORE any text
 * is loaded, Sanctuary stated and OFF, grant re-read after minting. A plan never changes the manuscript. ⛔ Not part of the Ask route's graph.
 */
import { keepGate } from '@/lib/sanctuary/keepGate';
import { NextRequest, NextResponse } from 'next/server';
import { ageGateForManuscript, ageGateRefusal } from '@/lib/studios/workAgeGate';
import { randomUUID } from 'crypto';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { livingWorkIdForManuscript } from '@/lib/manuscript/ask/workOfManuscript';
import { loadSectionHeads } from '@/lib/manuscript/ask/frozenReading';
import { selectSections, MAX_READ_SECTIONS } from '@/lib/manuscript/ask/workReadScope';
import { loadActiveGrant, loadSectionSizes, loadSuppliedSections } from '@/lib/disclosure/workReadScopeRead';
import { establishDisclosureBoundary, mayCrossBoundary } from '@/lib/disclosure/disclosureBoundary';
import { authorizeStandingRead, readSuppliedSectionsUnder } from '@/lib/disclosure/standingReadCapability';
import { confirmDisclosureCrossed } from '@/lib/disclosure/contextDisclosureReceipt';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import { decisionContextForWork } from '@/lib/writersStudio/decisionRecord';
import { loadThread } from '@/lib/manuscript/ask/threadStore';
import { draftPlan } from '@/lib/manuscript/ask/planReader';
import { groundSteps, digestOfText, staleStepIds, stepStanding } from '@/lib/writersStudio/developmentPlan';
import { stepEvents, createPlan, latestPlan } from '@/lib/writersStudio/developmentPlanStore';
import { meteredRoute, bindMaiaMeter } from '@/lib/writersStudio/maiaMeter';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memberId = await getMemberIdFromRequest(req);
  if (!memberId) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  if (!UUID.test(id)) return NextResponse.json({ refusal: 'not_found' }, { status: 404 });
  const plan = await latestPlan(memberId, id);
  if (!plan) return NextResponse.json({ plan: null });
  const ids = [...new Set(plan.steps.map((s) => s.chapterId))];
  /* Checking a plan against the text is itself a read of the writer's chapters. Without a standing permission it is not done:
     every step is reported UNVERIFIED (a verdict, not silence), so the hand-off refuses rather than guessing. */
  const workId = await livingWorkIdForManuscript(id, memberId);
  const grant = workId ? await loadActiveGrant(memberId, workId) : null;
  const now = grant ? new Map((await loadSuppliedSections(id, memberId, ids)).map((s) => [s.id, s.digest])) : new Map<string, string>();
  /* Were the writer's settled decisions the same when this plan was made? Same terms as reading: only with permission.
     true = changed (the hand-off refuses), false = unchanged, null = cannot be known now (treated as unverified). */
  const decisionsChanged = grant && workId ? digestOfText(await decisionContextForWork(memberId, workId, id)) !== plan.decisionsDigest : null;
  /* Coverage: which chapters this plan was made from, and which it was not (long books exceed one reading). Headings only. */
  const heads = await loadSectionHeads(id, memberId);
  const readIds = new Set(plan.basis.map((b) => b.sectionId));
  const coverage = { read: plan.basis.length, total: heads.length, notRead: heads.filter((h) => !readIds.has(h.id)).map((h) => h.heading ?? '(no heading)') };
  return NextResponse.json({ plan, coverage, decisionsChanged, staleStepIds: staleStepIds(plan.steps, plan.basis, now),
    unverifiedStepIds: plan.steps.filter((s) => stepStanding(s, plan.basis, now) === 'unverified').map((s) => s.id),
    events: await stepEvents(memberId, plan.id) });
}

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memberId = await getMemberIdFromRequest(req);
  if (!memberId) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  if (!UUID.test(id)) return NextResponse.json({ refusal: 'not_found' }, { status: 404 });
  const workId = await livingWorkIdForManuscript(id, memberId);
  if (!workId) return NextResponse.json({ refusal: 'not_found' }, { status: 404 });
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return NextResponse.json({ refusal: 'malformed' }, { status: 400 }); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return NextResponse.json({ refusal: 'malformed' }, { status: 400 });
  const ask = typeof b.ask === 'string' ? b.ask.trim().slice(0, 1000) : '';
  if (!ask) return NextResponse.json({ refusal: 'malformed', detail: 'say, in your own words, what the plan is for' }, { status: 400 });
  /* A plan reads your saved work and is kept: Sanctuary or an undeclared posture refuses (founder ruling 2026-11-09). */
  { const refused = await keepGate(memberId, b); if (refused) return refused; }
  bindMaiaMeter(memberId, { sanctuary: false });
  /* Founder ruling 2026-11-16 (#1900): on a program that requires it, MAIA does not read or answer without the age attestation. */
  { const age = await ageGateForManuscript(memberId, id); if (!age.ok) { const r = ageGateRefusal(age); return NextResponse.json(r.body, { status: r.status }); } }

  const grant = await loadActiveGrant(memberId, workId);
  if (!grant || grant.level !== 'work') {
    return NextResponse.json({ refusal: 'permission_required', detail: 'A plan across chapters needs your permission for MAIA to read your saved work.' }, { status: 409 });
  }
  const heads = await loadSectionHeads(id, memberId);
  const sizes = await loadSectionSizes(id, memberId);
  const picked = selectSections({ level: 'work', scope: 'whole_book', question: 'the whole book', locusId: null, sections: heads, sizes });
  const ids = picked.ids.slice(0, MAX_READ_SECTIONS);
  if (ids.length === 0) return NextResponse.json({ refusal: 'nothing_to_read' }, { status: 409 });

  const posture = TurnPosture.resolve({ sanctuary: false });
  /* ⭐ One sequence, shared with the Ask route: receipt per section, re-read of
     the grant, then text - and the capability is the only way to the text. The
     two refusals below are the writer-facing wording for its two reasons; the
     order they protect is no longer this route's to remember. */
  const authorized = await authorizeStandingRead({
    memberId, manuscriptId: id, livingWorkId: workId, grant,
    ids, requestId: randomUUID(), posture, sessionId: null,
  });
  if (authorized.kind === 'refused') {
    return authorized.reason === 'permission_changed'
      ? NextResponse.json({ refusal: 'permission_required', detail: 'Your permission changed. Nothing was read.' }, { status: 409 })
      : NextResponse.json({ refusal: 'receipt_unavailable', detail: 'Nothing was read.' }, { status: 409 });
  }
  const minted = authorized.capability.ids.map((sid, i) => ({ sid, disclosureId: authorized.capability.disclosureIds[i] }));

  const supplied = [...(await readSuppliedSectionsUnder(authorized.capability))];
  const chapters = supplied.map((s) => ({ id: s.id, heading: s.label, text: s.body }));
  // A conversation from another of the writer's manuscripts was read under another Work's permission: it never enters this plan.
  const loaded = typeof b.threadId === 'string' && UUID.test(b.threadId) ? await loadThread(b.threadId, memberId) : null;
  const thread = loaded && loaded.manuscriptId === id ? loaded : null;
  const history = (thread?.turns ?? []).slice(-8).map((t) => ({ speaker: t.speaker, body: t.body }));
  // Founder ruling 2026-11-09 ("Yes, same terms"): the plan reads the writer's settled decisions on the same terms as the Ask route.
  const settled = await decisionContextForWork(memberId, workId, id);

  const sentIds = new Set(supplied.map((x) => x.id));
  const notRead = heads.filter((h) => !sentIds.has(h.id)).map((h) => h.heading ?? '(no heading)');
  const drafted = await draftPlan({ ask, chapters, settled, history, notRead });
  /* A receipt says a chapter CROSSED. Confirm it only when MAIA's answer came back, and only for chapters actually sent.
     Otherwise it stays 'attempted', which is the truthful state when it is unknown what reached her. */
  if (drafted.ok) {
    const sent = new Set(supplied.map((x) => x.id));
    for (const m of minted) if (sent.has(m.sid)) { try { await confirmDisclosureCrossed(m.disclosureId); } catch { console.error('[PLAN] receipt confirmation threw'); } }
  }
  if (!drafted.ok) return NextResponse.json({ refusal: 'plan_unavailable', detail: 'MAIA could not make a plan just now. Nothing was changed.' }, { status: 502 });

  const grounded = groundSteps(drafted.steps, chapters, randomUUID);
  const plan = await createPlan({ memberId, livingWorkId: workId, manuscriptId: id, ask, summary: drafted.summary, steps: grounded.steps,
    basis: supplied.map((s) => ({ sectionId: s.id, digest: s.digest || digestOfText(s.body) })), decisionsDigest: digestOfText(settled) });
  if (!plan) return NextResponse.json({ refusal: 'not_found' }, { status: 404 });
  return NextResponse.json({ plan, coverage: { read: supplied.length, total: heads.length, notRead }, decisionsChanged: false, staleStepIds: [], unverifiedStepIds: [], events: {}, dropped: grounded.dropped.length, read: supplied.map((s) => ({ sectionId: s.id, label: s.label })) });
}

export const POST = meteredRoute('plans', postHandler);
